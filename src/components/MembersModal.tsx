'use client';

import { Check, Copy, Link2, UserMinus, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import type { Trip, TripMember } from '@/types/trip';

interface MembersModalProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  members: TripMember[];
  isAdmin: boolean;
  currentMemberId: string;
  onMarkLeft: (member: TripMember, leftAt: string) => Promise<void>;
  onReactivate: (member: TripMember) => Promise<void>;
  onUpdateUpi: (memberId: string, upiId: string) => Promise<void>;
  onAddManualMember: (name: string, joinedAt: string, upi?: string) => Promise<boolean>;
}

export function MembersModal({
  open,
  onClose,
  trip,
  members,
  isAdmin,
  currentMemberId,
  onMarkLeft,
  onReactivate,
  onUpdateUpi,
  onAddManualMember,
}: MembersModalProps) {
  const [copied, setCopied] = useState(false);
  const [newName, setNewName] = useState('');
  const [newJoinedAt, setNewJoinedAt] = useState(trip.start_date);
  const [newUpi, setNewUpi] = useState('');
  const [leaveTargetId, setLeaveTargetId] = useState<string | null>(null);
  const [leaveDate, setLeaveDate] = useState(new Date().toISOString().slice(0, 10));
  const [editingUpiId, setEditingUpiId] = useState<string | null>(null);
  const [upiDraft, setUpiDraft] = useState('');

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

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Trip Group & Invites</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Shareable Link & Join Code */}
        <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5">
          <p className="text-xs font-semibold text-indigo-950">Invite Friends via Link or Code</p>
          <div className="mt-2 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-700">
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
          <p className="mt-1.5 text-[11px] text-indigo-800">
            Join Code: <strong className="font-mono text-xs">{trip.join_code}</strong>
          </p>
        </div>

        {/* Roster */}
        <div className="mt-5 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Members ({members.length})
          </h3>
          {members.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-slate-200 bg-white p-3 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900">{m.display_name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        m.role === 'admin'
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {m.role}
                    </span>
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

                <div className="flex items-center gap-1.5">
                  {(isAdmin || m.id === currentMemberId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUpiId(m.id);
                        setUpiDraft(m.upi_id ?? '');
                      }}
                      className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit UPI
                    </button>
                  )}

                  {isAdmin && m.role !== 'admin' && (
                    m.status === 'active' ? (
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
                    )
                  )}
                </div>
              </div>

              {editingUpiId === m.id && (
                <div className="mt-2.5 flex gap-2 border-t border-slate-100 pt-2">
                  <input
                    type="text"
                    value={upiDraft}
                    onChange={(e) => setUpiDraft(e.target.value)}
                    placeholder="name@okicici"
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs outline-none"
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
                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-xs">
                  <span className="font-medium text-slate-700">Exit Date:</span>
                  <input
                    type="date"
                    min={m.joined_at}
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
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

        {/* Admin quick-add member */}
        {isAdmin && (
          <form
            onSubmit={handleAddMember}
            className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5"
          >
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <UserPlus className="h-3.5 w-3.5 text-indigo-600" />
              Quick-Add Companion (Admin)
            </h4>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none"
              />
              <input
                type="date"
                required
                value={newJoinedAt}
                onChange={(e) => setNewJoinedAt(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none"
              />
              <input
                type="text"
                value={newUpi}
                onChange={(e) => setNewUpi(e.target.value)}
                placeholder="UPI ID (optional)"
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs outline-none"
              />
            </div>
            <button
              type="submit"
              className="mt-2.5 w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Add Member
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
