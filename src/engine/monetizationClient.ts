import type {
  FinOpsPlanSku,
  PhasePolicySnapshot,
  RegionCode,
  VirtualGiftSku,
  VoicePackSku,
} from './finopsConfig';
import type { LanguagePref } from '../types';
import { apiUrl } from '../lib/apiBase';
import { getAuthHeaders } from '../lib/authHeaders';

export interface ServerGiftMemoryItem {
  id: string;
  giftSku: VirtualGiftSku;
  giftName: string;
  priceInr: number;
  receivedAt: number;
  lastRecalledAt: number | null;
  recallCount: number;
}

export interface MonetizationStateSnapshot {
  user: {
    userId: string;
    userSerialNo: number;
    isFoundingUser: boolean;
    displayName: string;
    regionCode: RegionCode;
    languagePref: LanguagePref;
    planSku: FinOpsPlanSku;
    planExpiresAt: number | null;
    voicePackSeconds: number;
    welcomeRoseAvailable: boolean;
    welcomeRoseClaimedAt: number | null;
    referralCode: string;
    referredByUserId: string | null;
    createdAt: number;
  };
  usage: {
    usageDate: string;
    msgsSent: number;
    bonusMsgsUnlocked: number;
    freeLiveCallsUsed: number;
    bonusLiveSecondsUnlocked: number;
    liveSecondsUsed: number;
    chatAdsWatched: number;
    callAdsWatched: number;
    interstitialsShown: number;
    lastGiftHintMsgNo: number;
  };
  policy: PhasePolicySnapshot;
  globalCounters: {
    dailyFreeLiveCalls: number;
    globalFreeLiveCallCap: number;
    nemotronVipReqs: number;
    nemotronVipCap: number;
  };
  quota: {
    isUnlimited: boolean;
    totalMsgLimit: number;
    msgsSentToday: number;
    remainingDailyMsgs: number;
    msgExhausted: boolean;
    splitSession?: {
      enabled: boolean;
      daytimeLimit: number;
      nightBonus: number;
      nightUnlockHourLocal: number;
      nightUnlocked: boolean;
    };
    availableCallSeconds: number;
    callAccessMode: 'unlimited' | 'paid_plan' | 'voice_pack' | 'ad_unlocked' | 'free_31s' | 'locked';
    freeCallReason: string;
    hardFreeCallLimitSec: number;
    softCallWarningSec: number;
    chatAdsWatched: number;
    chatAdsRequired: number;
    chatAdBonusMsgs: number;
    callAdsWatched: number;
    callAdsRequired: number;
    callAdBonusSec: number;
    shouldShowSoftInterstitial: boolean;
  };
  giftMemories: ServerGiftMemoryItem[];
  region: RegionCode;
}

const REGION_STORAGE_KEY = 'ishita_region_code_v1';
const VALID_REGIONS = new Set<RegionCode>(['IN', 'BT', 'NP', 'BD', 'PK']);

export function loadSavedRegionCode(): RegionCode {
  try {
    const raw = localStorage.getItem(REGION_STORAGE_KEY);
    if (raw && VALID_REGIONS.has(raw as RegionCode)) {
      return raw as RegionCode;
    }
  } catch {
    // ignore storage errors
  }
  return 'IN';
}

export function saveRegionCode(region: RegionCode): void {
  try {
    localStorage.setItem(REGION_STORAGE_KEY, region);
  } catch {
    // ignore storage errors
  }
}

export async function fetchMonetizationState(params: {
  userId: string;
  region?: RegionCode;
  displayName?: string;
  languagePref?: LanguagePref;
  isSuperAdmin?: boolean;
}): Promise<{ state: MonetizationStateSnapshot } | null> {
  try {
    const qs = new URLSearchParams({
      userId: params.userId,
      region: params.region || 'IN',
      localHour: String(new Date().getHours()),
      ...(params.displayName ? { displayName: params.displayName } : {}),
      ...(params.languagePref ? { language: params.languagePref } : {}),
      ...(params.isSuperAdmin ? { isSuperAdmin: '1' } : {}),
    });
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl(`/api/monetization/state?${qs.toString()}`), {
      headers: authHeaders,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<MonetizationStateSnapshot> & {
      ok?: boolean;
      state?: MonetizationStateSnapshot;
    };
    const snapshot = data.state || (data.user && data.quota ? (data as MonetizationStateSnapshot) : null);
    if (!snapshot) return null;
    return { state: snapshot };
  } catch {
    return null;
  }
}

export async function verifyPlayPurchaseOnServer(params: {
  userId: string;
  productType: 'subscription' | 'voice_pack' | 'gift';
  sku: FinOpsPlanSku | VoicePackSku | VirtualGiftSku;
  regionCode: RegionCode;
  purchaseToken?: string;
  useWelcomeRose?: boolean;
  isSuperAdmin?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  snapshot?: MonetizationStateSnapshot;
  grantedDescription?: string;
  giftMemory?: ServerGiftMemoryItem;
}> {
  const token =
    params.purchaseToken ||
    `gp_${params.productType}_${params.sku}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/billing/verify-play'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        userId: params.userId,
        productType: params.productType,
        sku: params.sku,
        region: params.regionCode,
        regionCode: params.regionCode,
        purchaseToken: token,
        useWelcomeRose: Boolean(params.useWelcomeRose),
        isSuperAdmin: Boolean(params.isSuperAdmin),
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      snapshot?: MonetizationStateSnapshot;
      grantedDescription?: string;
      giftMemory?: ServerGiftMemoryItem;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Verification failed' };
    }
    return {
      ok: true,
      snapshot: data.snapshot,
      grantedDescription: data.grantedDescription,
      giftMemory: data.giftMemory,
    };
  } catch {
    return { ok: false, error: 'Network error while verifying purchase' };
  }
}

export async function issueRewardedAdSession(params: {
  userId: string;
  rewardType: 'chat_msg_ad' | 'live_call_ad';
}): Promise<{
  transactionId: string;
  adUnitId: string;
  signature: string;
  rewardType: 'chat_msg_ad' | 'live_call_ad';
} | null> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/ads/session'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      transactionId?: string;
      adUnitId?: string;
      signature?: string;
      rewardType?: 'chat_msg_ad' | 'live_call_ad';
    };
    if (!data.ok || !data.transactionId || !data.signature) return null;
    return {
      transactionId: data.transactionId,
      adUnitId: data.adUnitId || 'ca-app-pub-ishita/rewarded',
      signature: data.signature,
      rewardType: data.rewardType || params.rewardType,
    };
  } catch {
    return null;
  }
}

export async function submitAdMobSsvReward(params: {
  userId: string;
  transactionId: string;
  rewardType: 'chat_msg_ad' | 'live_call_ad';
  adUnitId: string;
  signature: string;
  isSuperAdmin?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  unlockedNow?: boolean;
  grantedAmount?: number;
  progress?: number;
  required?: number;
  snapshot?: MonetizationStateSnapshot;
}> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/ads/admob-ssv'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      rewardUnlocked?: boolean;
      unlockedNow?: boolean;
      grantedAmount?: number;
      progress?: number;
      required?: number;
      snapshot?: MonetizationStateSnapshot;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'SSV verification failed' };
    }
    return {
      ok: true,
      unlockedNow: Boolean(data.rewardUnlocked ?? data.unlockedNow),
      grantedAmount: data.grantedAmount,
      progress: data.progress,
      required: data.required,
      snapshot: data.snapshot,
    };
  } catch {
    return { ok: false, error: 'Network error during ad verification' };
  }
}

export async function claimReferralOnServer(params: {
  referredUserId: string;
  referralCode: string;
}): Promise<{
  ok: boolean;
  error?: string;
  rewardDays?: number;
  snapshot?: MonetizationStateSnapshot;
}> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/monetization/referral'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        userId: params.referredUserId,
        referredUserId: params.referredUserId,
        referralCode: params.referralCode,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      rewardDays?: number;
      snapshot?: MonetizationStateSnapshot;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Could not claim referral code' };
    }
    return {
      ok: true,
      rewardDays: data.rewardDays,
      snapshot: data.snapshot,
    };
  } catch {
    return { ok: false, error: 'Network error while claiming referral' };
  }
}

export async function generateVipLoveDiary(params: {
  userId: string;
  personaName: string;
  userName: string;
  language: LanguagePref;
  memories: string[];
  isSuperAdmin?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  diary?: string;
  provider?: string;
  model?: string;
}> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/vip-diary'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      letter?: string;
      diary?: string;
      provider?: string;
      model?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'VIP Love Diary requires Forever VIP or Founding Soulmate' };
    }
    return {
      ok: true,
      diary: data.letter || data.diary,
      provider: data.provider,
      model: data.model,
    };
  } catch {
    return { ok: false, error: 'Network error while generating diary' };
  }
}

export type PayZapiProductType = 'subscription' | 'voice_pack' | 'gift' | 'coins' | 'paid_photo';

export interface PayZapiCheckoutOrder {
  clientOrderId: string;
  payzapiOrderId: string;
  userId: string;
  productType: PayZapiProductType;
  sku: string;
  itemName: string;
  baseAmountInr: number;
  payableAmountInr: number;
  regionCode: RegionCode;
  paymentProvider: 'fampay' | 'paytm' | 'bharatpe';
  status: 'pending' | 'completed' | 'expired' | 'failed';
  qrDataUrl: string | null;
  upiLink: string | null;
  checkoutUrl: string | null;
  utr: string | null;
  grantedCoins: number;
  grantedDescription: string | null;
  unlockedPhotoUrl?: string | null;
  createdAt: number;
  expiresAt: number;
  completedAt: number | null;
}

export async function createPayZapiUpiOrder(params: {
  userId: string;
  productType: PayZapiProductType;
  sku: string;
  region: RegionCode;
  customerName?: string;
  customerEmail?: string;
}): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  order?: PayZapiCheckoutOrder;
}> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/payments/payzapi/create-order'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      code?: string;
      error?: string;
      order?: PayZapiCheckoutOrder;
    };
    if (!res.ok || !data.ok || !data.order) {
      return {
        ok: false,
        code: data.code,
        error: data.error || 'Could not start PayZapi UPI payment.',
      };
    }
    return { ok: true, order: data.order };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Network error contacting PayZapi server.' };
  }
}

export async function pollPayZapiOrderStatus(params: {
  orderId: string;
  userId: string;
}): Promise<{
  ok: boolean;
  error?: string;
  order?: PayZapiCheckoutOrder;
  snapshot?: MonetizationStateSnapshot;
}> {
  try {
    const authHeaders = await getAuthHeaders();
    const qs = new URLSearchParams({ userId: params.userId });
    const res = await fetch(
      apiUrl(`/api/payments/payzapi/status/${encodeURIComponent(params.orderId)}?${qs.toString()}`),
      { headers: authHeaders },
    );
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      order?: PayZapiCheckoutOrder;
      snapshot?: MonetizationStateSnapshot;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Could not verify payment status.' };
    }
    return { ok: true, order: data.order, snapshot: data.snapshot };
  } catch {
    return { ok: false, error: 'Network error while checking UPI status.' };
  }
}

export async function issueOfflineLicenseOnServer(params: {
  userId: string;
  deviceAndroidId: string;
  modelId?: string;
  isSuperAdmin?: boolean;
}): Promise<{
  ok: boolean;
  error?: string;
  jwt?: string;
  publicKeyPem?: string;
  claims?: {
    jti: string;
    user_id: string;
    device_android_id: string;
    plan_sku: 'offline_saver_2m' | 'offline_monthly' | 'offline_voice_pro';
    plan_expiry_utc: number;
    offline_grace_until: number;
    issued_at_utc: number;
  };
}> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/offline/license/issue'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Offline AI plan required to issue signed license.' };
    }
    return data;
  } catch {
    return { ok: false, error: 'Network error contacting Offline License server.' };
  }
}

export async function fetchPaidPhotoCatalog(userId: string): Promise<
  Array<{
    id: string;
    title: string;
    caption: string;
    priceInr: number;
    unlocked: boolean;
    imageUrl: string | null;
  }>
> {
  try {
    const authHeaders = await getAuthHeaders();
    const qs = new URLSearchParams({ userId: userId || 'anon' });
    const res = await fetch(apiUrl(`/api/photos/catalog?${qs.toString()}`), {
      headers: authHeaders,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      ok?: boolean;
      photos?: Array<{
        id: string;
        title: string;
        caption: string;
        priceInr: number;
        unlocked: boolean;
        imageUrl: string | null;
      }>;
    };
    return Array.isArray(data.photos) ? data.photos : [];
  } catch {
    return [];
  }
}

export async function upsertAdminPaidPhoto(photo: {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  priceInr: number;
  active: boolean;
  createdAt: number;
}): Promise<boolean> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/admin/photos'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(photo),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteAdminPaidPhoto(photoId: string): Promise<boolean> {
  try {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(apiUrl(`/api/admin/photos/${encodeURIComponent(photoId)}`), {
      method: 'DELETE',
      headers: authHeaders,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchUnlockedPhotoUrl(
  photoId: string,
  userId: string,
): Promise<string | null> {
  try {
    const authHeaders = await getAuthHeaders();
    const qs = new URLSearchParams({ userId: userId || 'anon' });
    const res = await fetch(
      apiUrl(`/api/photos/${encodeURIComponent(photoId)}/url?${qs.toString()}`),
      { headers: authHeaders },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; imageUrl?: string };
    return data.ok && typeof data.imageUrl === 'string' ? data.imageUrl : null;
  } catch {
    return null;
  }
}


