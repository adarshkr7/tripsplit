import { describe, expect, it } from 'vitest';
import { computeLedgerHash, computeLedgerHashFingerprint } from '../ledgerHash';

const input = {
  expenses: [
    { id: 'e1', title: 'Hotel', amount_minor: 900000, original_currency: 'INR', original_amount_minor: 900000, fx_rate: 1 },
    { id: 'e2', title: 'Dinner', amount_minor: 240000, original_currency: 'INR', original_amount_minor: 240000, fx_rate: 1 },
  ],
  splits: [
    { expense_id: 'e1', member_id: 'm1', share_minor: 300000 },
    { expense_id: 'e1', member_id: 'm2', share_minor: 300000 },
    { expense_id: 'e2', member_id: 'm1', share_minor: 80000 },
    { expense_id: 'e2', member_id: 'm2', share_minor: 80000 },
  ],
  adjustments: [],
  settlements: [],
};

describe('computeLedgerHash', () => {
  it('produces a deterministic 64-hex SHA-256 fingerprint', async () => {
    const a = await computeLedgerHash(input);
    const b = await computeLedgerHash(input);
    expect(a).not.toBeNull();
    expect(a!.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a!.algorithm).toBe('SHA-256');
    expect(a!.hash).toBe(b!.hash);
    expect(a!.inputCount).toEqual({ expenses: 2, splits: 4, adjustments: 0, settlements: 0 });
    expect(a!.totalSpendMinor).toBe(1140000);
  });

  it('changes when any ledger entry changes (tamper-evident)', async () => {
    const base = await computeLedgerHash(input);
    const tampered = await computeLedgerHash({
      ...input,
      expenses: input.expenses.map((e) => (e.id === 'e1' ? { ...e, amount_minor: 900001 } : e)),
    });
    expect(base).not.toBeNull();
    expect(tampered).not.toBeNull();
    expect(tampered!.hash).not.toBe(base!.hash);
  });

  it('is insensitive to array and key ordering in the input objects', async () => {
    const reordered = {
      expenses: [...input.expenses].reverse(),
      splits: [...input.splits].reverse(),
      adjustments: [],
      settlements: [],
    };
    // Reversed arrays don't change the canonical hash because we sort by
    // canonical keys and stable-stringify sorted object keys.
    const a = await computeLedgerHash(input);
    const b = await computeLedgerHash(reordered);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(b!.hash).toBe(a!.hash);
  });
});

describe('computeLedgerHashFingerprint', () => {
  it('produces a stable 8-hex fallback fingerprint', () => {
    const a = computeLedgerHashFingerprint(input);
    const b = computeLedgerHashFingerprint(input);
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    expect(a).toBe(b);
  });
});
