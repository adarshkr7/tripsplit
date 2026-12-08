-- 006_competitive_features_and_hardening.sql
-- Competitive collaboration features + database hardening for TripSplit.
--
-- Scope (additive only -- no existing migrations 001-005 are modified):
--   * Placeholder members linked to trip_members (assignable immediately, claimable atomically)
--   * Canonical append-only trip_activity_events feed (RPC-only writes)
--   * Member email (member-editable) + joined_at_ts (same-day minute-precision guard)
--   * Locked integer fx_rate_micros on expenses
--   * claim_placeholder_member, add_placeholder_member, record_trip_activity, reopen_trip RPCs
--   * Upgraded join_trip_by_code (5-minute clock-skew guard + trip start snap)
--   * Upgraded save_expense_with_splits (fx_rate_micros + activity logging)
--   * Upgraded get_expense_latest (returns full server snapshot for 3-way conflict merge)
--   * Upgraded insert_route_stop_atomic (mode inheritance BEFORE leg delete + sort_key collision healing)
--   * Upgraded remove_route_stop_atomic (re-stitch legs preserving travel mode)
--   * Closed-trip lock hardening across expenses, splits, stops, legs, members, placeholders
--   * SECURITY DEFINER hygiene: SET search_path = public, revoke EXECUTE from PUBLIC/anon
--   * Realtime publication + grants for new tables

-- ============================================================================
-- 1. SCHEMA ADDITIONS (ADDITIVE & IDEMPOTENT)
-- ============================================================================

ALTER TABLE public.trip_members
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS joined_at_ts timestamptz;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS fx_rate_micros bigint NOT NULL DEFAULT 1000000;

CREATE TABLE IF NOT EXISTS public.placeholder_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  trip_member_id uuid REFERENCES public.trip_members(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  joined_at date,
  upi_vpa text,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  claimed_at timestamptz,
  claimed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  CHECK (user_id IS NULL OR claimed_at IS NOT NULL)
);

ALTER TABLE public.placeholder_members
  ADD COLUMN IF NOT EXISTS trip_member_id uuid REFERENCES public.trip_members(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_placeholder_members_trip
  ON public.placeholder_members (trip_id);
CREATE INDEX IF NOT EXISTS idx_placeholder_members_user
  ON public.placeholder_members (user_id);
CREATE INDEX IF NOT EXISTS idx_placeholder_members_member
  ON public.placeholder_members (trip_member_id);

-- Unique sort_key per trip enables deterministic collision detection for
-- concurrent fractional inserts (handled in insert_route_stop_atomic).
CREATE UNIQUE INDEX IF NOT EXISTS idx_route_stops_sort_key_unique
  ON public.route_stops (trip_id, sort_key);

ALTER TABLE public.placeholder_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "placeholders_select_member" ON public.placeholder_members;
CREATE POLICY "placeholders_select_member" ON public.placeholder_members
  FOR SELECT USING (public.is_trip_member(trip_id));

DROP POLICY IF EXISTS "placeholders_insert_admin" ON public.placeholder_members;
CREATE POLICY "placeholders_insert_admin" ON public.placeholder_members
  FOR INSERT WITH CHECK (public.is_trip_admin(trip_id) AND public.is_trip_active(trip_id));

DROP POLICY IF EXISTS "placeholders_update_claim" ON public.placeholder_members;
CREATE POLICY "placeholders_update_claim" ON public.placeholder_members
  FOR UPDATE USING (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id))
  WITH CHECK (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));

DROP POLICY IF EXISTS "placeholders_delete_admin" ON public.placeholder_members;
CREATE POLICY "placeholders_delete_admin" ON public.placeholder_members
  FOR DELETE USING (public.is_trip_admin(trip_id) AND public.is_trip_active(trip_id));

-- Allow authenticated users looking up an open trip's unclaimed placeholders on /join/[code]
-- via a narrow SECURITY DEFINER RPC (prevents leaking tables via broad SELECT policies).

-- ============================================================================
-- 2. TRIP ACTIVITY EVENTS (canonical append-only feed)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.trip_activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  actor_member_id uuid REFERENCES public.trip_members(id) ON DELETE SET NULL,
  action_type text NOT NULL,
  summary text NOT NULL,
  meta jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trip_activity_events_trip
  ON public.trip_activity_events (trip_id, created_at DESC);

ALTER TABLE public.trip_activity_events ENABLE ROW LEVEL SECURITY;

-- Members can read their trip's activity feed. Writes go ONLY through SECURITY DEFINER RPCs.
DROP POLICY IF EXISTS "activity_events_select_member" ON public.trip_activity_events;
CREATE POLICY "activity_events_select_member" ON public.trip_activity_events
  FOR SELECT USING (public.is_trip_member(trip_id));

-- Backfill existing trip_activities rows into trip_activity_events idempotently.
INSERT INTO public.trip_activity_events (id, trip_id, actor_member_id, action_type, summary, created_at)
SELECT id, trip_id, actor_member_id, action_type, summary, created_at
FROM public.trip_activities
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 3. PLACEHOLDER & INVITE RPCs (add_placeholder_member, get_join_preview, claim_placeholder_member)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.add_placeholder_member(
  p_trip_id uuid,
  p_display_name text,
  p_joined_at date DEFAULT NULL,
  p_upi_vpa text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trip public.trips%ROWTYPE;
  v_member_id uuid;
  v_placeholder_id uuid;
  v_admin_member_id uuid;
  v_joined date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT public.is_trip_admin(p_trip_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only Trip Admin can add placeholder members';
  END IF;
  IF NOT public.is_trip_active(p_trip_id) THEN
    RAISE EXCEPTION 'Trip is closed. Reopen the trip to add members.';
  END IF;

  SELECT * INTO v_trip FROM public.trips WHERE id = p_trip_id;
  v_joined := COALESCE(p_joined_at, v_trip.start_date);

  INSERT INTO public.trip_members (
    trip_id, user_id, display_name, role, upi_id, joined_at, status
  )
  VALUES (
    p_trip_id, NULL, trim(p_display_name), 'member', NULLIF(trim(COALESCE(p_upi_vpa, '')), ''), v_joined, 'active'
  )
  RETURNING id INTO v_member_id;

  INSERT INTO public.placeholder_members (
    trip_id, trip_member_id, display_name, joined_at, upi_vpa, created_by
  )
  VALUES (
    p_trip_id, v_member_id, trim(p_display_name), v_joined, NULLIF(trim(COALESCE(p_upi_vpa, '')), ''), v_uid
  )
  RETURNING id INTO v_placeholder_id;

  SELECT id INTO v_admin_member_id FROM public.trip_members
  WHERE trip_id = p_trip_id AND user_id = v_uid
  LIMIT 1;

  INSERT INTO public.trip_activity_events (
    trip_id, actor_member_id, action_type, summary, meta
  )
  VALUES (
    p_trip_id,
    v_admin_member_id,
    'member_added',
    trim(p_display_name) || ' added as placeholder traveler (joined ' || v_joined || ')',
    jsonb_build_object('placeholder_id', v_placeholder_id, 'trip_member_id', v_member_id)
  );

  RETURN jsonb_build_object(
    'placeholder_id', v_placeholder_id,
    'trip_member_id', v_member_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_join_preview(p_join_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trip public.trips%ROWTYPE;
  v_placeholders jsonb := '[]'::jsonb;
  v_stops jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_trip FROM public.trips
  WHERE upper(join_code) = upper(trim(p_join_code));
  IF v_trip.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', id,
      'display_name', display_name,
      'joined_at', joined_at,
      'upi_vpa', upi_vpa
    ) ORDER BY display_name
  ), '[]'::jsonb) INTO v_placeholders
  FROM public.placeholder_members
  WHERE trip_id = v_trip.id AND user_id IS NULL;

  SELECT coalesce(jsonb_agg(name ORDER BY sort_key COLLATE "C"), '[]'::jsonb) INTO v_stops
  FROM public.route_stops
  WHERE trip_id = v_trip.id;

  RETURN jsonb_build_object(
    'trip', jsonb_build_object(
      'id', v_trip.id,
      'name', v_trip.name,
      'origin', v_trip.origin,
      'destination', v_trip.destination,
      'start_date', v_trip.start_date,
      'end_date', v_trip.end_date,
      'status', v_trip.status
    ),
    'stops', v_stops,
    'placeholders', v_placeholders
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_placeholder_member(
  p_join_code text,
  p_member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trip public.trips%ROWTYPE;
  v_placeholder public.placeholder_members%ROWTYPE;
  v_member public.trip_members%ROWTYPE;
  v_existing public.trip_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_trip FROM public.trips
  WHERE upper(join_code) = upper(trim(p_join_code));
  IF v_trip.id IS NULL THEN
    RAISE EXCEPTION 'Invalid join code';
  END IF;

  IF v_trip.status <> 'active' THEN
    RAISE EXCEPTION 'Trip is not open for joining';
  END IF;

  -- A user with an account can only belong to a trip once.
  SELECT * INTO v_existing FROM public.trip_members
  WHERE trip_id = v_trip.id AND user_id = v_uid;
  IF v_existing.id IS NOT NULL THEN
    RAISE EXCEPTION 'You are already a member of this trip';
  END IF;

  SELECT * INTO v_placeholder FROM public.placeholder_members
  WHERE id = p_member_id AND trip_id = v_trip.id;

  IF v_placeholder.id IS NULL THEN
    RAISE EXCEPTION 'Placeholder member not found on this trip';
  END IF;

  IF v_placeholder.user_id IS NOT NULL THEN
    RAISE EXCEPTION 'Placeholder member has already been claimed';
  END IF;

  -- Atomic claim: only succeeds if the placeholder is still unclaimed.
  UPDATE public.placeholder_members
  SET user_id = v_uid,
      claimed_at = now(),
      claimed_by = v_uid
  WHERE id = p_member_id
    AND trip_id = v_trip.id
    AND user_id IS NULL
  RETURNING * INTO v_placeholder;

  IF v_placeholder.id IS NULL THEN
    RAISE EXCEPTION 'Placeholder member was claimed by another user';
  END IF;

  -- Bind auth.uid() directly onto the pre-linked trip_members row so all prior
  -- expenses, splits, and stops remain attached without duplicating the member.
  IF v_placeholder.trip_member_id IS NOT NULL THEN
    UPDATE public.trip_members
    SET user_id = v_uid,
        joined_at_ts = COALESCE(joined_at_ts, now())
    WHERE id = v_placeholder.trip_member_id
      AND trip_id = v_trip.id
      AND user_id IS NULL
    RETURNING * INTO v_member;
  END IF;

  IF v_member.id IS NULL THEN
    INSERT INTO public.trip_members (
      trip_id, user_id, display_name, role, upi_id, joined_at, joined_at_ts, status
    )
    VALUES (
      v_trip.id,
      v_uid,
      v_placeholder.display_name,
      'member',
      v_placeholder.upi_vpa,
      COALESCE(v_placeholder.joined_at, v_trip.start_date),
      now(),
      'active'
    )
    RETURNING * INTO v_member;

    UPDATE public.placeholder_members
    SET trip_member_id = v_member.id
    WHERE id = v_placeholder.id;
  END IF;

  INSERT INTO public.trip_activity_events (
    trip_id, actor_member_id, action_type, summary, meta
  )
  VALUES (
    v_trip.id,
    v_member.id,
    'member_claimed',
    v_placeholder.display_name || ' claimed their placeholder and joined the trip',
    jsonb_build_object('placeholder_id', v_placeholder.id, 'trip_member_id', v_member.id, 'join_code', p_join_code)
  );

  RETURN jsonb_build_object(
    'trip_id', v_trip.id,
    'member_id', v_member.id,
    'placeholder_id', v_placeholder.id,
    'claimed', true
  );
END;
$$;

-- ============================================================================
-- 4. RPC: join_trip_by_code (server-authoritative + 5-min clock-skew guard)
-- ============================================================================

DROP FUNCTION IF EXISTS public.join_trip_by_code(text, text, text, date);

CREATE OR REPLACE FUNCTION public.join_trip_by_code(
  p_join_code text,
  p_display_name text,
  p_upi_id text DEFAULT NULL,
  p_joined_at date DEFAULT NULL,
  p_joining_from timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trip public.trips%ROWTYPE;
  v_member public.trip_members%ROWTYPE;
  v_joined_at date;
  v_joined_ts timestamptz;
  v_kolkata_today date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_trip FROM public.trips WHERE upper(join_code) = upper(trim(p_join_code));
  IF v_trip.id IS NULL THEN
    RAISE EXCEPTION 'Invalid join code';
  END IF;

  SELECT * INTO v_member FROM public.trip_members
  WHERE trip_id = v_trip.id AND user_id = v_uid;

  IF v_member.id IS NOT NULL THEN
    RETURN jsonb_build_object('trip_id', v_trip.id, 'member_id', v_member.id, 'already_member', true);
  END IF;

  IF v_trip.status <> 'active' THEN
    RAISE EXCEPTION 'Trip is closed — new members cannot join';
  END IF;

  v_kolkata_today := (now() AT TIME ZONE 'Asia/Kolkata')::date;

  IF p_joining_from IS NOT NULL THEN
    -- Clock-skew guard: non-admins cannot backdate joined_at earlier than now() - 5 minutes
    -- unless joining before trip.start_date (which snaps to trip.start_date).
    IF v_kolkata_today < v_trip.start_date THEN
      v_joined_at := v_trip.start_date;
      v_joined_ts := now();
    ELSIF p_joining_from < (now() - interval '5 minutes') THEN
      RAISE EXCEPTION 'Cannot backdate join timestamp more than 5 minutes';
    ELSE
      v_joined_at := GREATEST(v_trip.start_date, (p_joining_from AT TIME ZONE 'Asia/Kolkata')::date);
      v_joined_ts := p_joining_from;
    END IF;
  ELSE
    -- Server-authoritative default: snap to trip.start_date if joining pre-trip, else Kolkata today.
    v_joined_at := GREATEST(v_trip.start_date, v_kolkata_today);
    v_joined_ts := now();
  END IF;

  INSERT INTO public.trip_members (
    trip_id, user_id, display_name, role, upi_id, joined_at, joined_at_ts, status
  )
  VALUES (
    v_trip.id, v_uid, trim(p_display_name), 'member', NULLIF(trim(COALESCE(p_upi_id, '')), ''),
    v_joined_at, v_joined_ts, 'active'
  )
  RETURNING * INTO v_member;

  INSERT INTO public.trip_activity_events (trip_id, actor_member_id, action_type, summary)
  VALUES (v_trip.id, v_member.id, 'member_joined', trim(p_display_name) || ' joined the trip');

  RETURN jsonb_build_object('trip_id', v_trip.id, 'member_id', v_member.id, 'already_member', false);
END;
$$;

-- ============================================================================
-- 5. RPC: record_trip_activity (single write point for client-initiated events)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_trip_activity(
  p_trip_id uuid,
  p_action_type text,
  p_summary text,
  p_actor_member_id uuid DEFAULT NULL,
  p_meta jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id uuid;
  v_uid uuid := auth.uid();
  v_actor uuid;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_actor_member_id IS NOT NULL THEN
    SELECT id INTO v_actor FROM public.trip_members
    WHERE id = p_actor_member_id AND trip_id = p_trip_id
    LIMIT 1;
    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'Actor member does not belong to this trip';
    END IF;
  ELSE
    SELECT id INTO v_actor FROM public.trip_members
    WHERE trip_id = p_trip_id AND user_id = v_uid
    LIMIT 1;
  END IF;

  INSERT INTO public.trip_activity_events (
    trip_id, actor_member_id, action_type, summary, meta
  )
  VALUES (p_trip_id, v_actor, p_action_type, p_summary, COALESCE(p_meta, '{}'::jsonb))
  RETURNING id INTO v_event_id;

  RETURN v_event_id;
END;
$$;

-- ============================================================================
-- 6. RPC: reopen_trip & rotate_trip_join_code (Admin only; logs to trip_activity_events)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reopen_trip(p_trip_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid;
BEGIN
  IF NOT public.is_trip_admin(p_trip_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only Trip Admin can reopen the trip';
  END IF;

  UPDATE public.trips
  SET status = 'active', version = version + 1
  WHERE id = p_trip_id AND status = 'closed';

  SELECT id INTO v_member_id FROM public.trip_members
  WHERE trip_id = p_trip_id AND user_id = auth.uid() AND role = 'admin'
  LIMIT 1;

  INSERT INTO public.trip_activity_events (
    trip_id, actor_member_id, action_type, summary
  )
  VALUES (p_trip_id, v_member_id, 'trip_reopened', 'Admin reopened the trip');

  RETURN;
END;
$$;

CREATE OR REPLACE FUNCTION public.rotate_trip_join_code(p_trip_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_code text;
  v_admin_id uuid;
BEGIN
  IF NOT public.is_trip_admin(p_trip_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only Trip Admin can rotate join code';
  END IF;

  LOOP
    v_new_code := public.generate_join_code();
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.trips WHERE join_code = v_new_code);
  END LOOP;

  UPDATE public.trips
  SET join_code = v_new_code, version = version + 1
  WHERE id = p_trip_id;

  SELECT id INTO v_admin_id FROM public.trip_members
  WHERE trip_id = p_trip_id AND user_id = auth.uid()
  LIMIT 1;

  INSERT INTO public.trip_activity_events (trip_id, actor_member_id, action_type, summary)
  VALUES (p_trip_id, v_admin_id, 'join_code_rotated', 'Admin rotated the trip invite code');

  RETURN v_new_code;
END;
$$;

-- ============================================================================
-- 7. RPC: save_expense_with_splits & get_expense_latest (fx_rate_micros + activity)
-- ============================================================================

DROP FUNCTION IF EXISTS public.save_expense_with_splits(
  uuid, uuid, integer, uuid, text, text, date, uuid, text, boolean, bigint, char(3), bigint, numeric, jsonb, uuid
);

CREATE OR REPLACE FUNCTION public.save_expense_with_splits(
  p_trip_id uuid,
  p_expense_id uuid,
  p_expected_version integer,
  p_stop_id uuid,
  p_title text,
  p_category text,
  p_expense_date date,
  p_paid_by_member_id uuid,
  p_split_type text,
  p_is_fixed_cost boolean,
  p_amount_minor bigint,
  p_original_currency char(3),
  p_original_amount_minor bigint,
  p_fx_rate numeric,
  p_splits jsonb,
  p_actor_member_id uuid DEFAULT NULL,
  p_fx_rate_micros bigint DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip public.trips%ROWTYPE;
  v_expense_id uuid;
  v_sum_shares bigint := 0;
  v_item jsonb;
  v_share bigint;
  v_member public.trip_members%ROWTYPE;
  v_is_admin boolean;
  v_is_excluded boolean;
  v_updated_rows int;
  v_rate_micros bigint;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_trip FROM public.trips WHERE id = p_trip_id;
  IF v_trip.id IS NULL THEN
    RAISE EXCEPTION 'Trip not found';
  END IF;
  IF v_trip.status = 'closed' THEN
    RAISE EXCEPTION 'Trip is closed. Reopen the trip to modify expenses.';
  END IF;

  IF p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be positive';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.trip_members WHERE id = p_paid_by_member_id AND trip_id = p_trip_id
  ) THEN
    RAISE EXCEPTION 'Payer does not belong to this trip';
  END IF;

  v_rate_micros := COALESCE(p_fx_rate_micros, ROUND(COALESCE(p_fx_rate, 1) * 1000000)::bigint);
  IF v_rate_micros <= 0 THEN
    RAISE EXCEPTION 'FX rate must be positive';
  END IF;

  v_is_admin := public.is_trip_admin(p_trip_id);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_splits)
  LOOP
    v_share := (v_item->>'share_minor')::bigint;
    IF v_share < 0 THEN
      RAISE EXCEPTION 'Split share cannot be negative';
    END IF;
    v_sum_shares := v_sum_shares + v_share;

    SELECT * INTO v_member FROM public.trip_members
    WHERE id = (v_item->>'member_id')::uuid AND trip_id = p_trip_id;

    IF v_member.id IS NULL THEN
      RAISE EXCEPTION 'Split participant does not belong to this trip';
    END IF;

    v_is_excluded :=
      (v_member.left_at IS NOT NULL AND v_member.left_at < p_expense_date)
      OR (
        v_member.joined_at > p_expense_date
        AND NOT (
          p_is_fixed_cost
          AND p_expense_date <= v_trip.start_date
          AND v_member.joined_at <= v_trip.start_date
        )
      );

    IF v_is_excluded AND NOT v_is_admin THEN
      RAISE EXCEPTION 'FORBIDDEN: Only Trip Admin can override late-joiner or early-leaver exclusions';
    END IF;
  END LOOP;

  IF v_sum_shares <> p_amount_minor THEN
    RAISE EXCEPTION 'Split sum (%) does not equal expense total (%)', v_sum_shares, p_amount_minor;
  END IF;

  IF p_expense_id IS NULL THEN
    INSERT INTO public.expenses (
      trip_id, stop_id, title, category, expense_date, paid_by_member_id,
      split_type, is_fixed_cost, amount_minor, original_currency, original_amount_minor, fx_rate, fx_rate_micros
    )
    VALUES (
      p_trip_id, p_stop_id, p_title, p_category, p_expense_date, p_paid_by_member_id,
      p_split_type, p_is_fixed_cost, p_amount_minor,
      COALESCE(p_original_currency, 'INR'),
      COALESCE(p_original_amount_minor, p_amount_minor),
      COALESCE(p_fx_rate, v_rate_micros::numeric / 1000000.0),
      v_rate_micros
    )
    RETURNING id INTO v_expense_id;

    INSERT INTO public.trip_activity_events (trip_id, actor_member_id, action_type, summary)
    VALUES (p_trip_id, p_actor_member_id, 'expense_added', 'Added expense "' || p_title || '"');
  ELSE
    UPDATE public.expenses
    SET
      stop_id = p_stop_id,
      title = p_title,
      category = p_category,
      expense_date = p_expense_date,
      paid_by_member_id = p_paid_by_member_id,
      split_type = p_split_type,
      is_fixed_cost = p_is_fixed_cost,
      amount_minor = p_amount_minor,
      original_currency = COALESCE(p_original_currency, 'INR'),
      original_amount_minor = COALESCE(p_original_amount_minor, p_amount_minor),
      fx_rate = COALESCE(p_fx_rate, v_rate_micros::numeric / 1000000.0),
      fx_rate_micros = v_rate_micros,
      version = version + 1
    WHERE id = p_expense_id AND trip_id = p_trip_id AND version = p_expected_version;

    GET DIAGNOSTICS v_updated_rows = ROW_COUNT;
    IF v_updated_rows = 0 THEN
      RAISE EXCEPTION 'CONFLICT: Expense was modified by another member. Refreshing latest data.';
    END IF;

    v_expense_id := p_expense_id;
    DELETE FROM public.expense_splits WHERE expense_id = v_expense_id;

    INSERT INTO public.trip_activity_events (trip_id, actor_member_id, action_type, summary)
    VALUES (p_trip_id, p_actor_member_id, 'expense_updated', 'Updated expense "' || p_title || '"');
  END IF;

  INSERT INTO public.expense_splits (expense_id, member_id, share_minor, override_reason)
  SELECT
    v_expense_id,
    (elem->>'member_id')::uuid,
    (elem->>'share_minor')::bigint,
    NULLIF(elem->>'override_reason', '')
  FROM jsonb_array_elements(p_splits) AS elem;

  RETURN v_expense_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_expense_latest(
  p_expense_id uuid,
  p_trip_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exp public.expenses%ROWTYPE;
  v_splits jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_exp FROM public.expenses
  WHERE id = p_expense_id AND trip_id = p_trip_id;
  IF v_exp.id IS NULL THEN
    RAISE EXCEPTION 'Expense not found on this trip';
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'member_id', member_id,
      'share_minor', share_minor,
      'override_reason', override_reason
    )
    ORDER BY member_id
  ), '[]'::jsonb) INTO v_splits
  FROM public.expense_splits
  WHERE expense_id = p_expense_id;

  RETURN jsonb_build_object(
    'id', v_exp.id,
    'trip_id', v_exp.trip_id,
    'stop_id', v_exp.stop_id,
    'title', v_exp.title,
    'category', v_exp.category,
    'expense_date', v_exp.expense_date,
    'paid_by_member_id', v_exp.paid_by_member_id,
    'split_type', v_exp.split_type,
    'is_fixed_cost', v_exp.is_fixed_cost,
    'amount_minor', v_exp.amount_minor,
    'original_currency', v_exp.original_currency,
    'original_amount_minor', v_exp.original_amount_minor,
    'fx_rate', v_exp.fx_rate,
    'fx_rate_micros', v_exp.fx_rate_micros,
    'version', v_exp.version,
    'created_at', v_exp.created_at,
    'splits', v_splits
  );
END;
$$;

-- ============================================================================
-- 8. ROUTE RPCs: remove_route_stop_atomic + insert_route_stop_atomic
-- ============================================================================

CREATE OR REPLACE FUNCTION public.remove_route_stop_atomic(
  p_trip_id uuid,
  p_stop_id uuid,
  p_actor_member_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stop public.route_stops%ROWTYPE;
  v_leg_in public.route_legs%ROWTYPE;
  v_leg_out public.route_legs%ROWTYPE;
  v_prev_id uuid;
  v_next_id uuid;
  v_mode text;
  v_deleted_name text;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF NOT public.is_trip_active(p_trip_id) THEN
    RAISE EXCEPTION 'Trip is closed. Reopen the trip to modify the route.';
  END IF;

  SELECT * INTO v_stop FROM public.route_stops
  WHERE id = p_stop_id AND trip_id = p_trip_id;
  IF v_stop.id IS NULL THEN
    RAISE EXCEPTION 'Stop not found on this trip';
  END IF;

  v_deleted_name := v_stop.name;

  SELECT rs.id INTO v_prev_id
  FROM public.route_stops rs
  WHERE rs.trip_id = p_trip_id
    AND rs.sort_key < v_stop.sort_key
  ORDER BY rs.sort_key DESC
  LIMIT 1;

  SELECT rs.id INTO v_next_id
  FROM public.route_stops rs
  WHERE rs.trip_id = p_trip_id
    AND rs.sort_key > v_stop.sort_key
  ORDER BY rs.sort_key ASC
  LIMIT 1;

  SELECT * INTO v_leg_in FROM public.route_legs
  WHERE trip_id = p_trip_id AND from_stop_id = v_prev_id AND to_stop_id = p_stop_id
  LIMIT 1;

  SELECT * INTO v_leg_out FROM public.route_legs
  WHERE trip_id = p_trip_id AND from_stop_id = p_stop_id AND to_stop_id = v_next_id
  LIMIT 1;

  v_mode := COALESCE(v_leg_in.travel_mode, v_leg_out.travel_mode, 'car');

  DELETE FROM public.route_stops WHERE id = p_stop_id AND trip_id = p_trip_id;

  IF v_prev_id IS NOT NULL AND v_next_id IS NOT NULL THEN
    DELETE FROM public.route_legs
    WHERE trip_id = p_trip_id AND from_stop_id = v_prev_id AND to_stop_id = v_next_id;

    INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode)
    VALUES (p_trip_id, v_prev_id, v_next_id, v_mode);
  END IF;

  INSERT INTO public.trip_activity_events (
    trip_id, actor_member_id, action_type, summary
  )
  VALUES (
    p_trip_id,
    COALESCE(p_actor_member_id,
      (SELECT id FROM public.trip_members WHERE trip_id = p_trip_id AND user_id = auth.uid() LIMIT 1)),
    'stop_removed',
    'Removed stop "' || v_deleted_name || '" from the route'
  );

  RETURN p_stop_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reindex_route_stops(p_trip_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec record;
  v_idx int := 0;
BEGIN
  FOR v_rec IN
    SELECT id FROM public.route_stops
    WHERE trip_id = p_trip_id
    ORDER BY sort_key COLLATE "C", id
  LOOP
    v_idx := v_idx + 1;
    UPDATE public.route_stops
    SET sort_key = 'a' || lpad(v_idx::text, 4, '0')
    WHERE id = v_rec.id AND trip_id = p_trip_id;
  END LOOP;
  RETURN;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_jittered_sort_key(
  p_before text DEFAULT NULL,
  p_after text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_before IS NULL AND p_after IS NULL THEN
    RETURN 'a0';
  END IF;
  IF p_before IS NULL THEN
    RETURN p_after || '0';
  END IF;
  IF p_after IS NULL THEN
    RETURN p_before || '9';
  END IF;
  RETURN p_before || 'm' || p_after;
END;
$$;

CREATE OR REPLACE FUNCTION public.insert_route_stop_atomic(
  p_trip_id uuid,
  p_name text,
  p_lat double precision,
  p_lng double precision,
  p_sort_key text,
  p_prev_stop_id uuid,
  p_next_stop_id uuid,
  p_mode_from_prev text DEFAULT NULL,
  p_mode_to_next text DEFAULT NULL,
  p_arrival_at timestamptz DEFAULT NULL,
  p_departure_at timestamptz DEFAULT NULL,
  p_stay_duration_mins integer DEFAULT NULL,
  p_notes text DEFAULT '',
  p_actor_member_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_stop_id uuid;
  v_prev_sort text;
  v_next_sort text;
  v_existing_mode text;
  v_mode_prev text;
  v_mode_next text;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF NOT public.is_trip_active(p_trip_id) THEN
    RAISE EXCEPTION 'Trip is closed. Reopen the trip to modify the route.';
  END IF;

  -- Capture the existing leg mode BEFORE deleting the split leg.
  IF p_prev_stop_id IS NOT NULL AND p_next_stop_id IS NOT NULL THEN
    SELECT travel_mode INTO v_existing_mode
    FROM public.route_legs
    WHERE trip_id = p_trip_id AND from_stop_id = p_prev_stop_id AND to_stop_id = p_next_stop_id
    LIMIT 1;
  END IF;

  v_mode_prev := COALESCE(NULLIF(p_mode_from_prev, ''), v_existing_mode, 'car');
  v_mode_next := COALESCE(NULLIF(p_mode_to_next, ''), v_existing_mode, 'car');

  SELECT rs.sort_key INTO v_prev_sort
  FROM public.route_stops rs
  WHERE rs.trip_id = p_trip_id AND rs.id = p_prev_stop_id;

  SELECT rs.sort_key INTO v_next_sort
  FROM public.route_stops rs
  WHERE rs.trip_id = p_trip_id AND rs.id = p_next_stop_id;

  -- Insert the new stop. On a fractional sort_key collision (concurrent inserts
  -- at the exact same slot), re-index deterministically and retry with a fresh key.
  <<insert_stop>>
  BEGIN
    INSERT INTO public.route_stops (
      trip_id, name, lat, lng, sort_key, arrival_at, departure_at, stay_duration_mins, notes
    )
    VALUES (
      p_trip_id, p_name, p_lat, p_lng, p_sort_key, p_arrival_at, p_departure_at, p_stay_duration_mins, COALESCE(p_notes, '')
    )
    RETURNING id INTO v_new_stop_id;
  EXCEPTION WHEN unique_violation THEN
    PERFORM public.reindex_route_stops(p_trip_id);

    SELECT rs.sort_key INTO v_prev_sort
    FROM public.route_stops rs
    WHERE rs.trip_id = p_trip_id AND rs.id = p_prev_stop_id;

    SELECT rs.sort_key INTO v_next_sort
    FROM public.route_stops rs
    WHERE rs.trip_id = p_trip_id AND rs.id = p_next_stop_id;

    SELECT public.generate_jittered_sort_key(v_prev_sort, v_next_sort) INTO p_sort_key;

    INSERT INTO public.route_stops (
      trip_id, name, lat, lng, sort_key, arrival_at, departure_at, stay_duration_mins, notes
    )
    VALUES (
      p_trip_id, p_name, p_lat, p_lng, p_sort_key, p_arrival_at, p_departure_at, p_stay_duration_mins, COALESCE(p_notes, '')
    )
    RETURNING id INTO v_new_stop_id;
  END;

  IF p_prev_stop_id IS NOT NULL AND p_next_stop_id IS NOT NULL THEN
    DELETE FROM public.route_legs
    WHERE trip_id = p_trip_id AND from_stop_id = p_prev_stop_id AND to_stop_id = p_next_stop_id;
  END IF;

  IF p_prev_stop_id IS NOT NULL THEN
    INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode)
    VALUES (p_trip_id, p_prev_stop_id, v_new_stop_id, v_mode_prev);
  END IF;

  IF p_next_stop_id IS NOT NULL THEN
    INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode)
    VALUES (p_trip_id, v_new_stop_id, p_next_stop_id, v_mode_next);
  END IF;

  INSERT INTO public.trip_activity_events (trip_id, actor_member_id, action_type, summary)
  VALUES (p_trip_id, p_actor_member_id, 'stop_added', 'Added stop "' || p_name || '" to the route');

  RETURN v_new_stop_id;
END;
$$;

-- ============================================================================
-- 9. SYNC TRIGGER: mirror trip_activities inserts into trip_activity_events
--    so legacy RPCs (create_trip_with_setup, clone_rajasthan_demo,
--    apply_member_date_reconciliation) also appear in trip_activity_events.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mirror_trip_activity_to_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.trip_activity_events (
    id, trip_id, actor_member_id, action_type, summary, created_at
  )
  VALUES (
    NEW.id, NEW.trip_id, NEW.actor_member_id, NEW.action_type, NEW.summary, NEW.created_at
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mirror_trip_activity_to_events ON public.trip_activities;
CREATE TRIGGER trg_mirror_trip_activity_to_events
  AFTER INSERT ON public.trip_activities
  FOR EACH ROW
  EXECUTE FUNCTION public.mirror_trip_activity_to_events();

-- ============================================================================
-- 10. CLOSED-TRIP LOCK: block trip_members mutations when status = 'closed'
-- ============================================================================

DROP POLICY IF EXISTS "members_insert_admin_only" ON public.trip_members;
CREATE POLICY "members_insert_admin_only" ON public.trip_members
  FOR INSERT WITH CHECK (public.is_trip_admin(trip_id) AND public.is_trip_active(trip_id));

DROP POLICY IF EXISTS "members_delete_admin" ON public.trip_members;
CREATE POLICY "members_delete_admin" ON public.trip_members
  FOR DELETE USING (public.is_trip_admin(trip_id) AND public.is_trip_active(trip_id));

CREATE OR REPLACE FUNCTION public.guard_trip_member_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip_status text;
BEGIN
  SELECT status INTO v_trip_status FROM public.trips WHERE id = NEW.trip_id;

  IF v_trip_status = 'closed' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
       OR NEW.left_at IS DISTINCT FROM OLD.left_at
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.display_name IS DISTINCT FROM OLD.display_name
       OR NEW.upi_id IS DISTINCT FROM OLD.upi_id
       OR NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Trip is closed. Reopen the trip to modify members.';
    END IF;
    RETURN OLD;
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.is_trip_admin(NEW.trip_id) THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
       OR NEW.left_at IS DISTINCT FROM OLD.left_at
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.trip_id IS DISTINCT FROM OLD.trip_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Only Trip Admin can modify role or membership dates';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_trip_member_update ON public.trip_members;
CREATE TRIGGER trg_guard_trip_member_update
  BEFORE UPDATE ON public.trip_members
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_trip_member_update();

-- ============================================================================
-- 11. SECURITY DEFINER HYGIENE, GRANTS & REALTIME
-- ============================================================================

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

GRANT SELECT ON public.placeholder_members, public.trip_activity_events TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.placeholder_members TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.trip_activity_events FROM authenticated;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE
    public.placeholder_members,
    public.trip_activity_events;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
