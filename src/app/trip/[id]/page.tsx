'use client';

import {
  Activity,
  BarChart3,
  Bell,
  Camera,
  Copy,
  Home,
  Map as MapIcon,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ActivityFeed } from '@/components/ActivityFeed';
import { ExpensesTab, type ExternalExpensePrefill } from '@/components/ExpensesTab';
import { QuickReceiptScanModal } from '@/components/QuickReceiptScanModal';
import { TripSplitLogo } from '@/components/illustrations/TripSplitLogo';
import { MembersModal } from '@/components/MembersModal';
import { MembersTab } from '@/components/MembersTab';
import { OverviewBento } from '@/components/OverviewBento';
import { RouteTab } from '@/components/RouteTab';
import { MemberAvatar, PresentationFrameToggle } from '@/components/ui/Primitives';
import { useTripData } from '@/hooks/useTripData';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import {
  createClient,
  getGoogleAuthStatus,
  startGoogleAuth,
  type GoogleAuthStatus,
} from '@/lib/supabase/client';
import type { Expense } from '@/types/trip';

const AnalyticsTab = dynamic(
  () => import('@/components/AnalyticsTab').then((m) => m.AnalyticsTab),
  {
    ssr: false,
    loading: () => <div className="h-96 animate-pulse rounded-[28px] bg-[#222225]" />,
  }
);

const StopGuideDrawer = dynamic(
  () => import('@/components/StopGuideDrawer').then((m) => m.StopGuideDrawer),
  { ssr: false }
);

type TabKey = 'overview' | 'route' | 'expenses' | 'analytics' | 'members' | 'activity';

const NAV_ITEMS: Array<{
  id: TabKey;
  label: string;
  shortLabel: string;
  icon: typeof Home;
}> = [
  { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: Home },
  { id: 'route', label: 'Route & Map', shortLabel: 'Route', icon: MapIcon },
  { id: 'expenses', label: 'Expenses', shortLabel: 'Bills', icon: Receipt },
  { id: 'analytics', label: 'Settlement & Charts', shortLabel: 'Settle', icon: BarChart3 },
  { id: 'members', label: 'Members', shortLabel: 'Group', icon: Users },
  { id: 'activity', label: 'Activity', shortLabel: 'Feed', icon: Activity },
];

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
    updateMemberEmail,
    addManualMember,
    deleteMember,
    applyMemberDateReconciliation,
    rotateJoinCode,
    addExpenseComment,
    deleteExpenseComment,
    markSettlementPaid,
    toggleTripStatus,
  } = useTripData(tripId);

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [membersOpen, setMembersOpen] = useState(false);
  const [sageFrame, setSageFrame] = useState(false);
  const [activeStopGuideCity, setActiveStopGuideCity] = useState<string | null>(null);
  const [externalExpenseOpen, setExternalExpenseOpen] = useState(false);
  const [externalExpensePrefill, setExternalExpensePrefill] =
    useState<ExternalExpensePrefill | null>(null);
  const [externalAuditMemberId, setExternalAuditMemberId] = useState<string | null>(null);
  const [personaMenuOpen, setPersonaMenuOpen] = useState(false);
  const quickScanInputRef = useRef<HTMLInputElement>(null);
  const [quickScanOpen, setQuickScanOpen] = useState(false);
  const [quickScanFile, setQuickScanFile] = useState<File | null>(null);
  const [googleStatus, setGoogleStatus] = useState<GoogleAuthStatus>({
    linked: false,
    email: null,
    isAnonymous: true,
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const authErr = params.get('auth_error');
      if (authErr) {
        queueMicrotask(() => setToast({ type: 'error', message: authErr }));
        params.delete('auth_error');
        const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
    let cancelled = false;
    try {
      const supabase = createClient();
      const refreshGoogle = async () => {
        const status = await getGoogleAuthStatus(supabase);
        if (!cancelled) setGoogleStatus(status);
      };
      void refreshGoogle();
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(() => {
        void refreshGoogle();
      });
      return () => {
        cancelled = true;
        subscription.unsubscribe();
      };
    } catch {
      return undefined;
    }
  }, [setToast]);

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
    const prevLeg =
      idx > 0
        ? legs.find((l) => l.from_stop_id === stops[idx - 1].id && l.to_stop_id === target.id)
        : null;
    const nextLeg =
      idx + 1 < stops.length
        ? legs.find((l) => l.from_stop_id === target.id && l.to_stop_id === stops[idx + 1].id)
        : null;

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

  function openQuickExpense(prefill?: ExternalExpensePrefill) {
    setExternalExpensePrefill(prefill ?? null);
    setExternalExpenseOpen(true);
    setActiveTab('expenses');
  }

  function openMemberAudit(memberId: string) {
    setExternalAuditMemberId(memberId);
    setActiveTab('expenses');
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#161618] p-4 sm:p-6">
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-16 animate-pulse rounded-[28px] bg-[#222225]" />
          <div className="grid gap-4 md:grid-cols-12">
            <div className="h-64 animate-pulse rounded-[28px] bg-[#222225] md:col-span-7" />
            <div className="h-64 animate-pulse rounded-[28px] bg-[#222225] md:col-span-5" />
          </div>
        </div>
      </main>
    );
  }

  if (error || !trip) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#161618] px-4 text-white">
        <div
          role="alert"
          className="max-w-md rounded-[28px] border border-white/10 bg-[#222225] p-6 text-center"
        >
          <span className="inline-flex rounded-full bg-[#FA6754] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
            UNAVAILABLE
          </span>
          <h1 className="mt-3 font-display text-2xl font-bold uppercase">TRIP UNAVAILABLE</h1>
          <p className="mt-2 font-mono-tech text-xs text-[#9B9BA3]">
            {error ?? 'Trip could not be loaded.'}
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-full bg-[#BCEBF3] px-5 py-2.5 font-display text-xs font-bold uppercase text-[#141416]"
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

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const currentPersonaName = currentMember?.display_name ?? members[0]?.display_name ?? 'Traveler';

  return (
    <div
      className={`min-h-screen transition-colors ${
        sageFrame ? 'bg-[#C6D3C9] p-0 lg:p-6' : 'bg-[#161618] p-0 lg:p-3'
      }`}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-[#BCEBF3] focus:px-4 focus:py-2 font-display text-xs font-bold uppercase text-[#141416]"
      >
        Skip to content
      </a>

      {/* Offline Status Banner */}
      {isOffline && (
        <div
          role="status"
          className="no-print mb-2 flex items-center justify-center gap-2 rounded-full bg-[#FCD866] px-4 py-2 font-mono-tech text-xs font-bold text-[#141416]"
        >
          <WifiOff className="h-4 w-4" />
          Offline — showing last saved trip data (changes sync on reconnect)
        </div>
      )}

      {/* Toast & Undo Notification */}
      {(toast || undoAction) && (
        <div className="no-print fixed bottom-20 right-4 z-50 flex flex-wrap items-center gap-2.5 rounded-full border border-white/15 bg-[#222225] px-4 py-2.5 font-mono-tech text-xs font-semibold text-white lg:bottom-6">
          {toast && (
            <>
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  toast.type === 'error'
                    ? 'bg-[#FA6754]'
                    : toast.type === 'info'
                    ? 'bg-[#FCD866]'
                    : 'bg-[#BCEBF3]'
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
              className="inline-flex items-center gap-1 rounded-full bg-[#7B7FF6] px-3 py-1 font-display text-[11px] font-bold uppercase text-[#141416]"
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
            aria-label="Dismiss notification"
            className="ml-1 text-[#9B9BA3] hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      {/* Inner Dark Charcoal Application Frame matching Image 1 */}
      <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col overflow-x-clip bg-[#161618] text-white lg:min-h-[calc(100vh-1.5rem)] lg:flex-row lg:rounded-[34px] lg:border lg:border-white/10">
        {/* Desktop Left Vertical Icon Rail (w-[76px]) */}
        <aside
          aria-label="Primary trip navigation"
          className="no-print hidden w-[76px] shrink-0 flex-col items-center justify-between border-r border-white/10 py-5 lg:flex"
        >
          <div className="flex flex-col items-center gap-5">
            <Link
              href="/"
              aria-label="TripSplit Home"
              title="TripSplit Home"
              className="rounded-full transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
            >
              <TripSplitLogo size={44} />
            </Link>

            <nav role="tablist" aria-label="Workspace sections" className="flex flex-col items-center gap-2">
              {NAV_ITEMS.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    onClick={() => setActiveTab(item.id)}
                    aria-label={item.label}
                    aria-selected={active}
                    title={item.label}
                    className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3] ${
                      active
                        ? 'bg-[#BCEBF3] text-[#141416]'
                        : 'text-[#9B9BA3] hover:bg-[#222225] hover:text-white'
                    }`}
                  >
                    <item.icon className="h-5 w-5" />
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom White Quick-Action Capsule (+ over Avatar) */}
          <div className="flex flex-col items-center gap-2 rounded-full bg-white p-1.5">
            {trip.status === 'active' && (
              <button
                type="button"
                onClick={() => openQuickExpense()}
                aria-label="Quick add expense"
                title="Quick add expense"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#141416] transition hover:bg-[#FA6754] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141416]"
              >
                <Plus className="h-5 w-5 stroke-[2.25]" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMembersOpen(true)}
              aria-label={`Active persona ${currentPersonaName} — open group`}
              title={`Acting as ${currentPersonaName}`}
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141416]"
            >
              <MemberAvatar name={currentPersonaName} size="sm" />
            </button>
          </div>
        </aside>

        {/* Right Main Content Column */}
        <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-6">
          {/* Desktop Top Header Bar */}
          <header className="no-print px-3 pt-3 sm:px-6 lg:pt-5">
            {/* Mobile Top Greeting Bar matching Image 2/3 */}
            <div className="flex items-center justify-between gap-2 lg:hidden">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMembersOpen(true)}
                  aria-label="Open group members"
                >
                  <MemberAvatar name={currentPersonaName} size="md" />
                </button>
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-bold text-white">
                    Hi, {currentPersonaName}!
                  </p>
                  <p className="truncate font-mono-tech text-[10px] text-[#9B9BA3]">
                    {trip.start_date} → {trip.end_date}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {trip.status === 'active' && (
                  <>
                    <button
                      type="button"
                      onClick={() => quickScanInputRef.current?.click()}
                      aria-label="Scan Bill"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#BCEBF3] text-[#141416] transition hover:opacity-90"
                    >
                      <Camera className="h-4 w-4 stroke-[2.25]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuickExpense()}
                      aria-label="Quick add expense mobile"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#141416]"
                    >
                      <Plus className="h-4 w-4 stroke-[2.25]" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('activity')}
                  aria-label="Open live activity feed"
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#141416]"
                >
                  <Bell className="h-4 w-4" />
                  <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#FA6754]" />
                </button>
              </div>
            </div>

            {/* Desktop Top Bar matching Image 1 */}
            <div className="hidden items-center justify-between gap-4 lg:flex">
              <div className="flex min-w-0 items-center gap-3">
                <span className="font-mono-tech text-xs text-[#9B9BA3]">
                  TripSplit / <strong className="text-white">{activeNavMeta.label}</strong>
                </span>
                <span className="rounded-full bg-[#222225] px-2.5 py-0.5 font-mono-tech text-[10px] uppercase text-[#BCEBF3]">
                  {trip.status}
                </span>
                {onlineMemberNames.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#222225] px-2.5 py-0.5 font-mono-tech text-[10px] text-[#C6D3C9]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#FA6754]" />
                    {onlineMemberNames.length} live
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('expenses')}
                  aria-label="Search trip expenses"
                  title="Search trip expenses"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#141416] transition hover:bg-[#BCEBF3]"
                >
                  <Search className="h-4 w-4" />
                </button>

                {/* White Pill Trip & Persona Selector */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setPersonaMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-2.5 rounded-full bg-white px-4 py-2 text-left text-[#141416] transition hover:bg-[#D7F4F9]"
                  >
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#FA6754] font-display text-[10px] font-bold text-[#141416]">
                      {trip.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="max-w-[210px] truncate font-display text-xs font-bold uppercase tracking-tight">
                      {trip.name}
                    </span>
                    <span className="rounded-full bg-[#141416]/10 px-2 py-0.5 font-mono-tech text-[10px] font-semibold">
                      {currentPersonaName}
                    </span>
                  </button>

                  {personaMenuOpen && (
                    <div className="absolute right-0 z-40 mt-2 w-72 rounded-[24px] border border-white/15 bg-[#222225] p-3 text-white">
                      <p className="font-mono-tech text-[10px] uppercase text-[#9B9BA3]">
                        {trip.origin} → {trip.destination} —{' '}
                        {formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)}
                      </p>
                      {trip.is_demo && (
                        <div className="mt-2.5 space-y-1">
                          <p className="font-display text-[11px] font-bold uppercase text-[#BCEBF3]">
                            Switch Demo Persona
                          </p>
                          {members.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                switchDemoPersona(m.id);
                                setPersonaMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 font-mono-tech text-xs ${
                                currentMember?.id === m.id
                                  ? 'bg-[#BCEBF3] font-bold text-[#141416]'
                                  : 'bg-[#2C2C30] text-white hover:bg-[#3A3A3F]'
                              }`}
                            >
                              <span>{m.display_name}</span>
                              <span className="text-[10px] opacity-80">
                                {m.role === 'admin' ? 'Admin' : m.joined_at.slice(5)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPersonaMenuOpen(false);
                          setMembersOpen(true);
                        }}
                        className="mt-2.5 w-full rounded-full bg-[#FA6754] py-2 font-display text-xs font-bold uppercase text-[#141416]"
                      >
                        Manage Group & Invites
                      </button>
                      {googleStatus.linked ? (
                        <div className="mt-1.5 w-full rounded-full border border-[#C6D3C9]/40 bg-[#161618] px-3 py-1.5 text-center font-mono-tech text-[11px] font-semibold text-[#C6D3C9]">
                          Google Linked{googleStatus.email ? ` · ${googleStatus.email}` : ''}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            const supabase = createClient();
                            const { errorMessage } = await startGoogleAuth(
                              supabase,
                              'link',
                              `/trip/${trip.id}`
                            );
                            if (errorMessage) {
                              setToast({ type: 'info', message: errorMessage });
                            }
                            setPersonaMenuOpen(false);
                          }}
                          className="mt-1.5 w-full rounded-full border border-white/15 bg-[#161618] py-1.5 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] hover:bg-[#2C2C30]"
                        >
                          Link Google Account
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <PresentationFrameToggle
                  sageFrame={sageFrame}
                  onToggle={() => setSageFrame((v) => !v)}
                />

                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(inviteUrl);
                    setToast({
                      type: 'success',
                      message: `Copied invite link (${trip.join_code})`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#222225] px-3.5 py-2 font-mono-tech text-xs text-white transition hover:bg-[#2C2C30]"
                >
                  <Copy className="h-3.5 w-3.5 text-[#BCEBF3]" />
                  <span>{trip.join_code}</span>
                </button>

                {trip.status === 'active' && (
                  <>
                    <button
                      type="button"
                      onClick={() => quickScanInputRef.current?.click()}
                      aria-label="Scan Bill"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#BCEBF3] px-3.5 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90"
                    >
                      <Camera className="h-3.5 w-3.5 shrink-0" />
                      <span>Scan Bill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuickExpense()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#FA6754] px-3.5 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0 stroke-[2.25]" />
                      <span>Add Expense</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('activity')}
                  aria-label="Open activity feed"
                  className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#141416] transition hover:bg-[#D7F4F9]"
                >
                  <Bell className="h-4 w-4" />
                  <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[#FA6754]" />
                </button>
              </div>
            </div>

            {/* Mobile Full-Width White Trip Pill */}
            <div className="mt-3 flex items-center justify-between gap-2 rounded-full bg-white px-4 py-2 text-[#141416] lg:hidden">
              <div className="flex min-w-0 items-center gap-2">
                <TripSplitLogo size={24} />
                <span className="truncate font-display text-xs font-bold uppercase">
                  {trip.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(inviteUrl);
                  setToast({ type: 'success', message: `Copied invite (${trip.join_code})` });
                }}
                className="shrink-0 rounded-full bg-[#141416] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-white"
              >
                {trip.join_code}
              </button>
            </div>

            {/* Interactive Demo Sandbox Persona Strip (compact single-line scroll on mobile) */}
            {trip.is_demo && (
              <div className="mt-2.5 flex items-center gap-2 rounded-[18px] border border-white/10 bg-[#222225] px-3 py-2 sm:mt-3 sm:flex-wrap sm:justify-between sm:rounded-[20px] sm:px-3.5">
                <span className="inline-flex shrink-0 items-center gap-1.5 font-mono-tech text-[11px] font-semibold text-[#BCEBF3]">
                  <Sparkles className="h-3.5 w-3.5 text-[#FA6754]" />
                  <span className="hidden sm:inline">Demo Persona:</span>
                </span>
                <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto sm:flex-initial sm:flex-wrap">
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
                        className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 font-mono-tech text-[10px] font-semibold transition ${
                          active
                            ? 'bg-[#BCEBF3] text-[#141416]'
                            : 'bg-[#2C2C30] text-white/80 hover:bg-[#3A3A3F] hover:text-white'
                        }`}
                      >
                        {m.display_name} ({subtitle})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </header>

          {/* Main Workspace Canvas */}
          <main id="main-content" className="flex-1 px-3 py-3 sm:px-6 sm:py-4">
            {activeTab === 'overview' && (
              <OverviewBento
                trip={trip}
                members={members}
                stops={stops}
                legs={legs}
                expenses={expenses}
                splits={splits}
                adjustments={adjustments}
                settlements={settlements}
                analysis={analysis}
                currentMember={currentMember}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onOpenAudit={openMemberAudit}
                onOpenExpenseQuick={openQuickExpense}
                onOpenStopGuide={(city) => setActiveStopGuideCity(city)}
              />
            )}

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
                externalOpenDrawer={externalExpenseOpen}
                externalPrefill={externalExpensePrefill}
                externalAuditMemberId={externalAuditMemberId}
                onClearExternalControls={() => {
                  setExternalExpenseOpen(false);
                  setExternalExpensePrefill(null);
                  setExternalAuditMemberId(null);
                }}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsTab
                trip={trip}
                members={members}
                stops={stops}
                expenses={expenses}
                splits={splits}
                adjustments={adjustments}
                reconciliationEvents={reconciliationEvents}
                settlements={settlements}
                analysis={analysis}
                isAdmin={isAdmin}
                onToggleTripStatus={toggleTripStatus}
                onMarkPaid={markSettlementPaid}
              />
            )}

            {activeTab === 'members' && (
              <MembersTab
                trip={trip}
                members={members}
                expenses={expenses}
                splits={splits}
                adjustments={adjustments}
                balances={analysis.balances}
                isAdmin={isAdmin}
                currentMemberId={currentMember?.id ?? ''}
                onOpenAudit={openMemberAudit}
                onMarkLeft={markMemberLeft}
                onReactivate={reactivateMember}
                onUpdateUpi={updateMemberUpi}
                onUpdateEmail={updateMemberEmail}
                onAddManualMember={addManualMember}
                onDeleteMember={deleteMember}
                onRotateJoinCode={rotateJoinCode}
                onApplyReconciliation={applyMemberDateReconciliation}
              />
            )}

            {activeTab === 'activity' && (
              <ActivityFeed activities={activities} members={members} />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Floating Bottom Scrim & Pill Nav Bar */}
      <div
        aria-hidden="true"
        className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-30 h-20 bg-gradient-to-t from-[#161618] via-[#161618]/90 to-transparent lg:hidden"
      />
      <nav
        role="tablist"
        aria-label="Mobile trip navigation"
        className="no-print fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 mx-auto flex max-w-md items-center justify-around gap-1 rounded-full border border-white/15 bg-[#1C1C1F] px-2 py-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)] lg:hidden"
      >
        {NAV_ITEMS.slice(0, 5).map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              onClick={() => setActiveTab(item.id)}
              aria-label={item.label}
              aria-selected={active}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full px-3 py-2 font-display text-[11px] font-bold uppercase transition ${
                active ? 'bg-[#BCEBF3] text-[#141416]' : 'text-[#9B9BA3] hover:text-white'
              }`}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              {active && <span>{item.shortLabel}</span>}
            </button>
          );
        })}
        {trip.status === 'active' && (
          <button
            type="button"
            onClick={() => quickScanInputRef.current?.click()}
            aria-label="Scan Bill"
            className="inline-flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#FA6754] text-[#141416] transition hover:opacity-90"
          >
            <Camera className="h-4 w-4 stroke-[2.25]" />
          </button>
        )}
      </nav>

      {/* Hidden 1-Tap Camera / Receipt Picker Input */}
      <input
        ref={quickScanInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-label="Capture receipt photo"
        onChange={(e) => {
          const pickedFile = e.target.files?.[0];
          if (pickedFile) {
            setQuickScanFile(pickedFile);
            setQuickScanOpen(true);
          }
          e.target.value = '';
        }}
        className="sr-only"
      />

      <QuickReceiptScanModal
        open={quickScanOpen}
        initialFile={quickScanFile}
        onClose={() => {
          setQuickScanOpen(false);
          setQuickScanFile(null);
        }}
        trip={trip}
        members={members}
        stops={stops}
        isAdmin={isAdmin}
        scannerMemberId={currentMember?.id ?? members[0]?.id ?? ''}
        existingExpenses={expenses}
        onSave={saveExpense}
        onAddedWithUndo={({ expenseId, title: addedTitle }) => {
          setActiveTab('expenses');
          if (expenseId) {
            registerUndo(`Undo add "${addedTitle}"`, async () => {
              await deleteExpense({ id: expenseId, title: addedTitle } as Expense);
            });
          }
        }}
        onFallbackToManual={(prefill) => {
          setQuickScanOpen(false);
          setQuickScanFile(null);
          setToast({
            type: 'info',
            message: prefill.notice ?? 'Opening manual expense editor.',
          });
          openQuickExpense(prefill);
        }}
      />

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
        onUpdateEmail={updateMemberEmail}
        onAddManualMember={addManualMember}
        onDeleteMember={deleteMember}
        onRotateJoinCode={rotateJoinCode}
        onApplyReconciliation={applyMemberDateReconciliation}
      />

      {(() => {
        const matchedGuideStop = activeStopGuideCity
          ? stops.find((s) => s.name.toLowerCase() === activeStopGuideCity.toLowerCase())
          : null;
        return (
          <StopGuideDrawer
            cityName={activeStopGuideCity}
            lat={matchedGuideStop?.lat ?? null}
            lng={matchedGuideStop?.lng ?? null}
            tripId={trip.id}
            onClose={() => setActiveStopGuideCity(null)}
          />
        );
      })()}
    </div>
  );
}
