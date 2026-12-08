/**
 * Pure, deterministic three-way field-level merge for concurrent expense edits.
 *
 * Given a `base` (last known server version), a `local` draft, and a `remote`
 * (current server) version of an expense, it:
 *   * Auto-merges disjoint field edits (A edited `title`, B edited `category`
 *     → both changes survive).
 *   * Auto-resolves same-field edits when both sides arrived at the same value.
 *   * Flags true collisions (same field changed differently) for user resolution
 *     via Keep Mine / Take Theirs / Edit Merged.
 *
 * Zero dependencies on React/Next/Supabase -- 100% pure TypeScript.
 */

export type ExpenseField =
  | 'title'
  | 'category'
  | 'amount_minor'
  | 'expense_date'
  | 'split_type'
  | 'is_fixed_cost'
  | 'paid_by_member_id'
  | 'stop_id'
  | 'splits';

export interface ExpenseDraft {
  title: string;
  category: string;
  amount_minor: number;
  expense_date: string;
  split_type: string;
  is_fixed_cost: boolean;
  paid_by_member_id: string;
  stop_id: string | null;
  splits: Array<{ member_id: string; share_minor: number }>;
}

export interface ConflictDecision {
  kind: 'keep_mine' | 'take_theirs' | 'edit_merged';
  /** Required when kind === 'edit_merged'; the user's custom merged value. */
  mergedValue?: unknown;
}

export interface FieldConflict {
  field: ExpenseField;
  base: unknown;
  local: unknown;
  remote: unknown;
}

export interface MergeResult {
  /** The merged expense draft. Unresolved conflicts fall back to `local`. */
  merged: ExpenseDraft;
  /** Fields that need user resolution (unresolved true collisions). */
  conflicts: FieldConflict[];
  /** Fields that were auto-merged because only one side changed them. */
  autoMerged: ExpenseField[];
  /** True when there are no unresolved collisions. */
  clean: boolean;
}

const ALL_FIELDS: ExpenseField[] = [
  'title',
  'category',
  'amount_minor',
  'expense_date',
  'split_type',
  'is_fixed_cost',
  'paid_by_member_id',
  'stop_id',
  'splits',
];

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) return false;
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as Record<string, unknown>);
    const kb = Object.keys(b as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!(k in (b as Record<string, unknown>))) return false;
      if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
    }
    return true;
  }
  return false;
}

function getField(draft: ExpenseDraft, field: ExpenseField): unknown {
  switch (field) {
    case 'title': return draft.title;
    case 'category': return draft.category;
    case 'amount_minor': return draft.amount_minor;
    case 'expense_date': return draft.expense_date;
    case 'split_type': return draft.split_type;
    case 'is_fixed_cost': return draft.is_fixed_cost;
    case 'paid_by_member_id': return draft.paid_by_member_id;
    case 'stop_id': return draft.stop_id;
    case 'splits': return draft.splits;
  }
}

function setField(draft: ExpenseDraft, field: ExpenseField, value: unknown): ExpenseDraft {
  const next = { ...draft };
  switch (field) {
    case 'title': (next as ExpenseDraft).title = value as string; break;
    case 'category': (next as ExpenseDraft).category = value as string; break;
    case 'amount_minor': (next as ExpenseDraft).amount_minor = value as number; break;
    case 'expense_date': (next as ExpenseDraft).expense_date = value as string; break;
    case 'split_type': (next as ExpenseDraft).split_type = value as string; break;
    case 'is_fixed_cost': (next as ExpenseDraft).is_fixed_cost = value as boolean; break;
    case 'paid_by_member_id': (next as ExpenseDraft).paid_by_member_id = value as string; break;
    case 'stop_id': (next as ExpenseDraft).stop_id = value as string | null; break;
    case 'splits': (next as ExpenseDraft).splits = value as ExpenseDraft['splits']; break;
  }
  return next;
}

export function mergeExpenseVersions(params: {
  base: ExpenseDraft;
  local: ExpenseDraft;
  remote: ExpenseDraft;
  decisions?: Record<ExpenseField, ConflictDecision>;
}): MergeResult {
  const { base, local, remote, decisions = {} as Record<ExpenseField, ConflictDecision> } = params;
  let merged: ExpenseDraft = { ...base };
  const conflicts: FieldConflict[] = [];
  const autoMerged: ExpenseField[] = [];

  for (const field of ALL_FIELDS) {
    const baseValue = getField(base, field);
    const localValue = getField(local, field);
    const remoteValue = getField(remote, field);

    const localChanged = !deepEqual(localValue, baseValue);
    const remoteChanged = !deepEqual(remoteValue, baseValue);

    if (!localChanged && !remoteChanged) {
      // Unchanged on both sides: keep base.
      continue;
    }

    if (localChanged && !remoteChanged) {
      // Only local edited this field: take local.
      merged = setField(merged, field, localValue);
      autoMerged.push(field);
      continue;
    }

    if (!localChanged && remoteChanged) {
      // Only remote edited this field: take remote.
      merged = setField(merged, field, remoteValue);
      autoMerged.push(field);
      continue;
    }

    // Both sides changed the field.
    if (deepEqual(localValue, remoteValue)) {
      // Convergent change: both arrived at the same value -- no conflict.
      merged = setField(merged, field, localValue);
      autoMerged.push(field);
      continue;
    }

    // True collision: same field, different values.
    const conflict: FieldConflict = { field, base: baseValue, local: localValue, remote: remoteValue };
    const decision = decisions[field];

    if (!decision) {
      // Unresolved: tentatively keep local so the form stays usable, but flag it.
      merged = setField(merged, field, localValue);
      conflicts.push(conflict);
      continue;
    }

    switch (decision.kind) {
      case 'keep_mine':
        merged = setField(merged, field, localValue);
        break;
      case 'take_theirs':
        merged = setField(merged, field, remoteValue);
        break;
      case 'edit_merged':
        merged = setField(merged, field, decision.mergedValue ?? localValue);
        break;
    }
    autoMerged.push(field); // resolved by user decision
  }

  return {
    merged,
    conflicts,
    autoMerged,
    clean: conflicts.length === 0,
  };
}
