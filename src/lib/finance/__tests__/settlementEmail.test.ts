import { describe, expect, it } from 'vitest';
import { formatSettlementEmail } from '../settlementEmail';
import type { MemberBalance, SettlementRecord, TransferInstruction, TripMember } from '../types';

const members: TripMember[] = [
  { id: 'm1', trip_id: 't1', user_id: 'u1', display_name: 'Aman', role: 'admin', upi_id: 'aman@upi', joined_at: '2026-12-01', left_at: null, status: 'active' },
  { id: 'm2', trip_id: 't1', user_id: 'u2', display_name: 'Riya', role: 'member', upi_id: 'riya@upi', joined_at: '2026-12-01', left_at: null, status: 'active' },
  { id: 'm3', trip_id: 't1', user_id: 'u3', display_name: 'Neha', role: 'member', upi_id: null, joined_at: '2026-12-04', left_at: null, status: 'active' },
];

const balances: MemberBalance[] = [
  { memberId: 'm1', displayName: 'Aman', upiId: 'aman@upi', paidMinor: 1050000, consumedMinor: 330000, expensePaidMinor: 1050000, expenseConsumedMinor: 330000, settlementsSentMinor: 0, settlementsReceivedMinor: 0, netMinor: 720000 },
  { memberId: 'm2', displayName: 'Riya', upiId: 'riya@upi', paidMinor: 240000, consumedMinor: 590000, expensePaidMinor: 240000, expenseConsumedMinor: 590000, settlementsSentMinor: 0, settlementsReceivedMinor: 0, netMinor: -350000 },
  { memberId: 'm3', displayName: 'Neha', upiId: null, paidMinor: 0, consumedMinor: 330000, expensePaidMinor: 0, expenseConsumedMinor: 330000, settlementsSentMinor: 0, settlementsReceivedMinor: 0, netMinor: -330000 },
];

const transfers: TransferInstruction[] = [
  { fromMemberId: 'm2', fromName: 'Riya', toMemberId: 'm1', toName: 'Aman', toUpiId: 'aman@upi', amountMinor: 350000 },
  { fromMemberId: 'm3', fromName: 'Neha', toMemberId: 'm1', toName: 'Aman', toUpiId: null, amountMinor: 330000 },
];

const settlements: SettlementRecord[] = [
  { id: 's1', trip_id: 't1', from_member_id: 'm2', to_member_id: 'm1', amount_minor: 350000, status: 'paid', payment_method: 'upi', reference_note: 'UPI', paid_at: '2026-12-07T10:00:00Z' },
];

describe('formatSettlementEmail', () => {
  it('generates a plain-text summary with integer minor units', () => {
    const { subject, body } = formatSettlementEmail({
      tripName: 'Rajasthan Trip (Demo)',
      baseCurrency: 'INR',
      totalSpendMinor: 1260000,
      members,
      balances,
      transfers,
      settlements,
      preparedBy: 'Aman',
      preparedAt: '2026-12-07T18:00:00Z',
    });

    expect(subject).toContain('Rajasthan Trip (Demo)');
    expect(subject).toContain('₹12,600.00');
    // Per-person lines
    expect(body).toContain('Aman — paid ₹10,500.00, consumed ₹3,300.00 → owed +₹7,200.00');
    expect(body).toContain('Riya — paid ₹2,400.00, consumed ₹5,900.00 → owes -₹3,500.00');
    // Exact transfer lines
    expect(body).toContain('1. Riya pays Aman ₹3,500.00 (UPI: aman@upi)');
    expect(body).toContain('2. Neha pays Aman ₹3,300.00');
    // Recorded settlement
    expect(body).toContain('Riya → Aman: ₹3,500.00 (upi) on 2026-12-07');
    // No floats anywhere
    expect(body).not.toMatch(/\d+\.\d{3,}/);
    expect(body).not.toMatch(/33\.333/);
  });

  it('handles zero transfers', () => {
    const { body } = formatSettlementEmail({
      tripName: 'T',
      baseCurrency: 'INR',
      totalSpendMinor: 0,
      members,
      balances: [],
      transfers: [],
      settlements: [],
      preparedBy: 'Aman',
      preparedAt: '2026-12-01',
    });
    expect(body).toContain('No transfers needed — all balances are zero.');
  });
});
