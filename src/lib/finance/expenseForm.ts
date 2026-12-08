/**
 * Pure deterministic helpers shared by expense creation & quick-scan drawers.
 * Zero React, Next, or Supabase imports.
 */

import type { ExpenseCategory } from './types';

export const EXPENSE_CATEGORIES: ReadonlyArray<{ value: ExpenseCategory; label: string }> = [
  { value: 'food', label: 'Food' },
  { value: 'stay', label: 'Stay' },
  { value: 'transport', label: 'Transport' },
  { value: 'activities', label: 'Activities' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'other', label: 'Other' },
];

export interface StopScheduleRef {
  id: string;
  arrival_at?: string | null;
  departure_at?: string | null;
}

export interface TripDateWindow {
  start_date: string;
  end_date: string;
}

/**
 * Selects the route stop most likely visited on `dateIso` using explicit
 * arrival/departure windows first, falling back to linear timeline interpolation.
 */
export function inferStopForDate(
  dateIso: string,
  stops: ReadonlyArray<StopScheduleRef>,
  trip: TripDateWindow
): string {
  if (stops.length === 0) return '';
  const dated = stops.find(
    (s) =>
      s.arrival_at &&
      s.arrival_at.slice(0, 10) <= dateIso &&
      (!s.departure_at || s.departure_at.slice(0, 10) >= dateIso)
  );
  if (dated) return dated.id;
  if (dateIso <= trip.start_date) return stops[0].id;
  if (dateIso >= trip.end_date) return stops[stops.length - 1].id;

  const startMs = Date.parse(`${trip.start_date}T00:00:00Z`);
  const endMs = Date.parse(`${trip.end_date}T00:00:00Z`);
  const curMs = Date.parse(`${dateIso}T00:00:00Z`);
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs && Number.isFinite(curMs)) {
    const ratio = Math.max(0, Math.min(1, (curMs - startMs) / (endMs - startMs)));
    const idx = Math.min(stops.length - 1, Math.round(ratio * (stops.length - 1)));
    return stops[idx].id;
  }
  return '';
}

export interface DuplicateCandidate {
  id: string;
  title: string;
  amount_minor: number;
  category: ExpenseCategory;
  created_at?: string | null;
}

/**
 * Detects an existing expense with identical minor-unit amount & category created
 * within the last 2 hours relative to `referenceMs`.
 */
export function findRecentDuplicateExpense<T extends DuplicateCandidate>(
  existingExpenses: ReadonlyArray<T>,
  amountMinor: number,
  category: ExpenseCategory,
  referenceMs: number,
  isEditing = false
): T | null {
  if (isEditing || amountMinor <= 0) return null;
  const twoHoursMs = 2 * 60 * 60 * 1000;
  return (
    existingExpenses.find((e) => {
      if (e.amount_minor !== amountMinor || e.category !== category || !e.created_at) {
        return false;
      }
      const createdMs = Date.parse(e.created_at);
      return Number.isFinite(createdMs) && Math.abs(referenceMs - createdMs) <= twoHoursMs;
    }) ?? null
  );
}

/**
 * Clamps `todayIso` to the trip date window when outside `[start_date, end_date]`.
 */
export function getDefaultExpenseDate(
  tripStartDate: string,
  tripEndDate: string,
  todayIso: string
): string {
  return todayIso >= tripStartDate && todayIso <= tripEndDate ? todayIso : tripStartDate;
}
