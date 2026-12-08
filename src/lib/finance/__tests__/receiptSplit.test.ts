import { describe, expect, it } from 'vitest';
import {
  computeReceiptItemizedSplits,
  parseScannedReceiptToMinor,
} from '../receiptSplit';

describe('Scanned Receipt Integer Parsing & Tax/Tip Proration', () => {
  it('parses decimal receipt total, tax/tip, and line items into exact integer minor units', () => {
    const parsed = parseScannedReceiptToMinor(
      {
        title: 'Chokhi Dhani Dinner',
        total: '1260.50',
        taxOrTip: '160.50',
        date: '2026-12-02',
        category: 'food',
        lineItems: [
          { name: 'Thali x2', amount: '900.00' },
          { name: 'Lassi', amount: '200.00' },
        ],
      },
      'INR'
    );

    expect(parsed.totalMinor).toBe(126050);
    expect(parsed.taxOrTipMinor).toBe(16050);
    expect(parsed.items).toEqual([
      { id: 'item-0', name: 'Thali x2', amountMinor: 90000 },
      { id: 'item-1', name: 'Lassi', amountMinor: 20000 },
    ]);
  });

  it('derives totalMinor from items + taxOrTip when total string is absent and enforces JPY 0-decimals', () => {
    const jpy = parseScannedReceiptToMinor(
      {
        title: 'Ramen Bar',
        taxOrTip: '200',
        lineItems: [
          { name: 'Tonkotsu', amount: '1200' },
          { name: 'Gyoza', amount: '600' },
        ],
      },
      'JPY'
    );

    expect(jpy.totalMinor).toBe(2000);
    expect(jpy.taxOrTipMinor).toBe(200);
    expect(jpy.items.map((i) => i.amountMinor)).toEqual([1200, 600]);
  });

  it('prorates tax/tip across itemized assignees with zero float drift and exact sum conservation', () => {
    // Item 1 (₹100.00) split between Aman & Riya -> ₹50.00 each
    // Item 2 (₹200.00) assigned to Karan -> ₹200.00
    // Total with ₹33.33 tax/tip = ₹333.33 (33333 paise)
    // Proportional target: Aman 1/6 (5555.5), Riya 1/6 (5555.5), Karan 4/6 (22222)
    const result = computeReceiptItemizedSplits({
      totalMinor: 33333,
      items: [
        { id: 'i1', amountMinor: 10000, assigneeIds: ['aman', 'riya'] },
        { id: 'i2', amountMinor: 20000, assigneeIds: ['karan'] },
      ],
      seedKey: 'bill-42',
    });

    expect(result.itemsSubtotalMinor).toBe(30000);
    expect(result.prorationDeltaMinor).toBe(3333);

    const sum = [...result.shares.values()].reduce((a, b) => a + b, 0);
    expect(sum).toBe(33333);
    expect(result.shares.get('karan')).toBe(22222);
    expect((result.shares.get('aman') ?? 0) + (result.shares.get('riya') ?? 0)).toBe(11111);
    for (const share of result.shares.values()) {
      expect(Number.isSafeInteger(share)).toBe(true);
    }
  });

  it('returns empty shares when no line items have assignees', () => {
    const empty = computeReceiptItemizedSplits({
      totalMinor: 5000,
      items: [{ id: 'i1', amountMinor: 5000, assigneeIds: [] }],
    });
    expect(empty.shares.size).toBe(0);
    expect(empty.prorationDeltaMinor).toBe(5000);
  });
});
