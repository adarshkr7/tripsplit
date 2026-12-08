'use client';

import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  ImagePlus,
  Receipt,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExternalExpensePrefill } from '@/components/ExpensesTab';
import { MemberAvatar } from '@/components/ui/Primitives';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { SaveExpensePayload } from '@/hooks/useTripData';
import { getLocalIsoDate } from '@/lib/date';
import { guessCategory } from '@/lib/finance/categoryGuess';
import { evaluateMemberEligibility } from '@/lib/finance/eligibility';
import {
  computeReceiptItemizedSplits,
  parseScannedReceiptToMinor,
  type ParsedScannedLineItem,
} from '@/lib/finance/receiptSplit';
import {
  computeEqualSplits,
  formatMinorToCurrency,
  getCurrencyDecimals,
  parseCurrencyToMinor,
} from '@/lib/finance/splitter';
import { MICRO_SCALE } from '@/lib/finance/fx';
import type { ExpenseCategory, OverrideReason } from '@/lib/finance/types';
import { getAuthHeaders } from '@/lib/supabase/client';
import type { Expense, RouteStop, Trip, TripMember } from '@/types/trip';

interface QuickReceiptScanModalProps {
  open: boolean;
  initialFile: File | null;
  onClose: () => void;
  trip: Trip;
  members: TripMember[];
  stops: RouteStop[];
  isAdmin: boolean;
  scannerMemberId: string;
  existingExpenses: Expense[];
  onSave: (
    payload: SaveExpensePayload
  ) => Promise<{
    ok: boolean;
    conflict: boolean;
    expenseId?: string;
    latest?: Record<string, unknown> | null;
  }>;
  onAddedWithUndo?: (info: { expenseId?: string; title: string; payload: SaveExpensePayload }) => void;
  onFallbackToManual: (prefill: ExternalExpensePrefill) => void;
}

const CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'food', label: 'Food' },
  { value: 'stay', label: 'Stay' },
  { value: 'transport', label: 'Transport' },
  { value: 'activities', label: 'Activities' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'other', label: 'Other' },
];

type SplitMode = 'equal' | 'itemized';
type PresetMode = 'all_active' | 'two_people' | 'custom';

interface ItemRowState extends ParsedScannedLineItem {
  assigneeIds: string[];
}

function inferStopForDate(dateStr: string, stops: RouteStop[], trip: Trip): string {
  if (stops.length === 0) return '';
  for (const s of stops) {
    if (s.arrival_at && s.departure_at) {
      const a = s.arrival_at.slice(0, 10);
      const d = s.departure_at.slice(0, 10);
      if (dateStr >= a && dateStr <= d) return s.id;
    }
  }
  const startMs = Date.parse(trip.start_date);
  const targetMs = Date.parse(dateStr);
  if (Number.isFinite(startMs) && Number.isFinite(targetMs)) {
    const dayIdx = Math.max(0, Math.floor((targetMs - startMs) / 86_400_000));
    const clampedIdx = Math.min(stops.length - 1, Math.floor(dayIdx / 2));
    return stops[clampedIdx]?.id ?? stops[0].id;
  }
  return stops[0].id;
}

export function QuickReceiptScanModal({
  open,
  initialFile,
  onClose,
  trip,
  members,
  stops,
  isAdmin,
  scannerMemberId,
  existingExpenses,
  onSave,
  onAddedWithUndo,
  onFallbackToManual,
}: QuickReceiptScanModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const lastScannedFileRef = useRef<File | null>(null);

  useDialogA11y(open, dialogRef, onClose);

  const defaultDate = useMemo(() => {
    const today = getLocalIsoDate();
    return today >= trip.start_date && today <= trip.end_date ? today : trip.start_date;
  }, [trip.end_date, trip.start_date]);

  const resolvedScannerId =
    members.find((m) => m.id === scannerMemberId)?.id ?? members[0]?.id ?? '';

  const [scanning, setScanning] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [expenseDate, setExpenseDate] = useState(defaultDate);
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [manualCategoryPicked, setManualCategoryPicked] = useState(false);
  const [paidByOverride, setPaidByOverride] = useState<string | null>(null);
  const paidBy = paidByOverride ?? resolvedScannerId;
  const [showPayerSelect, setShowPayerSelect] = useState(false);
  const [stopId, setStopId] = useState(() => inferStopForDate(defaultDate, stops, trip));

  const [splitMode, setSplitMode] = useState<SplitMode>('equal');
  const [presetMode, setPresetMode] = useState<PresetMode>('all_active');
  const [lineItems, setLineItems] = useState<ItemRowState[]>([]);
  const [taxOrTipMinor, setTaxOrTipMinor] = useState(0);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const init = evaluateMemberEligibility(members, defaultDate, false, trip.start_date);
    return new Set(init.filter((e) => e.eligible).map((e) => e.member.id));
  });

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [mountTime] = useState(() => Date.now());

  const eligibilityList = useMemo(
    () => evaluateMemberEligibility(members, expenseDate, false, trip.start_date),
    [members, expenseDate, trip.start_date]
  );

  const activeEligibleIds = useMemo(
    () => eligibilityList.filter((e) => e.eligible).map((e) => e.member.id),
    [eligibilityList]
  );

  const payerMember = members.find((m) => m.id === paidBy) ?? members[0] ?? null;

  const runReceiptScan = useCallback(
    async (file: File) => {
      setScanning(true);
      setFormError(null);
      setFileName(file.name);

      try {
        const formData = new FormData();
        formData.append('tripId', trip.id);
        formData.append('file', file);

        const authHeaders = await getAuthHeaders();
        const res = await fetch('/api/ai/scan-receipt', {
          method: 'POST',
          headers: authHeaders,
          body: formData,
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok || data.fallback) {
          const msg =
            data.message ||
            data.error ||
            'Receipt OCR is currently unavailable — enter details manually below.';
          onFallbackToManual({
            title: title.trim() || undefined,
            amount: amountInput.trim() || undefined,
            category,
            payerId: resolvedScannerId,
            notice: msg,
          });
          onClose();
          return;
        }

        const r = data.receipt ?? {};
        const parsed = parseScannedReceiptToMinor(r, trip.base_currency);
        const decimals = getCurrencyDecimals(trip.base_currency);

        const resolvedTitle = parsed.title;
        const guessedCat = guessCategory(resolvedTitle) ?? parsed.category;
        const nextDate =
          parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : defaultDate;

        const nextElig = evaluateMemberEligibility(members, nextDate, false, trip.start_date);
        const nextActiveIds = nextElig.filter((e) => e.eligible).map((e) => e.member.id);

        setTitle(resolvedTitle);
        setAmountInput(
          parsed.totalMinor > 0 ? (parsed.totalMinor / 10 ** decimals).toFixed(decimals) : ''
        );
        setExpenseDate(nextDate);
        setStopId(inferStopForDate(nextDate, stops, trip));
        setCategory(guessedCat);
        setManualCategoryPicked(false);
        setTaxOrTipMinor(parsed.taxOrTipMinor);
        setSelectedIds(new Set(nextActiveIds));
        setPresetMode('all_active');

        if (parsed.items.length > 0) {
          setLineItems(
            parsed.items.map((item) => ({
              ...item,
              assigneeIds: nextActiveIds,
            }))
          );
          setSplitMode('equal');
        } else {
          setLineItems([]);
          setSplitMode('equal');
        }
      } catch {
        onFallbackToManual({
          title: title.trim() || undefined,
          amount: amountInput.trim() || undefined,
          category,
          payerId: resolvedScannerId,
          notice: 'Could not reach receipt scanner — please fill in details manually.',
        });
        onClose();
      } finally {
        setScanning(false);
      }
    },
    [
      amountInput,
      category,
      defaultDate,
      members,
      onClose,
      onFallbackToManual,
      resolvedScannerId,
      stops,
      title,
      trip,
    ]
  );

  // Trigger scan whenever modal opens with a new initialFile
  useEffect(() => {
    if (!open) {
      lastScannedFileRef.current = null;
      return;
    }
    if (initialFile && initialFile !== lastScannedFileRef.current) {
      lastScannedFileRef.current = initialFile;
      void Promise.resolve().then(() => runReceiptScan(initialFile));
    }
  }, [initialFile, open, runReceiptScan]);

  let amountMinor = 0;
  let amountValid = false;
  try {
    if (amountInput.trim()) {
      amountMinor = parseCurrencyToMinor(amountInput, trip.base_currency);
      amountValid = amountMinor > 0;
    }
  } catch {
    amountValid = false;
  }

  const duplicateMatch = useMemoDuplicateCheck(
    existingExpenses,
    amountValid ? amountMinor : 0,
    category,
    mountTime
  );

  if (!open) return null;

  const seedKey = `quick-scan-${title}-${expenseDate}-${amountMinor}`;

  const computedResult = (() => {
    if (!amountValid || amountMinor <= 0) {
      return {
        shares: new Map<string, number>(),
        prorationDeltaMinor: 0,
      };
    }

    if (splitMode === 'itemized' && lineItems.length > 0) {
      const res = computeReceiptItemizedSplits({
        totalMinor: amountMinor,
        items: lineItems,
        seedKey,
      });
      return {
        shares: res.shares,
        prorationDeltaMinor: res.prorationDeltaMinor,
      };
    }

    const activeSelection = [...selectedIds];
    if (activeSelection.length === 0) {
      return {
        shares: new Map<string, number>(),
        prorationDeltaMinor: 0,
      };
    }
    return {
      shares: computeEqualSplits(amountMinor, activeSelection, seedKey),
      prorationDeltaMinor: 0,
    };
  })();

  const participantIds = [...computedResult.shares.keys()];

  function handlePreset(preset: PresetMode) {
    setPresetMode(preset);
    if (preset === 'all_active') {
      setSelectedIds(new Set(activeEligibleIds));
    } else if (preset === 'two_people') {
      const pair: string[] = [];
      if (paidBy && members.some((m) => m.id === paidBy)) {
        pair.push(paidBy);
      }
      for (const id of activeEligibleIds) {
        if (!pair.includes(id) && pair.length < 2) {
          pair.push(id);
        }
      }
      if (pair.length < 2) {
        for (const m of members) {
          if (!pair.includes(m.id) && pair.length < 2) pair.push(m.id);
        }
      }
      setSelectedIds(new Set(pair));
    }
  }

  function toggleMember(memberId: string) {
    const eligItem = eligibilityList.find((e) => e.member.id === memberId);
    if (eligItem && !eligItem.eligible && !isAdmin) return;
    setPresetMode('custom');
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  function toggleItemAssignee(itemId: string, memberId: string) {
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

  async function handleCommit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError('Enter a merchant or expense title.');
      return;
    }
    if (!amountValid || amountMinor <= 0) {
      setFormError('Enter a valid receipt total greater than 0.');
      return;
    }
    if (!paidBy) {
      setFormError('Select who paid the bill.');
      return;
    }
    if (participantIds.length === 0) {
      setFormError(
        splitMode === 'itemized'
          ? 'Assign at least one line item to a traveler.'
          : 'Select at least one person dividing this bill.'
      );
      return;
    }

    const overrideMap = new Map<string, OverrideReason | null>(
      eligibilityList.map((eItem) => [eItem.member.id, eItem.overrideReason])
    );

    const payload: SaveExpensePayload = {
      stopId: stopId || null,
      title: title.trim(),
      category,
      expenseDate,
      paidByMemberId: paidBy,
      splitType: splitMode === 'itemized' ? 'exact' : 'equal',
      isFixedCost: false,
      amountMinor,
      originalCurrency: trip.base_currency.toUpperCase(),
      originalAmountMinor: amountMinor,
      fxRate: 1,
      fxRateMicros: MICRO_SCALE,
      splits: participantIds.map((memberId) => ({
        member_id: memberId,
        share_minor: computedResult.shares.get(memberId) ?? 0,
        override_reason: overrideMap.get(memberId) ?? null,
      })),
    };

    setSaving(true);
    const result = await onSave(payload);
    setSaving(false);

    if (!result.ok) {
      setFormError('Could not save scanned expense. Check permissions or trip status.');
      return;
    }

    onAddedWithUndo?.({
      expenseId: result.expenseId,
      title: payload.title,
      payload,
    });
    onClose();
  }

  const perPersonPreview =
    splitMode === 'equal' && amountValid && participantIds.length > 0
      ? Math.round(amountMinor / participantIds.length)
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141416]/85 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick scan and split receipt"
    >
      <div
        ref={dialogRef}
        className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-white/10 bg-[#222225] text-white sm:rounded-[28px]"
      >
        {/* Top bar + mobile bottom-sheet drag handle */}
        <div className="shrink-0 border-b border-white/10 px-5 pb-3 pt-3 sm:px-6 sm:pt-5">
          <div
            className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/20 sm:hidden"
            aria-hidden="true"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#BCEBF3] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
                <Receipt className="h-3 w-3 shrink-0" />
                1-Tap Scan &amp; Split
              </span>
              <h2 className="mt-1.5 break-words font-display text-xl font-bold uppercase tracking-tight sm:text-2xl">
                SCAN &amp; DIVIDE BILL
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt scanner modal"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2C2C30] text-white transition hover:bg-[#3A3A3F]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleCommit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
            {/* Hidden file pickers: environment camera vs gallery */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              aria-label="Capture receipt photo with camera"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void runReceiptScan(f);
                e.target.value = '';
              }}
              className="sr-only"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Choose receipt image from gallery"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void runReceiptScan(f);
                e.target.value = '';
              }}
              className="sr-only"
            />

            {/* Source picker strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#18181B] p-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono-tech text-[10px] uppercase tracking-wider text-[#B8B8C2]">
                  {fileName ? 'Receipt Photo' : 'Upload Receipt'}
                </p>
                <p className="truncate font-mono-tech text-xs font-semibold text-white">
                  {scanning ? 'Extracting merchant, items & tax…' : fileName ?? 'No image chosen yet'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#BCEBF3] px-3 py-1.5 font-display text-[11px] font-bold uppercase text-[#141416] transition hover:opacity-90 disabled:opacity-50"
                >
                  <Camera className="h-3.5 w-3.5 shrink-0" />
                  Camera
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#2C2C30] px-3 py-1.5 font-display text-[11px] font-bold uppercase text-white transition hover:bg-[#3A3A3F] disabled:opacity-50"
                >
                  <ImagePlus className="h-3.5 w-3.5 shrink-0" />
                  Choose from gallery
                </button>
              </div>
            </div>

            {/* Scanning Skeleton */}
            {scanning && (
              <div
                aria-live="polite"
                className="space-y-3 rounded-2xl border border-[#BCEBF3]/30 bg-[#18181B] p-4"
              >
                <div className="flex items-center gap-2 font-mono-tech text-xs font-semibold text-[#BCEBF3]">
                  <Sparkles className="h-4 w-4 animate-pulse shrink-0" />
                  Scanning receipt via Gemini Flash Lite &amp; locking integer amounts…
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-11 animate-pulse rounded-xl bg-[#2C2C30]" />
                  <div className="h-11 animate-pulse rounded-xl bg-[#2C2C30]" />
                </div>
                <div className="h-14 animate-pulse rounded-xl bg-[#2C2C30]" />
              </div>
            )}

            {/* Auto-assigned Payer Pill */}
            <div className="rounded-2xl border border-[#FCD866]/35 bg-[#18181B] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  {payerMember && (
                    <MemberAvatar
                      name={payerMember.display_name}
                      index={Math.max(0, members.findIndex((m) => m.id === payerMember.id))}
                      size="sm"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="font-mono-tech text-[10px] uppercase tracking-wider text-[#FCD866]">
                      Auto-assigned to active traveler
                    </p>
                    <p className="truncate font-display text-sm font-bold uppercase text-white">
                      Paid by: {payerMember?.display_name ?? 'Traveler'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPayerSelect((prev) => !prev)}
                  className="rounded-full bg-[#2C2C30] px-3 py-1.5 font-display text-[11px] font-bold uppercase text-[#BCEBF3] transition hover:bg-[#3A3A3F]"
                >
                  {showPayerSelect ? 'Done' : 'Change'}
                </button>
              </div>
              {showPayerSelect && (
                <div className="mt-2.5">
                  <label htmlFor="quick-scan-payer" className="sr-only">
                    Select payer
                  </label>
                  <select
                    id="quick-scan-payer"
                    value={paidBy}
                    onChange={(e) => setPaidByOverride(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#222225] px-3 py-2 font-mono-tech text-xs text-white"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name} ({m.role === 'admin' ? 'Admin' : 'Member'})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Editable Core Receipt Fields */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="quick-scan-title"
                  className="font-mono-tech text-[10px] font-bold uppercase tracking-wider text-[#B8B8C2]"
                >
                  Merchant / Title
                </label>
                <input
                  id="quick-scan-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setTitle(nextTitle);
                    if (!manualCategoryPicked) {
                      const guessed = guessCategory(nextTitle);
                      if (guessed) setCategory(guessed);
                    }
                  }}
                  placeholder="e.g. Rawat Misthan Bhandar"
                  className="mt-1 w-full rounded-2xl border border-white/15 bg-[#18181B] px-3.5 py-2.5 font-mono-tech text-sm text-white placeholder-[#767680]"
                />
              </div>

              <div>
                <label
                  htmlFor="quick-scan-amount"
                  className="font-mono-tech text-[10px] font-bold uppercase tracking-wider text-[#B8B8C2]"
                >
                  Total ({trip.base_currency})
                </label>
                <input
                  id="quick-scan-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 w-full rounded-2xl border border-white/15 bg-[#18181B] px-3.5 py-2.5 font-mono-tech text-sm font-bold tabular-nums text-white placeholder-[#767680]"
                />
                {taxOrTipMinor > 0 && (
                  <p className="mt-1 font-mono-tech text-[10px] tabular-nums text-[#BCEBF3]">
                    Includes {formatMinorToCurrency(taxOrTipMinor, trip.base_currency)} tax/tip
                    (prorated cleanly in minor units)
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="quick-scan-date"
                  className="font-mono-tech text-[10px] font-bold uppercase tracking-wider text-[#B8B8C2]"
                >
                  Date
                </label>
                <input
                  id="quick-scan-date"
                  type="date"
                  value={expenseDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setExpenseDate(nextDate);
                    setStopId(inferStopForDate(nextDate, stops, trip));
                    const nextElig = evaluateMemberEligibility(
                      members,
                      nextDate,
                      false,
                      trip.start_date
                    );
                    const nextIds = nextElig.filter((x) => x.eligible).map((x) => x.member.id);
                    setSelectedIds(new Set(nextIds));
                    setPresetMode('all_active');
                  }}
                  className="mt-1 w-full rounded-2xl border border-white/15 bg-[#18181B] px-3.5 py-2.5 font-mono-tech text-sm tabular-nums text-white"
                />
              </div>
            </div>

            {/* Category pills */}
            <div>
              <p className="font-mono-tech text-[10px] font-bold uppercase tracking-wider text-[#B8B8C2]">
                Category (auto-guessed)
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => {
                  const active = category === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => {
                        setCategory(c.value);
                        setManualCategoryPicked(true);
                      }}
                      className={`rounded-full px-3 py-1 font-display text-[11px] font-bold uppercase transition ${
                        active
                          ? 'bg-[#BCEBF3] text-[#141416]'
                          : 'bg-[#18181B] text-[#B8B8C2] hover:bg-[#2C2C30]'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Duplicate warning (2-hour window) */}
            {duplicateMatch && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-2xl border border-[#FCD866]/50 bg-[#FCD866]/10 p-3 font-mono-tech text-xs text-[#FCD866]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">
                  Possible duplicate: &ldquo;{duplicateMatch.title}&rdquo; for{' '}
                  <span className="tabular-nums">
                    {formatMinorToCurrency(duplicateMatch.amount_minor, trip.base_currency)}
                  </span>{' '}
                  was logged within the last 2 hours.
                </span>
              </div>
            )}

            {/* WHO IS DIVIDING THIS BILL? */}
            <div className="space-y-3 rounded-2xl border border-white/10 bg-[#18181B] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-[#BCEBF3]" />
                  <h3 className="font-display text-sm font-bold uppercase tracking-wide text-white">
                    Who is dividing this bill?
                  </h3>
                </div>

                {/* Split Mode Toggle */}
                <div
                  role="group"
                  aria-label="Split mode"
                  className="inline-flex rounded-full border border-white/10 bg-[#222225] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setSplitMode('equal')}
                    className={`rounded-full px-3 py-1 font-display text-[10px] font-bold uppercase transition ${
                      splitMode === 'equal' ? 'bg-[#BCEBF3] text-[#141416]' : 'text-[#B8B8C2]'
                    }`}
                  >
                    Equal Split
                  </button>
                  <button
                    type="button"
                    disabled={lineItems.length === 0}
                    onClick={() => setSplitMode('itemized')}
                    title={
                      lineItems.length === 0
                        ? 'Available when receipt line items are extracted'
                        : 'Assign individual receipt items'
                    }
                    className={`rounded-full px-3 py-1 font-display text-[10px] font-bold uppercase transition disabled:opacity-40 ${
                      splitMode === 'itemized' ? 'bg-[#7B7FF6] text-[#141416]' : 'text-[#B8B8C2]'
                    }`}
                  >
                    By Item ({lineItems.length})
                  </button>
                </div>
              </div>

              {/* Live Count & Per-Person Preview */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#222225] px-3 py-2 font-mono-tech text-xs">
                <span className="tabular-nums text-white">
                  Dividing among <strong>{participantIds.length}</strong> of{' '}
                  <strong>{members.length}</strong> people
                </span>
                {perPersonPreview !== null ? (
                  <span className="font-bold tabular-nums text-[#BCEBF3]">
                    {formatMinorToCurrency(perPersonPreview, trip.base_currency)} each
                  </span>
                ) : splitMode === 'itemized' && amountValid ? (
                  <span className="font-bold tabular-nums text-[#BCEBF3]">
                    Tax/tip prorated by item share
                  </span>
                ) : null}
              </div>

              {splitMode === 'equal' ? (
                <>
                  {/* Fast Presets */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handlePreset('all_active')}
                      className={`rounded-full px-3 py-1 font-display text-[10px] font-bold uppercase transition ${
                        presetMode === 'all_active'
                          ? 'bg-[#FCD866] text-[#141416]'
                          : 'bg-[#2C2C30] text-[#B8B8C2] hover:text-white'
                      }`}
                    >
                      All Active ({activeEligibleIds.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePreset('two_people')}
                      className={`rounded-full px-3 py-1 font-display text-[10px] font-bold uppercase transition ${
                        presetMode === 'two_people'
                          ? 'bg-[#FCD866] text-[#141416]'
                          : 'bg-[#2C2C30] text-[#B8B8C2] hover:text-white'
                      }`}
                    >
                      2 People
                    </button>
                    <button
                      type="button"
                      onClick={() => setPresetMode('custom')}
                      className={`rounded-full px-3 py-1 font-display text-[10px] font-bold uppercase transition ${
                        presetMode === 'custom'
                          ? 'bg-[#FCD866] text-[#141416]'
                          : 'bg-[#2C2C30] text-[#B8B8C2] hover:text-white'
                      }`}
                    >
                      Custom
                    </button>
                  </div>

                  {/* Member Chips */}
                  <div className="flex flex-wrap gap-2">
                    {eligibilityList.map(({ member, eligible, badgeText }) => {
                      const selected = selectedIds.has(member.id);
                      const blocked = !eligible && !isAdmin;
                      const shareMinor = computedResult.shares.get(member.id);
                      return (
                        <button
                          key={member.id}
                          type="button"
                          disabled={blocked}
                          onClick={() => toggleMember(member.id)}
                          aria-pressed={selected}
                          className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-3 py-1.5 font-mono-tech text-xs transition ${
                            selected
                              ? 'border-[#BCEBF3] bg-[#BCEBF3]/15 font-bold text-white'
                              : 'border-white/10 bg-[#222225] text-[#B8B8C2]'
                          } ${blocked ? 'cursor-not-allowed opacity-45' : 'hover:border-white/30'}`}
                        >
                          <span
                            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                              selected
                                ? 'bg-[#BCEBF3] text-[#141416]'
                                : 'border border-white/25 bg-transparent'
                            }`}
                          >
                            {selected && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                          <span className="truncate">{member.display_name}</span>
                          {!eligible && (
                            <span
                              title={
                                isAdmin
                                  ? `Admin-only override (${badgeText ?? 'out of window'})`
                                  : `Out of date window (${badgeText ?? 'inactive'})`
                              }
                              className="inline-flex items-center gap-0.5 rounded-full bg-[#FA6754]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#FA6754]"
                            >
                              {isAdmin ? 'Admin override' : badgeText ?? 'Out of window'}
                            </span>
                          )}
                          {selected && shareMinor !== undefined && amountValid && (
                            <span className="tabular-nums text-[10px] text-[#BCEBF3]">
                              {formatMinorToCurrency(shareMinor, trip.base_currency)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                /* By-Item Assignment List */
                <div className="space-y-2.5">
                  {lineItems.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-white/10 bg-[#222225] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 break-words font-display text-xs font-bold uppercase text-white">
                          {item.name}
                        </span>
                        <span className="shrink-0 font-mono-tech text-xs font-bold tabular-nums text-[#BCEBF3]">
                          {formatMinorToCurrency(item.amountMinor, trip.base_currency)}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {members.map((m) => {
                          const assigned = item.assigneeIds.includes(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => toggleItemAssignee(item.id, m.id)}
                              className={`rounded-full px-2.5 py-1 font-mono-tech text-[10px] font-bold transition ${
                                assigned
                                  ? 'bg-[#7B7FF6] text-[#141416]'
                                  : 'bg-[#18181B] text-[#B8B8C2] hover:bg-[#2C2C30]'
                              }`}
                            >
                              {m.display_name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {/* Live itemized shares summary */}
                  {participantIds.length > 0 && amountValid && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {participantIds.map((mId) => {
                        const m = members.find((x) => x.id === mId);
                        if (!m) return null;
                        return (
                          <span
                            key={mId}
                            className="rounded-full bg-[#2C2C30] px-2.5 py-1 font-mono-tech text-[10px] tabular-nums text-white"
                          >
                            {m.display_name}:{' '}
                            <strong className="text-[#BCEBF3]">
                              {formatMinorToCurrency(
                                computedResult.shares.get(mId) ?? 0,
                                trip.base_currency
                              )}
                            </strong>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-2xl border border-[#FA6754]/40 bg-[#FA6754]/15 p-3 font-mono-tech text-xs text-white"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FA6754]" />
                <span className="min-w-0 break-words">{formError}</span>
              </div>
            )}
          </div>

          {/* Sticky Mobile & Desktop Action Footer */}
          <div className="sticky bottom-0 shrink-0 border-t border-white/10 bg-[#1B1B1E] px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onFallbackToManual({
                    title: title.trim() || undefined,
                    amount: amountInput.trim() || undefined,
                    category,
                    payerId: paidBy || resolvedScannerId,
                    notice: 'Switched from quick receipt scan to full manual editor.',
                  });
                  onClose();
                }}
                className="font-mono-tech text-[11px] font-semibold text-[#B8B8C2] underline-offset-4 hover:text-white hover:underline"
              >
                Full editor / FX options
              </button>

              <button
                type="submit"
                disabled={saving || scanning}
                className="min-h-[44px] flex-1 rounded-full bg-[#FA6754] px-5 py-2.5 font-display text-sm font-bold uppercase tracking-wide text-[#141416] transition hover:opacity-90 disabled:opacity-60 sm:flex-none"
              >
                {saving ? 'Adding...' : 'Add to Expenses'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function useMemoDuplicateCheck(
  existingExpenses: Expense[],
  amountMinor: number,
  category: ExpenseCategory,
  mountTime: number
): Expense | null {
  return useMemo(() => {
    if (amountMinor <= 0) return null;
    const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
    return (
      existingExpenses.find((e) => {
        if (e.amount_minor !== amountMinor || e.category !== category) return false;
        if (!e.created_at) return false;
        const createdMs = Date.parse(e.created_at);
        return Number.isFinite(createdMs) && Math.abs(mountTime - createdMs) <= TWO_HOURS_MS;
      }) ?? null
    );
  }, [existingExpenses, amountMinor, category, mountTime]);
}
