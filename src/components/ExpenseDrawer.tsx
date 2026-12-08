'use client';

import {
  AlertCircle,
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  ListChecks,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { getAuthHeaders } from '@/lib/supabase/client';
import type { Expense, ExpenseSplit, RouteStop, Trip, TripMember } from '@/types/trip';

interface ScannedLineItem {
  id: string;
  name: string;
  amountMinor: number;
  assigneeIds: string[];
}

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
  existingExpenses?: Expense[];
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
  existingExpenses = [],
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

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [nlText, setNlText] = useState('');
  const [nlLoading, setNlLoading] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);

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

  // Itemized receipt splitter state
  const [itemizedMode, setItemizedMode] = useState(false);
  const [lineItems, setLineItems] = useState<ScannedLineItem[]>([]);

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

  // Non-blocking duplicate expense check (same amount & category logged in last 2 hours)
  const duplicateMatch = useMemoDuplicateCheck(
    editingExpense,
    existingExpenses,
    amountValid ? baseMinor : 0,
    category
  );

  if (!open) return null;

  // Compute deterministic split preview (including Itemized Receipt Mode with proportional tax/tip!)
  const seedKey = editingExpense?.id ?? `${title}-${expenseDate}-${baseMinor}`;
  let previewSplits = new Map<string, number>();
  let exactValidation = { valid: true, sumMinor: 0, deltaMinor: 0 };

  if (amountValid && itemizedMode && lineItems.length > 0) {
    // Deterministic per-item equal splits, then proportional tax/tip allocation via computeWeightedSplits
    const memberSubtotals = new Map<string, number>();
    for (const item of lineItems) {
      if (item.amountMinor <= 0 || item.assigneeIds.length === 0) continue;
      const itemMap = computeEqualSplits(item.amountMinor, item.assigneeIds, `${seedKey}-${item.id}`);
      for (const [mId, share] of itemMap.entries()) {
        memberSubtotals.set(mId, (memberSubtotals.get(mId) ?? 0) + share);
      }
    }
    const subtotalEntries = [...memberSubtotals.entries()].filter(([, amt]) => amt > 0);
    if (subtotalEntries.length > 0) {
      previewSplits = computeWeightedSplits(
        baseMinor,
        subtotalEntries.map(([memberId, weight]) => ({ memberId, weight })),
        `${seedKey}-itemized`
      );
    }
  } else if (amountValid && selectedIds.size > 0) {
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
    setScanNotice(null);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/ai/expense-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          text: nlText,
          tripId: trip.id,
          memberNames: members.map((m) => m.display_name),
        }),
      });
      const draft = await res.json();
      if (!res.ok) {
        setScanNotice(draft.error ?? 'Could not parse draft');
        return;
      }
      if (draft.title) setTitle(draft.title);
      if (draft.amount) setAmountInput(draft.amount);
      if (draft.category) setCategory(draft.category);
      if (draft.payerHint) {
        const match = members.find(
          (m) => m.display_name.toLowerCase() === String(draft.payerHint).toLowerCase()
        );
        if (match) setPaidBy(match.id);
      }
    } finally {
      setNlLoading(false);
    }
  }

  async function handleReceiptUpload(file: File) {
    setScanLoading(true);
    setScanNotice(null);
    setFormError(null);
    try {
      const authHeaders = await getAuthHeaders();
      const fd = new FormData();
      fd.append('tripId', trip.id);
      fd.append('file', file);

      const res = await fetch('/api/ai/scan-receipt', {
        method: 'POST',
        headers: { ...authHeaders },
        body: fd,
      });
      const data = await res.json();

      if (!res.ok) {
        setFormError(data.error ?? 'Receipt upload rejected.');
        return;
      }

      if (data.fallback) {
        setScanNotice(data.message ?? 'Receipt scanner unavailable; enter details manually.');
        return;
      }

      const r = data.receipt as {
        title: string;
        total: string;
        date: string | null;
        category: ExpenseCategory;
        lineItems: { name: string; amount: string }[];
      };
      if (r.title) setTitle(r.title);
      if (r.total) setAmountInput(r.total);
      if (r.category) setCategory(r.category);
      if (r.date) {
        setExpenseDate(r.date);
        applyEligibilityAutoSelect(r.date, isFixedCost);
      }

      const defaultAssignees = eligibleItems.map((e) => e.member.id);
      const parsedItems: ScannedLineItem[] = (r.lineItems ?? []).map((it, idx) => {
        let minor = 0;
        try {
          minor = parseCurrencyToMinor(it.amount, currency);
        } catch {
          minor = 0;
        }
        return {
          id: `item-${idx}`,
          name: it.name,
          amountMinor: minor,
          assigneeIds: defaultAssignees,
        };
      });

      if (parsedItems.length > 0) {
        setLineItems(parsedItems);
        setItemizedMode(true);
        setSplitType('exact');
        setScanNotice(`Extracted ${parsedItems.length} line items — tap names to assign items.`);
      } else {
        setScanNotice('Receipt total extracted cleanly!');
      }
    } catch {
      setFormError('Failed to scan receipt image.');
    } finally {
      setScanLoading(false);
    }
  }

  function toggleLineItemAssignee(itemId: string, memberId: string) {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const exists = item.assigneeIds.includes(memberId);
        return {
          ...item,
          assigneeIds: exists
            ? item.assigneeIds.filter((id) => id !== memberId)
            : [...item.assigneeIds, memberId],
        };
      })
    );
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

    const participantIds = itemizedMode
      ? [...previewSplits.keys()]
      : [...selectedIds];

    if (participantIds.length === 0) {
      setFormError(
        itemizedMode
          ? 'Assign at least one line item to a member.'
          : 'Select at least one person to split this expense with.'
      );
      return;
    }
    if (!itemizedMode && splitType === 'exact' && !exactValidation.valid) {
      setFormError(
        `Exact amounts must sum to ${formatMinorToCurrency(baseMinor, trip.base_currency)}.`
      );
      return;
    }
    if (
      !itemizedMode &&
      (splitType === 'shares' || splitType === 'percentage') &&
      previewSplits.size === 0
    ) {
      setFormError('Enter positive shares/percentages for at least one selected participant.');
      return;
    }

    const overrideMap = new Map<string, OverrideReason | null>(
      eligibilityList.map((eItem) => [eItem.member.id, eItem.overrideReason])
    );

    const splitsPayload = participantIds.map((memberId) => ({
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
      splitType: itemizedMode ? 'exact' : splitType,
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
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl dark:bg-slate-900 sm:rounded-3xl sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {editingExpense ? 'Edit Expense' : 'Add Shared Expense'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close expense drawer"
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Quick NL Draft + Scan Bill / Receipt */}
        {!editingExpense && (
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-2.5 dark:border-indigo-900 dark:bg-indigo-950/40">
              <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
              <input
                type="text"
                value={nlText}
                onChange={(e) => setNlText(e.target.value)}
                placeholder='Quick draft: "Riya paid 2400 for Jaipur dinner"'
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 outline-none dark:text-slate-100"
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

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleReceiptUpload(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={scanLoading}
                className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
              >
                <Camera className="h-3.5 w-3.5" />
                {scanLoading ? 'Scanning...' : 'Scan Bill / Receipt'}
              </button>
            </div>

            {scanNotice && (
              <p className="rounded-xl bg-sky-50 px-3 py-2 text-[11px] font-medium text-sky-900 dark:bg-sky-950 dark:text-sky-200">
                {scanNotice}
              </p>
            )}
          </div>
        )}

        {formError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {formError}
          </div>
        )}

        {duplicateMatch && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Possible duplicate: &ldquo;{duplicateMatch.title}&rdquo; (
              {formatMinorToCurrency(duplicateMatch.amount_minor, trip.base_currency)}) was logged recently.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* 3-Tap Mobile Priority Row: Amount -> Title -> Currency */}
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Amount ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="2400"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-bold outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="sm:col-span-6">
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Jaipur Dinner"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Curr
              </label>
              <select
                value={currency}
                onChange={(e) => {
                  const nextCurr = e.target.value;
                  setCurrency(nextCurr);
                  if (nextCurr.toUpperCase() === trip.base_currency.toUpperCase()) {
                    setFxRate('1');
                  }
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-sm outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Date
              </label>
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setExpenseDate(nextDate);
                  applyEligibilityAutoSelect(nextDate, isFixedCost);
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Paid By
              </label>
              <select
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Linked Stop (Optional)
              </label>
              <select
                value={stopId}
                onChange={(e) => setStopId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="">General / Trip-wide</option>
                {stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 self-end rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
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

          {/* Itemized Receipt Assignment Toggle */}
          {lineItems.length > 0 && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-900 dark:bg-indigo-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                  <ListChecks className="h-4 w-4 text-indigo-600" />
                  Assign Items to People ({lineItems.length})
                </span>
                <button
                  type="button"
                  onClick={() => setItemizedMode((v) => !v)}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  {itemizedMode ? 'Switch to Standard Split' : 'Assign Items'}
                </button>
              </div>

              {itemizedMode && (
                <div className="mt-2.5 space-y-2">
                  {lineItems.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <div className="flex items-center justify-between font-bold text-slate-900 dark:text-slate-100">
                        <span>{item.name}</span>
                        <span className="font-mono">
                          {formatMinorToCurrency(item.amountMinor, trip.base_currency)}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {eligibleItems.map(({ member }) => {
                          const assigned = item.assigneeIds.includes(member.id);
                          return (
                            <button
                              key={member.id}
                              type="button"
                              onClick={() => toggleLineItemAssignee(item.id, member.id)}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                assigned
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {member.display_name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  <p className="text-[11px] text-indigo-800 dark:text-indigo-300">
                    Any tax/tip difference between line items and total is allocated proportionally via deterministic zero-drift rounding.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Standard Split Type Selector */}
          {!itemizedMode && (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Split Type
                  </label>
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

                <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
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
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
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
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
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
                          checked
                            ? 'border-indigo-200 bg-indigo-50/40 dark:border-indigo-800 dark:bg-indigo-950/30'
                            : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800'
                        }`}
                      >
                        <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-100">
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
                            className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-semibold outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                          />
                        )}

                        {checked && (splitType === 'shares' || splitType === 'percentage') && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              step="1"
                              min="0"
                              value={
                                weightInputs.get(member.id) ??
                                (splitType === 'shares' ? '1' : '25')
                              }
                              onChange={(e) => {
                                const next = new Map(weightInputs);
                                next.set(member.id, e.target.value);
                                setWeightInputs(next);
                              }}
                              className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-semibold outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                            />
                            <span className="text-[11px] text-slate-500">
                              {splitType === 'shares' ? 'x' : '%'}
                            </span>
                          </div>
                        )}

                        {checked && amountValid && (
                          <span className="min-w-[70px] text-right font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {formatMinorToCurrency(share, trip.base_currency)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Excluded Late Joiners / Early Leavers */}
                {excludedItems.length > 0 && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900 dark:bg-amber-950/30">
                    <button
                      type="button"
                      onClick={() => setShowExcluded((v) => !v)}
                      className="flex w-full items-center justify-between text-left text-xs font-semibold text-amber-900 dark:text-amber-200"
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
                              className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2 dark:border-amber-900 dark:bg-slate-900"
                            >
                              <label className="flex flex-1 items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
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
                                <span className="font-mono text-xs font-semibold text-amber-900 dark:text-amber-200">
                                  {formatMinorToCurrency(share, trip.base_currency)}
                                </span>
                              )}
                            </div>
                          );
                        })}
                        {!isAdmin && (
                          <p className="text-[11px] text-amber-800 dark:text-amber-300">
                            Only the Trip Admin can explicitly override date exclusions.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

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

function useMemoDuplicateCheck(
  editingExpense: Expense | null | undefined,
  existingExpenses: Expense[],
  amountMinor: number,
  category: ExpenseCategory
): Expense | null {
  const [mountTime] = useState(() => Date.now());
  return useMemo(() => {
    if (editingExpense || amountMinor <= 0) return null;
    const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
    return (
      existingExpenses.find((e) => {
        if (e.amount_minor !== amountMinor || e.category !== category) return false;
        if (!e.created_at) return false;
        const createdMs = Date.parse(e.created_at);
        return Number.isFinite(createdMs) && Math.abs(mountTime - createdMs) <= TWO_HOURS_MS;
      }) ?? null
    );
  }, [editingExpense, existingExpenses, amountMinor, category, mountTime]);
}
