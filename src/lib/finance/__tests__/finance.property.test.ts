import { describe, expect, it } from 'vitest';
import { computeSettlementAnalysis } from '../settlement';
import { computeEqualSplits, computeWeightedSplits } from '../splitter';
import type {
  Expense,
  ExpenseSplit,
  SettlementRecord,
  TripMember,
} from '../types';

/**
 * Deterministic Xorshift32 PRNG for reproducible fuzzing across thousands of random trips.
 */
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/**
 * Independent reference oracle (BFS / backtracking over disjoint zero-sum components)
 * used to cross-check Exact DP minimality on smaller graphs (k <= 10).
 */
function independentMinTransferCountOracle(nonZeroAmounts: number[]): number {
  const k = nonZeroAmounts.length;
  if (k === 0) return 0;

  // Find maximum number of non-empty disjoint zero-sum subsets via memoized DFS
  const memo = new Map<number, number>();
  const fullMask = (1 << k) - 1;

  function maxZeroSubsets(mask: number): number {
    if (mask === 0) return 0;
    const hit = memo.get(mask);
    if (hit !== undefined) return hit;

    const lsb = mask & -mask;
    let best = 1;
    // Enumerate all submasks of `mask` containing `lsb`
    for (let sub = mask; sub > 0; sub = (sub - 1) & mask) {
      if ((sub & lsb) === 0) continue;
      let sum = 0;
      for (let i = 0; i < k; i += 1) {
        if ((sub & (1 << i)) !== 0) sum += nonZeroAmounts[i];
      }
      if (sum === 0) {
        const rest = maxZeroSubsets(mask ^ sub);
        if (1 + rest > best) best = 1 + rest;
      }
    }
    memo.set(mask, best);
    return best;
  }

  const maxK = maxZeroSubsets(fullMask);
  return k - maxK;
}

describe('P1: Independent Property-Based Financial Verification (2,500+ random trials)', () => {
  it('Conserves money strictly, reaches zero post-settlement balances, and maintains integer precision across 2,000 random multi-expense trips', () => {
    const rng = createRng(20261208);
    const TRIALS = 2000;

    for (let trial = 0; trial < TRIALS; trial += 1) {
      const memberCount = trial < 1500 ? randInt(rng, 2, 12) : randInt(rng, 13, 22);
      const members: TripMember[] = Array.from({ length: memberCount }, (_, idx) => ({
        id: `m-${idx}`,
        trip_id: 'fuzz-trip',
        user_id: null,
        display_name: `User${idx}`,
        role: idx === 0 ? 'admin' : 'member',
        upi_id: `u${idx}@upi`,
        joined_at: '2026-12-01',
        left_at: null,
        status: 'active',
      }));

      const expenseCount = randInt(rng, 1, 18);
      const expenses: Expense[] = [];
      const splits: ExpenseSplit[] = [];

      for (let eIdx = 0; eIdx < expenseCount; eIdx += 1) {
        const amountMinor = randInt(rng, 1, 250000); // 0.01 to 2,500.00
        const payerIdx = randInt(rng, 0, memberCount - 1);
        const expId = `e-${trial}-${eIdx}`;

        // Pick a random non-empty subset of participants
        const participants: string[] = [];
        for (let mIdx = 0; mIdx < memberCount; mIdx += 1) {
          if (rng() < 0.65) participants.push(members[mIdx].id);
        }
        if (participants.length === 0) {
          participants.push(members[randInt(rng, 0, memberCount - 1)].id);
        }

        const useWeighted = rng() < 0.35;
        const shareMap = useWeighted
          ? computeWeightedSplits(
              amountMinor,
              participants.map((id) => ({ memberId: id, weight: randInt(rng, 1, 5) })),
              expId
            )
          : computeEqualSplits(amountMinor, participants, expId);

        let splitSum = 0;
        for (const [memberId, shareMinor] of shareMap.entries()) {
          expect(Number.isSafeInteger(shareMinor)).toBe(true);
          expect(shareMinor).toBeGreaterThanOrEqual(0);
          splitSum += shareMinor;
          splits.push({
            expense_id: expId,
            member_id: memberId,
            share_minor: shareMinor,
            override_reason: null,
          });
        }
        // Invariant: exact integer conservation per expense
        expect(splitSum).toBe(amountMinor);

        expenses.push({
          id: expId,
          trip_id: 'fuzz-trip',
          stop_id: null,
          title: `Exp ${eIdx}`,
          category: 'food',
          expense_date: '2026-12-02',
          paid_by_member_id: members[payerIdx].id,
          split_type: useWeighted ? 'shares' : 'equal',
          is_fixed_cost: false,
          amount_minor: amountMinor,
          original_currency: 'INR',
          original_amount_minor: amountMinor,
          fx_rate: 1,
          version: 1,
        });
      }

      // Optionally include 0..2 partial settlements
      const settlements: SettlementRecord[] = [];
      if (rng() < 0.4 && memberCount >= 2) {
        const sCount = randInt(rng, 1, 2);
        for (let s = 0; s < sCount; s += 1) {
          const fromIdx = randInt(rng, 0, memberCount - 1);
          let toIdx = randInt(rng, 0, memberCount - 1);
          if (toIdx === fromIdx) toIdx = (fromIdx + 1) % memberCount;
          settlements.push({
            id: `s-${trial}-${s}`,
            trip_id: 'fuzz-trip',
            from_member_id: members[fromIdx].id,
            to_member_id: members[toIdx].id,
            amount_minor: randInt(rng, 100, 15000),
            status: 'paid',
            payment_method: 'upi',
            reference_note: null,
            paid_at: '2026-12-03T10:00:00Z',
          });
        }
      }

      const analysis = computeSettlementAnalysis(members, expenses, splits, settlements);

      // 0. Bilateral graph flow conservation: sum(incoming) - sum(outgoing) === net[m]
      for (const b of analysis.balances) {
        let bilateralFlow = 0;
        for (const edge of analysis.bilateralEdges) {
          if (edge.toMemberId === b.memberId) bilateralFlow += edge.amountMinor;
          if (edge.fromMemberId === b.memberId) bilateralFlow -= edge.amountMinor;
        }
        expect(bilateralFlow).toBe(b.netMinor);
      }

      // 1. Conservation of money & integer precision
      let totalPaid = 0;
      let totalConsumed = 0;
      let netSum = 0;
      for (const b of analysis.balances) {
        expect(Number.isSafeInteger(b.paidMinor)).toBe(true);
        expect(Number.isSafeInteger(b.consumedMinor)).toBe(true);
        expect(Number.isSafeInteger(b.netMinor)).toBe(true);
        expect(b.netMinor).toBe(b.paidMinor - b.consumedMinor);
        totalPaid += b.paidMinor;
        totalConsumed += b.consumedMinor;
        netSum += b.netMinor;
      }
      expect(totalPaid).toBe(totalConsumed);
      expect(netSum).toBe(0);

      // 2. Apply all transfers and assert every member settles strictly to 0
      const simulatedNet = new Map(analysis.balances.map((b) => [b.memberId, b.netMinor]));
      const nonZeroCount = analysis.balances.filter((b) => b.netMinor !== 0).length;

      for (const t of analysis.transfers) {
        expect(Number.isSafeInteger(t.amountMinor)).toBe(true);
        expect(t.amountMinor).toBeGreaterThan(0);
        expect(t.fromMemberId).not.toBe(t.toMemberId);
        // Debtor pays (+), Creditor receives (-)
        simulatedNet.set(t.fromMemberId, (simulatedNet.get(t.fromMemberId) ?? 0) + t.amountMinor);
        simulatedNet.set(t.toMemberId, (simulatedNet.get(t.toMemberId) ?? 0) - t.amountMinor);
      }

      for (const finalBal of simulatedNet.values()) {
        expect(finalBal).toBe(0);
      }

      // 3. Upper bound on transfer count
      if (nonZeroCount > 0) {
        expect(analysis.transfers.length).toBeLessThanOrEqual(nonZeroCount - 1);
      } else {
        expect(analysis.transfers.length).toBe(0);
      }
    }
  });

  it('Matches an independent minimum-transfer DFS oracle across 500 random multi-subgroup balance sets (k <= 9)', () => {
    const rng = createRng(99887766);

    for (let trial = 0; trial < 500; trial += 1) {
      // Construct 2 to 3 independent zero-sum subgroups shuffled together to stress-test Exact DP
      const subgroupCount = randInt(rng, 2, 3);
      const balances: number[] = [];

      for (let g = 0; g < subgroupCount; g += 1) {
        const size = randInt(rng, 2, 3);
        let running = 0;
        for (let i = 0; i < size - 1; i += 1) {
          const val = randInt(rng, -5000, 5000) || 100;
          balances.push(val);
          running += val;
        }
        balances.push(-running);
      }

      // Filter non-zero
      const nonZero = balances.filter((v) => v !== 0);
      if (nonZero.length > 9 || nonZero.length < 2) continue;

      // Build synthetic expenses realizing these exact net balances
      const members: TripMember[] = nonZero.map((_, idx) => ({
        id: `m-${idx}`,
        trip_id: 'dp-oracle',
        user_id: null,
        display_name: `M${idx}`,
        role: 'member',
        upi_id: null,
        joined_at: '2026-12-01',
        left_at: null,
        status: 'active',
      }));

      // Create synthetic expenses from each debtor to a dummy central hub or directly via positive/negative splits
      const expenses: Expense[] = [];
      const splits: ExpenseSplit[] = [];
      const totalPositive = nonZero.filter((v) => v > 0).reduce((a, b) => a + b, 0);

      // Each creditor i paid (nonZero[i]) and consumed 0; each debtor j paid 0 and consumed (-nonZero[j])
      const creditors = nonZero
        .map((amt, idx) => ({ idx, amt }))
        .filter((x) => x.amt > 0);
      const debtors = nonZero
        .map((amt, idx) => ({ idx, amt: -amt }))
        .filter((x) => x.amt > 0);

      // Assign debtor shares proportionally across creditor expenses greedily just to build valid expense rows
      let dIdx = 0;
      let dRem = debtors[0].amt;
      for (const cred of creditors) {
        let cRem = cred.amt;
        const expId = `dp-exp-${trial}-${cred.idx}`;
        const expSplits: ExpenseSplit[] = [];
        while (cRem > 0 && dIdx < debtors.length) {
          const take = Math.min(cRem, dRem);
          expSplits.push({
            expense_id: expId,
            member_id: members[debtors[dIdx].idx].id,
            share_minor: take,
            override_reason: null,
          });
          cRem -= take;
          dRem -= take;
          if (dRem === 0) {
            dIdx += 1;
            if (dIdx < debtors.length) dRem = debtors[dIdx].amt;
          }
        }
        expenses.push({
          id: expId,
          trip_id: 'dp-oracle',
          stop_id: null,
          title: expId,
          category: 'other',
          expense_date: '2026-12-01',
          paid_by_member_id: members[cred.idx].id,
          split_type: 'exact',
          is_fixed_cost: false,
          amount_minor: cred.amt,
          original_currency: 'INR',
          original_amount_minor: cred.amt,
          fx_rate: 1,
          version: 1,
        });
        splits.push(...expSplits);
      }

      const analysis = computeSettlementAnalysis(members, expenses, splits);
      expect(analysis.totalTripSpendMinor).toBe(totalPositive);
      expect(analysis.algorithmUsed).toBe('exact_dp');

      const oracleOptimalCount = independentMinTransferCountOracle(nonZero);
      expect(analysis.transfers.length).toBe(oracleOptimalCount);
    }
  });
});
