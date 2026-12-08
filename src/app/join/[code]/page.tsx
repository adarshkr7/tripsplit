'use client';

import { ArrowRight, Compass, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { createClient, ensureAnonymousSession } from '@/lib/supabase/client';

export default function JoinTripPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = decodeURIComponent(params.code ?? '').toUpperCase();

  const [displayName, setDisplayName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [joinedAt, setJoinedAt] = useState(new Date().toISOString().slice(0, 10));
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
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-bold text-indigo-600">
          <Compass className="h-4 w-4" />
          TripSplit
        </Link>

        <div className="mt-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Join Group Trip</h1>
            <p className="text-xs text-slate-500">
              Invite Code: <span className="font-mono font-bold text-indigo-600">{code}</span>
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleJoin} className="mt-5 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Your Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g., Neha"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Join Date (Late-joiner shield starts from this date)
            </label>
            <input
              type="date"
              required
              value={joinedAt}
              onChange={(e) => setJoinedAt(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Expenses dated before your join date will not charge you unless Admin explicitly includes you.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              UPI ID (Optional — enables settlement QR)
            </label>
            <input
              type="text"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="e.g., neha@okhdfcbank"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting ? 'Joining Trip...' : 'Join Trip Now'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </main>
  );
}
