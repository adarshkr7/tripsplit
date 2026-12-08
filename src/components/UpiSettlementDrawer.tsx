'use client';

import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  QrCode,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { TransferInstruction } from '@/lib/finance/types';

interface UpiSettlementDrawerProps {
  transfer: TransferInstruction | null;
  tripName: string;
  currency: string;
  onClose: () => void;
  onMarkPaid: (params: {
    fromMemberId: string;
    toMemberId: string;
    amountMinor: number;
    method: 'upi' | 'cash' | 'bank';
    referenceNote: string;
  }) => Promise<boolean>;
}

export function UpiSettlementDrawer({
  transfer,
  tripName,
  currency,
  onClose,
  onMarkPaid,
}: UpiSettlementDrawerProps) {
  const [qrState, setQrState] = useState<{ uri: string; url: string } | null>(null);
  const [copiedField, setCopiedField] = useState<'vpa' | 'amt' | null>(null);
  const [method, setMethod] = useState<'upi' | 'cash' | 'bank'>('upi');
  const [refNote, setRefNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const amountDecimal = transfer ? (transfer.amountMinor / 100).toFixed(2) : '0.00';
  const hasUpi = Boolean(transfer?.toUpiId && currency.toUpperCase() === 'INR');
  const upiUri =
    transfer && hasUpi
      ? `upi://pay?pa=${encodeURIComponent(transfer.toUpiId!)}&pn=${encodeURIComponent(
          transfer.toName
        )}&am=${amountDecimal}&cu=INR&tn=${encodeURIComponent(`TripSplit ${tripName}`)}`
      : null;

  useEffect(() => {
    if (!upiUri) return;
    let cancelled = false;
    QRCode.toDataURL(upiUri, { width: 220, margin: 2 })
      .then((url) => {
        if (!cancelled) setQrState({ uri: upiUri, url });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  const qrDataUrl = upiUri && qrState?.uri === upiUri ? qrState.url : null;

  if (!transfer) return null;

  function copyValue(kind: 'vpa' | 'amt', val: string) {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(val);
      setCopiedField(kind);
      setTimeout(() => setCopiedField(null), 1800);
    }
  }

  function downloadQr() {
    if (!qrDataUrl || !transfer) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `tripsplit-${transfer.toName.toLowerCase()}-upi.png`;
    link.click();
  }

  async function handleConfirmPaid(e: React.FormEvent) {
    e.preventDefault();
    if (!transfer) return;
    setSubmitting(true);
    const ok = await onMarkPaid({
      fromMemberId: transfer.fromMemberId,
      toMemberId: transfer.toMemberId,
      amountMinor: transfer.amountMinor,
      method,
      referenceNote: refNote.trim(),
    });
    setSubmitting(false);
    if (ok) {
      setRefNote('');
      onClose();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <QrCode className="h-3 w-3" />
              Triple-Mode Settlement
            </span>
            <h3 className="mt-1.5 text-lg font-bold text-slate-900">
              {transfer.fromName} → {transfer.toName}
            </h3>
            <p className="font-mono text-2xl font-extrabold text-indigo-600">
              {formatMinorToCurrency(transfer.amountMinor, currency)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close UPI drawer"
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode 1 & 2: Dynamic UPI QR + Copy VPA/Amount Fallback */}
        {hasUpi ? (
          <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            {qrDataUrl && (
              <div className="flex flex-col items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt={`UPI QR for ${transfer.toName}`}
                  className="h-44 w-44 rounded-xl border border-slate-200 bg-white p-2 shadow-xs"
                />
                <div className="mt-2.5 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={downloadQr}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Save QR to Gallery
                  </button>
                  {upiUri && (
                    <a
                      href={upiUri}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open UPI App
                    </a>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-slate-200 pt-3 text-xs">
              <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase text-slate-400">
                    Payee UPI ID
                  </span>
                  <p className="font-mono font-bold text-slate-900">{transfer.toUpiId}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('vpa', transfer.toUpiId!)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                >
                  {copiedField === 'vpa' ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedField === 'vpa' ? 'Copied' : 'Copy VPA'}
                </button>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase text-slate-400">
                    Exact Amount
                  </span>
                  <p className="font-mono font-bold text-slate-900">₹{amountDecimal}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('amt', amountDecimal)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                >
                  {copiedField === 'amt' ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedField === 'amt' ? 'Copied' : 'Copy Amount'}
                </button>
              </div>

              <p className="flex items-start gap-1.5 text-[11px] text-slate-600">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
                <span>
                  Your UPI app will show {transfer.toName}&rsquo;s bank-registered CBS legal name before
                  PIN entry. Saving & scanning the QR inside GPay/PhonePe/Paytm avoids browser intent blocks.
                </span>
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            {transfer.toName} hasn&rsquo;t added a UPI ID yet (edit in Group Members to enable QR).
            You can still record Cash or Bank settlement below.
          </div>
        )}

        {/* Mode 3: Confirm & Record Settlement */}
        <form onSubmit={handleConfirmPaid} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <p className="text-xs font-bold text-slate-800">Record Payment Confirmation</p>
          <div className="grid grid-cols-3 gap-1.5">
            {(['upi', 'cash', 'bank'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-xl border py-1.5 text-xs font-semibold uppercase ${
                  method === m
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={refNote}
            onChange={(e) => setRefNote(e.target.value)}
            placeholder="Optional UTR / reference note"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-emerald-500"
          />

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60"
          >
            <CheckCircle2 className="h-4 w-4" />
            {submitting ? 'Recording...' : 'Mark as Settled'}
          </button>
        </form>
      </div>
    </div>
  );
}
