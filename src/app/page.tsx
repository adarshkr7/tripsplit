'use client';

import {
  ArrowRight,
  Calendar,
  MapPin,
  Plus,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { TravelersHero } from '@/components/illustrations/TravelersHero';
import { TripModeArt } from '@/components/illustrations/TripModeArt';
import { TripSplitLogo } from '@/components/illustrations/TripSplitLogo';
import { PlaceAutocomplete, type PlaceSelection } from '@/components/PlaceAutocomplete';
import { ActionCircleButton, PresentationFrameToggle } from '@/components/ui/Primitives';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { addLocalDaysIso, getLocalIsoDate } from '@/lib/date';
import { parseCurrencyToMinor } from '@/lib/finance/splitter';
import type { TravelMode } from '@/lib/finance/types';
import { createClient, ensureAnonymousSession, getGoogleAuthStatus, getSupabaseConfig, startGoogleAuth, type GoogleAuthStatus } from '@/lib/supabase/client';
import type { Trip } from '@/types/trip';

export default function HomePage() {
  const router = useRouter();
  const { isConfigured } = getSupabaseConfig();

  const [recentTrips, setRecentTrips] = useState<Trip[]>([]);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [demoLoading, setDemoLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [sageFrame, setSageFrame] = useState(false);
  const [googleStatus, setGoogleStatus] = useState<GoogleAuthStatus>({
    linked: false,
    email: null,
    isAnonymous: true,
  });
  const [authBusy, setAuthBusy] = useState(false);

  const [name, setName] = useState('');
  const [origin, setOrigin] = useState<PlaceSelection>({ name: '', lat: null, lng: null });
  const [destination, setDestination] = useState<PlaceSelection>({ name: '', lat: null, lng: null });
  const [startDate, setStartDate] = useState(() => getLocalIsoDate());
  const [endDate, setEndDate] = useState(() => addLocalDaysIso(new Date(), 4));
  const createDialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(showCreate, createDialogRef, () => setShowCreate(false));
  const [currency, setCurrency] = useState('INR');
  const [budget, setBudget] = useState('');
  const [creatorName, setCreatorName] = useState('');
  const [creatorUpi, setCreatorUpi] = useState('');
  const [initialMode, setInitialMode] = useState<TravelMode>('train');

  // Esc, focus trap & return focus handled cleanly by useDialogA11y

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const authErr = params.get('auth_error');
      if (authErr) {
        queueMicrotask(() => setErrMsg(authErr));
        params.delete('auth_error');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      }
    }
    if (!isConfigured) return;
    let cancelled = false;
    const supabase = createClient();
    const loadAccountAndTrips = async () => {
      try {
        await ensureAnonymousSession(supabase);
        const [status, tripsRes] = await Promise.all([
          getGoogleAuthStatus(supabase),
          supabase.from('trips').select('*').order('created_at', { ascending: false }).limit(6),
        ]);
        if (!cancelled) {
          setGoogleStatus(status);
          if (tripsRes.data) setRecentTrips(tripsRes.data as Trip[]);
        }
      } catch {
        // Ignore initial load errors if migrations haven't run yet
      }
    };
    void loadAccountAndTrips();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void loadAccountAndTrips();
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [isConfigured]);

  async function handleLaunchDemo() {
    if (!isConfigured) {
      setErrMsg('Configure Supabase keys in .env.local first to launch the live database demo.');
      return;
    }
    setDemoLoading(true);
    setErrMsg(null);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const { data: tripId, error } = await supabase.rpc('clone_rajasthan_demo');
      if (error || !tripId) {
        throw new Error(error?.message ?? 'Failed to clone Rajasthan demo');
      }
      router.push(`/trip/${tripId}`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to launch demo');
      setDemoLoading(false);
    }
  }

  async function handleCreateTrip(e: React.FormEvent) {
    e.preventDefault();
    if (!isConfigured) return;
    setCreating(true);
    setErrMsg(null);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const budgetMinor = budget.trim() ? parseCurrencyToMinor(budget, currency) : null;

      const { data: tripId, error } = await supabase.rpc('create_trip_with_setup', {
        p_name: name.trim(),
        p_origin: origin.name.trim(),
        p_destination: destination.name.trim(),
        p_start_date: startDate,
        p_end_date: endDate,
        p_base_currency: currency,
        p_creator_name: creatorName.trim(),
        p_creator_upi: creatorUpi.trim() || null,
        p_budget_minor: budgetMinor,
        p_origin_lat: origin.lat,
        p_origin_lng: origin.lng,
        p_dest_lat: destination.lat,
        p_dest_lng: destination.lng,
        p_initial_mode: initialMode,
      });

      if (error || !tripId) {
        throw new Error(error?.message ?? 'Failed to create trip');
      }
      router.push(`/trip/${tripId}`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create trip');
      setCreating(false);
    }
  }

  function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    router.push(`/join/${encodeURIComponent(cleaned)}`);
  }

  return (
    <div
      className={`min-h-screen transition-colors ${
        sageFrame ? 'bg-[#C6D3C9] p-0 sm:p-5 lg:p-8' : 'bg-[#161618] p-0 sm:p-4 lg:p-6'
      }`}
    >
      <main className="mx-auto max-w-[1360px] bg-[#161618] p-3.5 text-white sm:rounded-[32px] sm:border sm:border-white/10 sm:p-6 lg:p-8">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 pb-4 sm:pb-6">
          <div className="flex items-center gap-2.5">
            <TripSplitLogo size={38} showWordmark />
            <span className="hidden rounded-full bg-[#222225] px-3 py-1 font-mono-tech text-[11px] text-[#BCEBF3] md:inline-block">
              Real-Time Multi-Stop Planner
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isConfigured &&
              (googleStatus.linked ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={async () => {
                    setAuthBusy(true);
                    try {
                      const supabase = createClient();
                      await supabase.auth.signOut();
                      await ensureAnonymousSession(supabase);
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                  title={googleStatus.email ? `Signed in as ${googleStatus.email} (click to sign out)` : 'Sign out'}
                  className="inline-flex max-w-[190px] items-center gap-1.5 rounded-full border border-white/15 bg-[#222225] px-3 py-2 font-mono-tech text-[11px] font-semibold text-[#C6D3C9] transition hover:bg-[#2C2C30] disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#BCEBF3]" />
                  <span className="truncate">{googleStatus.email ?? 'Google Linked'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={async () => {
                    setAuthBusy(true);
                    setErrMsg(null);
                    const supabase = createClient();
                    const { errorMessage } = await startGoogleAuth(supabase, 'signin', '/');
                    if (errorMessage) {
                      setErrMsg(errorMessage);
                      setAuthBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#222225] px-3.5 py-2 font-mono-tech text-[11px] font-semibold text-[#BCEBF3] transition hover:bg-[#2C2C30] disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">Sign in with</span>
                  <span>Google</span>
                </button>
              ))}
            <PresentationFrameToggle
              sageFrame={sageFrame}
              onToggle={() => setSageFrame((v) => !v)}
            />
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#FA6754] px-4 py-2.5 text-xs font-bold text-[#141416] transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BCEBF3]"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              New Trip
            </button>
          </div>
        </header>

        {!isConfigured && (
          <div className="mb-6 rounded-[24px] bg-[#FCD866] p-4 font-mono-tech text-xs text-[#141416]">
            <p className="font-display text-sm font-bold uppercase">Supabase Setup Required</p>
            <p className="mt-1">
              Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
              <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to <code>.env.local</code> and
              apply migrations.
            </p>
          </div>
        )}

        {errMsg && (
          <div
            role="alert"
            className="mb-6 rounded-[24px] bg-[#FA6754] px-5 py-3.5 font-mono-tech text-xs font-bold text-[#141416]"
          >
            {errMsg}
          </div>
        )}

        {/* Main 5-Color Bento Showcase */}
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left Coral Hero Card */}
          <section className="flex min-w-0 flex-col justify-between rounded-[28px] bg-[#FA6754] p-5 text-[#141416] sm:p-8 lg:col-span-7">
            <div>
              <h1 className="font-display text-2xl font-bold uppercase leading-[1.12] sm:text-5xl sm:leading-[1.06]">
                Plan multi-stop trips together. Settle without spreadsheet chaos.
              </h1>

              <p className="mt-4 max-w-xl font-mono-tech text-xs leading-relaxed text-[#141416]/85 sm:text-sm">
                Collaborative itineraries with mixed travel modes, atomic mid-route stops,
                zero-drift splits, a late-joiner shield with append-only reconciliation adjustments,
                exact subset-sum DP settlement, and instant UPI QR.
              </p>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handleLaunchDemo}
                  disabled={demoLoading}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#141416] px-6 py-3.5 text-sm font-semibold leading-snug text-white transition hover:bg-[#2C2C30] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {demoLoading ? 'Creating Sandbox...' : 'Try Pre-Filled Rajasthan Demo (No Signup)'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-3.5 text-sm font-semibold leading-snug text-[#141416] transition hover:bg-[#BCEBF3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141416]"
                >
                  Create Custom Trip
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <form
              onSubmit={handleJoinSubmit}
              className="mt-7 flex max-w-lg flex-wrap items-center gap-2 rounded-[24px] bg-[#FF8675] p-1.5 sm:flex-nowrap sm:rounded-full"
            >
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="Join code (e.g. RAJ72K)"
                maxLength={10}
                className="min-w-0 flex-1 rounded-full bg-transparent px-4 py-2 font-mono-tech text-xs font-bold uppercase tracking-wider text-[#141416] placeholder:text-[#141416]/60 outline-none"
              />
              <button
                type="submit"
                className="w-full shrink-0 rounded-full bg-[#141416] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#2C2C30] sm:w-auto"
              >
                Join Trip
              </button>
            </form>
          </section>

          {/* Right Bento Stack */}
          <div className="grid min-w-0 grid-cols-2 gap-2.5 sm:gap-4 lg:col-span-5">
            <div className="rounded-[22px] bg-[#BCEBF3] p-3.5 text-[#141416] sm:rounded-[28px] sm:p-5">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#141416] text-white sm:h-10 sm:w-10">
                  <MapPin className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="hidden rounded-full bg-white px-2.5 py-0.5 font-mono-tech text-[10px] font-bold sm:inline-block">
                  MAPLIBRE + ORS
                </span>
              </div>
              <h2 className="mt-3 font-display text-sm font-bold uppercase sm:mt-4 sm:text-base">
                LIVE MULTI-STOP MAP
              </h2>
              <p className="mt-1 font-mono-tech text-[11px] leading-snug text-[#141416]/80 sm:text-xs">
                Insert stops anytime with 6 travel modes, live ETAs &amp; AI tips.
              </p>
            </div>

            <div className="rounded-[22px] bg-[#7B7FF6] p-3.5 text-[#141416] sm:rounded-[28px] sm:p-5">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#141416] text-white sm:h-10 sm:w-10">
                  <Users className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="hidden rounded-full bg-[#141416] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-white sm:inline-block">
                  DAY-4 SHIELD
                </span>
              </div>
              <h2 className="mt-3 font-display text-sm font-bold uppercase sm:mt-4 sm:text-base">
                LATE-JOINER FAIRNESS
              </h2>
              <p className="mt-1 font-mono-tech text-[11px] leading-snug text-[#141416]/90 sm:text-xs">
                Day-4 joiners &amp; early leavers stay shielded automatically.
              </p>
            </div>

            <div className="rounded-[22px] bg-[#C6D3C9] p-3.5 text-[#141416] sm:rounded-[28px] sm:p-5">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#141416] text-white sm:h-10 sm:w-10">
                  <ShieldCheck className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="hidden rounded-full bg-[#B1C0B5] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold sm:inline-block">
                  EXACT DP
                </span>
              </div>
              <h2 className="mt-3 font-display text-sm font-bold uppercase sm:mt-4 sm:text-base">
                PROVABLY MINIMAL
              </h2>
              <p className="mt-1 font-mono-tech text-[11px] leading-snug text-[#141416]/80 sm:text-xs">
                Subset-Sum DP collapses debts into minimal transfers.
              </p>
            </div>

            <div className="rounded-[22px] border border-white/10 bg-[#222225] p-3.5 text-white sm:rounded-[28px] sm:p-5">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#FCD866] text-[#141416] sm:h-10 sm:w-10">
                  <Wallet className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="hidden rounded-full bg-[#2C2C30] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-[#FCD866] sm:inline-block">
                  UPI QR + VPA
                </span>
              </div>
              <h2 className="mt-3 font-display text-sm font-bold uppercase sm:mt-4 sm:text-base">
                TRIPLE-MODE UPI PAY
              </h2>
              <p className="mt-1 font-mono-tech text-[11px] leading-snug text-[#9B9BA3] sm:text-xs">
                Scannable UPI QR, VPA copy &amp; instant settlement records.
              </p>
            </div>
          </div>
        </div>

        {/* Custom Retro Illustration Showcase Strip */}
        <section className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-4 rounded-[28px] bg-[#FCD866] p-5 text-[#141416]">
            <div className="min-w-0 max-w-xs">
              <span className="rounded-full bg-[#141416] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-white">
                4-PERSON SANDBOX
              </span>
              <h2 className="mt-2 font-display text-xl font-bold uppercase">
                AARAV, RIYA, NEHA & KABIR
              </h2>
              <p className="mt-1 font-mono-tech text-xs text-[#141416]/80">
                Switch personas live inside the Rajasthan Circuit sandbox to inspect temporal splits
                & debt collapse.
              </p>
            </div>
            <TravelersHero className="h-auto w-full max-w-[240px]" />
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-4 rounded-[28px] border border-white/10 bg-[#222225] p-5 text-white">
            <div className="min-w-0 max-w-xs">
              <span className="rounded-full bg-[#BCEBF3] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
                6 TRAVEL MODES
              </span>
              <h2 className="mt-2 font-display text-xl font-bold uppercase">
                CAR, TRAIN, FLIGHT & BUS
              </h2>
              <p className="mt-1 font-mono-tech text-xs text-[#9B9BA3]">
                Real-time route reordering, mid-leg insertions, and AI stop briefings built in.
              </p>
            </div>
            <TripModeArt className="h-auto w-full max-w-[240px]" />
          </div>
        </section>

        {/* Recent Trips */}
        {recentTrips.length > 0 && (
          <section className="mt-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold uppercase tracking-[-0.02em] text-white">
                YOUR RECENT TRIPS
              </h2>
              <span className="font-mono-tech text-xs text-[#9B9BA3]">
                {recentTrips.length} synced
              </span>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recentTrips.map((t) => (
                <Link
                  key={t.id}
                  href={`/trip/${t.id}`}
                  className="group flex flex-col justify-between rounded-[24px] border border-white/10 bg-[#222225] p-4 transition hover:border-[#BCEBF3]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-display text-base font-bold uppercase text-white group-hover:text-[#BCEBF3]">
                        {t.name}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono-tech text-[10px] font-bold uppercase ${
                          t.status === 'closed'
                            ? 'bg-[#C6D3C9] text-[#141416]'
                            : 'bg-[#BCEBF3] text-[#141416]'
                        }`}
                      >
                        {t.status === 'closed' ? 'Settled' : 'Active'}
                      </span>
                    </div>
                    <p className="mt-1 font-mono-tech text-xs text-[#9B9BA3]">
                      {t.origin} → {t.destination}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-mono-tech text-[11px] text-[#9B9BA3]">
                      <Calendar className="h-3.5 w-3.5" />
                      {t.start_date} – {t.end_date}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[#2C2C30] px-2.5 py-0.5 font-mono-tech text-[11px] font-bold text-[#BCEBF3]">
                        {t.join_code}
                      </span>
                      <ActionCircleButton ariaLabel={`Open ${t.name}`} />
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Create Trip Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#141416]/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create a Group Trip"
        >
          <div
            ref={createDialogRef}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-[28px] border border-white/10 bg-[#222225] p-6 text-white"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="inline-flex rounded-full bg-[#FA6754] px-3 py-0.5 font-mono-tech text-[10px] font-bold uppercase text-[#141416]">
                  NEW EXPEDITION
                </span>
                <h2 className="mt-1.5 font-display text-xl font-bold uppercase">
                  Create a Group Trip
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close create trip modal"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#2C2C30] text-white hover:bg-white hover:text-[#141416]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTrip} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                  Trip Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Spiti Valley Roadtrip"
                  className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-sm text-white placeholder:text-[#9B9BA3] outline-none focus:border-[#BCEBF3]"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Origin
                  </label>
                  <PlaceAutocomplete
                    required
                    value={origin.name}
                    onChange={setOrigin}
                    placeholder="Starting city"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Destination
                  </label>
                  <PlaceAutocomplete
                    required
                    value={destination.name}
                    onChange={setDestination}
                    placeholder="Final city"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Start Date
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    End Date
                  </label>
                  <input
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="THB">THB (฿)</option>
                    <option value="AED">AED</option>
                    <option value="JPY">JPY (¥)</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Initial Travel Mode
                  </label>
                  <select
                    value={initialMode}
                    onChange={(e) => setInitialMode(e.target.value as TravelMode)}
                    className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3 py-2.5 font-mono-tech text-xs text-white outline-none"
                  >
                    <option value="train">Train</option>
                    <option value="car">Car / Cab</option>
                    <option value="bus">Bus</option>
                    <option value="flight">Flight</option>
                    <option value="bike">Bike / Scooter</option>
                    <option value="walking">Walking</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Budget Cap (Optional)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="e.g., 25000"
                    className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-3.5 py-2.5 font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Your Display Name (Admin)
                  </label>
                  <input
                    type="text"
                    required
                    value={creatorName}
                    onChange={(e) => setCreatorName(e.target.value)}
                    placeholder="e.g., Aman"
                    className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Your UPI ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={creatorUpi}
                    onChange={(e) => setCreatorUpi(e.target.value)}
                    placeholder="e.g., aman@okicici"
                    className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-xs text-white placeholder:text-[#9B9BA3] outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-full bg-[#FA6754] py-3.5 font-display text-sm font-bold uppercase tracking-wide text-[#141416] transition hover:opacity-90 disabled:opacity-60"
              >
                {creating ? 'Creating Trip...' : 'Create Trip & Get Share Link'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
