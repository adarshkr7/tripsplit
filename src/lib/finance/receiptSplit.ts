/**
 * Pure integer minor-unit helpers for parsing scanned receipts and prorating
 * tax/tip across itemized assignees with zero floating-point drift.
 *
 * Zero imports from React, Next, or Supabase.
 */

import { computeEqualSplits, computeWeightedSplits, parseCurrencyToMinor } from './splitter';
import type { ExpenseCategory } from './types';

export interface RawScannedReceipt {
  title?: string;
  total?: string;
  taxOrTip?: string;
  date?: string | null;
  category?: ExpenseCategory;
  lineItems?: Array<{ name: string; amount: string }>;
}

export interface ParsedScannedLineItem {
  id: string;
  name: string;
  amountMinor: number;
}

export interface ParsedScannedReceipt {
  title: string;
  totalMinor: number;
  taxOrTipMinor: number;
  date: string | null;
  category: ExpenseCategory;
  items: ParsedScannedLineItem[];
}

export function parseScannedReceiptToMinor(
  raw: RawScannedReceipt,
  currency = 'INR'
): ParsedScannedReceipt {
  let totalMinor = 0;
  if (raw.total) {
    try {
      const parsed = parseCurrencyToMinor(raw.total, currency);
      if (parsed > 0) totalMinor = parsed;
    } catch {
      totalMinor = 0;
    }
  }

  let taxOrTipMinor = 0;
  if (raw.taxOrTip) {
    try {
      const parsed = parseCurrencyToMinor(raw.taxOrTip, currency);
      if (parsed > 0) taxOrTipMinor = parsed;
    } catch {
      taxOrTipMinor = 0;
    }
  }

  const items: ParsedScannedLineItem[] = [];
  for (let i = 0; i < (raw.lineItems ?? []).length; i += 1) {
    const it = raw.lineItems![i];
    let amountMinor = 0;
    try {
      amountMinor = parseCurrencyToMinor(it.amount, currency);
    } catch {
      amountMinor = 0;
    }
    if (amountMinor > 0 && it.name.trim()) {
      items.push({
        id: `item-${i}`,
        name: it.name.trim(),
        amountMinor,
      });
    }
  }

  const itemsSubtotalMinor = items.reduce((acc, it) => acc + it.amountMinor, 0);
  if (totalMinor === 0 && itemsSubtotalMinor + taxOrTipMinor > 0) {
    totalMinor = itemsSubtotalMinor + taxOrTipMinor;
  }

  return {
    title: (raw.title ?? '').trim() || 'Scanned Receipt',
    totalMinor,
    taxOrTipMinor,
    date: raw.date ?? null,
    category: raw.category ?? 'food',
    items,
  };
}

export interface ItemizedSplitResult {
  shares: Map<string, number>;
  itemsSubtotalMinor: number;
  prorationDeltaMinor: number;
}

/**
 * Splits each assigned receipt line item equally among its assignees, then
 * prorates the full `totalMinor` (including tax/tip/service fees) using
 * integer Largest-Remainder allocation so `sum(shares) === totalMinor` strictly.
 */
export function computeReceiptItemizedSplits(params: {
  totalMinor: number;
  items: Array<{ id: string; amountMinor: number; assigneeIds: string[] }>;
  seedKey?: string;
}): ItemizedSplitResult {
  const { totalMinor, items, seedKey = 'receipt' } = params;
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new Error('Receipt total must be a positive integer in minor units');
  }

  const memberSubtotals = new Map<string, number>();
  let itemsSubtotalMinor = 0;

  for (const item of items) {
    if (item.amountMinor <= 0 || item.assigneeIds.length === 0) continue;
    itemsSubtotalMinor += item.amountMinor;
    const itemMap = computeEqualSplits(
      item.amountMinor,
      item.assigneeIds,
      `${seedKey}-${item.id}`
    );
    for (const [mId, share] of itemMap.entries()) {
      memberSubtotals.set(mId, (memberSubtotals.get(mId) ?? 0) + share);
    }
  }

  const weights = [...memberSubtotals.entries()]
    .filter(([, weight]) => weight > 0)
    .map(([memberId, weight]) => ({ memberId, weight }));

  if (weights.length === 0) {
    return {
      shares: new Map(),
      itemsSubtotalMinor: 0,
      prorationDeltaMinor: totalMinor,
    };
  }

  const shares = computeWeightedSplits(totalMinor, weights, `${seedKey}-prorate`);
  return {
    shares,
    itemsSubtotalMinor,
    prorationDeltaMinor: totalMinor - itemsSubtotalMinor,
  };
}
