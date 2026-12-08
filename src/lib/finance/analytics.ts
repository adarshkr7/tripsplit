import type {
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  RouteStop,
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
  splits: ExpenseSplit[]
) {
  const memberName = new Map(members.map((m) => [m.id, m.display_name]));
  const splitByExpense = new Map<string, ExpenseSplit>();
  for (const s of splits) {
    if (s.member_id === memberId) {
      splitByExpense.set(s.expense_id, s);
    }
  }

  return expenses
    .map((exp) => {
      const paidByMe = exp.paid_by_member_id === memberId ? exp.amount_minor : 0;
      const mySplit = splitByExpense.get(exp.id);
      const consumedByMe = mySplit?.share_minor ?? 0;
      if (paidByMe === 0 && consumedByMe === 0) return null;
      return {
        expenseId: exp.id,
        title: exp.title,
        date: exp.expense_date,
        category: exp.category,
        paidByName: memberName.get(exp.paid_by_member_id) ?? 'Member',
        totalMinor: exp.amount_minor,
        paidByMeMinor: paidByMe,
        consumedByMeMinor: consumedByMe,
        netEffectMinor: paidByMe - consumedByMe,
        overrideReason: mySplit?.override_reason ?? null,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
}
