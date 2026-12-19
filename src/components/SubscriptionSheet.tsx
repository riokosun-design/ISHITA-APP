import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookHeart,
  Check,
  Copy,
  Cpu,
  Globe,
  Moon,
  Phone,
  QrCode,
  Share2,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  REGION_OPTIONS,
  REMOTE_CONFIG_DEFAULT,
  resolveRegionalPrice,
  type FinOpsPlanSku,
  type RegionCode,
  type VoicePackSku,
} from '../engine/finopsConfig';
import type { MonetizationStateSnapshot } from '../engine/monetizationClient';
import type { PlanTier } from '../types';

interface SubscriptionSheetProps {
  open: boolean;
  onClose: () => void;
  currentTier: PlanTier;
  trialUsed: boolean;
  monetizationState?: MonetizationStateSnapshot | null;
  region: RegionCode;
  onChangeRegion: (region: RegionCode) => void;
  onSelectFinOpsPlan?: (sku: FinOpsPlanSku) => Promise<void>;
  onBuyVoicePack?: (sku: VoicePackSku) => Promise<void>;
  onClaimReferral?: (code: string) => Promise<string | null>;
  onGenerateVipDiary?: () => Promise<string | null>;
  onOpenOfflineAi?: () => void;
  initialTab?: 'online' | 'offline';
}

interface PlanCardDef {
  sku: FinOpsPlanSku;
  name: string;
  priceInr: number;
  cadence: string;
  dailyMessages: number;
  bonusLiveSecondsPerDay: number;
  highlight?: string;
  perks: string[];
  accent: 'rose' | 'amber' | 'indigo' | 'zinc';
}

const FOUNDING_PLAN_CARDS: PlanCardDef[] = [
  {
    sku: 'founding_weekly',
    name: 'Founding Weekly',
    priceInr: REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_weekly.priceInr,
    cadence: '7 days · Founding #1–100',
    dailyMessages: REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_weekly.dailyMessages,
    bonusLiveSecondsPerDay:
      REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_weekly.bonusLiveSecondsPerDay,
    highlight: 'Launch Pass',
    perks: ['150 messages/day', '30s/day Gemini 4 Live voice', '100% ad-free chat'],
    accent: 'zinc',
  },
  {
    sku: 'founding_crush',
    name: 'Founding Crush',
    priceInr: REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_crush.priceInr,
    cadence: 'per month · Locked Founding Price',
    dailyMessages: REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_crush.dailyMessages,
    bonusLiveSecondsPerDay:
      REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_crush.bonusLiveSecondsPerDay,
    highlight: 'Most Popular',
    perks: ['200 messages/day', '1.5m/day Gemini 4 Live', 'Deep gift memory & mood recall'],
    accent: 'rose',
  },
  {
    sku: 'founding_soulmate',
    name: 'Founding Soulmate',
    priceInr: REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_soulmate.priceInr,
    cadence: 'per month · VIP Tier',
    dailyMessages: REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_soulmate.dailyMessages,
    bonusLiveSecondsPerDay:
      REMOTE_CONFIG_DEFAULT.phase1Founding100.plans.founding_soulmate.bonusLiveSecondsPerDay,
    highlight: 'VIP Diary',
    perks: ['400 messages/day', '4m/day Gemini 4 Live', 'Weekly handwritten Love Diary'],
    accent: 'amber',
  },
];

const SCALE_PLAN_CARDS: PlanCardDef[] = [
  {
    sku: 'weekly_spark',
    name: 'Weekly Spark',
    priceInr: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.weekly_spark.priceInr,
    cadence: '7 days',
    dailyMessages: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.weekly_spark.dailyMessages,
    bonusLiveSecondsPerDay:
      REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.weekly_spark.bonusLiveSecondsPerDay,
    highlight: 'Impulse Pass',
    perks: ['120 messages/day', '1m/day Gemini 4 Live', 'Ad-free experience'],
    accent: 'zinc',
  },
  {
    sku: 'crush_plus',
    name: 'Crush Plus',
    priceInr: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.crush_plus.priceInr,
    cadence: 'per month',
    dailyMessages: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.crush_plus.dailyMessages,
    bonusLiveSecondsPerDay:
      REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.crush_plus.bonusLiveSecondsPerDay,
    highlight: 'Best Value',
    perks: ['180 messages/day', '2m/day Gemini 4 Live', 'Free Rose + Permanent memory'],
    accent: 'rose',
  },
  {
    sku: 'soulmate_pro',
    name: 'Soulmate Pro',
    priceInr: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.soulmate_pro.priceInr,
    cadence: 'per month',
    dailyMessages: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.soulmate_pro.dailyMessages,
    bonusLiveSecondsPerDay:
      REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.soulmate_pro.bonusLiveSecondsPerDay,
    perks: ['300 messages/day', '4.5m/day Gemini 4 Live', 'Deep emotional 120B replies'],
    accent: 'indigo',
  },
  {
    sku: 'forever_vip',
    name: 'Forever VIP',
    priceInr: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.forever_vip.priceInr,
    cadence: 'per month · Ultimate',
    dailyMessages: REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.forever_vip.dailyMessages,
    bonusLiveSecondsPerDay:
      REMOTE_CONFIG_DEFAULT.phase2ScaleMode.plans.forever_vip.bonusLiveSecondsPerDay,
    highlight: 'VIP Love Diary',
    perks: ['600 messages/day', '10m/day Gemini 4 Live', 'Weekly Love Diary included'],
    accent: 'amber',
  },
];

const OFFLINE_AI_PLAN_CARDS: PlanCardDef[] = [
  {
    sku: 'offline_saver_2m',
    name: 'Offline Saver (2 Months)',
    priceInr: REMOTE_CONFIG_DEFAULT.offlineLocalAiPlans.offline_saver_2m.priceInr,
    cadence: '60 days · ₹99.5/mo effective',
    dailyMessages: 99999,
    bonusLiveSecondsPerDay: 0,
    highlight: 'Best Offline Value',
    perks: ['Unlimited On-Device GGUF chat', '100% ad-free offline', '7-day ECDSA offline grace'],
    accent: 'rose',
  },
  {
    sku: 'offline_monthly',
    name: 'Offline Monthly',
    priceInr: REMOTE_CONFIG_DEFAULT.offlineLocalAiPlans.offline_monthly.priceInr,
    cadence: 'per month',
    dailyMessages: 99999,
    bonusLiveSecondsPerDay: 0,
    perks: ['Unlimited llama.cpp chat', 'Private on-device GGUF', 'Zero internet required'],
    accent: 'zinc',
  },
  {
    sku: 'offline_voice_pro',
    name: 'Offline Voice Pro',
    priceInr: REMOTE_CONFIG_DEFAULT.offlineLocalAiPlans.offline_voice_pro.priceInr,
    cadence: 'per month · Hybrid AI + Voice',
    dailyMessages: 99999,
    bonusLiveSecondsPerDay: 0,
    highlight: 'Offline + 3m Live Call',
    perks: ['Unlimited Offline Local AI', '3 mins/mo Gemini 4 Live HD call', '100% ad-free'],
    accent: 'indigo',
  },
];

const VOICE_PACK_CARDS: Array<{ sku: VoicePackSku; label: string; minutes: number; priceInr: number }> = [
  { sku: 'live_pack_2m', label: '2 Min Live Call', minutes: 2, priceInr: 29 },
  { sku: 'live_pack_5m', label: '5 Min Live Call', minutes: 5, priceInr: 69 },
  { sku: 'live_pack_15m', label: '15 Min Live Call', minutes: 15, priceInr: 199 },
];

export const SubscriptionSheet: React.FC<SubscriptionSheetProps> = ({
  open,
  onClose,
  monetizationState,
  region,
  onChangeRegion,
  onSelectFinOpsPlan,
  onBuyVoicePack,
  onClaimReferral,
  onGenerateVipDiary,
  onOpenOfflineAi,
  initialTab = 'online',
}) => {
  const [planTab, setPlanTab] = useState<'online' | 'offline'>(initialTab);
  useEffect(() => {
    if (open) setPlanTab(initialTab);
  }, [open, initialTab]);
  const [busySku, setBusySku] = useState<string | null>(null);
  const [referralInput, setReferralInput] = useState('');
  const [referralStatus, setReferralStatus] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [diaryText, setDiaryText] = useState<string | null>(null);
  const [diaryBusy, setDiaryBusy] = useState(false);

  const isFoundingUser = monetizationState?.user.isFoundingUser ?? true;
  const userSerialNo = monetizationState?.user.userSerialNo ?? 1;
  const activePlanSku = monetizationState?.user.planSku ?? 'free';
  const voicePackSeconds = monetizationState?.user.voicePackSeconds ?? 0;
  const referralCode = monetizationState?.user.referralCode ?? 'ISH001';
  const splitSession = monetizationState?.quota.splitSession;
  const canUseVipDiary =
    Boolean(monetizationState?.policy.canUseNemotronDiary) ||
    Boolean(monetizationState?.quota.isUnlimited);

  const onlinePlans = isFoundingUser ? FOUNDING_PLAN_CARDS : SCALE_PLAN_CARDS;
  const plansToShow = planTab === 'offline' ? OFFLINE_AI_PLAN_CARDS : onlinePlans;

  const handleChoosePlan = async (sku: FinOpsPlanSku) => {
    if (!onSelectFinOpsPlan) return;
    setBusySku(sku);
    try {
      await onSelectFinOpsPlan(sku);
    } finally {
      setBusySku(null);
    }
  };

  const handleChooseVoicePack = async (sku: VoicePackSku) => {
    if (!onBuyVoicePack) return;
    setBusySku(sku);
    try {
      await onBuyVoicePack(sku);
    } finally {
      setBusySku(null);
    }
  };

  const handleCopyCode = () => {
    try {
      void navigator.clipboard?.writeText(referralCode);
    } catch {
      // ignore clipboard errors
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleReferralSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onClaimReferral || !referralInput.trim()) return;
    setReferralStatus(null);
    const msg = await onClaimReferral(referralInput.trim());
    setReferralStatus(msg);
    setReferralInput('');
  };

  const handleOpenDiary = async () => {
    if (!onGenerateVipDiary || diaryBusy) return;
    setDiaryBusy(true);
    try {
      const text = await onGenerateVipDiary();
      if (text) setDiaryText(text);
    } finally {
      setDiaryBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Subscription Plans and Voice Packs"
          data-testid="subscription-sheet"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            type="button"
            aria-label="Close plans backdrop"
            onClick={onClose}
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#19191d] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden shadow-2xl"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3" />

            {/* Clean Header */}
            <div className="px-5 sm:px-6 py-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800/80">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-display font-semibold tracking-tight">
                    {isFoundingUser ? 'Founding 100 Plans & Live Packs' : 'Plans & Gemini 4 Live Packs'}
                  </h2>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>
                    {isFoundingUser
                      ? `Member #${userSerialNo} · PayZapi UPI QR · Instant unlock`
                      : `Scale Mode · PayZapi UPI QR · 100% ad-free on paid plans`}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close subscription plans"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Plan Mode Switcher (Online Cloud vs Offline Local AI) + 5-Country Regional PPP Switcher */}
            <div className="px-5 sm:px-6 pt-3 pb-2.5 space-y-2.5 border-b border-zinc-100 dark:border-zinc-800/70">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div
                  data-testid="plan-mode-tabs"
                  className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#111114] border border-zinc-200/70 dark:border-zinc-800/80"
                >
                  <button
                    type="button"
                    data-testid="tab-online-plans"
                    onClick={() => setPlanTab('online')}
                    className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      planTab === 'online'
                        ? 'text-zinc-900 dark:text-zinc-100'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {planTab === 'online' && (
                      <motion.span
                        layoutId="plan-tab-indicator"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-white dark:bg-[#27272d] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">Online Cloud Plans</span>
                  </button>
                  <button
                    type="button"
                    data-testid="tab-offline-plans"
                    onClick={() => setPlanTab('offline')}
                    className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      planTab === 'offline'
                        ? 'text-white'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {planTab === 'offline' && (
                      <motion.span
                        layoutId="plan-tab-indicator"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-rose-600 shadow-xs"
                      />
                    )}
                    <WifiOff className="w-3.5 h-3.5 relative z-10" />
                    <span className="relative z-10">Offline Local AI</span>
                  </button>
                </div>

                {onOpenOfflineAi && (
                  <button
                    type="button"
                    data-testid="open-gguf-store-btn"
                    onClick={() => {
                      onClose();
                      onOpenOfflineAi();
                    }}
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    GGUF Model Store
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  <span>South Asia PPP Region</span>
                </span>
                <div
                  data-testid="ppp-region-switcher"
                  className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#111114]"
                >
                  {REGION_OPTIONS.map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      data-testid={`region-btn-${r.code}`}
                      onClick={() => onChangeRegion(r.code)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        region === r.code
                          ? 'bg-white dark:bg-[#27272d] text-zinc-900 dark:text-zinc-100 shadow-xs'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {r.code} · {r.symbol}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-5">
              {/* Scale Mode Split-Session Banner (35 Daytime + 25 Night Bonus after 8 PM) */}
              {planTab === 'online' && splitSession?.enabled && (
                <div className="p-3.5 rounded-2xl bg-indigo-50/75 dark:bg-indigo-950/25 border border-indigo-200/70 dark:border-indigo-800/50 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200">
                    <Moon className="w-4 h-4 shrink-0 text-indigo-500" />
                    <span>
                      Free Split-Session: <strong>{splitSession.daytimeLimit}</strong> Daytime +{' '}
                      <strong>+{splitSession.nightBonus}</strong> Night Bonus (at {splitSession.nightUnlockHourLocal}:00)
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                    {splitSession.nightUnlocked ? 'Night Active' : 'Unlocks 8 PM'}
                  </span>
                </div>
              )}

              {/* Textured Subscription Cards */}
              <div className="space-y-3">
                {plansToShow.map((plan, idx) => {
                  const localized = resolveRegionalPrice(plan.sku, plan.priceInr, region);
                  const isCurrent = activePlanSku === plan.sku;
                  const isFeatured =
                    plan.sku === 'founding_crush' ||
                    plan.sku === 'crush_plus' ||
                    plan.sku === 'offline_saver_2m' ||
                    plan.sku === 'offline_voice_pro';

                  const cardBorderClass = isFeatured
                    ? 'border-rose-500/60 dark:border-rose-500/50 bg-gradient-to-br from-rose-50/90 via-white to-amber-50/50 dark:from-[#26141b] dark:via-[#1e1b20] dark:to-[#24161a] shadow-sm shadow-rose-500/10'
                    : plan.accent === 'amber'
                      ? 'border-amber-500/40 dark:border-amber-500/35 bg-gradient-to-br from-amber-50/60 via-white to-zinc-50 dark:from-[#231d16] dark:via-[#1c1b1e] dark:to-[#19181b]'
                      : plan.accent === 'indigo'
                        ? 'border-indigo-500/40 dark:border-indigo-500/35 bg-gradient-to-br from-indigo-50/60 via-white to-zinc-50 dark:from-[#181928] dark:via-[#1b1b21] dark:to-[#18181c]'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-[#1e1e23]';

                  const patternId = `card-pattern-${plan.sku}`;

                  return (
                    <motion.div
                      key={plan.sku}
                      data-testid={`plan-card-${plan.sku}`}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      whileHover={{ y: -2 }}
                      transition={{
                        type: 'spring',
                        stiffness: 400,
                        damping: 30,
                        delay: idx * 0.04,
                      }}
                      className={`group relative overflow-hidden p-4 sm:p-5 rounded-2xl border transition-all duration-200 ${cardBorderClass}`}
                    >
                      {/* Subtle Architectural Dot & Silk Wave Texture Overlay */}
                      <svg
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.065] dark:opacity-[0.09]"
                      >
                        <defs>
                          <pattern
                            id={patternId}
                            width="20"
                            height="20"
                            patternUnits="userSpaceOnUse"
                          >
                            <circle cx="2" cy="2" r="1.2" fill="currentColor" />
                            <path
                              d="M0 10 Q5 6 10 10 T20 10"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="0.6"
                              strokeOpacity="0.45"
                            />
                          </pattern>
                        </defs>
                        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
                      </svg>

                      {/* Ambient corner glow for featured card */}
                      {isFeatured && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-rose-500/15 dark:bg-rose-500/20 blur-2xl"
                        />
                      )}

                      <div className="relative z-10 flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-base font-display font-semibold tracking-tight">
                                {plan.name}
                              </h3>
                              {plan.highlight && (
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                                    isFeatured
                                      ? 'bg-rose-600 text-white'
                                      : plan.accent === 'amber'
                                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                        : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                                  }`}
                                >
                                  {isFeatured && <Sparkles className="w-2.5 h-2.5" />}
                                  <span>{plan.highlight}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {plan.cadence}
                            </div>
                          </div>

                          <ul className="space-y-1">
                            {plan.perks.map((perk) => (
                              <li
                                key={perk}
                                className="text-xs text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5"
                              >
                                <Check
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isFeatured
                                      ? 'text-rose-500'
                                      : plan.accent === 'amber'
                                        ? 'text-amber-500'
                                        : 'text-emerald-500'
                                  }`}
                                />
                                <span>{perk}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="text-right shrink-0 flex flex-col items-end justify-between self-stretch">
                          <div>
                            <div
                              data-testid={`plan-price-${plan.sku}`}
                              className="text-2xl font-display font-bold font-mono tabular-nums tracking-tight"
                            >
                              {localized.formatted}
                            </div>
                            <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              PayZapi UPI QR
                            </div>
                          </div>

                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            type="button"
                            disabled={isCurrent || busySku !== null}
                            onClick={() => void handleChoosePlan(plan.sku)}
                            className={`mt-3 min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer disabled:opacity-50 ${
                              isCurrent
                                ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                                : isFeatured
                                  ? 'bg-rose-600 text-white hover:bg-rose-500 shadow-sm shadow-rose-600/25'
                                  : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90'
                            }`}
                          >
                            {isCurrent
                              ? 'Active'
                              : busySku === plan.sku
                                ? 'Opening QR...'
                                : 'Pay with UPI'}
                          </motion.button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              {/* Gemini 4 Live Voice Add-On Packs */}
              <div
                data-testid="voice-packs-section"
                className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-rose-500" />
                    <h3 className="text-sm font-display font-semibold">
                      Gemini 4 Live Voice Add-On Packs
                    </h3>
                  </div>
                  {voicePackSeconds > 0 && (
                    <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      Balance: {Math.floor(voicePackSeconds / 60)}m {voicePackSeconds % 60}s
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {VOICE_PACK_CARDS.map((pack) => {
                    const localized = resolveRegionalPrice(pack.sku, pack.priceInr, region);
                    return (
                      <motion.button
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.96 }}
                        key={pack.sku}
                        type="button"
                        data-testid={`voice-pack-${pack.sku}`}
                        disabled={busySku !== null}
                        onClick={() => void handleChooseVoicePack(pack.sku)}
                        className="relative overflow-hidden p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-gradient-to-b from-zinc-50 to-white dark:from-[#202026] dark:to-[#18181c] hover:border-rose-500/50 text-left transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {pack.minutes} Mins
                        </div>
                        <div className="text-base font-display font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                          {localized.formatted}
                        </div>
                        <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1">
                          {busySku === pack.sku ? 'Opening...' : 'Never expires'}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              {/* Viral Referral Hook (1 Friend = 3 Days Free Founding Crush) */}
              <div className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-rose-500" />
                    <h3 className="text-sm font-display font-semibold">
                      Invite 1 Friend = 3 Days Free Crush
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="text-xs font-mono font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedCode ? 'Copied!' : referralCode}</span>
                  </button>
                </div>

                {onClaimReferral && (
                  <form onSubmit={(e) => void handleReferralSubmit(e)} className="flex gap-2">
                    <input
                      type="text"
                      value={referralInput}
                      onChange={(e) => setReferralInput(e.target.value)}
                      placeholder="Enter friend's referral code (e.g. ISH001...)"
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-zinc-100 dark:bg-[#141418] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] px-3.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                    >
                      Claim
                    </button>
                  </form>
                )}
                {referralStatus && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">{referralStatus}</p>
                )}
              </div>

              {/* VIP Weekly Love Diary */}
              {onGenerateVipDiary && (
                <div className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <BookHeart className="w-4 h-4 text-rose-500 shrink-0" />
                        <h3 className="text-sm font-display font-semibold">
                          VIP Weekly Love Diary
                        </h3>
                      </div>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Personal handwritten memory recap · Included in Founding Soulmate &amp; Forever VIP
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!canUseVipDiary || diaryBusy}
                      data-testid="generate-vip-diary-btn"
                      onClick={() => void handleOpenDiary()}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                        canUseVipDiary
                          ? 'bg-rose-600 hover:bg-rose-500 text-white'
                          : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                      }`}
                    >
                      {diaryBusy ? 'Writing...' : canUseVipDiary ? 'Read Diary' : 'VIP Only'}
                    </button>
                  </div>
                  {diaryText && (
                    <div
                      data-testid="vip-diary-output"
                      className="p-3.5 rounded-2xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-800/60 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap"
                    >
                      {diaryText}
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
