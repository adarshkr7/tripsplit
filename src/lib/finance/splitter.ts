/**
 * Zero-drift integer minor-unit currency parsing and deterministic splitting.
 * Never uses floating-point division for final monetary allocation.
 */

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND']);

export function getCurrencyDecimals(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

/**
 * Parses a decimal string or number (e.g., "2400.50") into exact integer minor units (240050).
 */
export function parseCurrencyToMinor(value: string | number, currency = 'INR'): number {
  const decimals = getCurrencyDecimals(currency);
  const raw = typeof value === 'number' ? value.toFixed(decimals) : value.trim();
  if (!raw || !/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid currency amount: "${value}"`);
  }

  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '0'.repeat(decimals)).slice(0, decimals);

  // Zero-decimal currencies (e.g. JPY) must not silently drop fractional input.
  if (decimals === 0 && fracPart.length > 0 && Number.parseInt(fracPart, 10) !== 0) {
    throw new Error(`Invalid currency amount: "${value}" (${currency.toUpperCase()} has no decimal subunits)`);
  }

  const minor = Number.parseInt(wholePart, 10) * 10 ** decimals + (decimals > 0 ? Number.parseInt(paddedFrac, 10) : 0);

  if (!Number.isSafeInteger(minor)) {
    throw new Error(`Amount out of safe integer range: "${value}"`);
  }

  return negative ? -minor : minor;
}

export function formatMinorToCurrency(minor: number, currency = 'INR'): string {
  const decimals = getCurrencyDecimals(currency);
  const divisor = 10 ** decimals;
  const major = minor / divisor;

  const locale = currency.toUpperCase() === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(major);
}

/**
 * Deterministic 32-bit FNV-1a hash used to rotate remainder pennies without alphabetical skew.
 */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Equal split across `memberIds` guaranteeing sum(shares) === totalMinor.
 * Uses FNV-1a hash of `seedKey` (typically expenseId) to rotate remainder cents fairly.
 */
export function computeEqualSplits(
  totalMinor: number,
  memberIds: string[],
  seedKey = 'default'
): Map<string, number> {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new Error('Expense total must be a positive integer in minor units');
  }
  if (memberIds.length === 0) {
    throw new Error('At least one participant is required for a split');
  }

  const sorted = [...new Set(memberIds)].sort();
  const n = sorted.length;
  const base = Math.floor(totalMinor / n);
  const remainder = totalMinor % n;
  const startOffset = fnv1a32(seedKey) % n;

  const result = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    result.set(sorted[i], base);
  }
  for (let r = 0; r < remainder; r += 1) {
    const idx = (startOffset + r) % n;
    const id = sorted[idx];
    result.set(id, (result.get(id) ?? 0) + 1);
  }

  return result;
}

/**
 * Weighted split (supports both 'shares' and 'percentage') using Largest-Remainder allocation
 * with FNV-1a tie rotation so sum(shares) === totalMinor strictly.
 */
export function computeWeightedSplits(
  totalMinor: number,
  weights: { memberId: string; weight: number }[],
  seedKey = 'default'
): Map<string, number> {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new Error('Expense total must be a positive integer in minor units');
  }
  const positive = weights
    .filter((w) => w.weight > 0)
    .sort((a, b) => a.memberId.localeCompare(b.memberId));

  if (positive.length === 0) {
    throw new Error('At least one participant with positive weight is required');
  }

  const totalWeight = positive.reduce((acc, w) => acc + w.weight, 0);
  const startOffset = fnv1a32(seedKey) % positive.length;

  const allocations = positive.map((item, idx) => {
    const exactNum = totalMinor * item.weight;
    const floorShare = Math.floor(exactNum / totalWeight);
    const remNumerator = exactNum % totalWeight;
    const rotatedOrder = (idx - startOffset + positive.length) % positive.length;
    return {
      memberId: item.memberId,
      floorShare,
      remNumerator,
      rotatedOrder,
    };
  });

  const allocatedSum = allocations.reduce((acc, a) => acc + a.floorShare, 0);
  const remaining = totalMinor - allocatedSum;

  const ranked = [...allocations].sort((a, b) => {
    if (b.remNumerator !== a.remNumerator) return b.remNumerator - a.remNumerator;
    return a.rotatedOrder - b.rotatedOrder;
  });

  const result = new Map<string, number>();
  for (const a of allocations) {
    result.set(a.memberId, a.floorShare);
  }
  for (let i = 0; i < remaining; i += 1) {
    const id = ranked[i].memberId;
    result.set(id, (result.get(id) ?? 0) + 1);
  }

  return result;
}

export function validateExactSplits(
  totalMinor: number,
  exactAmounts: { memberId: string; shareMinor: number }[]
): { valid: boolean; sumMinor: number; deltaMinor: number } {
  const sumMinor = exactAmounts.reduce((acc, item) => acc + item.shareMinor, 0);
  const allNonNegativeInts = exactAmounts.every(
    (item) => Number.isSafeInteger(item.shareMinor) && item.shareMinor >= 0
  );
  return {
    valid: allNonNegativeInts && sumMinor === totalMinor && exactAmounts.length > 0,
    sumMinor,
    deltaMinor: totalMinor - sumMinor,
  };
}
