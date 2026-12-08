-- TripSplit Database Schema, Concurrency Controls, RLS & Atomic RPCs
-- Target: PostgreSQL 15+ / Supabase

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. TRIPS
CREATE TABLE IF NOT EXISTS public.trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  origin text NOT NULL,
  destination text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  base_currency char(3) NOT NULL DEFAULT 'INR',
  join_code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  budget_minor bigint CHECK (budget_minor IS NULL OR budget_minor > 0),
  is_demo boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

-- 2. TRIP MEMBERS
CREATE TABLE IF NOT EXISTS public.trip_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  display_name text NOT NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  upi_id text,
  joined_at date NOT NULL DEFAULT CURRENT_DATE,
  left_at date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, user_id),
  CHECK (left_at IS NULL OR left_at >= joined_at)
);

CREATE INDEX IF NOT EXISTS idx_trip_members_trip
  ON public.trip_members (trip_id, user_id);

-- 3. ROUTE STOPS (Lexicographic Fractional Indexing with COLLATE "C")
CREATE TABLE IF NOT EXISTS public.route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  name text NOT NULL,
  lat double precision,
  lng double precision,
  sort_key text COLLATE "C" NOT NULL,
  arrival_at timestamptz,
  departure_at timestamptz,
  stay_duration_mins integer CHECK (stay_duration_mins IS NULL OR stay_duration_mins >= 0),
  notes text DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_route_stops_order
  ON public.route_stops (trip_id, sort_key COLLATE "C", id);

-- 4. ROUTE LEGS (Mode of travel between consecutive stops)
CREATE TABLE IF NOT EXISTS public.route_legs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  from_stop_id uuid NOT NULL REFERENCES public.route_stops(id) ON DELETE CASCADE,
  to_stop_id uuid NOT NULL REFERENCES public.route_stops(id) ON DELETE CASCADE,
  travel_mode text NOT NULL DEFAULT 'car'
    CHECK (travel_mode IN ('car', 'bus', 'train', 'flight', 'bike', 'walking')),
  distance_km numeric(10, 2),
  duration_mins integer,
  polyline_geojson jsonb,
  version integer NOT NULL DEFAULT 1,
  UNIQUE (trip_id, from_stop_id, to_stop_id),
  CHECK (from_stop_id <> to_stop_id)
);

-- 5. EXPENSES (Integer minor units BIGINT)
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  stop_id uuid REFERENCES public.route_stops(id) ON DELETE SET NULL,
  title text NOT NULL,
  category text NOT NULL
    CHECK (category IN ('stay', 'food', 'transport', 'activities', 'shopping', 'other')),
  expense_date date NOT NULL,
  paid_by_member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE RESTRICT,
  split_type text NOT NULL DEFAULT 'equal'
    CHECK (split_type IN ('equal', 'exact', 'shares', 'percentage')),
  is_fixed_cost boolean NOT NULL DEFAULT false,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  original_currency char(3) NOT NULL DEFAULT 'INR',
  original_amount_minor bigint NOT NULL CHECK (original_amount_minor > 0),
  fx_rate numeric(14, 6) NOT NULL DEFAULT 1,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_trip_date
  ON public.expenses (trip_id, expense_date, created_at);

-- 6. EXPENSE SPLITS (Immutable snapshot per expense)
CREATE TABLE IF NOT EXISTS public.expense_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id uuid NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE,
  share_minor bigint NOT NULL CHECK (share_minor >= 0),
  override_reason text CHECK (
    override_reason IS NULL OR override_reason IN ('late_joiner_override', 'early_leaver_override')
  ),
  UNIQUE (expense_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_expense_splits_expense
  ON public.expense_splits (expense_id);

-- 7. SETTLEMENTS (Actual recorded repayments)
CREATE TABLE IF NOT EXISTS public.settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  from_member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE,
  to_member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('pending', 'paid')),
  payment_method text NOT NULL DEFAULT 'upi' CHECK (payment_method IN ('upi', 'cash', 'bank')),
  reference_note text DEFAULT '',
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_member_id <> to_member_id)
);

-- 8. STOP AI GUIDES (Global city cache to protect free-tier AI quota)
CREATE TABLE IF NOT EXISTS public.stop_ai_guides (
  city_key text PRIMARY KEY,
  guide_json jsonb NOT NULL,
  model_used text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. TRIP ACTIVITIES (Live collaborative audit log)
CREATE TABLE IF NOT EXISTS public.trip_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  actor_member_id uuid REFERENCES public.trip_members(id) ON DELETE SET NULL,
  action_type text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trip_activities_trip
  ON public.trip_activities (trip_id, created_at DESC);

-- ============================================================================
-- SECURITY HELPERS & ROW-LEVEL SECURITY (RLS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_trip_member(target_trip uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trip_members
    WHERE trip_id = target_trip AND user_id = (SELECT auth.uid())
  ) OR EXISTS (
    SELECT 1 FROM public.trips
    WHERE id = target_trip AND is_demo = true AND created_by = (SELECT auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_trip_admin(target_trip uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trip_members
    WHERE trip_id = target_trip AND user_id = (SELECT auth.uid()) AND role = 'admin'
  ) OR EXISTS (
    SELECT 1 FROM public.trips
    WHERE id = target_trip AND is_demo = true AND created_by = (SELECT auth.uid())
  );
$$;

-- Enable RLS on every public table
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_legs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stop_ai_guides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_activities ENABLE ROW LEVEL SECURITY;

-- TRIPS policies
CREATE POLICY "trips_select_member" ON public.trips
  FOR SELECT USING (public.is_trip_member(id) OR created_by = (SELECT auth.uid()));
CREATE POLICY "trips_insert_auth" ON public.trips
  FOR INSERT WITH CHECK (created_by = (SELECT auth.uid()));
CREATE POLICY "trips_update_admin" ON public.trips
  FOR UPDATE USING (public.is_trip_admin(id))
  WITH CHECK (public.is_trip_admin(id));
CREATE POLICY "trips_delete_admin" ON public.trips
  FOR DELETE USING (public.is_trip_admin(id));

-- TRIP_MEMBERS policies
CREATE POLICY "members_select" ON public.trip_members
  FOR SELECT USING (public.is_trip_member(trip_id));
CREATE POLICY "members_insert_admin_or_self" ON public.trip_members
  FOR INSERT WITH CHECK (public.is_trip_admin(trip_id) OR user_id = (SELECT auth.uid()));
CREATE POLICY "members_update_admin_or_self" ON public.trip_members
  FOR UPDATE USING (public.is_trip_admin(trip_id) OR user_id = (SELECT auth.uid()))
  WITH CHECK (public.is_trip_admin(trip_id) OR user_id = (SELECT auth.uid()));
CREATE POLICY "members_delete_admin" ON public.trip_members
  FOR DELETE USING (public.is_trip_admin(trip_id));

-- ROUTE_STOPS policies
CREATE POLICY "stops_select_member" ON public.route_stops
  FOR SELECT USING (public.is_trip_member(trip_id));
CREATE POLICY "stops_insert_member" ON public.route_stops
  FOR INSERT WITH CHECK (public.is_trip_member(trip_id));
CREATE POLICY "stops_update_member" ON public.route_stops
  FOR UPDATE USING (public.is_trip_member(trip_id))
  WITH CHECK (public.is_trip_member(trip_id));
CREATE POLICY "stops_delete_member" ON public.route_stops
  FOR DELETE USING (public.is_trip_member(trip_id));

-- ROUTE_LEGS policies
CREATE POLICY "legs_select_member" ON public.route_legs
  FOR SELECT USING (public.is_trip_member(trip_id));
CREATE POLICY "legs_insert_member" ON public.route_legs
  FOR INSERT WITH CHECK (public.is_trip_member(trip_id));
CREATE POLICY "legs_update_member" ON public.route_legs
  FOR UPDATE USING (public.is_trip_member(trip_id))
  WITH CHECK (public.is_trip_member(trip_id));
CREATE POLICY "legs_delete_member" ON public.route_legs
  FOR DELETE USING (public.is_trip_member(trip_id));

-- EXPENSES policies
CREATE POLICY "expenses_select_member" ON public.expenses
  FOR SELECT USING (public.is_trip_member(trip_id));
CREATE POLICY "expenses_insert_member" ON public.expenses
  FOR INSERT WITH CHECK (public.is_trip_member(trip_id));
CREATE POLICY "expenses_update_member" ON public.expenses
  FOR UPDATE USING (public.is_trip_member(trip_id))
  WITH CHECK (public.is_trip_member(trip_id));
CREATE POLICY "expenses_delete_member" ON public.expenses
  FOR DELETE USING (public.is_trip_member(trip_id));

-- EXPENSE_SPLITS policies (scoped via parent expense)
CREATE POLICY "splits_select_member" ON public.expense_splits
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_id AND public.is_trip_member(e.trip_id))
  );
CREATE POLICY "splits_insert_member" ON public.expense_splits
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_id AND public.is_trip_member(e.trip_id))
  );
CREATE POLICY "splits_update_member" ON public.expense_splits
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_id AND public.is_trip_member(e.trip_id))
  );
CREATE POLICY "splits_delete_member" ON public.expense_splits
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_id AND public.is_trip_member(e.trip_id))
  );

-- SETTLEMENTS policies
CREATE POLICY "settlements_select_member" ON public.settlements
  FOR SELECT USING (public.is_trip_member(trip_id));
CREATE POLICY "settlements_insert_member" ON public.settlements
  FOR INSERT WITH CHECK (public.is_trip_member(trip_id));
CREATE POLICY "settlements_update_member" ON public.settlements
  FOR UPDATE USING (public.is_trip_member(trip_id))
  WITH CHECK (public.is_trip_member(trip_id));

-- STOP_AI_GUIDES policies (shared public city cache, readable by any authenticated user)
CREATE POLICY "ai_guides_select_auth" ON public.stop_ai_guides
  FOR SELECT USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY "ai_guides_insert_auth" ON public.stop_ai_guides
  FOR INSERT WITH CHECK ((SELECT auth.uid()) IS NOT NULL);

-- TRIP_ACTIVITIES policies
CREATE POLICY "activities_select_member" ON public.trip_activities
  FOR SELECT USING (public.is_trip_member(trip_id));
CREATE POLICY "activities_insert_member" ON public.trip_activities
  FOR INSERT WITH CHECK (public.is_trip_member(trip_id));

-- ============================================================================
-- ATOMIC RPCs
-- ============================================================================

-- Helper to generate a clean 6-character join code
CREATE OR REPLACE FUNCTION public.generate_join_code()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text := '';
  i int;
BEGIN
  FOR i IN 1..6 LOOP
    code := code || substr(chars, floor(random() * length(chars) + 1)::int, 1);
  END LOOP;
  RETURN code;
END;
$$;

-- RPC 1: Create Trip + Admin Member + Origin/Destination Stops + Initial Leg atomically
CREATE OR REPLACE FUNCTION public.create_trip_with_setup(
  p_name text,
  p_origin text,
  p_destination text,
  p_start_date date,
  p_end_date date,
  p_base_currency char(3),
  p_creator_name text,
  p_creator_upi text DEFAULT NULL,
  p_budget_minor bigint DEFAULT NULL,
  p_origin_lat double precision DEFAULT NULL,
  p_origin_lng double precision DEFAULT NULL,
  p_dest_lat double precision DEFAULT NULL,
  p_dest_lng double precision DEFAULT NULL,
  p_initial_mode text DEFAULT 'car'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trip_id uuid;
  v_member_id uuid;
  v_origin_id uuid;
  v_dest_id uuid;
  v_code text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  LOOP
    v_code := public.generate_join_code();
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.trips WHERE join_code = v_code);
  END LOOP;

  INSERT INTO public.trips (
    name, origin, destination, start_date, end_date,
    base_currency, join_code, budget_minor, created_by
  )
  VALUES (
    p_name, p_origin, p_destination, p_start_date, p_end_date,
    COALESCE(p_base_currency, 'INR'), v_code, p_budget_minor, v_uid
  )
  RETURNING id INTO v_trip_id;

  INSERT INTO public.trip_members (
    trip_id, user_id, display_name, role, upi_id, joined_at, status
  )
  VALUES (
    v_trip_id, v_uid, p_creator_name, 'admin', p_creator_upi, p_start_date, 'active'
  )
  RETURNING id INTO v_member_id;

  INSERT INTO public.route_stops (trip_id, name, lat, lng, sort_key, notes)
  VALUES (v_trip_id, p_origin, p_origin_lat, p_origin_lng, 'a0', 'Trip Origin')
  RETURNING id INTO v_origin_id;

  INSERT INTO public.route_stops (trip_id, name, lat, lng, sort_key, notes)
  VALUES (v_trip_id, p_destination, p_dest_lat, p_dest_lng, 'a1', 'Final Destination')
  RETURNING id INTO v_dest_id;

  INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode)
  VALUES (v_trip_id, v_origin_id, v_dest_id, COALESCE(p_initial_mode, 'car'));

  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES (v_trip_id, v_member_id, 'trip_created', p_creator_name || ' created trip "' || p_name || '"');

  RETURN v_trip_id;
END;
$$;

-- RPC 2: Join Trip by Share Code (accessible to non-members securely)
CREATE OR REPLACE FUNCTION public.join_trip_by_code(
  p_join_code text,
  p_display_name text,
  p_upi_id text DEFAULT NULL,
  p_joined_at date DEFAULT CURRENT_DATE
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

  INSERT INTO public.trip_members (
    trip_id, user_id, display_name, role, upi_id, joined_at, status
  )
  VALUES (
    v_trip.id, v_uid, p_display_name, 'member', p_upi_id,
    GREATEST(v_trip.start_date, COALESCE(p_joined_at, CURRENT_DATE)), 'active'
  )
  RETURNING * INTO v_member;

  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES (v_trip.id, v_member.id, 'member_joined', p_display_name || ' joined the trip');

  RETURN jsonb_build_object('trip_id', v_trip.id, 'member_id', v_member.id, 'already_member', false);
END;
$$;

-- RPC 3: Atomic Save Expense + Splits (enforces SUM(share_minor) = amount_minor)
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
  p_actor_member_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip_status text;
  v_expense_id uuid;
  v_sum_shares bigint := 0;
  v_item jsonb;
  v_updated_rows int;
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT status INTO v_trip_status FROM public.trips WHERE id = p_trip_id;
  IF v_trip_status = 'closed' THEN
    RAISE EXCEPTION 'Trip is closed. Reopen the trip to modify expenses.';
  END IF;

  IF p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be positive';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_splits)
  LOOP
    v_sum_shares := v_sum_shares + (v_item->>'share_minor')::bigint;
  END LOOP;

  IF v_sum_shares <> p_amount_minor THEN
    RAISE EXCEPTION 'Split sum (%) does not equal expense total (%)', v_sum_shares, p_amount_minor;
  END IF;

  IF p_expense_id IS NULL THEN
    INSERT INTO public.expenses (
      trip_id, stop_id, title, category, expense_date, paid_by_member_id,
      split_type, is_fixed_cost, amount_minor, original_currency, original_amount_minor, fx_rate
    )
    VALUES (
      p_trip_id, p_stop_id, p_title, p_category, p_expense_date, p_paid_by_member_id,
      p_split_type, p_is_fixed_cost, p_amount_minor,
      COALESCE(p_original_currency, 'INR'),
      COALESCE(p_original_amount_minor, p_amount_minor),
      COALESCE(p_fx_rate, 1)
    )
    RETURNING id INTO v_expense_id;

    INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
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
      fx_rate = COALESCE(p_fx_rate, 1),
      version = version + 1
    WHERE id = p_expense_id AND trip_id = p_trip_id AND version = p_expected_version;

    GET DIAGNOSTICS v_updated_rows = ROW_COUNT;
    IF v_updated_rows = 0 THEN
      RAISE EXCEPTION 'CONFLICT: Expense was modified by another member. Refreshing latest data.';
    END IF;

    v_expense_id := p_expense_id;
    DELETE FROM public.expense_splits WHERE expense_id = v_expense_id;

    INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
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

-- RPC 4: Atomic Insert Route Stop & Rewire Adjacent Legs
CREATE OR REPLACE FUNCTION public.insert_route_stop_atomic(
  p_trip_id uuid,
  p_name text,
  p_lat double precision,
  p_lng double precision,
  p_sort_key text,
  p_prev_stop_id uuid,
  p_next_stop_id uuid,
  p_mode_from_prev text DEFAULT 'car',
  p_mode_to_next text DEFAULT 'car',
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
BEGIN
  IF NOT public.is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  INSERT INTO public.route_stops (
    trip_id, name, lat, lng, sort_key, arrival_at, departure_at, stay_duration_mins, notes
  )
  VALUES (
    p_trip_id, p_name, p_lat, p_lng, p_sort_key, p_arrival_at, p_departure_at, p_stay_duration_mins, COALESCE(p_notes, '')
  )
  RETURNING id INTO v_new_stop_id;

  IF p_prev_stop_id IS NOT NULL AND p_next_stop_id IS NOT NULL THEN
    DELETE FROM public.route_legs
    WHERE trip_id = p_trip_id AND from_stop_id = p_prev_stop_id AND to_stop_id = p_next_stop_id;
  END IF;

  IF p_prev_stop_id IS NOT NULL THEN
    INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode)
    VALUES (p_trip_id, p_prev_stop_id, v_new_stop_id, COALESCE(p_mode_from_prev, 'car'));
  END IF;

  IF p_next_stop_id IS NOT NULL THEN
    INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode)
    VALUES (p_trip_id, v_new_stop_id, p_next_stop_id, COALESCE(p_mode_to_next, 'car'));
  END IF;

  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES (p_trip_id, p_actor_member_id, 'stop_added', 'Added stop "' || p_name || '" to the route');

  RETURN v_new_stop_id;
END;
$$;

-- RPC 5: Clone Pre-Filled Rajasthan Demo Trip (Isolated per Evaluator)
CREATE OR REPLACE FUNCTION public.clone_rajasthan_demo()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trip_id uuid;
  v_code text;
  v_aman uuid;
  v_riya uuid;
  v_karan uuid;
  v_neha uuid;
  v_delhi uuid;
  v_jaipur uuid;
  v_ajmer uuid;
  v_pushkar uuid;
  v_udaipur uuid;
  v_exp1 uuid;
  v_exp2 uuid;
  v_exp3 uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  LOOP
    v_code := public.generate_join_code();
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.trips WHERE join_code = v_code);
  END LOOP;

  INSERT INTO public.trips (
    name, origin, destination, start_date, end_date,
    base_currency, join_code, status, budget_minor, is_demo, created_by
  )
  VALUES (
    'Rajasthan Trip (Demo)', 'Delhi', 'Udaipur', '2026-12-01', '2026-12-06',
    'INR', v_code, 'active', 2500000, true, v_uid
  )
  RETURNING id INTO v_trip_id;

  -- Members: Aman (Admin, Day 1), Riya (Day 1), Karan (Day 1), Neha (Late Joiner Day 4)
  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, status)
  VALUES (v_trip_id, v_uid, 'Aman', 'admin', 'aman.tripsplit@okicici', '2026-12-01', 'active')
  RETURNING id INTO v_aman;

  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, status)
  VALUES (v_trip_id, NULL, 'Riya', 'member', 'riya.sharma@okaxis', '2026-12-01', 'active')
  RETURNING id INTO v_riya;

  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, status)
  VALUES (v_trip_id, NULL, 'Karan', 'member', 'karan.verma@oksbi', '2026-12-01', 'active')
  RETURNING id INTO v_karan;

  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, status)
  VALUES (v_trip_id, NULL, 'Neha', 'member', 'neha.kapoor@okhdfcbank', '2026-12-04', 'active')
  RETURNING id INTO v_neha;

  -- Route Stops: Delhi -> Jaipur -> Ajmer -> Pushkar -> Udaipur
  INSERT INTO public.route_stops (trip_id, name, lat, lng, sort_key, stay_duration_mins, notes)
  VALUES (v_trip_id, 'Delhi', 28.6139, 77.2090, 'a0', 120, 'Catch morning Shatabdi Express from New Delhi')
  RETURNING id INTO v_delhi;

  INSERT INTO public.route_stops (trip_id, name, lat, lng, sort_key, stay_duration_mins, notes)
  VALUES (v_trip_id, 'Jaipur', 26.9124, 75.7873, 'a1', 1440, 'Amber Fort, Hawa Mahal & Chokhi Dhani dinner')
  RETURNING id INTO v_jaipur;

  INSERT INTO public.route_stops (trip_id, name, lat, lng, sort_key, stay_duration_mins, notes)
  VALUES (v_trip_id, 'Ajmer', 26.4499, 74.6399, 'a1V', 240, 'Inserted mid-trip on Day 3 for Dargah Sharif & Ana Sagar Lake')
  RETURNING id INTO v_ajmer;

  INSERT INTO public.route_stops (trip_id, name, lat, lng, sort_key, stay_duration_mins, notes)
  VALUES (v_trip_id, 'Pushkar', 26.4897, 74.5511, 'a2', 720, 'Neha joins here on Day 4! Camel safari & sunset ghat')
  RETURNING id INTO v_pushkar;

  INSERT INTO public.route_stops (trip_id, name, lat, lng, sort_key, stay_duration_mins, notes)
  VALUES (v_trip_id, 'Udaipur', 24.5854, 73.7125, 'a3', 1440, 'Lake Pichola boat ride & City Palace finale')
  RETURNING id INTO v_udaipur;

  -- Route Legs
  INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode, distance_km, duration_mins)
  VALUES
    (v_trip_id, v_delhi, v_jaipur, 'train', 287.10, 278),
    (v_trip_id, v_jaipur, v_ajmer, 'car', 135.40, 155),
    (v_trip_id, v_ajmer, v_pushkar, 'bike', 15.20, 32),
    (v_trip_id, v_pushkar, v_udaipur, 'bus', 283.70, 340);

  -- Expense 1: Upfront Jaipur Hotel (9000 INR = 900000 paise, split 3 ways)
  INSERT INTO public.expenses (
    trip_id, stop_id, title, category, expense_date, paid_by_member_id,
    split_type, is_fixed_cost, amount_minor, original_currency, original_amount_minor, fx_rate
  )
  VALUES (
    v_trip_id, v_jaipur, 'Jaipur Heritage Hotel (Advance)', 'stay', '2026-12-01', v_aman,
    'equal', true, 900000, 'INR', 900000, 1
  )
  RETURNING id INTO v_exp1;

  INSERT INTO public.expense_splits (expense_id, member_id, share_minor)
  VALUES (v_exp1, v_aman, 300000), (v_exp1, v_riya, 300000), (v_exp1, v_karan, 300000);

  -- Expense 2: Day 2 Jaipur Dinner (2400 INR = 240000 paise, split 3 ways)
  INSERT INTO public.expenses (
    trip_id, stop_id, title, category, expense_date, paid_by_member_id,
    split_type, is_fixed_cost, amount_minor, original_currency, original_amount_minor, fx_rate
  )
  VALUES (
    v_trip_id, v_jaipur, 'Jaipur Traditional Thali Dinner', 'food', '2026-12-02', v_riya,
    'equal', false, 240000, 'INR', 240000, 1
  )
  RETURNING id INTO v_exp2;

  INSERT INTO public.expense_splits (expense_id, member_id, share_minor)
  VALUES (v_exp2, v_aman, 80000), (v_exp2, v_riya, 80000), (v_exp2, v_karan, 80000);

  -- Expense 3: Day 4 Scooter Rental in Pushkar (1200 INR = 120000 paise, split 4 ways incl. Neha)
  INSERT INTO public.expenses (
    trip_id, stop_id, title, category, expense_date, paid_by_member_id,
    split_type, is_fixed_cost, amount_minor, original_currency, original_amount_minor, fx_rate
  )
  VALUES (
    v_trip_id, v_pushkar, 'Pushkar Scooter Rental', 'transport', '2026-12-04', v_karan,
    'equal', false, 120000, 'INR', 120000, 1
  )
  RETURNING id INTO v_exp3;

  INSERT INTO public.expense_splits (expense_id, member_id, share_minor)
  VALUES (v_exp3, v_aman, 30000), (v_exp3, v_riya, 30000), (v_exp3, v_karan, 30000), (v_exp3, v_neha, 30000);

  -- Activity Log
  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES
    (v_trip_id, v_aman, 'trip_created', 'Aman created Rajasthan Trip (Days 1–6)'),
    (v_trip_id, v_aman, 'expense_added', 'Aman added upfront Jaipur Heritage Hotel (₹9,000)'),
    (v_trip_id, v_riya, 'expense_added', 'Riya added Jaipur Traditional Thali Dinner (₹2,400)'),
    (v_trip_id, v_aman, 'stop_added', 'Aman inserted Ajmer between Jaipur and Pushkar on Day 3'),
    (v_trip_id, v_neha, 'member_joined', 'Neha joined the trip on Day 4'),
    (v_trip_id, v_karan, 'expense_added', 'Karan added Pushkar Scooter Rental (₹1,200) split 4 ways');

  RETURN v_trip_id;
END;
$$;

-- Enable Supabase Realtime on collaborative tables
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE
    public.trips,
    public.trip_members,
    public.route_stops,
    public.route_legs,
    public.expenses,
    public.expense_splits,
    public.settlements,
    public.trip_activities;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Grant schema, table, and RPC privileges to authenticated users (RLS still enforces strict per-trip isolation)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
