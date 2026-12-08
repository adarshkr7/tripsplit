-- 003_security_hardening.sql
-- Prevents frontend privilege escalation, direct split/member tampering, and closed-trip mutations.

CREATE OR REPLACE FUNCTION public.is_trip_active(target_trip uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trips
    WHERE id = target_trip AND status = 'active'
  );
$$;

-- 1. HARDEN TRIP_MEMBERS: No uninvited self-inserts; non-admins cannot escalate role or tamper with dates
DROP POLICY IF EXISTS "members_insert_admin_or_self" ON public.trip_members;
CREATE POLICY "members_insert_admin_only" ON public.trip_members
  FOR INSERT WITH CHECK (public.is_trip_admin(trip_id));

CREATE OR REPLACE FUNCTION public.guard_trip_member_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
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

-- 2. HARDEN ROUTE_STOPS & ROUTE_LEGS: Block mutations when trip is closed
DROP POLICY IF EXISTS "stops_insert_member" ON public.route_stops;
DROP POLICY IF EXISTS "stops_update_member" ON public.route_stops;
DROP POLICY IF EXISTS "stops_delete_member" ON public.route_stops;

CREATE POLICY "stops_insert_active_member" ON public.route_stops
  FOR INSERT WITH CHECK (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));
CREATE POLICY "stops_update_active_member" ON public.route_stops
  FOR UPDATE USING (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id))
  WITH CHECK (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));
CREATE POLICY "stops_delete_active_member" ON public.route_stops
  FOR DELETE USING (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));

DROP POLICY IF EXISTS "legs_insert_member" ON public.route_legs;
DROP POLICY IF EXISTS "legs_update_member" ON public.route_legs;
DROP POLICY IF EXISTS "legs_delete_member" ON public.route_legs;

CREATE POLICY "legs_insert_active_member" ON public.route_legs
  FOR INSERT WITH CHECK (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));
CREATE POLICY "legs_update_active_member" ON public.route_legs
  FOR UPDATE USING (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id))
  WITH CHECK (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));
CREATE POLICY "legs_delete_active_member" ON public.route_legs
  FOR DELETE USING (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));

-- 3. HARDEN EXPENSES & EXPENSE_SPLITS: Force all inserts/updates through save_expense_with_splits RPC
DROP POLICY IF EXISTS "expenses_insert_member" ON public.expenses;
DROP POLICY IF EXISTS "expenses_update_member" ON public.expenses;
DROP POLICY IF EXISTS "expenses_delete_member" ON public.expenses;

CREATE POLICY "expenses_delete_active_member" ON public.expenses
  FOR DELETE USING (public.is_trip_member(trip_id) AND public.is_trip_active(trip_id));

DROP POLICY IF EXISTS "splits_insert_member" ON public.expense_splits;
DROP POLICY IF EXISTS "splits_update_member" ON public.expense_splits;
DROP POLICY IF EXISTS "splits_delete_member" ON public.expense_splits;

-- 4. HARDEN SETTLEMENTS: Enforce both members belong to the same trip
DROP POLICY IF EXISTS "settlements_insert_member" ON public.settlements;
CREATE POLICY "settlements_insert_member" ON public.settlements
  FOR INSERT WITH CHECK (
    public.is_trip_member(trip_id)
    AND EXISTS (SELECT 1 FROM public.trip_members fm WHERE fm.id = from_member_id AND fm.trip_id = trip_id)
    AND EXISTS (SELECT 1 FROM public.trip_members tm WHERE tm.id = to_member_id AND tm.trip_id = trip_id)
  );

-- 5. HARDEN insert_route_stop_atomic: Reject closed trips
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
  IF NOT public.is_trip_active(p_trip_id) THEN
    RAISE EXCEPTION 'Trip is closed. Reopen the trip to modify the route.';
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

-- 6. HARDEN save_expense_with_splits: Enforce member ownership, non-negative shares, and Admin-only date overrides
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
  v_trip public.trips%ROWTYPE;
  v_expense_id uuid;
  v_sum_shares bigint := 0;
  v_item jsonb;
  v_share bigint;
  v_member public.trip_members%ROWTYPE;
  v_is_admin boolean;
  v_is_excluded boolean;
  v_updated_rows int;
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

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
