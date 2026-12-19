import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  MessageCircle,
  Phone,
  Play,
  X,
} from 'lucide-react';
import {
  resolveRegionalPrice,
  type RegionCode,
} from '../engine/finopsConfig';
import {
  issueRewardedAdSession,
  submitAdMobSsvReward,
  type MonetizationStateSnapshot,
} from '../engine/monetizationClient';
import {
  formatTimeUntilReset,
  getQuotaSnapshot,
  type QuotaWindowState,
} from '../engine/quotaRewards';
import type { PlanTier } from '../types';

interface RewardedAdsModalProps {
  open: boolean;
  onClose: () => void;
  personaName: string;
  userId: string;
  planTier: PlanTier;
  isSuperAdmin: boolean;
  region: RegionCode;
  quotaWindow: QuotaWindowState;
  monetizationState?: MonetizationStateSnapshot | null;
  onAdCompleted: (kind: 'chat' | 'call') => void;
  onServerSnapshotUpdate?: (snapshot: MonetizationStateSnapshot) => void;
  onBuyTwoMinPack?: () => Promise<void>;
  onOpenPlans: () => void;
}

const AD_DURATION_SECONDS = 4;

const SPONSOR_SPOTS: Array<{ brand: string; headline: string; tagline: string }> = [
  {
    brand: 'Velvet Roast Coffee',
    headline: 'Late-night artisanal espresso, delivered in 15 mins',
    tagline: 'Rewarded Video · Server-verified AdMob SSV credit',
  },
  {
    brand: 'Aether Audio',
    headline: 'Studio-grade wireless earbuds built for crystal clear calls',
    tagline: 'Rewarded Video · Server-verified AdMob SSV credit',
  },
  {
    brand: 'Moonlit Florals',
    headline: 'Same-day midnight bouquets across 24 South Asian cities',
    tagline: 'Rewarded Video · Server-verified AdMob SSV credit',
  },
];

function formatSecondsCompact(sec: number): string {
  if (!Number.isFinite(sec)) return 'Unlimited';
  const clamped = Math.max(0, Math.floor(sec));
  if (clamped < 60) return `${clamped}s`;
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

export const RewardedAdsModal: React.FC<RewardedAdsModalProps> = ({
  open,
  onClose,
  personaName,
  userId,
  planTier,
  isSuperAdmin,
  region,
  quotaWindow,
  monetizationState,
  onAdCompleted,
  onServerSnapshotUpdate,
  onBuyTwoMinPack,
  onOpenPlans,
}) => {
  const [watchingKind, setWatchingKind] = useState<'chat' | 'call' | null>(null);
  const [adSecondsLeft, setAdSecondsLeft] = useState(AD_DURATION_SECONDS);
  const [spotIdx, setSpotIdx] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [pendingSession, setPendingSession] = useState<{
    transactionId: string;
    adUnitId: string;
    signature: string;
    rewardType: 'chat_msg_ad' | 'live_call_ad';
  } | null>(null);
  const [lastUnlockToast, setLastUnlockToast] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setWatchingKind(null);
      setAdSecondsLeft(AD_DURATION_SECONDS);
      setPendingSession(null);
      setVerifying(false);
      setLastUnlockToast(null);
    }
  }, [open]);

  useEffect(() => {
    if (!watchingKind) return;
    if (adSecondsLeft <= 0) {
      const completedKind = watchingKind;
      const session = pendingSession;
      setWatchingKind(null);
      setAdSecondsLeft(AD_DURATION_SECONDS);
      setPendingSession(null);

      // Submit cryptographic AdMob SSV callback to authoritative server
      void (async () => {
        if (session) {
          setVerifying(true);
          try {
            const ssv = await submitAdMobSsvReward({
              userId,
              transactionId: session.transactionId,
              rewardType: session.rewardType,
              adUnitId: session.adUnitId,
              signature: session.signature,
              isSuperAdmin,
            });
            if (ssv.ok && ssv.snapshot) {
              onServerSnapshotUpdate?.(ssv.snapshot);
              if (ssv.unlockedNow) {
                setLastUnlockToast(
                  completedKind === 'chat'
                    ? `Verified! +${ssv.grantedAmount || 10} chat messages unlocked.`
                    : `Verified! +${ssv.grantedAmount || 31}s Gemini 4 Live call unlocked.`,
                );
              } else {
                setLastUnlockToast(
                  `Ad verified (${ssv.progress}/${ssv.required}) via AdMob SSV.`,
                );
              }
            }
          } finally {
            setVerifying(false);
          }
        }
        onAdCompleted(completedKind);
      })();
      return;
    }
    const timer = window.setTimeout(() => {
      setAdSecondsLeft((s) => s - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [
    watchingKind,
    adSecondsLeft,
    pendingSession,
    userId,
    isSuperAdmin,
    onAdCompleted,
    onServerSnapshotUpdate,
  ]);

  const now = Date.now();
  const localSnap = getQuotaSnapshot({
    state: quotaWindow,
    planTier,
    isSuperAdmin,
    now,
  });

  // Authoritative server FinOps numbers (strict +31s call reward, NEVER 60s!)
  const serverQuota = monetizationState?.quota;
  const isUnlimited = serverQuota ? serverQuota.isUnlimited : localSnap.isUnlimited;
  const msgRemaining = serverQuota ? serverQuota.remainingDailyMsgs : localSnap.msgRemaining;
  const msgLimit = serverQuota ? serverQuota.totalMsgLimit : localSnap.msgLimit;
  const callRemainingSec = serverQuota ? serverQuota.availableCallSeconds : localSnap.callRemainingSec;

  const chatAdsRequired = serverQuota?.chatAdsRequired ?? 5;
  const chatAdBonusMsgs = serverQuota?.chatAdBonusMsgs ?? 10;
  const chatAdProgress = serverQuota
    ? serverQuota.chatAdsWatched % chatAdsRequired
    : localSnap.chatAdProgress;

  const callAdsRequired = serverQuota?.callAdsRequired ?? 20;
  const callAdBonusSec = serverQuota?.callAdBonusSec ?? 31; // ALWAYS 31s (never 60s!)
  const callAdProgress = serverQuota
    ? serverQuota.callAdsWatched % callAdsRequired
    : localSnap.callAdProgress;

  const canWatchChatAd = !isUnlimited && (serverQuota ? serverQuota.msgExhausted : localSnap.msgExhausted);
  const canWatchCallAd = !isUnlimited && (serverQuota ? serverQuota.availableCallSeconds <= 0 : localSnap.callExhausted);
  const twoMinPrice = resolveRegionalPrice('live_pack_2m', 29, region);
  const resetText = formatTimeUntilReset(localSnap.msUntilReset);

  const startRewardedAd = async (kind: 'chat' | 'call') => {
    if (watchingKind || verifying) return;
    setLastUnlockToast(null);
    setSpotIdx((i) => (i + 1) % SPONSOR_SPOTS.length);
    const rewardType = kind === 'chat' ? 'chat_msg_ad' : 'live_call_ad';
    const session = await issueRewardedAdSession({ userId, rewardType });
    setPendingSession(session);
    setAdSecondsLeft(AD_DURATION_SECONDS);
    setWatchingKind(kind);
  };

  const activeSpot = SPONSOR_SPOTS[spotIdx % SPONSOR_SPOTS.length];
  const adProgressPct = Math.min(
    100,
    Math.round(((AD_DURATION_SECONDS - adSecondsLeft) / AD_DURATION_SECONDS) * 100),
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-label="Unlock chat and Gemini 4 Live limits with rewarded ads"
          data-testid="rewarded-ads-modal"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!watchingKind && !verifying) onClose();
          }}
        >
          <motion.div
            initial={{ y: 28, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#19191d] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden text-zinc-900 dark:text-zinc-100"
          >
            {/* Header */}
            <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3 border-b border-zinc-200/80 dark:border-zinc-800/80">
              <div className="min-w-0">
                <h2 className="text-lg font-display font-semibold tracking-tight">
                  Watch Ads to Unlock Limits
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 flex items-center gap-1.5 flex-wrap">
                  <Clock className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>
                    {monetizationState?.user.isFoundingUser ? 'Founding 100' : 'Scale Mode'} · Daily reset · {resetText}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(watchingKind) || verifying}
                onClick={onClose}
                aria-label="Close rewarded ads"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-xl flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Active Ad Preview Player */}
            {watchingKind ? (
              <div
                data-testid="rewarded-ad-player"
                className="px-5 py-7 space-y-5 bg-zinc-950 text-zinc-100"
              >
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>{activeSpot.brand}</span>
                  <span className="font-mono tabular-nums text-rose-400">
                    Reward in {adSecondsLeft}s
                  </span>
                </div>

                <div className="py-5 space-y-2 text-center">
                  <p className="text-base font-display font-semibold text-white leading-snug">
                    {activeSpot.headline}
                  </p>
                  <p className="text-xs text-zinc-400">{activeSpot.tagline}</p>
                </div>

                <div className="space-y-2">
                  <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${adProgressPct}%` }}
                      transition={{ duration: 0.4 }}
                      className="h-full bg-rose-500 rounded-full"
                    />
                  </div>
                  <p className="text-[11px] text-center text-zinc-400">
                    Watching ad for{' '}
                    {watchingKind === 'chat'
                      ? `+${chatAdBonusMsgs} chat messages`
                      : `+${callAdBonusSec}s Gemini 4 Live call`}{' '}
                    with {personaName}
                  </p>
                </div>
              </div>
            ) : (
              <div className="px-5 py-4 space-y-4">
                {/* Clean Quota Summary Line */}
                <div className="text-xs text-zinc-600 dark:text-zinc-300 flex items-center justify-between gap-2 pb-3 border-b border-zinc-200/70 dark:border-zinc-800/80">
                  <span>
                    Plan:{' '}
                    <strong className="font-semibold text-zinc-900 dark:text-zinc-100 uppercase">
                      {isSuperAdmin ? 'Admin' : monetizationState?.user.planSku || planTier}
                    </strong>
                  </span>
                  <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    {isUnlimited
                      ? 'Unlimited Chats · Unlimited Calls'
                      : `${msgRemaining}/${msgLimit} msgs · ${formatSecondsCompact(callRemainingSec)} Live`}
                  </span>
                </div>

                {lastUnlockToast && (
                  <div
                    data-testid="ssv-toast"
                    className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{lastUnlockToast}</span>
                  </div>
                )}

                {/* Row 1: Chat Limit Rewarded Ads (5 Ads -> +10 Messages) */}
                <div
                  data-testid="rewarded-ads-chat-row"
                  className="space-y-2.5 pb-4 border-b border-zinc-200/70 dark:border-zinc-800/80"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        <MessageCircle className="w-4 h-4 text-rose-500 shrink-0" />
                        <span>+{chatAdBonusMsgs} Chat Messages</span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Watch {chatAdsRequired} short rewarded videos to add +{chatAdBonusMsgs} chats today.
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                      {chatAdProgress}/{chatAdsRequired} ads
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      style={{
                        width: `${Math.min(100, (chatAdProgress / chatAdsRequired) * 100)}%`,
                      }}
                      className="h-full bg-rose-500 transition-all duration-300"
                    />
                  </div>

                  <button
                    type="button"
                    data-testid="watch-chat-ad-btn"
                    disabled={!canWatchChatAd || verifying}
                    onClick={() => void startRewardedAd('chat')}
                    className={`w-full min-h-[44px] px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      canWatchChatAd
                        ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer active:scale-[0.99]'
                        : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-400 dark:text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    {canWatchChatAd ? (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>
                          {verifying
                            ? 'Verifying SSV...'
                            : `Watch Ad (${chatAdProgress + 1}/${chatAdsRequired})`}
                        </span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        <span>
                          {isUnlimited
                            ? 'Unlimited access active'
                            : `Available after limit ends (${msgRemaining} left)`}
                        </span>
                      </>
                    )}
                  </button>
                </div>

                {/* Row 2: Gemini 4 Live Call Rewarded Ads (10 Founding / 20 Scale -> strictly +31s!) */}
                <div data-testid="rewarded-ads-call-row" className="space-y-2.5 pb-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        <Phone className="w-4 h-4 text-rose-500 shrink-0" />
                        <span>+{callAdBonusSec}s Gemini 4 Live Call</span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Watch {callAdsRequired} rewarded ads to unlock +{callAdBonusSec} seconds of real-time voice.
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                      {callAdProgress}/{callAdsRequired} ads
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      style={{
                        width: `${Math.min(100, (callAdProgress / callAdsRequired) * 100)}%`,
                      }}
                      className="h-full bg-rose-500 transition-all duration-300"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      data-testid="watch-call-ad-btn"
                      disabled={!canWatchCallAd || verifying}
                      onClick={() => void startRewardedAd('call')}
                      className={`flex-1 min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                        canWatchCallAd
                          ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer active:scale-[0.99]'
                          : 'bg-zinc-100 dark:bg-zinc-800/80 text-zinc-400 dark:text-zinc-500 cursor-not-allowed'
                      }`}
                    >
                      {canWatchCallAd ? (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>
                            Watch Ad ({callAdProgress + 1}/{callAdsRequired})
                          </span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          <span>
                            {isUnlimited
                              ? 'Unlimited'
                              : `Available after call ends (${formatSecondsCompact(callRemainingSec)} left)`}
                          </span>
                        </>
                      )}
                    </button>

                    {onBuyTwoMinPack && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          void onBuyTwoMinPack();
                        }}
                        className="min-h-[44px] px-3 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        2m · {twoMinPrice.formatted}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Footer Upgrade CTA */}
            {!watchingKind && (
              <div className="px-5 py-4 bg-zinc-50 dark:bg-[#141417] border-t border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between gap-3">
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  Skip ads completely with Founding or Weekly Spark plans.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPlans();
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 transition-transform"
                >
                  <Crown className="w-3.5 h-3.5 text-amber-400 dark:text-amber-600" />
                  <span>Upgrade</span>
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
