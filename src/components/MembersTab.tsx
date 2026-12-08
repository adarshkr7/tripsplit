'use client';

import {
  CalendarClock,
  Check,
  Copy,
  Link2,
  Mail,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  UserMinus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { TravelersHero } from '@/components/illustrations/TravelersHero';
import { QrInviteModal } from '@/components/QrInviteModal';
import { ReconciliationPreviewModal } from '@/components/ReconciliationPreviewModal';
import {
  ActionCircleButton,
  FilterPill,
  MemberAvatar,
  NestedStatTile,
} from '@/components/ui/Primitives';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { MemberBalance } from '@/lib/finance/types';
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

interface MembersTabProps {
  trip: Trip;
  members: TripMember[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  adjustments: ExpenseSplitAdjustment[];
  balances: MemberBalance[];
  isAdmin: boolean;
  currentMemberId: string;
  onOpenAudit: (memberId: string) => void;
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

export function MembersTab({
  trip,
  members,
  expenses,
  splits,
  adjustments,
  balances,
  isAdmin,
  currentMemberId,
  onOpenAudit,
  onMarkLeft,
  onReactivate,
  onUpdateUpi,
  onUpdateEmail,
  onAddManualMember,
  onDeleteMember,
  onRotateJoinCode,
  onApplyReconciliation,
}: MembersTabProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'active' | 'left'>('all');
  const [copied, setCopied] = useState(false);
  const [rotatingCode, setRotatingCode] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newJoinedAt, setNewJoinedAt] = useState(trip.start_date);
  const [newUpi, setNewUpi] = useState('');

  const [leaveTargetId, setLeaveTargetId] = useState<string | null>(null);
  const [leaveDate, setLeaveDate] = useState(trip.end_date);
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
  }, []);

  const [reconTarget, setReconTarget] = useState<TripMember | null>(null);
  const [reconLeftOverride, setReconLeftOverride] = useState<string | null | undefined>(undefined);
  const isTripOpen = trip.status === 'active';

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/join/${trip.join_code}`
      : `/join/${trip.join_code}`;

  const balanceMap = new Map(balances.map((b) => [b.memberId, b]));
  const adminCount = members.filter((m) => m.role === 'admin').length;
  const activeCount = members.filter((m) => m.status === 'active').length;

  const filteredMembers = members.filter((m) => {
    if (roleFilter === 'active' && m.status !== 'active') return false;
    if (roleFilter === 'left' && m.status !== 'left') return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        m.display_name.toLowerCase().includes(q) ||
        (m.upi_id ?? '').toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
      );
    }
    return true;
  });

  function copyInvite() {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  function openReconcile(member: TripMember, leftOverride?: string | null) {
    setReconLeftOverride(leftOverride);
    setReconTarget(member);
  }

  return (
    <div className="overflow-hidden rounded-[24px] border border-white/8 bg-[#161618] sm:rounded-[28px]">
      {/* CORAL HERO HEADER (Mirrors WORKERS Reference) */}
      <div className="bg-[#FA6754] px-4 pb-9 pt-4 text-[#141416] sm:px-7 sm:pb-10 sm:pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-bold uppercase tracking-tight sm:text-3xl">
            MEMBERS
          </h2>
          <FilterPill tone="coral">
            <select
              aria-label="Filter members by status"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | 'active' | 'left')}
              className="cursor-pointer bg-transparent font-mono-tech text-xs font-semibold text-[#141416] outline-none"
            >
              <option value="all">all ({members.length})</option>
              <option value="active">active ({activeCount})</option>
              <option value="left">left ({members.length - activeCount})</option>
            </select>
          </FilterPill>
        </div>

        <div className="mt-2">
          <TravelersHero className="mx-auto h-32 w-full max-w-sm" />
        </div>

        <div className="mt-2 grid grid-cols-2 gap-3">
          <NestedStatTile
            label="TOTAL GROUP"
            badge={`${activeCount} active`}
            value={String(members.length)}
            subtext="travelers"
          />
          <NestedStatTile
            label="ADMINS"
            badge={`Code ${trip.join_code}`}
            value={String(adminCount)}
            subtext="role guarded"
          />
        </div>
      </div>

      {/* DARK CHARCOAL LOWER SHEET */}
      <div className="relative -mt-5 rounded-t-[24px] bg-[#161618] px-3.5 pb-10 pt-5 sm:rounded-t-[28px] sm:px-6 sm:pb-16">
        {/* Invite Link Pill Card */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[22px] bg-[#222225] p-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#BCEBF3] text-[#141416]">
              <Link2 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-xs font-bold uppercase text-white">
                INVITE CODE: <span className="font-mono-tech text-[#FCD866]">{trip.join_code}</span>
              </p>
              <p className="truncate font-mono-tech text-[11px] text-[#9B9BA3]">{shareUrl}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && isTripOpen && (
              <button
                type="button"
                disabled={rotatingCode}
                onClick={async () => {
                  setRotatingCode(true);
                  await onRotateJoinCode();
                  setRotatingCode(false);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-white hover:bg-white/15"
              >
                <RefreshCw className={`h-3 w-3 ${rotatingCode ? 'animate-spin' : ''}`} />
                Rotate
              </button>
            )}
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-[#BCEBF3] px-3.5 py-1.5 font-mono-tech text-[11px] font-bold text-[#141416] hover:bg-white"
            >
              <QrCode className="h-3.5 w-3.5" />
              QR Invite
            </button>
            <button
              type="button"
              onClick={copyInvite}
              className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-1.5 font-mono-tech text-[11px] font-bold text-[#141416] hover:bg-[#D7F4F9]"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        </div>

        {/* Pill Search Bar */}
        <div className="flex items-center gap-2 rounded-full bg-[#28282C] px-4 py-2.5">
          <Search className="h-4 w-4 text-[#9B9BA3]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, role or UPI ID"
            className="w-full bg-transparent font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none"
          />
        </div>

        <p className="mt-3 px-1 font-mono-tech text-[11px] text-[#9B9BA3]">
          {filteredMembers.length} member{filteredMembers.length === 1 ? '' : 's'} found
        </p>

        {/* Member Rows */}
        <div className="mt-2.5 space-y-2.5">
          {filteredMembers.map((m, idx) => {
            const bal = balanceMap.get(m.id);
            const net = bal?.netMinor ?? 0;

            return (
              <div key={m.id} className="rounded-[24px] bg-[#222225] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <MemberAvatar name={m.display_name} index={idx} size="md" />
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-display text-sm font-bold uppercase tracking-tight text-white">
                          {m.display_name}
                        </h3>
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono-tech text-[10px] font-semibold ${
                            m.role === 'admin'
                              ? 'bg-[#7B7FF6] text-[#141416]'
                              : 'bg-[#2C2C30] text-[#FCD866]'
                          }`}
                        >
                          {m.role}
                        </span>
                        {!m.user_id && (
                          <span className="rounded-md bg-[#BCEBF3] px-2 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]">
                            Guest
                          </span>
                        )}
                        {m.status === 'left' && (
                          <span className="rounded-md bg-[#FA6754] px-2 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]">
                            Left {m.left_at}
                          </span>
                        )}
                      </div>

                      <p className="mt-1 break-words font-mono-tech text-[11px] text-[#9B9BA3]">
                        Joined {m.joined_at} <span className="mx-1 text-white/25">|</span> UPI:{' '}
                        {m.upi_id || 'Not set'}
                        {m.email ? (
                          <>
                            <span className="mx-1 text-white/25">|</span> {m.email}
                          </>
                        ) : null}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono-tech text-[11px] font-bold ${
                            net > 0
                              ? 'bg-[#C6D3C9] text-[#141416]'
                              : net < 0
                              ? 'bg-[#FA6754] text-[#141416]'
                              : 'bg-[#2C2C30] text-[#9B9BA3]'
                          }`}
                        >
                          Net: {net > 0 ? '+' : ''}
                          {formatMinorToCurrency(net, trip.base_currency)}
                        </span>

                        {isTripOpen && (isAdmin || m.id === currentMemberId) && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUpiId(m.id);
                                setUpiDraft(m.upi_id ?? '');
                              }}
                              className="rounded-full bg-[#2C2C30] px-2.5 py-0.5 font-mono-tech text-[10px] font-medium text-white hover:bg-white/15"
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
                                className="inline-flex items-center gap-1 rounded-full bg-[#2C2C30] px-2.5 py-0.5 font-mono-tech text-[10px] font-medium text-white hover:bg-white/15"
                              >
                                <Mail className="h-2.5 w-2.5" />
                                {m.email ? 'Edit Email' : 'Add Email'}
                              </button>
                            )}
                          </>
                        )}

                        {isAdmin && isTripOpen && (
                          <button
                            type="button"
                            onClick={() => openReconcile(m)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#BCEBF3] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]"
                          >
                            <CalendarClock className="h-3 w-3" />
                            Reconcile Dates
                          </button>
                        )}

                        {trip.is_demo && isAdmin && isTripOpen && m.role !== 'admin' && m.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => openReconcile(m, '2026-12-03')}
                            className="inline-flex items-center gap-1 rounded-full bg-[#C6D3C9] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]"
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
                                className="inline-flex items-center gap-1 rounded-full bg-[#FCD866] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]"
                              >
                                <UserMinus className="h-3 w-3" />
                                Mark Left
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onReactivate(m)}
                                className="rounded-full bg-[#C6D3C9] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]"
                              >
                                Reactivate
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteMember(m)}
                              aria-label={`Remove ${m.display_name}`}
                              className="rounded-full bg-[#2C2C30] p-1 text-[#FA6754] hover:bg-white/15"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <ActionCircleButton
                    ariaLabel={`Inspect ${m.display_name} audit`}
                    onClick={() => onOpenAudit(m.id)}
                  />
                </div>

                {editingUpiId === m.id && (
                  <div className="mt-3 flex gap-2 border-t border-white/10 pt-2.5">
                    <input
                      type="text"
                      value={upiDraft}
                      onChange={(e) => setUpiDraft(e.target.value)}
                      placeholder="name@okicici"
                      className="flex-1 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateUpi(m.id, upiDraft);
                        setEditingUpiId(null);
                      }}
                      className="rounded-full bg-[#BCEBF3] px-3.5 py-1.5 font-mono-tech text-xs font-bold text-[#141416]"
                    >
                      Save
                    </button>
                  </div>
                )}

                {editingEmailId === m.id && onUpdateEmail && (
                  <div className="mt-3 flex gap-2 border-t border-white/10 pt-2.5">
                    <input
                      type="email"
                      value={emailDraft}
                      onChange={(e) => setEmailDraft(e.target.value)}
                      placeholder="traveler@example.com"
                      className="flex-1 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateEmail(m.id, emailDraft);
                        setEditingEmailId(null);
                      }}
                      className="rounded-full bg-[#BCEBF3] px-3.5 py-1.5 font-mono-tech text-xs font-bold text-[#141416]"
                    >
                      Save
                    </button>
                  </div>
                )}

                {leaveTargetId === m.id && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2.5 font-mono-tech text-xs">
                    <span className="text-[#9B9BA3]">Exit Date:</span>
                    <input
                      type="date"
                      min={m.joined_at}
                      value={leaveDate}
                      onChange={(e) => setLeaveDate(e.target.value)}
                      className="rounded-full bg-[#2C2C30] px-3 py-1 text-xs text-white"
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
                      className="text-[#9B9BA3]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Offline/Guest Companion Form (toggled via Coral FAB) */}
        {isAdmin && isTripOpen && showAddForm && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              const ok = await onAddManualMember(newName, newJoinedAt, newUpi);
              if (ok) {
                setNewName('');
                setNewUpi('');
                setShowAddForm(false);
              }
            }}
            className="mt-4 space-y-3 rounded-[24px] border border-[#FA6754] bg-[#222225] p-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-display text-xs font-bold uppercase text-white">
                Add Offline / Guest Companion
              </h4>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-xs text-[#9B9BA3]"
              >
                Close
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name"
                className="rounded-full bg-[#2C2C30] px-3.5 py-2 font-mono-tech text-xs text-white outline-none"
              />
              <input
                type="date"
                required
                value={newJoinedAt}
                onChange={(e) => setNewJoinedAt(e.target.value)}
                className="rounded-full bg-[#2C2C30] px-3.5 py-2 font-mono-tech text-xs text-white outline-none"
              />
              <input
                type="text"
                value={newUpi}
                onChange={(e) => setNewUpi(e.target.value)}
                placeholder="UPI ID (optional)"
                className="rounded-full bg-[#2C2C30] px-3.5 py-2 font-mono-tech text-xs text-white outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-full bg-[#FA6754] py-2.5 font-display text-xs font-bold uppercase text-[#141416]"
            >
              Add Companion
            </button>
          </form>
        )}

        {/* Optional Google Account Linking + Floating Coral + FAB */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            {googleStatus.linked ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-[#C6D3C9]/40 bg-[#222225] px-4 py-2 font-mono-tech text-xs font-semibold text-[#C6D3C9]">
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
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#222225] px-4 py-2 font-mono-tech text-xs font-semibold text-[#BCEBF3] transition hover:bg-[#2C2C30]"
              >
                Link Google Account to Sync Across Devices
              </button>
            )}
            {linkStatus && (
              <p className="mt-1.5 font-mono-tech text-[11px] text-[#9B9BA3]">{linkStatus}</p>
            )}
          </div>

          {isAdmin && isTripOpen && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              aria-label="Add guest companion"
              className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#FA6754] text-[#141416] shadow-lg transition hover:bg-[#FF8675] active:scale-95"
            >
              <Plus className="h-6 w-6 stroke-[2.5]" />
            </button>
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
