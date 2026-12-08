import type {
  Expense,
  ExpenseSplit,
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
 * Exact Subset-Sum Partition DP over bitmasks for up to 15 non-zero balances.
 * Maximizes the count K of disjoint zero-sum subsets, guaranteeing the provable
 * global minimum of (k - K) transfers. Automatically falls back to greedy for k > 15.
 */
function exactSubsetSumDP(
  nonZero: NetNode[],
  memberMap: Map<string, TripMember>
): { transfers: TransferInstruction[]; algorithmUsed: 'exact_dp' | 'greedy' } {
  const k = nonZero.length;
  if (k === 0) {
    return { transfers: [], algorithmUsed: 'exact_dp' };
  }
  if (k > 15) {
    return { transfers: greedySettleNodes(nonZero, memberMap), algorithmUsed: 'greedy' };
  }

  const fullMask = (1 << k) - 1;
  const subSum = new Int32Array(1 << k);
  // Note: balances can exceed 32-bit int if very large (>21M INR in paise), so use Float64Array
  // which holds exact integers up to 2^53 - 1 (Number.MAX_SAFE_INTEGER).
  const safeSubSum = new Float64Array(1 << k);

  for (let mask = 1; mask <= fullMask; mask += 1) {
    const lsb = mask & -mask;
    const bitIdx = Math.clz32(lsb) ^ 31;
    safeSubSum[mask] = safeSubSum[mask ^ lsb] + nonZero[bitIdx].amount;
  }
  void subSum;

  // Group zero-sum masks by their lowest set bit for fast DP transitions
  const zeroByLsb: number[][] = Array.from({ length: k }, () => []);
  for (let mask = 1; mask <= fullMask; mask += 1) {
    if (safeSubSum[mask] === 0) {
      const lsb = mask & -mask;
      const bitIdx = Math.clz32(lsb) ^ 31;
      zeroByLsb[bitIdx].push(mask);
    }
  }

  const dp = new Int16Array(1 << k);
  const choice = new Int32Array(1 << k);
  dp.fill(-1);
  dp[0] = 0;

  let opCount = 0;
  const MAX_OPS = 2_500_000;

  for (let mask = 1; mask <= fullMask; mask += 1) {
    const lsb = mask & -mask;
    const bitIdx = Math.clz32(lsb) ^ 31;
    const candidates = zeroByLsb[bitIdx];

    for (let i = 0; i < candidates.length; i += 1) {
      opCount += 1;
      if (opCount > MAX_OPS) {
        return { transfers: greedySettleNodes(nonZero, memberMap), algorithmUsed: 'greedy' };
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
  }

  if (dp[fullMask] <= 0) {
    return { transfers: greedySettleNodes(nonZero, memberMap), algorithmUsed: 'greedy' };
  }

  // Reconstruct disjoint minimal zero-sum subsets and settle each subset in (m - 1) transfers
  const transfers: TransferInstruction[] = [];
  let cursor = fullMask;
  while (cursor > 0) {
    const sub = choice[cursor];
    if (sub === 0) {
      return { transfers: greedySettleNodes(nonZero, memberMap), algorithmUsed: 'greedy' };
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
  return { transfers, algorithmUsed: 'exact_dp' };
}

/**
 * Computes raw pairwise debts (before simplification) from expenses + splits + paid settlements,
 * used in the UI to prove how many transfers Exact DP eliminated.
 */
function computeRawPairwiseDebts(
  memberMap: Map<string, TripMember>,
  expenses: Expense[],
  splitsByExpense: Map<string, ExpenseSplit[]>,
  paidSettlements: SettlementRecord[]
): TransferInstruction[] {
  const pairDebt = new Map<string, number>();

  for (const exp of expenses) {
    const expSplits = splitsByExpense.get(exp.id) ?? [];
    for (const split of expSplits) {
      if (split.member_id === exp.paid_by_member_id || split.share_minor <= 0) continue;
      const key = `${split.member_id}::${exp.paid_by_member_id}`;
      pairDebt.set(key, (pairDebt.get(key) ?? 0) + split.share_minor);
    }
  }

  // Apply paid settlements against direct pairwise debts
  for (const s of paidSettlements) {
    const key = `${s.from_member_id}::${s.to_member_id}`;
    pairDebt.set(key, (pairDebt.get(key) ?? 0) - s.amount_minor);
  }

  const rawDebts: TransferInstruction[] = [];
  for (const [key, amount] of pairDebt.entries()) {
    if (amount <= 0) continue;
    const [fromId, toId] = key.split('::');
    const fromM = memberMap.get(fromId);
    const toM = memberMap.get(toId);
    rawDebts.push({
      fromMemberId: fromId,
      fromName: fromM?.display_name ?? 'Member',
      toMemberId: toId,
      toName: toM?.display_name ?? 'Member',
      toUpiId: toM?.upi_id ?? null,
      amountMinor: amount,
    });
  }

  return rawDebts.sort((a, b) => b.amountMinor - a.amountMinor);
}

/**
 * Computes deterministic live member balances and provably minimal settlement transfers.
 */
export function computeSettlementAnalysis(
  members: TripMember[],
  expenses: Expense[],
  splits: ExpenseSplit[],
  settlements: SettlementRecord[] = []
): SettlementAnalysis {
  const memberMap = new Map(members.map((m) => [m.id, m]));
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

  let totalTripSpendMinor = 0;
  for (const exp of expenses) {
    totalTripSpendMinor += exp.amount_minor;
    paidExpenseMap.set(
      exp.paid_by_member_id,
      (paidExpenseMap.get(exp.paid_by_member_id) ?? 0) + exp.amount_minor
    );
  }

  const splitsByExpense = new Map<string, ExpenseSplit[]>();
  for (const s of splits) {
    const arr = splitsByExpense.get(s.expense_id) ?? [];
    arr.push(s);
    splitsByExpense.set(s.expense_id, arr);
    consumedExpenseMap.set(
      s.member_id,
      (consumedExpenseMap.get(s.member_id) ?? 0) + s.share_minor
    );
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
      netMinor: paidMinor - consumedMinor,
    };
  });

  const nonZeroNodes: NetNode[] = balances
    .filter((b) => b.netMinor !== 0)
    .map((b) => ({ memberId: b.memberId, amount: b.netMinor }));

  const { transfers, algorithmUsed } = exactSubsetSumDP(nonZeroNodes, memberMap);
  const rawDebts = computeRawPairwiseDebts(memberMap, expenses, splitsByExpense, paidSettlements);

  return {
    balances,
    transfers,
    rawDebtCount: rawDebts.length,
    rawDebts,
    algorithmUsed,
    totalTripSpendMinor,
  };
}
