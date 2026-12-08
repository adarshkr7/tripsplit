import { evaluateMemberEligibility } from './eligibility';
import { computeEqualSplits, computeWeightedSplits } from './splitter';
import type {
  Expense,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  OverrideReason,
  TripMember,
} from './types';

export interface EffectiveSplitDetail {
  expenseId: string;
  memberId: string;
  originalMinor: number;
  adjustmentMinor: number;
  effectiveMinor: number;
  overrideReason: OverrideReason | null;
}

export interface ReconciliationPreviewMemberDelta {
  memberId: string;
  displayName: string;
  oldEffectiveMinor: number;
  newEffectiveMinor: number;
  deltaMinor: number;
}

export interface ReconciliationPreviewExpense {
  expenseId: string;
  title: string;
  expenseDate: string;
  amountMinor: number;
  memberDeltas: ReconciliationPreviewMemberDelta[];
}

export interface ReconciliationAdjustmentRow {
  expense_id: string;
  member_id: string;
  delta_minor: number;
}

export interface ReconciliationPreviewResult {
  affectedExpenses: ReconciliationPreviewExpense[];
  skippedOverriddenExpenses: { expenseId: string; title: string }[];
  adjustments: ReconciliationAdjustmentRow[];
  memberNetDeltas: { memberId: string; displayName: string; netDeltaMinor: number }[];
}

/**
 * Combines immutable `expense_splits` with append-only `expense_split_adjustments`.
 * Verifies zero-sum adjustments per expense and non-negative effective shares.
 */
export function computeEffectiveSplits(
  splits: ExpenseSplit[],
  adjustments: ExpenseSplitAdjustment[] = []
): Map<string, Map<string, EffectiveSplitDetail>> {
  const byExpense = new Map<string, Map<string, EffectiveSplitDetail>>();

  for (const s of splits) {
    let expMap = byExpense.get(s.expense_id);
    if (!expMap) {
      expMap = new Map();
      byExpense.set(s.expense_id, expMap);
    }
    expMap.set(s.member_id, {
      expenseId: s.expense_id,
      memberId: s.member_id,
      originalMinor: s.share_minor,
      adjustmentMinor: 0,
      effectiveMinor: s.share_minor,
      overrideReason: s.override_reason,
    });
  }

  const adjSumByExpense = new Map<string, number>();
  for (const adj of adjustments) {
    let expMap = byExpense.get(adj.expense_id);
    if (!expMap) {
      expMap = new Map();
      byExpense.set(adj.expense_id, expMap);
    }
    const existing = expMap.get(adj.member_id) ?? {
      expenseId: adj.expense_id,
      memberId: adj.member_id,
      originalMinor: 0,
      adjustmentMinor: 0,
      effectiveMinor: 0,
      overrideReason: null,
    };
    existing.adjustmentMinor += adj.delta_minor;
    existing.effectiveMinor = existing.originalMinor + existing.adjustmentMinor;
    expMap.set(adj.member_id, existing);

    adjSumByExpense.set(adj.expense_id, (adjSumByExpense.get(adj.expense_id) ?? 0) + adj.delta_minor);
  }

  for (const [expId, sum] of adjSumByExpense.entries()) {
    if (sum !== 0) {
      throw new Error(`Zero-sum invariant violated for expense ${expId}: sum=${sum}`);
    }
  }

  for (const expMap of byExpense.values()) {
    for (const detail of expMap.values()) {
      if (detail.effectiveMinor < 0) {
        throw new Error(
          `Negative effective split for expense ${detail.expenseId} member ${detail.memberId}`
        );
      }
    }
  }

  return byExpense;
}

/**
 * Computes deterministic zero-sum adjustment deltas when a Trip Admin updates a member's
 * `[joined_at, left_at]` dates, without touching historical `expense_splits` rows.
 */
export function previewMemberDateReconciliation(params: {
  members: TripMember[];
  targetMemberId: string;
  newJoinedAt: string;
  newLeftAt: string | null;
  tripStartDate: string;
  expenses: Expense[];
  splits: ExpenseSplit[];
  adjustments: ExpenseSplitAdjustment[];
}): ReconciliationPreviewResult {
  const {
    members,
    targetMemberId,
    newJoinedAt,
    newLeftAt,
    tripStartDate,
    expenses,
    splits,
    adjustments,
  } = params;

  const effectiveByExpense = computeEffectiveSplits(splits, adjustments);
  const memberMap = new Map(members.map((m) => [m.id, m]));

  const updatedMembers = members.map((m) =>
    m.id === targetMemberId
      ? {
          ...m,
          joined_at: newJoinedAt,
          left_at: newLeftAt,
          status: (newLeftAt ? 'left' : 'active') as 'active' | 'left',
        }
      : m
  );

  const affectedExpenses: ReconciliationPreviewExpense[] = [];
  const skippedOverriddenExpenses: { expenseId: string; title: string }[] = [];
  const adjustmentRows: ReconciliationAdjustmentRow[] = [];
  const netDeltaMap = new Map<string, number>(members.map((m) => [m.id, 0]));

  for (const exp of expenses) {
    const expMap = effectiveByExpense.get(exp.id) ?? new Map<string, EffectiveSplitDetail>();

    // Preserve any expense with explicit Admin override on the target member (or any overridden split)
    const hasOverride = [...expMap.values()].some((d) => d.overrideReason !== null);
    if (hasOverride) {
      const oldEligible = evaluateMemberEligibility(
        members,
        exp.expense_date,
        exp.is_fixed_cost,
        tripStartDate
      ).find((e) => e.member.id === targetMemberId)?.eligible;
      const newEligible = evaluateMemberEligibility(
        updatedMembers,
        exp.expense_date,
        exp.is_fixed_cost,
        tripStartDate
      ).find((e) => e.member.id === targetMemberId)?.eligible;
      if (oldEligible !== newEligible) {
        skippedOverriddenExpenses.push({ expenseId: exp.id, title: exp.title });
      }
      continue;
    }

    const oldEligList = evaluateMemberEligibility(
      members,
      exp.expense_date,
      exp.is_fixed_cost,
      tripStartDate
    );
    const newEligList = evaluateMemberEligibility(
      updatedMembers,
      exp.expense_date,
      exp.is_fixed_cost,
      tripStartDate
    );

    const oldTargetEligible = oldEligList.find((e) => e.member.id === targetMemberId)?.eligible ?? false;
    const newTargetEligible = newEligList.find((e) => e.member.id === targetMemberId)?.eligible ?? false;
    const targetCurrentlyHasShare = (expMap.get(targetMemberId)?.effectiveMinor ?? 0) > 0;

    // Only touch expenses where target's inclusion actually flips
    const shouldIncludeNow = newTargetEligible;
    if (oldTargetEligible === newTargetEligible && targetCurrentlyHasShare === shouldIncludeNow) {
      continue;
    }
    if (targetCurrentlyHasShare === shouldIncludeNow) {
      continue;
    }

    // Build new participant set: keep existing active participants + add/remove target
    const currentParticipants = [...expMap.entries()]
      .filter(([, d]) => d.effectiveMinor > 0)
      .map(([id]) => id);

    let nextParticipants: string[];
    if (shouldIncludeNow) {
      nextParticipants = [...new Set([...currentParticipants, targetMemberId])];
    } else {
      nextParticipants = currentParticipants.filter((id) => id !== targetMemberId);
    }

    // If removing target leaves zero participants, cannot auto-reconcile (skip safely)
    if (nextParticipants.length === 0) {
      skippedOverriddenExpenses.push({ expenseId: exp.id, title: exp.title });
      continue;
    }

    // Recompute shares deterministically across all affected participants
    let recomputedShares: Map<string, number>;
    if (exp.split_type === 'equal') {
      recomputedShares = computeEqualSplits(exp.amount_minor, nextParticipants, exp.id);
    } else {
      const weights = nextParticipants.map((id) => {
        const cur = expMap.get(id)?.effectiveMinor ?? 0;
        return {
          memberId: id,
          weight: cur > 0 ? cur : Math.max(1, Math.round(exp.amount_minor / nextParticipants.length)),
        };
      });
      recomputedShares = computeWeightedSplits(exp.amount_minor, weights, exp.id);
    }

    const allInvolved = [...new Set([...expMap.keys(), ...recomputedShares.keys()])];
    const memberDeltas: ReconciliationPreviewMemberDelta[] = [];

    for (const mId of allInvolved) {
      const oldEff = expMap.get(mId)?.effectiveMinor ?? 0;
      const newEff = recomputedShares.get(mId) ?? 0;
      const delta = newEff - oldEff;
      if (delta !== 0) {
        memberDeltas.push({
          memberId: mId,
          displayName: memberMap.get(mId)?.display_name ?? 'Member',
          oldEffectiveMinor: oldEff,
          newEffectiveMinor: newEff,
          deltaMinor: delta,
        });
        adjustmentRows.push({
          expense_id: exp.id,
          member_id: mId,
          delta_minor: delta,
        });
        // Consumed increased => net balance decreases by delta
        netDeltaMap.set(mId, (netDeltaMap.get(mId) ?? 0) - delta);
      }
    }

    if (memberDeltas.length > 0) {
      affectedExpenses.push({
        expenseId: exp.id,
        title: exp.title,
        expenseDate: exp.expense_date,
        amountMinor: exp.amount_minor,
        memberDeltas,
      });
    }
  }

  const memberNetDeltas = members
    .map((m) => ({
      memberId: m.id,
      displayName: m.display_name,
      netDeltaMinor: netDeltaMap.get(m.id) ?? 0,
    }))
    .filter((d) => d.netDeltaMinor !== 0);

  return {
    affectedExpenses,
    skippedOverriddenExpenses,
    adjustments: adjustmentRows,
    memberNetDeltas,
  };
}
