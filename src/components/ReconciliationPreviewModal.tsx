'use client';

import { X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { previewMemberDateReconciliation } from '@/lib/finance/reconciliation';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type {
  Expense,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  Trip,
  TripMember,
} from '@/types/trip';

interface ReconciliationPreviewModalProps {
  targetMember: TripMember | null;
  initialLeftAtOverride?: string | null;
  trip: Trip;
  members: TripMember[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  adjustments: ExpenseSplitAdjustment[];
  onClose: () => void;
  onApply: (params: {
    targetMemberId: string;
    newJoinedAt: string;
    newLeftAt: string | null;
    reason: string;
    adjustments: { expense_id: string; member_id: string; delta_minor: number }[];
  }) => Promise<boolean>;
}

export function ReconciliationPreviewModal({
  targetMember,
  initialLeftAtOverride,
  trip,
  members,
  expenses,
  splits,
  adjustments,
  onClose,
  onApply,
}: ReconciliationPreviewModalProps) {
  const [joinedAt, setJoinedAt] = useState(targetMember?.joined_at ?? trip.start_date);
  const [leftAt, setLeftAt] = useState(
    initialLeftAtOverride !== undefined
      ? initialLeftAtOverride ?? ''
      : targetMember?.left_at ?? ''
  );
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(Boolean(targetMember), dialogRef, onClose);

  const preview = useMemo(() => {
    if (!targetMember || !joinedAt) return null;
    return previewMemberDateReconciliation({
      members,
      targetMemberId: targetMember.id,
      newJoinedAt: joinedAt,
      newLeftAt: leftAt.trim() || null,
      tripStartDate: trip.start_date,
      expenses,
      splits,
      adjustments,
    });
  }, [targetMember, joinedAt, leftAt, members, trip.start_date, expenses, splits, adjustments]);

  if (!targetMember || !preview) return null;

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!targetMember || !preview) return;
    setSaving(true);
    const ok = await onApply({
      targetMemberId: targetMember.id,
      newJoinedAt: joinedAt,
      newLeftAt: leftAt.trim() || null,
      reason: reason.trim() || 'Trip Admin date reconciliation',
      adjustments: preview.adjustments,
    });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/80 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Reconcile dates for ${targetMember.display_name}`}
    >
      <div
        ref={dialogRef}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] border border-white/10 bg-[#222225] p-5 text-white sm:rounded-[28px] sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex rounded-full bg-[#BCEBF3] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
              APPEND-ONLY LEDGER RECONCILIATION
            </span>
            <h3 className="mt-2 font-display text-xl font-bold uppercase text-white">
              Reconcile Dates for {targetMember.display_name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reconciliation preview"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="mt-4 space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono-tech text-[11px] font-medium text-[#A8A8B3]">
                New Join Date
              </label>
              <input
                type="date"
                required
                value={joinedAt}
                onChange={(e) => setJoinedAt(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none focus:border-[#BCEBF3]"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono-tech text-[11px] font-medium text-[#A8A8B3]">
                Exit Date (blank = active)
              </label>
              <input
                type="date"
                min={joinedAt}
                value={leftAt}
                onChange={(e) => setLeftAt(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none focus:border-[#BCEBF3]"
              />
            </div>
          </div>

          <div className="space-y-2.5 rounded-[20px] bg-[#161618] p-3.5 text-xs">
            <p className="font-display text-xs font-bold uppercase text-white">
              Zero-Sum Adjustment Preview ({preview.affectedExpenses.length} expense
              {preview.affectedExpenses.length === 1 ? '' : 's'} impacted)
            </p>

            {preview.affectedExpenses.length === 0 ? (
              <p className="font-mono-tech text-[11px] text-[#A8A8B3]">
                No historical expense splits change for these dates.
              </p>
            ) : (
              <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                {preview.affectedExpenses.map((exp) => (
                  <div key={exp.expenseId} className="rounded-xl bg-[#2C2C30] p-2.5">
                    <p className="font-display text-xs font-bold text-white">
                      {exp.title} ({exp.expenseDate})
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {exp.memberDeltas.map((d) => (
                        <span
                          key={d.memberId}
                          className={`rounded-full px-2 py-0.5 font-mono-tech text-[10px] font-bold ${
                            d.deltaMinor > 0
                              ? 'bg-[#FA6754] text-[#141416]'
                              : 'bg-[#BCEBF3] text-[#141416]'
                          }`}
                        >
                          {d.displayName}:{' '}
                          {formatMinorToCurrency(d.oldEffectiveMinor, trip.base_currency)} →{' '}
                          {formatMinorToCurrency(d.newEffectiveMinor, trip.base_currency)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {preview.memberNetDeltas.length > 0 && (
              <div className="border-t border-white/10 pt-2">
                <p className="font-mono-tech text-[11px] text-[#A8A8B3]">Net Balance Impact:</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {preview.memberNetDeltas.map((d) => (
                    <span
                      key={d.memberId}
                      className="rounded-full bg-[#161618] border border-white/15 px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-[#BCEBF3]"
                    >
                      {d.displayName}: {d.netDeltaMinor > 0 ? '+' : ''}
                      {formatMinorToCurrency(d.netDeltaMinor, trip.base_currency)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {preview.skippedOverriddenExpenses.length > 0 && (
              <p className="font-mono-tech text-[11px] font-semibold text-[#FCD866]">
                Preserved {preview.skippedOverriddenExpenses.length} Admin-overridden expense(s)
                unchanged.
              </p>
            )}
          </div>

          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (e.g., Karan departed Udaipur on Day 5)"
            className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-xs text-white placeholder:text-[#A8A8B3] outline-none focus:border-[#BCEBF3]"
          />

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-full bg-[#2C2C30] py-2.5 font-display text-xs font-bold uppercase text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || trip.status === 'closed'}
              className="flex-2 rounded-full bg-[#BCEBF3] px-5 py-2.5 font-display text-xs font-bold uppercase text-[#141416] transition hover:bg-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {saving
                ? 'Appending Zero-Sum Adjustments...'
                : 'Confirm & Append Reconciliation Ledger'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
