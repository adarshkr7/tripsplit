import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  convertExpenseToBase,
  convertToBaseMinor,
  fetchFxRateMicros,
  MICRO_SCALE,
} from '../fx';

const origFetch = globalThis.fetch;

beforeEach(() => {
  vi.stubGlobal('fetch', origFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', origFetch);
});

describe('convertToBaseMinor (pure integer math)', () => {
  it('converts at 1:1', () => {
    expect(convertToBaseMinor(100000, MICRO_SCALE)).toBe(100000);
  });

  it('converts USD -> INR with micros (1 USD = 83.5 INR)', () => {
    // 10000 paise = $100.00 ; 100 * 83.5 = 8350 INR = 835000 paise
    expect(convertToBaseMinor(10000, 83_500_000)).toBe(835000);
  });

  it('rounds to nearest minor unit without floats', () => {
    // 100 paise * 1,234,567 micros / 1e6 = 123.4567 -> rounds to 123
    expect(convertToBaseMinor(100, 1_234_567)).toBe(123);
    // 150 * 1.0000005 -> 150.000075 -> 150
    expect(convertToBaseMinor(150, 1_000_000)).toBe(150);
    // rounding up: 100 * 1,000,006 / 1e6 = 100.0006 -> 100
    expect(convertToBaseMinor(100, 1_000_006)).toBe(100);
    // .5 boundary rounds up: 1 * 1,500,000 / 1e6 = 1.5 -> 2 (floor((1500000+500000)/1e6)=2)
    expect(convertToBaseMinor(1, 1_500_000)).toBe(2);
  });

  it('rejects invalid inputs', () => {
    expect(() => convertToBaseMinor(-1, MICRO_SCALE)).toThrow();
    expect(() => convertToBaseMinor(100, 0)).toThrow();
    expect(() => convertToBaseMinor(100, -5)).toThrow();
    expect(() => convertToBaseMinor(1.5 as unknown as number, MICRO_SCALE)).toThrow();
  });
});

describe('fetchFxRateMicros', () => {
  it('returns 1:1 for same currency without network', async () => {
    const q = await fetchFxRateMicros('INR', 'INR');
    expect(q?.rateMicros).toBe(MICRO_SCALE);
  });

  it('parses Frankfurter response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ base: 'USD', date: '2026-12-01', rates: { INR: 83.5 } }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        )
      )
    );
    const q = await fetchFxRateMicros('USD', 'INR');
    expect(q?.rateMicros).toBe(83_500_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('returns null on non-ok response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('not found', { status: 404 })))
    );
    const q = await fetchFxRateMicros('USD', 'INR');
    expect(q).toBeNull();
  });

  it('returns null on network failure/timeout', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    const q = await fetchFxRateMicros('USD', 'INR');
    expect(q).toBeNull();
  });
});

describe('convertExpenseToBase', () => {
  it('same currency is 1:1 fallback', async () => {
    const r = await convertExpenseToBase({
      originalAmountMinor: 50000,
      originalCurrency: 'INR',
      baseCurrency: 'INR',
    });
    expect(r.baseAmountMinor).toBe(50000);
    expect(r.fxRateMicros).toBe(MICRO_SCALE);
    expect(r.source).toBe('fallback');
  });

  it('uses manual override', async () => {
    const r = await convertExpenseToBase({
      originalAmountMinor: 10000,
      originalCurrency: 'USD',
      baseCurrency: 'INR',
      rateMicros: 84_000_000,
    });
    expect(r.fxRateMicros).toBe(84_000_000);
    expect(r.source).toBe('manual');
    expect(r.baseAmountMinor).toBe(convertToBaseMinor(10000, 84_000_000));
  });

  it('falls back to 1:1 when Frankfurter is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('down'))));
    const r = await convertExpenseToBase({
      originalAmountMinor: 10000,
      originalCurrency: 'USD',
      baseCurrency: 'INR',
    });
    expect(r.source).toBe('fallback');
    expect(r.fxRateMicros).toBe(MICRO_SCALE);
    expect(r.baseAmountMinor).toBe(10000);
  });

  it('rejects unsupported currency', async () => {
    await expect(
      convertExpenseToBase({
        originalAmountMinor: 100,
        originalCurrency: 'XYZ',
        baseCurrency: 'INR',
      })
    ).rejects.toThrow();
  });
});
