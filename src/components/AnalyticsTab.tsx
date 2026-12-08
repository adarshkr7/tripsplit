'use client';

import {
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Lock,
  Printer,
  RotateCcw,
  Share2,
  Sparkles,
  Table2,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DebtSimplificationGraph } from '@/components/DebtSimplificationGraph';
import { UpiSettlementDrawer } from '@/components/UpiSettlementDrawer';
import {
  CATEGORY_COLORS,
  computeCategoryBreakdown,
  computeDaySpendingTrend,
  computeStopSpending,
} from '@/lib/finance/analytics';
import { buildCsvDocument } from '@/lib/finance/csv';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { SettlementAnalysis, TransferInstruction } from '@/lib/finance/types';
import { getAuthHeaders } from '@/lib/supabase/client';
import type {
  Expense,
  RouteStop,
  SettlementRecord,
  Trip,
  TripMember,
} from '@/types/trip';

interface AnalyticsTabProps {
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  settlements: SettlementRecord[];
  analysis: SettlementAnalysis;
  isAdmin: boolean;
  onToggleTripStatus: (nextStatus: 'active' | 'closed') => Promise<void>;
  onMarkPaid: (params: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
    method: 'upi' | 'cash' | 'bank';
    referenceNote: string;
  }) => Promise<boolean>;
}

export function AnalyticsTab({
  trip,
  members,
  stops,
  expenses,
  settlements,
  analysis,
  isAdmin,
  onToggleTripStatus,
  onMarkPaid,
}: AnalyticsTabProps) {
  const [activeTransfer, setActiveTransfer] = useState<TransferInstruction | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [recapText, setRecapText] = useState<string | null>(null);
  const [recapLoading, setRecapLoading] = useState(false);
  const [copiedRecap, setCopiedRecap] = useState(false);
  const [tableViews, setTableViews] = useState<Record<string, boolean>>({});

  const toggleTableView = (key: string) =>
    setTableViews((prev) => ({ ...prev, [key]: !prev[key] }));

  const categoryData = computeCategoryBreakdown(expenses).map((c) => ({
    ...c,
    amountMajor: c.amountMinor / 100,
  }));
  const dayData = computeDaySpendingTrend(expenses).map((d) => ({
    ...d,
    amountMajor: d.amountMinor / 100,
  }));
  const stopData = computeStopSpending(expenses, stops).map((s) => ({
    ...s,
    amountMajor: s.amountMinor / 100,
  }));
  const paidVsConsumed = analysis.balances.map((b) => ({
    name: b.displayName,
    Paid: b.expensePaidMinor / 100,
    Consumed: b.expenseConsumedMinor / 100,
  }));

  const perPersonAvgMinor =
    members.length > 0 ? Math.round(analysis.totalTripSpendMinor / members.length) : 0;
  const topCategory = categoryData.slice().sort((a, b) => b.amountMinor - a.amountMinor)[0];
  const topPayer = analysis.balances
    .slice()
    .sort((a, b) => b.expensePaidMinor - a.expensePaidMinor)[0];
  const savedTransfers = Math.max(0, analysis.rawDebtCount - analysis.transfers.length);
  const memberMap = new Map(members.map((m) => [m.id, m]));

  function copyWhatsAppSummary() {
    const lines = [
      `*${trip.name} — TripSplit Settlement*`,
      `Total Spend: ${formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)}`,
      '',
      '*Balances:*',
      ...analysis.balances.map(
        (b) =>
          `• ${b.displayName}: ${b.netMinor >= 0 ? '+' : ''}${formatMinorToCurrency(
            b.netMinor,
            trip.base_currency
          )}`
      ),
      '',
      '*Minimal Settlement Plan:*',
      ...(analysis.transfers.length === 0
        ? ['All settled! Zero transfers remaining.']
        : analysis.transfers.map(
            (t) =>
              `• ${t.fromName} pays ${t.toName}: ${formatMinorToCurrency(
                t.amountMinor,
                trip.base_currency
              )}`
          )),
    ];
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    }
  }

  function exportCsv() {
    const headers = ['Date', 'Title', 'Category', 'Paid By', 'Amount', 'Currency'];
    const rows = expenses.map((e) => [
      e.expense_date,
      e.title,
      e.category,
      memberMap.get(e.paid_by_member_id)?.display_name ?? '',
      (e.amount_minor / 100).toFixed(2),
      trip.base_currency,
    ]);
    const csv = buildCsvDocument(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-expenses.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleGenerateRecap() {
    setRecapLoading(true);
    try {
      const authHeaders = await getAuthHeaders();
      const lateNotes = members
        .filter((m) => m.joined_at > trip.start_date || m.left_at)
        .map((m) =>
          m.left_at
            ? `${m.display_name} left ${m.left_at}`
            : `${m.display_name} joined ${m.joined_at}`
        );

      const res = await fetch('/api/ai/trip-recap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          tripId: trip.id,
          tripName: trip.name,
          routeSummary: stops.map((s) => s.name).join(' → ') || `${trip.origin} → ${trip.destination}`,
          totalSpendFormatted: formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency),
          topCategory: topCategory?.label ?? 'General',
          topPayer: topPayer
            ? `${topPayer.displayName} (${formatMinorToCurrency(
                topPayer.expensePaidMinor,
                trip.base_currency
              )})`
            : 'N/A',
          transfersCount: analysis.transfers.length,
          transfersSaved: savedTransfers,
          lateJoinerNotes: lateNotes,
        }),
      });
      const data = await res.json();
      if (res.ok && data.recap) {
        setRecapText(data.recap);
      }
    } finally {
      setRecapLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Trip Status & Export Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              trip.status === 'closed'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-indigo-50 text-indigo-700'
            }`}
          >
            {trip.status === 'closed' ? 'Trip Closed & Finalized' : 'Live Preview (Trip Open)'}
          </span>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {trip.status === 'closed'
              ? 'Expenses are locked. Use the minimized settlement cards below to settle.'
              : 'Admin can close the trip anytime to lock expenses and finalize settlement.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleGenerateRecap}
            disabled={recapLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {recapLoading ? 'Summarizing...' : 'AI Trip Recap'}
          </button>

          <button
            type="button"
            onClick={copyWhatsAppSummary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {copiedSummary ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
            {copiedSummary ? 'Copied Summary' : 'Copy WhatsApp'}
          </button>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" />
            PDF
          </button>

          {isAdmin &&
            (trip.status === 'active' ? (
              <button
                type="button"
                onClick={() => onToggleTripStatus('closed')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:bg-indigo-600"
              >
                <Lock className="h-3.5 w-3.5" />
                Close Trip & Settle
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onToggleTripStatus('active')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reopen Trip
              </button>
            ))}
        </div>
      </div>

      {/* Shareable AI Trip Story Recap */}
      {recapText && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900 dark:bg-indigo-950/40">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-200">
              <Sparkles className="h-3.5 w-3.5" />
              Shareable Trip Story Recap
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(recapText);
                setCopiedRecap(true);
                setTimeout(() => setCopiedRecap(false), 1800);
              }}
              className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white"
            >
              {copiedRecap ? 'Copied!' : 'Copy for WhatsApp'}
            </button>
          </div>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            {recapText}
          </pre>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Total Trip Cost</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">{expenses.length} expenses</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Per-Person Average</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {formatMinorToCurrency(perPersonAvgMinor, trip.base_currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Across {members.length} members</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Top Category</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {topCategory ? topCategory.label : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {topCategory
              ? `${formatMinorToCurrency(topCategory.amountMinor, trip.base_currency)} (${topCategory.percentage}%)`
              : 'No expenses'}
          </p>
        </div>

        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-xs dark:border-indigo-900 dark:bg-indigo-950/40">
          <p className="flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            Debt Simplification Proof
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-indigo-950 dark:text-white">
            {analysis.transfers.length} transfers
          </p>
          <p className="mt-0.5 text-[11px] text-indigo-800 dark:text-indigo-300">
            {savedTransfers > 0
              ? `Collapsed ${analysis.rawDebtCount} raw debts → ${analysis.transfers.length} (${savedTransfers} saved)`
              : `Optimal (${analysis.kActiveMembers}−${analysis.kSubgroups}) via ${
                  analysis.algorithmUsed === 'exact_dp' ? 'Exact DP' : 'Greedy'
                }`}
          </p>
        </div>
      </div>

      {/* Interactive Before vs After Debt Simplification SVG Graph */}
      <DebtSimplificationGraph
        balances={analysis.balances}
        bilateralEdges={analysis.bilateralEdges}
        transfers={analysis.transfers}
        kActiveMembers={analysis.kActiveMembers}
        kSubgroups={analysis.kSubgroups}
        currency={trip.base_currency}
      />

      {/* Minimal Settlement Plan */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Minimized Settlement Plan
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Computed deterministically with{' '}
              {analysis.algorithmUsed === 'exact_dp'
                ? 'Exact Subset-Sum Partition DP (provably minimal transactions)'
                : 'Greedy cash-flow matcher'}
              .
            </p>
          </div>
          {analysis.rawDebtCount > 0 && (
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              {analysis.rawDebtCount} raw debts → {analysis.transfers.length} transfers
            </span>
          )}
        </div>

        {analysis.transfers.length === 0 ? (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-5 w-5" />
            All members are completely settled up! Zero transfers needed.
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {analysis.transfers.map((t) => (
              <div
                key={`${t.fromMemberId}-${t.toMemberId}`}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/60"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                    <span>{t.fromName}</span>
                    <ArrowRight className="h-4 w-4 text-indigo-500" />
                    <span>{t.toName}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-indigo-600 dark:text-indigo-400">
                    {formatMinorToCurrency(t.amountMinor, trip.base_currency)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.toUpiId ? `UPI: ${t.toUpiId}` : 'Cash / Bank transfer'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTransfer(t)}
                  className="no-print shrink-0 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
                >
                  Settle / QR
                </button>
              </div>
            ))}
          </div>
        )}

        {settlements.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Recorded Payments
            </p>
            <div className="mt-2 space-y-1.5">
              {settlements.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-xl bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
                >
                  <span>
                    <Check className="mr-1 inline h-3.5 w-3.5 text-emerald-600" />
                    <strong>{memberMap.get(s.from_member_id)?.display_name}</strong> paid{' '}
                    <strong>{memberMap.get(s.to_member_id)?.display_name}</strong> (
                    {s.payment_method.toUpperCase()}
                    {s.reference_note ? ` • ${s.reference_note}` : ''})
                  </span>
                  <span className="font-mono font-bold">
                    {formatMinorToCurrency(s.amount_minor, trip.base_currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Paid vs Consumed Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Paid vs. Actually Consumed
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3 font-semibold">Member</th>
                <th className="py-2 pr-3 font-semibold">Total Paid</th>
                <th className="py-2 pr-3 font-semibold">Actual Consumed</th>
                <th className="py-2 font-semibold">Net Balance (incl. settlements)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {analysis.balances.map((b) => (
                <tr key={b.memberId}>
                  <td className="py-2.5 pr-3 font-bold text-slate-900 dark:text-slate-100">
                    {b.displayName}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-300">
                    {formatMinorToCurrency(b.expensePaidMinor, trip.base_currency)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-300">
                    {formatMinorToCurrency(b.expenseConsumedMinor, trip.base_currency)}
                  </td>
                  <td
                    className={`py-2.5 font-mono font-bold ${
                      b.netMinor > 0
                        ? 'text-emerald-600'
                        : b.netMinor < 0
                        ? 'text-rose-600'
                        : 'text-slate-500'
                    }`}
                  >
                    {b.netMinor > 0 ? '+' : ''}
                    {formatMinorToCurrency(b.netMinor, trip.base_currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Charts Grid with Accessible "Show as Table" Toggles */}
      {expenses.length > 0 && (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Category Breakdown */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Category-Wise Breakdown
              </h3>
              <button
                type="button"
                onClick={() => toggleTableView('category')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                <Table2 className="h-3 w-3" />
                {tableViews.category ? 'Show Chart' : 'Show as Table'}
              </button>
            </div>
            {tableViews.category ? (
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5">Category</th>
                    <th className="py-1.5">Amount</th>
                    <th className="py-1.5">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {categoryData.map((c) => (
                    <tr key={c.category}>
                      <td className="py-1.5 font-semibold">{c.label}</td>
                      <td className="py-1.5 font-mono">
                        {formatMinorToCurrency(c.amountMinor, trip.base_currency)}
                      </td>
                      <td className="py-1.5">{c.percentage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mt-3 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="amountMajor"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={84}
                      paddingAngle={3}
                    >
                      {categoryData.map((entry) => (
                        <Cell key={entry.category} fill={CATEGORY_COLORS[entry.category]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Day-wise Spending Trend */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Day-Wise Spending Trend
              </h3>
              <button
                type="button"
                onClick={() => toggleTableView('day')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                <Table2 className="h-3 w-3" />
                {tableViews.day ? 'Show Chart' : 'Show as Table'}
              </button>
            </div>
            {tableViews.day ? (
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5">Date</th>
                    <th className="py-1.5">Day Spend</th>
                    <th className="py-1.5">Cumulative</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dayData.map((d) => (
                    <tr key={d.date}>
                      <td className="py-1.5 font-semibold">{d.date}</td>
                      <td className="py-1.5 font-mono">
                        {formatMinorToCurrency(d.amountMinor, trip.base_currency)}
                      </td>
                      <td className="py-1.5 font-mono">
                        {formatMinorToCurrency(d.cumulativeMinor, trip.base_currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mt-3 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dayData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="amountMajor"
                      name="Daily Spend"
                      stroke="#4f46e5"
                      fill="#c7d2fe"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Paid vs Consumed Chart */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Paid vs. Consumed Comparison
              </h3>
              <button
                type="button"
                onClick={() => toggleTableView('paid')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                <Table2 className="h-3 w-3" />
                {tableViews.paid ? 'Show Chart' : 'Show as Table'}
              </button>
            </div>
            {tableViews.paid ? (
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5">Member</th>
                    <th className="py-1.5">Paid</th>
                    <th className="py-1.5">Consumed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analysis.balances.map((b) => (
                    <tr key={b.memberId}>
                      <td className="py-1.5 font-semibold">{b.displayName}</td>
                      <td className="py-1.5 font-mono">
                        {formatMinorToCurrency(b.expensePaidMinor, trip.base_currency)}
                      </td>
                      <td className="py-1.5 font-mono">
                        {formatMinorToCurrency(b.expenseConsumedMinor, trip.base_currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mt-3 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={paidVsConsumed}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="Paid" fill="#10b981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Consumed" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Cost Per Stop Chart */}
          {stopData.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Cost Per Stop
                </h3>
                <button
                  type="button"
                  onClick={() => toggleTableView('stop')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                >
                  <Table2 className="h-3 w-3" />
                  {tableViews.stop ? 'Show Chart' : 'Show as Table'}
                </button>
              </div>
              {tableViews.stop ? (
                <table className="mt-3 w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5">Stop</th>
                      <th className="py-1.5">Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {stopData.map((s) => (
                      <tr key={s.stopId}>
                        <td className="py-1.5 font-semibold">{s.stopName}</td>
                        <td className="py-1.5 font-mono">
                          {formatMinorToCurrency(s.amountMinor, trip.base_currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="mt-3 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stopData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="stopName" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar
                        dataKey="amountMajor"
                        name="Stop Spend"
                        fill="#0284c7"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <UpiSettlementDrawer
        transfer={activeTransfer}
        tripName={trip.name}
        currency={trip.base_currency}
        onClose={() => setActiveTransfer(null)}
        onMarkPaid={onMarkPaid}
      />
    </div>
  );
}
