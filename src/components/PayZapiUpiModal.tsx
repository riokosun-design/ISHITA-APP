import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  pollPayZapiOrderStatus,
  type MonetizationStateSnapshot,
  type PayZapiCheckoutOrder,
} from '../engine/monetizationClient';

interface PayZapiUpiModalProps {
  open: boolean;
  loading: boolean;
  order: PayZapiCheckoutOrder | null;
  errorMessage: string | null;
  errorCode: string | null;
  userId: string;
  onClose: () => void;
  onRetryCreate: () => void;
  onPaymentVerified: (
    order: PayZapiCheckoutOrder,
    snapshot?: MonetizationStateSnapshot,
  ) => void;
}

function isSafeUpiHref(url: string | null | undefined): boolean {
  return Boolean(url && /^upi:\/\/pay\?/i.test(url));
}

function isSafePayZapiUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.endsWith('payzapi.in');
  } catch {
    return false;
  }
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PayZapiUpiModal: React.FC<PayZapiUpiModalProps> = ({
  open,
  loading,
  order,
  errorMessage,
  errorCode,
  userId,
  onClose,
  onRetryCreate,
  onPaymentVerified,
}) => {
  const [liveOrder, setLiveOrder] = useState<PayZapiCheckoutOrder | null>(order);
  const [checking, setChecking] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const notifiedRef = useRef<string | null>(null);

  useEffect(() => {
    setLiveOrder(order);
    if (!order) {
      notifiedRef.current = null;
    }
  }, [order]);

  useEffect(() => {
    if (!open || !liveOrder || liveOrder.status !== 'pending') return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [open, liveOrder]);

  const checkStatusNow = useCallback(async () => {
    if (!liveOrder || liveOrder.status !== 'pending' || checking) return;
    setChecking(true);
    try {
      const res = await pollPayZapiOrderStatus({
        orderId: liveOrder.clientOrderId,
        userId,
      });
      if (res.ok && res.order) {
        setLiveOrder(res.order);
        if (
          res.order.status === 'completed' &&
          notifiedRef.current !== res.order.clientOrderId
        ) {
          notifiedRef.current = res.order.clientOrderId;
          onPaymentVerified(res.order, res.snapshot);
        }
      }
    } finally {
      setChecking(false);
    }
  }, [checking, liveOrder, onPaymentVerified, userId]);

  // Automatic background polling every 3.5 seconds while UPI QR is awaiting settlement
  useEffect(() => {
    if (!open || !liveOrder || liveOrder.status !== 'pending') return;
    const poller = window.setInterval(() => {
      void checkStatusNow();
    }, 3500);
    return () => window.clearInterval(poller);
  }, [open, liveOrder, checkStatusNow]);

  const handleCopyUpi = () => {
    if (!liveOrder?.upiLink) return;
    try {
      void navigator.clipboard?.writeText(liveOrder.upiLink);
    } catch {
      // ignore clipboard restrictions
    }
    setCopiedUpi(true);
    window.setTimeout(() => setCopiedUpi(false), 1800);
  };

  const remainingMs = liveOrder ? Math.max(0, liveOrder.expiresAt - nowMs) : 0;
  const amountDisplay = liveOrder
    ? Number.isInteger(liveOrder.payableAmountInr)
      ? `₹${liveOrder.payableAmountInr}`
      : `₹${liveOrder.payableAmountInr.toFixed(2)}`
    : '';
  const hasPaiseOffset =
    Boolean(liveOrder) &&
    Math.abs((liveOrder?.payableAmountInr || 0) - (liveOrder?.baseAmountInr || 0)) >= 0.005;

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="PayZapi UPI QR Payment"
          data-testid="payzapi-upi-modal"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            type="button"
            aria-label="Close UPI checkout backdrop"
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-md max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#19191d] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden shadow-2xl"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3" />

            {/* Header */}
            <div className="px-5 py-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800">
              <div className="min-w-0">
                <h2 className="text-base font-display font-semibold flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>Pay via UPI QR · PayZapi</span>
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                  GPay · PhonePe · Paytm · FamPay · BHIM · Instant Auto-Unlock
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close PayZapi UPI payment"
                className="min-h-[44px] min-w-[44px] -mr-2 rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5">
              {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
                  <Loader2 className="w-8 h-8 text-rose-500 animate-spin" />
                  <div>
                    <p className="text-sm font-medium">Generating Live UPI QR...</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      Connecting securely to PayZapi.in
                    </p>
                  </div>
                </div>
              ) : errorMessage ? (
                <div
                  data-testid="payzapi-error-state"
                  className="py-5 space-y-4 text-center"
                >
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-500 mx-auto flex items-center justify-center">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold">
                      {errorCode === 'PAYZAPI_NOT_CONFIGURED'
                        ? 'PayZapi Secrets Required'
                        : 'Could Not Create UPI Order'}
                    </h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-xs mx-auto">
                      {errorMessage}
                    </p>
                  </div>
                  {errorCode === 'PAYZAPI_NOT_CONFIGURED' && (
                    <div className="text-left rounded-2xl bg-zinc-100 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-800 p-3.5 text-[11px] text-zinc-600 dark:text-zinc-300 space-y-1.5">
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                        Add these two keys in Environment Secrets:
                      </p>
                      <p className="font-mono text-rose-600 dark:text-rose-400">
                        PAYZAPI_API_KEY
                      </p>
                      <p className="font-mono text-rose-600 dark:text-rose-400">
                        PAYZAPI_WEBHOOK_SECRET
                      </p>
                    </div>
                  )}
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={onRetryCreate}
                      className="min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Try Again
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-[42px] px-4 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : liveOrder?.status === 'completed' ? (
                <div
                  data-testid="payzapi-success-state"
                  className="py-8 flex flex-col items-center text-center space-y-3"
                >
                  <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="text-base font-display font-semibold text-emerald-600 dark:text-emerald-400">
                      UPI Payment Verified!
                    </h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-1">
                      {liveOrder.grantedDescription || `${liveOrder.itemName} is now unlocked.`}
                    </p>
                    {liveOrder.utr && (
                      <p className="text-[11px] font-mono text-zinc-500 mt-2">
                        UTR: {liveOrder.utr}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-2 min-h-[44px] px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Continue to Chat
                  </button>
                </div>
              ) : liveOrder ? (
                <div className="space-y-4">
                  {/* Amount & Item Summary */}
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
                    <div className="min-w-0">
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">Unlocking</div>
                      <div className="text-sm font-semibold truncate">{liveOrder.itemName}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        data-testid="payzapi-payable-amount"
                        className="text-2xl font-display font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400"
                      >
                        {amountDisplay}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3 h-3" />
                        <span>{formatCountdown(remainingMs)}</span>
                      </div>
                    </div>
                  </div>

                  {hasPaiseOffset && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                      Pay the exact amount <strong>{amountDisplay}</strong> shown above so PayZapi auto-verifies your UPI settlement immediately.
                    </p>
                  )}

                  {/* Scannable UPI QR Code Frame */}
                  <div className="flex flex-col items-center">
                    {liveOrder.qrDataUrl ? (
                      <div className="p-3.5 rounded-2xl bg-white border border-zinc-200 shadow-xs">
                        <img
                          data-testid="payzapi-qr-image"
                          src={liveOrder.qrDataUrl}
                          alt={`Scan UPI QR to pay ${amountDisplay}`}
                          className="w-52 h-52 object-contain"
                        />
                      </div>
                    ) : (
                      <div className="w-52 h-52 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col items-center justify-center p-4 text-center gap-2">
                        <QrCode className="w-10 h-10 text-zinc-400" />
                        <p className="text-xs text-zinc-500">
                          Open the PayZapi UPI checkout page below to scan &amp; pay.
                        </p>
                      </div>
                    )}
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-2.5 text-center">
                      Scan with any UPI app · Order{' '}
                      <span className="font-mono">{liveOrder.payzapiOrderId}</span>
                    </p>
                  </div>

                  {/* Direct UPI App Actions */}
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      {isSafeUpiHref(liveOrder.upiLink) && (
                        <a
                          href={liveOrder.upiLink || undefined}
                          className="flex-1 min-h-[44px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open UPI App</span>
                        </a>
                      )}
                      {liveOrder.upiLink && (
                        <button
                          type="button"
                          onClick={handleCopyUpi}
                          className="min-h-[44px] px-3.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copiedUpi ? 'Copied' : 'Copy UPI'}</span>
                        </button>
                      )}
                    </div>

                    {isSafePayZapiUrl(liveOrder.checkoutUrl) && !liveOrder.qrDataUrl && (
                      <a
                        href={liveOrder.checkoutUrl || undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full min-h-[44px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold flex items-center justify-center gap-2"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open PayZapi Hosted QR</span>
                      </a>
                    )}

                    <button
                      type="button"
                      disabled={checking}
                      data-testid="payzapi-check-status-btn"
                      onClick={() => void checkStatusNow()}
                      className="w-full min-h-[42px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                      <span>
                        {checking
                          ? 'Checking UPI settlement...'
                          : "I've Paid — Check Status Now"}
                      </span>
                    </button>
                  </div>

                  {/* Trust Footer */}
                  <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>Auto-verifies in real time once UPI settles via PayZapi.in</span>
                  </div>
                </div>
              ) : null}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
