/**
 * Strict, timezone-safe calendar-date utilities for TripSplit finance logic.
 *
 * All parsing is component-based: a string is accepted only if it matches
 * `YYYY-MM-DD` and its year/month/day round-trip identically through a UTC
 * Date (this rejects `2026-02-30`, `2026-04-31`, `2026-13-01`, etc. that the
 * `Date` constructor would silently roll forward).
 *
 * All trip-day comparisons are performed on explicit `Asia/Kolkata` calendar
 * days (UTC+05:30, no DST), so results never depend on the ambient server or
 * browser timezone. Zero dependencies on React/Next/Supabase -- 100% pure.
 */

export interface IsoDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  iso: string; // normalized YYYY-MM-DD
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const DAYS_PER_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_PER_MONTH[month - 1];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Parses and strictly validates a `YYYY-MM-DD` calendar date.
 * Throws on malformed strings or impossible calendar dates (e.g. `2026-02-30`).
 */
export function parseIsoDateStrict(input: unknown): IsoDateParts {
  if (typeof input !== 'string') {
    throw new Error(`Invalid date: expected a YYYY-MM-DD string, got ${input == null ? input : typeof input}`);
  }

  const m = DATE_RE.exec(input);
  if (!m) {
    throw new Error(`Invalid date format: "${input}" (expected YYYY-MM-DD)`);
  }

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);

  if (month < 1 || month > 12) {
    throw new Error(`Invalid date: "${input}" (month must be 01-12)`);
  }

  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Invalid date: "${input}" (day out of range for ${year}-${pad2(month)})`);
  }

  // Round-trip guard: a UTC Date built from these components must reproduce them
  // exactly. This catches any calendar edge the range check above might miss.
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid date: "${input}" (calendar date does not round-trip)`);
  }

  return {
    year,
    month,
    day,
    iso: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

/**
 * Compares two `IsoDateParts` in explicit `Asia/Kolkata` calendar-day order.
 * Returns -1 / 0 / 1. No timezone conversion is needed because Kolkata has no
 * DST and both operands are already normalized Kolkata calendar dates.
 */
export function compareKolkataDate(a: IsoDateParts, b: IsoDateParts): number {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return 0;
}

export function isKolkataDateOnOrBefore(a: IsoDateParts, b: IsoDateParts): boolean {
  return compareKolkataDate(a, b) <= 0;
}

export function isKolkataDateOnOrAfter(a: IsoDateParts, b: IsoDateParts): boolean {
  return compareKolkataDate(a, b) >= 0;
}

export function isSameKolkataDate(a: IsoDateParts, b: IsoDateParts): boolean {
  return compareKolkataDate(a, b) === 0;
}

/**
 * Converts an `HH:mm` (24h) time into minutes since Kolkata midnight.
 * Used for the same-day minute-precision join guard.
 */
export function hhmmToKolkataMinutes(time: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) throw new Error(`Invalid time: "${time}" (expected HH:mm)`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Invalid time: "${time}" (hour 0-23, minute 0-59)`);
  }
  return hour * 60 + minute;
}

/**
 * Parses an ISO timestamp (`YYYY-MM-DDTHH:mm` or `...THH:mm:ss`) into
 * Kolkata date parts plus minutes-since-midnight, for minute-precision guards.
 * Throws if the date portion is invalid.
 */
export interface KolkataInstant {
  date: IsoDateParts;
  minutes: number; // 0 .. 1439
  iso: string;
}

export function parseKolkataInstant(input: string): KolkataInstant {
  const datePart = input.slice(0, 10);
  const date = parseIsoDateStrict(datePart);
  const timePart = input.slice(11, 16); // HH:mm
  const minutes = hhmmToKolkataMinutes(timePart);
  return { date, minutes, iso: date.iso };
}

/**
 * Minute-precision comparison of two Kolkata instants.
 * Returns -1 / 0 / 1 (`a` vs `b`). Compares the calendar date first, then the
 * time-of-day, so it is safe for same-day ordering (e.g. joined_at vs
 * expense.created_at).
 */
export function compareKolkataInstant(a: KolkataInstant, b: KolkataInstant): number {
  const c = compareKolkataDate(a.date, b.date);
  if (c !== 0) return c;
  if (a.minutes !== b.minutes) return a.minutes < b.minutes ? -1 : 1;
  return 0;
}

export function isKolkataInstantOnOrBefore(a: KolkataInstant, b: KolkataInstant): boolean {
  return compareKolkataInstant(a, b) <= 0;
}

/**
 * Today's date in `Asia/Kolkata` (UTC+05:30), computed without relying on the
 * local timezone. Safe to call in browsers and serverless functions.
 */
export function todayKolkata(): IsoDateParts {
  const now = new Date();
  // Kolkata offset = +5:30 = +19800 seconds = +19800000 ms.
  const kolkataMs = now.getTime() + 5 * 60 * 60 * 1000 + 30 * 60 * 1000;
  const d = new Date(kolkataMs);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    iso: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
  };
}
