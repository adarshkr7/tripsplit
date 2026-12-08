'use client';

import { ArrowRight, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { TravelersHero } from '@/components/illustrations/TravelersHero';
import { TripSplitLogo } from '@/components/illustrations/TripSplitLogo';
import { getLocalIsoDate } from '@/lib/date';
import { createClient, ensureAnonymousSession } from '@/lib/supabase/client';

export default function JoinTripPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = decodeURIComponent(params.code ?? '').toUpperCase();

  const [displayName, setDisplayName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [joinedAt, setJoinedAt] = useState(() => getLocalIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const { data, error: rpcErr } = await supabase.rpc('join_trip_by_code', {
        p_join_code: code,
        p_display_name: displayName.trim(),
        p_upi_id: upiId.trim() || null,
        p_joined_at: joinedAt,
      });

      if (rpcErr || !data?.trip_id) {
        throw new Error(rpcErr?.message ?? 'Invalid join code');
      }

      router.push(`/trip/${data.trip_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join trip');
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#161618] px-4 py-10 text-white">
      <div className="w-full max-w-md overflow-hidden rounded-[28px] border border-white/10 bg-[#222225]">
        <div className="bg-[#FA6754] p-6 text-[#141416]">
          <div className="flex items-center justify-between">
            <Link href="/" className="inline-flex items-center gap-2">
              <TripSplitLogo size={36} showWordmark darkInk />
            </Link>
            <span className="rounded-full bg-[#141416] px-3 py-1 font-mono-tech text-xs font-bold text-[#BCEBF3]">
              CODE: {code}
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FF8675] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold uppercase">
                <UserPlus className="h-3 w-3" />
                GROUP INVITE
              </span>
              <h1 className="mt-2 font-display text-2xl font-bold uppercase tracking-[-0.02em]">
                JOIN GROUP TRIP
              </h1>
            </div>
            <TravelersHero className="h-20 w-auto shrink-0" />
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

          <form onSubmit={handleJoin} className="space-y-4">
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
              />
            </div>

            <div>
              <label className="mb-1 block font-mono-tech text-[11px] uppercase text-[#9B9BA3]">
                Join Date (Late-joiner shield starts from this date)
              </label>
              <input
                type="date"
                required
                value={joinedAt}
                onChange={(e) => setJoinedAt(e.target.value)}
                className="w-full rounded-2xl border border-white/10 bg-[#2C2C30] px-4 py-2.5 font-mono-tech text-sm text-white outline-none focus:border-[#BCEBF3]"
              />
              <p className="mt-1.5 font-mono-tech text-[11px] text-[#9B9BA3]">
                Expenses dated before your join date will not charge you unless Admin explicitly
                includes you.
              </p>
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

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#BCEBF3] py-3.5 font-display text-sm font-bold uppercase text-[#141416] transition hover:bg-white disabled:opacity-60"
            >
              {submitting ? 'Joining Trip...' : 'Join Trip Now'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
