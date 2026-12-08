'use client';

import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ListChecks,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExternalExpensePrefill } from '@/components/ExpensesTab';
import { ReceiptScanPanel } from '@/components/ReceiptScanPanel';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { SaveExpensePayload } from '@/hooks/useTripData';
import { getLocalIsoDate } from '@/lib/date';
import { evaluateMemberEligibility } from '@/lib/finance/eligibility';
import { guessCategory } from '@/lib/finance/categoryGuess';
import {
  computeEqualSplits,
  computeWeightedSplits,
  formatMinorToCurrency,
  parseCurrencyToMinor,
  validateExactSplits,
} from '@/lib/finance/splitter';
import {
  convertExpenseToBase,
  convertToBaseMinor,
  getCurrencyDecimals,
  MICRO_SCALE,
  type FxSource,
} from '@/lib/finance/fx';
import {
  mergeExpenseVersions,
  type ConflictDecision,
  type ExpenseDraft,
  type ExpenseField,
  type FieldConflict,
} from '@/lib/finance/conflictMerge';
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

interface ExpenseLatestSnapshot {
  title: string;
  category: string;
  amount_minor: number;
  expense_date: string;
  split_type: string;
  is_fixed_cost: boolean;
  paid_by_member_id: string;
  stop_id: string | null;
  original_currency?: string;
  original_amount_minor?: number;
  fx_rate?: number;
  fx_rate_micros?: number;
  version: number;
  splits: Array<{ member_id: string; share_minor: number }>;
}

function inferStopForDate(dateIso: string, stops: RouteStop[], trip: Trip): string {
  if (stops.length === 0) return '';
  const dated = stops.find(
    (s) =>
      (s.arrival_at && s.arrival_at.slice(0, 10) <= dateIso) &&
      (!s.departure_at || s.departure_at.slice(0, 10) >= dateIso)
  );
  if (dated) return dated.id;
  if (dateIso <= trip.start_date) return stops[0].id;
  if (dateIso >= trip.end_date) return stops[stops.length - 1].id;
  const startMs = Date.parse(`${trip.start_date}T00:00:00Z`);
  const endMs = Date.parse(`${trip.end_date}T00:00:00Z`);
  const curMs = Date.parse(`${dateIso}T00:00:00Z`);
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs && Number.isFinite(curMs)) {
    const ratio = Math.max(0, Math.min(1, (curMs - startMs) / (endMs - startMs)));
    const idx = Math.min(stops.length - 1, Math.round(ratio * (stops.length - 1)));
    return stops[idx].id;
  }
  return '';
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
  initialPrefill?: ExternalExpensePrefill | null;
  onSave: (
    payload: SaveExpensePayload
  ) => Promise<{
    ok: boolean;
    conflict: boolean;
    expenseId?: string;
    latest?: Record<string, unknown> | null;
  }>;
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
  initialPrefill = null,
  onSave,
}: ExpenseDrawerProps) {
  const initialDate = (() => {
    if (editingExpense) return editingExpense.expense_date;
    const today = getLocalIsoDate();
    return today >= trip.start_date && today <= trip.end_date ? today : trip.start_date;
  })();

  const initialExpenseSplits = editingExpense
    ? existingSplits.filter((s) => s.expense_id === editingExpense.id)
    : [];

  const matchedPrefillPayer =
    (initialPrefill?.payerId && members.some((m) => m.id === initialPrefill.payerId)
      ? initialPrefill.payerId
      : undefined) ??
    (initialPrefill?.payerHint
      ? members.find(
          (m) => m.display_name.toLowerCase() === initialPrefill.payerHint!.toLowerCase()
        )?.id
      : undefined);

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(open, dialogRef, onClose);

  const [nlText, setNlText] = useState('');
  const [nlLoading, setNlLoading] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(
    initialPrefill?.notice ??
      (initialPrefill?.openScanner
        ? 'Tap "Scan Bill / Receipt" below to upload a receipt photo for automatic line-item extraction.'
        : null)
  );

  const [title, setTitle] = useState(editingExpense?.title ?? initialPrefill?.title ?? '');
  const initialCurr = editingExpense?.original_currency ?? trip.base_currency;
  const initialDecimals = getCurrencyDecimals(initialCurr);
  const [amountInput, setAmountInput] = useState(
    editingExpense
      ? (editingExpense.original_amount_minor / 10 ** initialDecimals).toFixed(initialDecimals)
      : initialPrefill?.amount ?? ''
  );
  const [currency, setCurrency] = useState(initialCurr);
  const [rateMicros, setRateMicros] = useState(
    editingExpense
      ? editingExpense.fx_rate_micros ?? Math.round(Number(editingExpense.fx_rate) * MICRO_SCALE)
      : MICRO_SCALE
  );
  const [fxSource, setFxSource] = useState<FxSource>(editingExpense ? 'manual' : 'fallback');
  const [category, setCategory] = useState<ExpenseCategory>(
    editingExpense?.category ?? initialPrefill?.category ?? 'food'
  );
  const [expenseDate, setExpenseDate] = useState(initialDate);
  const [stopId, setStopId] = useState<string>(
    editingExpense ? editingExpense.stop_id ?? '' : inferStopForDate(initialDate, stops, trip)
  );
  const [paidBy, setPaidBy] = useState(
    editingExpense?.paid_by_member_id ??
      matchedPrefillPayer ??
      (defaultPayerId || members[0]?.id || '')
  );
  const [splitType, setSplitType] = useState<SplitType>(
    editingExpense?.split_type ?? 'equal'
  );
  const [isFixedCost, setIsFixedCost] = useState(editingExpense?.is_fixed_cost ?? false);

  // When the user manually picks a category pill, auto-guess stops for this
  // session (zero-LLM, zero-network feature 6).
  const manualCategoryPicked = useRef(!!editingExpense);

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

  const [itemizedMode, setItemizedMode] = useState(false);
  const [lineItems, setLineItems] = useState<ScannedLineItem[]>([]);

  const [showExcluded, setShowExcluded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Capture initial base snapshot when editing so 3-way merge accurately detects disjoint vs conflicting edits.
  const [baseDraft] = useState<ExpenseDraft | null>(() =>
    editingExpense
      ? {
          title: editingExpense.title,
          category: editingExpense.category,
          amount_minor: editingExpense.amount_minor,
          expense_date: editingExpense.expense_date,
          split_type: editingExpense.split_type,
          is_fixed_cost: editingExpense.is_fixed_cost,
          paid_by_member_id: editingExpense.paid_by_member_id,
          stop_id: editingExpense.stop_id,
          splits: initialExpenseSplits.map((s) => ({
            member_id: s.member_id,
            share_minor: s.share_minor,
          })),
        }
      : null
  );

  // Feature 2: Three-way field-level conflict resolution.
  const [conflictOpen, setConflictOpen] = useState(false);
  const [conflict, setConflict] = useState<{
    base: ExpenseDraft;
    local: ExpenseDraft;
    remote: ExpenseDraft & { version: number };
    conflicts: FieldConflict[];
    decisions: Partial<Record<ExpenseField, ConflictDecision>>;
  } | null>(null);

  const joinedAtByMember = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      if (m.joined_at_ts) map.set(m.id, m.joined_at_ts);
    }
    return map;
  }, [members]);

  const eligibilityList = useMemo(
    () =>
      evaluateMemberEligibility(members, expenseDate, isFixedCost, trip.start_date, {
        expenseCreatedAt: editingExpense?.created_at,
        joinedAtByMember,
      }),
    [members, expenseDate, isFixedCost, trip.start_date, editingExpense?.created_at, joinedAtByMember]
  );

  const eligibleItems = eligibilityList.filter((item) => item.eligible);
  const excludedItems = eligibilityList.filter((item) => !item.eligible);

  // Feature 11: Quick Split Presets (2-tap mobile logging).
  // Trip-saved participant subsets like "Cab #1" / "Non-Veg", plus "All Active".
  const [quickPresets, setQuickPresets] = useState<Map<string, string[]>>(() => {
    const m = new Map<string, string[]>();
    m.set('All Active', eligibleItems.map((e) => e.member.id));
    return m;
  });
  const [newPresetName, setNewPresetName] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      if (currency.toUpperCase() === trip.base_currency.toUpperCase()) {
        if (!cancelled) {
          setRateMicros(MICRO_SCALE);
          setFxSource('fallback');
        }
        return;
      }
      if (editingExpense && editingExpense.original_currency.toUpperCase() === currency.toUpperCase()) {
        if (!cancelled) setFxSource('manual');
        return;
      }
      try {
        const result = await convertExpenseToBase({
          originalAmountMinor: 10 ** getCurrencyDecimals(currency),
          originalCurrency: currency,
          baseCurrency: trip.base_currency,
        });
        if (!cancelled) {
          setRateMicros(result.fxRateMicros);
          setFxSource(result.source);
        }
      } catch {
        if (!cancelled) {
          setRateMicros(MICRO_SCALE);
          setFxSource('fallback');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, currency, trip.base_currency, editingExpense]);

  const effectiveFxRate =
    currency.toUpperCase() === trip.base_currency.toUpperCase()
      ? '1'
      : (rateMicros / MICRO_SCALE).toFixed(4);

  let originalMinor = 0;
  let baseMinor = 0;
  let amountValid = false;
  try {
    if (amountInput.trim()) {
      originalMinor = parseCurrencyToMinor(amountInput, currency);
      baseMinor = convertToBaseMinor(originalMinor, rateMicros);
      amountValid = baseMinor > 0;
    }
  } catch {
    amountValid = false;
  }

  const duplicateMatch = useMemoDuplicateCheck(
    editingExpense,
    existingExpenses,
    amountValid ? baseMinor : 0,
    category
  );

  if (!open) return null;

  const seedKey = editingExpense?.id ?? `${title}-${expenseDate}-${baseMinor}`;
  let previewSplits = new Map<string, number>();
  let exactValidation = { valid: true, sumMinor: 0, deltaMinor: 0 };

  if (amountValid && itemizedMode && lineItems.length > 0) {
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

  function applyPreset(memberIds: string[]) {
    setSelectedIds(new Set(memberIds));
  }

  function saveCurrentAsPreset() {
    const name = newPresetName.trim();
    if (!name) return;
    setQuickPresets((prev) => {
      const next = new Map(prev);
      next.set(name, [...selectedIds]);
      return next;
    });
    setNewPresetName('');
  }

  function deletePreset(name: string) {
    setQuickPresets((prev) => {
      const next = new Map(prev);
      next.delete(name);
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

    const participantIds = itemizedMode ? [...previewSplits.keys()] : [...selectedIds];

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
    const result = await onSave({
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
      fxRate: rateMicros / MICRO_SCALE,
      fxRateMicros: rateMicros,
      splits: splitsPayload,
    });
    setSaving(false);
    if (result.ok) {
      onClose();
      return;
    }
    if (result.conflict && result.latest) {
      const latest = result.latest as unknown as ExpenseLatestSnapshot;
      const remote: ExpenseDraft & { version: number } = {
        title: latest.title,
        category: latest.category,
        amount_minor: latest.amount_minor,
        expense_date: latest.expense_date,
        split_type: latest.split_type,
        is_fixed_cost: latest.is_fixed_cost,
        paid_by_member_id: latest.paid_by_member_id,
        stop_id: latest.stop_id,
        splits: (latest.splits ?? []).map((s) => ({
          member_id: s.member_id,
          share_minor: s.share_minor,
        })),
        version: latest.version,
      };
      const local: ExpenseDraft = {
        title: title.trim(),
        category,
        amount_minor: baseMinor,
        expense_date: expenseDate,
        split_type: itemizedMode ? 'exact' : splitType,
        is_fixed_cost: isFixedCost,
        paid_by_member_id: paidBy,
        stop_id: stopId || null,
        splits: splitsPayload.map((s) => ({
          member_id: s.member_id,
          share_minor: s.share_minor,
        })),
      };
      const base: ExpenseDraft = baseDraft ?? remote;
      const mergeResult = mergeExpenseVersions({ base, local, remote });
      if (mergeResult.clean) {
        setSaving(true);
        const autoRes = await onSave({
          expenseId: editingExpense?.id,
          expectedVersion: remote.version,
          stopId: mergeResult.merged.stop_id ?? null,
          title: mergeResult.merged.title,
          category: mergeResult.merged.category as ExpenseCategory,
          expenseDate: mergeResult.merged.expense_date,
          paidByMemberId: mergeResult.merged.paid_by_member_id,
          splitType: mergeResult.merged.split_type as SplitType,
          isFixedCost: mergeResult.merged.is_fixed_cost,
          amountMinor: mergeResult.merged.amount_minor,
          originalCurrency: currency.toUpperCase(),
          originalAmountMinor:
            mergeResult.merged.amount_minor === baseMinor
              ? originalMinor
              : mergeResult.merged.amount_minor,
          fxRate: rateMicros / MICRO_SCALE,
          fxRateMicros: rateMicros,
          splits: mergeResult.merged.splits.map((s) => ({
            member_id: s.member_id,
            share_minor: s.share_minor,
            override_reason: overrideMap.get(s.member_id) ?? null,
          })),
        });
        setSaving(false);
        if (autoRes.ok) {
          onClose();
          return;
        }
      }
      setConflict({ base, local, remote, conflicts: mergeResult.conflicts, decisions: {} });
      setConflictOpen(true);
    }
  }

  async function retryConflict() {
    if (!conflict) return;
    const { merged, clean } = mergeExpenseVersions({
      base: conflict.base,
      local: conflict.local,
      remote: conflict.remote,
      decisions: conflict.decisions as Record<ExpenseField, ConflictDecision>,
    });
    if (!clean) {
      setFormError('Please resolve all conflicting fields before retrying.');
      return;
    }
    setSaving(true);
    const result = await onSave({
      expenseId: editingExpense?.id,
      expectedVersion: conflict.remote.version,
      stopId: merged.stop_id ?? null,
      title: merged.title,
      category: merged.category as ExpenseCategory,
      expenseDate: merged.expense_date,
      paidByMemberId: merged.paid_by_member_id,
      splitType: merged.split_type as SplitType,
      isFixedCost: merged.is_fixed_cost,
      amountMinor: merged.amount_minor,
      originalCurrency: currency.toUpperCase(),
      originalAmountMinor:
        merged.amount_minor === baseMinor ? originalMinor : merged.amount_minor,
      fxRate: rateMicros / MICRO_SCALE,
      fxRateMicros: rateMicros,
      splits: merged.splits.map((s) => ({
        member_id: s.member_id,
        share_minor: s.share_minor,
        override_reason: null,
      })),
    });
    setSaving(false);
    if (result.ok) {
      setConflict(null);
      setConflictOpen(false);
      onClose();
    } else if (result.conflict && result.latest) {
      const latest = result.latest as unknown as ExpenseLatestSnapshot;
      const nextRemote: ExpenseDraft & { version: number } = {
        title: latest.title,
        category: latest.category,
        amount_minor: latest.amount_minor,
        expense_date: latest.expense_date,
        split_type: latest.split_type,
        is_fixed_cost: latest.is_fixed_cost,
        paid_by_member_id: latest.paid_by_member_id,
        stop_id: latest.stop_id,
        splits: (latest.splits ?? []).map((s) => ({
          member_id: s.member_id,
          share_minor: s.share_minor,
        })),
        version: latest.version,
      };
      const nextMerge = mergeExpenseVersions({
        base: conflict.base,
        local: merged,
        remote: nextRemote,
      });
      setConflict({
        base: conflict.base,
        local: merged,
        remote: nextRemote,
        conflicts: nextMerge.conflicts,
        decisions: {},
      });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/80 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingExpense ? 'Edit Expense' : 'Add Shared Expense'}
    >
      <div
        ref={dialogRef}
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-white/10 bg-[#222225] p-5 pb-0 text-white sm:rounded-[28px] sm:p-6 sm:pb-6"
      >
        <div
          className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/20 sm:hidden"
          aria-hidden="true"
        />
        <div className="flex items-center justify-between gap-3">
          <div>
            <span className="inline-flex rounded-full bg-[#FA6754] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
              ZERO-DRIFT INTEGER SPLIT
            </span>
            <h2 className="mt-1.5 font-display text-xl font-bold uppercase tracking-[-0.02em] text-white">
              {editingExpense ? 'EDIT EXPENSE' : 'ADD SHARED EXPENSE'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close expense drawer"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-white hover:text-[#141416] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick NL Draft + Scan Bill / Receipt */}
        {!editingExpense && (
          <ReceiptScanPanel
            nlText={nlText}
            nlLoading={nlLoading}
            scanLoading={scanLoading}
            scanNotice={scanNotice}
            highlightScanner={Boolean(initialPrefill?.openScanner)}
            onNlTextChange={setNlText}
            onRunNlDraft={handleNlDraft}
            onUploadReceipt={(file) => void handleReceiptUpload(file)}
          />
        )}

        {formError && (
          <div
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-2xl bg-[#FA6754] px-3.5 py-2.5 font-mono-tech text-xs font-semibold text-[#141416]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            {formError}
          </div>
        )}

        {duplicateMatch && (
          <div className="mt-3 flex items-center gap-2 rounded-2xl bg-[#FCD866] px-3.5 py-2.5 font-mono-tech text-xs font-semibold text-[#141416]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Possible duplicate: &ldquo;{duplicateMatch.title}&rdquo; (
              {formatMinorToCurrency(duplicateMatch.amount_minor, trip.base_currency)}) was logged
              recently.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label htmlFor="exp-amount" className="mb-1 block font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                Amount ({currency})
              </label>
              <input
                id="exp-amount"
                aria-label={`Amount (${currency})`}
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="2400"
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3.5 py-2.5 font-display text-base font-bold text-white outline-none focus:border-[#BCEBF3]"
              />
            </div>

            <div className="sm:col-span-6">
              <label htmlFor="exp-title" className="mb-1 block font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                Title
              </label>
              <input
                id="exp-title"
                aria-label="Expense title"
                type="text"
                required
                value={title}
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  setTitle(nextTitle);
                  // Feature 6: zero-LLM category auto-guess as the user types,
                  // stops immediately once the user manually picks a category pill.
                  if (!manualCategoryPicked.current && nextTitle.trim()) {
                    const guessed = guessCategory(nextTitle);
                    if (guessed) setCategory(guessed);
                  }
                }}
                placeholder="e.g., Jaipur Dinner"
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3.5 py-2.5 font-mono-tech text-sm text-white placeholder:text-[#9B9BA3] outline-none focus:border-[#BCEBF3]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="exp-curr" className="mb-1 block font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                Curr
              </label>
              <select
                id="exp-curr"
                aria-label="Expense currency"
                value={currency}
                onChange={(e) => {
                  const nextCurr = e.target.value;
                  setCurrency(nextCurr);
                  if (nextCurr.toUpperCase() === trip.base_currency.toUpperCase()) {
                    setRateMicros(MICRO_SCALE);
                  }
                }}
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-2 py-2.5 font-mono-tech text-sm text-white outline-none"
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#BCEBF3] px-3.5 py-2.5 font-mono-tech text-xs text-[#141416]">
              <span className="flex flex-wrap items-center gap-1.5">
                FX Rate: 1 {currency} ={' '}
                <input
                  type="number"
                  step="0.000001"
                  value={effectiveFxRate}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) {
                      setRateMicros(Math.round(v * MICRO_SCALE));
                      setFxSource('manual');
                    }
                  }}
                  aria-label="Manual FX rate"
                  className="w-24 rounded-lg bg-white px-2 py-0.5 text-xs font-bold text-[#141416]"
                />{' '}
                {trip.base_currency}
                <span className="rounded-full bg-[#141416] px-2 py-0.5 text-[10px] font-bold text-white">
                  {fxSource === 'frankfurter'
                    ? 'Frankfurter live'
                    : fxSource === 'manual'
                    ? 'Manual locked'
                    : 'Offline 1:1'}
                </span>
              </span>
              <strong>Converted: {formatMinorToCurrency(baseMinor, trip.base_currency)}</strong>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="exp-category" className="mb-1 block font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                Category
              </label>
              <select
                id="exp-category"
                aria-label="Expense category"
                value={category}
                onChange={(e) => {
                  manualCategoryPicked.current = true;
                  setCategory(e.target.value as ExpenseCategory);
                }}
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2.5 font-mono-tech text-xs text-white outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-date" className="mb-1 block font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                Date
              </label>
              <input
                id="exp-date"
                aria-label="Expense date"
                type="date"
                required
                value={expenseDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setExpenseDate(nextDate);
                  applyEligibilityAutoSelect(nextDate, isFixedCost);
                }}
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2.5 font-mono-tech text-xs text-white outline-none"
              />
            </div>

            <div>
              <label htmlFor="exp-paidby" className="mb-1 block font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                Paid By
              </label>
              <select
                id="exp-paidby"
                aria-label="Paid by member"
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2.5 font-mono-tech text-xs text-white outline-none"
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
              <label htmlFor="exp-stop" className="mb-1 block font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                Linked Stop (Optional)
              </label>
              <select
                id="exp-stop"
                aria-label="Linked route stop"
                value={stopId}
                onChange={(e) => setStopId(e.target.value)}
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2.5 font-mono-tech text-xs text-white outline-none"
              >
                <option value="">General / Trip-wide</option>
                {stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 self-end rounded-2xl border border-white/10 bg-[#2C2C30] px-3.5 py-2.5 font-mono-tech text-xs text-white">
              <input
                type="checkbox"
                checked={isFixedCost}
                onChange={(e) => {
                  const nextFixed = e.target.checked;
                  setIsFixedCost(nextFixed);
                  applyEligibilityAutoSelect(expenseDate, nextFixed);
                }}
                className="h-4 w-4 rounded accent-[#FA6754]"
              />
              <span>Fixed Advance Cost (Hotel, Tickets)</span>
            </label>
          </div>

          {lineItems.length > 0 && (
            <div className="rounded-[22px] bg-[#7B7FF6] p-3.5 text-[#141416]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-display text-xs font-bold uppercase">
                  <ListChecks className="h-4 w-4" />
                  Assign Items to People ({lineItems.length})
                </span>
                <button
                  type="button"
                  onClick={() => setItemizedMode((v) => !v)}
                  className="rounded-full bg-white px-3 py-1 font-display text-[11px] font-bold uppercase text-[#141416]"
                >
                  {itemizedMode ? 'Standard Split' : 'Assign Items'}
                </button>
              </div>

              {itemizedMode && (
                <div className="mt-3 space-y-2">
                  {lineItems.map((item) => (
                    <div key={item.id} className="rounded-2xl bg-[#222225] p-3 text-xs">
                      <div className="flex items-center justify-between font-bold text-white">
                        <span>{item.name}</span>
                        <span className="font-mono-tech text-[#BCEBF3]">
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
                              className={`rounded-full px-2.5 py-0.5 font-mono-tech text-[11px] font-semibold transition ${
                                assigned
                                  ? 'bg-[#FA6754] text-[#141416]'
                                  : 'bg-[#2C2C30] text-[#9B9BA3] hover:text-white'
                              }`}
                            >
                              {member.display_name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  <p className="font-mono-tech text-[11px] text-white/85">
                    Any tax/tip difference between line items and total is allocated proportionally
                    via deterministic zero-drift rounding.
                  </p>
                </div>
              )}
            </div>
          )}

          {!itemizedMode && (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="font-mono-tech text-[11px] font-medium uppercase text-[#9B9BA3]">
                    Split Type
                  </label>
                  {splitType === 'exact' && amountValid && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono-tech text-[11px] font-semibold ${
                        exactValidation.valid
                          ? 'bg-[#C6D3C9] text-[#141416]'
                          : 'bg-[#FCD866] text-[#141416]'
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

                <div className="grid grid-cols-4 gap-1.5 rounded-full bg-[#2C2C30] p-1">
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
                      className={`rounded-full py-1.5 font-display text-xs font-bold uppercase transition ${
                        splitType === t.id
                          ? 'bg-[#BCEBF3] text-[#141416]'
                          : 'text-[#9B9BA3] hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono-tech uppercase text-[#9B9BA3]">
                    Split Among ({selectedIds.size} selected)
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(eligibleItems.map((e) => e.member.id)))}
                    className="font-mono-tech font-semibold text-[#BCEBF3] hover:underline"
                  >
                    Select All Eligible
                  </button>
                </div>

                {/* Feature 11: Quick Split Presets */}
                <div className="mt-2 space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    {([...quickPresets.entries()] as [string, string[]][]).map(
                      ([name, ids]) => {
                        const isSelected = arraysEqual([...selectedIds].sort(), [...ids].sort());
                        return (
                          <span key={name} className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => applyPreset(ids)}
                              className={`rounded-full border px-3 py-1 font-mono-tech text-[11px] font-semibold transition ${
                                isSelected
                                  ? 'bg-[#BCEBF3] border-[#BCEBF3] text-[#141416]'
                                  : 'border-white/20 bg-[#2C2C30] text-[#9B9BA3] hover:text-white'
                              }`}
                            >
                              {name} ({ids.length})
                            </button>
                            {name !== 'All Active' && (
                              <button
                                type="button"
                                onClick={() => deletePreset(name)}
                                aria-label={`Delete ${name} preset`}
                                className="rounded-full p-1 text-[#9B9BA3] hover:bg-[#FA6754]/20 hover:text-[#FA6754]"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        );
                      }
                    )}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      aria-label="Save quick split preset name"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="Save subset preset (e.g., Cab #1)…"
                      className="flex-1 rounded-xl border border-white/10 bg-[#161618] px-2.5 py-1.5 font-mono-tech text-xs text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={saveCurrentAsPreset}
                      disabled={!newPresetName.trim()}
                      className="rounded-full px-3 py-1.5 font-mono-tech text-[11px] font-semibold transition bg-[#2C2C30] text-[#9B9BA3] disabled:opacity-40 hover:bg-[#BCEBF3] hover:text-[#141416]"
                    >
                      Save
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {eligibleItems.map(({ member }) => {
                    const checked = selectedIds.has(member.id);
                    const share = previewSplits.get(member.id) ?? 0;
                    return (
                      <div
                        key={member.id}
                        className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 ${
                          checked
                            ? 'border-[#7B7FF6] bg-[#2C2C30]'
                            : 'border-white/10 bg-[#161618]'
                        }`}
                      >
                        <label className="flex flex-1 cursor-pointer items-center gap-2.5 font-display text-sm font-bold text-white">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMember(member.id)}
                            className="h-4 w-4 rounded accent-[#FA6754]"
                          />
                          <span>{member.display_name}</span>
                        </label>

                        {checked && splitType === 'exact' && (
                          <input
                            type="number"
                            aria-label={`Exact amount for ${member.display_name}`}
                            step="0.01"
                            min="0"
                            value={exactInputs.get(member.id) ?? ''}
                            onChange={(e) => {
                              const next = new Map(exactInputs);
                              next.set(member.id, e.target.value);
                              setExactInputs(next);
                            }}
                            placeholder="0.00"
                            className="w-24 rounded-xl border border-white/10 bg-[#161618] px-2.5 py-1 text-right font-mono-tech text-xs font-semibold text-white outline-none"
                          />
                        )}

                        {checked && (splitType === 'shares' || splitType === 'percentage') && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              aria-label={`${splitType === 'shares' ? 'Share weight' : 'Percentage'} for ${member.display_name}`}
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
                              className="w-16 rounded-xl border border-white/10 bg-[#161618] px-2 py-1 text-right font-mono-tech text-xs font-semibold text-white outline-none"
                            />
                            <span className="font-mono-tech text-[11px] text-[#9B9BA3]">
                              {splitType === 'shares' ? 'x' : '%'}
                            </span>
                          </div>
                        )}

                        {checked && amountValid && (
                          <span className="min-w-[72px] text-right font-mono-tech text-xs font-bold text-[#BCEBF3]">
                            {formatMinorToCurrency(share, trip.base_currency)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {excludedItems.length > 0 && (
                  <div className="rounded-[20px] bg-[#FCD866]/15 p-3 border border-[#FCD866]/40">
                    <button
                      type="button"
                      onClick={() => setShowExcluded((v) => !v)}
                      className="flex w-full items-center justify-between text-left font-mono-tech text-xs font-semibold text-[#FCD866]"
                    >
                      <span>
                        Excluded by trip dates ({excludedItems.length})
                        {isAdmin ? ' (Admin override available)' : ''}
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
                              className="flex items-center justify-between gap-2 rounded-2xl bg-[#222225] px-3 py-2"
                            >
                              <label className="flex flex-1 items-center gap-2 font-mono-tech text-xs text-white">
                                <input
                                  type="checkbox"
                                  disabled={!isAdmin}
                                  checked={checked}
                                  onChange={() => toggleMember(member.id)}
                                  className="h-4 w-4 rounded accent-[#FCD866] disabled:opacity-40"
                                />
                                <span>{member.display_name}</span>
                                <span className="rounded-full bg-[#FCD866] px-2 py-0.5 text-[10px] font-bold text-[#141416]">
                                  {badgeText}
                                </span>
                              </label>

                              {checked && amountValid && (
                                <span className="font-mono-tech text-xs font-bold text-[#FCD866]">
                                  {formatMinorToCurrency(share, trip.base_currency)}
                                </span>
                              )}
                            </div>
                          );
                        })}
                        {!isAdmin && (
                          <p className="font-mono-tech text-[11px] text-[#FCD866]">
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

          <div className="sticky bottom-0 -mx-5 border-t border-white/10 bg-[#222225]/95 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[44px] rounded-full bg-[#FA6754] py-3.5 font-display text-sm font-bold uppercase tracking-wide text-[#141416] transition hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
            >
              {saving
                ? 'Saving Expense...'
                : editingExpense
                ? 'Save Expense Changes'
                : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
      {conflictOpen && conflict && (() => {
        const unresolvedCount = conflict.conflicts.filter(
          (c) => !conflict.decisions[c.field]
        ).length;
        const formatFieldVal = (field: ExpenseField, val: unknown) => {
          if (field === 'amount_minor' && typeof val === 'number') {
            return formatMinorToCurrency(val, trip.base_currency);
          }
          if (field === 'splits' && Array.isArray(val)) {
            return `${val.length} splits`;
          }
          return String(val ?? '—');
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#141416]/90 p-4 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Resolve expense conflict"
          >
            <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-[28px] border border-white/10 bg-[#222225] p-6 text-white">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="font-display text-lg font-bold uppercase">Resolve 3-Way Conflict</h3>
                <button
                  type="button"
                  onClick={() => {
                    setConflict(null);
                    setConflictOpen(false);
                  }}
                  className="rounded-full bg-[#2C2C30] px-3 py-1.5 text-xs font-bold text-white hover:bg-white/30"
                >
                  Dismiss
                </button>
              </div>
              <p className="mb-4 font-mono-tech text-xs text-[#9B9BA3]">
                Another member edited this expense concurrently (server v{conflict.remote.version}).
                Disjoint fields were auto-merged; choose Keep Mine, Take Theirs, or Edit Merged for
                each collision below.
              </p>
              <div className="mb-6 space-y-3">
                {conflict.conflicts.map((c) => {
                  const dec = conflict.decisions[c.field];
                  return (
                    <div
                      key={c.field}
                      className="rounded-2xl border border-white/10 bg-[#161618] p-3.5 text-xs font-mono-tech"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold uppercase text-[#BCEBF3]">{c.field}</span>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setConflict((prev) => ({
                                ...prev!,
                                decisions: { ...prev!.decisions, [c.field]: { kind: 'keep_mine' } },
                              }))
                            }
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                              dec?.kind === 'keep_mine'
                                ? 'border-[#BCEBF3] bg-[#BCEBF3] text-[#141416]'
                                : 'border-[#BCEBF3]/40 text-[#BCEBF3] hover:bg-[#BCEBF3]/20'
                            }`}
                          >
                            Keep Mine
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConflict((prev) => ({
                                ...prev!,
                                decisions: { ...prev!.decisions, [c.field]: { kind: 'take_theirs' } },
                              }))
                            }
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                              dec?.kind === 'take_theirs'
                                ? 'border-[#FA6754] bg-[#FA6754] text-[#141416]'
                                : 'border-[#FA6754]/40 text-[#FA6754] hover:bg-[#FA6754]/20'
                            }`}
                          >
                            Take Theirs
                          </button>
                          {c.field !== 'splits' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConflict((prev) => ({
                                  ...prev!,
                                  decisions: {
                                    ...prev!.decisions,
                                    [c.field]: { kind: 'edit_merged', mergedValue: c.local },
                                  },
                                }))
                              }
                              className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                                dec?.kind === 'edit_merged'
                                  ? 'border-[#7B7FF6] bg-[#7B7FF6] text-[#141416]'
                                  : 'border-[#7B7FF6]/40 text-[#7B7FF6] hover:bg-[#7B7FF6]/20'
                              }`}
                            >
                              Edit Merged
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                        <div className="rounded-xl bg-[#222225] p-2">
                          <span className="block text-[10px] text-[#9B9BA3]">Base</span>
                          <span className="break-words text-[#9B9BA3]">
                            {formatFieldVal(c.field, c.base)}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#222225] p-2">
                          <span className="block text-[10px] text-[#BCEBF3]">Yours (Local)</span>
                          <span className="break-words text-white">
                            {formatFieldVal(c.field, c.local)}
                          </span>
                        </div>
                        <div className="rounded-xl bg-[#222225] p-2">
                          <span className="block text-[10px] text-[#FA6754]">Theirs (Remote)</span>
                          <span className="break-words text-white">
                            {formatFieldVal(c.field, c.remote)}
                          </span>
                        </div>
                      </div>

                      {dec?.kind === 'edit_merged' && (
                        <div className="mt-2.5">
                          <label className="mb-1 block text-[10px] text-[#7B7FF6]">
                            Custom Merged Value ({c.field})
                          </label>
                          <input
                            type={c.field === 'amount_minor' ? 'number' : c.field === 'expense_date' ? 'date' : 'text'}
                            value={String(dec.mergedValue ?? '')}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const nextVal = c.field === 'amount_minor' ? Number(raw) : raw;
                              setConflict((prev) => ({
                                ...prev!,
                                decisions: {
                                  ...prev!.decisions,
                                  [c.field]: { kind: 'edit_merged', mergedValue: nextVal },
                                },
                              }));
                            }}
                            className="w-full rounded-xl border border-[#7B7FF6] bg-[#222225] px-3 py-1.5 text-xs text-white outline-none"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={unresolvedCount > 0 || saving}
                  onClick={retryConflict}
                  className="flex-1 rounded-full bg-[#FA6754] py-3 font-display text-xs font-bold uppercase text-[#141416] transition hover:opacity-90 disabled:opacity-50"
                >
                  {saving
                    ? 'Retrying...'
                    : unresolvedCount === 0
                    ? 'Retry with Merged Version'
                    : `Resolve ${unresolvedCount} remaining field${unresolvedCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function arraysEqual<T>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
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
