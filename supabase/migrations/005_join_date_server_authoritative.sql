-- 005_join_date_server_authoritative.sql
-- Make join_trip_by_code use a server-authoritative membership join date.
--
-- The client-supplied p_joined_at parameter is retained for backward
-- compatibility but is IGNORED. The actual joined_at is determined by the
-- database as GREATEST(trip.start_date, CURRENT_DATE), so an ordinary joining
-- user cannot backdate to claim earlier expenses nor provide a future date to
-- manipulate participation.
--
-- Historical administrative date corrections remain possible only through the
-- existing admin-only apply_member_date_reconciliation() RPC
-- (defined in 004_ledger_security_enhancements.sql), which appends zero-sum
-- adjustments without mutating immutable expense_splits.
--
-- This migration only replaces the RPC function body; it does not alter any
-- existing rows, so existing trips and members are unaffected.

CREATE OR REPLACE FUNCTION public.join_trip_by_code(
  p_join_code text,
  p_display_name text,
  p_upi_id text DEFAULT NULL,
  p_joined_at date DEFAULT NULL -- retained for backward compatibility; ignored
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

  -- Server-authoritative join date: cannot be backdated or future-dated by the
  -- client. Clamp to trip start date so a user joining before the trip starts
  -- is dated from start_date (consistent with date-based eligibility semantics).
  v_joined_at := GREATEST(v_trip.start_date, CURRENT_DATE);

  INSERT INTO public.trip_members (
    trip_id, user_id, display_name, role, upi_id, joined_at, status
  )
  VALUES (
    v_trip.id, v_uid, p_display_name, 'member', p_upi_id,
    v_joined_at, 'active'
  )
  RETURNING * INTO v_member;

  INSERT INTO public.trip_activities (trip_id, actor_member_id, action_type, summary)
  VALUES (v_trip.id, v_member.id, 'member_joined', p_display_name || ' joined the trip');

  RETURN jsonb_build_object('trip_id', v_trip.id, 'member_id', v_member.id, 'already_member', false);
END;
$$;
