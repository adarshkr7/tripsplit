/**
 * Adversarial finance fuzz suite.
 *
 * Tests every hostile edge case in the deterministic integer minor-unit engine
 * and asserts clean thrown errors (never silent corruption, never NaN leaks).
 *
 * 100% pure -- imports only src/lib/finance modules.
 */

import { describe, expect, it } from 'vitest';
import {
  parseCurrencyToMinor,
  computeEqualSplits,
  computeWeightedSplits,
  validateExactSplits,
  fnv1a32,
  getCurrencyDecimals,
} from '../splitter';

describe('money & split fuzzing', () => {
  it('parses normal decimal strings to exact minor units', () => {
    expect(parseCurrencyToMinor('2400.50')).toBe(240050);
    expect(parseCurrencyToMinor('1000')).toBe(100000);
    expect(parseCurrencyToMinor('0.99')).toBe(99);
    expect(parseCurrencyToMinor('12.345')).toBe(1234); // truncated to 2 decimals
  });

  it('rejects hostile numeric inputs', () => {
    const badNumbers = [0 / 0, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1];
    for (const bad of badNumbers) {
      expect(() => parseCurrencyToMinor(bad as unknown as string)).toThrow();
    }
  });

  it('rejects hostile string inputs', () => {
    // Negatives parse fine at this layer (the DB/RPC enforces amount > 0).
    expect(parseCurrencyToMinor('-1')).toBe(-100);
    expect(parseCurrencyToMinor('-0.01')).toBe(-1);
    for (const bad of ['--100', '1e20', 'NaN', 'Infinity', '', 'abc', null, undefined]) {
      expect(() => parseCurrencyToMinor(bad as unknown as string)).toThrow();
    }
  });

  it('enforces JPY 0-decimal parsing (no fractional yen)', () => {
    expect(getCurrencyDecimals('JPY')).toBe(0);
    expect(parseCurrencyToMinor('1000', 'JPY')).toBe(1000);
    expect(parseCurrencyToMinor('1000.00', 'JPY')).toBe(1000);
    // JPY with a non-zero fractional part must be rejected, not silently dropped.
    expect(() => parseCurrencyToMinor('1000.50', 'JPY')).toThrow();
    expect(() => parseCurrencyToMinor('1000.01', 'JPY')).toThrow();
  });

  it('rejects equal split with zero participants', () => {
    expect(() => computeEqualSplits(10000, [])).toThrow('At least one participant');
    expect(() => computeEqualSplits(10000, [])).toThrow();
  });

  it('rejects non-positive total for equal split', () => {
    expect(() => computeEqualSplits(0, ['a'])).toThrow();
    expect(() => computeEqualSplits(-1, ['a'])).toThrow();
  });

  it('deduplicates duplicate participant IDs in a single split', () => {
    // The engine de-dupes by member id so a duplicate ID is not double-charged.
    const result = computeEqualSplits(30000, ['m-1', 'm-1', 'm-2']);
    expect([...result.values()]).toEqual([15000, 15000]);
    expect(result.size).toBe(2);
  });

  it('validates exact splits that sum short or over by 1 paisa', () => {
    const ok = validateExactSplits(10000, [
      { memberId: 'a', shareMinor: 3334 },
      { memberId: 'b', shareMinor: 3333 },
      { memberId: 'c', shareMinor: 3333 },
    ]);
    expect(ok.valid).toBe(true);
    expect(ok.deltaMinor).toBe(0);

    const short = validateExactSplits(10000, [
      { memberId: 'a', shareMinor: 3333 },
      { memberId: 'b', shareMinor: 3333 },
      { memberId: 'c', shareMinor: 3333 },
    ]);
    expect(short.valid).toBe(false);
    expect(short.deltaMinor).toBe(1);

    const over = validateExactSplits(10000, [
      { memberId: 'a', shareMinor: 3334 },
      { memberId: 'b', shareMinor: 3334 },
      { memberId: 'c', shareMinor: 3333 },
    ]);
    expect(over.valid).toBe(false);
    expect(over.deltaMinor).toBe(-1);
  });

  it('rejects negative exact shares and non-integers', () => {
    const neg = validateExactSplits(10000, [
      { memberId: 'a', shareMinor: -100 },
      { memberId: 'b', shareMinor: 10100 },
    ]);
    expect(neg.valid).toBe(false);

    const nonInt = validateExactSplits(10000, [
      { memberId: 'a', shareMinor: 3333.5 },
      { memberId: 'b', shareMinor: 6666.5 },
    ]);
    expect(nonInt.valid).toBe(false);
  });

  it('weighted split requires at least one positive weight', () => {
    expect(() => computeWeightedSplits(10000, [{ memberId: 'a', weight: 0 }])).toThrow();
    expect(() => computeWeightedSplits(10000, [])).toThrow();
  });

  it('weighted split sums exactly to the total', () => {
    const result = computeWeightedSplits(10000, [
      { memberId: 'a', weight: 1 },
      { memberId: 'b', weight: 1 },
      { memberId: 'c', weight: 1 },
    ]);
    const sum = [...result.values()].reduce((a, b) => a + b, 0);
    expect(sum).toBe(10000);
  });
});

describe('fnv1a32 remainder rotation', () => {
  it('is deterministic and stable across calls', () => {
    expect(fnv1a32('expense-1')).toBe(fnv1a32('expense-1'));
    expect(fnv1a32('expense-1')).not.toBe(fnv1a32('expense-2'));
  });

  it('returns a valid unsigned 32-bit integer', () => {
    const h = fnv1a32('anything');
    expect(Number.isInteger(h)).toBe(true);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThanOrEqual(0xffffffff);
  });
});
