import { describe, expect, it } from 'vitest';
import {
  EXPENSE_CATEGORIES,
  findRecentDuplicateExpense,
  getDefaultExpenseDate,
  inferStopForDate,
} from '../expenseForm';

describe('expenseForm helpers', () => {
  it('defines all 6 canonical expense categories cleanly', () => {
    expect(EXPENSE_CATEGORIES.map((c) => c.value)).toEqual([
      'food',
      'stay',
      'transport',
      'activities',
      'shopping',
      'other',
    ]);
  });

  it('infers stop by explicit schedule window or timeline ratio', () => {
    const trip = { start_date: '2026-12-01', end_date: '2026-12-05' };
    const stops = [
      { id: 's1', arrival_at: '2026-12-01T08:00:00Z', departure_at: '2026-12-02T10:00:00Z' },
      { id: 's2', arrival_at: null, departure_at: null },
      { id: 's3', arrival_at: '2026-12-05T12:00:00Z', departure_at: null },
    ];
    expect(inferStopForDate('2026-12-02', stops, trip)).toBe('s1');
    expect(inferStopForDate('2026-12-03', stops, trip)).toBe('s2');
    expect(inferStopForDate('2026-12-06', stops, trip)).toBe('s3');
    expect(inferStopForDate('2026-12-03', [], trip)).toBe('');
  });

  it('detects matching category+amount duplicate within 2 hours', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const expenses = [
      {
        id: 'e1',
        title: 'Dinner',
        amount_minor: 50000,
        category: 'food' as const,
        created_at: '2026-12-02T10:30:00Z',
      },
      {
        id: 'e2',
        title: 'Old hotel',
        amount_minor: 50000,
        category: 'stay' as const,
        created_at: '2026-12-02T11:30:00Z',
      },
    ];
    expect(findRecentDuplicateExpense(expenses, 50000, 'food', now)?.id).toBe('e1');
    expect(findRecentDuplicateExpense(expenses, 50000, 'food', now, true)).toBeNull();
    expect(findRecentDuplicateExpense(expenses, 50000, 'transport', now)).toBeNull();
  });

  it('clamps default expense date inside the trip date window', () => {
    expect(getDefaultExpenseDate('2026-12-01', '2026-12-07', '2026-12-03')).toBe('2026-12-03');
    expect(getDefaultExpenseDate('2026-12-01', '2026-12-07', '2026-11-20')).toBe('2026-12-01');
  });
});
