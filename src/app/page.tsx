'use client';

import {
  ArrowRight,
  Calendar,
  Compass,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PlaceAutocomplete, type PlaceSelection } from '@/components/PlaceAutocomplete';
import { ThemeToggle } from '@/components/ThemeToggle';
import { parseCurrencyToMinor } from '@/lib/finance/splitter';
import type { TravelMode } from '@/lib/finance/types';
import { createClient, ensureAnonymousSession, getSupabaseConfig } from '@/lib/supabase/client';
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

  // Create Trip Form State
  const [name, setName] = useState('');
  const [origin, setOrigin] = useState<PlaceSelection>({ name: '', lat: null, lng: null });
  const [destination, setDestination] = useState<PlaceSelection>({ name: '', lat: null, lng: null });
  const [startDate, setStartDate] = useState('2026-12-08');
  const [endDate, setEndDate] = useState('2026-12-12');
  const [currency, setCurrency] = useState('INR');
  const [budget, setBudget] = useState('');
  const [creatorName, setCreatorName] = useState('');
  const [creatorUpi, setCreatorUpi] = useState('');
  const [initialMode, setInitialMode] = useState<TravelMode>('train');

  useEffect(() => {
    if (!isConfigured) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        await ensureAnonymousSession(supabase);
        const { data } = await supabase
          .from('trips')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(6);
        if (!cancelled && data) setRecentTrips(data as Trip[]);
      } catch {
        // Ignore initial load errors if migrations haven't run yet
      }
    })();
    return () => {
      cancelled = true;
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
    <main className="min-h-screen bg-gradient-to-b from-indigo-50/70 via-slate-50 to-white dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <header className="border-b border-slate-200/80 bg-white/80 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                TripSplit
              </span>
              <span className="ml-2 hidden rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 sm:inline-block">
                Real-Time Multi-Stop Planner
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              New Trip
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        {!isConfigured && (
          <div className="mb-8 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Supabase Setup Required</p>
            <p className="mt-1 text-amber-800">
              Add <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
              <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>{' '}
              to <code className="rounded bg-amber-100 px-1">.env.local</code> and run{' '}
              <code className="rounded bg-amber-100 px-1">supabase/migrations/001_init.sql</code>.
            </p>
          </div>
        )}

        {errMsg && (
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            {errMsg}
          </div>
        )}

        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <Sparkles className="h-3.5 w-3.5" />
              Zero-drift rounding • Late-joiner aware • Provably minimal settlement
            </div>

            <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
              Plan multi-stop trips together.{' '}
              <span className="text-indigo-600">Settle without the spreadsheet pain.</span>
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Build collaborative itineraries with mixed travel modes, insert stops mid-trip in real time,
              automatically shield late joiners & early leavers from out-of-window bills, and settle via
              exact subset-sum optimization + instant UPI QR.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={handleLaunchDemo}
                disabled={demoLoading}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3.5 text-sm font-bold text-white shadow-md shadow-indigo-200 transition hover:bg-indigo-700 disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {demoLoading ? 'Creating Sandbox...' : 'Try Pre-Filled Rajasthan Demo (No Signup)'}
              </button>

              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50"
              >
                Create Custom Trip
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleJoinSubmit} className="mt-6 flex max-w-md items-center gap-2">
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter 6-char join code (e.g. RAJ72K)"
                maxLength={10}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium uppercase tracking-wider text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="submit"
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Join Trip
              </button>
            </form>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:col-span-5">
            {[
              {
                icon: MapPin,
                title: 'Live Multi-Stop Map',
                desc: 'Insert stops mid-route anytime with 6 travel modes, Haversine/ORS ETAs & AI city tips.',
                color: 'bg-indigo-50 text-indigo-600',
              },
              {
                icon: Users,
                title: 'Late-Joiner Protection',
                desc: 'Day-4 joiners & early leavers are excluded automatically from out-of-window bills.',
                color: 'bg-emerald-50 text-emerald-600',
              },
              {
                icon: ShieldCheck,
                title: 'Exact DP Settlement',
                desc: 'Bitmask Subset-Sum DP collapses circular debts into the mathematical minimum transfers.',
                color: 'bg-amber-50 text-amber-600',
              },
              {
                icon: Wallet,
                title: 'Triple-Mode UPI Pay',
                desc: 'Dynamic scannable UPI QR, copy VPA fallback, and live Mark-Paid reconciliation.',
                color: 'bg-sky-50 text-sky-600',
              },
            ].map((card) => (
              <div
                key={card.title}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs"
              >
                <div className={`inline-flex rounded-xl p-2 ${card.color}`}>
                  <card.icon className="h-5 w-5" />
                </div>
                <h2 className="mt-3 text-sm font-bold text-slate-900">{card.title}</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{card.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {recentTrips.length > 0 && (
          <section className="mt-12">
            <h2 className="text-base font-bold text-slate-900">Your Recent Trips</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recentTrips.map((t) => (
                <Link
                  key={t.id}
                  href={`/trip/${t.id}`}
                  className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-indigo-300 hover:shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-slate-900 group-hover:text-indigo-700">
                      {t.name}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        t.status === 'closed'
                          ? 'bg-slate-100 text-slate-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {t.status === 'closed' ? 'Settled' : 'Active'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {t.origin} → {t.destination}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {t.start_date} – {t.end_date}
                    </span>
                    <span className="font-mono font-semibold text-indigo-600">{t.join_code}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Create Trip Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Create a Group Trip</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg px-2 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreateTrip} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Trip Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Spiti Valley Roadtrip"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Origin</label>
                  <PlaceAutocomplete
                    required
                    value={origin.name}
                    onChange={setOrigin}
                    placeholder="Starting city"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Destination</label>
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
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Start Date</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">End Date</label>
                  <input
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Currency</label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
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
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Initial Travel Mode
                  </label>
                  <select
                    value={initialMode}
                    onChange={(e) => setInitialMode(e.target.value as TravelMode)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500"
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
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Budget Cap (Optional)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="e.g., 25000"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Your Display Name (Admin)
                  </label>
                  <input
                    type="text"
                    required
                    value={creatorName}
                    onChange={(e) => setCreatorName(e.target.value)}
                    placeholder="e.g., Aman"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Your UPI ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={creatorUpi}
                    onChange={(e) => setCreatorUpi(e.target.value)}
                    placeholder="e.g., aman@okicici"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-2xl bg-indigo-600 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {creating ? 'Creating Trip...' : 'Create Trip & Get Share Link'}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
