import { describe, expect, it } from 'vitest';
import { evaluateMemberEligibility } from '../eligibility';
import { generateKeyBetween } from '../fractional';
import { estimateLegMetrics } from '../haversine';
import { computeSettlementAnalysis } from '../settlement';
import {
  computeEqualSplits,
  computeWeightedSplits,
  parseCurrencyToMinor,
  validateExactSplits,
} from '../splitter';
import type { Expense, ExpenseSplit, TripMember } from '../types';

const makeMember = (
  id: string,
  name: string,
  joinedAt: string,
  leftAt: string | null = null,
  role: 'admin' | 'member' = 'member'
): TripMember => ({
  id,
  trip_id: 'trip-1',
  user_id: null,
  display_name: name,
  role,
  upi_id: `${name.toLowerCase()}@upi`,
  joined_at: joinedAt,
  left_at: leftAt,
  status: leftAt ? 'left' : 'active',
});

describe('TripSplit Deterministic Finance Engine (Section 5 & Section 9)', () => {
  it('Rajasthan Trip reference scenario: late joiner Neha excluded from Day 1-2, included on Day 4', () => {
    const aman = makeMember('m1', 'Aman', '2026-12-01', null, 'admin');
    const riya = makeMember('m2', 'Riya', '2026-12-01');
    const karan = makeMember('m3', 'Karan', '2026-12-01');
    const neha = makeMember('m4', 'Neha', '2026-12-04');
    const members = [aman, riya, karan, neha];

    // Day 1 Fixed Hotel (9000 INR)
    const day1Elig = evaluateMemberEligibility(members, '2026-12-01', true, '2026-12-01');
    expect(day1Elig.filter((e) => e.eligible).map((e) => e.member.display_name)).toEqual([
      'Aman',
      'Riya',
      'Karan',
    ]);
    expect(day1Elig.find((e) => e.member.id === 'm4')?.reason).toBe('late_joiner');

    // Day 4 Scooter (1200 INR) includes Neha automatically
    const day4Elig = evaluateMemberEligibility(members, '2026-12-04', false, '2026-12-01');
    expect(day4Elig.every((e) => e.eligible)).toBe(true);

    const expenses: Expense[] = [
      {
        id: 'e1',
        trip_id: 'trip-1',
        stop_id: null,
        title: 'Jaipur Hotel',
        category: 'stay',
        expense_date: '2026-12-01',
        paid_by_member_id: 'm1',
        split_type: 'equal',
        is_fixed_cost: true,
        amount_minor: 900000,
        original_currency: 'INR',
        original_amount_minor: 900000,
        fx_rate: 1,
        version: 1,
      },
      {
        id: 'e2',
        trip_id: 'trip-1',
        stop_id: null,
        title: 'Jaipur Dinner',
        category: 'food',
        expense_date: '2026-12-02',
        paid_by_member_id: 'm2',
        split_type: 'equal',
        is_fixed_cost: false,
        amount_minor: 240000,
        original_currency: 'INR',
        original_amount_minor: 240000,
        fx_rate: 1,
        version: 1,
      },
      {
        id: 'e3',
        trip_id: 'trip-1',
        stop_id: null,
        title: 'Pushkar Scooter',
        category: 'transport',
        expense_date: '2026-12-04',
        paid_by_member_id: 'm3',
        split_type: 'equal',
        is_fixed_cost: false,
        amount_minor: 120000,
        original_currency: 'INR',
        original_amount_minor: 120000,
        fx_rate: 1,
        version: 1,
      },
    ];

    const s1 = computeEqualSplits(900000, ['m1', 'm2', 'm3'], 'e1');
    const s2 = computeEqualSplits(240000, ['m1', 'm2', 'm3'], 'e2');
    const s3 = computeEqualSplits(120000, ['m1', 'm2', 'm3', 'm4'], 'e3');

    const splits: ExpenseSplit[] = [
      ...[...s1.entries()].map(([member_id, share_minor]) => ({
        expense_id: 'e1',
        member_id,
        share_minor,
        override_reason: null,
      })),
      ...[...s2.entries()].map(([member_id, share_minor]) => ({
        expense_id: 'e2',
        member_id,
        share_minor,
        override_reason: null,
      })),
      ...[...s3.entries()].map(([member_id, share_minor]) => ({
        expense_id: 'e3',
        member_id,
        share_minor,
        override_reason: null,
      })),
    ];

    const analysis = computeSettlementAnalysis(members, expenses, splits);
    expect(analysis.totalTripSpendMinor).toBe(1260000);
    expect(analysis.balances.find((b) => b.memberId === 'm1')?.netMinor).toBe(490000);
    expect(analysis.balances.find((b) => b.memberId === 'm2')?.netMinor).toBe(-170000);
    expect(analysis.balances.find((b) => b.memberId === 'm3')?.netMinor).toBe(-290000);
    expect(analysis.balances.find((b) => b.memberId === 'm4')?.netMinor).toBe(-30000);
    expect(analysis.transfers).toHaveLength(3);
  });

  it('Early leaver edge case: Karan leaves on Day 4, excluded from Day 5 expenses', () => {
    const members = [
      makeMember('m1', 'Aman', '2026-12-01'),
      makeMember('m3', 'Karan', '2026-12-01', '2026-12-04'),
      makeMember('m4', 'Neha', '2026-12-04'),
    ];
    const day5Elig = evaluateMemberEligibility(members, '2026-12-05', false, '2026-12-01');
    const karanStatus = day5Elig.find((e) => e.member.id === 'm3');
    expect(karanStatus?.eligible).toBe(false);
    expect(karanStatus?.reason).toBe('early_leaver');
    expect(karanStatus?.overrideReason).toBe('early_leaver_override');
  });

  it('Pre-trip fixed cost entered before start date includes Day-1 roster but excludes Day-4 joiner', () => {
    const members = [
      makeMember('m1', 'Aman', '2026-12-01'),
      makeMember('m2', 'Riya', '2026-12-01'),
      makeMember('m4', 'Neha', '2026-12-04'),
    ];
    const preTrip = evaluateMemberEligibility(members, '2026-11-28', true, '2026-12-01');
    expect(preTrip.filter((e) => e.eligible).map((e) => e.member.id)).toEqual(['m1', 'm2']);
  });

  it('Partial split & Payer included in split: self-owed share cancels cleanly', () => {
    const members = [
      makeMember('m1', 'Aman', '2026-12-01'),
      makeMember('m2', 'Riya', '2026-12-01'),
      makeMember('m3', 'Karan', '2026-12-01'),
    ];
    const exp: Expense = {
      id: 'exp-partial',
      trip_id: 'trip-1',
      stop_id: null,
      title: 'Coffee',
      category: 'food',
      expense_date: '2026-12-02',
      paid_by_member_id: 'm1',
      split_type: 'equal',
      is_fixed_cost: false,
      amount_minor: 100000, // 1000.00
      original_currency: 'INR',
      original_amount_minor: 100000,
      fx_rate: 1,
      version: 1,
    };
    const splits: ExpenseSplit[] = [
      { expense_id: 'exp-partial', member_id: 'm1', share_minor: 50000, override_reason: null },
      { expense_id: 'exp-partial', member_id: 'm2', share_minor: 50000, override_reason: null },
    ];
    const analysis = computeSettlementAnalysis(members, [exp], splits);
    expect(analysis.balances.find((b) => b.memberId === 'm1')?.netMinor).toBe(50000);
    expect(analysis.balances.find((b) => b.memberId === 'm2')?.netMinor).toBe(-50000);
    expect(analysis.balances.find((b) => b.memberId === 'm3')?.netMinor).toBe(0);
    expect(analysis.transfers).toEqual([
      {
        fromMemberId: 'm2',
        fromName: 'Riya',
        toMemberId: 'm1',
        toName: 'Aman',
        toUpiId: 'riya@upi'.replace('riya', 'aman'),
        amountMinor: 50000,
      },
    ]);
  });

  it('Zero-drift uneven rounding (100.00 / 3) sums strictly to total without alphabetical bias', () => {
    const totalMinor = parseCurrencyToMinor('100.00', 'INR');
    expect(totalMinor).toBe(10000);

    const single = computeEqualSplits(totalMinor, ['a', 'b', 'c'], 'exp-round-1');
    const sum = [...single.values()].reduce((acc, v) => acc + v, 0);
    expect(sum).toBe(10000);

    // Over 30 splits, FNV-1a rotation distributes pennies fairly (max variance <= 2 paise)
    const totals = new Map<string, number>([['a', 0], ['b', 0], ['c', 0]]);
    for (let i = 0; i < 30; i += 1) {
      const sp = computeEqualSplits(10000, ['a', 'b', 'c'], `exp-${i}`);
      for (const [k, v] of sp.entries()) {
        totals.set(k, (totals.get(k) ?? 0) + v);
      }
    }
    const vals = [...totals.values()];
    expect(vals.reduce((x, y) => x + y, 0)).toBe(300000);
    expect(Math.max(...vals) - Math.min(...vals)).toBeLessThanOrEqual(4);
  });

  it('Weighted splits (shares/percentage) & Exact validation enforce exact totals', () => {
    const weighted = computeWeightedSplits(
      10000,
      [
        { memberId: 'm1', weight: 2 },
        { memberId: 'm2', weight: 1 },
        { memberId: 'm3', weight: 1 },
      ],
      'w-1'
    );
    expect(weighted.get('m1')).toBe(5000);
    expect(weighted.get('m2')).toBe(2500);
    expect(weighted.get('m3')).toBe(2500);

    expect(
      validateExactSplits(10000, [
        { memberId: 'm1', shareMinor: 6000 },
        { memberId: 'm2', shareMinor: 4000 },
      ]).valid
    ).toBe(true);
    expect(
      validateExactSplits(10000, [
        { memberId: 'm1', shareMinor: 6000 },
        { memberId: 'm2', shareMinor: 3999 },
      ]).deltaMinor
    ).toBe(1);
  });

  it('Circular debts (A -> B -> C -> A) collapse completely in settlement', () => {
    const members = [
      makeMember('A', 'A', '2026-12-01'),
      makeMember('B', 'B', '2026-12-01'),
      makeMember('C', 'C', '2026-12-01'),
    ];
    const mkExp = (id: string, payer: string, amt: number): Expense => ({
      id,
      trip_id: 't1',
      stop_id: null,
      title: id,
      category: 'food',
      expense_date: '2026-12-01',
      paid_by_member_id: payer,
      split_type: 'exact',
      is_fixed_cost: false,
      amount_minor: amt,
      original_currency: 'INR',
      original_amount_minor: amt,
      fx_rate: 1,
      version: 1,
    });

    // Pure 500 cycle -> 0 transfers
    const pureRes = computeSettlementAnalysis(
      members,
      [mkExp('x1', 'B', 50000), mkExp('x2', 'C', 50000), mkExp('x3', 'A', 50000)],
      [
        { expense_id: 'x1', member_id: 'A', share_minor: 50000, override_reason: null },
        { expense_id: 'x2', member_id: 'B', share_minor: 50000, override_reason: null },
        { expense_id: 'x3', member_id: 'C', share_minor: 50000, override_reason: null },
      ]
    );
    expect(pureRes.transfers).toHaveLength(0);

    // Asymmetric 500 / 500 / 300 cycle -> collapses 3 debts into 1 transfer (A -> C 200)
    const asymRes = computeSettlementAnalysis(
      members,
      [mkExp('y1', 'B', 50000), mkExp('y2', 'C', 50000), mkExp('y3', 'A', 30000)],
      [
        { expense_id: 'y1', member_id: 'A', share_minor: 50000, override_reason: null },
        { expense_id: 'y2', member_id: 'B', share_minor: 50000, override_reason: null },
        { expense_id: 'y3', member_id: 'C', share_minor: 30000, override_reason: null },
      ]
    );
    expect(asymRes.rawDebtCount).toBe(3);
    expect(asymRes.transfers).toHaveLength(1);
    expect(asymRes.transfers[0]).toMatchObject({
      fromMemberId: 'A',
      toMemberId: 'C',
      amountMinor: 20000,
    });
  });

  it('Exact Subset-Sum Partition DP beats greedy on 5-person multi-creditor counterexample (3 vs 4 transfers)', () => {
    const members = [
      makeMember('A', 'A', '2026-12-01'),
      makeMember('B', 'B', '2026-12-01'),
      makeMember('C', 'C', '2026-12-01'),
      makeMember('D', 'D', '2026-12-01'),
      makeMember('E', 'E', '2026-12-01'),
    ];
    // Net balances: A:+60, B:-40, C:-20, D:+50, E:-50
    const expenses: Expense[] = [
      {
        id: 'g1',
        trip_id: 't1',
        stop_id: null,
        title: 'G1',
        category: 'stay',
        expense_date: '2026-12-01',
        paid_by_member_id: 'A',
        split_type: 'exact',
        is_fixed_cost: false,
        amount_minor: 6000,
        original_currency: 'INR',
        original_amount_minor: 6000,
        fx_rate: 1,
        version: 1,
      },
      {
        id: 'g2',
        trip_id: 't1',
        stop_id: null,
        title: 'G2',
        category: 'stay',
        expense_date: '2026-12-01',
        paid_by_member_id: 'D',
        split_type: 'exact',
        is_fixed_cost: false,
        amount_minor: 5000,
        original_currency: 'INR',
        original_amount_minor: 5000,
        fx_rate: 1,
        version: 1,
      },
    ];
    const splits: ExpenseSplit[] = [
      { expense_id: 'g1', member_id: 'B', share_minor: 4000, override_reason: null },
      { expense_id: 'g1', member_id: 'C', share_minor: 2000, override_reason: null },
      { expense_id: 'g2', member_id: 'E', share_minor: 5000, override_reason: null },
    ];
    const res = computeSettlementAnalysis(members, expenses, splits);
    expect(res.algorithmUsed).toBe('exact_dp');
    expect(res.transfers).toHaveLength(3);
  });

  it('Lexicographic fractional indexing inserts Ajmer cleanly between Jaipur and Pushkar in ASCII order', () => {
    const delhi = 'a0';
    const jaipur = 'a1';
    const pushkar = 'a2';
    const ajmer = generateKeyBetween(jaipur, pushkar);
    expect(delhi < jaipur).toBe(true);
    expect(jaipur < ajmer).toBe(true);
    expect(ajmer < pushkar).toBe(true);
  });

  it('Haversine fallback computes reasonable distance & ETA for Delhi -> Jaipur train', () => {
    const metrics = estimateLegMetrics(
      { lat: 28.6139, lng: 77.209 },
      { lat: 26.9124, lng: 75.7873 },
      'train'
    );
    expect(metrics.distanceKm).toBeGreaterThan(250);
    expect(metrics.distanceKm).toBeLessThan(320);
    expect(metrics.durationMins).toBeGreaterThan(200);
  });
});

import { computeEffectiveFinancialTimeline } from '../analytics';
import { checkRouteScheduleSanity } from '../haversine';
import { computeEffectiveSplits, previewMemberDateReconciliation } from '../reconciliation';
import { buildDebtSimplificationModel, solveMinimalSettlements } from '../settlement';
import type { ExpenseSplitAdjustment, RouteLeg, RouteStop, SettlementRecord } from '../types';

describe('Tier 0: Reconciliation Ledger, Bilateral Graph, Timeline & Schedule Sanity', () => {
  it('Reconciles member date changes via zero-sum adjustments without mutating original splits', () => {
    const aman = makeMember('m1', 'Aman', '2026-12-01', null, 'admin');
    const riya = makeMember('m2', 'Riya', '2026-12-01');
    const karan = makeMember('m3', 'Karan', '2026-12-01');
    const neha = makeMember('m4', 'Neha', '2026-12-04');
    const members = [aman, riya, karan, neha];

    const expenses: Expense[] = [
      {
        id: 'e1',
        trip_id: 't1',
        stop_id: null,
        title: 'Jaipur Hotel',
        category: 'stay',
        expense_date: '2026-12-01',
        paid_by_member_id: 'm1',
        split_type: 'equal',
        is_fixed_cost: true,
        amount_minor: 900000,
        original_currency: 'INR',
        original_amount_minor: 900000,
        fx_rate: 1,
        version: 1,
      },
      {
        id: 'e2',
        trip_id: 't1',
        stop_id: null,
        title: 'Jaipur Dinner',
        category: 'food',
        expense_date: '2026-12-02',
        paid_by_member_id: 'm2',
        split_type: 'equal',
        is_fixed_cost: false,
        amount_minor: 240000,
        original_currency: 'INR',
        original_amount_minor: 240000,
        fx_rate: 1,
        version: 1,
      },
    ];

    const originalSplits: ExpenseSplit[] = [
      { expense_id: 'e1', member_id: 'm1', share_minor: 300000, override_reason: null },
      { expense_id: 'e1', member_id: 'm2', share_minor: 300000, override_reason: null },
      { expense_id: 'e1', member_id: 'm3', share_minor: 300000, override_reason: null },
      { expense_id: 'e2', member_id: 'm1', share_minor: 80000, override_reason: null },
      { expense_id: 'e2', member_id: 'm2', share_minor: 80000, override_reason: null },
      { expense_id: 'e2', member_id: 'm3', share_minor: 80000, override_reason: null },
    ];

    // Admin moves Neha's join date back to Day 1
    const preview = previewMemberDateReconciliation({
      members,
      targetMemberId: 'm4',
      newJoinedAt: '2026-12-01',
      newLeftAt: null,
      tripStartDate: '2026-12-01',
      expenses,
      splits: originalSplits,
      adjustments: [],
    });

    expect(preview.affectedExpenses).toHaveLength(2);

    // Every expense's delta sum is strictly 0
    for (const exp of preview.affectedExpenses) {
      const sum = exp.memberDeltas.reduce((acc, d) => acc + d.deltaMinor, 0);
      expect(sum).toBe(0);
    }

    const adjRows: ExpenseSplitAdjustment[] = preview.adjustments.map((a, idx) => ({
      id: `adj-${idx}`,
      reconciliation_event_id: 'rev-1',
      trip_id: 't1',
      ...a,
      created_at: '2026-12-04T12:00:00Z',
    }));

    const effective = computeEffectiveSplits(originalSplits, adjRows);
    expect(effective.get('e1')?.get('m4')?.effectiveMinor).toBe(225000);
    expect(effective.get('e1')?.get('m1')?.effectiveMinor).toBe(225000);
    expect(effective.get('e2')?.get('m4')?.effectiveMinor).toBe(60000);
    // Original split row for m1 on e1 remains untouched
    expect(originalSplits[0].share_minor).toBe(300000);
  });

  it('Solves k=16 Exact Subset-Sum DP with k - K optimal transfers and bilateral flow conservation', () => {
    // 16 members grouped into 4 independent zero-sum subgroups of 4 => k=16, K=4 => optimal=12 transfers
    const members: TripMember[] = Array.from({ length: 16 }, (_, i) =>
      makeMember(`p${i}`, `P${i}`, '2026-12-01')
    );
    const nodes = [
      { memberId: 'p0', amount: 300 },
      { memberId: 'p1', amount: -100 },
      { memberId: 'p2', amount: -100 },
      { memberId: 'p3', amount: -100 },
      { memberId: 'p4', amount: 400 },
      { memberId: 'p5', amount: -200 },
      { memberId: 'p6', amount: -100 },
      { memberId: 'p7', amount: -100 },
      { memberId: 'p8', amount: 500 },
      { memberId: 'p9', amount: -250 },
      { memberId: 'p10', amount: -150 },
      { memberId: 'p11', amount: -100 },
      { memberId: 'p12', amount: 600 },
      { memberId: 'p13', amount: -300 },
      { memberId: 'p14', amount: -200 },
      { memberId: 'p15', amount: -100 },
    ];
    const map = new Map(members.map((m) => [m.id, m]));
    const solved = solveMinimalSettlements(nodes, map);
    expect(solved.algorithmUsed).toBe('exact_dp');
    expect(solved.kActiveMembers).toBe(16);
    expect(solved.kSubgroups).toBe(4);
    expect(solved.transfers).toHaveLength(12);
  });

  it('Timeline slider separates Pre-Trip, Day-N, and post-trip Day-7 settlement cleanly', () => {
    const aman = makeMember('m1', 'Aman', '2026-12-01', null, 'admin');
    const riya = makeMember('m2', 'Riya', '2026-12-01');
    const expenses: Expense[] = [
      {
        id: 'pre',
        trip_id: 't1',
        stop_id: null,
        title: 'Train Tickets',
        category: 'transport',
        expense_date: '2026-11-28',
        paid_by_member_id: 'm1',
        split_type: 'equal',
        is_fixed_cost: true,
        amount_minor: 200000,
        original_currency: 'INR',
        original_amount_minor: 200000,
        fx_rate: 1,
        version: 1,
      },
      {
        id: 'd2',
        trip_id: 't1',
        stop_id: null,
        title: 'Dinner',
        category: 'food',
        expense_date: '2026-12-02',
        paid_by_member_id: 'm2',
        split_type: 'equal',
        is_fixed_cost: false,
        amount_minor: 100000,
        original_currency: 'INR',
        original_amount_minor: 100000,
        fx_rate: 1,
        version: 1,
      },
    ];
    const splits: ExpenseSplit[] = [
      { expense_id: 'pre', member_id: 'm1', share_minor: 100000, override_reason: null },
      { expense_id: 'pre', member_id: 'm2', share_minor: 100000, override_reason: null },
      { expense_id: 'd2', member_id: 'm1', share_minor: 50000, override_reason: null },
      { expense_id: 'd2', member_id: 'm2', share_minor: 50000, override_reason: null },
    ];
    const settlements: SettlementRecord[] = [
      {
        id: 's1',
        trip_id: 't1',
        from_member_id: 'm2',
        to_member_id: 'm1',
        amount_minor: 50000,
        status: 'paid',
        payment_method: 'upi',
        reference_note: null,
        paid_at: '2026-12-07T10:00:00Z', // Day 7 post-trip
      },
    ];

    const timeline = computeEffectiveFinancialTimeline({
      tripStartDate: '2026-12-01',
      tripEndDate: '2026-12-06',
      members: [aman, riya],
      expenses,
      splits,
      adjustments: [],
      settlements,
    });

    const preTick = timeline.find((t) => t.key === 'pre-trip')!;
    expect(preTick.totalSpendMinor).toBe(200000);
    expect(preTick.balances.find((b) => b.memberId === 'm1')?.netMinor).toBe(100000);

    // Day 6 must NOT include Day-7 settlement
    const day6Tick = timeline.find((t) => t.key === 'day-6')!;
    expect(day6Tick.balances.find((b) => b.memberId === 'm1')?.netMinor).toBe(50000);

    // Final tick DOES include Day-7 settlement -> Aman net 0
    const finalTick = timeline.find((t) => t.key === 'final')!;
    expect(finalTick.balances.find((b) => b.memberId === 'm1')?.netMinor).toBe(0);
  });

  it('Detects cycles in bilateral graph and flags invalid route schedules', () => {
    const members = [
      makeMember('A', 'A', '2026-12-01'),
      makeMember('B', 'B', '2026-12-01'),
      makeMember('C', 'C', '2026-12-01'),
    ];
    const mkExp = (id: string, payer: string, amt: number): Expense => ({
      id,
      trip_id: 't1',
      stop_id: null,
      title: id,
      category: 'food',
      expense_date: '2026-12-01',
      paid_by_member_id: payer,
      split_type: 'exact',
      is_fixed_cost: false,
      amount_minor: amt,
      original_currency: 'INR',
      original_amount_minor: amt,
      fx_rate: 1,
      version: 1,
    });
    const model = buildDebtSimplificationModel(
      [mkExp('1', 'B', 5000), mkExp('2', 'C', 5000), mkExp('3', 'A', 4000)],
      [
        { expense_id: '1', member_id: 'A', share_minor: 5000, override_reason: null },
        { expense_id: '2', member_id: 'B', share_minor: 5000, override_reason: null },
        { expense_id: '3', member_id: 'C', share_minor: 4000, override_reason: null },
      ],
      [],
      [],
      members
    );
    expect(model.cycleEdgeKeys).toHaveLength(3);
    expect(model.transfers).toHaveLength(1);

    const stops: RouteStop[] = [
      {
        id: 's1',
        trip_id: 't1',
        name: 'Delhi',
        lat: 28.6139,
        lng: 77.209,
        sort_key: 'a0',
        arrival_at: '2026-12-01T10:00:00Z',
        departure_at: '2026-12-01T08:00:00Z', // Invalid: depart before arrive
        stay_duration_mins: 60,
        notes: '',
        version: 1,
      },
      {
        id: 's2',
        trip_id: 't1',
        name: 'Jaipur',
        lat: 26.9124,
        lng: 75.7873,
        sort_key: 'a1',
        arrival_at: '2026-12-01T09:00:00Z', // Too short for ~4.5h train
        departure_at: null,
        stay_duration_mins: 60,
        notes: '',
        version: 1,
      },
    ];
    const legs: RouteLeg[] = [
      {
        id: 'l1',
        trip_id: 't1',
        from_stop_id: 's1',
        to_stop_id: 's2',
        travel_mode: 'train',
        distance_km: 287,
        duration_mins: 278,
        polyline_geojson: null,
        version: 1,
      },
    ];
    const warnings = checkRouteScheduleSanity(stops, legs);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });
});

import { buildCsvDocument, sanitizeCsvCell } from '../csv';

describe('Tier 3: CSV Formula-Injection Hardening', () => {
  it('Neutralizes spreadsheet formula payloads starting with =, +, -, @, tab, or CR', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+1+1')).toBe('"\'+1+1"');
    expect(sanitizeCsvCell('-2*3')).toBe('"\'-2*3"');
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"');
    expect(sanitizeCsvCell('\tmalicious')).toBe('"\'\tmalicious"');
    expect(sanitizeCsvCell('\rmalicious')).toBe('"\'\rmalicious"');
    expect(sanitizeCsvCell('Jaipur Dinner')).toBe('"Jaipur Dinner"');

    const doc = buildCsvDocument(['Title', 'Amount'], [['=HYPERLINK("x")', '1200.00']]);
    expect(doc).toContain('"\'=HYPERLINK(""x"")"');
  });
});
