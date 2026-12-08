-- 004_ledger_security_enhancements.sql
-- Adds Append-Only Reconciliation Ledger, Shared-Store Postgres Rate Limiter,
-- Expense Comments, Admin Lifecycle Guards, Join-Code Rotation & Enhanced Rajasthan Demo.

-- ============================================================================
-- 1. APPEND-ONLY RECONCILIATION LEDGER
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.reconciliation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  admin_member_id uuid REFERENCES public.trip_members(id) ON DELETE SET NULL,
  target_member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE,
  old_joined_at date NOT NULL,
  new_joined_at date NOT NULL,
  old_left_at date,
  new_left_at date,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recon_events_trip
  ON public.reconciliation_events (trip_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.expense_split_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_event_id uuid NOT NULL REFERENCES public.reconciliation_events(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  expense_id uuid NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE,
  delta_minor bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_split_adjustments_trip_exp
  ON public.expense_split_adjustments (trip_id, expense_id);

ALTER TABLE public.reconciliation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_split_adjustments ENABLE ROW LEVEL SECURITY;

-- Strict Read-Only RLS for trip members; writes ONLY via apply_member_date_reconciliation RPC
CREATE POLICY "recon_events_select_member" ON public.reconciliation_events
  FOR SELECT USING (public.is_trip_member(trip_id));

CREATE POLICY "split_adjustments_select_member" ON public.expense_split_adjustments
  FOR SELECT USING (public.is_trip_member(trip_id));

-- Atomic Append-Only Reconciliation RPC
CREATE OR REPLACE FUNCTION public.apply_member_date_reconciliation(
  p_trip_id uuid,
  p_target_member_id uuid,
  p_new_joined_at date,
  p_new_left_at date DEFAULT NULL,
  p_reason text DEFAULT '',
  p_adjustments jsonb DEFAULT '[]'::jsonb,
  p_actor_member_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.trip_members%ROWTYPE;
  v_admin_id uuid;
  v_event_id uuid;
  v_exp_id uuid;
  v_exp_sum bigint;
  v_item jsonb;
  v_member_id uuid;
  v_delta bigint;
  v_orig bigint;
  v_prior_adj bigint;
  v_override text;
BEGIN
  IF NOT public.is_trip_admin(p_trip_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only Trip Admin can reconcile member dates';
  END IF;

  IF NOT public.is_trip_active(p_trip_id) THEN
    RAISE EXCEPTION 'Trip is closed. Reopen the trip before reconciling dates.';
  END IF;

  IF p_new_left_at IS NOT NULL AND p_new_left_at < p_new_joined_at THEN
    RAISE EXCEPTION 'Exit date cannot be earlier than join date';
  END IF;

  SELECT * INTO v_target FROM public.trip_members
  WHERE id = p_target_member_id AND trip_id = p_trip_id;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Target member does not belong to this trip';
  END IF;

  IF p_actor_member_id IS NOT NULL THEN
    v_admin_id := p_actor_member_id;
  ELSE
    SELECT id INTO v_admin_id FROM public.trip_members
    WHERE trip_id = p_trip_id AND user_id = auth.uid() AND role = 'admin'
    LIMIT 1;
  END IF;

  -- Validate every expense group has SUM(delta_minor) = 0
  FOR v_exp_id, v_exp_sum IN
    SELECT (elem->>'expense_id')::uuid, SUM((elem->>'delta_minor')::bigint)
    FROM jsonb_array_elements(p_adjustments) AS elem
    GROUP BY (elem->>'expense_id')::uuid
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.expenses WHERE id = v_exp_id AND trip_id = p_trip_id) THEN
      RAISE EXCEPTION 'Expense % does not belong to trip %', v_exp_id, p_trip_id;
    END IF;

    IF v_exp_sum <> 0 THEN
      RAISE EXCEPTION 'Zero-sum invariant violated for expense %: delta sum = %', v_exp_id, v_exp_sum;
    END IF;
  END LOOP;

  -- Validate non-negative effective shares and preserve overridden rows
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_adjustments)
  LOOP
    v_exp_id := (v_item->>'expense_id')::uuid;
    v_member_id := (v_item->>'member_id')::uuid;
    v_delta := (v_item->>'delta_minor')::bigint;

    IF NOT EXISTS (SELECT 1 FROM public.trip_members WHERE id = v_member_id AND trip_id = p_trip_id) THEN
      RAISE EXCEPTION 'Member % does not belong to trip %', v_member_id, p_trip_id;
    END IF;

    SELECT COALESCE(share_minor, 0), override_reason
    INTO v_orig, v_override
    FROM public.expense_splits
    WHERE expense_id = v_exp_id AND member_id = v_member_id;

    v_orig := COALESCE(v_orig, 0);

    IF v_override IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot auto-reconcile overridden split on expense % for member %', v_exp_id, v_member_id;
    END IF;

    SELECT COALESCE(SUM(delta_minor), 0) INTO v_prior_adj
    FROM public.expense_split_adjustments
    WHERE expense_id = v_exp_id AND member_id = v_member_id;

    IF (v_orig + v_prior_adj + v_delta) < 0 THEN
      RAISE EXCEPTION 'Effective share would become negative for expense % member %', v_exp_id, v_member_id;
    END IF;
  END LOOP;

  -- Create immutable reconciliation event
  INSERT INTO public.reconciliation_events (
    trip_id, admin_member_id, target_member_id,
    old_joined_at, new_joined_at, old_left_at, new_left_at, reason
  )
  VALUES (
    p_trip_id, v_admin_id, p_target_member_id,
    v_target.joined_at, p_new_joined_at, v_target.left_at, p_new_left_at, COALESCE(p_reason, '')
  )
  RETURNING id INTO v_event_id;

  -- Append zero-sum split adjustments (never mutating original expense_splits)
  IF jsonb_array_length(p_adjustments) > 0 THEN
    INSERT INTO public.expense_split_adjustments (
      reconciliation_event_id, trip_id, expense_id, member_id, delta_minor
    )
    SELECT
      v_event_id,
      p_trip_id,
      (elem->>'expense_id')::uuid,
      (elem->>'member_id')::uuid,
      (elem->>'delta_minor')::bigint
    FROM jsonb_array_elements(p_adjustments) AS elem
    WHERE (elem->>'delta_minor')::bigint <> 0;
  END IF;

  -- Update member window
  UPDATE public.trip_members
  SET
    joined_at = p_new_joined_at,
    left_at = p_new_left_at,
    status = CASE WHEN p_new_left_at IS NOT NULL THEN 'left' ELSE 'active' END
  WHERE id = p_target_member_id;

  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES (
    p_trip_id,
    v_admin_id,
    'member_reconciled',
    'Reconciled ' || v_target.display_name || ' dates (' || p_new_joined_at ||
      COALESCE(' → left ' || p_new_left_at, ' → active') || ')'
  );

  RETURN v_event_id;
END;
$$;

-- ============================================================================
-- 2. SHARED-STORE POSTGRES RATE LIMITER
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 1
);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
-- Zero client policies: accessed solely via SECURITY DEFINER check_and_increment_rate_limit

CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_bucket_key text,
  p_max_requests integer,
  p_window_seconds integer
)
RETURNS TABLE(allowed boolean, remaining integer, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_window_start timestamptz;
  v_count integer;
  v_reset_at timestamptz;
BEGIN
  INSERT INTO public.api_rate_limits (bucket_key, window_start, request_count)
  VALUES (p_bucket_key, v_now, 1)
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    window_start = CASE
      WHEN public.api_rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
        THEN v_now
      ELSE public.api_rate_limits.window_start
    END,
    request_count = CASE
      WHEN public.api_rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
        THEN 1
      WHEN public.api_rate_limits.request_count <= p_max_requests
        THEN public.api_rate_limits.request_count + 1
      ELSE public.api_rate_limits.request_count
    END
  RETURNING api_rate_limits.window_start, api_rate_limits.request_count
  INTO v_window_start, v_count;

  v_reset_at := v_window_start + make_interval(secs => p_window_seconds);

  allowed := v_count <= p_max_requests;
  remaining := GREATEST(0, p_max_requests - v_count);
  retry_after_seconds := CASE
    WHEN allowed THEN 0
    ELSE GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_reset_at - v_now)))::integer)
  END;

  RETURN NEXT;
END;
$$;

-- ============================================================================
-- 3. EXPENSE COMMENTS & ADMIN LIFECYCLE GUARDS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.expense_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  expense_id uuid NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.trip_members(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_comments_exp
  ON public.expense_comments (expense_id, created_at ASC);

ALTER TABLE public.expense_comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "comments_select_member" ON public.expense_comments
  FOR SELECT USING (public.is_trip_member(trip_id));

CREATE POLICY "comments_insert_member" ON public.expense_comments
  FOR INSERT WITH CHECK (
    public.is_trip_member(trip_id)
    AND EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = expense_id AND e.trip_id = trip_id)
    AND EXISTS (SELECT 1 FROM public.trip_members m WHERE m.id = member_id AND m.trip_id = trip_id)
  );

CREATE POLICY "comments_delete_admin_or_author" ON public.expense_comments
  FOR DELETE USING (
    public.is_trip_admin(trip_id)
    OR EXISTS (
      SELECT 1 FROM public.trip_members m
      WHERE m.id = member_id AND m.user_id = (SELECT auth.uid())
    )
  );

-- Guard against removing/demoting last Trip Admin and deleting members with financial records
CREATE OR REPLACE FUNCTION public.guard_trip_member_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_remaining_admins integer;
  v_trip_exists boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.trips WHERE id = OLD.trip_id) INTO v_trip_exists;
  -- Allow cascading deletion when parent trip itself is being deleted
  IF NOT v_trip_exists THEN
    RETURN OLD;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF EXISTS (
      SELECT 1 FROM public.expenses WHERE paid_by_member_id = OLD.id
      UNION ALL
      SELECT 1 FROM public.expense_splits WHERE member_id = OLD.id
      UNION ALL
      SELECT 1 FROM public.expense_split_adjustments WHERE member_id = OLD.id
      UNION ALL
      SELECT 1 FROM public.settlements WHERE from_member_id = OLD.id OR to_member_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'Cannot delete a member who has expenses, splits, or settlements. Set their exit date instead.';
    END IF;
  END IF;

  IF OLD.role = 'admin' AND (
    TG_OP = 'DELETE'
    OR NEW.role <> 'admin'
    OR NEW.status = 'left'
  ) THEN
    SELECT COUNT(*) INTO v_remaining_admins
    FROM public.trip_members
    WHERE trip_id = OLD.trip_id
      AND id <> OLD.id
      AND role = 'admin'
      AND status = 'active';

    IF v_remaining_admins = 0 THEN
      RAISE EXCEPTION 'Cannot remove or demote the last active Trip Admin.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_trip_member_lifecycle ON public.trip_members;
CREATE TRIGGER trg_guard_trip_member_lifecycle
  BEFORE UPDATE OR DELETE ON public.trip_members
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_trip_member_lifecycle();

-- Rotate Join Code RPC (Trip Admin only)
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

  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES (p_trip_id, v_admin_id, 'join_code_rotated', 'Admin rotated the trip invite code');

  RETURN v_new_code;
END;
$$;

-- ============================================================================
-- 4. UPDATED RAJASTHAN DEMO (Late Joiner Neha Day 4 + Early Leaver Karan Day 6)
-- ============================================================================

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
  v_exp4 uuid;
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
    'Rajasthan Trip (Demo)', 'Delhi', 'Udaipur', '2026-12-01', '2026-12-07',
    'INR', v_code, 'active', 2500000, true, v_uid
  )
  RETURNING id INTO v_trip_id;

  -- Members: Aman (Admin, Day 1), Riya (Day 1), Karan (Day 1 -> leaves Day 6), Neha (Late Joiner Day 4)
  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, left_at, status)
  VALUES (v_trip_id, v_uid, 'Aman', 'admin', 'aman.tripsplit@okicici', '2026-12-01', NULL, 'active')
  RETURNING id INTO v_aman;

  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, left_at, status)
  VALUES (v_trip_id, NULL, 'Riya', 'member', 'riya.sharma@okaxis', '2026-12-01', NULL, 'active')
  RETURNING id INTO v_riya;

  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, left_at, status)
  VALUES (v_trip_id, NULL, 'Karan', 'member', 'karan.verma@oksbi', '2026-12-01', '2026-12-06', 'left')
  RETURNING id INTO v_karan;

  INSERT INTO public.trip_members (trip_id, user_id, display_name, role, upi_id, joined_at, left_at, status)
  VALUES (v_trip_id, NULL, 'Neha', 'member', 'neha.kapoor@okhdfcbank', '2026-12-04', NULL, 'active')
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
  VALUES (v_trip_id, 'Udaipur', 24.5854, 73.7125, 'a3', 1440, 'Karan departs Day 6; Aman, Riya & Neha do Lake Pichola boat & finale stay')
  RETURNING id INTO v_udaipur;

  -- Route Legs
  INSERT INTO public.route_legs (trip_id, from_stop_id, to_stop_id, travel_mode, distance_km, duration_mins)
  VALUES
    (v_trip_id, v_delhi, v_jaipur, 'train', 287.10, 308),
    (v_trip_id, v_jaipur, v_ajmer, 'car', 135.40, 155),
    (v_trip_id, v_ajmer, v_pushkar, 'bike', 15.20, 32),
    (v_trip_id, v_pushkar, v_udaipur, 'bus', 283.70, 355);

  -- Expense 1: Upfront Jaipur Hotel (9000 INR, Day 1, split 3 ways: Aman/Riya/Karan; Neha excluded)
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

  -- Expense 2: Day 2 Jaipur Dinner (2400 INR, split 3 ways: Aman/Riya/Karan; Neha excluded)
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

  -- Expense 3: Day 4 Scooter Rental in Pushkar (1200 INR, split 4 ways incl. Neha)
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

  -- Expense 4: Day 7 Udaipur Boat & Finale Stay (1500 INR, split 3 ways: Aman/Riya/Neha; Karan left Day 6)
  INSERT INTO public.expenses (
    trip_id, stop_id, title, category, expense_date, paid_by_member_id,
    split_type, is_fixed_cost, amount_minor, original_currency, original_amount_minor, fx_rate
  )
  VALUES (
    v_trip_id, v_udaipur, 'Udaipur Lake Boat & Finale Stay', 'activities', '2026-12-07', v_aman,
    'equal', true, 150000, 'INR', 150000, 1
  )
  RETURNING id INTO v_exp4;

  INSERT INTO public.expense_splits (expense_id, member_id, share_minor)
  VALUES (v_exp4, v_aman, 50000), (v_exp4, v_riya, 50000), (v_exp4, v_neha, 50000);

  -- Activity Log
  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES
    (v_trip_id, v_aman, 'trip_created', 'Aman created Rajasthan Trip (Days 1–7)'),
    (v_trip_id, v_aman, 'expense_added', 'Aman added upfront Jaipur Heritage Hotel (₹9,000)'),
    (v_trip_id, v_riya, 'expense_added', 'Riya added Jaipur Traditional Thali Dinner (₹2,400)'),
    (v_trip_id, v_aman, 'stop_added', 'Aman inserted Ajmer between Jaipur and Pushkar on Day 3'),
    (v_trip_id, v_neha, 'member_joined', 'Neha joined the trip on Day 4'),
    (v_trip_id, v_karan, 'expense_added', 'Karan added Pushkar Scooter Rental (₹1,200) split 4 ways'),
    (v_trip_id, v_karan, 'member_left', 'Karan left early on Day 6 (excluded from Day 7 Udaipur finale)'),
    (v_trip_id, v_aman, 'expense_added', 'Aman added Udaipur Lake Boat & Finale Stay (₹1,500) split 3 ways');

  RETURN v_trip_id;
END;
$$;

-- Realtime & Grants for new tables/RPCs
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE
    public.reconciliation_events,
    public.expense_split_adjustments,
    public.expense_comments;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

GRANT SELECT ON public.reconciliation_events, public.expense_split_adjustments TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.expense_comments TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
