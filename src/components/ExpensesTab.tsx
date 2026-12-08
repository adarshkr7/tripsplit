'use client';

import {
  Edit3,
  MessageSquare,
  Plus,
  Receipt,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { BalanceTimeSlider } from '@/components/BalanceTimeSlider';
import { ExpenseDrawer } from '@/components/ExpenseDrawer';
import { ReceiptLedgerArt } from '@/components/illustrations/ReceiptLedgerArt';
import { MemberAuditDrawer } from '@/components/MemberAuditDrawer';
import type { SaveExpensePayload } from '@/hooks/useTripData';
import {
  CATEGORY_LABELS,
  computeEffectiveFinancialTimeline,
  computeMemberAuditBreakdown,
} from '@/lib/finance/analytics';
import { computeEffectiveSplits } from '@/lib/finance/reconciliation';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { MemberBalance } from '@/lib/finance/types';
import type {
  Expense,
  ExpenseComment,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  ReconciliationEvent,
  RouteStop,
  SettlementRecord,
  Trip,
  TripMember,
} from '@/types/trip';

export interface ExternalExpensePrefill {
  title?: string;
  amount?: string;
  category?: Expense['category'];
  payerId?: string | null;
  payerHint?: string | null;
  notice?: string | null;
  openScanner?: boolean;
}

interface ExpensesTabProps {
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  adjustments: ExpenseSplitAdjustment[];
  reconciliationEvents: ReconciliationEvent[];
  comments: ExpenseComment[];
  settlements: SettlementRecord[];
  balances: MemberBalance[];
  totalTripSpendMinor: number;
  isAdmin: boolean;
  currentMemberId: string;
  onSaveExpense: (
    payload: SaveExpensePayload
  ) => Promise<{
    ok: boolean;
    conflict: boolean;
    expenseId?: string;
    latest?: Record<string, unknown> | null;
  }>;
  onDeleteExpense: (expense: Expense) => Promise<void>;
  onAddComment: (expenseId: string, body: string) => Promise<boolean>;
  onDeleteComment: (commentId: string) => Promise<void>;
  externalOpenDrawer?: boolean;
  externalPrefill?: ExternalExpensePrefill | null;
  externalAuditMemberId?: string | null;
  onClearExternalControls?: () => void;
}

const CATEGORY_CARDS: Array<{
  key: Expense['category'];
  label: string;
  bg: string;
  text: string;
  subText: string;
  pill: string;
}> = [
  {
    key: 'stay',
    label: 'STAY & LODGING',
    bg: 'bg-[#FA6754]',
    text: 'text-[#141416]',
    subText: 'text-[#141416]',
    pill: 'bg-[#FF8675] text-[#141416]',
  },
  {
    key: 'food',
    label: 'FOOD & DINING',
    bg: 'bg-[#222225]',
    text: 'text-white',
    subText: 'text-[#A8A8B3]',
    pill: 'bg-[#2C2C30] text-white',
  },
  {
    key: 'transport',
    label: 'TRANSPORT',
    bg: 'bg-[#FCD866]',
    text: 'text-[#141416]',
    subText: 'text-[#141416]',
    pill: 'bg-[#141416] text-white',
  },
  {
    key: 'activities',
    label: 'ACTIVITIES & OTHER',
    bg: 'bg-[#BCEBF3]',
    text: 'text-[#141416]',
    subText: 'text-[#141416]',
    pill: 'bg-[#D7F4F9] text-[#141416]',
  },
];

export function ExpensesTab({
  trip,
  members,
  stops,
  expenses,
  splits,
  adjustments,
  reconciliationEvents,
  comments,
  settlements,
  balances,
  totalTripSpendMinor,
  isAdmin,
  currentMemberId,
  onSaveExpense,
  onDeleteExpense,
  onAddComment,
  onDeleteComment,
  externalOpenDrawer = false,
  externalPrefill = null,
  externalAuditMemberId = null,
  onClearExternalControls,
}: ExpensesTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stopFilter, setStopFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [auditMemberId, setAuditMemberId] = useState<string | null>(null);
  const [openCommentsExpenseId, setOpenCommentsExpenseId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [selectedTickIdx, setSelectedTickIdx] = useState<number | null>(null);

  const isDrawerOpen = drawerOpen || externalOpenDrawer;
  const effectiveAuditMemberId = auditMemberId ?? externalAuditMemberId;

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

  const activeTickIndex =
    selectedTickIdx !== null && selectedTickIdx < timeline.length
      ? selectedTickIdx
      : Math.max(0, timeline.length - 1);
  const activeSnapshot = timeline[activeTickIndex];
  const isFinalTick = activeTickIndex === timeline.length - 1;
  const displayedBalances = isFinalTick ? balances : activeSnapshot?.balances ?? balances;

  const effectiveByExpense = useMemo(
    () => computeEffectiveSplits(splits, adjustments),
    [splits, adjustments]
  );

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const stopMap = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);

  const categorySummary = useMemo(() => {
    const totals = new Map<string, { count: number; minor: number }>();
    for (const exp of expenses) {
      const key = exp.category === 'other' ? 'activities' : exp.category;
      const cur = totals.get(key) ?? { count: 0, minor: 0 };
      totals.set(key, { count: cur.count + 1, minor: cur.minor + exp.amount_minor });
    }
    return totals;
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenses.filter((e) => {
      if (categoryFilter !== 'all') {
        if (categoryFilter === 'activities') {
          if (e.category !== 'activities' && e.category !== 'other') return false;
        } else if (e.category !== categoryFilter) {
          return false;
        }
      }
      if (stopFilter !== 'all' && (e.stop_id ?? '__none__') !== stopFilter) return false;
      if (q) {
        const payer = memberMap.get(e.paid_by_member_id)?.display_name.toLowerCase() ?? '';
        const stopName = (e.stop_id ? stopMap.get(e.stop_id)?.name.toLowerCase() : '') ?? '';
        const matches =
          e.title.toLowerCase().includes(q) ||
          payer.includes(q) ||
          stopName.includes(q) ||
          CATEGORY_LABELS[e.category].toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [expenses, categoryFilter, stopFilter, searchQuery, memberMap, stopMap]);

  const auditMember = useMemo(
    () => (effectiveAuditMemberId ? memberMap.get(effectiveAuditMemberId) ?? null : null),
    [effectiveAuditMemberId, memberMap]
  );

  const auditSummary = useMemo(
    () =>
      effectiveAuditMemberId
        ? computeMemberAuditBreakdown(
            effectiveAuditMemberId,
            members,
            expenses,
            splits,
            adjustments,
            settlements,
            reconciliationEvents,
            trip.start_date
          )
        : null,
    [
      effectiveAuditMemberId,
      members,
      expenses,
      splits,
      adjustments,
      settlements,
      reconciliationEvents,
      trip.start_date,
    ]
  );

  const budgetPct =
    trip.budget_minor && trip.budget_minor > 0
      ? Math.min(100, Math.round((totalTripSpendMinor / trip.budget_minor) * 100))
      : null;

  return (
    <div className="space-y-4">
      {/* Top Row: Sage Hero + Stacked Categories Bento */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="min-w-0 rounded-[24px] bg-[#C6D3C9] p-4 text-[#141416] sm:rounded-[28px] sm:p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="font-display text-2xl font-bold uppercase tracking-[-0.02em] sm:text-3xl">
                EXPENSES
              </h2>
              <p className="font-mono-tech text-[11px] font-medium text-[#141416]">
                {expenses.length} integer-precision ledger entries
              </p>
            </div>

            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              <select
                aria-label="Filter expenses by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-full bg-white px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-[#141416] outline-none focus-visible:ring-2 focus-visible:ring-[#141416]"
              >
                <option value="all">all categories</option>
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label.toLowerCase()}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter expenses by route stop"
                value={stopFilter}
                onChange={(e) => setStopFilter(e.target.value)}
                className="rounded-full bg-white px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold text-[#141416] outline-none focus-visible:ring-2 focus-visible:ring-[#141416]"
              >
                <option value="all">all stops</option>
                {stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
            <div className="flex justify-center sm:col-span-5">
              <ReceiptLedgerArt className="h-32 w-auto sm:h-36" />
            </div>

            <div className="space-y-2.5 sm:col-span-7">
              <div className="rounded-[20px] bg-[#B1C0B5] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[#141416]">
                    TOTAL LOGGED SPEND
                  </span>
                  <span className="rounded-full bg-[#141416] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-white">
                    {trip.base_currency}
                  </span>
                </div>
                <p className="mt-1 font-display text-3xl font-bold tabular-nums tracking-[-0.02em]">
                  {formatMinorToCurrency(totalTripSpendMinor, trip.base_currency)}
                </p>
              </div>

              {budgetPct !== null && trip.budget_minor ? (
                <div className="rounded-[20px] bg-[#D7F4F9] p-3.5">
                  <div className="flex items-center justify-between font-mono-tech text-[11px]">
                    <span className="font-semibold">BUDGET BURN</span>
                    <span className="font-bold tabular-nums">
                      {budgetPct}% of {formatMinorToCurrency(trip.budget_minor, trip.base_currency)}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#141416]/15">
                    <div
                      className={`h-full rounded-full transition-all ${
                        budgetPct >= 90 ? 'bg-[#FA6754]' : 'bg-[#141416]'
                      }`}
                      style={{ width: `${budgetPct}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-[20px] bg-[#D7F4F9] px-3.5 py-2.5">
                  <span className="font-mono-tech text-xs font-medium">
                    Active Members: {members.filter((m) => !m.left_at).length}
                  </span>
                  {trip.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExpense(null);
                        setDrawerOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#FA6754] px-3.5 py-1.5 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141416]"
                    >
                      <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                      Add Expense
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Stacked Categories Folder Card */}
        <section className="min-w-0 rounded-[24px] bg-[#7B7FF6] p-4 text-[#141416] sm:rounded-[28px] sm:p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold uppercase tracking-[-0.02em]">
              CATEGORIES
            </h3>
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`rounded-full px-3 py-1 font-mono-tech text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141416] ${
                categoryFilter === 'all'
                  ? 'bg-white text-[#141416]'
                  : 'bg-[#161618] text-white hover:bg-[#222225]'
              }`}
            >
              all ({expenses.length})
            </button>
          </div>

          <div className="mt-3 space-y-2">
            {CATEGORY_CARDS.map((card, idx) => {
              const stat = categorySummary.get(card.key) ?? { count: 0, minor: 0 };
              const active = categoryFilter === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setCategoryFilter(active ? 'all' : card.key)}
                  className={`flex w-full items-center justify-between rounded-[20px] px-4 py-3 text-left transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141416] ${card.bg} ${card.text} ${
                    idx > 0 ? '-mt-1' : ''
                  } ${active ? 'ring-2 ring-white' : ''}`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xs font-bold uppercase tracking-wide">
                        {card.label}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono-tech text-[10px] font-semibold ${card.pill}`}
                      >
                        {stat.count} bills
                      </span>
                    </div>
                    <p className={`mt-0.5 font-mono-tech text-[11px] font-semibold ${card.subText}`}>
                      {formatMinorToCurrency(stat.minor, trip.base_currency)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-full ${
                      active ? 'bg-white text-[#141416]' : 'bg-[#141416] text-white'
                    }`}
                  >
                    &rarr;
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Extracted Balance Time Slider & Member Strip */}
      <BalanceTimeSlider
        currency={trip.base_currency}
        tripStatus={trip.status}
        timeline={timeline}
        activeTickIndex={activeTickIndex}
        displayedBalances={displayedBalances}
        totalTripSpendMinor={totalTripSpendMinor}
        onSelectTick={setSelectedTickIdx}
        onAddExpense={() => {
          setEditingExpense(null);
          setDrawerOpen(true);
        }}
        onOpenAudit={setAuditMemberId}
      />

      {/* Dark Lower Sheet Ledger */}
      <section className="rounded-[24px] border border-white/10 bg-[#161618] p-4 sm:rounded-[28px] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A8B3]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search expense by title, payer, or stop"
              aria-label="Search expenses"
              className="w-full rounded-full border border-white/10 bg-[#2C2C30] py-2.5 pl-11 pr-4 font-mono-tech text-xs text-white placeholder:text-[#A8A8B3] outline-none transition focus:border-[#BCEBF3] focus:ring-2 focus:ring-[#BCEBF3]/30"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono-tech text-xs text-[#A8A8B3]">
              {filteredExpenses.length} expenses shown
            </span>
            {trip.status === 'active' && (
              <button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setDrawerOpen(true);
                }}
                aria-label="Quick add expense"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FA6754] text-[#141416] transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
              >
                <Plus className="h-5 w-5 stroke-[2.5]" />
              </button>
            )}
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="mt-4 rounded-[24px] border border-white/10 bg-[#222225] p-8 text-center">
            <Receipt className="mx-auto h-8 w-8 text-[#A8A8B3]" />
            <p className="mt-2 font-display text-base font-bold uppercase text-white">
              NO EXPENSES MATCH FILTER
            </p>
            <p className="mt-1 font-mono-tech text-xs text-[#A8A8B3]">
              Tap &ldquo;Add Expense&rdquo; to log stays, food, transport, or scan a receipt.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {filteredExpenses.map((exp) => {
              const payer = memberMap.get(exp.paid_by_member_id);
              const expEffectiveMap = effectiveByExpense.get(exp.id);
              const effectiveRows = expEffectiveMap ? [...expEffectiveMap.values()] : [];
              const stop = exp.stop_id ? stopMap.get(exp.stop_id) : null;
              const hasOverride = effectiveRows.some((s) => s.overrideReason !== null);
              const hasAdjustment = effectiveRows.some((s) => s.adjustmentMinor !== 0);
              const expComments = comments.filter((c) => c.expense_id === exp.id);
              const commentsOpen = openCommentsExpenseId === exp.id;

              const catBadgeClass =
                exp.category === 'stay'
                  ? 'bg-[#FA6754] text-[#141416]'
                  : exp.category === 'transport'
                  ? 'bg-[#FCD866] text-[#141416]'
                  : exp.category === 'food'
                  ? 'bg-[#BCEBF3] text-[#141416]'
                  : 'bg-[#C6D3C9] text-[#141416]';

              return (
                <div
                  key={exp.id}
                  className="rounded-[24px] border border-white/10 bg-[#222225] p-4 transition hover:border-white/20"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-display text-base font-bold uppercase text-white">
                          {exp.title}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold uppercase ${catBadgeClass}`}
                        >
                          {CATEGORY_LABELS[exp.category]}
                        </span>
                        {exp.is_fixed_cost && (
                          <span className="rounded-full bg-[#161618] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#BCEBF3]">
                            Fixed Advance
                          </span>
                        )}
                        {hasOverride && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FCD866] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]">
                            <ShieldAlert className="h-3 w-3" />
                            Admin Override
                          </span>
                        )}
                        {hasAdjustment && (
                          <span className="rounded-full bg-[#BCEBF3] px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-[#141416]">
                            Reconciled
                          </span>
                        )}
                      </div>

                      <p className="mt-1 font-mono-tech text-xs text-[#A8A8B3]">
                        Paid by <strong className="text-white">{payer?.display_name ?? 'Member'}</strong> on{' '}
                        {exp.expense_date}
                        {stop ? ` (${stop.name})` : ''}
                      </p>

                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {effectiveRows
                          .filter((s) => s.effectiveMinor > 0)
                          .map((s) => {
                            const m = memberMap.get(s.memberId);
                            return (
                              <span
                                key={s.memberId}
                                className="rounded-full bg-[#2C2C30] px-2.5 py-1 font-mono-tech text-[11px] text-white"
                              >
                                {m?.display_name ?? 'Member'}:{' '}
                                <span className="font-bold text-[#BCEBF3]">
                                  {formatMinorToCurrency(s.effectiveMinor, trip.base_currency)}
                                </span>
                              </span>
                            );
                          })}
                      </div>

                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setOpenCommentsExpenseId(commentsOpen ? null : exp.id)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#2C2C30] px-3 py-1 font-mono-tech text-[11px] text-[#A8A8B3] transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
                        >
                          <MessageSquare className="h-3 w-3" />
                          {expComments.length > 0
                            ? `${expComments.length} comment${expComments.length === 1 ? '' : 's'}`
                            : 'Add note / comment'}
                        </button>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="font-display text-xl font-bold tabular-nums text-white">
                        {formatMinorToCurrency(exp.amount_minor, trip.base_currency)}
                      </p>
                      {exp.original_currency !== trip.base_currency && (
                        <p className="font-mono-tech text-[11px] text-[#A8A8B3]">
                          ({formatMinorToCurrency(exp.original_amount_minor, exp.original_currency)})
                        </p>
                      )}

                      {trip.status === 'active' && (
                        <div className="mt-2 flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingExpense(exp);
                              setDrawerOpen(true);
                            }}
                            title="Edit expense"
                            aria-label={`Edit details of ${exp.title}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-[#7B7FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteExpense(exp)}
                            title="Delete expense"
                            aria-label={`Delete ${exp.title}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#2C2C30] text-[#FA6754] transition hover:bg-[#FA6754] hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {commentsOpen && (
                    <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                      {expComments.map((c) => {
                        const author = memberMap.get(c.member_id);
                        return (
                          <div
                            key={c.id}
                            className="flex items-start justify-between gap-2 rounded-2xl bg-[#2C2C30] px-3.5 py-2 font-mono-tech text-xs"
                          >
                            <div>
                              <span className="font-bold text-[#BCEBF3]">
                                {author?.display_name ?? 'Member'}:{' '}
                              </span>
                              <span className="text-white">{c.body}</span>
                            </div>
                            {(isAdmin || c.member_id === currentMemberId) && (
                              <button
                                type="button"
                                onClick={() => onDeleteComment(c.id)}
                                className="text-[10px] font-semibold text-[#FA6754] hover:underline"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!commentDraft.trim()) return;
                          const ok = await onAddComment(exp.id, commentDraft);
                          if (ok) setCommentDraft('');
                        }}
                        className="flex gap-2"
                      >
                        <input
                          type="text"
                          maxLength={500}
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          placeholder="Add a bill note or question..."
                          className="flex-1 rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2 font-mono-tech text-xs text-white placeholder:text-[#A8A8B3] outline-none focus:border-[#BCEBF3]"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#FA6754] px-4 py-2 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90"
                        >
                          <Send className="h-3 w-3" />
                          Post
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {isDrawerOpen && (
        <ExpenseDrawer
          key={editingExpense?.id ?? (externalPrefill ? JSON.stringify(externalPrefill) : 'new')}
          open={isDrawerOpen}
          onClose={() => {
            setDrawerOpen(false);
            setEditingExpense(null);
            onClearExternalControls?.();
          }}
          trip={trip}
          members={members}
          stops={stops}
          isAdmin={isAdmin}
          defaultPayerId={currentMemberId}
          editingExpense={editingExpense}
          existingSplits={splits}
          existingExpenses={expenses}
          initialPrefill={externalPrefill}
          onSave={onSaveExpense}
        />
      )}

      <MemberAuditDrawer
        auditMember={auditMember}
        auditSummary={auditSummary}
        trip={trip}
        onClose={() => {
          setAuditMemberId(null);
          onClearExternalControls?.();
        }}
      />
    </div>
  );
}
