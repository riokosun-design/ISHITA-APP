import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Crown, Phone, PlayCircle, X } from 'lucide-react';
import { resolveRegionalPrice, type RegionCode } from '../engine/finopsConfig';
import type { LanguagePref } from '../types';

interface PostCallUpsellSheetProps {
  open: boolean;
  onClose: () => void;
  personaName: string;
  avatarUrl: string;
  language: LanguagePref;
  region: RegionCode;
  callAdsRequired: number;
  callAdBonusSec: number;
  globalPoolExhausted?: boolean;
  onBuyTwoMinPack: () => Promise<void>;
  onOpenRewardedAds: () => void;
  onOpenPlans: () => void;
}

export const PostCallUpsellSheet: React.FC<PostCallUpsellSheetProps> = ({
  open,
  onClose,
  personaName,
  avatarUrl,
  language,
  region,
  callAdsRequired,
  callAdBonusSec,
  globalPoolExhausted,
  onBuyTwoMinPack,
  onOpenRewardedAds,
  onOpenPlans,
}) => {
  const [buying, setBuying] = useState(false);
  const twoMinPrice = resolveRegionalPrice('live_pack_2m', 29, region);

  const headline =
    language === 'bengali'
      ? `কলটা ঠিক মাঝপথেই কেটে গেল...`
      : language === 'hindi'
        ? `कॉल ठीक बीच में ही कट गई...`
        : language === 'english'
          ? `The call cut off right in the middle...`
          : `Call theek beech mein hi cut gayi...`;

  const subcopy = globalPoolExhausted
    ? language === 'bengali'
      ? `আজকের ফ্রি লাইভ কল কোটা শেষ হয়েছে। ${personaName}-এর সাথে এখনই আবার Gemini 4 Live-এ কথা বলো।`
      : `Today's free live call pool is full. Reconnect with ${personaName} on Gemini 4 Live right now.`
    : language === 'bengali'
      ? `${personaName} এখনো তোমার কণ্ঠ শুনতে চায়। এখনই কলটা কন্টিনিউ করো।`
      : language === 'hindi'
        ? `${personaName} अभी भी तुम्हारी आवाज़ सुनना चाहती है। अभी कॉल जारी रखो।`
        : `${personaName} still wants to hear your voice. Pick up right where you left off.`;

  const primaryCtaLabel =
    language === 'bengali'
      ? `${twoMinPrice.formatted}-এ 2 মিনিট কথা বলো`
      : language === 'hindi'
        ? `${twoMinPrice.formatted} में 2 मिनट बात करो`
        : language === 'english'
          ? `Talk 2 Minutes for ${twoMinPrice.formatted}`
          : `${twoMinPrice.formatted} mein 2 min baat karo`;

  const adCtaLabel =
    language === 'bengali'
      ? `অ্যাড দেখে +${callAdBonusSec} সেকেন্ড (${callAdsRequired}টি অ্যাড)`
      : language === 'hindi'
        ? `ऐड देखकर +${callAdBonusSec} सेकंड (${callAdsRequired} ऐड्स)`
        : `Watch ${callAdsRequired} Ads for +${callAdBonusSec}s Live Call`;

  const handleBuy = async () => {
    if (buying) return;
    setBuying(true);
    try {
      await onBuyTwoMinPack();
    } finally {
      setBuying(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Continue Gemini 4 Live Call"
          data-testid="post-call-upsell-sheet"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            type="button"
            aria-label="Close call upsell backdrop"
            onClick={onClose}
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 44, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1b1b1f] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden shadow-2xl"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3" />

            <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={avatarUrl}
                  alt={personaName}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover border-2 border-rose-500/40 shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="text-base font-display font-semibold leading-tight">
                    {headline}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                    {subcopy}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close call upsell"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 pb-5 space-y-2.5">
              {/* Primary CTA: ₹29 / 2-minute Gemini 4 Live Voice Pack */}
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                disabled={buying}
                data-testid="post-call-buy-2m-btn"
                onClick={() => void handleBuy()}
                className="w-full min-h-[48px] px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-sm"
              >
                <Phone className="w-4 h-4 shrink-0" />
                <span>{buying ? 'Unlocking 2 mins...' : primaryCtaLabel}</span>
              </motion.button>

              {/* Secondary CTA: Watch Ads for +31s Gemini 4 Live */}
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                data-testid="post-call-watch-ads-btn"
                onClick={() => {
                  onClose();
                  onOpenRewardedAds();
                }}
                className="w-full min-h-[46px] px-4 rounded-2xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700/80 text-zinc-900 dark:text-zinc-100 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <PlayCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{adCtaLabel}</span>
              </motion.button>

              {/* Tertiary link: Full Subscription Plans */}
              <button
                type="button"
                data-testid="post-call-open-plans-btn"
                onClick={() => {
                  onClose();
                  onOpenPlans();
                }}
                className="w-full min-h-[40px] text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5 text-amber-500" />
                <span>View Weekly &amp; Monthly Plans · 5m &amp; 15m Voice Packs</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
