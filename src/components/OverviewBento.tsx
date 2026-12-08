'use client';

import {
  AlertCircle,
  BarChart3,
  Camera,
  MapPin,
  Plus,
  Send,
  Sparkles,
  Table2,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import {
  ActionCircleButton,
  FilterPill,
  MemberAvatar,
  NestedStatTile,
} from '@/components/ui/Primitives';

const RouteMap = dynamic(() => import('@/components/RouteMap').then((m) => m.RouteMap), {
  ssr: false,
  loading: () => <div className="h-40 w-full animate-pulse rounded-[20px] bg-[#161618]/20 sm:h-44" />,
});
import {
  computeDaySpendingTrend,
  computeEffectiveFinancialTimeline,
  computeStopSpending,
} from '@/lib/finance/analytics';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { SettlementAnalysis } from '@/lib/finance/types';
import { getAuthHeaders } from '@/lib/supabase/client';
import type {
  Expense,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  RouteLeg,
  RouteStop,
  SettlementRecord,
  Trip,
  TripMember,
} from '@/types/trip';

interface OverviewBentoProps {
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  legs: RouteLeg[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  adjustments: ExpenseSplitAdjustment[];
  settlements: SettlementRecord[];
  analysis: SettlementAnalysis;
  currentMember: TripMember | null;
  onNavigateTab: (tab: 'route' | 'expenses' | 'analytics' | 'members') => void;
  onOpenAudit: (memberId: string) => void;
  onOpenExpenseQuick: (prefill?: {
    title?: string;
    amount?: string;
    category?: Expense['category'];
    payerHint?: string | null;
    openScanner?: boolean;
  }) => void;
  onOpenStopGuide: (cityName: string) => void;
}

export function OverviewBento({
  trip,
  members,
  stops,
  legs,
  expenses,
  splits,
  adjustments,
  settlements,
  analysis,
  currentMember,
  onNavigateTab,
  onOpenAudit,
  onOpenExpenseQuick,
  onOpenStopGuide,
}: OverviewBentoProps) {
  const dayTrend = useMemo(() => computeDaySpendingTrend(expenses), [expenses]);
  const timeline = useMemo(
    () =>
      computeEffectiveFinancialTimeline({
        tripStartDate: trip.start_date,
        tripEndDate: trip.end_date,
        members,
        expenses,
        splits,
        adjustments,
        settlements,
      }),
    [trip.start_date, trip.end_date, members, expenses, splits, adjustments, settlements]
  );

  const stopSpends = useMemo(() => computeStopSpending(expenses, stops), [expenses, stops]);
  const spendByStopMap = useMemo(() => {
    const out: Record<string, string> = {};
    for (const s of stopSpends) {
      out[s.stopId] = formatMinorToCurrency(s.amountMinor, trip.base_currency);
    }
    return out;
  }, [stopSpends, trip.base_currency]);

  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(Math.max(0, dayTrend.length - 1));
  const [spendTableMode, setSpendTableMode] = useState(false);

  const [activeTimelineTick, setActiveTimelineTick] = useState<number>(
    Math.max(0, timeline.length - 1)
  );
  const [focusedMemberId, setFocusedMemberId] = useState<string>(
    currentMember?.id ?? members[0]?.id ?? ''
  );

  const [dialMode, setDialMode] = useState<'dial' | 'graph'>('dial');
  const [timelineTableMode, setTimelineTableMode] = useState(false);
  const [copilotInput, setCopilotInput] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);

  const activeBalance =
    analysis.balances.find((b) => b.memberId === (currentMember?.id ?? members[0]?.id)) ??
    analysis.balances[0];
  const perPersonAvg =
    members.length > 0 ? Math.round(analysis.totalTripSpendMinor / members.length) : 0;
  const budgetPct =
    trip.budget_minor && trip.budget_minor > 0
      ? Math.round((analysis.totalTripSpendMinor / trip.budget_minor) * 100)
      : null;

  // Feature 11: Daily burn rate & end-of-trip budget projection (integer math)
  const burnMetrics = useMemo(() => {
    const startMs = Date.parse(`${trip.start_date}T00:00:00Z`);
    const endMs = Date.parse(`${trip.end_date}T00:00:00Z`);
    const totalDays =
      Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
        ? Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1)
        : 1;
    const distinctExpenseDays = new Set(expenses.map((e) => e.expense_date)).size;
    const elapsedDays = Math.max(1, Math.min(totalDays, distinctExpenseDays || 1));
    const dailyBurnMinor = Math.round(analysis.totalTripSpendMinor / elapsedDays);
    const projectedTotalMinor = dailyBurnMinor * totalDays;
    const budgetMinor = trip.budget_minor ?? 0;
    const projectedDeltaMinor = budgetMinor > 0 ? budgetMinor - projectedTotalMinor : 0;
    return {
      totalDays,
      elapsedDays,
      dailyBurnMinor,
      projectedTotalMinor,
      budgetMinor,
      projectedDeltaMinor,
    };
  }, [trip.start_date, trip.end_date, trip.budget_minor, expenses, analysis.totalTripSpendMinor]);

  const maxDaySpend = Math.max(1, ...dayTrend.map((d) => d.amountMinor));
  const safeDayIdx = Math.min(selectedDayIdx, Math.max(0, dayTrend.length - 1));

  // Build wavy SVG curve points for Balance Timeline across ticks
  const curveSeries = useMemo(() => {
    const targetId = focusedMemberId || members[0]?.id;
    const points = timeline.map((tick) => {
      const bal = tick.balances.find((b) => b.memberId === targetId);
      return {
        label: tick.label,
        val: bal ? Math.abs(bal.netMinor) : 0,
        rawNet: bal?.netMinor ?? 0,
      };
    });
    const maxVal = Math.max(100, ...points.map((p) => p.val));
    const W = 340;
    const H = 86;
    const coords = points.map((p, idx) => {
      const x = points.length <= 1 ? W / 2 : (idx / (points.length - 1)) * (W - 20) + 10;
      const y = H - 12 - (p.val / maxVal) * (H - 26);
      return { x, y };
    });

    if (coords.length === 0) return { linePath: '', areaPath: '' };
    if (coords.length === 1) {
      return {
        linePath: `M 10 ${coords[0].y} L ${W - 10} ${coords[0].y}`,
        areaPath: `M 10 ${H} L 10 ${coords[0].y} L ${W - 10} ${coords[0].y} L ${W - 10} ${H} Z`,
      };
    }

    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i += 1) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    const area = `${d} L ${coords[coords.length - 1].x.toFixed(1)} ${H} L ${coords[0].x.toFixed(1)} ${H} Z`;
    return { linePath: d, areaPath: area };
  }, [timeline, focusedMemberId, members]);

  const featuredStop =
    stops.find((s) => spendByStopMap[s.id]) ?? stops[Math.min(1, stops.length - 1)] ?? stops[0];
  const featuredStopExpCount = featuredStop
    ? expenses.filter((e) => e.stop_id === featuredStop.id).length
    : 0;

  const rawCount = analysis.rawDebtCount;
  const optCount = analysis.transfers.length;
  const collapsePct = rawCount > 0 ? Math.round(((rawCount - optCount) / rawCount) * 100) : 100;

  async function handleCopilotSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!copilotInput.trim()) return;
    setCopilotLoading(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/expense-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          text: copilotInput,
          tripId: trip.id,
          memberNames: members.map((m) => m.display_name),
        }),
      });
      const draft = await res.json();
      setCopilotInput('');
      onOpenExpenseQuick({
        title: draft.title ?? copilotInput,
        amount: draft.amount ?? '',
        category: draft.category ?? 'food',
        payerHint: draft.payerHint ?? null,
      });
    } finally {
      setCopilotLoading(false);
    }
  }

  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-12">
      {/* 1. TOP-LEFT WIDE CORAL CARD: TRIP SPEND */}
      <section className="min-w-0 rounded-[24px] bg-[#FA6754] p-4 text-[#141416] sm:rounded-[28px] sm:p-6 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#FF8675] text-[#141416]">
              <BarChart3 className="h-4 w-4 stroke-[2.2]" />
            </span>
            <h2 className="font-display text-xl font-bold uppercase tracking-tight sm:text-2xl">
              TRIP SPEND
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSpendTableMode((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-[#FF8675] px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-[#141416] hover:bg-white/90"
            >
              <Table2 className="h-3 w-3" />
              {spendTableMode ? 'Chart' : 'Table'}
            </button>
            <FilterPill label={`${expenses.length} items`} tone="coral" onClick={() => onNavigateTab('expenses')} />
            <FilterPill label={`${trip.base_currency}`} tone="coral" onClick={() => onNavigateTab('analytics')} />
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-12 md:items-end">
          {/* Left: Hatched Sage Bar Chart */}
          <div className="min-w-0 md:col-span-7">
            {spendTableMode ? (
              <div className="max-h-52 overflow-y-auto rounded-[20px] bg-[#FF8675] p-3 font-mono-tech text-xs">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-[#141416]/15 text-[10px] uppercase">
                      <th className="py-1">Day</th>
                      <th className="py-1 text-right">Spend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dayTrend.map((d) => (
                      <tr key={d.date} className="border-b border-[#141416]/10 last:border-none">
                        <td className="py-1.5 font-semibold">{d.date}</td>
                        <td className="py-1.5 text-right font-bold">
                          {formatMinorToCurrency(d.amountMinor, trip.base_currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : dayTrend.length === 0 ? (
              <div className="flex h-48 items-center justify-center rounded-[20px] bg-[#FF8675]/60 font-mono-tech text-xs text-[#141416]/75">
                Log your first expense to plot daily spend
              </div>
            ) : (
              <div className="pt-6">
                <div className="grid h-32 grid-flow-col auto-cols-fr items-end gap-1.5 sm:h-44 sm:gap-2">
                  {dayTrend.slice(0, 7).map((d, idx) => {
                    const active = idx === safeDayIdx;
                    const heightPct = Math.max(18, Math.round((d.amountMinor / maxDaySpend) * 100));
                    return (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => setSelectedDayIdx(idx)}
                        className="group relative flex h-full min-w-0 flex-col items-center justify-end focus:outline-none"
                      >
                        {active && (
                          <span className="absolute -top-6 z-10 whitespace-nowrap rounded-full bg-[#141416] px-2 py-0.5 font-mono-tech text-[9px] font-bold text-white sm:-top-7 sm:px-2.5 sm:text-[10px]">
                            {formatMinorToCurrency(d.amountMinor, trip.base_currency)}
                          </span>
                        )}
                        <div className="bg-hatch-coral relative flex h-full w-full items-end overflow-hidden rounded-t-xl sm:rounded-t-2xl">
                          <div
                            className={`w-full rounded-t-xl transition-all sm:rounded-t-2xl ${
                              active ? 'bg-[#C6D3C9] ring-2 ring-[#141416]' : 'bg-[#C6D3C9]/85 group-hover:bg-[#C6D3C9]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span
                          className={`mt-1.5 rounded-full px-1.5 py-0.5 font-mono-tech text-[9px] font-semibold sm:mt-2 sm:px-2 sm:text-[10px] ${
                            active ? 'bg-[#141416] text-white' : 'text-[#141416]/80'
                          }`}
                        >
                          {d.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Stacked Nested Coral KPI Tiles (2-up compact on phones) */}
          <div className="grid min-w-0 grid-cols-2 gap-2.5 md:col-span-5 md:grid-cols-1 md:gap-3">
            <NestedStatTile
              label="TOTAL SPEND"
              badge={budgetPct !== null ? `${budgetPct}% cap` : `${expenses.length} txns`}
              value={formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)}
            />
            <NestedStatTile
              label="AVG. PER PERSON"
              badge={`${members.length} members`}
              value={formatMinorToCurrency(perPersonAvg, trip.base_currency)}
              subtext="Equalized baseline"
            />
          </div>
        </div>

        {/* Feature 11: Budget Health & Daily Burn-Rate Gauge */}
        <div className="mt-4 rounded-[20px] bg-[#141416] p-3.5 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-display text-xs font-bold uppercase tracking-wider text-[#BCEBF3]">
                BUDGET HEALTH &amp; DAILY BURN RATE
              </span>
              {burnMetrics.budgetMinor > 0 && (
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono-tech text-[10px] font-bold tabular-nums ${
                    burnMetrics.projectedDeltaMinor >= 0
                      ? 'bg-[#C6D3C9] text-[#141416]'
                      : 'bg-[#FA6754] text-[#141416]'
                  }`}
                >
                  {burnMetrics.projectedDeltaMinor >= 0
                    ? `Projected under by ${formatMinorToCurrency(
                        burnMetrics.projectedDeltaMinor,
                        trip.base_currency
                      )}`
                    : `Projected over by ${formatMinorToCurrency(
                        -burnMetrics.projectedDeltaMinor,
                        trip.base_currency
                      )}`}
                </span>
              )}
            </div>
            <span className="font-mono-tech text-xs tabular-nums text-[#FCD866]">
              {formatMinorToCurrency(burnMetrics.dailyBurnMinor, trip.base_currency)}/day
              <span className="text-[#9B9BA3]">
                {' '}
                · {burnMetrics.elapsedDays}/{burnMetrics.totalDays}d
              </span>
            </span>
          </div>

          {burnMetrics.budgetMinor > 0 ? (
            <div className="mt-2.5">
              <div className="mb-1 flex items-center justify-between font-mono-tech text-[11px] tabular-nums text-[#9B9BA3]">
                <span>
                  Spent {formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)} of{' '}
                  {formatMinorToCurrency(burnMetrics.budgetMinor, trip.base_currency)}
                </span>
                <span className="font-bold text-white">{budgetPct ?? 0}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#2C2C30]">
                <div
                  className={`h-full rounded-full transition-all ${
                    (budgetPct ?? 0) >= 95
                      ? 'bg-[#FA6754]'
                      : (budgetPct ?? 0) >= 75
                      ? 'bg-[#FCD866]'
                      : 'bg-[#BCEBF3]'
                  }`}
                  style={{ width: `${Math.min(100, budgetPct ?? 0)}%` }}
                />
              </div>
            </div>
          ) : (
            <p className="mt-1.5 font-mono-tech text-[11px] tabular-nums text-[#9B9BA3]">
              Projected {burnMetrics.totalDays}-day total at current pace:{' '}
              <strong className="text-white">
                {formatMinorToCurrency(burnMetrics.projectedTotalMinor, trip.base_currency)}
              </strong>
            </p>
          )}
        </div>
      </section>

      {/* 2 & 3. TOP-RIGHT STACKED COLUMN */}
      <div className="flex min-w-0 flex-col gap-3 sm:gap-4 lg:col-span-5">
        {/* 2. UPPER DARK CHARCOAL CARD: YOUR BALANCE & SETTLEMENT */}
        <section className="rounded-[24px] bg-[#222225] p-4 text-white sm:rounded-[28px] sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FCD866] text-[#141416]">
                <AlertCircle className="h-5 w-5 stroke-[2.3]" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold uppercase tracking-tight text-white sm:text-lg">
                  {!activeBalance || activeBalance.netMinor === 0
                    ? 'ALL SETTLED UP'
                    : activeBalance.netMinor > 0
                    ? `YOU GET BACK ${formatMinorToCurrency(activeBalance.netMinor, trip.base_currency)}`
                    : `YOU OWE ${formatMinorToCurrency(-activeBalance.netMinor, trip.base_currency)}`}
                </h2>
                <p className="mt-1 font-mono-tech text-xs leading-relaxed text-[#9B9BA3]">
                  {activeBalance?.displayName ?? 'Member'} net position across {expenses.length} bills.{' '}
                  <span className="inline-block rounded-md bg-[#2C2C30] px-2 py-0.5 font-semibold text-[#FCD866]">
                    {analysis.transfers.length} minimal transfers
                  </span>
                </p>
              </div>
            </div>

            <ActionCircleButton
              ariaLabel="Open balance audit or settlement"
              onClick={() =>
                activeBalance ? onOpenAudit(activeBalance.memberId) : onNavigateTab('analytics')
              }
            />
          </div>
        </section>

        {/* 3. LOWER PERIWINKLE CARD: BALANCE TIMELINE */}
        <section className="flex min-w-0 flex-1 flex-col justify-between rounded-[24px] bg-[#7B7FF6] p-4 text-[#141416] sm:rounded-[28px] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold uppercase tracking-tight text-[#141416]">
              BALANCE TIMELINE
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTimelineTableMode((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-mono-tech text-[10px] font-semibold text-[#141416] transition hover:bg-[#D7F4F9]"
              >
                <Table2 className="h-3 w-3" />
                {timelineTableMode ? 'Chart' : 'Show as Table'}
              </button>
              <FilterPill label="Effective History" tone="white" onClick={() => onNavigateTab('expenses')} />
            </div>
          </div>

          {timelineTableMode ? (
            <div className="mt-3 max-h-48 overflow-y-auto rounded-[20px] bg-[#161618] p-3 font-mono-tech text-xs text-white">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-white/15 text-[10px] uppercase text-[#A8A8B3]">
                    <th className="py-1">Day</th>
                    <th className="py-1">Member</th>
                    <th className="py-1 text-right">Net Position</th>
                  </tr>
                </thead>
                <tbody>
                  {timeline.map((tick) => {
                    const bal = tick.balances.find((b) => b.memberId === focusedMemberId);
                    const memberName = members.find((m) => m.id === focusedMemberId)?.display_name ?? 'Member';
                    return (
                      <tr key={tick.key} className="border-b border-white/10 last:border-none">
                        <td className="py-1 font-semibold">{tick.label}</td>
                        <td className="py-1 text-[#A8A8B3]">{memberName}</td>
                        <td className="py-1 text-right font-bold tabular-nums text-[#BCEBF3]">
                          {bal
                            ? `${bal.netMinor >= 0 ? '+' : ''}${formatMinorToCurrency(
                                bal.netMinor,
                                trip.base_currency
                              )}`
                            : '0'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              {/* Horizontal Day-Circle Selector */}
              <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-1">
                {timeline.map((tick) => {
                  const active = tick.tickIndex === activeTimelineTick;
                  const shortLabel =
                    tick.key === 'pre-trip'
                      ? 'Pre'
                      : tick.key === 'final'
                      ? 'All'
                      : tick.label.replace('Day ', 'D');
                  const bal = tick.balances.find((b) => b.memberId === focusedMemberId);
                  const milestone = tick.milestones.length > 0;
                  return (
                    <button
                      key={tick.key}
                      type="button"
                      onClick={() => setActiveTimelineTick(tick.tickIndex)}
                      title={
                        milestone
                          ? `${tick.label}: ${tick.milestones.join(', ')}`
                          : `${tick.label} (${tick.subLabel})`
                      }
                      className="flex shrink-0 flex-col items-center gap-1 focus:outline-none"
                    >
                      <span className="font-mono-tech text-[10px] font-bold text-[#141416]">
                        {shortLabel}
                      </span>
                      <span
                        className={`flex h-10 w-10 items-center justify-center rounded-full font-mono-tech text-[10px] font-bold transition ${
                          active
                            ? 'bg-[#141416] text-white ring-2 ring-white'
                            : milestone
                            ? 'bg-[#FCD866] text-[#141416]'
                            : 'bg-white text-[#141416] hover:bg-[#D7F4F9]'
                        }`}
                      >
                        {bal
                          ? `${bal.netMinor >= 0 ? '+' : '-'}${Math.round(Math.abs(bal.netMinor) / 100)}`
                          : '0'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Wavy Coral Filled Curve */}
              <div className="mt-2 overflow-hidden rounded-2xl">
                <svg
                  viewBox="0 0 340 86"
                  className="h-20 w-full"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label="Effective balance timeline trajectory"
                >
                  <title>Balance Timeline Curve</title>
                  <desc>Tracks selected member running balance magnitude across trip days.</desc>
                  {curveSeries.areaPath && (
                    <>
                      <path d={curveSeries.areaPath} fill="#FA6754" fillOpacity="0.92" />
                      <path
                        d={curveSeries.linePath}
                        fill="none"
                        stroke="#141416"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                    </>
                  )}
                </svg>
              </div>
            </>
          )}

          {/* Bottom Member Series Pills */}
          <div className="no-scrollbar mt-2 flex items-center gap-2 overflow-x-auto">
            {members.map((m, idx) => {
              const active = m.id === focusedMemberId;
              const dotColors = ['#FA6754', '#FCD866', '#BCEBF3', '#C6D3C9'];
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFocusedMemberId(m.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 font-mono-tech text-[11px] font-semibold transition ${
                    active
                      ? 'bg-white text-[#141416]'
                      : 'bg-[#161618] text-white hover:bg-[#222225]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: dotColors[idx % dotColors.length] }}
                  />
                  {m.display_name}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. BOTTOM-LEFT ICE CYAN CARD: ROUTE STOPS */}
      {/* 4. BOTTOM-LEFT ICE CYAN CARD: ROUTE STOPS */}
      <section className="flex min-w-0 flex-col justify-between rounded-[24px] bg-[#BCEBF3] p-4 text-[#141416] sm:rounded-[28px] sm:p-5 lg:col-span-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold uppercase tracking-tight">ROUTE STOPS</h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <FilterPill label={`${stops.length} stops`} tone="cyan" onClick={() => onNavigateTab('route')} />
              <FilterPill label={`${legs.length} legs`} tone="cyan" onClick={() => onNavigateTab('route')} />
            </div>
          </div>
          <ActionCircleButton ariaLabel="Open Route Planner" onClick={() => onNavigateTab('route')} />
        </div>

        <div className="relative mt-4">
          <RouteMap
            stops={stops}
            legs={legs}
            spendByStop={spendByStopMap}
            compact
            onSelectStop={() => onNavigateTab('route')}
          />

          {featuredStop && (
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-2xl bg-[#141416]/90 px-3 py-2 text-white backdrop-blur-xs">
              <div className="min-w-0">
                <p className="truncate font-display text-xs font-bold uppercase">
                  <MapPin className="mr-1 inline h-3 w-3 text-[#FA6754]" />
                  {featuredStop.name}
                </p>
                <p className="font-mono-tech text-[10px] text-[#9B9BA3]">
                  {spendByStopMap[featuredStop.id] ?? formatMinorToCurrency(0, trip.base_currency)}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-white px-2 py-0.5 font-mono-tech text-[10px] font-bold text-[#141416]">
                +{featuredStopExpCount} bills
              </span>
            </div>
          )}
        </div>
      </section>

      {/* 5. BOTTOM-CENTER SAGE CARD: DEBT COLLAPSE */}
      {/* 5. BOTTOM-CENTER SAGE CARD: DEBT COLLAPSE */}
      <section className="flex min-w-0 flex-col justify-between rounded-[24px] bg-[#C6D3C9] p-4 text-[#141416] sm:rounded-[28px] sm:p-5 lg:col-span-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold uppercase tracking-tight">DEBT COLLAPSE</h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDialMode((m) => (m === 'dial' ? 'graph' : 'dial'))}
              className="rounded-full bg-[#B1C0B5] px-2.5 py-1 font-mono-tech text-[10px] font-bold text-[#141416] hover:bg-white"
            >
              {dialMode === 'dial' ? 'Network' : 'Dial'}
            </button>
            <ActionCircleButton
              ariaLabel="Open Settlement & Debt Graph"
              onClick={() => onNavigateTab('analytics')}
            />
          </div>
        </div>

        {/* White Circular Dial / Compact Graph */}
        <div className="my-3 flex items-center justify-center">
          {dialMode === 'dial' ? (
            <div className="relative flex h-36 w-36 items-center justify-center rounded-full bg-white sm:h-44 sm:w-44">
              <svg viewBox="0 0 180 180" className="h-full w-full">
                {/* 24 Radial Dial Tick Marks */}
                {Array.from({ length: 24 }, (_, idx) => {
                  const angle = (idx / 24) * Math.PI * 2;
                  const x1 = 90 + Math.cos(angle) * 76;
                  const y1 = 90 + Math.sin(angle) * 76;
                  const x2 = 90 + Math.cos(angle) * 84;
                  const y2 = 90 + Math.sin(angle) * 84;
                  return (
                    <line
                      key={idx}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#141416"
                      strokeOpacity="0.2"
                      strokeWidth="1.5"
                    />
                  );
                })}
                {/* Outer Sage Ring */}
                <circle
                  cx="90"
                  cy="90"
                  r="54"
                  fill="none"
                  stroke="#C6D3C9"
                  strokeWidth="12"
                />
                {/* Active Coral DP Arc */}
                <circle
                  cx="90"
                  cy="90"
                  r="40"
                  fill="none"
                  stroke="#FA6754"
                  strokeWidth="11"
                  strokeDasharray={`${Math.max(40, Math.round((collapsePct / 100) * 251))} 251`}
                  strokeLinecap="round"
                  transform="rotate(-90 90 90)"
                />
                {/* Center Clock / Simplification Readout */}
                <text
                  x="90"
                  y="86"
                  textAnchor="middle"
                  fontSize="22"
                  fontWeight="700"
                  fill="#141416"
                >
                  {optCount}
                </text>
                <text
                  x="90"
                  y="104"
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="600"
                  fill="#141416"
                >
                  OPTIMAL TXNS
                </text>
              </svg>
            </div>
          ) : (
            <div className="flex h-44 w-full flex-col justify-center gap-1.5 overflow-y-auto rounded-[20px] bg-white p-3">
              {analysis.transfers.length === 0 ? (
                <p className="text-center font-mono-tech text-xs font-bold text-[#141416]">
                  All settled up! (0 transfers)
                </p>
              ) : (
                analysis.transfers.slice(0, 4).map((t) => (
                  <div
                    key={`${t.fromMemberId}-${t.toMemberId}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#C6D3C9]/50 px-2.5 py-1.5 font-mono-tech text-[11px] font-bold text-[#141416]"
                  >
                    <span className="min-w-0 truncate">
                      {t.fromName} → {t.toName}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatMinorToCurrency(t.amountMinor, trip.base_currency)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px]">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-semibold">
              <span className="h-2 w-2 rounded-full bg-[#FA6754]" />
              {rawCount} raw
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-semibold">
              <span className="h-2 w-2 rounded-full bg-[#7B7FF6]" />
              {optCount} DP
            </span>
          </div>

          <span className="rounded-full bg-[#B1C0B5] px-2.5 py-1 font-bold text-[#141416]">
            {analysis.kActiveMembers} active / {analysis.kSubgroups} group
            {analysis.kSubgroups === 1 ? '' : 's'}
          </span>
        </div>
      </section>

      {/* 6. BOTTOM-RIGHT DARK CHARCOAL CARD: AI TRIP COPILOT */}
      {/* 6. BOTTOM-RIGHT DARK CHARCOAL CARD: AI TRIP COPILOT */}
      <section className="flex min-w-0 flex-col justify-between rounded-[24px] bg-[#222225] p-4 text-white sm:rounded-[28px] sm:p-5 lg:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold uppercase tracking-tight">
            AI TRIP COPILOT
          </h2>
          <ActionCircleButton
            ariaLabel="Open AI Stop Guide"
            onClick={() => onOpenStopGuide(featuredStop?.name ?? trip.destination)}
          />
        </div>

        {/* Message Bubble */}
        <div className="mt-3 flex items-start gap-3 rounded-[20px] bg-[#2C2C30] p-3.5">
          <MemberAvatar name={currentMember?.display_name ?? 'Aman'} index={0} size="sm" />
          <p className="font-mono-tech text-xs leading-relaxed text-[#E4E4E7]">
            Hi {currentMember?.display_name ?? 'Traveler'},{' '}
            <span className="font-semibold text-white">{trip.name}</span> has{' '}
            <span className="rounded bg-[#161618] px-1.5 py-0.5 text-[#BCEBF3]">
              {stops.length} stops
            </span>{' '}
            &amp; {formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)} logged.
            Type an expense below or scan a bill to auto-split deterministically.
          </p>
        </div>

        {/* Quick-Action Chips */}
        <div className="mt-3 flex flex-wrap gap-2">
          {trip.status === 'active' && (
            <button
              type="button"
              onClick={() => onOpenExpenseQuick({ openScanner: true })}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#BCEBF3] px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-[#141416] transition hover:bg-[#D7F4F9]"
            >
              <Camera className="h-3.5 w-3.5" />
              Scan bill / receipt
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenStopGuide(featuredStop?.name ?? trip.destination)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#C6D3C9] px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-[#141416] transition hover:bg-white"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {featuredStop?.name ?? trip.destination} local guide
          </button>
        </div>

        {/* Bottom Composer Bar */}
        {trip.status === 'active' ? (
          <form onSubmit={handleCopilotSubmit} className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenExpenseQuick({})}
              aria-label="Quick add expense"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FA6754] text-[#141416] transition hover:bg-[#FF8675]"
            >
              <Plus className="h-5 w-5 stroke-[2.5]" />
            </button>
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-[#2C2C30] px-4 py-2">
              <input
                type="text"
                value={copilotInput}
                onChange={(e) => setCopilotInput(e.target.value)}
                placeholder='e.g. "Riya paid 2400 for Jaipur dinner"'
                className="min-w-0 flex-1 bg-transparent font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none"
              />
              <button
                type="submit"
                disabled={copilotLoading || !copilotInput.trim()}
                aria-label="Send NL expense draft"
                className="text-[#BCEBF3] transition hover:text-white disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-3 rounded-full border border-white/10 bg-[#161618] px-4 py-2.5 text-center font-mono-tech text-xs text-[#9B9BA3]">
            Trip is closed — expense entry is locked while settlements remain open.
          </div>
        )}
      </section>
    </div>
  );
}
