'use client';

import type { ConflictDecision, ExpenseDraft, ExpenseField, FieldConflict } from '@/lib/finance/conflictMerge';
import { formatMinorToCurrency } from '@/lib/finance/splitter';

export interface ExpenseConflictState {
  base: ExpenseDraft;
  local: ExpenseDraft;
  remote: ExpenseDraft & { version: number };
  conflicts: FieldConflict[];
  decisions: Partial<Record<ExpenseField, ConflictDecision>>;
}

interface ExpenseConflictModalProps {
  conflict: ExpenseConflictState;
  baseCurrency: string;
  saving: boolean;
  onDismiss: () => void;
  onDecide: (field: ExpenseField, decision: ConflictDecision) => void;
  onRetry: () => void;
}

function formatConflictValue(field: ExpenseField, val: unknown, baseCurrency: string): string {
  if (field === 'amount_minor' && typeof val === 'number') {
    return formatMinorToCurrency(val, baseCurrency);
  }
  if (field === 'splits' && Array.isArray(val)) {
    return `${val.length} splits`;
  }
  return String(val ?? '—');
}

/**
 * Side-by-side 3-way conflict resolution dialog when concurrent edits collide on `version`.
 */
export function ExpenseConflictModal({
  conflict,
  baseCurrency,
  saving,
  onDismiss,
  onDecide,
  onRetry,
}: ExpenseConflictModalProps) {
  const unresolvedCount = conflict.conflicts.filter((c) => !conflict.decisions[c.field]).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141416]/90 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Resolve expense conflict"
    >
      <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-[28px] border border-white/10 bg-[#222225] p-6 text-white">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold uppercase">Resolve 3-Way Conflict</h3>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-full bg-[#2C2C30] px-3 py-1.5 text-xs font-bold text-white hover:bg-white/30"
          >
            Dismiss
          </button>
        </div>

        <p className="mb-4 font-mono-tech text-xs text-[#9B9BA3]">
          Another member edited this expense concurrently (server v{conflict.remote.version}). Disjoint
          fields were auto-merged; choose Keep Mine, Take Theirs, or Edit Merged for each collision
          below.
        </p>

        <div className="mb-6 space-y-3">
          {conflict.conflicts.map((c) => {
            const dec = conflict.decisions[c.field];
            return (
              <div
                key={c.field}
                className="rounded-2xl border border-white/10 bg-[#161618] p-3.5 font-mono-tech text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold uppercase text-[#BCEBF3]">{c.field}</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onDecide(c.field, { kind: 'keep_mine' })}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                        dec?.kind === 'keep_mine'
                          ? 'border-[#BCEBF3] bg-[#BCEBF3] text-[#141416]'
                          : 'border-[#BCEBF3]/40 text-[#BCEBF3] hover:bg-[#BCEBF3]/20'
                      }`}
                    >
                      Keep Mine
                    </button>
                    <button
                      type="button"
                      onClick={() => onDecide(c.field, { kind: 'take_theirs' })}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                        dec?.kind === 'take_theirs'
                          ? 'border-[#FA6754] bg-[#FA6754] text-[#141416]'
                          : 'border-[#FA6754]/40 text-[#FA6754] hover:bg-[#FA6754]/20'
                      }`}
                    >
                      Take Theirs
                    </button>
                    {c.field !== 'splits' && (
                      <button
                        type="button"
                        onClick={() =>
                          onDecide(c.field, { kind: 'edit_merged', mergedValue: c.local })
                        }
                        className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                          dec?.kind === 'edit_merged'
                            ? 'border-[#7B7FF6] bg-[#7B7FF6] text-[#141416]'
                            : 'border-[#7B7FF6]/40 text-[#7B7FF6] hover:bg-[#7B7FF6]/20'
                        }`}
                      >
                        Edit Merged
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                  <div className="rounded-xl bg-[#222225] p-2">
                    <span className="block text-[10px] text-[#9B9BA3]">Base</span>
                    <span className="break-words text-[#9B9BA3]">
                      {formatConflictValue(c.field, c.base, baseCurrency)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#222225] p-2">
                    <span className="block text-[10px] text-[#BCEBF3]">Yours (Local)</span>
                    <span className="break-words text-white">
                      {formatConflictValue(c.field, c.local, baseCurrency)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#222225] p-2">
                    <span className="block text-[10px] text-[#FA6754]">Theirs (Remote)</span>
                    <span className="break-words text-white">
                      {formatConflictValue(c.field, c.remote, baseCurrency)}
                    </span>
                  </div>
                </div>

                {dec?.kind === 'edit_merged' && (
                  <div className="mt-2.5">
                    <label className="mb-1 block text-[10px] text-[#7B7FF6]">
                      Custom Merged Value ({c.field})
                    </label>
                    <input
                      type={
                        c.field === 'amount_minor'
                          ? 'number'
                          : c.field === 'expense_date'
                          ? 'date'
                          : 'text'
                      }
                      value={String(dec.mergedValue ?? '')}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const nextVal = c.field === 'amount_minor' ? Number(raw) : raw;
                        onDecide(c.field, { kind: 'edit_merged', mergedValue: nextVal });
                      }}
                      className="w-full rounded-xl border border-[#7B7FF6] bg-[#222225] px-3 py-1.5 text-xs text-white outline-none"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          disabled={unresolvedCount > 0 || saving}
          onClick={onRetry}
          className="w-full rounded-full bg-[#FA6754] py-3 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90 disabled:opacity-50"
        >
          {saving
            ? 'Retrying...'
            : unresolvedCount === 0
            ? 'Retry with Merged Version'
            : `Resolve ${unresolvedCount} remaining field${unresolvedCount === 1 ? '' : 's'}`}
        </button>
      </div>
    </div>
  );
}
