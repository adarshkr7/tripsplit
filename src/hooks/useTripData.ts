'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateJitteredKeyBetween } from '@/lib/finance/fractional';
import { estimateLegMetrics } from '@/lib/finance/haversine';
import { computeSettlementAnalysis } from '@/lib/finance/settlement';
import type {
  ExpenseCategory,
  OverrideReason,
  SplitType,
  TravelMode,
} from '@/lib/finance/types';
import { createClient, ensureAnonymousSession } from '@/lib/supabase/client';
import type {
  Expense,
  ExpenseComment,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  ReconciliationEvent,
  RouteLeg,
  RouteStop,
  SettlementRecord,
  Trip,
  TripActivity,
  TripMember,
} from '@/types/trip';

export interface SaveExpensePayload {
  expenseId?: string;
  expectedVersion?: number;
  stopId: string | null;
  title: string;
  category: ExpenseCategory;
  expenseDate: string;
  paidByMemberId: string;
  splitType: SplitType;
  isFixedCost: boolean;
  amountMinor: number;
  originalCurrency: string;
  originalAmountMinor: number;
  fxRate: number;
  fxRateMicros?: number;
  splits: {
    member_id: string;
    share_minor: number;
    override_reason: OverrideReason | null;
  }[];
}

export function sortStopsAscii(list: RouteStop[]): RouteStop[] {
  return [...list].sort((a, b) => {
    if (a.sort_key < b.sort_key) return -1;
    if (a.sort_key > b.sort_key) return 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function useTripData(tripId: string) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'info' | 'error' | 'success'; message: string } | null>(
    null
  );

  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [members, setMembers] = useState<TripMember[]>([]);
  const [stops, setStops] = useState<RouteStop[]>([]);
  const [legs, setLegs] = useState<RouteLeg[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [splits, setSplits] = useState<ExpenseSplit[]>([]);
  const [adjustments, setAdjustments] = useState<ExpenseSplitAdjustment[]>([]);
  const [reconciliationEvents, setReconciliationEvents] = useState<ReconciliationEvent[]>([]);
  const [comments, setComments] = useState<ExpenseComment[]>([]);
  const [settlements, setSettlements] = useState<SettlementRecord[]>([]);
  const [activities, setActivities] = useState<TripActivity[]>([]);
  const [onlineMemberNames, setOnlineMemberNames] = useState<string[]>([]);
  const [demoPersonaId, setDemoPersonaId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [hasV5Schema, setHasV5Schema] = useState(false);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'info' | 'error' | 'success', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const fetchAll = useCallback(async () => {
    try {
      const supabase = createClient();
      const uid = await ensureAnonymousSession(supabase);
      setAuthUserId(uid);

      const [
        tripRes,
        membersRes,
        stopsRes,
        legsRes,
        expensesRes,
        settlementsRes,
        activitiesRes,
        reconRes,
        adjRes,
        commentsRes,
      ] = await Promise.all([
        supabase.from('trips').select('*').eq('id', tripId).single(),
        supabase.from('trip_members').select('*').eq('trip_id', tripId).order('joined_at', { ascending: true }),
        supabase.from('route_stops').select('*').eq('trip_id', tripId),
        supabase.from('route_legs').select('*').eq('trip_id', tripId),
        supabase.from('expenses').select('*').eq('trip_id', tripId).order('expense_date', { ascending: false }).order('created_at', { ascending: false }),
        supabase.from('settlements').select('*').eq('trip_id', tripId).order('paid_at', { ascending: false }),
        supabase.from('trip_activity_events').select('*').eq('trip_id', tripId).order('created_at', { ascending: false }).limit(60),
        supabase.from('reconciliation_events').select('*').eq('trip_id', tripId).order('created_at', { ascending: false }),
        supabase.from('expense_split_adjustments').select('*').eq('trip_id', tripId).order('created_at', { ascending: true }),
        supabase.from('expense_comments').select('*').eq('trip_id', tripId).order('created_at', { ascending: true }),
      ]);

      if (tripRes.error || !tripRes.data) {
        setError(tripRes.error?.message ?? 'Trip not found or access denied.');
        setLoading(false);
        return;
      }

      const partialError =
        membersRes.error ??
        stopsRes.error ??
        legsRes.error ??
        expensesRes.error ??
        settlementsRes.error ??
        reconRes.error ??
        adjRes.error ??
        commentsRes.error;
      if (partialError) {
        const msg = `Failed to load complete trip records: ${partialError.message}`;
        setError(msg);
        showToast('error', msg);
        setLoading(false);
        return;
      }

      const expRows = (expensesRes.data ?? []) as Expense[];
      let splitRows: ExpenseSplit[] = [];
      if (expRows.length > 0) {
        const expIds = expRows.map((e) => e.id);
        const splitsRes = await supabase
          .from('expense_splits')
          .select('*')
          .in('expense_id', expIds);
        if (splitsRes.error) {
          const msg = `Failed to load expense splits: ${splitsRes.error.message}`;
          setError(msg);
          showToast('error', msg);
          setLoading(false);
          return;
        }
        splitRows = (splitsRes.data ?? []) as ExpenseSplit[];
      }

      const loadedTrip = tripRes.data as Trip;
      const loadedMembers = (membersRes.data ?? []) as TripMember[];

      let activityRows = (activitiesRes.data ?? []) as TripActivity[];
      if (activitiesRes.error) {
        setHasV5Schema(false);
        const legacyRes = await supabase
          .from('trip_activities')
          .select('*')
          .eq('trip_id', tripId)
          .order('created_at', { ascending: false })
          .limit(60);
        if (legacyRes.error) {
          const msg = `Failed to load trip activity feed: ${legacyRes.error.message}`;
          setError(msg);
          showToast('error', msg);
          setLoading(false);
          return;
        }
        activityRows = (legacyRes.data ?? []) as TripActivity[];
      } else {
        setHasV5Schema(true);
      }

      setError(null);
      setTrip(loadedTrip);
      setMembers(loadedMembers);
      setStops(sortStopsAscii((stopsRes.data ?? []) as RouteStop[]));
      setLegs((legsRes.data ?? []) as RouteLeg[]);
      setExpenses(expRows);
      setSplits(splitRows);
      setReconciliationEvents((reconRes.data ?? []) as ReconciliationEvent[]);
      setAdjustments((adjRes.data ?? []) as ExpenseSplitAdjustment[]);
      setComments((commentsRes.data ?? []) as ExpenseComment[]);
      setSettlements((settlementsRes.data ?? []) as SettlementRecord[]);
      setActivities(activityRows);
      setIsOffline(false);

      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            `tripsplit_offline_${tripId}`,
            JSON.stringify({
              trip: loadedTrip,
              members: loadedMembers,
              stops: sortStopsAscii((stopsRes.data ?? []) as RouteStop[]),
              legs: legsRes.data ?? [],
              expenses: expRows,
              splits: splitRows,
              reconciliationEvents: reconRes.data ?? [],
              adjustments: adjRes.data ?? [],
              comments: commentsRes.data ?? [],
              settlements: settlementsRes.data ?? [],
              activities: activityRows,
            })
          );
        } catch {
          // Ignore quota errors
        }
      }

      if (loadedTrip.is_demo && loadedMembers.length > 0) {
        const saved =
          typeof window !== 'undefined'
            ? window.localStorage.getItem(`tripsplit_demo_persona_${loadedTrip.id}`)
            : null;
        if (saved && loadedMembers.some((m) => m.id === saved)) {
          setDemoPersonaId(saved);
        } else {
          setDemoPersonaId((prev) => {
            if (prev && loadedMembers.some((m) => m.id === prev)) return prev;
            const admin = loadedMembers.find((m) => m.role === 'admin') ?? loadedMembers[0];
            return admin.id;
          });
        }
      }

      setError(null);
    } catch (err) {
      // Offline fallback: restore last cached snapshot if available
      if (typeof window !== 'undefined') {
        try {
          const cachedRaw = window.localStorage.getItem(`tripsplit_offline_${tripId}`);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            setTrip(cached.trip);
            setMembers(cached.members ?? []);
            setStops(sortStopsAscii(cached.stops ?? []));
            setLegs(cached.legs ?? []);
            setExpenses(cached.expenses ?? []);
            setSplits(cached.splits ?? []);
            setReconciliationEvents(cached.reconciliationEvents ?? []);
            setAdjustments(cached.adjustments ?? []);
            setComments(cached.comments ?? []);
            setSettlements(cached.settlements ?? []);
            setActivities(cached.activities ?? []);
            setIsOffline(true);
            setError(null);
            return;
          }
        } catch {
          // Ignore malformed offline cache
        }
      }
      setError(err instanceof Error ? err.message : 'Failed to load trip');
    } finally {
      setLoading(false);
    }
  }, [showToast, tripId]);

  useEffect(() => {
    void Promise.resolve().then(() => fetchAll());
    if (typeof window === 'undefined') return;
    const onOnline = () => {
      setIsOffline(false);
      void fetchAll();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [fetchAll]);

  const switchDemoPersona = useCallback(
    (memberId: string) => {
      setDemoPersonaId(memberId);
      if (typeof window !== 'undefined' && trip) {
        window.localStorage.setItem(`tripsplit_demo_persona_${trip.id}`, memberId);
      }
      const m = members.find((item) => item.id === memberId);
      if (m) showToast('info', `Viewing as ${m.display_name} (${m.role})`);
    },
    [members, showToast, trip]
  );

  const currentMember = useMemo(() => {
    if (trip?.is_demo && demoPersonaId) {
      return members.find((m) => m.id === demoPersonaId) ?? members[0] ?? null;
    }
    if (!authUserId) return null;
    return members.find((m) => m.user_id === authUserId) ?? null;
  }, [authUserId, demoPersonaId, members, trip?.is_demo]);

  // Real-time Postgres Changes (coalesced 200ms debounce to avoid burst waterfall refetches) + Presence
  useEffect(() => {
    if (!tripId || !authUserId) return;
    const supabase = createClient();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void fetchAll();
      }, 200);
    };

    const channel = supabase
      .channel(`trip-live-${tripId}`, {
        config: { presence: { key: currentMember?.id ?? authUserId } },
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'trips', filter: `id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'trip_members', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'route_stops', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'route_legs', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expenses', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_splits' },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'settlements', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'trip_activities', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reconciliation_events', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_split_adjustments', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_comments', filter: `trip_id=eq.${tripId}` },
        scheduleRefresh
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<{ name: string }>();
        const names: string[] = [];
        for (const entries of Object.values(state)) {
          for (const entry of entries) {
            if (entry.name) names.push(entry.name);
          }
        }
        setOnlineMemberNames([...new Set(names)]);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            name: currentMember?.display_name ?? 'Traveler',
            online_at: new Date().toISOString(),
          });
        }
      });

    const v5Channel = hasV5Schema
      ? supabase
          .channel(`trip-live-v5-${tripId}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'trip_activity_events', filter: `trip_id=eq.${tripId}` },
            scheduleRefresh
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'placeholder_members', filter: `trip_id=eq.${tripId}` },
            scheduleRefresh
          )
          .subscribe()
      : null;

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
      if (v5Channel) supabase.removeChannel(v5Channel);
    };
  }, [tripId, authUserId, currentMember?.id, currentMember?.display_name, fetchAll, hasV5Schema]);

  const analysis = useMemo(
    () => computeSettlementAnalysis(members, expenses, splits, settlements, adjustments),
    [members, expenses, splits, settlements, adjustments]
  );

  // Enrich a leg asynchronously with directions API (ORS or Haversine fallback)
  const enrichLegMetrics = useCallback(
    async (fromStop: RouteStop, toStop: RouteStop, mode: TravelMode) => {
      try {
        const res = await fetch('/api/directions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: { lat: fromStop.lat, lng: fromStop.lng },
            to: { lat: toStop.lat, lng: toStop.lng },
            mode,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const supabase = createClient();
        await supabase
          .from('route_legs')
          .update({
            distance_km: data.distanceKm,
            duration_mins: data.durationMins,
            polyline_geojson: data.polylineGeojson,
          })
          .eq('trip_id', tripId)
          .eq('from_stop_id', fromStop.id)
          .eq('to_stop_id', toStop.id);
      } catch {
        // Fallback already safe
      }
    },
    [tripId]
  );

  const recordActivity = useCallback(
    async (actionType: string, summary: string, meta?: Record<string, unknown>) => {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc('record_trip_activity', {
        p_trip_id: tripId,
        p_action_type: actionType,
        p_summary: summary,
        p_actor_member_id: currentMember?.id ?? null,
        p_meta: meta ?? {},
      });
      if (rpcErr) {
        await supabase.from('trip_activities').insert({
          trip_id: tripId,
          actor_member_id: currentMember?.id ?? null,
          action_type: actionType,
          summary,
        });
      }
    },
    [currentMember?.id, tripId]
  );

  const insertStop = useCallback(
    async (params: {
      name: string;
      lat: number | null;
      lng: number | null;
      insertAfterIndex: number; // -1 for start, stops.length - 1 for end
      modeFromPrev?: TravelMode;
      modeToNext?: TravelMode;
      stayDurationMins?: number | null;
      arrivalAt?: string | null;
      departureAt?: string | null;
      notes?: string;
    }) => {
      const supabase = createClient();
      const prevStop = params.insertAfterIndex >= 0 ? stops[params.insertAfterIndex] : null;
      const nextStop =
        params.insertAfterIndex + 1 < stops.length ? stops[params.insertAfterIndex + 1] : null;

      const existingLeg =
        prevStop && nextStop
          ? legs.find((l) => l.from_stop_id === prevStop.id && l.to_stop_id === nextStop.id)
          : null;
      const inheritedMode = existingLeg?.travel_mode ?? 'car';
      const resolvedPrevMode = params.modeFromPrev ?? inheritedMode;
      const resolvedNextMode = params.modeToNext ?? inheritedMode;

      const sortKey = generateJitteredKeyBetween(
        prevStop?.sort_key ?? null,
        nextStop?.sort_key ?? null
      );

      const { data: newStopId, error: rpcErr } = await supabase.rpc('insert_route_stop_atomic', {
        p_trip_id: tripId,
        p_name: params.name,
        p_lat: params.lat,
        p_lng: params.lng,
        p_sort_key: sortKey,
        p_prev_stop_id: prevStop?.id ?? null,
        p_next_stop_id: nextStop?.id ?? null,
        p_mode_from_prev: resolvedPrevMode,
        p_mode_to_next: resolvedNextMode,
        p_arrival_at: params.arrivalAt || null,
        p_departure_at: params.departureAt || null,
        p_stay_duration_mins: params.stayDurationMins ?? null,
        p_notes: params.notes ?? '',
        p_actor_member_id: currentMember?.id ?? null,
      });

      if (rpcErr) {
        showToast('error', rpcErr.message);
        return;
      }

      const syntheticNewStop: RouteStop = {
        id: newStopId as string,
        trip_id: tripId,
        name: params.name,
        lat: params.lat,
        lng: params.lng,
        sort_key: sortKey,
        arrival_at: params.arrivalAt ?? null,
        departure_at: params.departureAt ?? null,
        stay_duration_mins: params.stayDurationMins ?? null,
        notes: params.notes ?? '',
        version: 1,
      };

      if (prevStop) {
        await enrichLegMetrics(prevStop, syntheticNewStop, resolvedPrevMode);
      }
      if (nextStop) {
        await enrichLegMetrics(syntheticNewStop, nextStop, resolvedNextMode);
      }

      await fetchAll();
      showToast('success', `Added "${params.name}" to route`);
    },
    [currentMember?.id, enrichLegMetrics, fetchAll, legs, showToast, stops, tripId]
  );

  const updateStop = useCallback(
    async (
      stop: RouteStop,
      patch: Partial<
        Pick<RouteStop, 'name' | 'lat' | 'lng' | 'arrival_at' | 'departure_at' | 'stay_duration_mins' | 'notes'>
      >
    ) => {
      const supabase = createClient();
      const { data, error: updErr } = await supabase
        .from('route_stops')
        .update({ ...patch, version: stop.version + 1 })
        .eq('id', stop.id)
        .eq('version', stop.version)
        .select('id');

      if (updErr) {
        showToast('error', updErr.message);
        return;
      }

      if (!data || data.length === 0) {
        await fetchAll();
        showToast('info', 'Stop was updated by another member — synced latest version.');
        return;
      }

      await fetchAll();
      showToast('success', 'Stop updated');
    },
    [fetchAll, showToast]
  );

  const deleteStop = useCallback(
    async (stopId: string) => {
      const idx = stops.findIndex((s) => s.id === stopId);
      if (idx === -1) return;
      if (stops.length <= 2) {
        showToast('error', 'A route needs at least an origin and a destination.');
        return;
      }

      const supabase = createClient();
      const prevStop = idx > 0 ? stops[idx - 1] : null;
      const nextStop = idx + 1 < stops.length ? stops[idx + 1] : null;
      const oldStop = stops[idx];
      const legIn = prevStop
        ? legs.find((l) => l.from_stop_id === prevStop.id && l.to_stop_id === oldStop.id)
        : null;
      const legOut = nextStop
        ? legs.find((l) => l.from_stop_id === oldStop.id && l.to_stop_id === nextStop.id)
        : null;
      const survivingMode: TravelMode = legIn?.travel_mode ?? legOut?.travel_mode ?? 'car';

      const { error: delErr } = await supabase.rpc('remove_route_stop_atomic', {
        p_trip_id: tripId,
        p_stop_id: stopId,
        p_actor_member_id: currentMember?.id ?? null,
      });

      if (delErr) {
        if (delErr.message.includes('Could not find the function')) {
          const { error: fallbackDelErr } = await supabase
            .from('route_stops')
            .delete()
            .eq('id', stopId);
          if (fallbackDelErr) {
            showToast('error', fallbackDelErr.message);
            return;
          }
          if (prevStop && nextStop) {
            const metrics = estimateLegMetrics(prevStop, nextStop, survivingMode);
            await supabase.from('route_legs').upsert(
              {
                trip_id: tripId,
                from_stop_id: prevStop.id,
                to_stop_id: nextStop.id,
                travel_mode: survivingMode,
                distance_km: metrics.distanceKm,
                duration_mins: metrics.durationMins,
              },
              { onConflict: 'trip_id,from_stop_id,to_stop_id' }
            );
          }
        } else {
          showToast('error', delErr.message);
          return;
        }
      }

      if (prevStop && nextStop) {
        await enrichLegMetrics(prevStop, nextStop, survivingMode);
      }

      await fetchAll();
      showToast('info', `Removed "${oldStop.name}"`);
    },
    [currentMember?.id, enrichLegMetrics, fetchAll, legs, showToast, stops, tripId]
  );

  const reorderStops = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      const working = [...stops];
      const [moved] = working.splice(fromIndex, 1);
      working.splice(toIndex, 0, moved);

      const prevStop = toIndex > 0 ? working[toIndex - 1] : null;
      const nextStop = toIndex + 1 < working.length ? working[toIndex + 1] : null;
      const newKey = generateJitteredKeyBetween(
        prevStop?.sort_key ?? null,
        nextStop?.sort_key ?? null
      );

      // Optimistic local state update
      const updatedMoved = { ...moved, sort_key: newKey, version: moved.version + 1 };
      working[toIndex] = updatedMoved;
      setStops(working);

      const supabase = createClient();
      const { data, error: updErr } = await supabase
        .from('route_stops')
        .update({ sort_key: newKey, version: moved.version + 1 })
        .eq('id', moved.id)
        .eq('version', moved.version)
        .select('id');

      if (updErr || !data || data.length === 0) {
        await fetchAll();
        showToast('info', 'Route modified concurrently — synced latest order.');
        return;
      }

      // Heal route_legs to match new consecutive pairs
      const desiredPairs = new Map<string, { from: RouteStop; to: RouteStop }>();
      for (let i = 0; i < working.length - 1; i += 1) {
        desiredPairs.set(`${working[i].id}::${working[i + 1].id}`, {
          from: working[i],
          to: working[i + 1],
        });
      }

      const staleLegIds = legs
        .filter((l) => !desiredPairs.has(`${l.from_stop_id}::${l.to_stop_id}`))
        .map((l) => l.id);

      if (staleLegIds.length > 0) {
        await supabase.from('route_legs').delete().in('id', staleLegIds);
      }

      for (const [key, pair] of desiredPairs.entries()) {
        const exists = legs.some((l) => `${l.from_stop_id}::${l.to_stop_id}` === key);
        if (!exists) {
          const est = estimateLegMetrics(pair.from, pair.to, 'car');
          await supabase.from('route_legs').insert({
            trip_id: tripId,
            from_stop_id: pair.from.id,
            to_stop_id: pair.to.id,
            travel_mode: 'car',
            distance_km: est.distanceKm,
            duration_mins: est.durationMins,
          });
        }
      }

      await recordActivity('route_reordered', `Reordered stop "${moved.name}"`);

      await fetchAll();
    },
    [fetchAll, legs, recordActivity, showToast, stops, tripId]
  );

  const updateLegMode = useCallback(
    async (leg: RouteLeg | null, fromStop: RouteStop, toStop: RouteStop, mode: TravelMode) => {
      const supabase = createClient();
      const fallback = estimateLegMetrics(fromStop, toStop, mode);

      if (leg) {
        await supabase
          .from('route_legs')
          .update({
            travel_mode: mode,
            distance_km: fallback.distanceKm,
            duration_mins: fallback.durationMins,
            version: leg.version + 1,
          })
          .eq('id', leg.id);
      } else {
        await supabase.from('route_legs').insert({
          trip_id: tripId,
          from_stop_id: fromStop.id,
          to_stop_id: toStop.id,
          travel_mode: mode,
          distance_km: fallback.distanceKm,
          duration_mins: fallback.durationMins,
        });
      }

      await enrichLegMetrics(fromStop, toStop, mode);
      await recordActivity(
        'mode_changed',
        `Changed ${fromStop.name} → ${toStop.name} travel mode to ${mode}`
      );
      await fetchAll();
      showToast('success', `Travel mode updated to ${mode}`);
    },
    [enrichLegMetrics, fetchAll, recordActivity, showToast, tripId]
  );

  const saveExpense = useCallback(
    async (payload: SaveExpensePayload): Promise<{
      ok: boolean;
      conflict: boolean;
      expenseId?: string;
      latest?: Record<string, unknown> | null;
    }> => {
      const supabase = createClient();
      const { data: savedExpenseId, error: rpcErrInitial } = await supabase.rpc(
        'save_expense_with_splits',
        {
        p_trip_id: tripId,
        p_expense_id: payload.expenseId ?? null,
        p_expected_version: payload.expectedVersion ?? null,
        p_stop_id: payload.stopId,
        p_title: payload.title,
        p_category: payload.category,
        p_expense_date: payload.expenseDate,
        p_paid_by_member_id: payload.paidByMemberId,
        p_split_type: payload.splitType,
        p_is_fixed_cost: payload.isFixedCost,
        p_amount_minor: payload.amountMinor,
        p_original_currency: payload.originalCurrency,
        p_original_amount_minor: payload.originalAmountMinor,
        p_fx_rate: payload.fxRate,
        p_splits: payload.splits,
        p_actor_member_id: currentMember?.id ?? null,
        p_fx_rate_micros: payload.fxRateMicros ?? Math.round(payload.fxRate * 1_000_000),
      });

      let rpcErr = rpcErrInitial;
      let finalExpenseId = savedExpenseId;
      if (rpcErr && rpcErr.message.includes('Could not find the function')) {
        const retry = await supabase.rpc('save_expense_with_splits', {
          p_trip_id: tripId,
          p_expense_id: payload.expenseId ?? null,
          p_expected_version: payload.expectedVersion ?? null,
          p_stop_id: payload.stopId,
          p_title: payload.title,
          p_category: payload.category,
          p_expense_date: payload.expenseDate,
          p_paid_by_member_id: payload.paidByMemberId,
          p_split_type: payload.splitType,
          p_is_fixed_cost: payload.isFixedCost,
          p_amount_minor: payload.amountMinor,
          p_original_currency: payload.originalCurrency,
          p_original_amount_minor: payload.originalAmountMinor,
          p_fx_rate: payload.fxRate,
          p_splits: payload.splits,
          p_actor_member_id: currentMember?.id ?? null,
        });
        rpcErr = retry.error;
        if (!retry.error) finalExpenseId = retry.data ?? finalExpenseId;
      }

      if (rpcErr) {
        if (rpcErr.message.includes('CONFLICT')) {
          const { data: latestRaw } = await supabase.rpc('get_expense_latest', {
            p_expense_id: payload.expenseId,
            p_trip_id: tripId,
          });
          const latest = latestRaw as Record<string, unknown> | null;
          return { ok: false, conflict: true, latest };
        }
        showToast('error', rpcErr.message);
        return { ok: false, conflict: false };
      }

      await fetchAll();
      showToast('success', payload.expenseId ? 'Expense updated' : 'Expense added');
      return {
        ok: true,
        conflict: false,
        expenseId: typeof finalExpenseId === 'string' ? finalExpenseId : undefined,
      };
    },
    [currentMember?.id, fetchAll, showToast, tripId]
  );

  const deleteExpense = useCallback(
    async (expense: Expense) => {
      const supabase = createClient();
      const { error: delErr } = await supabase.from('expenses').delete().eq('id', expense.id);
      if (delErr) {
        showToast('error', delErr.message);
        return;
      }
      await recordActivity('expense_deleted', `Deleted expense "${expense.title}"`);
      await fetchAll();
      showToast('info', `Deleted "${expense.title}"`);
    },
    [fetchAll, recordActivity, showToast]
  );

  const markMemberLeft = useCallback(
    async (member: TripMember, leftAt: string) => {
      const supabase = createClient();
      const safeLeft = leftAt < member.joined_at ? member.joined_at : leftAt;
      const { error: updErr } = await supabase
        .from('trip_members')
        .update({ left_at: safeLeft, status: 'left' })
        .eq('id', member.id);

      if (updErr) {
        showToast('error', updErr.message);
        return;
      }
      await recordActivity('member_left', `${member.display_name} marked as left from ${safeLeft}`);
      await fetchAll();
      showToast('info', `${member.display_name} marked left on ${safeLeft}`);
    },
    [fetchAll, recordActivity, showToast]
  );

  const reactivateMember = useCallback(
    async (member: TripMember) => {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('trip_members')
        .update({ left_at: null, status: 'active' })
        .eq('id', member.id);

      if (updErr) {
        showToast('error', updErr.message);
        return;
      }
      await fetchAll();
      showToast('success', `${member.display_name} reactivated`);
    },
    [fetchAll, showToast]
  );

  const updateMemberUpi = useCallback(
    async (memberId: string, upiId: string) => {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('trip_members')
        .update({ upi_id: upiId.trim() || null })
        .eq('id', memberId);

      if (updErr) {
        showToast('error', updErr.message);
        return;
      }
      await fetchAll();
      showToast('success', 'UPI ID saved');
    },
    [fetchAll, showToast]
  );

  const updateMemberEmail = useCallback(
    async (memberId: string, email: string) => {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('trip_members')
        .update({ email: email.trim() || null })
        .eq('id', memberId);

      if (updErr) {
        showToast('error', updErr.message);
        return;
      }
      await fetchAll();
      showToast('success', 'Email saved');
    },
    [fetchAll, showToast]
  );

  const addManualMember = useCallback(
    async (displayName: string, joinedAt: string, upiId?: string) => {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc('add_placeholder_member', {
        p_trip_id: tripId,
        p_display_name: displayName.trim(),
        p_joined_at: joinedAt,
        p_upi_vpa: upiId?.trim() || null,
      });
      if (rpcErr) {
        if (rpcErr.message.includes('Could not find the function')) {
          const { error: insErr } = await supabase.from('trip_members').insert({
            trip_id: tripId,
            user_id: null,
            display_name: displayName.trim(),
            role: 'member',
            upi_id: upiId?.trim() || null,
            joined_at: joinedAt,
            status: 'active',
          });
          if (insErr) {
            showToast('error', insErr.message);
            return false;
          }
        } else {
          showToast('error', rpcErr.message);
          return false;
        }
      }
      await fetchAll();
      showToast('success', `${displayName.trim()} added (claimable via invite link)`);
      return true;
    },
    [fetchAll, showToast, tripId]
  );

  const markSettlementPaid = useCallback(
    async (params: {
      fromMemberId: string;
      toMemberId: string;
      amountMinor: number;
      method: 'upi' | 'cash' | 'bank';
      referenceNote: string;
    }) => {
      const supabase = createClient();
      const { error: insErr } = await supabase.from('settlements').insert({
        trip_id: tripId,
        from_member_id: params.fromMemberId,
        to_member_id: params.toMemberId,
        amount_minor: params.amountMinor,
        status: 'paid',
        payment_method: params.method,
        reference_note: params.referenceNote,
      });
      if (insErr) {
        showToast('error', insErr.message);
        return false;
      }

      const fromName = members.find((m) => m.id === params.fromMemberId)?.display_name ?? 'Member';
      const toName = members.find((m) => m.id === params.toMemberId)?.display_name ?? 'Member';
      await recordActivity(
        'settlement_paid',
        `${fromName} settled payment to ${toName} (${params.method.toUpperCase()})`
      );
      await fetchAll();
      showToast('success', 'Settlement recorded & balances updated');
      return true;
    },
    [fetchAll, members, recordActivity, showToast, tripId]
  );

  const applyMemberDateReconciliation = useCallback(
    async (params: {
      targetMemberId: string;
      newJoinedAt: string;
      newLeftAt: string | null;
      reason: string;
      adjustments: { expense_id: string; member_id: string; delta_minor: number }[];
    }) => {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc('apply_member_date_reconciliation', {
        p_trip_id: tripId,
        p_target_member_id: params.targetMemberId,
        p_new_joined_at: params.newJoinedAt,
        p_new_left_at: params.newLeftAt,
        p_reason: params.reason,
        p_adjustments: params.adjustments,
        p_actor_member_id: currentMember?.id ?? null,
      });

      if (rpcErr) {
        showToast('error', rpcErr.message);
        return false;
      }
      await fetchAll();
      showToast('success', 'Dates & append-only adjustment ledger updated');
      return true;
    },
    [currentMember?.id, fetchAll, showToast, tripId]
  );

  const rotateJoinCode = useCallback(async () => {
    const supabase = createClient();
    const { data, error: rpcErr } = await supabase.rpc('rotate_trip_join_code', {
      p_trip_id: tripId,
    });
    if (rpcErr) {
      showToast('error', rpcErr.message);
      return null;
    }
    await fetchAll();
    showToast('success', `Invite code rotated to ${data}`);
    return data as string;
  }, [fetchAll, showToast, tripId]);

  const deleteMember = useCallback(
    async (member: TripMember) => {
      const supabase = createClient();
      const { error: delErr } = await supabase.from('trip_members').delete().eq('id', member.id);
      if (delErr) {
        const msg = delErr.message.includes('Cannot delete a member')
          ? `${member.display_name} has expenses, splits, or settlements — use "Mark Left" to set their exit date instead.`
          : delErr.message;
        showToast('error', msg);
        return false;
      }
      await fetchAll();
      showToast('info', `Removed ${member.display_name}`);
      return true;
    },
    [fetchAll, showToast]
  );

  const addExpenseComment = useCallback(
    async (expenseId: string, body: string) => {
      if (!currentMember) {
        showToast('error', 'Must be a trip member to comment');
        return false;
      }
      const supabase = createClient();
      const { error: insErr } = await supabase.from('expense_comments').insert({
        trip_id: tripId,
        expense_id: expenseId,
        member_id: currentMember.id,
        body: body.trim(),
      });
      if (insErr) {
        showToast('error', insErr.message);
        return false;
      }
      await fetchAll();
      return true;
    },
    [currentMember, fetchAll, showToast, tripId]
  );

  const deleteExpenseComment = useCallback(
    async (commentId: string) => {
      const supabase = createClient();
      const { error: delErr } = await supabase.from('expense_comments').delete().eq('id', commentId);
      if (delErr) {
        showToast('error', delErr.message);
        return;
      }
      await fetchAll();
    },
    [fetchAll, showToast]
  );

  const toggleTripStatus = useCallback(
    async (nextStatus: 'active' | 'closed') => {
      if (!trip) return;
      const supabase = createClient();
      if (nextStatus === 'active') {
        const { error: reopenErr } = await supabase.rpc('reopen_trip', {
          p_trip_id: trip.id,
        });
        if (reopenErr) {
          showToast('error', reopenErr.message);
          return;
        }
        await fetchAll();
        showToast('success', 'Trip reopened');
        return;
      }

      const { data, error: updErr } = await supabase
        .from('trips')
        .update({ status: nextStatus, version: trip.version + 1 })
        .eq('id', trip.id)
        .eq('version', trip.version)
        .select('id');

      if (updErr) {
        showToast('error', updErr.message);
        return;
      }
      if (!data || data.length === 0) {
        await fetchAll();
        showToast('info', 'Trip updated concurrently — refreshed latest state.');
        return;
      }
      await recordActivity('trip_closed', 'Admin closed the trip for final settlement');
      await fetchAll();
      showToast('success', 'Trip closed — settlement ready!');
    },
    [fetchAll, recordActivity, showToast, trip]
  );

  return {
    loading,
    error,
    toast,
    setToast,
    trip,
    members,
    stops,
    legs,
    expenses,
    splits,
    adjustments,
    reconciliationEvents,
    comments,
    settlements,
    activities,
    onlineMemberNames,
    currentMember,
    isAdmin: currentMember?.role === 'admin',
    isOffline,
    analysis,
    switchDemoPersona,
    refresh: fetchAll,
    insertStop,
    updateStop,
    deleteStop,
    reorderStops,
    updateLegMode,
    saveExpense,
    deleteExpense,
    markMemberLeft,
    reactivateMember,
    updateMemberUpi,
    updateMemberEmail,
    addManualMember,
    deleteMember,
    applyMemberDateReconciliation,
    rotateJoinCode,
    addExpenseComment,
    deleteExpenseComment,
    markSettlementPaid,
    toggleTripStatus,
  };
}
