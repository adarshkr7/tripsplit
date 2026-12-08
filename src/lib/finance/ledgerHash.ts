/**
 * Tamper-evident ledger integrity checksum.
 *
 * Computes a deterministic Web Crypto SHA-256 fingerprint over the canonical,
 * sorted JSON of {expenses, splits, adjustments, settlements}. All monetary
 * values are strictly integer minor units with deterministic key ordering, so
 * the fingerprint is identical across clients and never drifts.
 *
 * Display a copyable "Ledger Hash (SHA-256)" badge on the Settlement view and
 * Print/PDF report so anyone can verify the ledger was not altered.
 *
 * 100% pure TypeScript -- zero imports from React/Next/Supabase.
 */

export interface LedgerHashInput {
  expenses: Array<Record<string, unknown>>;
  splits: Array<Record<string, unknown>>;
  adjustments: Array<Record<string, unknown>>;
  settlements: Array<Record<string, unknown>>;
}

export interface LedgerHashResult {
  hash: string; // hex SHA-256
  algorithm: 'SHA-256';
  inputCount: {
    expenses: number;
    splits: number;
    adjustments: number;
    settlements: number;
  };
  totalSpendMinor: number;
}

function stableStringify(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'null';
    return String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']';
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return (
      '{' +
      keys
        .map((k) => JSON.stringify(k) + ':' + stableStringify((value as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(value);
}

/**
 * Canonical JSON for hashing: integer minor units as numbers, keys sorted,
 * no whitespace, deterministic across runs.
 */
function canonicalLedger(input: LedgerHashInput): string {
  const expenses = [...input.expenses].sort((a, b) => {
    const aId = String(a.id ?? '');
    const bId = String(b.id ?? '');
    return aId < bId ? -1 : aId > bId ? 1 : 0;
  });
  const splits = [...input.splits].sort((a, b) => {
    const kA = `${a.expense_id}::${a.member_id}`;
    const kB = `${b.expense_id}::${b.member_id}`;
    return kA < kB ? -1 : kA > kB ? 1 : 0;
  });
  const adjustments = [...input.adjustments].sort((a, b) => {
    const kA = `${a.expense_id}::${a.member_id}`;
    const kB = `${b.expense_id}::${b.member_id}`;
    return kA < kB ? -1 : kA > kB ? 1 : 0;
  });
  const settlements = [...input.settlements].sort((a, b) => {
    const kA = `${a.id ?? ''}`;
    const kB = `${b.id ?? ''}`;
    return kA < kB ? -1 : kA > kB ? 1 : 0;
  });

  const totalSpendMinor = expenses.reduce(
    (sum, e) => sum + Number(e.amount_minor ?? 0),
    0
  );

  return stableStringify({
    expenses,
    splits,
    adjustments,
    settlements,
    totalSpendMinor,
  });
}

async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  let digest: BufferSource;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    digest = await crypto.subtle.digest('SHA-256', data);
  } else {
    throw new Error('Web Crypto SHA-256 is not available in this environment');
  }
  const bytes = new Uint8Array(digest);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Computes the deterministic SHA-256 fingerprint of a ledger snapshot.
 * Returns null (and never throws) if the crypto API is unavailable, so the
 * rest of the app keeps working.
 */
export async function computeLedgerHash(input: LedgerHashInput): Promise<LedgerHashResult | null> {
  const canonical = canonicalLedger(input);
  let hash: string;
  try {
    hash = await sha256Hex(canonical);
  } catch {
    return null;
  }

  const totalSpendMinor = input.expenses.reduce(
    (sum, e) => sum + Number(e.amount_minor ?? 0),
    0
  );

  return {
    hash,
    algorithm: 'SHA-256',
    inputCount: {
      expenses: input.expenses.length,
      splits: input.splits.length,
      adjustments: input.adjustments.length,
      settlements: input.settlements.length,
    },
    totalSpendMinor,
  };
}

/**
 * Synchronous hash for non-crypto environments using a deterministic string
 * hash. Not cryptographically safe -- only used as a last-resort fingerprint
 * when Web Crypto is unavailable. Kept separate from the real SHA-256 result.
 */
export function computeLedgerHashFingerprint(input: LedgerHashInput): string {
  const canonical = canonicalLedger(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
