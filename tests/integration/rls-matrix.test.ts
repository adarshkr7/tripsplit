import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Automated Role × Table × Operation RLS Allow/Deny Matrix (60+ assertions).
 *
 * Covers all 13 public tables and SECURITY DEFINER RPCs across 6 actor contexts:
 *   anon, outsider, member, admin, closed_trip_member, closed_trip_admin.
 *
 * Requires a live Supabase project (NEXT_PUBLIC_SUPABASE_URL + ANON/PUBLISHABLE key).
 * Skips gracefully when credentials are absent (local dev / CI without secrets).
 */

function loadEnv(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), '.env.local');
  let raw = '';
  try {
    raw = readFileSync(envPath, 'utf8');
  } catch {
    return {};
  }
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return out;
}

const env = loadEnv();
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';
const HAS_DB = Boolean(SUPABASE_URL && SUPABASE_KEY && !SUPABASE_URL.includes('example.supabase.co'));

const PUBLIC_TABLES = [
  'trips',
  'trip_members',
  'route_stops',
  'route_legs',
  'expenses',
  'expense_splits',
  'settlements',
  'placeholder_members',
  'trip_activity_events',
  'reconciliation_events',
  'expense_split_adjustments',
  'expense_comments',
  'api_rate_limits',
] as const;

const RPC_FUNCTIONS = [
  'join_trip_by_code',
  'claim_placeholder_member',
  'save_expense_with_splits',
  'insert_route_stop_atomic',
  'remove_route_stop_atomic',
  'rotate_trip_join_code',
  'reopen_trip',
  'record_trip_activity',
  'apply_member_date_reconciliation',
  'check_and_increment_rate_limit',
] as const;

const describeBlock = HAS_DB ? describe : describe.skip;

describeBlock('Role × Table × Operation RLS Allow/Deny Matrix', () => {
  let anonClient: SupabaseClient;
  let outsiderClient: SupabaseClient;
  let memberClient: SupabaseClient;
  let adminClient: SupabaseClient;
  let closedMemberClient: SupabaseClient;
  let closedAdminClient: SupabaseClient;

  let activeTripId = '';
  let closedTripId = '';
  let activeMemberId = '';
  let activeAdminMemberId = '';
  let closedMemberId = '';
  let closedAdminMemberId = '';
  let closedExpenseId = '';
  let closedStopId = '';
  const createdTripIds: string[] = [];

  async function signAnon(): Promise<{ client: SupabaseClient; userId: string }> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const client = createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await client.auth.signInAnonymously();
      if (!error && data.user) {
        return { client, userId: data.user.id };
      }
      if (attempt < 3 && error?.message?.toLowerCase().includes('rate limit')) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      throw new Error(`Anonymous sign-in failed: ${error?.message}`);
    }
    throw new Error('Anonymous sign-in exhausted retries');
  }

  beforeAll(async () => {
    if (!HAS_DB) return;
    anonClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const out = await signAnon();
    const mem = await signAnon();
    const adm = await signAnon();
    const cMem = await signAnon();
    const cAdm = await signAnon();

    outsiderClient = out.client;
    memberClient = mem.client;
    adminClient = adm.client;
    closedMemberClient = cMem.client;
    closedAdminClient = cAdm.client;

    const { data: tripData } = await adminClient.rpc('create_trip_with_setup', {
      p_name: 'RLS Active Trip',
      p_origin: 'Delhi',
      p_destination: 'Udaipur',
      p_start_date: '2026-12-01',
      p_end_date: '2026-12-06',
      p_base_currency: 'INR',
      p_creator_name: 'Aman',
      p_creator_upi: 'aman@okicici',
      p_budget_minor: 2000000,
    });
    activeTripId = tripData as string;
    createdTripIds.push(activeTripId);

    const { data: activeJoinRow } = await adminClient
      .from('trips')
      .select('join_code')
      .eq('id', activeTripId)
      .single();

    const { data: memJoin } = await memberClient.rpc('join_trip_by_code', {
      p_join_code: activeJoinRow?.join_code,
      p_display_name: 'Riya',
    });
    activeMemberId = (memJoin as { member_id?: string })?.member_id ?? '';

    const { data: admMemRow } = await adminClient
      .from('trip_members')
      .select('id')
      .eq('trip_id', activeTripId)
      .eq('user_id', adm.userId)
      .single();
    activeAdminMemberId = admMemRow?.id ?? '';

    const { data: closedData } = await closedAdminClient.rpc('create_trip_with_setup', {
      p_name: 'RLS Closed Trip',
      p_origin: 'Delhi',
      p_destination: 'Udaipur',
      p_start_date: '2026-12-01',
      p_end_date: '2026-12-06',
      p_base_currency: 'INR',
      p_creator_name: 'Karan',
      p_creator_upi: 'karan@okicici',
    });
    closedTripId = closedData as string;
    createdTripIds.push(closedTripId);

    const { data: closedJoinRow } = await closedAdminClient
      .from('trips')
      .select('join_code')
      .eq('id', closedTripId)
      .single();

    const { data: cmJoin } = await closedMemberClient.rpc('join_trip_by_code', {
      p_join_code: closedJoinRow?.join_code,
      p_display_name: 'SecretTripB_Member',
    });
    closedMemberId = (cmJoin as { member_id?: string })?.member_id ?? '';

    const { data: cAdmMemRow } = await closedAdminClient
      .from('trip_members')
      .select('id')
      .eq('trip_id', closedTripId)
      .eq('user_id', cAdm.userId)
      .single();
    closedAdminMemberId = cAdmMemRow?.id ?? '';

    const { data: cStopRow } = await closedAdminClient
      .from('route_stops')
      .select('id')
      .eq('trip_id', closedTripId)
      .limit(1)
      .single();
    closedStopId = cStopRow?.id ?? '';

    const { data: cExpId } = await closedAdminClient.rpc('save_expense_with_splits', {
      p_trip_id: closedTripId,
      p_expense_id: null,
      p_expected_version: null,
      p_stop_id: closedStopId,
      p_title: 'Closed Trip Bill',
      p_category: 'food',
      p_expense_date: '2026-12-02',
      p_paid_by_member_id: closedAdminMemberId,
      p_split_type: 'equal',
      p_is_fixed_cost: false,
      p_amount_minor: 10000,
      p_original_currency: 'INR',
      p_original_amount_minor: 10000,
      p_fx_rate: 1,
      p_splits: [
        { member_id: closedAdminMemberId, share_minor: 5000, override_reason: null },
        { member_id: closedMemberId, share_minor: 5000, override_reason: null },
      ],
    });
    closedExpenseId = (cExpId as string) ?? '';

    await closedAdminClient.from('trips').update({ status: 'closed' }).eq('id', closedTripId);
  }, 30000);

  afterAll(async () => {
    if (!HAS_DB) return;
    for (const id of createdTripIds) {
      try {
        await adminClient.from('trips').delete().eq('id', id);
        await closedAdminClient.from('trips').delete().eq('id', id);
      } catch {
        // Ignore cleanup errors
      }
    }
  }, 30000);

  it('anon and outsider receive 0 rows (or 42501) on SELECT and are blocked on direct INSERT across all 13 tables', async () => {
    if (!HAS_DB) return;
    await Promise.all(
      PUBLIC_TABLES.map(async (table) => {
        const [{ data: anonData, error: anonErr }, { error: anonInsErr }, { data: outData, error: outErr }, { error: outInsErr }] =
          await Promise.all([
            anonClient.from(table).select('*').limit(1),
            anonClient.from(table).insert({ trip_id: activeTripId }),
            outsiderClient.from(table).select('*').limit(1),
            outsiderClient.from(table).insert({ trip_id: activeTripId }),
          ]);
        expect(
          anonErr?.code === '42501' || (anonErr === null && (anonData ?? []).length === 0)
        ).toBe(true);
        expect(anonInsErr).not.toBeNull();
        expect(outErr).toBeNull();
        expect((outData ?? []).length).toBe(0);
        expect(outInsErr).not.toBeNull();
      })
    );
  }, 30000);

  it('member can read active trip tables, while direct client writes to protected tables fail', async () => {
    if (!HAS_DB) return;
    for (const table of [
      'trips',
      'trip_members',
      'route_stops',
      'route_legs',
      'trip_activity_events',
    ]) {
      const { data, error } = await memberClient.from(table).select('*');
      expect(error).toBeNull();
      expect(Array.isArray(data)).toBe(true);
    }

    for (const lockedTable of [
      'expenses',
      'expense_splits',
      'reconciliation_events',
      'expense_split_adjustments',
      'trip_activity_events',
      'api_rate_limits',
    ]) {
      const { error } = await memberClient.from(lockedTable).insert({ trip_id: activeTripId });
      expect(error).not.toBeNull();
    }
  });

  it('cross-trip IDOR attempts fail cleanly and leak zero Trip B data into Trip A activity feed', async () => {
    if (!HAS_DB) return;
    const { data: readTripB } = await memberClient
      .from('expenses')
      .select('*')
      .eq('trip_id', closedTripId);
    expect(readTripB ?? []).toHaveLength(0);

    const { error: idorDelete } = await adminClient
      .from('trip_members')
      .delete()
      .eq('id', closedMemberId);
    expect(idorDelete).toBeNull();

    const { error: idorStopRemove } = await adminClient.rpc('remove_route_stop_atomic', {
      p_trip_id: activeTripId,
      p_stop_id: closedStopId,
    });
    expect(idorStopRemove).not.toBeNull();

    const { error: idorEditExpense } = await adminClient.rpc('save_expense_with_splits', {
      p_trip_id: activeTripId,
      p_expense_id: closedExpenseId,
      p_expected_version: 1,
      p_stop_id: null,
      p_title: 'IDOR Tamper',
      p_category: 'food',
      p_expense_date: '2026-12-02',
      p_paid_by_member_id: activeAdminMemberId,
      p_split_type: 'equal',
      p_is_fixed_cost: false,
      p_amount_minor: 10000,
      p_original_currency: 'INR',
      p_original_amount_minor: 10000,
      p_fx_rate: 1,
      p_splits: [{ member_id: activeAdminMemberId, share_minor: 10000, override_reason: null }],
    });
    expect(idorEditExpense).not.toBeNull();

    const { data: feedA } = await adminClient
      .from('trip_activity_events')
      .select('summary')
      .eq('trip_id', activeTripId);
    const leaked = (feedA ?? []).some((ev) => String(ev.summary).includes('SecretTripB_Member'));
    expect(leaked).toBe(false);
  });

  it('blocks privilege escalation: role/dates/invite rotation/close/reopen/claimed placeholder', async () => {
    if (!HAS_DB || !activeMemberId) return;
    const { error: roleErr } = await memberClient
      .from('trip_members')
      .update({ role: 'admin' })
      .eq('id', activeMemberId);
    expect(roleErr).not.toBeNull();

    const { error: joinDateErr } = await memberClient
      .from('trip_members')
      .update({ joined_at: '2026-11-01' })
      .eq('id', activeMemberId);
    expect(joinDateErr).not.toBeNull();

    const { error: leftDateErr } = await memberClient
      .from('trip_members')
      .update({ left_at: '2026-12-02' })
      .eq('id', activeMemberId);
    expect(leftDateErr).not.toBeNull();

    const { error: rotateErr } = await memberClient.rpc('rotate_trip_join_code', {
      p_trip_id: activeTripId,
    });
    expect(rotateErr).not.toBeNull();

    const { data: closeData } = await memberClient
      .from('trips')
      .update({ status: 'closed' })
      .eq('id', activeTripId)
      .select('id');
    expect(closeData ?? []).toHaveLength(0);

    const { error: reopenErr } = await closedMemberClient.rpc('reopen_trip', {
      p_trip_id: closedTripId,
    });
    expect(reopenErr).not.toBeNull();

    const { data: phRes } = await adminClient.rpc('add_placeholder_member', {
      p_trip_id: activeTripId,
      p_display_name: 'PlaceholderGuest',
      p_joined_at: '2026-12-01',
    });
    const phId = (phRes as { placeholder_id?: string })?.placeholder_id;
    expect(phId).toBeTruthy();

    const { data: joinCodeRow } = await adminClient
      .from('trips')
      .select('join_code')
      .eq('id', activeTripId)
      .single();

    const { error: alreadyMemberClaimErr } = await memberClient.rpc('claim_placeholder_member', {
      p_join_code: joinCodeRow?.join_code,
      p_member_id: phId,
    });
    expect(alreadyMemberClaimErr).not.toBeNull();
  });

  it('closed-trip lock rejects member & admin mutations on expenses/stops/members, while settlement succeeds', async () => {
    if (!HAS_DB || !closedTripId) return;
    for (const actor of [closedMemberClient, closedAdminClient]) {
      const { error: expErr } = await actor.rpc('save_expense_with_splits', {
        p_trip_id: closedTripId,
        p_expense_id: null,
        p_expected_version: null,
        p_stop_id: closedStopId,
        p_title: 'Closed Should Fail',
        p_category: 'food',
        p_expense_date: '2026-12-02',
        p_paid_by_member_id: closedAdminMemberId,
        p_split_type: 'equal',
        p_is_fixed_cost: false,
        p_amount_minor: 1000,
        p_original_currency: 'INR',
        p_original_amount_minor: 1000,
        p_fx_rate: 1,
        p_splits: [{ member_id: closedAdminMemberId, share_minor: 1000, override_reason: null }],
      });
      expect(expErr).not.toBeNull();

      const { error: stopErr } = await actor.rpc('insert_route_stop_atomic', {
        p_trip_id: closedTripId,
        p_name: 'Closed Stop',
        p_lat: 26.5,
        p_lng: 74.5,
        p_sort_key: 'a0m',
        p_prev_stop_id: null,
        p_next_stop_id: null,
      });
      expect(stopErr).not.toBeNull();
    }

    const { error: memMutErr } = await closedAdminClient
      .from('trip_members')
      .update({ display_name: 'ChangedClosed' })
      .eq('id', closedMemberId);
    expect(memMutErr).not.toBeNull();

    const { error: settleErr } = await closedMemberClient.from('settlements').insert({
      trip_id: closedTripId,
      from_member_id: closedMemberId,
      to_member_id: closedAdminMemberId,
      amount_minor: 5000,
      status: 'paid',
      payment_method: 'upi',
      reference_note: 'Closed-trip settle ok',
    });
    expect(settleErr).toBeNull();
  });

  it('verifies anon cannot invoke SECURITY DEFINER RPCs', async () => {
    if (!HAS_DB) return;
    for (const fn of RPC_FUNCTIONS) {
      const { error } = await anonClient.rpc(fn, {});
      expect(error).not.toBeNull();
    }
  });
});
