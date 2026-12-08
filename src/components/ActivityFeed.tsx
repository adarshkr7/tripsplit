'use client';

import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { MemberAvatar } from '@/components/ui/Primitives';
import type { TripActivity, TripMember } from '@/types/trip';

interface ActivityFeedProps {
  activities: TripActivity[];
  members: TripMember[];
}

function getActionMeta(actionType: string) {
  switch (actionType) {
    case 'trip_created':
      return { icon: Plus, bg: 'bg-[#FA6754]', text: 'text-[#141416]', label: 'Trip Created' };
    case 'trip_closed':
      return { icon: Lock, bg: 'bg-[#FCD866]', text: 'text-[#141416]', label: 'Trip Closed' };
    case 'trip_reopened':
      return { icon: RotateCcw, bg: 'bg-[#BCEBF3]', text: 'text-[#141416]', label: 'Reopened' };
    case 'member_joined':
    case 'member_added':
      return { icon: UserPlus, bg: 'bg-[#C6D3C9]', text: 'text-[#141416]', label: 'Member' };
    case 'member_claimed':
      return { icon: UserCheck, bg: 'bg-[#BCEBF3]', text: 'text-[#141416]', label: 'Claimed' };
    case 'member_left':
      return { icon: UserMinus, bg: 'bg-[#FCD866]', text: 'text-[#141416]', label: 'Left' };
    case 'member_reconciled':
      return { icon: CalendarClock, bg: 'bg-[#7B7FF6]', text: 'text-[#141416]', label: 'Reconciled' };
    case 'join_code_rotated':
      return { icon: RefreshCw, bg: 'bg-[#FCD866]', text: 'text-[#141416]', label: 'Code Rotated' };
    case 'stop_added':
    case 'route_reordered':
    case 'mode_changed':
      return { icon: MapPin, bg: 'bg-[#BCEBF3]', text: 'text-[#141416]', label: 'Route' };
    case 'stop_removed':
    case 'expense_deleted':
      return { icon: Trash2, bg: 'bg-[#FA6754]', text: 'text-[#141416]', label: 'Removed' };
    case 'expense_updated':
      return { icon: Edit3, bg: 'bg-[#7B7FF6]', text: 'text-[#141416]', label: 'Edited' };
    case 'settlement_paid':
      return { icon: CheckCircle2, bg: 'bg-[#C6D3C9]', text: 'text-[#141416]', label: 'Settled' };
    default:
      return { icon: Activity, bg: 'bg-[#2C2C30]', text: 'text-[#BCEBF3]', label: 'Event' };
  }
}

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatKolkataTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return `${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d)} IST`;
  } catch {
    return d.toISOString();
  }
}

export function ActivityFeed({ activities, members }: ActivityFeedProps) {
  const memberIndexMap = new Map(members.map((m, idx) => [m.id, { member: m, index: idx }]));

  return (
    <section className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex rounded-full bg-[#BCEBF3] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
            REAL-TIME AUDIT LOG
          </span>
          <h2 className="mt-2 font-display text-2xl font-bold uppercase tracking-[-0.02em]">
            LIVE TRIP ACTIVITY
          </h2>
          <p className="font-mono-tech text-xs text-[#9B9BA3]">
            Append-only chronological ledger events across all members (Asia/Kolkata)
          </p>
        </div>
        <span className="rounded-full bg-[#2C2C30] px-3 py-1 font-mono-tech text-xs tabular-nums text-white">
          {activities.length} event{activities.length === 1 ? '' : 's'}
        </span>
      </div>

      {activities.length === 0 ? (
        <div className="mt-5 rounded-[22px] border border-white/10 bg-[#161618] p-8 text-center">
          <Activity className="mx-auto h-7 w-7 text-[#9B9BA3]" />
          <p className="mt-2 font-display text-sm font-bold uppercase text-white">
            No Activity Recorded Yet
          </p>
          <p className="mt-1 font-mono-tech text-xs text-[#9B9BA3]">
            Stops, expenses, member joins, and settlements appear here automatically.
          </p>
        </div>
      ) : (
        <ol className="mt-4 space-y-2.5">
          {activities.map((a) => {
            const meta = getActionMeta(a.action_type);
            const Icon = meta.icon;
            const actorInfo = a.actor_member_id ? memberIndexMap.get(a.actor_member_id) : undefined;
            const rel = formatRelativeTime(a.created_at);
            const abs = formatKolkataTime(a.created_at);

            return (
              <li
                key={a.id}
                className="flex items-start justify-between gap-3 rounded-[20px] border border-white/5 bg-[#2C2C30] px-4 py-3 text-xs"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${meta.bg} ${meta.text}`}
                    aria-hidden="true"
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#161618] px-2 py-0.5 font-mono-tech text-[10px] font-semibold uppercase text-[#BCEBF3]">
                        {meta.label}
                      </span>
                      {actorInfo && (
                        <span className="inline-flex items-center gap-1.5 font-mono-tech text-[11px] font-semibold text-white/90">
                          <MemberAvatar
                            name={actorInfo.member.display_name}
                            index={actorInfo.index}
                            size="sm"
                          />
                          <span>{actorInfo.member.display_name}</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-1 break-words font-mono-tech text-xs text-white">
                      {a.summary}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono-tech text-[10px] tabular-nums text-[#9B9BA3]">
                  {rel && <p className="font-semibold text-[#BCEBF3]">{rel}</p>}
                  <p>{abs}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
