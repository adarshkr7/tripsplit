'use client';

import {
  Activity,
  BarChart3,
  Calendar,
  Compass,
  Copy,
  Map as MapIcon,
  Receipt,
  RotateCcw,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { AnalyticsTab } from '@/components/AnalyticsTab';
import { ExpensesTab } from '@/components/ExpensesTab';
import { MembersModal } from '@/components/MembersModal';
import { RouteTab } from '@/components/RouteTab';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useTripData } from '@/hooks/useTripData';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { Expense } from '@/types/trip';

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
    adjustments,
    reconciliationEvents,
    comments,
    settlements,
    activities,
    onlineMemberNames,
    currentMember,
    isAdmin,
    isOffline,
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
    deleteMember,
    applyMemberDateReconciliation,
    rotateJoinCode,
    addExpenseComment,
    deleteExpenseComment,
    markSettlementPaid,
    toggleTripStatus,
  } = useTripData(tripId);

  const [activeTab, setActiveTab] = useState<TabKey>('route');
  const [membersOpen, setMembersOpen] = useState(false);
  const [undoAction, setUndoAction] = useState<{ label: string; run: () => Promise<void> } | null>(
    null
  );
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function registerUndo(label: string, run: () => Promise<void>) {
    setUndoAction({ label, run });
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setUndoAction(null), 8000);
  }

  async function handleDeleteExpenseWithUndo(exp: Expense) {
    const expSplits = splits
      .filter((s) => s.expense_id === exp.id)
      .map((s) => ({
        member_id: s.member_id,
        share_minor: s.share_minor,
        override_reason: s.override_reason,
      }));
    await deleteExpense(exp);
    registerUndo(`Undo delete "${exp.title}"`, async () => {
      await saveExpense({
        stopId: exp.stop_id,
        title: exp.title,
        category: exp.category,
        expenseDate: exp.expense_date,
        paidByMemberId: exp.paid_by_member_id,
        splitType: exp.split_type,
        isFixedCost: exp.is_fixed_cost,
        amountMinor: exp.amount_minor,
        originalCurrency: exp.original_currency,
        originalAmountMinor: exp.original_amount_minor,
        fxRate: exp.fx_rate,
        splits: expSplits,
      });
    });
  }

  async function handleDeleteStopWithUndo(stopId: string) {
    const idx = stops.findIndex((s) => s.id === stopId);
    const target = stops[idx];
    if (!target) return;
    const prevLeg = idx > 0 ? legs.find((l) => l.from_stop_id === stops[idx - 1].id && l.to_stop_id === target.id) : null;
    const nextLeg = idx + 1 < stops.length ? legs.find((l) => l.from_stop_id === target.id && l.to_stop_id === stops[idx + 1].id) : null;

    await deleteStop(stopId);
    registerUndo(`Undo remove "${target.name}"`, async () => {
      await insertStop({
        name: target.name,
        lat: target.lat,
        lng: target.lng,
        insertAfterIndex: idx - 1,
        modeFromPrev: prevLeg?.travel_mode ?? 'car',
        modeToNext: nextLeg?.travel_mode ?? 'car',
        stayDurationMins: target.stay_duration_mins,
        arrivalAt: target.arrival_at,
        departureAt: target.departure_at,
        notes: target.notes ?? '',
      });
    });
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-8">
        <div className="h-20 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-72 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
      </main>
    );
  }

  if (error || !trip) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <div className="max-w-md rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-sm dark:bg-slate-900">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Trip Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {error ?? 'Trip could not be loaded.'}
          </p>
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
    <div className="min-h-screen bg-slate-50 pb-14 dark:bg-slate-950 dark:text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-white"
      >
        Skip to content
      </a>

      {/* Offline Status Banner */}
      {isOffline && (
        <div
          role="status"
          className="no-print flex items-center justify-center gap-2 bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950"
        >
          <WifiOff className="h-4 w-4" />
          Offline — showing last saved trip data (changes will sync when reconnected)
        </div>
      )}

      {/* Toast & Undo Notification */}
      {(toast || undoAction) && (
        <div className="no-print fixed bottom-4 right-4 z-50 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">
          {toast && (
            <>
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
            </>
          )}
          {undoAction && (
            <button
              type="button"
              onClick={async () => {
                const fn = undoAction.run;
                setUndoAction(null);
                await fn();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-400"
            >
              <RotateCcw className="h-3 w-3" />
              {undoAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setToast(null);
              setUndoAction(null);
            }}
            className="ml-1 text-slate-400 hover:text-white"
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
              Interactive Demo Sandbox — Switch Persona to test Admin vs. Late-Joiner / Early-Leaver UX:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const active = currentMember?.id === m.id;
                const subtitle =
                  m.role === 'admin'
                    ? 'Admin'
                    : m.left_at
                    ? `Left ${m.left_at.slice(5)}`
                    : `Joined ${m.joined_at.slice(5)}`;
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
                    {m.display_name} ({subtitle})
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Top Navigation & Trip Header */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  <Compass className="h-3.5 w-3.5" />
                  TripSplit
                </Link>
                <span className="text-slate-300 dark:text-slate-700">/</span>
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

              <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                {trip.name}
              </h1>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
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
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)}
                  </strong>
                </span>
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              <ThemeToggle />

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(inviteUrl);
                  setToast({ type: 'success', message: `Copied invite link (${trip.join_code})` });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Copy className="h-3.5 w-3.5 text-indigo-600" />
                Code: <span className="font-mono font-bold">{trip.join_code}</span>
              </button>

              <button
                type="button"
                onClick={() => setMembersOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-indigo-600"
              >
                <Users className="h-3.5 w-3.5" />
                Group ({members.length})
              </button>
            </div>
          </div>

          {/* Workspace Tabs */}
          <nav className="no-print mt-4 flex gap-1 overflow-x-auto border-t border-slate-100 pt-3 dark:border-slate-800">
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
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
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
      <main id="main-content" className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === 'route' && (
          <RouteTab
            tripId={trip.id}
            baseCurrency={trip.base_currency}
            stops={stops}
            legs={legs}
            expenses={expenses}
            isClosed={trip.status === 'closed'}
            onInsertStop={insertStop}
            onUpdateStop={updateStop}
            onDeleteStop={handleDeleteStopWithUndo}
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
            adjustments={adjustments}
            reconciliationEvents={reconciliationEvents}
            comments={comments}
            settlements={settlements}
            balances={analysis.balances}
            totalTripSpendMinor={analysis.totalTripSpendMinor}
            isAdmin={isAdmin}
            currentMemberId={currentMember?.id ?? members[0]?.id ?? ''}
            onSaveExpense={saveExpense}
            onDeleteExpense={handleDeleteExpenseWithUndo}
            onAddComment={addExpenseComment}
            onDeleteComment={deleteExpenseComment}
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
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Live Trip Activity Feed
            </h2>
            <p className="text-xs text-slate-500">
              Chronological audit log across all members in real time
            </p>
            <div className="mt-4 space-y-2.5">
              {activities.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/70"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {a.summary}
                  </span>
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
        expenses={expenses}
        splits={splits}
        adjustments={adjustments}
        isAdmin={isAdmin}
        currentMemberId={currentMember?.id ?? ''}
        onMarkLeft={markMemberLeft}
        onReactivate={reactivateMember}
        onUpdateUpi={updateMemberUpi}
        onAddManualMember={addManualMember}
        onDeleteMember={deleteMember}
        onRotateJoinCode={rotateJoinCode}
        onApplyReconciliation={applyMemberDateReconciliation}
      />
    </div>
  );
}
