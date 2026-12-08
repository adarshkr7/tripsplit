import type { OverrideReason, TripMember } from './types';

export interface MemberEligibilityItem {
  member: TripMember;
  eligible: boolean;
  reason: 'active' | 'late_joiner' | 'early_leaver';
  overrideReason: OverrideReason | null;
  badgeText: string | null;
}

/**
 * Determines which trip members are eligible by default for an expense on `expenseDate`.
 *
 * - Standard expense: `member.joined_at <= expenseDate && (!member.left_at || member.left_at >= expenseDate)`
 * - Upfront fixed cost (`isFixedCost = true`): allows pre-trip bookings dated before `tripStartDate`
 *   to include Day-1 members (`member.joined_at <= tripStartDate`), while still excluding mid-trip
 *   late joiners (`member.joined_at > expenseDate && member.joined_at > tripStartDate`) and early leavers.
 */
export function evaluateMemberEligibility(
  members: TripMember[],
  expenseDate: string,
  isFixedCost: boolean,
  tripStartDate?: string
): MemberEligibilityItem[] {
  return members.map((member) => {
    const leftBefore = Boolean(member.left_at && member.left_at < expenseDate);
    if (leftBefore) {
      return {
        member,
        eligible: false,
        reason: 'early_leaver',
        overrideReason: 'early_leaver_override',
        badgeText: `Left ${member.left_at}`,
      };
    }

    const joinedAfterExpense = member.joined_at > expenseDate;
    const isPreTripFixedBooking =
      isFixedCost &&
      Boolean(tripStartDate && expenseDate <= tripStartDate && member.joined_at <= tripStartDate);

    if (joinedAfterExpense && !isPreTripFixedBooking) {
      return {
        member,
        eligible: false,
        reason: 'late_joiner',
        overrideReason: 'late_joiner_override',
        badgeText: `Joined ${member.joined_at}`,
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
