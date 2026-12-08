'use client';

import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Check,
  CheckCircle2,
  Download,
  Lock,
  Mail,
  Printer,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Table2,
  Wand2,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { Fragment, useEffect, useMemo, useState } from 'react';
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
import { ActionCircleButton } from '@/components/ui/Primitives';

const UpiSettlementDrawer = dynamic(
  () => import('@/components/UpiSettlementDrawer').then((m) => m.UpiSettlementDrawer),
  { ssr: false }
);
import {
  computeCategoryBreakdown,
  computeDaySpendingTrend,
  computeMemberAuditBreakdown,
  computeStopSpending,
} from '@/lib/finance/analytics';
import { buildCsvDocument } from '@/lib/finance/csv';
import { computeLedgerHash } from '@/lib/finance/ledgerHash';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { SettlementAnalysis, TransferInstruction } from '@/lib/finance/types';
import { getAuthHeaders } from '@/lib/supabase/client';
import type {
  Expense,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  ReconciliationEvent,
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
  splits?: ExpenseSplit[];
  adjustments?: ExpenseSplitAdjustment[];
  reconciliationEvents?: ReconciliationEvent[];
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

const CHART_PALETTE = ['#FA6754', '#7B7FF6', '#BCEBF3', '#FCD866', '#C6D3C9', '#FF8675'];

const CARD_TONES = [
  { bg: 'bg-[#FA6754]', text: 'text-[#141416]', pill: 'bg-[#141416] text-white' },
  { bg: 'bg-[#FCD866]', text: 'text-[#141416]', pill: 'bg-[#141416] text-white' },
  { bg: 'bg-[#BCEBF3]', text: 'text-[#141416]', pill: 'bg-[#141416] text-white' },
  { bg: 'bg-[#7B7FF6]', text: 'text-[#141416]', pill: 'bg-[#141416] text-white' },
];

export function AnalyticsTab({
  trip,
  members,
  stops,
  expenses,
  splits = [],
  adjustments = [],
  reconciliationEvents = [],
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
  const [expandPaidConsumed, setExpandPaidConsumed] = useState<Record<string, boolean>>({});
  const [ledgerHash, setLedgerHash] = useState<string | null>(null);
  const [ledgerHashLoading, setLedgerHashLoading] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const [emailSending, setEmailSending] = useState(false);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);

  const toggleTableView = (key: string) =>
    setTableViews((prev) => ({ ...prev, [key]: !prev[key] }));

  const toggleExpand = (memberId: string) =>
    setExpandPaidConsumed((prev) => ({ ...prev, [memberId]: !prev[memberId] }));

  const settledCount = settlements.filter((s) => s.status === 'paid').length;
  const plannedCount = analysis.transfers.length;

  const categoryData = useMemo(
    () =>
      computeCategoryBreakdown(expenses).map((c) => ({
        ...c,
        amountMajor: c.amountMinor / 100,
      })),
    [expenses]
  );
  const dayData = useMemo(
    () =>
      computeDaySpendingTrend(expenses).map((d) => ({
        ...d,
        amountMajor: d.amountMinor / 100,
      })),
    [expenses]
  );
  const stopData = useMemo(
    () =>
      computeStopSpending(expenses, stops).map((s) => ({
        ...s,
        amountMajor: s.amountMinor / 100,
      })),
    [expenses, stops]
  );
  const paidVsConsumed = useMemo(
    () =>
      analysis.balances.map((b) => ({
        name: b.displayName,
        Paid: b.expensePaidMinor / 100,
        Consumed: b.expenseConsumedMinor / 100,
      })),
    [analysis.balances]
  );

  const perPersonAvgMinor =
    members.length > 0 ? Math.round(analysis.totalTripSpendMinor / members.length) : 0;
  const topCategory = categoryData.slice().sort((a, b) => b.amountMinor - a.amountMinor)[0];
  const topPayer = analysis.balances
    .slice()
    .sort((a, b) => b.expensePaidMinor - a.expensePaidMinor)[0];
  const savedTransfers = Math.max(0, analysis.rawDebtCount - analysis.transfers.length);
  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const stopMap = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);
  const expenseMap = useMemo(() => new Map(expenses.map((e) => [e.id, e])), [expenses]);

  // Feature 15: Tamper-evident ledger integrity checksum (SHA-256).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLedgerHashLoading(true);
      try {
        const hash = await computeLedgerHash({
          expenses: expenses.map((e) => ({
            id: e.id,
            title: e.title,
            category: e.category,
            expense_date: e.expense_date,
            amount_minor: e.amount_minor,
            original_currency: e.original_currency,
            original_amount_minor: e.original_amount_minor,
            fx_rate: e.fx_rate,
          })),
          splits: splits.map((s) => ({
            expense_id: s.expense_id,
            member_id: s.member_id,
            share_minor: s.share_minor,
            override_reason: s.override_reason,
          })),
          adjustments: adjustments.map((a) => ({
            id: a.id,
            expense_id: a.expense_id,
            member_id: a.member_id,
            delta_minor: a.delta_minor,
          })),
          settlements: settlements.map((s) => ({
            id: s.id,
            from_member_id: s.from_member_id,
            to_member_id: s.to_member_id,
            amount_minor: s.amount_minor,
            status: s.status,
          })),
        });
        if (!cancelled && hash) setLedgerHash(hash.hash);
      } finally {
        if (!cancelled) setLedgerHashLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [expenses, splits, adjustments, settlements]);

  async function handleSendEmail() {
    setEmailSending(true);
    setEmailNotice(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/settlement-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ tripId: trip.id }),
      });
      const data = await res.json();
      if (data.mailto) {
        window.open(data.mailto, '_blank');
        setEmailNotice('Opened email client with deterministic settlement summary.');
      } else if (res.ok && data.sent) {
        setEmailNotice('Settlement summary emailed via Resend!');
      } else {
        setEmailNotice(data.error ?? 'Could not send email summary.');
      }
    } catch {
      setEmailNotice('Unable to reach email service right now.');
    } finally {
      setEmailSending(false);
    }
  }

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
          routeSummary:
            stops.map((s) => s.name).join(' → ') || `${trip.origin} → ${trip.destination}`,
          totalSpendFormatted: formatMinorToCurrency(
            analysis.totalTripSpendMinor,
            trip.base_currency
          ),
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
    <div className="space-y-4">
      {/* Status & Export Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
        <div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono-tech text-[11px] font-bold uppercase ${
              trip.status === 'closed'
                ? 'bg-[#C6D3C9] text-[#141416]'
                : 'bg-[#BCEBF3] text-[#141416]'
            }`}
          >
            {trip.status === 'closed' ? 'Trip Closed & Finalized' : 'Live Preview (Trip Open)'}
          </span>
          <p className="mt-1.5 font-mono-tech text-xs text-[#9B9BA3]">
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
            className="inline-flex items-center gap-1.5 rounded-full bg-[#7B7FF6] px-4 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90 disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {recapLoading ? 'Summarizing...' : 'AI Trip Recap'}
          </button>

          <button
            type="button"
            onClick={copyWhatsAppSummary}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:bg-[#BCEBF3]"
          >
            {copiedSummary ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
            {copiedSummary ? 'Copied Summary' : 'Copy WhatsApp'}
          </button>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3.5 py-2 font-mono-tech text-xs font-semibold text-white transition hover:bg-[#3A3A3F]"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3.5 py-2 font-mono-tech text-xs font-semibold text-white transition hover:bg-[#3A3A3F]"
          >
            <Printer className="h-3.5 w-3.5" />
            PDF
          </button>

          {/* Feature 14: One-click email settlement summary */}
          <button
            type="button"
            onClick={handleSendEmail}
            disabled={emailSending}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-display text-xs font-bold uppercase transition disabled:opacity-50 ${
              emailSending ? 'bg-[#9B9BA3]' : 'bg-[#BCEBF3] text-[#141416] hover:bg-white'
            }`}
          >
            {emailSending ? (
              <Mail className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Mail className="h-3.5 w-3.5" />
            )}
            {emailSending ? 'Sending...' : 'Email Settlement'}
          </button>

          {/* Feature 15: Tamper-evident ledger hash badge (copyable) */}
          <button
            type="button"
            disabled={ledgerHashLoading || !ledgerHash}
            onClick={() => {
              if (!ledgerHash || typeof navigator === 'undefined') return;
              navigator.clipboard.writeText(ledgerHash);
              setCopiedHash(true);
              setTimeout(() => setCopiedHash(false), 1800);
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3.5 py-2 font-mono-tech text-xs font-semibold text-white transition hover:bg-[#3A3A3F] disabled:opacity-50"
            title={ledgerHash ? `Ledger SHA-256: ${ledgerHash} (click to copy)` : 'Computing ledger hash...'}
          >
            {copiedHash ? (
              <Check className="h-3.5 w-3.5 text-[#C6D3C9]" />
            ) : (
              <ShieldCheck className={`h-3.5 w-3.5 ${ledgerHashLoading ? 'animate-spin' : 'text-[#BCEBF3]'}`} />
            )}
            <span className="max-w-36 truncate font-mono-tech text-[10px] tabular-nums">
              {copiedHash ? 'Hash Copied' : ledgerHash ? `SHA-256 ${ledgerHash.slice(0, 12)}…` : '—'}
            </span>
          </button>

          {isAdmin &&
            (trip.status === 'active' ? (
              <button
                type="button"
                onClick={() => onToggleTripStatus('closed')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#FA6754] px-4 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90"
              >
                <Lock className="h-3.5 w-3.5" />
                Close Trip & Settle
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onToggleTripStatus('active')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#FCD866] px-4 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reopen Trip
              </button>
            ))}
        </div>
        {emailNotice && (
          <p className="mt-2.5 w-full font-mono-tech text-xs text-[#BCEBF3]">{emailNotice}</p>
        )}
      </div>

      {/* Shareable AI Trip Story Recap */}
      {recapText && (
        <div className="rounded-[28px] bg-[#BCEBF3] p-5 text-[#141416]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold uppercase">
              <Sparkles className="h-4 w-4" />
              SHAREABLE TRIP STORY RECAP
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(recapText);
                setCopiedRecap(true);
                setTimeout(() => setCopiedRecap(false), 1800);
              }}
              className="rounded-full bg-[#141416] px-3.5 py-1.5 font-display text-xs font-bold uppercase text-white"
            >
              {copiedRecap ? 'Copied!' : 'Copy for WhatsApp'}
            </button>
          </div>
          <pre className="mt-3 whitespace-pre-wrap font-mono-tech text-xs leading-relaxed text-[#141416]">
            {recapText}
          </pre>
        </div>
      )}

      {/* 4 Signature Color-Blocked KPI Bento Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <div className="min-w-0 rounded-[22px] bg-[#FA6754] p-3.5 text-[#141416] sm:rounded-[28px] sm:p-5">
          <p className="font-display text-[10px] font-bold uppercase tracking-wider text-[#141416]/75 sm:text-xs">
            TOTAL TRIP COST
          </p>
          <p className="mt-1.5 font-display text-xl font-bold tabular-nums tracking-[-0.02em] sm:mt-2 sm:text-3xl">
            {formatMinorToCurrency(analysis.totalTripSpendMinor, trip.base_currency)}
          </p>
          <p className="mt-1 font-mono-tech text-[11px] text-[#141416]/75 sm:text-xs">
            {expenses.length} expenses
          </p>
        </div>

        <div className="min-w-0 rounded-[22px] bg-[#C6D3C9] p-3.5 text-[#141416] sm:rounded-[28px] sm:p-5">
          <p className="font-display text-[10px] font-bold uppercase tracking-wider text-[#141416]/75 sm:text-xs">
            PER-PERSON AVG
          </p>
          <p className="mt-1.5 font-display text-xl font-bold tabular-nums tracking-[-0.02em] sm:mt-2 sm:text-3xl">
            {formatMinorToCurrency(perPersonAvgMinor, trip.base_currency)}
          </p>
          <p className="mt-1 font-mono-tech text-[11px] text-[#141416]/75 sm:text-xs">
            {members.length} members
          </p>
        </div>

        <div className="min-w-0 rounded-[22px] bg-[#FCD866] p-3.5 text-[#141416] sm:rounded-[28px] sm:p-5">
          <p className="font-display text-[10px] font-bold uppercase tracking-wider text-[#141416]/75 sm:text-xs">
            TOP CATEGORY
          </p>
          <p className="mt-1.5 truncate font-display text-lg font-bold uppercase tracking-[-0.02em] sm:mt-2 sm:text-2xl">
            {topCategory ? topCategory.label : '—'}
          </p>
          <p className="mt-1 font-mono-tech text-[11px] text-[#141416]/75 sm:text-xs">
            {topCategory
              ? `${formatMinorToCurrency(topCategory.amountMinor, trip.base_currency)} (${
                  topCategory.percentage
                }%)`
              : 'No expenses'}
          </p>
        </div>

        <div className="min-w-0 rounded-[22px] bg-[#7B7FF6] p-3.5 text-[#141416] sm:rounded-[28px] sm:p-5">
          <p className="flex items-center gap-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#141416]/85 sm:text-xs">
            <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            DEBT PROOF
          </p>
          <p className="mt-1.5 font-display text-xl font-bold tabular-nums tracking-[-0.02em] sm:mt-2 sm:text-3xl">
            {analysis.transfers.length} transfers
          </p>
          <p className="mt-1 font-mono-tech text-[11px] text-[#141416]/85 sm:text-xs">
            {savedTransfers > 0
              ? `${analysis.rawDebtCount} → ${analysis.transfers.length} (${savedTransfers} saved)`
              : `Optimal (${analysis.kActiveMembers}−${analysis.kSubgroups})`}
          </p>
        </div>
        {emailNotice && (
          <p className="mt-2.5 w-full font-mono-tech text-xs text-[#BCEBF3]">{emailNotice}</p>
        )}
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

      {/* Minimized Settlement Plan matching stacked INTEGRATIONS reference */}
      <section className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold uppercase tracking-[-0.02em]">
              MINIMIZED SETTLEMENT PLAN
            </h2>
            <p className="font-mono-tech text-xs text-[#9B9BA3]">
              Computed deterministically with{' '}
              {analysis.algorithmUsed === 'exact_dp'
                ? 'Exact Subset-Sum Partition DP (provably minimal transactions)'
                : analysis.algorithmUsed === 'heuristic'
                ? 'Multi-start greedy + bounded search (best-effort, not guaranteed minimal)'
                : analysis.algorithmUsed === 'budget_limited'
                ? 'Budget-limited search (best-effort within compute budget)'
                : 'Greedy cash-flow matcher (not guaranteed minimal)'
              }.
            </p>
          </div>
          {analysis.rawDebtCount > 0 && (
            <span className="rounded-full bg-[#C6D3C9] px-3 py-1 font-mono-tech text-xs font-bold text-[#141416]">
              {analysis.rawDebtCount} raw debts → {analysis.transfers.length} transfers
            </span>
          )}
        </div>

        {/* Feature 12: Settlement progress bar & open-settlement checklist */}
        <div className="mt-5 rounded-[24px] border border-white/10 bg-[#222225] p-4 text-white">
          <div className="flex items-center justify-between gap-3 mb-2.5">
            <div>
              <p className="font-display text-sm font-bold uppercase tracking-wider">
                SETTLEMENT PROGRESS
              </p>
              <p className="font-mono-tech text-[11px] text-[#9B9BA3]">
                {plannedCount === 0
                  ? 'No planned transfers'
                  : `${settledCount} of ${plannedCount} planned transfers settled`}
              </p>
            </div>
            <span className="font-display text-lg font-bold tabular-nums">
              {plannedCount === 0 ? '—' : Math.round((settledCount / plannedCount) * 100)}%
            </span>
          </div>
          <div className="w-full bg-[#3A3A3F] rounded-full h-3">
            <div
              className="bg-[#FA6754] rounded-full h-3 transition-all duration-500"
              style={{ width: plannedCount === 0 ? 0 : (settledCount / plannedCount) * 100 }}
            ></div>
          </div>
          {plannedCount > 0 && (
            <div className="mt-3 space-y-1.5">
              {analysis.transfers.map((t) => {
                const settled = settlements.some(
                  (s) =>
                    s.from_member_id === t.fromMemberId &&
                    s.to_member_id === t.toMemberId &&
                    s.amount_minor === t.amountMinor &&
                    s.status === 'paid'
                );
                return (
                  <div
                    key={`${t.fromMemberId}-${t.toMemberId}-${t.amountMinor}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#161618]/50 p-2"
                  >
                    <div className="flex min-w-0 items-center gap-2 font-mono-tech text-xs">
                      <span className="truncate font-semibold">{t.fromName}</span>
                      <ArrowRight className="h-3 w-3 shrink-0 text-[#9B9BA3]" />
                      <span className="truncate">{t.toName}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-tech text-xs font-bold tabular-nums text-[#BCEBF3]">
                        {formatMinorToCurrency(t.amountMinor, trip.base_currency)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-tech text-[10px] ${
                          settled
                            ? 'bg-[#C6D3C9] text-[#141416]'
                            : 'bg-[#9B9BA3] text-white'
                        }`}
                      >
                        {settled ? <Check className="h-2.5 w-2.5" /> : 'Pending'}
                        {settled ? 'Settled' : 'Open'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {analysis.transfers.length === 0 ? (
          <div className="mt-4 flex items-center gap-2 rounded-[22px] bg-[#C6D3C9] p-4 font-display text-sm font-bold text-[#141416]">
            <CheckCircle2 className="h-5 w-5" />
            All members are completely settled up! Zero transfers needed.
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {analysis.transfers.map((t, idx) => {
              const tone = CARD_TONES[idx % CARD_TONES.length];
              return (
                <div
                  key={`${t.fromMemberId}-${t.toMemberId}`}
                  className={`flex items-center justify-between gap-3 rounded-[24px] p-4 transition sm:odd:-rotate-[0.45deg] sm:even:rotate-[0.45deg] hover:rotate-0 ${tone.bg} ${tone.text}`}
                >
                  <div>
                    <div className="flex items-center gap-1.5 font-display text-sm font-bold uppercase">
                      <span>{t.fromName}</span>
                      <ArrowRight className="h-4 w-4" />
                      <span>{t.toName}</span>
                    </div>
                    <p className="mt-1 font-display text-2xl font-bold tabular-nums tracking-[-0.02em]">
                      {formatMinorToCurrency(t.amountMinor, trip.base_currency)}
                    </p>
                    <p className="mt-0.5 font-mono-tech text-[11px] opacity-80">
                      {t.toUpiId ? `UPI: ${t.toUpiId}` : 'Cash / Bank transfer'}
                    </p>
                  </div>

                  <div className="no-print flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTransfer(t)}
                      className={`rounded-full px-3.5 py-2 font-display text-xs font-bold uppercase transition hover:opacity-90 ${tone.pill}`}
                    >
                      Settle / QR
                    </button>
                    <ActionCircleButton
                      ariaLabel={`Open UPI QR for ${t.fromName} to ${t.toName}`}
                      onClick={() => setActiveTransfer(t)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {settlements.length > 0 && (
          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="font-display text-xs font-bold uppercase tracking-wider text-[#9B9BA3]">
              RECORDED PAYMENTS
            </p>
            <div className="mt-2.5 space-y-2">
              {settlements.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-2xl bg-[#C6D3C9] px-4 py-2.5 font-mono-tech text-xs text-[#141416]"
                >
                  <span>
                    <Check className="mr-1.5 inline h-3.5 w-3.5" />
                    <strong>{memberMap.get(s.from_member_id)?.display_name}</strong> paid{' '}
                    <strong>{memberMap.get(s.to_member_id)?.display_name}</strong> (
                    {s.payment_method.toUpperCase()}
                    {s.reference_note ? ` — ${s.reference_note}` : ''})
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatMinorToCurrency(s.amount_minor, trip.base_currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {ledgerHash && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#161618] px-4 py-2.5 font-mono-tech text-[11px] text-[#9B9BA3]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#BCEBF3]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Ledger Integrity SHA-256
            </span>
            <span className="break-all tabular-nums text-white/90">{ledgerHash}</span>
          </div>
        )}
      </section>

      {/* Paid vs Consumed Table */}
      <section className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
        <h2 className="font-display text-lg font-bold uppercase tracking-[-0.02em]">
          PAID VS. ACTUALLY CONSUMED
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left font-mono-tech text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[#9B9BA3]">
                <th className="py-2.5 pr-3 font-semibold uppercase">Member</th>
                <th className="py-2.5 pr-3 font-semibold uppercase">Total Paid</th>
                <th className="py-2.5 pr-3 font-semibold uppercase">Actual Consumed</th>
                <th className="py-2.5 font-semibold uppercase">Net Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {analysis.balances.map((b) => {
                const isExpanded = Boolean(expandPaidConsumed[b.memberId]);
                const audit = isExpanded
                  ? computeMemberAuditBreakdown(
                      b.memberId,
                      members,
                      expenses,
                      splits,
                      adjustments,
                      settlements,
                      reconciliationEvents,
                      trip.start_date
                    )
                  : null;
                return (
                  <Fragment key={b.memberId}>
                    <tr>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={() => toggleExpand(b.memberId)}
                          aria-expanded={isExpanded}
                          aria-controls={`paidconsumed-${b.memberId}`}
                          className="flex items-center gap-2 font-display text-sm font-bold text-white hover:text-[#BCEBF3]"
                        >
                          {b.displayName}
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 pr-3 tabular-nums text-white/90">
                        {formatMinorToCurrency(b.expensePaidMinor, trip.base_currency)}
                      </td>
                      <td className="py-3 pr-3 tabular-nums text-white/90">
                        {formatMinorToCurrency(b.expenseConsumedMinor, trip.base_currency)}
                      </td>
                      <td
                        className={`py-3 font-bold tabular-nums ${
                          b.netMinor > 0
                            ? 'text-[#BCEBF3]'
                            : b.netMinor < 0
                            ? 'text-[#FA6754]'
                            : 'text-[#9B9BA3]'
                        }`}
                      >
                        {b.netMinor > 0 ? '+' : ''}
                        {formatMinorToCurrency(b.netMinor, trip.base_currency)}
                      </td>
                    </tr>
                    {isExpanded && audit && (
                      <tr id={`paidconsumed-${b.memberId}`} className="bg-[#161618]">
                        <td colSpan={4} className="p-3">
                          {audit.included.length === 0 ? (
                            <p className="font-mono-tech text-[11px] text-[#9B9BA3]">
                              No contributing expense line items for {b.displayName}.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {audit.included.map((item) => {
                                const expObj = expenseMap.get(item.expenseId);
                                const stopObj = expObj?.stop_id ? stopMap.get(expObj.stop_id) : null;
                                const isForeign =
                                  expObj &&
                                  expObj.original_currency.toUpperCase() !==
                                    trip.base_currency.toUpperCase();
                                return (
                                  <div
                                    key={item.expenseId}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#222225] px-3 py-2 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-display font-bold text-white">
                                          {item.title}
                                        </span>
                                        <span className="text-[#9B9BA3]">{item.date}</span>
                                        {stopObj && (
                                          <span className="rounded-full bg-[#2C2C30] px-2 py-0.5 text-[10px] text-[#BCEBF3]">
                                            {stopObj.name}
                                          </span>
                                        )}
                                        {item.overrideReason && (
                                          <span className="rounded-full bg-[#FCD866] px-2 py-0.5 text-[10px] font-bold text-[#141416]">
                                            Admin Override
                                          </span>
                                        )}
                                        {item.adjustmentDeltaMinor !== 0 && (
                                          <span className="rounded-full bg-[#7B7FF6] px-2 py-0.5 text-[10px] font-bold text-[#141416]">
                                            Adj {item.adjustmentDeltaMinor > 0 ? '+' : ''}
                                            {formatMinorToCurrency(
                                              item.adjustmentDeltaMinor,
                                              trip.base_currency
                                            )}
                                          </span>
                                        )}
                                      </div>
                                      <p className="mt-0.5 text-[#9B9BA3]">
                                        Paid by {item.paidByName} · Bill:{' '}
                                        {formatMinorToCurrency(item.totalMinor, trip.base_currency)}
                                        {isForeign && expObj
                                          ? ` (${formatMinorToCurrency(
                                              expObj.original_amount_minor,
                                              expObj.original_currency
                                            )})`
                                          : ''}
                                        {' · '}Share:{' '}
                                        {formatMinorToCurrency(
                                          item.effectiveShareMinor,
                                          trip.base_currency
                                        )}
                                      </p>
                                    </div>
                                    <span
                                      className={`font-bold tabular-nums ${
                                        item.netEffectMinor >= 0
                                          ? 'text-[#BCEBF3]'
                                          : 'text-[#FA6754]'
                                      }`}
                                    >
                                      {item.netEffectMinor >= 0 ? '+' : ''}
                                      {formatMinorToCurrency(
                                        item.netEffectMinor,
                                        trip.base_currency
                                      )}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Charts Grid with Accessible "Show as Table" Toggles */}
      {expenses.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Category Breakdown */}
          <div className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold uppercase tracking-[-0.02em]">
                CATEGORY BREAKDOWN
              </h3>
              <button
                type="button"
                onClick={() => toggleTableView('category')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] transition hover:bg-white hover:text-[#141416]"
              >
                <Table2 className="h-3.5 w-3.5" />
                {tableViews.category ? 'Show Chart' : 'Show as Table'}
              </button>
            </div>
            {tableViews.category ? (
              <table className="mt-3 w-full text-left font-mono-tech text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[#9B9BA3]">
                    <th className="py-2">Category</th>
                    <th className="py-2">Amount</th>
                    <th className="py-2">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {categoryData.map((c) => (
                    <tr key={c.category}>
                      <td className="py-2 font-semibold text-white">{c.label}</td>
                      <td className="py-2 tabular-nums">
                        {formatMinorToCurrency(c.amountMinor, trip.base_currency)}
                      </td>
                      <td className="py-2">{c.percentage}%</td>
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
                      {categoryData.map((entry, idx) => (
                        <Cell
                          key={entry.category}
                          fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141416',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: '14px',
                        color: '#FFFFFF',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', color: '#9B9BA3' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Day-wise Spending Trend */}
          <div className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold uppercase tracking-[-0.02em]">
                DAY-WISE SPENDING TREND
              </h3>
              <button
                type="button"
                onClick={() => toggleTableView('day')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] transition hover:bg-white hover:text-[#141416]"
              >
                <Table2 className="h-3.5 w-3.5" />
                {tableViews.day ? 'Show Chart' : 'Show as Table'}
              </button>
            </div>
            {tableViews.day ? (
              <table className="mt-3 w-full text-left font-mono-tech text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[#9B9BA3]">
                    <th className="py-2">Date</th>
                    <th className="py-2">Day Spend</th>
                    <th className="py-2">Cumulative</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {dayData.map((d) => (
                    <tr key={d.date}>
                      <td className="py-2 font-semibold text-white">{d.date}</td>
                      <td className="py-2 tabular-nums">
                        {formatMinorToCurrency(d.amountMinor, trip.base_currency)}
                      </td>
                      <td className="py-2 tabular-nums">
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
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#9B9BA3' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#9B9BA3' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141416',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: '14px',
                        color: '#FFFFFF',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="amountMajor"
                      name="Daily Spend"
                      stroke="#FA6754"
                      strokeWidth={2.5}
                      fill="#7B7FF6"
                      fillOpacity={0.45}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Paid vs Consumed Chart */}
          <div className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold uppercase tracking-[-0.02em]">
                PAID VS. CONSUMED COMPARISON
              </h3>
              <button
                type="button"
                onClick={() => toggleTableView('paid')}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] transition hover:bg-white hover:text-[#141416]"
              >
                <Table2 className="h-3.5 w-3.5" />
                {tableViews.paid ? 'Show Chart' : 'Show as Table'}
              </button>
            </div>
            {tableViews.paid ? (
              <table className="mt-3 w-full text-left font-mono-tech text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[#9B9BA3]">
                    <th className="py-2">Member</th>
                    <th className="py-2">Paid</th>
                    <th className="py-2">Consumed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {analysis.balances.map((b) => (
                    <tr key={b.memberId}>
                      <td className="py-2 font-semibold text-white">{b.displayName}</td>
                      <td className="py-2 tabular-nums">
                        {formatMinorToCurrency(b.expensePaidMinor, trip.base_currency)}
                      </td>
                      <td className="py-2 tabular-nums">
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
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#9B9BA3' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#9B9BA3' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141416',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: '14px',
                        color: '#FFFFFF',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', color: '#9B9BA3' }} />
                    <Bar dataKey="Paid" fill="#C6D3C9" radius={[8, 8, 0, 0]} />
                    <Bar dataKey="Consumed" fill="#FA6754" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Cost Per Stop Chart */}
          {stopData.length > 0 && (
            <div className="rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold uppercase tracking-[-0.02em]">
                  COST PER STOP
                </h3>
                <button
                  type="button"
                  onClick={() => toggleTableView('stop')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3 py-1.5 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] transition hover:bg-white hover:text-[#141416]"
                >
                  <Table2 className="h-3.5 w-3.5" />
                  {tableViews.stop ? 'Show Chart' : 'Show as Table'}
                </button>
              </div>
              {tableViews.stop ? (
                <table className="mt-3 w-full text-left font-mono-tech text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[#9B9BA3]">
                      <th className="py-2">Stop</th>
                      <th className="py-2">Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {stopData.map((s) => (
                      <tr key={s.stopId}>
                        <td className="py-2 font-semibold text-white">{s.stopName}</td>
                        <td className="py-2 tabular-nums">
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
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                      <XAxis dataKey="stopName" tick={{ fontSize: 11, fill: '#9B9BA3' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#9B9BA3' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#141416',
                          borderColor: 'rgba(255,255,255,0.12)',
                          borderRadius: '14px',
                          color: '#FFFFFF',
                        }}
                      />
                      <Bar
                        dataKey="amountMajor"
                        name="Stop Spend"
                        fill="#BCEBF3"
                        radius={[8, 8, 0, 0]}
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
