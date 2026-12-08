'use client';

import { AlertCircle, ChevronDown, ChevronUp, Sparkles, Wand2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { SaveExpensePayload } from '@/hooks/useTripData';
import { evaluateMemberEligibility } from '@/lib/finance/eligibility';
import {
  computeEqualSplits,
  computeWeightedSplits,
  formatMinorToCurrency,
  parseCurrencyToMinor,
  validateExactSplits,
} from '@/lib/finance/splitter';
import type {
  ExpenseCategory,
  OverrideReason,
  SplitType,
} from '@/lib/finance/types';
import type { Expense, ExpenseSplit, RouteStop, Trip, TripMember } from '@/types/trip';

interface ExpenseDrawerProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  isAdmin: boolean;
  defaultPayerId: string;
  editingExpense?: Expense | null;
  existingSplits?: ExpenseSplit[];
  onSave: (payload: SaveExpensePayload) => Promise<boolean>;
}

const CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'food', label: 'Food' },
  { value: 'stay', label: 'Stay' },
  { value: 'transport', label: 'Transport' },
  { value: 'activities', label: 'Activities' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'other', label: 'Other' },
];

export function ExpenseDrawer({
  open,
  onClose,
  trip,
  members,
  stops,
  isAdmin,
  defaultPayerId,
  editingExpense,
  existingSplits = [],
  onSave,
}: ExpenseDrawerProps) {
  const initialDate = (() => {
    if (editingExpense) return editingExpense.expense_date;
    const today = new Date().toISOString().slice(0, 10);
    return today >= trip.start_date && today <= trip.end_date ? today : trip.start_date;
  })();

  const initialExpenseSplits = editingExpense
    ? existingSplits.filter((s) => s.expense_id === editingExpense.id)
    : [];

  const [nlText, setNlText] = useState('');
  const [nlLoading, setNlLoading] = useState(false);

  const [title, setTitle] = useState(editingExpense?.title ?? '');
  const [amountInput, setAmountInput] = useState(
    editingExpense ? (editingExpense.original_amount_minor / 100).toFixed(2) : ''
  );
  const [currency, setCurrency] = useState(
    editingExpense?.original_currency ?? trip.base_currency
  );
  const [fxRate, setFxRate] = useState(editingExpense ? String(editingExpense.fx_rate) : '1');
  const [category, setCategory] = useState<ExpenseCategory>(editingExpense?.category ?? 'food');
  const [expenseDate, setExpenseDate] = useState(initialDate);
  const [stopId, setStopId] = useState<string>(editingExpense?.stop_id ?? '');
  const [paidBy, setPaidBy] = useState(
    editingExpense?.paid_by_member_id ?? (defaultPayerId || members[0]?.id || '')
  );
  const [splitType, setSplitType] = useState<SplitType>(
    editingExpense?.split_type ?? 'equal'
  );
  const [isFixedCost, setIsFixedCost] = useState(editingExpense?.is_fixed_cost ?? false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    if (editingExpense) {
      return new Set(initialExpenseSplits.map((s) => s.member_id));
    }
    const initElig = evaluateMemberEligibility(members, initialDate, false, trip.start_date);
    return new Set(initElig.filter((e) => e.eligible).map((e) => e.member.id));
  });

  const [exactInputs, setExactInputs] = useState<Map<string, string>>(() => {
    const map = new Map<string, string>();
    for (const s of initialExpenseSplits) {
      map.set(s.member_id, (s.share_minor / 100).toFixed(2));
    }
    return map;
  });

  const [weightInputs, setWeightInputs] = useState<Map<string, string>>(() => {
    const map = new Map<string, string>();
    for (const s of initialExpenseSplits) {
      map.set(s.member_id, '1');
    }
    return map;
  });

  const [showExcluded, setShowExcluded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const eligibilityList = useMemo(
    () => evaluateMemberEligibility(members, expenseDate, isFixedCost, trip.start_date),
    [members, expenseDate, isFixedCost, trip.start_date]
  );

  // Keyless Frankfurter FX lookup when currency differs from trip.base_currency
  useEffect(() => {
    if (!open) return;
    if (currency.toUpperCase() === trip.base_currency.toUpperCase()) return;
    let cancelled = false;
    fetch(
      `https://api.frankfurter.dev/v2/rate/${currency.toUpperCase()}/${trip.base_currency.toUpperCase()}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.rate) {
          setFxRate(String(data.rate));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, currency, trip.base_currency]);

  if (!open) return null;

  const effectiveFxRate =
    currency.toUpperCase() === trip.base_currency.toUpperCase() ? '1' : fxRate;

  const eligibleItems = eligibilityList.filter((item) => item.eligible);
  const excludedItems = eligibilityList.filter((item) => !item.eligible);

  // Compute deterministic base minor preview
  let originalMinor = 0;
  let baseMinor = 0;
  let amountValid = false;
  try {
    if (amountInput.trim()) {
      originalMinor = parseCurrencyToMinor(amountInput, currency);
      const parsedFx = Number(effectiveFxRate) || 1;
      baseMinor =
        currency.toUpperCase() === trip.base_currency.toUpperCase()
          ? originalMinor
          : Math.round(originalMinor * parsedFx);
      amountValid = baseMinor > 0;
    }
  } catch {
    amountValid = false;
  }

  // Compute deterministic split preview
  const seedKey = editingExpense?.id ?? `${title}-${expenseDate}-${baseMinor}`;
  let previewSplits = new Map<string, number>();
  let exactValidation = { valid: true, sumMinor: 0, deltaMinor: 0 };

  if (amountValid && selectedIds.size > 0) {
    const selectedArr = [...selectedIds];
    if (splitType === 'equal') {
      previewSplits = computeEqualSplits(baseMinor, selectedArr, seedKey);
    } else if (splitType === 'shares' || splitType === 'percentage') {
      const weights = selectedArr.map((id) => ({
        memberId: id,
        weight: Math.max(
          0,
          Number(weightInputs.get(id) ?? (splitType === 'shares' ? '1' : '0')) || 0
        ),
      }));
      const totalW = weights.reduce((acc, w) => acc + w.weight, 0);
      if (totalW > 0) {
        previewSplits = computeWeightedSplits(baseMinor, weights, seedKey);
      }
    } else {
      const exactArr = selectedArr.map((id) => {
        let minor = 0;
        try {
          const val = exactInputs.get(id) ?? '0';
          if (val.trim()) minor = parseCurrencyToMinor(val, trip.base_currency);
        } catch {
          minor = -1;
        }
        return { memberId: id, shareMinor: minor };
      });
      exactValidation = validateExactSplits(baseMinor, exactArr);
      for (const item of exactArr) {
        previewSplits.set(item.memberId, Math.max(0, item.shareMinor));
      }
    }
  }

  function applyEligibilityAutoSelect(nextDate: string, nextFixed: boolean) {
    if (editingExpense) return;
    const nextElig = evaluateMemberEligibility(members, nextDate, nextFixed, trip.start_date);
    setSelectedIds(new Set(nextElig.filter((e) => e.eligible).map((e) => e.member.id)));
  }

  async function handleNlDraft() {
    if (!nlText.trim()) return;
    setNlLoading(true);
    try {
      const res = await fetch('/api/ai/expense-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: nlText,
          memberNames: members.map((m) => m.display_name),
        }),
      });
      if (res.ok) {
        const draft = await res.json();
        if (draft.title) setTitle(draft.title);
        if (draft.amount) setAmountInput(draft.amount);
        if (draft.category) setCategory(draft.category);
        if (draft.payerHint) {
          const match = members.find(
            (m) => m.display_name.toLowerCase() === String(draft.payerHint).toLowerCase()
          );
          if (match) setPaidBy(match.id);
        }
      }
    } finally {
      setNlLoading(false);
    }
  }

  function toggleMember(memberId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!amountValid || baseMinor <= 0) {
      setFormError('Enter a valid positive expense amount.');
      return;
    }
    if (selectedIds.size === 0) {
      setFormError('Select at least one person to split this expense with.');
      return;
    }
    if (splitType === 'exact' && !exactValidation.valid) {
      setFormError(
        `Exact amounts must sum to ${formatMinorToCurrency(baseMinor, trip.base_currency)}.`
      );
      return;
    }
    if ((splitType === 'shares' || splitType === 'percentage') && previewSplits.size === 0) {
      setFormError('Enter positive shares/percentages for at least one selected participant.');
      return;
    }

    const overrideMap = new Map<string, OverrideReason | null>(
      eligibilityList.map((eItem) => [eItem.member.id, eItem.overrideReason])
    );

    const splitsPayload = [...selectedIds].map((memberId) => ({
      member_id: memberId,
      share_minor: previewSplits.get(memberId) ?? 0,
      override_reason: overrideMap.get(memberId) ?? null,
    }));

    setSaving(true);
    const ok = await onSave({
      expenseId: editingExpense?.id,
      expectedVersion: editingExpense?.version,
      stopId: stopId || null,
      title: title.trim(),
      category,
      expenseDate,
      paidByMemberId: paidBy,
      splitType,
      isFixedCost,
      amountMinor: baseMinor,
      originalCurrency: currency.toUpperCase(),
      originalAmountMinor: originalMinor,
      fxRate: Number(effectiveFxRate) || 1,
      splits: splitsPayload,
    });
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">
            {editingExpense ? 'Edit Expense' : 'Add Shared Expense'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Optional Quick NL Draft Assistant (strictly fills editable form) */}
        {!editingExpense && (
          <div className="mt-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
              <input
                type="text"
                value={nlText}
                onChange={(e) => setNlText(e.target.value)}
                placeholder='Quick draft: "Riya paid 2400 for Jaipur dinner"'
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none"
              />
              <button
                type="button"
                onClick={handleNlDraft}
                disabled={nlLoading || !nlText.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
              >
                <Wand2 className="h-3 w-3" />
                {nlLoading ? 'Parsing...' : 'Fill'}
              </button>
            </div>
          </div>
        )}

        {formError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-7">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Jaipur Dinner"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Amount</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="2400"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-indigo-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Curr</label>
              <select
                value={currency}
                onChange={(e) => {
                  const nextCurr = e.target.value;
                  setCurrency(nextCurr);
                  if (nextCurr.toUpperCase() === trip.base_currency.toUpperCase()) {
                    setFxRate('1');
                  }
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-sm outline-none"
              >
                <option value={trip.base_currency}>{trip.base_currency}</option>
                {['INR', 'USD', 'EUR', 'GBP', 'THB', 'AED', 'JPY']
                  .filter((c) => c !== trip.base_currency)
                  .map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {currency.toUpperCase() !== trip.base_currency.toUpperCase() && amountValid && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900">
              <span>
                FX Rate: 1 {currency} ={' '}
                <input
                  type="number"
                  step="0.0001"
                  value={effectiveFxRate}
                  onChange={(e) => setFxRate(e.target.value)}
                  className="w-20 rounded border border-sky-200 bg-white px-1.5 py-0.5 text-xs font-semibold"
                />{' '}
                {trip.base_currency}
              </span>
              <strong>
                Converted: {formatMinorToCurrency(baseMinor, trip.base_currency)}
              </strong>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Date</label>
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setExpenseDate(nextDate);
                  applyEligibilityAutoSelect(nextDate, isFixedCost);
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Paid By</label>
              <select
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Linked Stop (Optional)
              </label>
              <select
                value={stopId}
                onChange={(e) => setStopId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none"
              >
                <option value="">General / Trip-wide</option>
                {stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 self-end rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <input
                type="checkbox"
                checked={isFixedCost}
                onChange={(e) => {
                  const nextFixed = e.target.checked;
                  setIsFixedCost(nextFixed);
                  applyEligibilityAutoSelect(expenseDate, nextFixed);
                }}
                className="h-4 w-4 rounded accent-indigo-600"
              />
              <span>Inherent / Fixed Advance Cost (Hotel, Tickets)</span>
            </label>
          </div>

          {/* Split Type Selector */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">Split Type</label>
              {splitType === 'exact' && amountValid && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    exactValidation.valid
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {exactValidation.valid
                    ? 'Exact sum matched'
                    : exactValidation.deltaMinor > 0
                    ? `${formatMinorToCurrency(exactValidation.deltaMinor, trip.base_currency)} left`
                    : `${formatMinorToCurrency(-exactValidation.deltaMinor, trip.base_currency)} over`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1">
              {(
                [
                  { id: 'equal', label: 'Equal' },
                  { id: 'exact', label: 'Exact' },
                  { id: 'shares', label: 'Shares' },
                  { id: 'percentage', label: '%' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSplitType(t.id)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    splitType === t.id
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Eligible Participants */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">
                Split Among ({selectedIds.size} selected)
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(eligibleItems.map((e) => e.member.id)))}
                className="font-semibold text-indigo-600 hover:underline"
              >
                Select All Eligible
              </button>
            </div>

            <div className="space-y-1.5">
              {eligibleItems.map(({ member }) => {
                const checked = selectedIds.has(member.id);
                const share = previewSplits.get(member.id) ?? 0;
                return (
                  <div
                    key={member.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                      checked ? 'border-indigo-200 bg-indigo-50/40' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMember(member.id)}
                        className="h-4 w-4 rounded accent-indigo-600"
                      />
                      <span>{member.display_name}</span>
                    </label>

                    {checked && splitType === 'exact' && (
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={exactInputs.get(member.id) ?? ''}
                        onChange={(e) => {
                          const next = new Map(exactInputs);
                          next.set(member.id, e.target.value);
                          setExactInputs(next);
                        }}
                        placeholder="0.00"
                        className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-semibold outline-none"
                      />
                    )}

                    {checked && (splitType === 'shares' || splitType === 'percentage') && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="1"
                          min="0"
                          value={
                            weightInputs.get(member.id) ?? (splitType === 'shares' ? '1' : '25')
                          }
                          onChange={(e) => {
                            const next = new Map(weightInputs);
                            next.set(member.id, e.target.value);
                            setWeightInputs(next);
                          }}
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-semibold outline-none"
                        />
                        <span className="text-[11px] text-slate-500">
                          {splitType === 'shares' ? 'x' : '%'}
                        </span>
                      </div>
                    )}

                    {checked && amountValid && (
                      <span className="min-w-[70px] text-right font-mono text-xs font-semibold text-slate-700">
                        {formatMinorToCurrency(share, trip.base_currency)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Excluded Late Joiners / Early Leavers */}
            {excludedItems.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3">
                <button
                  type="button"
                  onClick={() => setShowExcluded((v) => !v)}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-amber-900"
                >
                  <span>
                    Excluded by trip dates ({excludedItems.length}){' '}
                    {isAdmin ? '• Admin override available' : ''}
                  </span>
                  {showExcluded ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                {showExcluded && (
                  <div className="mt-2.5 space-y-1.5">
                    {excludedItems.map(({ member, badgeText }) => {
                      const checked = selectedIds.has(member.id);
                      const share = previewSplits.get(member.id) ?? 0;
                      return (
                        <div
                          key={member.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2"
                        >
                          <label className="flex flex-1 items-center gap-2 text-xs font-medium text-slate-700">
                            <input
                              type="checkbox"
                              disabled={!isAdmin}
                              checked={checked}
                              onChange={() => toggleMember(member.id)}
                              className="h-4 w-4 rounded accent-amber-600 disabled:opacity-40"
                            />
                            <span>{member.display_name}</span>
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              {badgeText}
                            </span>
                          </label>

                          {checked && amountValid && (
                            <span className="font-mono text-xs font-semibold text-amber-900">
                              {formatMinorToCurrency(share, trip.base_currency)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    {!isAdmin && (
                      <p className="text-[11px] text-amber-800">
                        Only the Trip Admin can explicitly override date exclusions.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-2xl bg-indigo-600 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving
              ? 'Saving Expense...'
              : editingExpense
              ? 'Save Expense Changes'
              : 'Save Expense'}
          </button>
        </form>
      </div>
    </div>
  );
}
