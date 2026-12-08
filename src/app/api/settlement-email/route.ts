import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardAuthenticatedAiRoute } from '@/lib/security/apiGuard';
import { requireJsonContentType } from '@/lib/security/requestGuards';
import { computeSettlementAnalysis } from '@/lib/finance/settlement';
import { formatSettlementEmail, buildMailto } from '@/lib/finance/settlementEmail';
import type { Expense, ExpenseSplit, SettlementRecord, ExpenseSplitAdjustment, TripMember } from '@/lib/finance/types';

const BodySchema = z.object({
  tripId: z.string().uuid(),
  to: z.string().email().optional(),
});

const RESEND_API_URL = 'https://api.resend.com/emails';

type Row = Record<string, unknown>;

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const ctErr = requireJsonContentType(req);
  if (ctErr) return ctErr;
  let body: { tripId: string; to?: string };
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const guard = await guardAuthenticatedAiRoute({
    req,
    tripId: body.tripId,
    bucketPrefix: 'settlement-email',
    maxRequests: 10,
    windowSeconds: 900,
  });
  if (!guard.ok) return guard.response;

  const { supabase, userId } = guard;

  const { data: trip, error: tripErr } = await supabase
    .from('trips')
    .select('name, base_currency')
    .eq('id', body.tripId)
    .maybeSingle();

  if (tripErr || !trip) {
    return NextResponse.json({ error: 'Trip not found or access denied.' }, { status: 403 });
  }

  const recipientEmail = body.to ?? null;

  const { data: membersRaw, error: membersErr } = await supabase
    .from('trip_members')
    .select('id, trip_id, user_id, display_name, role, upi_id, email, joined_at, left_at, status')
    .eq('trip_id', body.tripId);

  if (membersErr) {
    return NextResponse.json({ error: 'Unable to load trip members.' }, { status: 500 });
  }

  const membersRows = (membersRaw ?? []) as Row[];
  const myMember = membersRows.find((m) => m.user_id === userId);
  const toEmail = recipientEmail ?? (myMember?.email as string | null) ?? null;
  if (!toEmail) {
    return NextResponse.json(
      {
        error: 'No email address available. Add your email in the Members tab, or provide a `to` address.',
        mailto: buildMailto('', `TripSplit settlement — ${trip.name}`, ''),
      },
      { status: 400 }
    );
  }

  const members: TripMember[] = membersRows.map((m) => ({
    id: String(m.id),
    trip_id: String(m.trip_id),
    user_id: String(m.user_id ?? ''),
    display_name: String(m.display_name),
    role: m.role as 'admin' | 'member',
    upi_id: m.upi_id as string | null,
    joined_at: String(m.joined_at),
    left_at: m.left_at as string | null,
    status: m.status as 'active' | 'left',
  }));

  const { data: expensesRaw, error: expensesErr } = await supabase
    .from('expenses')
    .select('*')
    .eq('trip_id', body.tripId);
  if (expensesErr) {
    return NextResponse.json(
      { error: 'Unable to load trip expenses for settlement summary.' },
      { status: 500 }
    );
  }
  const expenseIds = (expensesRaw ?? []).map((e: Row) => String(e.id));

  let splitsRaw: Row[] = [];
  if (expenseIds.length > 0) {
    const { data, error: splitsErr } = await supabase
      .from('expense_splits')
      .select('*')
      .in('expense_id', expenseIds);
    if (splitsErr) {
      return NextResponse.json(
        { error: 'Unable to load expense splits for settlement summary.' },
        { status: 500 }
      );
    }
    splitsRaw = (data ?? []) as Row[];
  }

  const [{ data: adjustmentsRaw, error: adjustmentsErr }, { data: settlementsRaw, error: settlementsErr }] =
    await Promise.all([
      supabase.from('expense_split_adjustments').select('*').eq('trip_id', body.tripId),
      supabase.from('settlements').select('*').eq('trip_id', body.tripId),
    ]);

  if (adjustmentsErr || settlementsErr) {
    return NextResponse.json(
      { error: 'Unable to load adjustments or settlements for settlement summary.' },
      { status: 500 }
    );
  }

  const expenses: Expense[] = (expensesRaw ?? []).map((e: Row) => ({
    id: String(e.id),
    trip_id: String(e.trip_id),
    stop_id: e.stop_id as string | null,
    title: String(e.title),
    category: e.category as Expense['category'],
    expense_date: String(e.expense_date),
    paid_by_member_id: String(e.paid_by_member_id),
    split_type: e.split_type as Expense['split_type'],
    is_fixed_cost: Boolean(e.is_fixed_cost),
    amount_minor: Number(e.amount_minor),
    original_currency: String(e.original_currency),
    original_amount_minor: Number(e.original_amount_minor),
    fx_rate: Number(e.fx_rate),
    version: Number(e.version),
    created_at: String(e.created_at),
  }));
  const splits: ExpenseSplit[] = (splitsRaw ?? []).map((s: Row) => ({
    id: String(s.id),
    expense_id: String(s.expense_id),
    member_id: String(s.member_id),
    share_minor: Number(s.share_minor),
    override_reason: s.override_reason as ExpenseSplit['override_reason'],
  }));
  const adjustments: ExpenseSplitAdjustment[] = (adjustmentsRaw ?? []).map((a: Row) => ({
    id: String(a.id),
    reconciliation_event_id: String(a.reconciliation_event_id),
    trip_id: String(a.trip_id),
    expense_id: String(a.expense_id),
    member_id: String(a.member_id),
    delta_minor: Number(a.delta_minor),
    created_at: String(a.created_at),
  }));
  const settlements: SettlementRecord[] = (settlementsRaw ?? []).map((s: Row) => ({
    id: String(s.id),
    trip_id: String(s.trip_id),
    from_member_id: String(s.from_member_id),
    to_member_id: String(s.to_member_id),
    amount_minor: Number(s.amount_minor),
    status: s.status as SettlementRecord['status'],
    payment_method: s.payment_method as SettlementRecord['payment_method'],
    reference_note: s.reference_note as string | null,
    paid_at: String(s.paid_at),
  }));

  const analysis = computeSettlementAnalysis(
    members,
    expenses,
    splits,
    settlements,
    adjustments
  );

  const email = formatSettlementEmail({
    tripName: trip.name,
    baseCurrency: trip.base_currency,
    totalSpendMinor: analysis.totalTripSpendMinor,
    members,
    balances: analysis.balances,
    transfers: analysis.transfers,
    settlements,
    preparedBy: (myMember?.display_name as string | undefined) ?? 'Member',
    preparedAt: new Date().toISOString(),
  });

  const resendApiKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.RESEND_FROM ?? 'TripSplit <onboarding@resend.dev>';

  if (resendApiKey) {
    try {
      const res = await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [toEmail],
          subject: email.subject,
          text: email.body,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return NextResponse.json(
          { error: `Email service rejected the request (${res.status}).`, detail: errText.slice(0, 300) },
          { status: 502 }
        );
      }

      const sent = await res.json().catch(() => ({}));
      return NextResponse.json({
        ok: true,
        sent: true,
        method: 'resend',
        to: toEmail,
        messageId: (sent as Record<string, unknown>).id ?? null,
      });
    } catch {
      // Fall through to mailto fallback on network failure.
    }
  }

  // Graceful mailto fallback when Resend is not configured or unreachable.
  return NextResponse.json({
    ok: true,
    sent: false,
    method: 'mailto',
    to: toEmail,
    mailto: buildMailto(toEmail, email.subject, email.body),
    subject: email.subject,
    body: email.body,
  });
}

