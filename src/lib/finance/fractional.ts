/**
 * Lexicographic Fractional Indexing compatible with PostgreSQL `COLLATE "C"` (ASCII byte order).
 * Alphabet strictly ordered by ASCII code point: '0'-'9' (48-57) < 'A'-'Z' (65-90) < 'a'-'z' (97-122).
 */

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length; // 62
const MID_INDEX = Math.floor(BASE / 2);

function charToIdx(ch: string): number {
  const idx = DIGITS.indexOf(ch);
  if (idx === -1) {
    throw new Error(`Invalid fractional index character: "${ch}"`);
  }
  return idx;
}

/**
 * Generates a lexicographically strictly-between key (`a < key < b`) using ASCII byte order.
 * Pass `null` for `a` to prepend before `b`, or `null` for `b` to append after `a`.
 */
export function generateKeyBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) {
    throw new Error(`Invalid order bounds: "${a}" >= "${b}"`);
  }

  if (a === null && b === null) {
    return 'a0';
  }

  if (a === null && b !== null) {
    // Generate strictly less than b
    const firstIdx = charToIdx(b[0]);
    if (firstIdx > 1) {
      return DIGITS[Math.floor(firstIdx / 2)];
    }
    // Walk down if b starts with '0' or '1'
    let i = 0;
    while (i < b.length && b[i] === '0') i += 1;
    if (i === b.length) {
      throw new Error('Cannot generate key before minimum bound');
    }
    const prefix = b.slice(0, i);
    const cur = charToIdx(b[i]);
    if (cur > 1) {
      return prefix + DIGITS[Math.floor(cur / 2)];
    }
    return prefix + '0' + DIGITS[MID_INDEX];
  }

  if (a !== null && b === null) {
    // Generate strictly greater than a
    const lastChar = a[a.length - 1];
    const lastIdx = charToIdx(lastChar);
    if (lastIdx < BASE - 1) {
      const step = Math.min(BASE - 1, lastIdx + Math.max(1, Math.floor((BASE - 1 - lastIdx) / 2)));
      return a.slice(0, -1) + DIGITS[step];
    }
    return a + DIGITS[MID_INDEX];
  }

  // Both a and b are non-null and a < b
  const left = a!;
  const right = b!;
  const maxLen = Math.max(left.length, right.length);

  for (let i = 0; i < maxLen; i += 1) {
    const lIdx = i < left.length ? charToIdx(left[i]) : 0;
    const rIdx = i < right.length ? charToIdx(right[i]) : BASE;

    if (rIdx - lIdx > 1) {
      const mid = Math.floor((lIdx + rIdx) / 2);
      return left.slice(0, i).padEnd(i, '0') + DIGITS[mid];
    }

    if (rIdx - lIdx === 1) {
      // Take left prefix up to i + left[i], then append midpoint > remainder of left
      const prefix = left.slice(0, i) + (i < left.length ? left[i] : '0');
      const tail = left.slice(i + 1);
      return prefix + generateKeyBetween(tail || null, null);
    }
  }

  // left is a strict prefix of right (e.g. 'a' and 'a0')
  return left + DIGITS[MID_INDEX];
}

/**
 * Appends 2 deterministic/random jitter characters to minimize collisions
 * when two users insert a stop in the exact same gap simultaneously.
 */
export function generateJitteredKeyBetween(a: string | null, b: string | null): string {
  const baseKey = generateKeyBetween(a, b);
  const jitter =
    DIGITS[Math.floor(Math.random() * (BASE - 2)) + 1] +
    DIGITS[Math.floor(Math.random() * (BASE - 2)) + 1];
  const candidate = baseKey + jitter;
  if ((a === null || a < candidate) && (b === null || candidate < b)) {
    return candidate;
  }
  return baseKey;
}
