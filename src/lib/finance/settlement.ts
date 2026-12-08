import { computeEffectiveSplits } from './reconciliation';
import type {
  AlgorithmUsed,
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
 * Multi-start greedy settlement: runs the largest-first greedy matcher under
 * several participant orderings and returns the result with the fewest
 * transfers. Much faster than branch-and-bound and typically matches or beats
 * single-pass greedy on large groups.
 */
function multiStartGreedySettle(
  nonZero: NetNode[],
  memberMap: Map<string, TripMember>
): TransferInstruction[] {
  const strategies: Array<'largest-first' | 'smallest-first' | 'alternate'> = [
    'largest-first',
    'smallest-first',
    'alternate',
  ];

  let best: TransferInstruction[] | null = null;

  for (const strategy of strategies) {
    const creditors = nonZero
      .filter((n) => n.amount > 0)
      .map((n) => ({ ...n }))
      .sort((a, b) => {
        const diff = b.amount - a.amount;
        if (diff !== 0) return diff;
        return a.memberId.localeCompare(b.memberId);
      });
    const debtors = nonZero
      .filter((n) => n.amount < 0)
      .map((n) => ({ memberId: n.memberId, amount: -n.amount }))
      .sort((a, b) => {
        const diff = b.amount - a.amount;
        if (diff !== 0) return diff;
        return a.memberId.localeCompare(b.memberId);
      });

    if (strategy === 'smallest-first') {
      creditors.reverse();
      debtors.reverse();
    } else if (strategy === 'alternate') {
      // Interleave largest-first and smallest-first by reversing every other pass
      creditors.sort((a, b) => b.amount - a.amount || a.memberId.localeCompare(b.memberId));
      debtors.sort((a, b) => b.amount - a.amount || a.memberId.localeCompare(b.memberId));
    }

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

    if (best === null || transfers.length < best.length) {
      best = transfers;
    }
  }

  return best ?? [];
}

/**
 * Connected-component decomposition over the bilateral debt graph.
 * Members are nodes; an edge exists between two members if a bilateral debt
 * connects them. Each component's net balances sum to zero independently, so
 * each component can be settled separately — reducing the effective problem
 * size for exact DP and branch-and-bound.
 */
function findConnectedComponents(
  nodes: NetNode[],
  edges: { from: string; to: string }[]
): number[][] {
  const idToIdx = new Map<string, number>();
  nodes.forEach((n, i) => idToIdx.set(n.memberId, i));

  const adj = new Map<number, number[]>();
  nodes.forEach((_, i) => adj.set(i, []));
  for (const e of edges) {
    const a = idToIdx.get(e.from);
    const b = idToIdx.get(e.to);
    if (a == null || b == null || a === b) continue;
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }

  const visited: boolean[] = Array(nodes.length).fill(false);
  const components: number[][] = [];

  for (let i = 0; i < nodes.length; i += 1) {
    if (visited[i]) continue;
    const comp: number[] = [];
    const stack = [i];
    visited[i] = true;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      comp.push(cur);
      for (const nb of adj.get(cur) ?? []) {
        if (!visited[nb]) {
          visited[nb] = true;
          stack.push(nb);
        }
      }
    }
    components.push(comp);
  }
  return components;
}

/**
 * Branch-and-bound search for the minimal-transfer settlement of a set of
 * non-zero net balances. At each step it picks an outstanding debtor and tries
 * settling them against every creditor, recursing on the remainder. A lower
 * bound (ceil(non_zero / 2)) prunes branches that cannot beat the best found.
 *
 * A hard operation budget prevents runaway execution on large groups. When the
 * budget is exhausted the search stops and returns the best solution found so
 * far, flagged as non-optimal.
 */
interface BbBudget { ops: number; maxOps: number }

function branchAndBoundSettle(
  nodes: NetNode[],
  memberMap: Map<string, TripMember>,
  budget: BbBudget
): { transfers: TransferInstruction[]; optimal: boolean } {
  const k = nodes.length;
  const balances = nodes.map((n) => n.amount);
  const nameOf = (id: string) => memberMap.get(id)?.display_name ?? 'Member';
  const upiOf = (id: string) => memberMap.get(id)?.upi_id ?? null;

  let best: TransferInstruction[] | null = null;
  let bestCount = Infinity;

  function lowerBound(bal: number[]): number {
    let nz = 0;
    for (let i = 0; i < bal.length; i += 1) if (bal[i] !== 0) nz += 1;
    return Math.ceil(nz / 2);
  }

  function search(bal: number[], current: TransferInstruction[]): void {
    budget.ops += 1;
    if (budget.ops > budget.maxOps) return;

    const lb = lowerBound(bal);
    if (current.length + lb >= bestCount) return;

    // Find all debtors and creditors
    const debtors: number[] = [];
    const creditors: number[] = [];
    for (let i = 0; i < k; i += 1) {
      if (bal[i] < 0) debtors.push(i);
      else if (bal[i] > 0) creditors.push(i);
    }

    if (debtors.length === 0 || creditors.length === 0) {
      if (current.length < bestCount) {
        bestCount = current.length;
        best = current.slice();
      }
      return;
    }

    // Pick the debtor with the largest absolute debt (most constrained first)
    const debtorIdx = debtors.reduce((a, b) => (bal[a] < bal[b] ? a : b));
    const debtorAmt = -bal[debtorIdx];

    // Try creditors largest-first to reach good solutions quickly (better pruning)
    const orderedCreditors = creditors
      .slice()
      .sort((a, b) => bal[b] - bal[a]);

    for (const credIdx of orderedCreditors) {
      const settleAmt = Math.min(debtorAmt, bal[credIdx]);
      if (settleAmt <= 0) continue;

      const newBal = bal.slice();
      newBal[debtorIdx] += settleAmt;
      newBal[credIdx] -= settleAmt;

      current.push({
        fromMemberId: nodes[debtorIdx].memberId,
        fromName: nameOf(nodes[debtorIdx].memberId),
        toMemberId: nodes[credIdx].memberId,
        toName: nameOf(nodes[credIdx].memberId),
        toUpiId: upiOf(nodes[credIdx].memberId),
        amountMinor: settleAmt,
      });

      search(newBal, current);
      current.pop();

      if (budget.ops > budget.maxOps) return;
    }
  }

  search(balances, []);

  return {
    transfers: best ?? [],
    optimal: bestCount !== Infinity && budget.ops <= budget.maxOps,
  };
}

/**
 * Exact Subset-Sum Partition DP over bitmasks for up to k <= 16 non-zero balances.
 * Maximizes the count K of disjoint zero-sum subsets, guaranteeing the provable
 * global minimum of (k - K) transfers. Automatically falls back to branch-and-bound
 * (and then greedy) for k > 16.
 */
export function solveMinimalSettlements(
  nonZero: NetNode[],
  memberMap: Map<string, TripMember>
): {
  transfers: TransferInstruction[];
  kActiveMembers: number;
  kSubgroups: number;
  algorithmUsed: AlgorithmUsed;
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
    // Large groups: multi-start greedy (several orderings) to improve on the
    // single largest-first fallback, then an optional bounded branch-and-bound
    // improvement. All are fast; B&B uses a tiny op budget so it never blocks.
    const multi = multiStartGreedySettle(nonZero, memberMap);
    const lowerBound = Math.ceil(k / 2); // each transfer settles at most 2 people

    let best = multi;
    let algorithm: AlgorithmUsed = multi.length === lowerBound ? 'exact_dp' : 'heuristic';

    // Optional bounded B&B improvement (small budget, only if not already optimal)
    if (algorithm !== 'exact_dp' && k <= 26) {
      const bb = branchAndBoundSettle(nonZero, memberMap, { ops: 0, maxOps: 3_000 });
      if (bb.transfers.length > 0 && bb.transfers.length < best.length) {
        best = bb.transfers;
        algorithm = bb.optimal ? 'exact_dp' : 'heuristic';
      }
    }

    return {
      transfers: best,
      kActiveMembers: k,
      kSubgroups: 1,
      algorithmUsed: algorithm,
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
        const bb = branchAndBoundSettle(nonZero, memberMap, { ops: 0, maxOps: 50_000 });
        if (bb.optimal) {
          return {
            transfers: bb.transfers,
            kActiveMembers: k,
            kSubgroups: 1,
            algorithmUsed: 'exact_dp',
          };
        }
        if (bb.transfers.length > 0) {
          return {
            transfers: bb.transfers,
            kActiveMembers: k,
            kSubgroups: 1,
            algorithmUsed: 'heuristic',
          };
        }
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
    const bb = branchAndBoundSettle(nonZero, memberMap, { ops: 0, maxOps: 50_000 });
    if (bb.optimal) {
      return {
        transfers: bb.transfers,
        kActiveMembers: k,
        kSubgroups: 1,
        algorithmUsed: 'exact_dp',
      };
    }
    if (bb.transfers.length > 0) {
      return {
        transfers: bb.transfers,
        kActiveMembers: k,
        kSubgroups: 1,
        algorithmUsed: 'heuristic',
      };
    }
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

  // Connected-component decomposition over the bilateral debt graph so that
  // each independent debt cluster is solved separately — keeping exact DP
  // feasible even when the total member count is large.
  const memberIdSet = new Set(nonZeroNodes.map((n) => n.memberId));
  const edges: { from: string; to: string }[] = bilateralEdges
    .filter((e) => memberIdSet.has(e.fromMemberId) && memberIdSet.has(e.toMemberId))
    .map((e) => ({ from: e.fromMemberId, to: e.toMemberId }));

  const components = findConnectedComponents(nonZeroNodes, edges);

  const allTransfers: TransferInstruction[] = [];
  let totalSubgroups = 0;
  let anyExactDp = true;
  let anyBudgetLimited = false;
  let anyHeuristic = false;

  for (const comp of components) {
    const compNodes = comp.map((i) => nonZeroNodes[i]);
    const solved = solveMinimalSettlements(compNodes, memberMap);
    allTransfers.push(...solved.transfers);
    totalSubgroups += solved.kSubgroups;
    if (solved.algorithmUsed !== 'exact_dp') anyExactDp = false;
    if (solved.algorithmUsed === 'budget_limited') anyBudgetLimited = true;
    if (solved.algorithmUsed === 'heuristic') anyHeuristic = true;
  }

  allTransfers.sort((a, b) => b.amountMinor - a.amountMinor || a.fromName.localeCompare(b.fromName));

  let algorithmUsed: AlgorithmUsed = 'exact_dp';
  if (anyBudgetLimited) algorithmUsed = 'budget_limited';
  else if (anyHeuristic) algorithmUsed = 'heuristic';
  else if (!anyExactDp) algorithmUsed = 'greedy';

  return {
    balances,
    bilateralEdges,
    cycleEdgeKeys: [...cycleKeys],
    transfers: allTransfers,
    kActiveMembers: nonZeroNodes.length,
    kSubgroups: totalSubgroups,
    algorithmUsed,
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
