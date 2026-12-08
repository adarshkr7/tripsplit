'use client';

import {
  CalendarClock,
  Check,
  Copy,
  Link2,
  Mail,
  QrCode,
  RefreshCw,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { QrInviteModal } from '@/components/QrInviteModal';
import { ReconciliationPreviewModal } from '@/components/ReconciliationPreviewModal';
import { MemberAvatar } from '@/components/ui/Primitives';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { getLocalIsoDate } from '@/lib/date';
import {
  createClient,
  getGoogleAuthStatus,
  startGoogleAuth,
  type GoogleAuthStatus,
} from '@/lib/supabase/client';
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
  onUpdateEmail?: (memberId: string, email: string) => Promise<void>;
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
  onUpdateEmail,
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
  const [leaveDate, setLeaveDate] = useState(() => getLocalIsoDate());
  const [editingUpiId, setEditingUpiId] = useState<string | null>(null);
  const [upiDraft, setUpiDraft] = useState('');
  const [editingEmailId, setEditingEmailId] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [linkStatus, setLinkStatus] = useState<string | null>(null);
  const [googleStatus, setGoogleStatus] = useState<GoogleAuthStatus>({
    linked: false,
    email: null,
    isAnonymous: true,
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    try {
      const supabase = createClient();
      void getGoogleAuthStatus(supabase).then((st) => {
        if (!cancelled) setGoogleStatus(st);
      });
    } catch {
      // Ignore if unconfigured
    }
    return () => {
      cancelled = true;
    };
  }, [open]);

  const [reconTarget, setReconTarget] = useState<TripMember | null>(null);
  const [reconLeftOverride, setReconLeftOverride] = useState<string | null | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);
  const isTripOpen = trip.status === 'active';

  useDialogA11y(open && !reconTarget && !qrOpen, dialogRef, onClose);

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

  function openReconcile(member: TripMember, leftOverride?: string | null) {
    setReconLeftOverride(leftOverride);
    setReconTarget(member);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/80 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Trip Group and Invites"
    >
      <div
        ref={dialogRef}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-white/10 bg-[#222225] p-5 text-white sm:rounded-[28px] sm:p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="inline-flex rounded-full bg-[#FA6754] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
              GROUP & INVITES
            </span>
            <h2 className="mt-1.5 font-display text-xl font-bold uppercase tracking-[-0.02em] text-white">
              TRIP GROUP ({members.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close members modal"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shareable Link & Join Code */}
        <div className="mt-4 rounded-[24px] bg-[#7B7FF6] p-4 text-[#141416]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-xs font-bold uppercase tracking-wider">
              Invite Friends via Link or Code
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="inline-flex items-center gap-1 rounded-full bg-[#BCEBF3] px-3 py-1 font-mono-tech text-[11px] font-bold text-[#141416] hover:bg-white"
              >
                <QrCode className="h-3 w-3" />
                QR
              </button>
              {isAdmin && isTripOpen && (
                <button
                  type="button"
                  disabled={rotatingCode}
                  onClick={async () => {
                    setRotatingCode(true);
                    await onRotateJoinCode();
                    setRotatingCode(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 font-mono-tech text-[11px] font-bold text-[#141416] hover:bg-[#BCEBF3]"
                >
                  <RefreshCw className={`h-3 w-3 ${rotatingCode ? 'animate-spin' : ''}`} />
                  Rotate Code
                </button>
              )}
            </div>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-[#161618] px-3.5 py-2 font-mono-tech text-xs text-white">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-[#BCEBF3]" />
              <span className="truncate">{shareUrl}</span>
            </div>
            <button
              type="button"
              onClick={copyInvite}
              className="inline-flex items-center gap-1 rounded-full bg-[#FA6754] px-3.5 py-2 font-display text-xs font-bold uppercase text-[#141416]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-2 font-mono-tech text-[11px] font-semibold text-[#141416]">
            Join Code: <strong className="rounded bg-[#141416] px-2 py-0.5 text-xs text-white">{trip.join_code}</strong>
          </p>
        </div>

        {/* Roster */}
        <div className="mt-5 space-y-2.5">
          <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#9B9BA3]">
            MEMBERS ({members.length})
          </h3>
          {members.map((m, idx) => (
            <div
              key={m.id}
              className="rounded-[22px] border border-white/10 bg-[#2C2C30] p-3.5 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <MemberAvatar name={m.display_name} index={idx} size="sm" />
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-display text-sm font-bold uppercase text-white">
                        {m.display_name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono-tech text-[10px] font-bold uppercase ${
                          m.role === 'admin'
                            ? 'bg-[#FA6754] text-[#141416]'
                            : 'bg-[#222225] text-[#9B9BA3]'
                        }`}
                      >
                        {m.role}
                      </span>
                      {!m.user_id && (
                        <span className="rounded-full bg-[#BCEBF3] px-2 py-0.5 font-mono-tech text-[10px] font-bold text-[#141416]">
                          Guest
                        </span>
                      )}
                      {m.status === 'left' && (
                        <span className="rounded-full bg-[#FCD866] px-2 py-0.5 font-mono-tech text-[10px] font-bold text-[#141416]">
                          Left {m.left_at}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono-tech text-[11px] text-[#9B9BA3]">
                      Joined {m.joined_at} <span className="mx-1 text-white/25">|</span> UPI:{' '}
                      {m.upi_id || 'Not set'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {isTripOpen && (isAdmin || m.id === currentMemberId) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUpiId(m.id);
                          setUpiDraft(m.upi_id ?? '');
                        }}
                        className="rounded-full bg-[#222225] px-2.5 py-1 font-mono-tech text-[11px] text-white hover:bg-white hover:text-[#141416]"
                      >
                        Edit UPI
                      </button>
                      {onUpdateEmail && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEmailId(m.id);
                            setEmailDraft(m.email ?? '');
                          }}
                          className="inline-flex items-center gap-1 rounded-full bg-[#222225] px-2.5 py-1 font-mono-tech text-[11px] text-white hover:bg-white hover:text-[#141416]"
                        >
                          <Mail className="h-3 w-3" />
                          {m.email ? 'Email' : '+ Email'}
                        </button>
                      )}
                    </>
                  )}

                  {isAdmin && isTripOpen && (
                    <button
                      type="button"
                      onClick={() => openReconcile(m)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#BCEBF3] px-2.5 py-1 font-mono-tech text-[11px] font-bold text-[#141416]"
                    >
                      <CalendarClock className="h-3 w-3" />
                      Reconcile Dates
                    </button>
                  )}

                  {trip.is_demo && isAdmin && isTripOpen && m.role !== 'admin' && m.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => openReconcile(m, '2026-12-03')}
                      className="inline-flex items-center gap-1 rounded-full bg-[#C6D3C9] px-2.5 py-1 font-mono-tech text-[11px] font-bold text-[#141416]"
                    >
                      Simulate Day-3 Leave
                    </button>
                  )}

                  {isAdmin && isTripOpen && m.role !== 'admin' && (
                    <>
                      {m.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setLeaveTargetId(m.id);
                            setLeaveDate(trip.end_date);
                          }}
                          className="inline-flex items-center gap-1 rounded-full bg-[#FCD866] px-2.5 py-1 font-mono-tech text-[11px] font-bold text-[#141416]"
                        >
                          <UserMinus className="h-3 w-3" />
                          Mark Left
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onReactivate(m)}
                          className="rounded-full bg-[#C6D3C9] px-2.5 py-1 font-mono-tech text-[11px] font-bold text-[#141416]"
                        >
                          Reactivate
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteMember(m)}
                        title="Remove member (blocked if they have financial records)"
                        aria-label={`Remove ${m.display_name}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#222225] text-[#FA6754] hover:bg-[#FA6754] hover:text-[#141416]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editingUpiId === m.id && (
                <div className="mt-2.5 flex gap-2 border-t border-white/10 pt-2.5">
                  <input
                    type="text"
                    value={upiDraft}
                    onChange={(e) => setUpiDraft(e.target.value)}
                    placeholder="name@okicici"
                    className="flex-1 rounded-full border border-white/10 bg-[#222225] px-3 py-1.5 font-mono-tech text-xs text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await onUpdateUpi(m.id, upiDraft);
                      setEditingUpiId(null);
                    }}
                    className="rounded-full bg-[#FA6754] px-3.5 py-1.5 font-display text-xs font-bold uppercase text-[#141416]"
                  >
                    Save
                  </button>
                </div>
              )}

              {editingEmailId === m.id && onUpdateEmail && (
                <div className="mt-2.5 flex gap-2 border-t border-white/10 pt-2.5">
                  <input
                    type="email"
                    value={emailDraft}
                    onChange={(e) => setEmailDraft(e.target.value)}
                    placeholder="traveler@example.com"
                    className="flex-1 rounded-full border border-white/10 bg-[#222225] px-3 py-1.5 font-mono-tech text-xs text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await onUpdateEmail(m.id, emailDraft);
                      setEditingEmailId(null);
                    }}
                    className="rounded-full bg-[#BCEBF3] px-3.5 py-1.5 font-display text-xs font-bold uppercase text-[#141416]"
                  >
                    Save
                  </button>
                </div>
              )}

              {leaveTargetId === m.id && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2.5 font-mono-tech text-xs">
                  <span className="text-[#9B9BA3]">Exit Date:</span>
                  <input
                    type="date"
                    min={m.joined_at}
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="rounded-xl border border-white/10 bg-[#222225] px-2.5 py-1 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await onMarkLeft(m, leaveDate);
                      setLeaveTargetId(null);
                    }}
                    className="rounded-full bg-[#FCD866] px-3 py-1 font-bold text-[#141416]"
                  >
                    Confirm Exit
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveTargetId(null)}
                    className="text-[#9B9BA3] hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Admin quick-add offline/guest companion */}
        {isAdmin && isTripOpen && (
          <form
            onSubmit={handleAddMember}
            className="mt-5 rounded-[24px] border border-white/10 bg-[#161618] p-4"
          >
            <h4 className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-[#BCEBF3]">
              <UserPlus className="h-3.5 w-3.5 text-[#FA6754]" />
              Add Offline / Guest Companion
            </h4>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name"
                className="rounded-full border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none"
              />
              <input
                type="date"
                required
                value={newJoinedAt}
                onChange={(e) => setNewJoinedAt(e.target.value)}
                className="rounded-full border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none"
              />
              <input
                type="text"
                value={newUpi}
                onChange={(e) => setNewUpi(e.target.value)}
                placeholder="UPI ID (optional)"
                className="rounded-full border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none"
              />
            </div>
            <button
              type="submit"
              className="mt-3 w-full rounded-full bg-[#FA6754] py-2.5 font-display text-xs font-bold uppercase text-[#141416]"
            >
              Add Companion
            </button>
          </form>
        )}

        <div className="mt-4 border-t border-white/10 pt-3">
          {googleStatus.linked ? (
            <div className="w-full rounded-full border border-[#C6D3C9]/40 bg-[#161618] px-3 py-2 text-center font-mono-tech text-xs font-semibold text-[#C6D3C9]">
              Google Sync Active{googleStatus.email ? ` · ${googleStatus.email}` : ''}
            </div>
          ) : (
            <button
              type="button"
              onClick={async () => {
                setLinkStatus(null);
                const supabase = createClient();
                const { errorMessage } = await startGoogleAuth(
                  supabase,
                  'link',
                  `/trip/${trip.id}`
                );
                if (errorMessage) {
                  setLinkStatus(errorMessage);
                }
              }}
              className="w-full rounded-full border border-white/15 bg-[#161618] py-2 font-mono-tech text-xs font-semibold text-[#BCEBF3] hover:bg-[#2C2C30]"
            >
              Link Google Account to Sync Across Devices
            </button>
          )}
          {linkStatus && (
            <p className="mt-1.5 text-center font-mono-tech text-[11px] text-[#9B9BA3]">
              {linkStatus}
            </p>
          )}
        </div>
      </div>

      <QrInviteModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        trip={trip}
        isAdmin={isAdmin}
        onRotateJoinCode={onRotateJoinCode}
      />

      <ReconciliationPreviewModal
        key={reconTarget ? `${reconTarget.id}-${reconLeftOverride ?? 'default'}` : 'closed'}
        targetMember={reconTarget}
        initialLeftAtOverride={reconLeftOverride}
        trip={trip}
        members={members}
        expenses={expenses}
        splits={splits}
        adjustments={adjustments}
        onClose={() => {
          setReconTarget(null);
          setReconLeftOverride(undefined);
        }}
        onApply={onApplyReconciliation}
      />
    </div>
  );
}
