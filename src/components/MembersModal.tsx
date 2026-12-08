'use client';

import {
  CalendarClock,
  Check,
  Copy,
  Link2,
  RefreshCw,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useState } from 'react';
import {
  previewMemberDateReconciliation,
  type ReconciliationPreviewResult,
} from '@/lib/finance/reconciliation';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type {
  Expense,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  Trip,
  TripMember,
} from '@/types/trip';

interface MembersModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  members: TripMember[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  adjustments: ExpenseSplitAdjustment[];
  isAdmin: boolean;
  currentMemberId: string;
  onMarkLeft: (member: TripMember, leftAt: string) => Promise<void>;
  onReactivate: (member: TripMember) => Promise<void>;
  onUpdateUpi: (memberId: string, upiId: string) => Promise<void>;
  onAddManualMember: (name: string, joinedAt: string, upi?: string) => Promise<boolean>;
  onDeleteMember: (member: TripMember) => Promise<boolean>;
  onRotateJoinCode: () => Promise<string | null>;
  onApplyReconciliation: (params: {
    targetMemberId: string;
    newJoinedAt: string;
    newLeftAt: string | null;
    reason: string;
    adjustments: { expense_id: string; member_id: string; delta_minor: number }[];
  }) => Promise<boolean>;
}

export function MembersModal({
  open,
  onClose,
  trip,
  members,
  expenses,
  splits,
  adjustments,
  isAdmin,
  currentMemberId,
  onMarkLeft,
  onReactivate,
  onUpdateUpi,
  onAddManualMember,
  onDeleteMember,
  onRotateJoinCode,
  onApplyReconciliation,
}: MembersModalProps) {
  const [copied, setCopied] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [newName, setNewName] = useState('');
  const [newJoinedAt, setNewJoinedAt] = useState(trip.start_date);
  const [newUpi, setNewUpi] = useState('');
  const [leaveTargetId, setLeaveTargetId] = useState<string | null>(null);
  const [leaveDate, setLeaveDate] = useState(new Date().toISOString().slice(0, 10));
  const [editingUpiId, setEditingUpiId] = useState<string | null>(null);
  const [upiDraft, setUpiDraft] = useState('');

  // Date Reconciliation State
  const [reconTarget, setReconTarget] = useState<TripMember | null>(null);
  const [reconJoinedAt, setReconJoinedAt] = useState('');
  const [reconLeftAt, setReconLeftAt] = useState('');
  const [reconReason, setReconReason] = useState('');
  const [reconPreview, setReconPreview] = useState<ReconciliationPreviewResult | null>(null);
  const [reconSaving, setReconSaving] = useState(false);

  if (!open) return null;

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/join/${trip.join_code}`
      : `/join/${trip.join_code}`;

  function copyInvite() {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const ok = await onAddManualMember(newName, newJoinedAt, newUpi);
    if (ok) {
      setNewName('');
      setNewUpi('');
    }
  }

  function openReconcile(member: TripMember) {
    setReconTarget(member);
    setReconJoinedAt(member.joined_at);
    setReconLeftAt(member.left_at ?? '');
    setReconReason('');
    setReconPreview(
      previewMemberDateReconciliation({
        members,
        targetMemberId: member.id,
        newJoinedAt: member.joined_at,
        newLeftAt: member.left_at,
        tripStartDate: trip.start_date,
        expenses,
        splits,
        adjustments,
      })
    );
  }

  function refreshReconcilePreview(member: TripMember, nextJoined: string, nextLeft: string) {
    if (!nextJoined) return;
    setReconPreview(
      previewMemberDateReconciliation({
        members,
        targetMemberId: member.id,
        newJoinedAt: nextJoined,
        newLeftAt: nextLeft.trim() || null,
        tripStartDate: trip.start_date,
        expenses,
        splits,
        adjustments,
      })
    );
  }

  async function confirmReconciliation(e: React.FormEvent) {
    e.preventDefault();
    if (!reconTarget || !reconPreview) return;
    setReconSaving(true);
    const ok = await onApplyReconciliation({
      targetMemberId: reconTarget.id,
      newJoinedAt: reconJoinedAt,
      newLeftAt: reconLeftAt.trim() || null,
      reason: reconReason.trim() || 'Trip Admin date reconciliation',
      adjustments: reconPreview.adjustments,
    });
    setReconSaving(false);
    if (ok) {
      setReconTarget(null);
      setReconPreview(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:rounded-3xl sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Trip Group & Invites
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close members modal"
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Shareable Link & Join Code */}
        <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 dark:border-indigo-900 dark:bg-indigo-950/40">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-indigo-950 dark:text-indigo-200">
              Invite Friends via Link or Code
            </p>
            {isAdmin && (
              <button
                type="button"
                disabled={rotatingCode}
                onClick={async () => {
                  setRotatingCode(true);
                  await onRotateJoinCode();
                  setRotatingCode(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-white dark:bg-slate-900 dark:text-indigo-300"
              >
                <RefreshCw className={`h-3 w-3 ${rotatingCode ? 'animate-spin' : ''}`} />
                Rotate Code
              </button>
            )}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-indigo-800 dark:bg-slate-950 dark:text-slate-200">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span className="truncate font-mono">{shareUrl}</span>
            </div>
            <button
              type="button"
              onClick={copyInvite}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-indigo-800 dark:text-indigo-300">
            Join Code: <strong className="font-mono text-xs">{trip.join_code}</strong>
          </p>
        </div>

        {/* Reconciliation Confirmation Drawer */}
        {reconTarget && reconPreview && (
          <form
            onSubmit={confirmReconciliation}
            className="mt-4 space-y-3 rounded-2xl border-2 border-indigo-400 bg-indigo-50/40 p-4 dark:border-indigo-700 dark:bg-indigo-950/30"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-indigo-950 dark:text-indigo-200">
                Reconcile Dates for {reconTarget.display_name}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setReconTarget(null);
                  setReconPreview(null);
                }}
                className="text-xs font-semibold text-slate-500"
              >
                Cancel
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  New Join Date
                </label>
                <input
                  type="date"
                  required
                  value={reconJoinedAt}
                  onChange={(e) => {
                    setReconJoinedAt(e.target.value);
                    refreshReconcilePreview(reconTarget, e.target.value, reconLeftAt);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Exit Date (blank = active)
                </label>
                <input
                  type="date"
                  min={reconJoinedAt}
                  value={reconLeftAt}
                  onChange={(e) => {
                    setReconLeftAt(e.target.value);
                    refreshReconcilePreview(reconTarget, reconJoinedAt, e.target.value);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="font-bold text-slate-800 dark:text-slate-100">
                Append-Only Adjustment Preview ({reconPreview.affectedExpenses.length} expense
                {reconPreview.affectedExpenses.length === 1 ? '' : 's'} impacted)
              </p>

              {reconPreview.affectedExpenses.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  No historical expense splits change for these dates.
                </p>
              ) : (
                <div className="max-h-40 space-y-2 overflow-y-auto">
                  {reconPreview.affectedExpenses.map((exp) => (
                    <div key={exp.expenseId} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        {exp.title} ({exp.expenseDate})
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {exp.memberDeltas.map((d) => (
                          <span
                            key={d.memberId}
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              d.deltaMinor > 0
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {d.displayName}: {formatMinorToCurrency(d.oldEffectiveMinor, trip.base_currency)}{' '}
                            → {formatMinorToCurrency(d.newEffectiveMinor, trip.base_currency)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {reconPreview.memberNetDeltas.length > 0 && (
                <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Net Balance Impact:
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {reconPreview.memberNetDeltas.map((d) => (
                      <span
                        key={d.memberId}
                        className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-800"
                      >
                        {d.displayName}: {d.netDeltaMinor > 0 ? '+' : ''}
                        {formatMinorToCurrency(d.netDeltaMinor, trip.base_currency)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {reconPreview.skippedOverriddenExpenses.length > 0 && (
                <p className="text-[11px] text-amber-700">
                  Preserved {reconPreview.skippedOverriddenExpenses.length} Admin-overridden expense(s) unchanged.
                </p>
              )}
            </div>

            <input
              type="text"
              value={reconReason}
              onChange={(e) => setReconReason(e.target.value)}
              placeholder="Reason (e.g., Neha booked earlier flight and joined Day 2)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            />

            <button
              type="submit"
              disabled={reconSaving || trip.status === 'closed'}
              className="w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {reconSaving
                ? 'Appending Zero-Sum Adjustments...'
                : 'Confirm & Append Reconciliation Ledger'}
            </button>
          </form>
        )}

        {/* Roster */}
        <div className="mt-5 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Members ({members.length})
          </h3>
          {members.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {m.display_name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        m.role === 'admin'
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {m.role}
                    </span>
                    {!m.user_id && (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                        Guest
                      </span>
                    )}
                    {m.status === 'left' && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        Left {m.left_at}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Joined {m.joined_at} • UPI: {m.upi_id || 'Not set'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(isAdmin || m.id === currentMemberId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUpiId(m.id);
                        setUpiDraft(m.upi_id ?? '');
                      }}
                      className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      Edit UPI
                    </button>
                  )}

                  {isAdmin && trip.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => openReconcile(m)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700"
                    >
                      <CalendarClock className="h-3 w-3" />
                      Reconcile Dates
                    </button>
                  )}

                  {isAdmin && m.role !== 'admin' && (
                    <>
                      {m.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setLeaveTargetId(m.id);
                            setLeaveDate(trip.end_date);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800"
                        >
                          <UserMinus className="h-3 w-3" />
                          Mark Left
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onReactivate(m)}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"
                        >
                          Reactivate
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteMember(m)}
                        title="Remove member (blocked if they have financial records)"
                        className="rounded-lg border border-rose-200 p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editingUpiId === m.id && (
                <div className="mt-2.5 flex gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                  <input
                    type="text"
                    value={upiDraft}
                    onChange={(e) => setUpiDraft(e.target.value)}
                    placeholder="name@okicici"
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await onUpdateUpi(m.id, upiDraft);
                      setEditingUpiId(null);
                    }}
                    className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Save
                  </button>
                </div>
              )}

              {leaveTargetId === m.id && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
                  <span className="font-medium text-slate-700 dark:text-slate-300">Exit Date:</span>
                  <input
                    type="date"
                    min={m.joined_at}
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await onMarkLeft(m, leaveDate);
                      setLeaveTargetId(null);
                    }}
                    className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white"
                  >
                    Confirm Exit
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveTargetId(null)}
                    className="text-slate-500"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Admin quick-add offline/guest companion */}
        {isAdmin && (
          <form
            onSubmit={handleAddMember}
            className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950"
          >
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
              <UserPlus className="h-3.5 w-3.5 text-indigo-600" />
              Add Offline / Guest Companion (No Account Required)
            </h4>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="date"
                required
                value={newJoinedAt}
                onChange={(e) => setNewJoinedAt(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <input
                type="text"
                value={newUpi}
                onChange={(e) => setNewUpi(e.target.value)}
                placeholder="UPI ID (optional)"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <button
              type="submit"
              className="mt-2.5 w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-indigo-600"
            >
              Add Companion
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
