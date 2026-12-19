import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Gift, Phone, Sparkles, Volume2, X } from 'lucide-react';
import { GIFT_CATALOG } from '../data/catalog';
import {
  REGION_OPTIONS,
  resolveRegionalPrice,
  type RegionCode,
} from '../engine/finopsConfig';
import type { GiftItem } from '../types';

interface GiftSheetProps {
  open: boolean;
  onClose: () => void;
  coinBalance: number;
  personaName: string;
  region?: RegionCode;
  welcomeRoseAvailable?: boolean;
  showBannerAd?: boolean;
  onChangeRegion?: (region: RegionCode) => void;
  onSendGift: (
    gift: GiftItem,
    provider?: 'revenuecat' | 'cashfree' | 'razorpay',
    options?: { useWelcomeRose?: boolean },
  ) => Promise<void>;
  onTopUpCoins: (amount: number, provider?: 'revenuecat' | 'cashfree' | 'razorpay') => void;
  busy: boolean;
}

export const GiftSheet: React.FC<GiftSheetProps> = ({
  open,
  onClose,
  coinBalance,
  personaName,
  region = 'IN',
  welcomeRoseAvailable = false,
  showBannerAd = false,
  onChangeRegion,
  onSendGift,
  onTopUpCoins,
  busy,
}) => {
  const provider = 'cashfree' as const;

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Virtual Gift Store"
          data-testid="gift-sheet"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            type="button"
            aria-label="Close gift store backdrop"
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-xl max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden"
          >
            {/* Mobile grab handle */}
            <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3" />

            <div className="px-5 py-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800">
              <div>
                <h2 className="text-lg font-display font-semibold">Send {personaName} a Gift</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                  Wallet: {coinBalance} coins · Saved permanently in {personaName}&apos;s Gift Memory
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close gift store"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Day-1 Free Welcome Red Rose Hook */}
            {welcomeRoseAvailable && (
              <div
                data-testid="welcome-rose-banner"
                className="mx-5 mt-3.5 px-3.5 py-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Day-1 Welcome Gift Unlocked</span>
                  </div>
                  <p className="text-[11px] text-rose-700/80 dark:text-rose-200/80 mt-0.5">
                    Send 1 Red Rose free right now — she&apos;ll remember it in future chats.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  data-testid="claim-welcome-rose-btn"
                  onClick={() => {
                    const rose = GIFT_CATALOG.find((g) => g.id === 'gift_rose') || GIFT_CATALOG[0];
                    void onSendGift(rose, provider, { useWelcomeRose: true });
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Send Free
                </button>
              </div>
            )}

            {/* PayZapi UPI-Only Checkout Bar & Regional Display */}
            <div className="px-5 pt-3.5 pb-1 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                UPI QR Checkout · <span className="text-rose-600 dark:text-rose-400 font-semibold">PayZapi.in</span>
              </div>

              <div className="flex items-center gap-2">
                {onChangeRegion && (
                  <select
                    aria-label="Gift store pricing region"
                    value={region}
                    onChange={(e) => onChangeRegion(e.target.value as RegionCode)}
                    className="h-8 px-2 rounded-lg bg-zinc-100 dark:bg-[#171717] text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                  >
                    {REGION_OPTIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.code} ({r.currency})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => onTopUpCoins(250, provider)}
                  className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline px-1.5 py-1 cursor-pointer"
                >
                  +250 Coins (UPI)
                </button>
              </div>
            </div>

            {/* 7 South Asian Virtual Gifts */}
            <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-2.5">
              {GIFT_CATALOG.map((gift, idx) => {
                const localized = resolveRegionalPrice(gift.id, gift.priceInr, region);
                const isFreeRose = gift.id === 'gift_rose' && welcomeRoseAvailable;
                const canAfford = coinBalance >= gift.coinCost;
                return (
                  <motion.div
                    key={gift.id}
                    data-testid={`gift-row-${gift.id}`}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{
                      type: 'spring',
                      stiffness: 420,
                      damping: 28,
                      delay: idx * 0.03,
                    }}
                    className="flex items-center gap-3.5 p-2.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-[#1a1a1a]"
                  >
                    <img
                      src={gift.imageUrl}
                      alt={gift.name}
                      referrerPolicy="no-referrer"
                      className="w-15 h-15 rounded-xl object-cover shrink-0 border border-zinc-200/70 dark:border-zinc-700/70"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold truncate">{gift.name}</h3>
                        <span className="text-sm font-semibold font-mono tabular-nums shrink-0">
                          {isFreeRose ? 'FREE' : localized.formatted}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {gift.rewardLabel}
                      </p>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {gift.unlocksVoiceNote && (
                          <span className="inline-flex items-center gap-1">
                            <Volume2 className="w-3 h-3 text-rose-500" />
                            Voice note
                          </span>
                        )}
                        {gift.triggersAutoCall && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 text-rose-500" />
                            Auto live call
                          </span>
                        )}
                      </div>
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.92 }}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void onSendGift(gift, provider, { useWelcomeRose: isFreeRose })
                      }
                      className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-opacity cursor-pointer disabled:opacity-50 ${
                        isFreeRose || canAfford
                          ? 'bg-rose-600 text-white hover:bg-rose-500'
                          : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Gift className="w-3.5 h-3.5" />
                        {isFreeRose ? 'Send Free' : canAfford ? 'Send' : localized.formatted}
                      </span>
                    </motion.button>
                  </motion.div>
                );
              })}
            </div>

            {/* Scale-Mode-Only Discreet Gift Shop Banner Slot (NEVER covers active chat composer) */}
            {showBannerAd && (
              <div
                data-testid="gift-shop-banner-ad"
                className="px-5 py-2.5 bg-zinc-100 dark:bg-[#151518] border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400"
              >
                <span>Sponsored · Upgrade to any plan for 100% ad-free experience</span>
                <span className="font-mono text-[10px] uppercase tracking-wider">Ad</span>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
