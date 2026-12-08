/**
 * Multi-currency FX conversion with locked integer snapshots.
 *
 * - Fetches a suggested rate from Frankfurter (`api.frankfurter.dev`, keyless)
 *   with an 8 s timeout and Zod-validated response.
 * * Converts once, deterministically, into base-currency minor units using
 *   integer-only math (`fx_rate_micros` scaled by 1_000_000 -- zero floats).
 * - The snapshot is locked on the expense row, so historical balances never
 *   drift when live FX rates move.
 * - Graceful manual override + offline fallback (1:1) so trip planning and
 *   settlement keep working without an API key or network.
 *
 * 100% pure TypeScript -- zero imports from React/Next/Supabase.
 */

import { z } from 'zod';

const MICRO_SCALE = 1_000_000;

export { MICRO_SCALE };

const FRANKFURTER_BASE = 'https://api.frankfurter.dev/v2/latest';

const FrankfurterResponse = z.object({
  base: z.string(),
  date: z.string(),
  rates: z.record(z.string(), z.number()),
});

export type FxSource = 'frankfurter' | 'manual' | 'fallback';

export interface FxQuote {
  fromCurrency: string;
  toCurrency: string;
  rateMicros: number; // 1 unit of fromCurrency = rateMicros / 1_000_000 units of toCurrency
  source: FxSource;
  fetchedAt: string | null;
}

export interface FxConversionResult {
  originalAmountMinor: number;
  originalCurrency: string;
  baseAmountMinor: number;
  baseCurrency: string;
  fxRateMicros: number;
  source: FxSource;
  fetchedAt: string | null;
}

export const SUPPORTED_FX_CURRENCIES = [
  'INR', 'USD', 'EUR', 'GBP', 'THB', 'AED', 'JPY',
] as const;

export type SupportedFxCurrency = (typeof SUPPORTED_FX_CURRENCIES)[number];

export function getCurrencyDecimals(currency: string): number {
  return currency.toUpperCase() === 'JPY' ? 0 : 2;
}

export function isSupportedFxCurrency(currency: string): boolean {
  return SUPPORTED_FX_CURRENCIES.includes(currency.toUpperCase() as SupportedFxCurrency);
}

/**
 * Fetch a suggested FX rate from Frankfurter. Returns null on any network,
 * timeout, or validation failure so callers can fall back to manual/offline.
 */
export async function fetchFxRateMicros(
  fromCurrency: string,
  toCurrency: string,
  timeoutMs = 8000
): Promise<{ rateMicros: number; fetchedAt: string | null } | null> {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) {
    return { rateMicros: MICRO_SCALE, fetchedAt: null };
  }

  let res: Response;
  try {
    res = await fetch(`${FRANKFURTER_BASE}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }

  if (!res.ok) return null;

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return null;
  }

  const parsed = FrankfurterResponse.safeParse(json);
  if (!parsed.success) return null;

  const rate = parsed.data.rates[to];
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;

  return {
    rateMicros: Math.round(rate * MICRO_SCALE),
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Deterministic integer conversion: original minor units × rate micros → base
 * minor units, rounded to the nearest minor unit without floating-point math.
 */
export function convertToBaseMinor(originalAmountMinor: number, fxRateMicros: number): number {
  if (!Number.isSafeInteger(originalAmountMinor) || originalAmountMinor < 0) {
    throw new Error(`Invalid original amount minor: ${originalAmountMinor}`);
  }
  if (!Number.isSafeInteger(fxRateMicros) || fxRateMicros <= 0) {
    throw new Error(`Invalid fx rate micros: ${fxRateMicros}`);
  }

  const scaled = originalAmountMinor * fxRateMicros;
  // round(scaled / 1_000_000) using pure integer arithmetic.
  return Math.floor((scaled + MICRO_SCALE / 2) / MICRO_SCALE);
}

/**
 * Convert an expense logged in a foreign currency into base-currency minor
 * units, locking the FX snapshot.
 *
 * Resolution order:
 *   1. Same currency → 1:1 (source: 'fallback').
 *   2. Explicit `rateMicros` override (source: 'manual').
 *   3. Frankfurter live suggestion (source: 'frankfurter').
 *   4. Offline 1:1 fallback (source: 'fallback') so the app keeps working.
 */
export async function convertExpenseToBase(params: {
  originalAmountMinor: number;
  originalCurrency: string;
  baseCurrency: string;
  rateMicros?: number; // manual override in micros
}): Promise<FxConversionResult> {
  const { originalAmountMinor, originalCurrency, baseCurrency, rateMicros: manualRateMicros } = params;

  const from = originalCurrency.toUpperCase();
  const to = baseCurrency.toUpperCase();

  if (!isSupportedFxCurrency(from) || !isSupportedFxCurrency(to)) {
    throw new Error(`Unsupported currency pair: ${from} → ${to}`);
  }

  if (!Number.isSafeInteger(originalAmountMinor) || originalAmountMinor <= 0) {
    throw new Error(`Invalid original amount minor: ${originalAmountMinor}`);
  }

  // Same currency: locked 1:1 snapshot.
  if (from === to) {
    return {
      originalAmountMinor,
      originalCurrency: from,
      baseAmountMinor: originalAmountMinor,
      baseCurrency: to,
      fxRateMicros: MICRO_SCALE,
      source: 'fallback',
      fetchedAt: null,
    };
  }

  // Manual override wins.
  if (manualRateMicros != null) {
    if (!Number.isSafeInteger(manualRateMicros) || manualRateMicros <= 0) {
      throw new Error(`Invalid manual fx rate micros: ${manualRateMicros}`);
    }
    return {
      originalAmountMinor,
      originalCurrency: from,
      baseAmountMinor: convertToBaseMinor(originalAmountMinor, manualRateMicros),
      baseCurrency: to,
      fxRateMicros: manualRateMicros,
      source: 'manual',
      fetchedAt: null,
    };
  }

  // Live suggestion from Frankfurter, with offline fallback.
  const quote = await fetchFxRateMicros(from, to);
  const rateMicros = quote?.rateMicros ?? MICRO_SCALE;
  const source: FxSource = quote ? 'frankfurter' : 'fallback';

  return {
    originalAmountMinor,
    originalCurrency: from,
    baseAmountMinor: convertToBaseMinor(originalAmountMinor, rateMicros),
    baseCurrency: to,
    fxRateMicros: rateMicros,
    source,
    fetchedAt: quote?.fetchedAt ?? null,
  };
}
