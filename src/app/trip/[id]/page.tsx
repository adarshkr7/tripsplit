'use client';

import {
  Activity,
  BarChart3,
  Calendar,
  Compass,
  Copy,
  Map as MapIcon,
  Receipt,
  Sparkles,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AnalyticsTab } from '@/components/AnalyticsTab';
import { ExpensesTab } from '@/components/ExpensesTab';
import { MembersModal } from '@/components/MembersModal';
import { RouteTab } from '@/components/RouteTab';
import { useTripData } from '@/hooks/useTripData';
import { formatMinorToCurrency } from '@/lib/finance/splitter';

type TabKey = 'route' | 'expenses' | 'analytics' | 'activity';

export default function TripWorkspacePage() {
  const params = useParams<{ id: string }>();
  const tripId = params.id;

  const {
    loading,
    error,
    toast,
    setToast,
    trip,
    members,
    stops,
    legs,
    expenses,
    splits,
    settlements,
    activities,
    onlineMemberNames,
    currentMember,
    isAdmin,
    analysis,
    switchDemoPersona,
    insertStop,
    updateStop,
    deleteStop,
    reorderStops,
    updateLegMode,
    saveExpense,
    deleteExpense,
    markMemberLeft,
    reactivateMember,
    updateMemberUpi,
    addManualMember,
    markSettlementPaid,
    toggleTripStatus,
  } = useTripData(tripId);

  const [activeTab, setActiveTab] = useState<TabKey>('route');
  const [membersOpen, setMembersOpen] = useState(false);

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-8">
        <div className="h-20 animate-pulse rounded-3xl bg-slate-200" />
        <div className="h-72 animate-pulse rounded-3xl bg-slate-200" />
      </main>
    );
  }

  if (error || !trip) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className="max-w-md rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Trip Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">{error ?? 'Trip could not be loaded.'}</p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Back to TripSplit Home
          </Link>
        </div>
      </main>
    );
  }

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/join/${trip.join_code}`
      : `/join/${trip.join_code}`;

  return (
    <div className="min-h-screen bg-slate-50 pb-14">
      {/* Toast Notification */}
      {toast && (
        <div className="no-print fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">
          <span
            className={`h-2 w-2 rounded-full ${
              toast.type === 'error'
                ? 'bg-rose-400'
                : toast.type === 'info'
                ? 'bg-amber-400'
                : 'bg-emerald-400'
            }`}
          />
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-2 text-slate-400 hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      {/* Demo Sandbox Persona Switcher Banner */}
      {trip.is_demo && (
        <div className="no-print border-b border-indigo-200 bg-indigo-600 px-4 py-2 text-xs text-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Sparkles className="h-3.5 w-3.5" />
              Interactive Demo Sandbox — Switch Persona to test Admin vs. Late-Joiner UX:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const active = currentMember?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => switchDemoPersona(m.id)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                      active
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'bg-indigo-500/70 text-white hover:bg-indigo-500'
                    }`}
                  >
                    {m.display_name} ({m.role === 'admin' ? 'Admin' : `Joined ${m.joined_at.slice(5)}`})
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Top Navigation & Trip Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"
                >
                  <Compass className="h-3.5 w-3.5" />
                  TripSplit
                </Link>
                <span className="text-slate-300">/</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    trip.status === 'closed'
                      ? 'bg-slate-200 text-slate-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {trip.status}
                </span>
                {onlineMemberNames.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    {onlineMemberNames.length} live
                  </span>
                )}
              </div>

              <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                {trip.name}
              </h1>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">
                  {trip.origin} → {trip.destination}
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  {trip.start_date} to {trip.end_date}
                </span>
                <span>•</span>
                <span>
                  Total:{' '}
                  <strong className="font-mono text-slate-900">
                    {formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)}
                  </strong>
                </span>
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(inviteUrl);
                  setToast({ type: 'success', message: `Copied invite link (${trip.join_code})` });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Copy className="h-3.5 w-3.5 text-indigo-600" />
                Code: <span className="font-mono font-bold">{trip.join_code}</span>
              </button>

              <button
                type="button"
                onClick={() => setMembersOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Users className="h-3.5 w-3.5" />
                Group ({members.length})
              </button>
            </div>
          </div>

          {/* Workspace Tabs */}
          <nav className="no-print mt-4 flex gap-1 overflow-x-auto border-t border-slate-100 pt-3">
            {(
              [
                { id: 'route', label: 'Route & Map', icon: MapIcon },
                { id: 'expenses', label: `Expenses (${expenses.length})`, icon: Receipt },
                { id: 'analytics', label: 'Settlement & Charts', icon: BarChart3 },
                { id: 'activity', label: `Activity (${activities.length})`, icon: Activity },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <tab.icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === 'route' && (
          <RouteTab
            stops={stops}
            legs={legs}
            isClosed={trip.status === 'closed'}
            onInsertStop={insertStop}
            onUpdateStop={updateStop}
            onDeleteStop={deleteStop}
            onReorderStops={reorderStops}
            onUpdateLegMode={updateLegMode}
          />
        )}

        {activeTab === 'expenses' && (
          <ExpensesTab
            trip={trip}
            members={members}
            stops={stops}
            expenses={expenses}
            splits={splits}
            balances={analysis.balances}
            totalTripSpendMinor={analysis.totalTripSpendMinor}
            isAdmin={isAdmin}
            currentMemberId={currentMember?.id ?? members[0]?.id ?? ''}
            onSaveExpense={saveExpense}
            onDeleteExpense={deleteExpense}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsTab
            trip={trip}
            members={members}
            stops={stops}
            expenses={expenses}
            settlements={settlements}
            analysis={analysis}
            isAdmin={isAdmin}
            onToggleTripStatus={toggleTripStatus}
            onMarkPaid={markSettlementPaid}
          />
        )}

        {activeTab === 'activity' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-bold text-slate-900">Live Trip Activity Feed</h2>
            <p className="text-xs text-slate-500">
              Chronological audit log across all members in real time
            </p>
            <div className="mt-4 space-y-2.5">
              {activities.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-medium text-slate-800">{a.summary}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {new Date(a.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      <MembersModal
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        trip={trip}
        members={members}
        isAdmin={isAdmin}
        currentMemberId={currentMember?.id ?? ''}
        onMarkLeft={markMemberLeft}
        onReactivate={reactivateMember}
        onUpdateUpi={updateMemberUpi}
        onAddManualMember={addManualMember}
      />
    </div>
  );
}
