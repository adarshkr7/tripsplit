'use client';

import {
  ChevronRight,
  Edit3,
  Plus,
  Receipt,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { ExpenseDrawer } from '@/components/ExpenseDrawer';
import type { SaveExpensePayload } from '@/hooks/useTripData';
import {
  CATEGORY_LABELS,
  computeMemberAuditBreakdown,
} from '@/lib/finance/analytics';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { MemberBalance } from '@/lib/finance/types';
import type { Expense, ExpenseSplit, RouteStop, Trip, TripMember } from '@/types/trip';

interface ExpensesTabProps {
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  expenses: Expense[];
  splits: ExpenseSplit[];
  balances: MemberBalance[];
  totalTripSpendMinor: number;
  isAdmin: boolean;
  currentMemberId: string;
  onSaveExpense: (payload: SaveExpensePayload) => Promise<boolean>;
  onDeleteExpense: (expense: Expense) => Promise<void>;
}

export function ExpensesTab({
  trip,
  members,
  stops,
  expenses,
  splits,
  balances,
  totalTripSpendMinor,
  isAdmin,
  currentMemberId,
  onSaveExpense,
  onDeleteExpense,
}: ExpensesTabProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stopFilter, setStopFilter] = useState<string>('all');
  const [auditMemberId, setAuditMemberId] = useState<string | null>(null);

  const memberMap = new Map(members.map((m) => [m.id, m]));
  const stopMap = new Map(stops.map((s) => [s.id, s]));

  const filteredExpenses = expenses.filter((e) => {
    if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
    if (stopFilter !== 'all' && (e.stop_id ?? '__none__') !== stopFilter) return false;
    return true;
  });

  const auditMember = auditMemberId ? memberMap.get(auditMemberId) : null;
  const auditRows = auditMemberId
    ? computeMemberAuditBreakdown(auditMemberId, members, expenses, splits)
    : [];

  const budgetPct =
    trip.budget_minor && trip.budget_minor > 0
      ? Math.min(100, Math.round((totalTripSpendMinor / trip.budget_minor) * 100))
      : null;

  return (
    <div className="space-y-5">
      {/* Running Net Balances Strip */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Live Running Balances</h2>
            <p className="text-[11px] text-slate-500">
              Tap any member to inspect itemized paid vs. consumed audit trail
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

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {balances.map((b) => {
            const positive = b.netMinor > 0;
            const negative = b.netMinor < 0;
            return (
              <button
                key={b.memberId}
                type="button"
                onClick={() => setAuditMemberId(b.memberId)}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{b.displayName}</p>
                  <p className="text-[11px] text-slate-500">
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
          <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Trip Budget Burn</span>
              <span className="font-mono font-bold text-slate-900">
                {formatMinorToCurrency(totalTripSpendMinor, trip.base_currency)} /{' '}
                {formatMinorToCurrency(trip.budget_minor, trip.base_currency)} ({budgetPct}%)
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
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
          <h2 className="text-sm font-bold text-slate-900">
            Expense Ledger ({filteredExpenses.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none"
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
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none"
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
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <Receipt className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700">No expenses logged yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Tap &ldquo;Add Expense&rdquo; to log stays, food, transport, or fixed bookings.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredExpenses.map((exp) => {
              const payer = memberMap.get(exp.paid_by_member_id);
              const expSplits = splits.filter((s) => s.expense_id === exp.id);
              const stop = exp.stop_id ? stopMap.get(exp.stop_id) : null;
              const hasOverride = expSplits.some((s) => s.override_reason !== null);

              return (
                <div
                  key={exp.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-bold text-slate-900">{exp.title}</h3>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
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
                      </div>

                      <p className="mt-1 text-xs text-slate-600">
                        Paid by <strong className="text-slate-900">{payer?.display_name ?? 'Member'}</strong>{' '}
                        on {exp.expense_date}
                        {stop ? ` • ${stop.name}` : ''}
                      </p>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {expSplits.map((s) => {
                          const m = memberMap.get(s.member_id);
                          return (
                            <span
                              key={s.member_id}
                              className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                            >
                              {m?.display_name ?? 'Member'}:{' '}
                              <span className="font-mono font-semibold">
                                {formatMinorToCurrency(s.share_minor, trip.base_currency)}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="font-mono text-base font-extrabold text-slate-900">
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
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                            title="Edit expense"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteExpense(exp)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Delete expense"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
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
          onSave={onSaveExpense}
        />
      )}

      {/* Member Audit Breakdown Drawer */}
      {auditMember && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {auditMember.display_name}&rsquo;s Ledger Audit
                </h3>
                <p className="text-xs text-slate-500">
                  Joined {auditMember.joined_at}
                  {auditMember.left_at ? ` • Left ${auditMember.left_at}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuditMemberId(null)}
                className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {auditRows.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No expenses affect this member yet.
                </p>
              ) : (
                auditRows.map((r) => (
                  <div
                    key={r.expenseId}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900">{r.title}</p>
                      <p className="text-slate-500">
                        {r.date} • Paid by {r.paidByName}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Paid: {formatMinorToCurrency(r.paidByMeMinor, trip.base_currency)} | Share:{' '}
                        {formatMinorToCurrency(r.consumedByMeMinor, trip.base_currency)}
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
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
