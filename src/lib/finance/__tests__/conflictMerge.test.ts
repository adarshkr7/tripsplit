import { describe, expect, it } from 'vitest';
import type { ConflictDecision, ExpenseDraft } from '../conflictMerge';
import { mergeExpenseVersions } from '../conflictMerge';

const base: ExpenseDraft = {
  title: 'Dinner',
  category: 'food',
  amount_minor: 240000,
  expense_date: '2026-12-02',
  split_type: 'equal',
  is_fixed_cost: false,
  paid_by_member_id: 'm-riya',
  stop_id: 's-jaipur',
  splits: [{ member_id: 'm-aman', share_minor: 80000 }, { member_id: 'm-riya', share_minor: 80000 }],
};

function draft(overrides: Partial<ExpenseDraft>): ExpenseDraft {
  return { ...base, ...overrides };
}

describe('mergeExpenseVersions', () => {
  it('returns base unchanged when both versions match base', () => {
    const result = mergeExpenseVersions({ base, local: base, remote: base });
    expect(result.clean).toBe(true);
    expect(result.conflicts).toHaveLength(0);
    expect(result.merged).toEqual(base);
    expect(result.autoMerged).toHaveLength(0);
  });

  it('auto-merges disjoint field edits (no conflict)', () => {
    const local = draft({ title: 'Dinner at Spice Court' }); // A edits title
    const remote = draft({ category: 'stay', amount_minor: 260000 }); // B edits category+amount
    const result = mergeExpenseVersions({ base, local, remote });
    expect(result.clean).toBe(true);
    expect(result.conflicts).toHaveLength(0);
    expect(result.merged.title).toBe('Dinner at Spice Court');
    expect(result.merged.category).toBe('stay');
    expect(result.merged.amount_minor).toBe(260000);
    expect(result.autoMerged).toContain('title');
    expect(result.autoMerged).toContain('category');
    expect(result.autoMerged).toContain('amount_minor');
  });

  it('auto-resolves same-field edits when both sides converge', () => {
    const local = draft({ title: 'Dinner (revised)' });
    const remote = draft({ title: 'Dinner (revised)' });
    const result = mergeExpenseVersions({ base, local, remote });
    expect(result.clean).toBe(true);
    expect(result.conflicts).toHaveLength(0);
    expect(result.merged.title).toBe('Dinner (revised)');
  });

  it('flags a true collision for the same field changed differently', () => {
    const local = draft({ amount_minor: 200000 }); // A lowers amount
    const remote = draft({ amount_minor: 300000 }); // B raises amount
    const result = mergeExpenseVersions({ base, local, remote });
    expect(result.clean).toBe(false);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].field).toBe('amount_minor');
    expect(result.conflicts[0].local).toBe(200000);
    expect(result.conflicts[0].remote).toBe(300000);
    expect(result.conflicts[0].base).toBe(240000);
    // Tentatively falls back to local so the form stays usable.
    expect(result.merged.amount_minor).toBe(200000);
  });

  it('resolves Keep Mine', () => {
    const local = draft({ amount_minor: 200000 });
    const remote = draft({ amount_minor: 300000 });
    const decisions: Record<string, ConflictDecision> = { amount_minor: { kind: 'keep_mine' } };
    const result = mergeExpenseVersions({ base, local, remote, decisions });
    expect(result.clean).toBe(true);
    expect(result.conflicts).toHaveLength(0);
    expect(result.merged.amount_minor).toBe(200000);
  });

  it('resolves Take Theirs', () => {
    const local = draft({ amount_minor: 200000 });
    const remote = draft({ amount_minor: 300000 });
    const decisions: Record<string, ConflictDecision> = { amount_minor: { kind: 'take_theirs' } };
    const result = mergeExpenseVersions({ base, local, remote, decisions });
    expect(result.clean).toBe(true);
    expect(result.merged.amount_minor).toBe(300000);
  });

  it('resolves Edit Merged with a custom value', () => {
    const local = draft({ amount_minor: 200000 });
    const remote = draft({ amount_minor: 300000 });
    const decisions: Record<string, ConflictDecision> = {
      amount_minor: { kind: 'edit_merged', mergedValue: 250000 },
    };
    const result = mergeExpenseVersions({ base, local, remote, decisions });
    expect(result.clean).toBe(true);
    expect(result.merged.amount_minor).toBe(250000);
  });

  it('treats splits as a field: collision when both sides changed splits differently', () => {
    const local = draft({
      splits: [{ member_id: 'm-aman', share_minor: 100000 }],
    });
    const remote = draft({
      splits: [{ member_id: 'm-riya', share_minor: 100000 }],
    });
    const result = mergeExpenseVersions({ base, local, remote });
    expect(result.clean).toBe(false);
    expect(result.conflicts.some((c) => c.field === 'splits')).toBe(true);
  });

  it('does not conflict when only splits changed on one side', () => {
    const local = draft({
      splits: [{ member_id: 'm-aman', share_minor: 120000 }],
    });
    const result = mergeExpenseVersions({ base, local, remote: base });
    expect(result.clean).toBe(true);
    expect(result.merged.splits).toEqual([
      { member_id: 'm-aman', share_minor: 120000 },
    ]);
  });
});
