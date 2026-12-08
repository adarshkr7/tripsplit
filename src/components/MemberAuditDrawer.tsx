'use client';

import { ChevronDown, ChevronUp, ShieldCheck, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { MemberAuditSummary } from '@/lib/finance/analytics';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { Trip, TripMember } from '@/types/trip';

interface MemberAuditDrawerProps {
  auditMember: TripMember | null;
  auditSummary: MemberAuditSummary | null;
  trip: Trip;
  onClose: () => void;
}

export function MemberAuditDrawer({
  auditMember,
  auditSummary,
  trip,
  onClose,
}: MemberAuditDrawerProps) {
  const [expandedHistoryExpenseId, setExpandedHistoryExpenseId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const isOpen = Boolean(auditMember && auditSummary);
  useDialogA11y(isOpen, dialogRef, onClose);

  if (!auditMember || !auditSummary) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/80 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Financial audit for ${auditMember.display_name}`}
    >
      <div
        ref={dialogRef}
        className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] border border-white/10 bg-[#222225] p-5 text-white sm:rounded-[28px] sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex rounded-full bg-[#BCEBF3] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
              DETERMINISTIC AUDIT LEDGER
            </span>
            <h3 className="mt-2 font-display text-xl font-bold uppercase text-white">
              Why does {auditMember.display_name} owe/get this?
            </h3>
            <p className="mt-0.5 font-mono-tech text-xs text-[#A8A8B3]">
              Joined {auditMember.joined_at}
              {auditMember.left_at ? `, Left ${auditMember.left_at}` : ', Active'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audit drawer"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Equation Summary Card (High-Contrast Dark Pills inside Periwinkle Bento) */}
        <div className="mt-4 rounded-[22px] bg-[#7B7FF6] p-4 text-[#141416]">
          <p className="font-display text-xs font-bold uppercase tracking-wider text-[#141416]">
            NET BALANCE EQUATION
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl bg-[#161618] p-2.5 text-white">
              <span className="font-mono-tech text-[10px] text-[#A8A8B3]">Paid</span>
              <p className="mt-0.5 font-display text-sm font-bold tabular-nums">
                {formatMinorToCurrency(auditSummary.totalPaidMinor, trip.base_currency)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#161618] p-2.5 text-white">
              <span className="font-mono-tech text-[10px] text-[#A8A8B3]">− Consumed</span>
              <p className="mt-0.5 font-display text-sm font-bold tabular-nums">
                {formatMinorToCurrency(auditSummary.totalConsumedMinor, trip.base_currency)}
              </p>
            </div>
            <div className="rounded-2xl bg-[#161618] p-2.5 text-white">
              <span className="font-mono-tech text-[10px] text-[#A8A8B3]">+ Settled</span>
              <p className="mt-0.5 font-display text-sm font-bold tabular-nums">
                {formatMinorToCurrency(
                  auditSummary.settlementsSentMinor - auditSummary.settlementsReceivedMinor,
                  trip.base_currency
                )}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-2.5 text-[#141416]">
              <span className="font-mono-tech text-[10px] font-semibold text-[#141416]">
                = Net
              </span>
              <p className="mt-0.5 font-display text-sm font-bold tabular-nums text-[#141416]">
                {auditSummary.netMinor >= 0 ? '+' : ''}
                {formatMinorToCurrency(auditSummary.netMinor, trip.base_currency)}
              </p>
            </div>
          </div>
        </div>

        {/* Included Expenses */}
        <div className="mt-5 space-y-2">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#A8A8B3]">
            INCLUDED EXPENSES ({auditSummary.included.length})
          </h4>
          {auditSummary.included.length === 0 ? (
            <p className="py-3 font-mono-tech text-xs text-[#A8A8B3]">No included expenses yet.</p>
          ) : (
            auditSummary.included.map((r) => {
              const historyOpen = expandedHistoryExpenseId === r.expenseId;
              return (
                <div
                  key={r.expenseId}
                  className="rounded-[20px] border border-white/10 bg-[#2C2C30] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-bold text-white">{r.title}</p>
                      <p className="font-mono-tech text-[11px] text-[#A8A8B3]">
                        {r.date} — Paid by {r.paidByName}
                      </p>
                      <p className="mt-1 font-mono-tech text-[11px] text-white">
                        Paid: {formatMinorToCurrency(r.paidByMeMinor, trip.base_currency)} | Share:{' '}
                        {formatMinorToCurrency(r.effectiveShareMinor, trip.base_currency)}
                        {r.adjustmentDeltaMinor !== 0 && (
                          <span className="ml-1 font-semibold text-[#BCEBF3]">
                            (Orig {formatMinorToCurrency(r.originalShareMinor, trip.base_currency)}{' '}
                            {r.adjustmentDeltaMinor > 0 ? '+' : ''}
                            {formatMinorToCurrency(r.adjustmentDeltaMinor, trip.base_currency)})
                          </span>
                        )}
                      </p>
                    </div>
                    <span
                      className={`font-display text-base font-bold tabular-nums ${
                        r.netEffectMinor >= 0 ? 'text-[#BCEBF3]' : 'text-[#FA6754]'
                      }`}
                    >
                      {r.netEffectMinor >= 0 ? '+' : ''}
                      {formatMinorToCurrency(r.netEffectMinor, trip.base_currency)}
                    </span>
                  </div>

                  {r.reconciliationNotes.length > 0 && (
                    <div className="mt-2.5 border-t border-white/10 pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryExpenseId(historyOpen ? null : r.expenseId)
                        }
                        className="inline-flex items-center gap-1 font-mono-tech text-[11px] font-semibold text-[#BCEBF3]"
                      >
                        {historyOpen ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                        Recorded Adjustment History ({r.reconciliationNotes.length})
                      </button>
                      {historyOpen && (
                        <div className="mt-1.5 space-y-1 font-mono-tech text-[11px] text-[#A8A8B3]">
                          {r.reconciliationNotes.map((n, idx) => (
                            <p key={idx}>
                              {new Date(n.createdAt).toLocaleString()}:{' '}
                              {n.deltaMinor > 0 ? '+' : ''}
                              {formatMinorToCurrency(n.deltaMinor, trip.base_currency)} ({n.reason})
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Not Charged / Excluded Expenses */}
        <div className="mt-5 space-y-2">
          <h4 className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-[#C6D3C9]">
            <ShieldCheck className="h-3.5 w-3.5" />
            NOT CHARGED / EXCLUDED ({auditSummary.excluded.length})
          </h4>
          {auditSummary.excluded.length === 0 ? (
            <p className="font-mono-tech text-xs text-[#A8A8B3]">
              No expenses were excluded for {auditMember.display_name}.
            </p>
          ) : (
            auditSummary.excluded.map((ex) => (
              <div
                key={ex.expenseId}
                className="flex items-center justify-between gap-2 rounded-[20px] bg-[#C6D3C9] p-3.5 text-xs text-[#141416]"
              >
                <div>
                  <p className="font-display text-sm font-bold">{ex.title}</p>
                  <p className="font-mono-tech text-[11px] text-[#141416]">
                    {ex.date} — Total {formatMinorToCurrency(ex.totalMinor, trip.base_currency)}
                  </p>
                </div>
                <span className="rounded-full bg-[#141416] px-2.5 py-1 font-mono-tech text-[10px] font-bold text-[#C6D3C9]">
                  {ex.reasonLabel}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
