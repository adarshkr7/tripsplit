'use client';

import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Edit3,
  Info,
  MessageSquare,
  Plus,
  Receipt,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ExpenseDrawer } from '@/components/ExpenseDrawer';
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
  onSaveExpense: (payload: SaveExpensePayload) => Promise<boolean>;
  onDeleteExpense: (expense: Expense) => Promise<void>;
  onAddComment: (expenseId: string, body: string) => Promise<boolean>;
  onDeleteComment: (commentId: string) => Promise<void>;
}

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
}: ExpensesTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stopFilter, setStopFilter] = useState<string>('all');
  const [auditMemberId, setAuditMemberId] = useState<string | null>(null);
  const [expandedHistoryExpenseId, setExpandedHistoryExpenseId] = useState<string | null>(null);
  const [openCommentsExpenseId, setOpenCommentsExpenseId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');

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

  // Selected timeline tick index (null = Final / latest tick)
  const [selectedTickIdx, setSelectedTickIdx] = useState<number | null>(null);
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

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const stopMap = new Map(stops.map((s) => [s.id, s]));

  const filteredExpenses = expenses.filter((e) => {
    if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
    if (stopFilter !== 'all' && (e.stop_id ?? '__none__') !== stopFilter) return false;
    return true;
  });

  const auditMember = auditMemberId ? memberMap.get(auditMemberId) : null;
  const auditSummary = auditMemberId
    ? computeMemberAuditBreakdown(
        auditMemberId,
        members,
        expenses,
        splits,
        adjustments,
        settlements,
        reconciliationEvents,
        trip.start_date
      )
    : null;

  const budgetPct =
    trip.budget_minor && trip.budget_minor > 0
      ? Math.min(100, Math.round((totalTripSpendMinor / trip.budget_minor) * 100))
      : null;

  return (
    <div className="space-y-5">
      {/* Balance Time Slider + Live Running Net Balances */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Live Running Balances
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tap any member to open &ldquo;Why do I owe this?&rdquo; audit • Slide across days to inspect history
            </p>
          </div>
          {trip.status === 'active' && (
            <button
              type="button"
              onClick={() => {
                setEditingExpense(null);
                setDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Add Expense
            </button>
          )}
        </div>

        {/* Effective Financial History Time Slider */}
        {timeline.length > 1 && (
          <div className="mt-3.5 rounded-2xl border border-indigo-100 bg-indigo-50/45 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/30">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-indigo-950 dark:text-indigo-200">
                <Clock className="h-3.5 w-3.5 text-indigo-600" />
                <span>
                  Balance Snapshot: {activeSnapshot?.label} ({activeSnapshot?.subLabel})
                </span>
                <span
                  title="Shows Effective Financial History: expenses dated on or before the selected day (with approved reconciliation adjustments) plus settlements paid by that date."
                  className="cursor-help text-indigo-500"
                >
                  <Info className="h-3.5 w-3.5" />
                </span>
              </div>

              <span className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300">
                Cumulative Spend:{' '}
                {formatMinorToCurrency(
                  activeSnapshot?.totalSpendMinor ?? totalTripSpendMinor,
                  trip.base_currency
                )}
              </span>
            </div>

            <input
              type="range"
              aria-label="Effective balance time slider"
              min={0}
              max={timeline.length - 1}
              step={1}
              value={activeTickIndex}
              onChange={(e) => setSelectedTickIdx(Number(e.target.value))}
              className="mt-2.5 h-2 w-full cursor-pointer accent-indigo-600"
            />

            <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
              <div className="flex flex-wrap gap-1">
                {timeline.map((tick) => {
                  const hasMilestone = tick.milestones.length > 0;
                  const active = tick.tickIndex === activeTickIndex;
                  return (
                    <button
                      key={tick.key}
                      type="button"
                      onClick={() => setSelectedTickIdx(tick.tickIndex)}
                      className={`rounded-full px-2 py-0.5 font-semibold transition ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : hasMilestone
                          ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          : 'bg-white/80 text-slate-600 hover:bg-white dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {tick.label}
                      {hasMilestone ? ` • ${tick.milestones.join(', ')}` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {displayedBalances.map((b) => {
            const positive = b.netMinor > 0;
            const negative = b.netMinor < 0;
            return (
              <button
                key={b.memberId}
                type="button"
                onClick={() => setAuditMemberId(b.memberId)}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-slate-700 dark:bg-slate-800/70"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    {b.displayName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Paid {formatMinorToCurrency(b.paidMinor, trip.base_currency)}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span
                    className={`font-mono text-sm font-bold ${
                      positive
                        ? 'text-emerald-600'
                        : negative
                        ? 'text-rose-600'
                        : 'text-slate-500'
                    }`}
                  >
                    {positive ? '+' : ''}
                    {formatMinorToCurrency(b.netMinor, trip.base_currency)}
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
              </button>
            );
          })}
        </div>

        {/* Optional Budget Burn Gauge */}
        {budgetPct !== null && trip.budget_minor && (
          <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Trip Budget Burn
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                {formatMinorToCurrency(totalTripSpendMinor, trip.base_currency)} /{' '}
                {formatMinorToCurrency(trip.budget_minor, trip.base_currency)} ({budgetPct}%)
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className={`h-full rounded-full transition-all ${
                  budgetPct >= 90 ? 'bg-rose-500' : budgetPct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${budgetPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Filters & Ledger */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Expense Ledger ({filteredExpenses.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">All Categories</option>
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>

            <select
              value={stopFilter}
              onChange={(e) => setStopFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">All Stops</option>
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
            <Receipt className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
              No expenses logged yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tap &ldquo;Add Expense&rdquo; to log stays, food, transport, or scan a receipt.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredExpenses.map((exp) => {
              const payer = memberMap.get(exp.paid_by_member_id);
              const expEffectiveMap = effectiveByExpense.get(exp.id);
              const effectiveRows = expEffectiveMap ? [...expEffectiveMap.values()] : [];
              const stop = exp.stop_id ? stopMap.get(exp.stop_id) : null;
              const hasOverride = effectiveRows.some((s) => s.overrideReason !== null);
              const hasAdjustment = effectiveRows.some((s) => s.adjustmentMinor !== 0);
              const expComments = comments.filter((c) => c.expense_id === exp.id);
              const commentsOpen = openCommentsExpenseId === exp.id;

              return (
                <div
                  key={exp.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {exp.title}
                        </h3>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {CATEGORY_LABELS[exp.category]}
                        </span>
                        {exp.is_fixed_cost && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Fixed Advance
                          </span>
                        )}
                        {hasOverride && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <ShieldAlert className="h-3 w-3" />
                            Admin Override
                          </span>
                        )}
                        {hasAdjustment && (
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                            Reconciled
                          </span>
                        )}
                      </div>

                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        Paid by{' '}
                        <strong className="text-slate-900 dark:text-slate-100">
                          {payer?.display_name ?? 'Member'}
                        </strong>{' '}
                        on {exp.expense_date}
                        {stop ? ` • ${stop.name}` : ''}
                      </p>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {effectiveRows
                          .filter((s) => s.effectiveMinor > 0)
                          .map((s) => {
                            const m = memberMap.get(s.memberId);
                            return (
                              <span
                                key={s.memberId}
                                className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                {m?.display_name ?? 'Member'}:{' '}
                                <span className="font-mono font-semibold">
                                  {formatMinorToCurrency(s.effectiveMinor, trip.base_currency)}
                                </span>
                              </span>
                            );
                          })}
                      </div>

                      {/* Comments Toggle */}
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenCommentsExpenseId(commentsOpen ? null : exp.id)
                          }
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <MessageSquare className="h-3 w-3" />
                          {expComments.length > 0
                            ? `${expComments.length} comment${expComments.length === 1 ? '' : 's'}`
                            : 'Add note / comment'}
                        </button>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="font-mono text-base font-extrabold text-slate-900 dark:text-slate-100">
                        {formatMinorToCurrency(exp.amount_minor, trip.base_currency)}
                      </p>
                      {exp.original_currency !== trip.base_currency && (
                        <p className="text-[11px] text-slate-500">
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
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                            title="Edit expense"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteExpense(exp)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900"
                            title="Delete expense"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Collapsible Expense Comments Thread */}
                  {commentsOpen && (
                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      {expComments.map((c) => {
                        const author = memberMap.get(c.member_id);
                        return (
                          <div
                            key={c.id}
                            className="flex items-start justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/70"
                          >
                            <div>
                              <span className="font-bold text-slate-800 dark:text-slate-100">
                                {author?.display_name ?? 'Member'}:{' '}
                              </span>
                              <span className="text-slate-700 dark:text-slate-300">{c.body}</span>
                            </div>
                            {(isAdmin || c.member_id === currentMemberId) && (
                              <button
                                type="button"
                                onClick={() => onDeleteComment(c.id)}
                                className="text-[10px] text-rose-500 hover:underline"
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
                          className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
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

      {drawerOpen && (
        <ExpenseDrawer
          key={editingExpense?.id ?? 'new'}
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          trip={trip}
          members={members}
          stops={stops}
          isAdmin={isAdmin}
          defaultPayerId={currentMemberId}
          editingExpense={editingExpense}
          existingSplits={splits}
          existingExpenses={expenses}
          onSave={onSaveExpense}
        />
      )}

      {/* "Why do I owe this?" Audit Drawer */}
      {auditMember && auditSummary && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:rounded-3xl sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Why does {auditMember.display_name} owe/get this?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Joined {auditMember.joined_at}
                  {auditMember.left_at ? ` • Left ${auditMember.left_at}` : ' • Active'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuditMemberId(null)}
                aria-label="Close audit drawer"
                className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Equation Summary Card */}
            <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs dark:border-indigo-900 dark:bg-indigo-950/40">
              <p className="font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
                Net Balance Equation
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div>
                  <span className="text-[10px] text-slate-500">Paid</span>
                  <p className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatMinorToCurrency(auditSummary.totalPaidMinor, trip.base_currency)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">− Consumed</span>
                  <p className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatMinorToCurrency(auditSummary.totalConsumedMinor, trip.base_currency)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">+ Settled</span>
                  <p className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatMinorToCurrency(
                      auditSummary.settlementsSentMinor - auditSummary.settlementsReceivedMinor,
                      trip.base_currency
                    )}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">= Net</span>
                  <p
                    className={`font-mono font-extrabold ${
                      auditSummary.netMinor >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {auditSummary.netMinor >= 0 ? '+' : ''}
                    {formatMinorToCurrency(auditSummary.netMinor, trip.base_currency)}
                  </p>
                </div>
              </div>
            </div>

            {/* Included Expenses */}
            <div className="mt-4 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Included Expenses ({auditSummary.included.length})
              </h4>
              {auditSummary.included.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">No included expenses yet.</p>
              ) : (
                auditSummary.included.map((r) => {
                  const historyOpen = expandedHistoryExpenseId === r.expenseId;
                  return (
                    <div
                      key={r.expenseId}
                      className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-slate-100">{r.title}</p>
                          <p className="text-slate-500">
                            {r.date} • Paid by {r.paidByName}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            Paid: {formatMinorToCurrency(r.paidByMeMinor, trip.base_currency)} | Share:{' '}
                            {formatMinorToCurrency(r.effectiveShareMinor, trip.base_currency)}
                            {r.adjustmentDeltaMinor !== 0 && (
                              <span className="ml-1 font-semibold text-sky-700 dark:text-sky-300">
                                (Orig {formatMinorToCurrency(r.originalShareMinor, trip.base_currency)}{' '}
                                {r.adjustmentDeltaMinor > 0 ? '+' : ''}
                                {formatMinorToCurrency(r.adjustmentDeltaMinor, trip.base_currency)})
                              </span>
                            )}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-sm font-bold ${
                            r.netEffectMinor >= 0 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {r.netEffectMinor >= 0 ? '+' : ''}
                          {formatMinorToCurrency(r.netEffectMinor, trip.base_currency)}
                        </span>
                      </div>

                      {r.reconciliationNotes.length > 0 && (
                        <div className="mt-2 border-t border-slate-200/70 pt-1.5 dark:border-slate-700">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryExpenseId(historyOpen ? null : r.expenseId)
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                          >
                            {historyOpen ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                            Recorded Adjustment History ({r.reconciliationNotes.length})
                          </button>
                          {historyOpen && (
                            <div className="mt-1 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                              {r.reconciliationNotes.map((n, idx) => (
                                <p key={idx}>
                                  • {new Date(n.createdAt).toLocaleString()}:{' '}
                                  {n.deltaMinor > 0 ? '+' : ''}
                                  {formatMinorToCurrency(n.deltaMinor, trip.base_currency)} (
                                  {n.reason})
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Not Charged / Excluded Expenses */}
            <div className="mt-5 space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Not Charged / Excluded ({auditSummary.excluded.length})
              </h4>
              {auditSummary.excluded.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No expenses were excluded for {auditMember.display_name}.
                </p>
              ) : (
                auditSummary.excluded.map((ex) => (
                  <div
                    key={ex.expenseId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/30"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-slate-100">{ex.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {ex.date} • Total {formatMinorToCurrency(ex.totalMinor, trip.base_currency)}
                      </p>
                    </div>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                      {ex.reasonLabel}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
