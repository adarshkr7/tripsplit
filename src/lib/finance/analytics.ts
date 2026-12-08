import { evaluateMemberEligibility } from './eligibility';
import { computeEffectiveSplits } from './reconciliation';
import { computeSettlementAnalysis } from './settlement';
import type {
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  MemberBalance,
  OverrideReason,
  ReconciliationEvent,
  RouteStop,
  SettlementRecord,
  TripMember,
} from './types';

export interface CategoryBreakdownItem {
  category: ExpenseCategory;
  label: string;
  amountMinor: number;
  percentage: number;
}

export interface DaySpendingItem {
  date: string;
  label: string;
  amountMinor: number;
  cumulativeMinor: number;
}

export interface StopSpendingItem {
  stopId: string;
  stopName: string;
  amountMinor: number;
}

export interface MemberIncludedAuditRow {
  expenseId: string;
  title: string;
  date: string;
  category: ExpenseCategory;
  paidByName: string;
  totalMinor: number;
  paidByMeMinor: number;
  originalShareMinor: number;
  adjustmentDeltaMinor: number;
  effectiveShareMinor: number;
  netEffectMinor: number;
  overrideReason: OverrideReason | null;
  reconciliationNotes: { reason: string; createdAt: string; deltaMinor: number }[];
}

export interface MemberExcludedAuditRow {
  expenseId: string;
  title: string;
  date: string;
  category: ExpenseCategory;
  totalMinor: number;
  reasonLabel: string;
}

export interface MemberAuditSummary {
  included: MemberIncludedAuditRow[];
  excluded: MemberExcludedAuditRow[];
  totalPaidMinor: number;
  totalConsumedMinor: number;
  settlementsSentMinor: number;
  settlementsReceivedMinor: number;
  netMinor: number;
}

export interface TimelineTickSnapshot {
  tickIndex: number;
  key: string;
  label: string;
  subLabel: string;
  cutoffDate: string | null; // null for Final/All
  milestones: string[];
  totalSpendMinor: number;
  balances: MemberBalance[];
}

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  stay: 'Stay',
  food: 'Food',
  transport: 'Transport',
  activities: 'Activities',
  shopping: 'Shopping',
  other: 'Other',
};

export const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  stay: '#4f46e5',
  food: '#f97316',
  transport: '#0284c7',
  activities: '#10b981',
  shopping: '#ec4899',
  other: '#64748b',
};

export function computeCategoryBreakdown(expenses: Expense[]): CategoryBreakdownItem[] {
  const total = expenses.reduce((sum, e) => sum + e.amount_minor, 0);
  const byCat = new Map<ExpenseCategory, number>();
  const allCats: ExpenseCategory[] = ['stay', 'food', 'transport', 'activities', 'shopping', 'other'];
  for (const c of allCats) byCat.set(c, 0);

  for (const e of expenses) {
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount_minor);
  }

  return allCats
    .map((category) => {
      const amountMinor = byCat.get(category) ?? 0;
      return {
        category,
        label: CATEGORY_LABELS[category],
        amountMinor,
        percentage: total > 0 ? Math.round((amountMinor / total) * 1000) / 10 : 0,
      };
    })
    .filter((item) => item.amountMinor > 0);
}

export function computeDaySpendingTrend(expenses: Expense[]): DaySpendingItem[] {
  const byDay = new Map<string, number>();
  for (const e of expenses) {
    byDay.set(e.expense_date, (byDay.get(e.expense_date) ?? 0) + e.amount_minor);
  }

  const dates = [...byDay.keys()].sort();
  let cumulative = 0;
  return dates.map((date) => {
    const amountMinor = byDay.get(date) ?? 0;
    cumulative += amountMinor;
    const [, m, d] = date.split('-');
    return {
      date,
      label: `${d}/${m}`,
      amountMinor,
      cumulativeMinor: cumulative,
    };
  });
}

export function computeStopSpending(
  expenses: Expense[],
  stops: RouteStop[]
): StopSpendingItem[] {
  const stopMap = new Map(stops.map((s) => [s.id, s.name]));
  const byStop = new Map<string, number>();

  for (const e of expenses) {
    const key = e.stop_id && stopMap.has(e.stop_id) ? e.stop_id : '__general__';
    byStop.set(key, (byStop.get(key) ?? 0) + e.amount_minor);
  }

  const result: StopSpendingItem[] = [];
  for (const s of stops) {
    const amountMinor = byStop.get(s.id) ?? 0;
    if (amountMinor > 0) {
      result.push({ stopId: s.id, stopName: s.name, amountMinor });
    }
  }
  const general = byStop.get('__general__') ?? 0;
  if (general > 0) {
    result.push({ stopId: '__general__', stopName: 'General / Trip-wide', amountMinor: general });
  }
  return result;
}

export function computeMemberAuditBreakdown(
  memberId: string,
  members: TripMember[],
  expenses: Expense[],
  splits: ExpenseSplit[],
  adjustments: ExpenseSplitAdjustment[] = [],
  settlements: SettlementRecord[] = [],
  reconciliationEvents: ReconciliationEvent[] = [],
  tripStartDate?: string
): MemberAuditSummary {
  const memberName = new Map(members.map((m) => [m.id, m.display_name]));
  const eventMap = new Map(reconciliationEvents.map((ev) => [ev.id, ev]));
  const effectiveByExpense = computeEffectiveSplits(splits, adjustments);
  const targetMember = members.find((m) => m.id === memberId);

  const included: MemberIncludedAuditRow[] = [];
  const excluded: MemberExcludedAuditRow[] = [];

  let totalPaidMinor = 0;
  let totalConsumedMinor = 0;

  for (const exp of expenses) {
    const expMap = effectiveByExpense.get(exp.id);
    const detail = expMap?.get(memberId);
    const paidByMeMinor = exp.paid_by_member_id === memberId ? exp.amount_minor : 0;
    const effectiveShareMinor = detail?.effectiveMinor ?? 0;

    totalPaidMinor += paidByMeMinor;
    totalConsumedMinor += effectiveShareMinor;

    if (paidByMeMinor > 0 || effectiveShareMinor > 0) {
      const notes = adjustments
        .filter((a) => a.expense_id === exp.id && a.member_id === memberId && a.delta_minor !== 0)
        .map((a) => {
          const ev = eventMap.get(a.reconciliation_event_id);
          return {
            reason: ev?.reason || 'Admin date reconciliation',
            createdAt: ev?.created_at ?? a.created_at,
            deltaMinor: a.delta_minor,
          };
        });

      included.push({
        expenseId: exp.id,
        title: exp.title,
        date: exp.expense_date,
        category: exp.category,
        paidByName: memberName.get(exp.paid_by_member_id) ?? 'Member',
        totalMinor: exp.amount_minor,
        paidByMeMinor,
        originalShareMinor: detail?.originalMinor ?? 0,
        adjustmentDeltaMinor: detail?.adjustmentMinor ?? 0,
        effectiveShareMinor,
        netEffectMinor: paidByMeMinor - effectiveShareMinor,
        overrideReason: detail?.overrideReason ?? null,
        reconciliationNotes: notes,
      });
    } else if (targetMember) {
      const elig = evaluateMemberEligibility(
        [targetMember],
        exp.expense_date,
        exp.is_fixed_cost,
        tripStartDate
      )[0];
      const reasonLabel =
        elig.reason === 'late_joiner'
          ? `Joined ${targetMember.joined_at}`
          : elig.reason === 'early_leaver'
          ? `Left ${targetMember.left_at}`
          : 'Not in split';

      excluded.push({
        expenseId: exp.id,
        title: exp.title,
        date: exp.expense_date,
        category: exp.category,
        totalMinor: exp.amount_minor,
        reasonLabel,
      });
    }
  }

  let settlementsSentMinor = 0;
  let settlementsReceivedMinor = 0;
  for (const s of settlements) {
    if (s.status !== 'paid') continue;
    if (s.from_member_id === memberId) settlementsSentMinor += s.amount_minor;
    if (s.to_member_id === memberId) settlementsReceivedMinor += s.amount_minor;
  }

  const netMinor =
    totalPaidMinor - totalConsumedMinor + settlementsSentMinor - settlementsReceivedMinor;

  return {
    included,
    excluded,
    totalPaidMinor,
    totalConsumedMinor,
    settlementsSentMinor,
    settlementsReceivedMinor,
    netMinor,
  };
}

function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes the Effective Financial History timeline across Pre-Trip, Day 1..N, and Final/All.
 * Settlements only count on ticks at or after their `paid_at` date (`settled_at::date <= dayDate`),
 * ensuring post-trip settlements never alter mid-trip day snapshots.
 */
export function computeEffectiveFinancialTimeline(params: {
  tripStartDate: string;
  tripEndDate: string;
  members: TripMember[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  adjustments: ExpenseSplitAdjustment[];
  settlements: SettlementRecord[];
}): TimelineTickSnapshot[] {
  const {
    tripStartDate,
    tripEndDate,
    members,
    expenses,
    splits,
    adjustments,
    settlements,
  } = params;

  const ticks: TimelineTickSnapshot[] = [];

  const milestoneForDate = (dateIso: string, isPreTrip = false) => {
    const notes: string[] = [];
    for (const m of members) {
      if (isPreTrip) continue;
      if (m.joined_at === dateIso && m.joined_at > tripStartDate) {
        notes.push(`${m.display_name} joins`);
      }
      if (m.left_at === dateIso) {
        notes.push(`${m.display_name} leaves`);
      }
    }
    return notes;
  };

  // Tick 0: Pre-Trip (expenses strictly before tripStartDate)
  const preTripDayCutoff = addDaysIso(tripStartDate, -1);
  const preExpenses = expenses.filter((e) => e.expense_date < tripStartDate);
  const preSettlements = settlements.filter((s) => s.paid_at.slice(0, 10) < tripStartDate);
  const preAnalysis = computeSettlementAnalysis(
    members,
    preExpenses,
    splits,
    preSettlements,
    adjustments
  );
  ticks.push({
    tickIndex: 0,
    key: 'pre-trip',
    label: 'Pre-Trip',
    subLabel: `Before ${tripStartDate}`,
    cutoffDate: preTripDayCutoff,
    milestones: [],
    totalSpendMinor: preAnalysis.totalTripSpendMinor,
    balances: preAnalysis.balances,
  });

  // Day 1 .. Day N (capped safely at 60 days in case of unusual multi-month range)
  let cursorDate = tripStartDate;
  let dayNum = 1;
  while (cursorDate <= tripEndDate && dayNum <= 60) {
    const dayExpenses = expenses.filter((e) => e.expense_date <= cursorDate);
    const daySettlements = settlements.filter((s) => s.paid_at.slice(0, 10) <= cursorDate);
    const dayAnalysis = computeSettlementAnalysis(
      members,
      dayExpenses,
      splits,
      daySettlements,
      adjustments
    );
    ticks.push({
      tickIndex: ticks.length,
      key: `day-${dayNum}`,
      label: `Day ${dayNum}`,
      subLabel: cursorDate,
      cutoffDate: cursorDate,
      milestones: milestoneForDate(cursorDate),
      totalSpendMinor: dayAnalysis.totalTripSpendMinor,
      balances: dayAnalysis.balances,
    });
    cursorDate = addDaysIso(cursorDate, 1);
    dayNum += 1;
  }

  // Final / All tick (includes all expenses, adjustments, and post-trip settlements)
  const finalAnalysis = computeSettlementAnalysis(
    members,
    expenses,
    splits,
    settlements,
    adjustments
  );
  ticks.push({
    tickIndex: ticks.length,
    key: 'final',
    label: 'Final',
    subLabel: 'All expenses & settlements',
    cutoffDate: null,
    milestones: [],
    totalSpendMinor: finalAnalysis.totalTripSpendMinor,
    balances: finalAnalysis.balances,
  });

  return ticks;
}
