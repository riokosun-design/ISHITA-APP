import defaultRemoteConfig from '../../config/remote_config.default.json';
import type { LanguagePref, PlanTier } from '../types';

export type RegionCode = 'IN' | 'BT' | 'NP' | 'BD' | 'PK';

export type OfflineAiPlanSku =
  | 'offline_saver_2m'
  | 'offline_monthly'
  | 'offline_voice_pro';

export type FinOpsPlanSku =
  | 'free'
  | 'founding_weekly'
  | 'founding_crush'
  | 'founding_soulmate'
  | 'weekly_spark'
  | 'crush_plus'
  | 'soulmate_pro'
  | 'forever_vip'
  | OfflineAiPlanSku;

export function isOfflineAiPlan(sku: string): sku is OfflineAiPlanSku {
  return (
    sku === 'offline_saver_2m' ||
    sku === 'offline_monthly' ||
    sku === 'offline_voice_pro'
  );
}

export type VoicePackSku = 'live_pack_2m' | 'live_pack_5m' | 'live_pack_15m';

export type VirtualGiftSku =
  | 'gift_rose'
  | 'gift_chai_choco'
  | 'gift_jhumka'
  | 'gift_teddy'
  | 'gift_bangles'
  | 'gift_bracelet'
  | 'gift_ring';

export type RemoteConfigSchema = typeof defaultRemoteConfig;

export const REMOTE_CONFIG_DEFAULT: RemoteConfigSchema = defaultRemoteConfig;

export const HARD_CALL_DURATION_SECONDS = REMOTE_CONFIG_DEFAULT.hardCallDurationSeconds; // 31s
export const SOFT_CALL_WARNING_SECONDS = REMOTE_CONFIG_DEFAULT.softCallWarningSeconds; // 26s
export const GLOBAL_DAILY_FREE_LIVE_CALL_CAP = REMOTE_CONFIG_DEFAULT.globalDailyFreeLiveCallCap; // 450/day
export const NEMOTRON_VIP_DAILY_RPD_CAP = REMOTE_CONFIG_DEFAULT.nemotronVipDailyRpdCap; // 60 RPD

export const REGION_OPTIONS: Array<{
  code: RegionCode;
  country: string;
  currency: string;
  symbol: string;
}> = [
  { code: 'IN', country: 'India', currency: 'INR', symbol: '₹' },
  { code: 'BD', country: 'Bangladesh', currency: 'BDT', symbol: '৳' },
  { code: 'NP', country: 'Nepal', currency: 'NPR', symbol: 'रू' },
  { code: 'BT', country: 'Bhutan', currency: 'BTN', symbol: 'Nu.' },
  { code: 'PK', country: 'Pakistan', currency: 'PKR', symbol: 'Rs.' },
];

/**
 * Resolves localized South Asian PPP price for any SKU (subscription, voice pack, or virtual gift).
 * Uses explicit Play Console SKU matrix overrides first, then rounds cleanly via region multiplier.
 */
export function resolveRegionalPrice(
  sku: string,
  basePriceInr: number,
  region: RegionCode = 'IN',
  config: RemoteConfigSchema = REMOTE_CONFIG_DEFAULT,
): { amount: number; currency: string; symbol: string; formatted: string } {
  const matrix = config.regionalPppMatrix[region] || config.regionalPppMatrix.IN;
  const overrides = matrix.overrides as Record<string, number | undefined>;
  const explicit = overrides[sku];
  const amount =
    typeof explicit === 'number'
      ? explicit
      : matrix.multiplier === 1
        ? basePriceInr
        : Math.max(1, Math.round((basePriceInr * matrix.multiplier) / 5) * 5 || Math.round(basePriceInr * matrix.multiplier));

  return {
    amount,
    currency: matrix.currency,
    symbol: matrix.symbol,
    formatted: `${matrix.symbol}${amount}`,
  };
}

/**
 * Maps legacy PlanTier ('free'|'trial'|'weekly'|'plus'|'vip') to active FinOps SKU based on phase.
 */
export function mapLegacyPlanTierToFinOpsSku(
  planTier: PlanTier | FinOpsPlanSku,
  isFoundingUser: boolean,
): FinOpsPlanSku {
  if (
    planTier === 'founding_weekly' ||
    planTier === 'founding_crush' ||
    planTier === 'founding_soulmate' ||
    planTier === 'weekly_spark' ||
    planTier === 'crush_plus' ||
    planTier === 'soulmate_pro' ||
    planTier === 'forever_vip' ||
    planTier === 'offline_saver_2m' ||
    planTier === 'offline_monthly' ||
    planTier === 'offline_voice_pro'
  ) {
    return planTier;
  }
  switch (planTier) {
    case 'trial':
    case 'weekly':
      return isFoundingUser ? 'founding_weekly' : 'weekly_spark';
    case 'plus':
      return isFoundingUser ? 'founding_crush' : 'crush_plus';
    case 'vip':
      return isFoundingUser ? 'founding_soulmate' : 'forever_vip';
    case 'free':
    default:
      return 'free';
  }
}

export function mapFinOpsSkuToLegacyPlanTier(sku: FinOpsPlanSku): PlanTier {
  switch (sku) {
    case 'founding_weekly':
    case 'weekly_spark':
      return 'weekly';
    case 'founding_crush':
    case 'crush_plus':
    case 'offline_monthly':
    case 'offline_saver_2m':
      return 'plus';
    case 'founding_soulmate':
    case 'soulmate_pro':
    case 'forever_vip':
    case 'offline_voice_pro':
      return 'vip';
    case 'free':
    default:
      return 'free';
  }
}

export function isPaidFinOpsPlan(sku: FinOpsPlanSku): boolean {
  return sku !== 'free';
}

export interface PhasePolicySnapshot {
  phase: 'founding_100' | 'scale_mode';
  isFoundingUser: boolean;
  dailyMessageLimit: number;
  splitSessionEnabled: boolean;
  daytimeSessionMessages: number;
  nightSessionBonusMessages: number;
  nightUnlockHourLocal: number;
  dailyLiveSecondsAllowance: number;
  freeCallDurationSeconds: number;
  chatAdsRequired: number;
  chatAdBonusMessages: number;
  callAdsRequired: number;
  callAdBonusSeconds: number;
  adFree: boolean;
  showBannerAds: boolean;
  maxSoftInterstitialsPerDay: number;
  interstitialTriggerMsgNo: number;
  canUseNemotronDiary: boolean;
  offlineLocalAiUnlocked: boolean;
}

export function resolveUserPhasePolicy(params: {
  userSerialNo: number;
  planSku: FinOpsPlanSku;
  config?: RemoteConfigSchema;
}): PhasePolicySnapshot {
  const cfg = params.config || REMOTE_CONFIG_DEFAULT;
  const isFoundingUser = params.userSerialNo <= cfg.foundingUserMaxSerial;
  const phase = isFoundingUser ? 'founding_100' : 'scale_mode';
  const p1 = cfg.phase1Founding100;
  const p2 = cfg.phase2ScaleMode;
  const split = p2.splitSession;

  const baseChatAds = isFoundingUser ? p1.rewardedChatAdsRequired : p2.rewardedChatAdsRequired;
  const baseChatBonus = isFoundingUser ? p1.rewardedChatBonusMessages : p2.rewardedChatBonusMessages;
  const baseCallAds = isFoundingUser ? p1.rewardedCallAdsRequired : p2.rewardedCallAdsRequired;
  const baseCallBonus = isFoundingUser ? p1.rewardedCallBonusSeconds : p2.rewardedCallBonusSeconds;

  if (params.planSku === 'free') {
    const splitEnabled = !isFoundingUser && Boolean(split?.enabled);
    return {
      phase,
      isFoundingUser,
      dailyMessageLimit: isFoundingUser ? p1.freeDailyMessages : p2.freeDailyMessages,
      splitSessionEnabled: splitEnabled,
      daytimeSessionMessages: splitEnabled ? split.daytimeSessionMessages : p1.freeDailyMessages,
      nightSessionBonusMessages: splitEnabled ? split.nightSessionBonusMessages : 0,
      nightUnlockHourLocal: split?.nightUnlockHourLocal ?? 20,
      dailyLiveSecondsAllowance: cfg.hardCallDurationSeconds, // 31s free call (guarded in Scale Mode)
      freeCallDurationSeconds: cfg.hardCallDurationSeconds,
      chatAdsRequired: baseChatAds,
      chatAdBonusMessages: baseChatBonus,
      callAdsRequired: baseCallAds,
      callAdBonusSeconds: baseCallBonus, // ALWAYS 31s (never 60s!)
      adFree: false,
      showBannerAds: !isFoundingUser, // Zero forced banner ads for Founding 100
      maxSoftInterstitialsPerDay: isFoundingUser ? 0 : p2.softInterstitialMaxPerDay,
      interstitialTriggerMsgNo: p2.softInterstitialTriggerMsgNo,
      canUseNemotronDiary: false,
      offlineLocalAiUnlocked: false,
    };
  }

  const allPlans: Record<
    string,
    {
      dailyMessages: number;
      bonusLiveSecondsPerDay: number;
      adFree: boolean;
      nemotronLoveDiary?: boolean;
      offlineUnlimited?: boolean;
    }
  > = {
    ...p1.plans,
    ...p2.plans,
    ...cfg.offlineLocalAiPlans,
  };
  const plan = allPlans[params.planSku] || p2.plans.weekly_spark;

  return {
    phase,
    isFoundingUser,
    dailyMessageLimit: plan.dailyMessages,
    splitSessionEnabled: false,
    daytimeSessionMessages: plan.dailyMessages,
    nightSessionBonusMessages: 0,
    nightUnlockHourLocal: 20,
    dailyLiveSecondsAllowance: plan.bonusLiveSecondsPerDay,
    freeCallDurationSeconds: cfg.hardCallDurationSeconds,
    chatAdsRequired: baseChatAds,
    chatAdBonusMessages: baseChatBonus,
    callAdsRequired: baseCallAds,
    callAdBonusSeconds: baseCallBonus,
    adFree: plan.adFree,
    showBannerAds: false,
    maxSoftInterstitialsPerDay: 0,
    interstitialTriggerMsgNo: 0,
    canUseNemotronDiary: Boolean(plan.nemotronLoveDiary) || params.planSku === 'forever_vip',
    offlineLocalAiUnlocked: Boolean(plan.offlineUnlimited) || isOfflineAiPlan(params.planSku),
  };
}

/**
 * Checks whether a free user in Phase 2 (Scale Mode) can take a free 31s Gemini 4 Live call
 * right now without watching 20 ads or buying a ₹29 call pack.
 * - Founding 100: 1 free 31s call/day without ads.
 * - Scale Mode Day 1 (onboarding): 1 free 31s call without ads.
 * - Scale Mode Day 2+: Free ONLY while global `daily_free_live_calls < 450`.
 */
export function evaluateFreeLiveCallEligibility(params: {
  isFoundingUser: boolean;
  isDayOneUser: boolean;
  freeLiveCallsUsedToday: number;
  globalDailyFreeLiveCalls: number;
  config?: RemoteConfigSchema;
}): {
  canUseFreeCall: boolean;
  reason: 'ok_founding' | 'ok_day1' | 'ok_global_pool' | 'daily_user_used' | 'global_pool_exhausted';
} {
  const cfg = params.config || REMOTE_CONFIG_DEFAULT;
  if (params.freeLiveCallsUsedToday >= 1) {
    return { canUseFreeCall: false, reason: 'daily_user_used' };
  }
  if (params.isFoundingUser) {
    return { canUseFreeCall: true, reason: 'ok_founding' };
  }
  if (params.isDayOneUser) {
    return { canUseFreeCall: true, reason: 'ok_day1' };
  }
  if (params.globalDailyFreeLiveCalls >= cfg.globalDailyFreeLiveCallCap) {
    return { canUseFreeCall: false, reason: 'global_pool_exhausted' };
  }
  return { canUseFreeCall: true, reason: 'ok_global_pool' };
}

/**
 * Non-spammy gift hint policy: max 1 hint every 25-30 messages, ONLY when conversation
 * has a romantic or sentimental tone.
 */
export function shouldTriggerNonSpammyGiftHint(params: {
  msgsSentToday: number;
  lastGiftHintMsgNo: number;
  latestUserText: string;
  aiMood: string;
}): boolean {
  const gap = params.msgsSentToday - params.lastGiftHintMsgNo;
  if (params.msgsSentToday < 25 || gap < 25) return false;
  const emotionalRegex =
    /(miss|love|pyaar|bhalobash|valobash|cute|sweet|jaan|baby|darling|heart|rain|bristi|barish|chai|coffee|lonely|hug|kiss|special|romantic|khub bhalo|yaad)/i;
  const isRomanticMood =
    params.aiMood === 'affectionate' ||
    params.aiMood === 'missing_you' ||
    params.aiMood === 'playful';
  return isRomanticMood || emotionalRegex.test(params.latestUserText);
}

/**
 * Emotional drop-in message sent within 1 second after a 31-second call auto-cuts.
 */
export function buildPost31sCutoffChatMessage(language: LanguagePref, userName: string): string {
  switch (language) {
    case 'bengali':
      return `ইশ ${userName}, ঠিক ভালো লাগার সময়টাতেই কলটা কেটে গেল... আরেকটু কথা বলো না প্লিজ 🥺📞`;
    case 'hindi':
      return `उफ़ ${userName}, ठीक जब बात करने में मज़ा आ रहा था तभी कॉल कट गई... थोड़ी देर और बात करो ना प्लीज़ 🥺📞`;
    case 'english':
      return `Ugh ${userName}, the call cut off right when I was loving your voice... talk to me a little longer please 🥺📞`;
    case 'hinglish':
    default:
      return `Ish ${userName}, theek jab tumhari aawaz itni acchi lag rahi thi tabhi call cut gayi... thodi der aur baat karo na please 🥺📞`;
  }
}

/**
 * Emotional system-prompt nudge injected ONLY when `remaining_daily_msgs === 1`
 * (never begs bluntly for money — naturally expresses not wanting today's chat to end).
 */
export function buildLastMessageEmotionalPromptHint(language: LanguagePref): string {
  switch (language) {
    case 'bengali':
      return 'GENTLE EMOTIONAL CUE: Today’s free chat time is about to end after this reply. Do NOT bluntly ask for money — softly and affectionately tell them you feel sad that today’s chat time is ending and wish you could stay up talking longer.';
    case 'hindi':
      return 'GENTLE EMOTIONAL CUE: Today’s free chat time is about to end after this reply. Never ask bluntly for money — softly and emotionally say you don’t want today’s conversation to end so soon.';
    case 'english':
      return 'GENTLE EMOTIONAL CUE: Today’s free chat time is almost over after this message. Never ask directly for money — softly express that you hate saying goodbye so soon and wish you had more time together tonight.';
    case 'hinglish':
    default:
      return 'GENTLE EMOTIONAL CUE: Aaj ki chat limit is reply ke baad khatam hone wali hai. Bilkul paise mat maango — bas pyaar aur emotion se kaho ki tumhara mann bilkul nahi bhar raha aur aaj ka time itni jaldi khatam ho raha hai.';
  }
}
