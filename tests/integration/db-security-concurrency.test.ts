import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateJitteredKeyBetween } from '../../src/lib/finance/fractional';

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  const raw = readFileSync(envPath, 'utf8');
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
const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY =
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

async function createAuthedAnonClient(): Promise<{ client: SupabaseClient; userId: string }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.signInAnonymously();
    if (!error && data.user) {
      return { client, userId: data.user.id };
    }
    if (attempt < 4 && error?.message?.toLowerCase().includes('rate limit')) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    throw new Error(`Anonymous sign-in failed: ${error?.message}`);
  }
  throw new Error('Anonymous sign-in exhausted retries');
}

const sessionCache: Array<{ client: SupabaseClient; userId: string }> = [];
async function getSessionAt(idx: number): Promise<{ client: SupabaseClient; userId: string }> {
  while (sessionCache.length <= idx) {
    sessionCache.push(await createAuthedAnonClient());
  }
  return sessionCache[idx];
}

describe('P0: PostgreSQL RLS Security, Atomic RPCs, Rollback & Concurrency', () => {
  let adminClient: SupabaseClient;
  let memberClient: SupabaseClient;
  let outsiderClient: SupabaseClient;
  let adminUid = '';
  let memberUid = '';
  let outsiderUid = '';
  const createdTripIds: string[] = [];

  beforeAll(async () => {
    const a = await getSessionAt(0);
    const b = await getSessionAt(1);
    const c = await getSessionAt(2);
    adminClient = a.client;
    adminUid = a.userId;
    memberClient = b.client;
    memberUid = b.userId;
    outsiderClient = c.client;
    outsiderUid = c.userId;
  }, 30000);

  afterAll(async () => {
    for (const id of createdTripIds) {
      await adminClient.from('trips').delete().eq('id', id);
    }
  }, 20000);

  it('Proves multi-user RLS isolation and blocks frontend privilege escalation', async () => {
    // 1. Admin creates trip
    const { data: tripId, error: createErr } = await adminClient.rpc('create_trip_with_setup', {
      p_name: 'Security Audit Trip',
      p_origin: 'Delhi',
      p_destination: 'Udaipur',
      p_start_date: '2026-12-01',
      p_end_date: '2026-12-06',
      p_base_currency: 'INR',
      p_creator_name: 'Aman',
      p_creator_upi: 'aman@okicici',
      p_budget_minor: 2000000,
      p_origin_lat: 28.6139,
      p_origin_lng: 77.209,
      p_dest_lat: 24.5854,
      p_dest_lng: 73.7125,
      p_initial_mode: 'train',
    });
    expect(createErr).toBeNull();
    expect(tripId).toBeTruthy();
    createdTripIds.push(tripId as string);

    const { data: tripRow } = await adminClient
      .from('trips')
      .select('*')
      .eq('id', tripId)
      .single();
    expect(tripRow).toBeTruthy();

    // 2. Outsider cannot read trip, stops, members, or expenses
    const outTrip = await outsiderClient.from('trips').select('*').eq('id', tripId);
    expect(outTrip.data).toEqual([]);
    const outStops = await outsiderClient.from('route_stops').select('*').eq('trip_id', tripId);
    expect(outStops.data).toEqual([]);

    // 3. Outsider cannot bypass join_code by directly inserting themselves as Admin into trip_members
    const rogueInsert = await outsiderClient.from('trip_members').insert({
      trip_id: tripId,
      user_id: outsiderUid,
      display_name: 'RogueAdmin',
      role: 'admin',
      joined_at: '2026-12-01',
      status: 'active',
    });
    expect(rogueInsert.error).not.toBeNull();

    // 4. Demo sandbox isolation: Outsider cannot access Admin's cloned demo trip
    const { data: demoId, error: demoErr } = await adminClient.rpc('clone_rajasthan_demo');
    expect(demoErr).toBeNull();
    createdTripIds.push(demoId as string);
    const outDemo = await outsiderClient.from('trips').select('*').eq('id', demoId);
    expect(outDemo.data).toEqual([]);

    // 5. Member joins legitimately via join_trip_by_code on Day 4
    const { data: joinData, error: joinErr } = await memberClient.rpc('join_trip_by_code', {
      p_join_code: tripRow.join_code,
      p_display_name: 'Neha',
      p_upi_id: 'neha@okaxis',
      p_joined_at: '2026-12-04',
    });
    expect(joinErr).toBeNull();
    const nehaMemberId = joinData.member_id as string;

    // 6. Frontend role manipulation attempt: Member tries promoting self to 'admin' or backdating joined_at
    const escalateRole = await memberClient
      .from('trip_members')
      .update({ role: 'admin' })
      .eq('id', nehaMemberId);
    expect(escalateRole.error).not.toBeNull();
    expect(escalateRole.error?.message).toContain('FORBIDDEN');

    const backdateJoin = await memberClient
      .from('trip_members')
      .update({ joined_at: '2026-12-01' })
      .eq('id', nehaMemberId);
    expect(backdateJoin.error).not.toBeNull();

    // Member CAN update their own display_name / upi_id
    const safeUpiUpdate = await memberClient
      .from('trip_members')
      .update({ upi_id: 'neha.new@okaxis' })
      .eq('id', nehaMemberId);
    expect(safeUpiUpdate.error).toBeNull();

    // 7. Member cannot close the trip or mark Admin as left (Admin-only controls)
    const memberClose = await memberClient
      .from('trips')
      .update({ status: 'closed' })
      .eq('id', tripId)
      .select('id');
    expect(memberClose.data ?? []).toHaveLength(0);

    const { data: adminMember } = await adminClient
      .from('trip_members')
      .select('id')
      .eq('trip_id', tripId)
      .eq('user_id', adminUid)
      .single();

    const memberKickAdmin = await memberClient
      .from('trip_members')
      .update({ left_at: '2026-12-02', status: 'left' })
      .eq('id', adminMember!.id)
      .select('id');
    expect(memberKickAdmin.data ?? []).toHaveLength(0);

    // 8. Non-admin member cannot force a late-joiner override on Day 2 expense
    const nonAdminOverride = await memberClient.rpc('save_expense_with_splits', {
      p_trip_id: tripId,
      p_expense_id: null,
      p_expected_version: null,
      p_stop_id: null,
      p_title: 'Sneaky Day 2 Override',
      p_category: 'food',
      p_expense_date: '2026-12-02',
      p_paid_by_member_id: nehaMemberId,
      p_split_type: 'equal',
      p_is_fixed_cost: false,
      p_amount_minor: 10000,
      p_original_currency: 'INR',
      p_original_amount_minor: 10000,
      p_fx_rate: 1,
      p_splits: [
        { member_id: adminMember!.id, share_minor: 5000, override_reason: null },
        { member_id: nehaMemberId, share_minor: 5000, override_reason: 'late_joiner_override' },
      ],
      p_actor_member_id: nehaMemberId,
    });
    expect(nonAdminOverride.error).not.toBeNull();
    expect(nonAdminOverride.error?.message).toContain('FORBIDDEN');

    // Direct tampering on expenses/expense_splits tables is blocked by RLS
    const directExpInsert = await memberClient.from('expenses').insert({
      trip_id: tripId,
      title: 'Bypass RPC',
      category: 'food',
      expense_date: '2026-12-04',
      paid_by_member_id: nehaMemberId,
      amount_minor: 10000,
      original_amount_minor: 10000,
    });
    expect(directExpInsert.error).not.toBeNull();

    // 9. Admin closes trip; further route/expense mutations by Member are rejected
    const adminClose = await adminClient
      .from('trips')
      .update({ status: 'closed', version: tripRow.version + 1 })
      .eq('id', tripId)
      .eq('version', tripRow.version);
    expect(adminClose.error).toBeNull();

    const closedExpense = await memberClient.rpc('save_expense_with_splits', {
      p_trip_id: tripId,
      p_expense_id: null,
      p_expected_version: null,
      p_stop_id: null,
      p_title: 'After Close',
      p_category: 'food',
      p_expense_date: '2026-12-05',
      p_paid_by_member_id: nehaMemberId,
      p_split_type: 'equal',
      p_is_fixed_cost: false,
      p_amount_minor: 10000,
      p_original_currency: 'INR',
      p_original_amount_minor: 10000,
      p_fx_rate: 1,
      p_splits: [{ member_id: nehaMemberId, share_minor: 10000, override_reason: null }],
      p_actor_member_id: nehaMemberId,
    });
    expect(closedExpense.error?.message).toContain('Trip is closed');

    const closedStop = await memberClient.rpc('insert_route_stop_atomic', {
      p_trip_id: tripId,
      p_name: 'Pushkar',
      p_lat: 26.48,
      p_lng: 74.55,
      p_sort_key: 'a0V',
      p_prev_stop_id: null,
      p_next_stop_id: null,
    });
    expect(closedStop.error?.message).toContain('Trip is closed');
    void memberUid;
  }, 30000);

  it('Tests atomic expense rollback, mid-route stop insertion, settlements & concurrent optimistic locking', async () => {
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const endIso = new Date(now.getTime() + 5 * 86_400_000).toISOString().slice(0, 10);
    const { data: tripId, error: createErr } = await adminClient.rpc('create_trip_with_setup', {
      p_name: 'Concurrency & Atomicity Trip',
      p_origin: 'Jaipur',
      p_destination: 'Pushkar',
      p_start_date: todayIso,
      p_end_date: endIso,
      p_base_currency: 'INR',
      p_creator_name: 'Aman',
      p_creator_upi: 'aman@okicici',
    });
    expect(createErr).toBeNull();
    createdTripIds.push(tripId as string);

    const { data: tripRow } = await adminClient.from('trips').select('*').eq('id', tripId).single();
    const { data: joinData } = await memberClient.rpc('join_trip_by_code', {
      p_join_code: tripRow.join_code,
      p_display_name: 'Riya',
      p_upi_id: 'riya@okaxis',
      p_joined_at: todayIso,
    });

    const { data: members } = await adminClient
      .from('trip_members')
      .select('*')
      .eq('trip_id', tripId);
    const aman = members!.find((m) => m.display_name === 'Aman')!;
    const riya = members!.find((m) => m.id === joinData.member_id)!;

    // 1. Atomic rollback: mismatched split sum must leave 0 expense rows
    const badSplit = await adminClient.rpc('save_expense_with_splits', {
      p_trip_id: tripId,
      p_expense_id: null,
      p_expected_version: null,
      p_stop_id: null,
      p_title: 'Invalid Sum',
      p_category: 'food',
      p_expense_date: todayIso,
      p_paid_by_member_id: aman.id,
      p_split_type: 'exact',
      p_is_fixed_cost: false,
      p_amount_minor: 10000,
      p_original_currency: 'INR',
      p_original_amount_minor: 10000,
      p_fx_rate: 1,
      p_splits: [
        { member_id: aman.id, share_minor: 5000, override_reason: null },
        { member_id: riya.id, share_minor: 4999, override_reason: null },
      ],
    });
    expect(badSplit.error?.message).toContain('does not equal expense total');
    const { data: afterRollback } = await adminClient
      .from('expenses')
      .select('id')
      .eq('trip_id', tripId);
    expect(afterRollback).toEqual([]);

    // 2. Atomic mid-route stop insertion & concurrent stop inserts into same gap
    const { data: initStops } = await adminClient
      .from('route_stops')
      .select('*')
      .eq('trip_id', tripId)
      .order('sort_key');
    expect(initStops).toHaveLength(2);

    const ajmerKey = generateJitteredKeyBetween(initStops![0].sort_key, initStops![1].sort_key);
    const { data: ajmerId, error: insStopErr } = await adminClient.rpc('insert_route_stop_atomic', {
      p_trip_id: tripId,
      p_name: 'Ajmer',
      p_lat: 26.4499,
      p_lng: 74.6399,
      p_sort_key: ajmerKey,
      p_prev_stop_id: initStops![0].id,
      p_next_stop_id: initStops![1].id,
      p_mode_from_prev: 'car',
      p_mode_to_next: 'bike',
    });
    expect(insStopErr).toBeNull();
    expect(ajmerId).toBeTruthy();

    const { data: legs } = await adminClient.from('route_legs').select('*').eq('trip_id', tripId);
    expect(legs).toHaveLength(2);
    expect(legs!.some((l) => l.from_stop_id === initStops![0].id && l.to_stop_id === ajmerId)).toBe(true);
    expect(legs!.some((l) => l.from_stop_id === ajmerId && l.to_stop_id === initStops![1].id)).toBe(true);

    // 3. Concurrent expense creation by Admin & Member simultaneously (zero data loss)
    const [expRes1, expRes2] = await Promise.all([
      adminClient.rpc('save_expense_with_splits', {
        p_trip_id: tripId,
        p_expense_id: null,
        p_expected_version: null,
        p_stop_id: ajmerId,
        p_title: 'Concurrent Lunch',
        p_category: 'food',
        p_expense_date: todayIso,
        p_paid_by_member_id: aman.id,
        p_split_type: 'equal',
        p_is_fixed_cost: false,
        p_amount_minor: 100000,
        p_original_currency: 'INR',
        p_original_amount_minor: 100000,
        p_fx_rate: 1,
        p_splits: [
          { member_id: aman.id, share_minor: 50000, override_reason: null },
          { member_id: riya.id, share_minor: 50000, override_reason: null },
        ],
      }),
      memberClient.rpc('save_expense_with_splits', {
        p_trip_id: tripId,
        p_expense_id: null,
        p_expected_version: null,
        p_stop_id: ajmerId,
        p_title: 'Concurrent Cab',
        p_category: 'transport',
        p_expense_date: todayIso,
        p_paid_by_member_id: riya.id,
        p_split_type: 'equal',
        p_is_fixed_cost: false,
        p_amount_minor: 40000,
        p_original_currency: 'INR',
        p_original_amount_minor: 40000,
        p_fx_rate: 1,
        p_splits: [
          { member_id: aman.id, share_minor: 20000, override_reason: null },
          { member_id: riya.id, share_minor: 20000, override_reason: null },
        ],
      }),
    ]);
    expect(expRes1.error).toBeNull();
    expect(expRes2.error).toBeNull();

    // 4. Concurrent optimistic-locking race on the same expense (exactly 1 wins, 1 hits CONFLICT)
    const expId1 = expRes1.data as string;
    const [raceA, raceB] = await Promise.all([
      adminClient.rpc('save_expense_with_splits', {
        p_trip_id: tripId,
        p_expense_id: expId1,
        p_expected_version: 1,
        p_stop_id: ajmerId,
        p_title: 'Lunch Edit A',
        p_category: 'food',
        p_expense_date: todayIso,
        p_paid_by_member_id: aman.id,
        p_split_type: 'equal',
        p_is_fixed_cost: false,
        p_amount_minor: 100000,
        p_original_currency: 'INR',
        p_original_amount_minor: 100000,
        p_fx_rate: 1,
        p_splits: [
          { member_id: aman.id, share_minor: 50000, override_reason: null },
          { member_id: riya.id, share_minor: 50000, override_reason: null },
        ],
      }),
      memberClient.rpc('save_expense_with_splits', {
        p_trip_id: tripId,
        p_expense_id: expId1,
        p_expected_version: 1,
        p_stop_id: ajmerId,
        p_title: 'Lunch Edit B',
        p_category: 'food',
        p_expense_date: todayIso,
        p_paid_by_member_id: aman.id,
        p_split_type: 'equal',
        p_is_fixed_cost: false,
        p_amount_minor: 100000,
        p_original_currency: 'INR',
        p_original_amount_minor: 100000,
        p_fx_rate: 1,
        p_splits: [
          { member_id: aman.id, share_minor: 50000, override_reason: null },
          { member_id: riya.id, share_minor: 50000, override_reason: null },
        ],
      }),
    ]);

    const successes = [raceA, raceB].filter((r) => !r.error);
    const conflicts = [raceA, raceB].filter((r) => r.error?.message.includes('CONFLICT'));
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(1);

    // 5. Concurrent optimistic-locking race on route_stops
    const [stopRaceA, stopRaceB] = await Promise.all([
      adminClient
        .from('route_stops')
        .update({ notes: 'Note A', version: 2 })
        .eq('id', ajmerId)
        .eq('version', 1)
        .select('id'),
      memberClient
        .from('route_stops')
        .update({ notes: 'Note B', version: 2 })
        .eq('id', ajmerId)
        .eq('version', 1)
        .select('id'),
    ]);
    const stopWinners = [stopRaceA.data?.length ?? 0, stopRaceB.data?.length ?? 0];
    expect(stopWinners.sort()).toEqual([0, 1]);

    // 6. Settlement persistence
    const { error: settleErr } = await memberClient.from('settlements').insert({
      trip_id: tripId,
      from_member_id: riya.id,
      to_member_id: aman.id,
      amount_minor: 30000,
      status: 'paid',
      payment_method: 'upi',
      reference_note: 'UTR123456',
    });
    expect(settleErr).toBeNull();
  }, 30000);
});

describe('Tier 0 DB Enhancements: Append-Only Reconciliation, Rate Limiter & Lifecycle Guards', () => {
  it('Tests apply_member_date_reconciliation, rate limiter RPC, and admin/member deletion guards', async () => {
    const { client: adminSb } = await getSessionAt(0);
    const { client: memberSb } = await getSessionAt(1);

    const { data: tripId } = await adminSb.rpc('create_trip_with_setup', {
      p_name: 'Tier0 Ledger Test',
      p_origin: 'Delhi',
      p_destination: 'Jaipur',
      p_start_date: '2026-12-01',
      p_end_date: '2026-12-05',
      p_base_currency: 'INR',
      p_creator_name: 'Aman',
    });
    expect(tripId).toBeTruthy();

    try {
      const { data: tripRow } = await adminSb.from('trips').select('*').eq('id', tripId).single();
      const { data: joinRes } = await memberSb.rpc('join_trip_by_code', {
        p_join_code: tripRow.join_code,
        p_display_name: 'Neha',
        p_joined_at: '2026-12-04',
      });
      const nehaId = joinRes.member_id as string;

      const { data: members } = await adminSb.from('trip_members').select('*').eq('trip_id', tripId);
      const aman = members!.find((m) => m.display_name === 'Aman')!;

      // Create Day 1 expense split 100% to Aman (Neha joined Day 4)
      const { data: expId } = await adminSb.rpc('save_expense_with_splits', {
        p_trip_id: tripId,
        p_expense_id: null,
        p_expected_version: null,
        p_stop_id: null,
        p_title: 'Day 1 Hotel',
        p_category: 'stay',
        p_expense_date: '2026-12-01',
        p_paid_by_member_id: aman.id,
        p_split_type: 'equal',
        p_is_fixed_cost: true,
        p_amount_minor: 100000,
        p_original_currency: 'INR',
        p_original_amount_minor: 100000,
        p_fx_rate: 1,
        p_splits: [{ member_id: aman.id, share_minor: 100000, override_reason: null }],
      });

      // 1. Non-admin member cannot invoke apply_member_date_reconciliation
      const nonAdminRecon = await memberSb.rpc('apply_member_date_reconciliation', {
        p_trip_id: tripId,
        p_target_member_id: nehaId,
        p_new_joined_at: '2026-12-01',
        p_new_left_at: null,
        p_reason: 'Sneak',
        p_adjustments: [
          { expense_id: expId, member_id: aman.id, delta_minor: -50000 },
          { expense_id: expId, member_id: nehaId, delta_minor: 50000 },
        ],
      });
      expect(nonAdminRecon.error?.message).toContain('FORBIDDEN');

      // 2. Non-zero-sum adjustment rejected atomically
      const badSumRecon = await adminSb.rpc('apply_member_date_reconciliation', {
        p_trip_id: tripId,
        p_target_member_id: nehaId,
        p_new_joined_at: '2026-12-01',
        p_new_left_at: null,
        p_reason: 'Bad sum',
        p_adjustments: [
          { expense_id: expId, member_id: aman.id, delta_minor: -40000 },
          { expense_id: expId, member_id: nehaId, delta_minor: 50000 },
        ],
      });
      expect(badSumRecon.error?.message).toContain('Zero-sum invariant violated');

      // 3. Valid zero-sum reconciliation succeeds & preserves original expense_splits row
      const { data: revId, error: revErr } = await adminSb.rpc('apply_member_date_reconciliation', {
        p_trip_id: tripId,
        p_target_member_id: nehaId,
        p_new_joined_at: '2026-12-01',
        p_new_left_at: null,
        p_reason: 'Neha arrived Day 1',
        p_adjustments: [
          { expense_id: expId, member_id: aman.id, delta_minor: -50000 },
          { expense_id: expId, member_id: nehaId, delta_minor: 50000 },
        ],
      });
      expect(revErr).toBeNull();
      expect(revId).toBeTruthy();

      const { data: origSplits } = await adminSb
        .from('expense_splits')
        .select('*')
        .eq('expense_id', expId);
      expect(origSplits).toHaveLength(1);
      expect(origSplits![0].share_minor).toBe(100000); // Strictly immutable!

      const { data: adjRows } = await adminSb
        .from('expense_split_adjustments')
        .select('*')
        .eq('reconciliation_event_id', revId);
      expect(adjRows).toHaveLength(2);

      // 4. Lifecycle guards: cannot delete last Admin or member with financial history
      const delAdmin = await adminSb.from('trip_members').delete().eq('id', aman.id);
      expect(delAdmin.error).not.toBeNull();

      const delNeha = await adminSb.from('trip_members').delete().eq('id', nehaId);
      expect(delNeha.error?.message).toContain('Cannot delete a member');

      // 5. Shared-store rate limiter RPC enforces quota
      const bucket = `test_bucket_${Date.now()}`;
      const r1 = await adminSb.rpc('check_and_increment_rate_limit', {
        p_bucket_key: bucket,
        p_max_requests: 2,
        p_window_seconds: 60,
      });
      const r2 = await adminSb.rpc('check_and_increment_rate_limit', {
        p_bucket_key: bucket,
        p_max_requests: 2,
        p_window_seconds: 60,
      });
      const r3 = await adminSb.rpc('check_and_increment_rate_limit', {
        p_bucket_key: bucket,
        p_max_requests: 2,
        p_window_seconds: 60,
      });
      expect(r1.data?.[0]?.allowed).toBe(true);
      expect(r2.data?.[0]?.allowed).toBe(true);
      expect(r3.data?.[0]?.allowed).toBe(false);
      expect(r3.data?.[0]?.retry_after_seconds).toBeGreaterThan(0);

      // 6. Concurrent mid-route stop inserts at the exact same gap (sort_key collision healing)
      const { data: curStops } = await adminSb
        .from('route_stops')
        .select('*')
        .eq('trip_id', tripId)
        .order('sort_key');
      const gapKey = generateJitteredKeyBetween(curStops![0].sort_key, curStops![1].sort_key);
      const [insA, insB] = await Promise.all([
        adminSb.rpc('insert_route_stop_atomic', {
          p_trip_id: tripId,
          p_name: 'Concurrent Stop A',
          p_lat: 27.1,
          p_lng: 76.1,
          p_sort_key: gapKey,
          p_prev_stop_id: curStops![0].id,
          p_next_stop_id: curStops![1].id,
        }),
        memberSb.rpc('insert_route_stop_atomic', {
          p_trip_id: tripId,
          p_name: 'Concurrent Stop B',
          p_lat: 27.2,
          p_lng: 76.2,
          p_sort_key: gapKey,
          p_prev_stop_id: curStops![0].id,
          p_next_stop_id: curStops![1].id,
        }),
      ]);
      expect(insA.error).toBeNull();
      expect(insB.error).toBeNull();

      const { data: healedStops } = await adminSb
        .from('route_stops')
        .select('*')
        .eq('trip_id', tripId)
        .order('sort_key');
      expect(healedStops).toHaveLength(4);
      const uniqueKeys = new Set(healedStops!.map((s) => s.sort_key));
      expect(uniqueKeys.size).toBe(4);

      const thirdKey = generateJitteredKeyBetween(healedStops![1].sort_key, healedStops![2].sort_key);
      const thirdIns = await adminSb.rpc('insert_route_stop_atomic', {
        p_trip_id: tripId,
        p_name: 'Third Mid Stop',
        p_lat: 27.15,
        p_lng: 76.15,
        p_sort_key: thirdKey,
        p_prev_stop_id: healedStops![1].id,
        p_next_stop_id: healedStops![2].id,
      });
      expect(thirdIns.error).toBeNull();

      // 7. Concurrent placeholder claim race: exactly 1 succeeds, 1 fails
      const { client: claimerA } = await getSessionAt(2);
      const { client: claimerB } = await getSessionAt(3);
      const { data: phCreated } = await adminSb.rpc('add_placeholder_member', {
        p_trip_id: tripId,
        p_display_name: 'RaceGuest',
        p_joined_at: '2026-12-01',
      });
      const phId = (phCreated as { placeholder_id?: string })?.placeholder_id;
      expect(phId).toBeTruthy();

      const [claimResA, claimResB] = await Promise.all([
        claimerA.rpc('claim_placeholder_member', {
          p_join_code: tripRow.join_code,
          p_member_id: phId,
        }),
        claimerB.rpc('claim_placeholder_member', {
          p_join_code: tripRow.join_code,
          p_member_id: phId,
        }),
      ]);
      const claimWinners = [claimResA, claimResB].filter((r) => !r.error);
      const claimLosers = [claimResA, claimResB].filter((r) => Boolean(r.error));
      expect(claimWinners).toHaveLength(1);
      expect(claimLosers).toHaveLength(1);
    } finally {
      await adminSb.from('trips').delete().eq('id', tripId);
    }
  }, 30000);
});
