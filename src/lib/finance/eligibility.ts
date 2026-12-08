import type { IsoDateParts, KolkataInstant } from './date';
import type { OverrideReason, TripMember } from './types';
import {
  compareKolkataDate,
  isSameKolkataDate,
  parseIsoDateStrict,
  parseKolkataInstant,
  isKolkataInstantOnOrBefore,
} from './date';

export interface MemberEligibilityItem {
  member: TripMember;
  eligible: boolean;
  reason: 'active' | 'late_joiner' | 'early_leaver';
  overrideReason: OverrideReason | null;
  badgeText: string | null;
}

export interface EligibilityOptions {
  /** ISO timestamptz of when the expense was created (Kolkata). Used for the same-day minute guard. */
  expenseCreatedAt?: string;
  /** memberId -> joined_at datetime (Kolkata) overrides for the same-day minute guard. */
  joinedAtByMember?: Map<string, string>;
}

function parseMemberDate(member: TripMember, field: 'joined_at' | 'left_at'): IsoDateParts | null {
  const raw = member[field];
  if (!raw) return null;
  return parseIsoDateStrict(raw);
}

/**
 * Determines which trip members are eligible by default for an expense on `expenseDate`.
 *
 * Day-level rules:
 *   - Standard expense: `member.joined_at <= expenseDate && (!member.left_at || member.left_at >= expenseDate)`
 *   - Upfront fixed cost (`isFixedCost = true`): allows pre-trip bookings dated before `tripStartDate`
 *     to include Day-1 members (`member.joined_at <= tripStartDate`), while still excluding mid-trip
 *     late joiners and early leavers.
 *
 * Same-day minute guard (Asia/Kolkata):
 *   - If `joined_at_date === expense_date` and the expense is NOT a fixed cost, the member is included
 *     only when `joined_at <= expense.created_at`. This prevents a traveler who joins later in the day
 *     from being back-charged for an expense that occurred before they arrived.
 *   - Fixed advance costs bypass the same-day timestamp guard so pre-booked hotels/cabs include Day-1
 *     members regardless of the exact join time.
 */
export function evaluateMemberEligibility(
  members: TripMember[],
  expenseDate: string,
  isFixedCost: boolean,
  tripStartDate?: string,
  options: EligibilityOptions = {}
): MemberEligibilityItem[] {
  const expenseDay = parseIsoDateStrict(expenseDate);
  const startDay = tripStartDate ? parseIsoDateStrict(tripStartDate) : null;

  let expenseInstant: KolkataInstant | null = null;
  if (options.expenseCreatedAt) {
    try {
      expenseInstant = parseKolkataInstant(options.expenseCreatedAt);
    } catch {
      // Ignore unparseable created_at; fall back to day-level eligibility.
      expenseInstant = null;
    }
  }

  return members.map((member) => {
    const joinedDay = parseMemberDate(member, 'joined_at');
    const leftDay = parseMemberDate(member, 'left_at');

    // Early leaver: left before the expense date.
    if (leftDay && compareKolkataDate(leftDay, expenseDay) < 0) {
      return {
        member,
        eligible: false,
        reason: 'early_leaver',
        overrideReason: 'early_leaver_override',
        badgeText: `Left ${leftDay.iso}`,
      };
    }

    if (!joinedDay) {
      // joined_at is NOT NULL in the schema, but stay type-safe.
      return {
        member,
        eligible: true,
        reason: 'active',
        overrideReason: null,
        badgeText: null,
      };
    }

    // Fixed-cost pre-trip booking: Day-1 members remain eligible even when the
    // booking date precedes the trip start, but mid-trip late joiners are still excluded.
    const isPreTripFixedBooking =
      isFixedCost &&
      startDay != null &&
      compareKolkataDate(expenseDay, startDay) <= 0 &&
      compareKolkataDate(joinedDay, startDay) <= 0;

    const joinedAfterExpense = compareKolkataDate(expenseDay, joinedDay) < 0;

    if (joinedAfterExpense && !isPreTripFixedBooking) {
      return {
        member,
        eligible: false,
        reason: 'late_joiner',
        overrideReason: 'late_joiner_override',
        badgeText: `Joined ${joinedDay.iso}`,
      };
    }

    // Same-day minute-precision guard (Asia/Kolkata):
    // If the member joined on the same calendar day as the expense and the
    // expense is not a fixed cost, include them only when they joined at or
    // before the expense was created. Fixed advance costs bypass this guard.
    let sameDayMinuteBlocked = false;
    if (
      !joinedAfterExpense &&
      isSameKolkataDate(joinedDay, expenseDay) &&
      !isFixedCost &&
      expenseInstant
    ) {
      const joinedAtRaw = options.joinedAtByMember?.get(member.id) ?? member.joined_at;
      try {
        const joinedInstant = parseKolkataInstant(joinedAtRaw);
        if (!isKolkataInstantOnOrBefore(joinedInstant, expenseInstant)) {
          sameDayMinuteBlocked = true;
        }
      } catch {
        // Stored joined_at isn't a precise timestamp: fall back to day-level
        // eligibility (include the member for the day).
      }
    }

    if (sameDayMinuteBlocked) {
      return {
        member,
        eligible: false,
        reason: 'late_joiner',
        overrideReason: 'late_joiner_override',
        badgeText: `Joined ${joinedDay.iso} (after expense)`,
      };
    }

    return {
      member,
      eligible: true,
      reason: 'active',
      overrideReason: null,
      badgeText: null,
    };
  });
}
