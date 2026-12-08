import { computeEffectiveSplits } from './reconciliation';
import type {
  BilateralDebtEdge,
  DebtSimplificationModel,
  Expense,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  MemberBalance,
  SettlementAnalysis,
  SettlementRecord,
  TransferInstruction,
  TripMember,
} from './types';

interface NetNode {
  memberId: string;
  amount: number; // >0 creditor, <0 debtor
}

function greedySettleNodes(
  nodes: NetNode[],
  memberMap: Map<string, TripMember>
): TransferInstruction[] {
  const creditors = nodes
    .filter((n) => n.amount > 0)
    .map((n) => ({ ...n }))
    .sort((a, b) => b.amount - a.amount || a.memberId.localeCompare(b.memberId));

  const debtors = nodes
    .filter((n) => n.amount < 0)
    .map((n) => ({ memberId: n.memberId, amount: -n.amount }))
    .sort((a, b) => b.amount - a.amount || a.memberId.localeCompare(b.memberId));

  const transfers: TransferInstruction[] = [];
  let ci = 0;
  let di = 0;

  while (ci < creditors.length && di < debtors.length) {
    const cred = creditors[ci];
    const debt = debtors[di];
    const settled = Math.min(cred.amount, debt.amount);

    if (settled > 0) {
      const fromMember = memberMap.get(debt.memberId);
      const toMember = memberMap.get(cred.memberId);
      transfers.push({
        fromMemberId: debt.memberId,
        fromName: fromMember?.display_name ?? 'Member',
        toMemberId: cred.memberId,
        toName: toMember?.display_name ?? 'Member',
        toUpiId: toMember?.upi_id ?? null,
        amountMinor: settled,
      });
    }

    cred.amount -= settled;
    debt.amount -= settled;
    if (cred.amount === 0) ci += 1;
    if (debt.amount === 0) di += 1;
  }

  return transfers;
}

/**
 * Exact Subset-Sum Partition DP over bitmasks for up to k <= 16 non-zero balances.
 * Maximizes the count K of disjoint zero-sum subsets, guaranteeing the provable
 * global minimum of (k - K) transfers. Automatically falls back to greedy for k > 16.
 */
export function solveMinimalSettlements(
  nonZero: NetNode[],
  memberMap: Map<string, TripMember>
): {
  transfers: TransferInstruction[];
  kActiveMembers: number;
  kSubgroups: number;
  algorithmUsed: 'exact_dp' | 'greedy';
} {
  const k = nonZero.length;
  if (k === 0) {
    return {
      transfers: [],
      kActiveMembers: 0,
      kSubgroups: 0,
      algorithmUsed: 'exact_dp',
    };
  }
  if (k > 16) {
    return {
      transfers: greedySettleNodes(nonZero, memberMap),
      kActiveMembers: k,
      kSubgroups: 1,
      algorithmUsed: 'greedy',
    };
  }

  const size = 1 << k;
  const fullMask = size - 1;
  const safeSubSum = new Float64Array(size);

  for (let mask = 1; mask <= fullMask; mask += 1) {
    const lsb = mask & -mask;
    const bitIdx = Math.clz32(lsb) ^ 31;
    safeSubSum[mask] = safeSubSum[mask ^ lsb] + nonZero[bitIdx].amount;
  }

  const minimalZeroByLsb: number[][] = Array.from({ length: k }, () => []);
  const dp = new Int16Array(size);
  const choice = new Int32Array(size);
  dp.fill(-1);
  dp[0] = 0;

  let opCount = 0;
  const MAX_OPS = 8_000_000;

  for (let mask = 1; mask <= fullMask; mask += 1) {
    if (safeSubSum[mask] !== 0) continue;

    const lsb = mask & -mask;
    const bitIdx = Math.clz32(lsb) ^ 31;
    const candidates = minimalZeroByLsb[bitIdx];

    for (let i = 0; i < candidates.length; i += 1) {
      opCount += 1;
      if (opCount > MAX_OPS) {
        return {
          transfers: greedySettleNodes(nonZero, memberMap),
          kActiveMembers: k,
          kSubgroups: 1,
          algorithmUsed: 'greedy',
        };
      }

      const sub = candidates[i];
      if ((mask & sub) === sub) {
        const prev = mask ^ sub;
        if (dp[prev] !== -1 && dp[prev] + 1 > dp[mask]) {
          dp[mask] = dp[prev] + 1;
          choice[mask] = sub;
        }
      }
    }

    // No proper minimal zero-sum subset containing `lsb` divides `mask` => `mask` itself is minimal
    if (dp[mask] === -1) {
      dp[mask] = 1;
      choice[mask] = mask;
      minimalZeroByLsb[bitIdx].push(mask);
    }
  }

  const kSubgroups = dp[fullMask];
  if (kSubgroups <= 0) {
    return {
      transfers: greedySettleNodes(nonZero, memberMap),
      kActiveMembers: k,
      kSubgroups: 1,
      algorithmUsed: 'greedy',
    };
  }

  const transfers: TransferInstruction[] = [];
  let cursor = fullMask;
  while (cursor > 0) {
    const sub = choice[cursor];
    if (sub === 0) {
      return {
        transfers: greedySettleNodes(nonZero, memberMap),
        kActiveMembers: k,
        kSubgroups: 1,
        algorithmUsed: 'greedy',
      };
    }
    const subsetNodes: NetNode[] = [];
    for (let i = 0; i < k; i += 1) {
      if ((sub & (1 << i)) !== 0) {
        subsetNodes.push(nonZero[i]);
      }
    }
    transfers.push(...greedySettleNodes(subsetNodes, memberMap));
    cursor ^= sub;
  }

  transfers.sort((a, b) => b.amountMinor - a.amountMinor || a.fromName.localeCompare(b.fromName));
  return {
    transfers,
    kActiveMembers: k,
    kSubgroups,
    algorithmUsed: 'exact_dp',
  };
}

function detectCycleEdgeKeys(edges: Omit<BilateralDebtEdge, 'inCycle'>[]): Set<string> {
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.fromMemberId) ?? [];
    list.push(e.toMemberId);
    adj.set(e.fromMemberId, list);
  }

  const cycleEdges = new Set<string>();

  // An edge (u -> v) participates in a directed cycle iff v can reach u
  for (const e of edges) {
    const visited = new Set<string>();
    const stack = [e.toMemberId];
    let reachesStart = false;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === e.fromMemberId) {
        reachesStart = true;
        break;
      }
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) stack.push(nxt);
      }
    }
    if (reachesStart) {
      cycleEdges.add(`${e.fromMemberId}::${e.toMemberId}`);
    }
  }

  return cycleEdges;
}

/**
 * Builds both the exact Outstanding Bilateral Debt Graph (before simplification)
 * and the Exact DP Optimal Settlement Graph (after simplification) from the same
 * effective ledger state, verifying flow conservation (`in - out === net`).
 */
export function buildDebtSimplificationModel(
  expenses: Expense[],
  splits: ExpenseSplit[],
  adjustments: ExpenseSplitAdjustment[],
  settlements: SettlementRecord[],
  members: TripMember[]
): DebtSimplificationModel {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const effectiveByExpense = computeEffectiveSplits(splits, adjustments);

  const paidExpenseMap = new Map<string, number>();
  const consumedExpenseMap = new Map<string, number>();
  const settlementSentMap = new Map<string, number>();
  const settlementRecvMap = new Map<string, number>();

  for (const m of members) {
    paidExpenseMap.set(m.id, 0);
    consumedExpenseMap.set(m.id, 0);
    settlementSentMap.set(m.id, 0);
    settlementRecvMap.set(m.id, 0);
  }

  // Ordered pair net obligation (u -> v means u owes v)
  const canonicalPair = new Map<string, number>();
  const addObligation = (fromId: string, toId: string, amount: number) => {
    if (fromId === toId || amount === 0) return;
    if (fromId < toId) {
      const key = `${fromId}::${toId}`;
      canonicalPair.set(key, (canonicalPair.get(key) ?? 0) + amount);
    } else {
      const key = `${toId}::${fromId}`;
      canonicalPair.set(key, (canonicalPair.get(key) ?? 0) - amount);
    }
  };

  for (const exp of expenses) {
    paidExpenseMap.set(
      exp.paid_by_member_id,
      (paidExpenseMap.get(exp.paid_by_member_id) ?? 0) + exp.amount_minor
    );
    const expMap = effectiveByExpense.get(exp.id);
    if (!expMap) continue;
    for (const detail of expMap.values()) {
      consumedExpenseMap.set(
        detail.memberId,
        (consumedExpenseMap.get(detail.memberId) ?? 0) + detail.effectiveMinor
      );
      if (detail.effectiveMinor > 0 && detail.memberId !== exp.paid_by_member_id) {
        addObligation(detail.memberId, exp.paid_by_member_id, detail.effectiveMinor);
      }
    }
  }

  const paidSettlements = settlements.filter((s) => s.status === 'paid');
  for (const s of paidSettlements) {
    settlementSentMap.set(
      s.from_member_id,
      (settlementSentMap.get(s.from_member_id) ?? 0) + s.amount_minor
    );
    settlementRecvMap.set(
      s.to_member_id,
      (settlementRecvMap.get(s.to_member_id) ?? 0) + s.amount_minor
    );
    // Settling reduces obligation from -> to
    addObligation(s.from_member_id, s.to_member_id, -s.amount_minor);
  }

  const balances: MemberBalance[] = members.map((m) => {
    const expPaid = paidExpenseMap.get(m.id) ?? 0;
    const expConsumed = consumedExpenseMap.get(m.id) ?? 0;
    const sent = settlementSentMap.get(m.id) ?? 0;
    const recv = settlementRecvMap.get(m.id) ?? 0;
    const paidMinor = expPaid + sent;
    const consumedMinor = expConsumed + recv;
    return {
      memberId: m.id,
      displayName: m.display_name,
      upiId: m.upi_id,
      paidMinor,
      consumedMinor,
      expensePaidMinor: expPaid,
      expenseConsumedMinor: expConsumed,
      settlementsSentMinor: sent,
      settlementsReceivedMinor: recv,
      netMinor: paidMinor - consumedMinor,
    };
  });

  // Emit strictly positive directed edges
  const rawEdges: Omit<BilateralDebtEdge, 'inCycle'>[] = [];
  for (const [key, val] of canonicalPair.entries()) {
    if (val === 0) continue;
    const [a, b] = key.split('::');
    const fromId = val > 0 ? a : b;
    const toId = val > 0 ? b : a;
    const amountMinor = Math.abs(val);
    rawEdges.push({
      fromMemberId: fromId,
      fromName: memberMap.get(fromId)?.display_name ?? 'Member',
      toMemberId: toId,
      toName: memberMap.get(toId)?.display_name ?? 'Member',
      amountMinor,
    });
  }

  const cycleKeys = detectCycleEdgeKeys(rawEdges);
  const bilateralEdges: BilateralDebtEdge[] = rawEdges
    .map((e) => ({
      ...e,
      inCycle: cycleKeys.has(`${e.fromMemberId}::${e.toMemberId}`),
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor || a.fromName.localeCompare(b.fromName));

  // Verify bilateral conservation invariant: sum(incoming) - sum(outgoing) === net[m]
  for (const b of balances) {
    let flow = 0;
    for (const e of bilateralEdges) {
      if (e.toMemberId === b.memberId) flow += e.amountMinor;
      if (e.fromMemberId === b.memberId) flow -= e.amountMinor;
    }
    if (flow !== b.netMinor) {
      throw new Error(
        `Bilateral conservation invariant violated for ${b.displayName}: flow=${flow}, net=${b.netMinor}`
      );
    }
  }

  const nonZeroNodes: NetNode[] = balances
    .filter((b) => b.netMinor !== 0)
    .map((b) => ({ memberId: b.memberId, amount: b.netMinor }));

  const solved = solveMinimalSettlements(nonZeroNodes, memberMap);

  return {
    balances,
    bilateralEdges,
    cycleEdgeKeys: [...cycleKeys],
    transfers: solved.transfers,
    kActiveMembers: solved.kActiveMembers,
    kSubgroups: solved.kSubgroups,
    algorithmUsed: solved.algorithmUsed,
  };
}

/**
 * Computes deterministic live member balances and provably minimal settlement transfers.
 */
export function computeSettlementAnalysis(
  members: TripMember[],
  expenses: Expense[],
  splits: ExpenseSplit[],
  settlements: SettlementRecord[] = [],
  adjustments: ExpenseSplitAdjustment[] = []
): SettlementAnalysis {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const model = buildDebtSimplificationModel(
    expenses,
    splits,
    adjustments,
    settlements,
    members
  );

  const totalTripSpendMinor = expenses.reduce((sum, e) => sum + e.amount_minor, 0);
  const rawDebts: TransferInstruction[] = model.bilateralEdges.map((e) => ({
    fromMemberId: e.fromMemberId,
    fromName: e.fromName,
    toMemberId: e.toMemberId,
    toName: e.toName,
    toUpiId: memberMap.get(e.toMemberId)?.upi_id ?? null,
    amountMinor: e.amountMinor,
  }));

  return {
    balances: model.balances,
    transfers: model.transfers,
    bilateralEdges: model.bilateralEdges,
    cycleEdgeKeys: model.cycleEdgeKeys,
    rawDebtCount: rawDebts.length,
    rawDebts,
    kActiveMembers: model.kActiveMembers,
    kSubgroups: model.kSubgroups,
    algorithmUsed: model.algorithmUsed,
    totalTripSpendMinor,
  };
}
