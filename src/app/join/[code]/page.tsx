'use client';

import {
  ArrowRight,
  ChevronRight,
  Clock,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TripSplitLogo } from '@/components/illustrations/TripSplitLogo';
import { createClient, ensureAnonymousSession } from '@/lib/supabase/client';

interface PlaceholderMember {
  id: string;
  display_name: string;
  joined_at: string | null;
  upi_vpa: string | null;
}

export default function JoinTripPage() {
  const params = useParams<{ code: string }>();
  const initialCode = decodeURIComponent(params?.code ?? '').toUpperCase();
  const [code, setCode] = useState(initialCode);
  const [codeDraft, setCodeDraft] = useState(initialCode);
  const [trip, setTrip] = useState<{
    id: string;
    name: string;
    origin?: string;
    destination?: string;
    end_date?: string;
    status: string;
    start_date: string;
  } | null>(() =>
    initialCode
      ? { id: '', name: 'Group Trip', status: 'active', start_date: '' }
      : null
  );
  const [routeStops, setRouteStops] = useState<string[]>([]);
  const [placeholders, setPlaceholders] = useState<PlaceholderMember[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [joiningFrom, setJoiningFrom] = useState(''); // "YYYY-MM-DDTHH:mm"
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  // Load trip + unclaimed placeholders for the code (client-side lookup).
  useEffect(() => {
    const c = (code || '').trim().toUpperCase();
    if (!c) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const supabase = createClient();
        await ensureAnonymousSession(supabase);
        const { data: previewRaw, error: previewErr } = await supabase.rpc('get_join_preview', {
          p_join_code: c,
        });
        if (!previewErr) {
          if (!previewRaw) {
            if (!cancelled) {
              setTrip(null);
              setRouteStops([]);
              setPlaceholders([]);
              setNotFound(true);
            }
            return;
          }
          const preview = previewRaw as {
            trip: {
              id: string;
              name: string;
              origin?: string;
              destination?: string;
              start_date: string;
              end_date?: string;
              status: string;
            };
            stops?: string[];
            placeholders?: PlaceholderMember[];
          };
          if (!cancelled) {
            setTrip(preview.trip);
            setRouteStops(preview.stops ?? []);
            setPlaceholders(preview.placeholders ?? []);
            setNotFound(false);
          }
          return;
        }
        // Fallback when migration 005 get_join_preview isn't deployed yet:
        // RLS blocks non-members from reading `trips`, so keep the join form
        // active for any code and let `join_trip_by_code` validate it.
        if (!cancelled) {
          setNotFound(false);
          setTrip({
            id: '',
            name: 'Group Trip',
            status: 'active',
            start_date: '',
          });
        }
      } catch {
        if (!cancelled) {
          setNotFound(false);
          setTrip((prev) =>
            prev ?? { id: '', name: 'Group Trip', status: 'active', start_date: '' }
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  async function handleJoinAsNew(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);

      // Feature 4: server-authoritative join date with clock-skew guard.
      // Non-admins cannot backdate joined_at earlier than now - 5 min unless
      // joining before trip.start_date (snaps to start_date). We pass the
      // intended joining_from datetime; the RPC enforces the guard.
      let pJoiningFrom: string | null = null;
      if (joiningFrom.trim()) {
        const d = new Date(joiningFrom);
        if (isNaN(d.getTime())) throw new Error('Invalid joining date/time');
        pJoiningFrom = d.toISOString();
      }

      let { data, error: rpcErr } = await supabase.rpc('join_trip_by_code', {
        p_join_code: code,
        p_display_name: displayName.trim(),
        p_upi_id: upiId.trim() || null,
        p_joined_at: pJoiningFrom ? pJoiningFrom.slice(0, 10) : null,
        ...(pJoiningFrom ? { p_joining_from: pJoiningFrom } : {}),
      });

      if (rpcErr && rpcErr.message.includes('Could not find the function')) {
        const retry = await supabase.rpc('join_trip_by_code', {
          p_join_code: code,
          p_display_name: displayName.trim(),
          p_upi_id: upiId.trim() || null,
          p_joined_at: pJoiningFrom ? pJoiningFrom.slice(0, 10) : null,
        });
        data = retry.data;
        rpcErr = retry.error;
      }

      if (rpcErr || !data?.trip_id) {
        throw new Error(rpcErr?.message ?? 'Invalid join code');
      }

      router.push(`/trip/${data.trip_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join trip');
      setSubmitting(false);
    }
  }

  async function handleClaimPlaceholder(member: PlaceholderMember) {
    setSubmitting(true);
    setError(null);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);

      const { data, error: rpcErr } = await supabase.rpc('claim_placeholder_member', {
        p_join_code: code,
        p_member_id: member.id,
      });

      if (rpcErr || !data?.member_id) {
        throw new Error(rpcErr?.message ?? 'Could not claim this traveler slot');
      }

      router.push(`/trip/${data.trip_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim traveler slot');
      setSubmitting(false);
    }
  }

  if (!code) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#161618] px-4 py-10 text-white">
        <div className="w-full max-w-md overflow-hidden rounded-[28px] border border-white/10 bg-[#222225]">
          <div className="bg-[#FA6754] p-6 text-[#141416]">
            <div className="flex items-center justify-between">
              <Link href="/" className="inline-flex items-center gap-2">
                <TripSplitLogo size={36} showWordmark darkInk />
              </Link>
              <span className="rounded-full bg-[#141416] px-3 py-1 font-mono-tech text-xs font-bold text-[#BCEBF3]">
                ENTER CODE
              </span>
            </div>
          </div>
          <div className="p-6">
            <h1 className="font-display text-2xl font-bold uppercase tracking-[-0.02em] mb-6">
              Join Group Trip
            </h1>
            <form onSubmit={(e) => {
              e.preventDefault();
              setCode(codeDraft.trim().toUpperCase());
            }} className="space-y-4">
              <div>
                <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                  Join Code
                </label>
                <input
                  type="text"
                  required
                  value={codeDraft}
                  onChange={(e) => setCodeDraft(e.target.value.toUpperCase())}
                  placeholder="e.g., ABC123"
                  className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-sm text-white outline-none focus:border-[#BCEBF3]"
                  autoFocus
                />
              </div>
              <button
                type="submit"
                disabled={loading || submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#BCEBF3] py-3.5 font-display text-sm font-bold uppercase text-[#141416] transition hover:bg-white disabled:opacity-60"
              >
                {submitting ? 'Looking up trip...' : 'Look Up Trip'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#161618] px-4 py-10 text-white">
      {trip && !notFound ? (
        <div className="w-full max-w-lg overflow-hidden rounded-[28px] border border-white/10 bg-[#222225]">
          <div className="bg-[#FA6754] p-6 text-[#141416]">
            <div className="flex items-center justify-between gap-3">
              <Link href="/" className="inline-flex items-center gap-2">
                <TripSplitLogo size={32} showWordmark darkInk />
              </Link>
              <div className="ml-auto flex items-center gap-2">
                <span className="rounded-full bg-[#141416] px-3 py-1 font-mono-tech text-[10px] font-bold text-[#BCEBF3]">
                  CODE: {code}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono-tech text-[10px] font-bold ${
                    trip.status === 'active'
                      ? 'bg-[#C6D3C9] text-[#141416]'
                      : 'bg-[#FCD866] text-[#141416]'
                  }`}
                >
                  {trip.status === 'active' ? 'OPEN' : 'CLOSED'}
                </span>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FF8675] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold uppercase">
                  <UserPlus className="h-3 w-3" />
                  GROUP INVITE
                </span>
                <h1 className="mt-2 font-display text-xl font-bold uppercase tracking-[-0.02em]">
                  {trip.name}
                </h1>
                {(routeStops.length > 0 || trip.origin) && (
                  <p className="mt-1 font-mono-tech text-xs font-semibold text-[#141416]/85">
                    {routeStops.length > 0
                      ? routeStops.join(' → ')
                      : `${trip.origin} → ${trip.destination ?? ''}`}
                    {trip.end_date ? ` · ${trip.start_date} to ${trip.end_date}` : ''}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="p-6">
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-2xl bg-[#FA6754] px-4 py-2.5 font-mono-tech text-xs font-bold text-[#141416]"
              >
                {error}
              </div>
            )}

            {/* Feature 1: Unclaimed placeholder member cards */}
            {placeholders.length > 0 && (
              <section className="mb-6 rounded-[24px] border border-[#BCEBF3]/40 bg-[#BCEBF3] p-4 text-[#141416]">
                <div className="mb-2 flex items-center gap-2">
                  <UserPlus className="h-4 w-4 shrink-0" />
                  <span className="font-mono-tech text-xs font-bold uppercase tracking-wider">
                    Are you one of these travelers?
                  </span>
                </div>
                <p className="mb-3 font-mono-tech text-[11px] text-[#141416]/85">
                  An admin pre-added you to this trip. Select your name to claim it and keep any
                  expenses already assigned to you.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {placeholders.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        handleClaimPlaceholder(m);
                      }}
                      disabled={submitting}
                      className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 font-display text-sm font-bold transition ${
                        submitting
                          ? 'border-[#9B9BA3] bg-[#2C2C30] text-[#9B9BA3] opacity-60'
                          : 'border-[#BCEBF3] bg-white text-[#141416] hover:bg-[#BCEBF3]/20'
                      }`}
                    >
                      <span>
                        {m.display_name}
                        {m.upi_vpa && (
                          <span className="ml-2 inline-block rounded-full bg-[#141416] px-2 py-0.5 font-mono-tech text-[9px] text-[#BCEBF3]">
                            {m.upi_vpa}
                          </span>
                        )}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="space-y-4">
              <form onSubmit={handleJoinAsNew} className="space-y-4">
                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    Your Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g., Neha"
                    className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-sm text-white placeholder:text-[#9B9BA3] outline-none focus:border-[#BCEBF3]"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                    UPI ID (Optional — enables settlement QR)
                  </label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g., neha@okhdfcbank"
                    className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-sm text-white placeholder:text-[#9B9BA3] outline-none focus:border-[#BCEBF3]"
                  />
                </div>

                {/* Feature 4: "Joining from" date-time input */}
                {trip.status === 'active' && (
                  <div>
                    <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                      Joining From (Optional)
                    </label>
                    <p className="font-mono-tech text-[10px] text-[#9B9BA3] mb-2">
                      Use this to join a future-dated trip in advance or log your arrival retroactively.
                      Same-day joins are minute-precise (Asia/Kolkata).
                    </p>
                    <input
                      type="datetime-local"
                      value={joiningFrom}
                      onChange={(e) => setJoiningFrom(e.target.value)}
                      className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-sm text-white outline-none focus:border-[#BCEBF3]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || trip.status !== 'active'}
                  className={`inline-flex w-full items-center justify-center gap-2 rounded-full py-3.5 font-display text-sm font-bold uppercase text-[#141416] transition disabled:opacity-60 ${
                    trip.status === 'active'
                      ? 'bg-[#BCEBF3] hover:bg-white'
                      : 'bg-[#9B9BA3]'
                  }`}
                >
                  {submitting ? 'Joining Trip...' : 'Join Trip Now'}
                  <ArrowRight className="h-4 w-4" />
                </button>
                {trip.status !== 'active' && (
                  <p className="font-mono-tech text-[11px] text-[#FA6754] mt-1">
                    This trip is closed — new members cannot join.
                  </p>
                )}
              </form>

              <div className="mt-5 rounded-2xl border border-white/10 bg-[#2C2C30] p-3">
                <p className="font-mono-tech text-[11px] text-[#9B9BA3]">
                  <Clock className="h-3 w-3 inline mr-1.5" /> Joining is server-authoritative: your
                  join date is clamped to the trip window and cannot be backdated more than 5 minutes
                  (unless you join before the trip starts, which snaps to the trip start date).
                </p>
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div className="w-full max-w-md overflow-hidden rounded-[28px] border border-white/10 bg-[#222225] p-6 text-white">
          <Link href="/" className="inline-flex items-center gap-2 mb-4">
            <TripSplitLogo size={32} showWordmark darkInk />
          </Link>
          <h1 className="font-display text-xl font-bold uppercase tracking-[-0.02em] mb-1">
            Trip Not Found
          </h1>
          <p className="font-mono-tech text-xs text-[#9B9BA3] mb-4">
            The invite code &ldquo;{code}&rdquo; doesn&apos;t match an active trip. It may have been
            rotated or the trip closed.
          </p>
            <input
              type="text"
              value={codeDraft}
              onChange={(e) => setCodeDraft(e.target.value.toUpperCase())}
              placeholder="Try another code"
              className="w-full rounded-full border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-sm text-white outline-none focus:border-[#BCEBF3]"
            />
            <button
              type="button"
              onClick={() => setCode(codeDraft.trim().toUpperCase())}
              disabled={loading || submitting}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#BCEBF3] py-3 font-display text-sm font-bold uppercase text-[#141416] transition hover:bg-white disabled:opacity-60"
            >
              {loading || submitting ? 'Looking up...' : 'Look Up Again'}
            </button>
        </div>
      )}
    </main>
  );
}
