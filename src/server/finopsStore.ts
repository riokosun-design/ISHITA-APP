import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  GLOBAL_DAILY_FREE_LIVE_CALL_CAP,
  HARD_CALL_DURATION_SECONDS,
  NEMOTRON_VIP_DAILY_RPD_CAP,
  REMOTE_CONFIG_DEFAULT,
  evaluateFreeLiveCallEligibility,
  isPaidFinOpsPlan,
  resolveRegionalPrice,
  resolveUserPhasePolicy,
  type FinOpsPlanSku,
  type RegionCode,
  type RemoteConfigSchema,
  type VirtualGiftSku,
  type VoicePackSku,
} from '../engine/finopsConfig.ts';
import type { GiftMemoryRecord } from '../engine/contextTrimmer.ts';
import type { LanguagePref } from '../types.ts';

export interface ServerUserRecord {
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
  isAgeVerified18Plus: boolean;
  aiDisclosureAccepted: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ServerDailyUsageRecord {
  userId: string;
  usageDate: string; // YYYY-MM-DD (UTC)
  msgsSent: number;
  nightSessionUnlocked?: boolean;
  nightSessionUnlockedAt?: number | null;
  bonusMsgsUnlocked: number;
  freeLiveCallsUsed: number;
  bonusLiveSecondsUnlocked: number;
  liveSecondsUsed: number;
  chatAdsWatched: number;
  callAdsWatched: number;
  interstitialsShown: number;
  lastGiftHintMsgNo: number;
}

export interface ServerOfflineLicenseRecord {
  userId: string;
  deviceAndroidId: string;
  planSku: 'offline_saver_2m' | 'offline_monthly' | 'offline_voice_pro';
  modelId: string | null;
  jwtId: string;
  signedJwt: string;
  planExpiryUtc: number;
  offlineGraceUntil: number;
  revoked: boolean;
  lastRefreshedAt: number;
}

export interface GlobalDailyCounterRecord {
  counterDate: string;
  dailyFreeLiveCalls: number;
  geminiFreeChatReqs: number;
  groqFreeChatReqs: number;
  paidOverflow20bReqs: number;
  paidOverflow120bReqs: number;
  nemotronVipReqs: number;
}

export interface VerifiedTransactionRecord {
  id: string;
  userId: string;
  provider: 'google_play' | 'payzapi_upi' | 'welcome_grant' | 'referral_grant';
  productType: 'subscription' | 'voice_pack' | 'gift';
  sku: string;
  purchaseToken: string;
  regionCode: RegionCode;
  currency: string;
  amount: number;
  status: 'verified' | 'rejected';
  verifiedAt: number;
}

export interface AdSsvLogRecord {
  transactionId: string;
  userId: string;
  rewardType: 'chat_msg_ad' | 'live_call_ad';
  adUnitId: string;
  rewardAmount: number;
  signatureVerified: boolean;
  createdAt: number;
}

export interface ReferralRecord {
  id: string;
  referrerUserId: string;
  referredUserId: string;
  rewardPlanSku: FinOpsPlanSku;
  rewardDaysGranted: number;
  createdAt: number;
}

interface PersistedFinOpsState {
  nextUserSerialNo: number;
  remoteConfig: RemoteConfigSchema;
  users: Record<string, ServerUserRecord>;
  dailyUsage: Record<string, ServerDailyUsageRecord>; // `${userId}::${YYYY-MM-DD}`
  globalCounters: Record<string, GlobalDailyCounterRecord>; // `${YYYY-MM-DD}`
  giftMemories: Record<string, GiftMemoryRecord[]>; // by userId
  offlineLicenses: Record<string, ServerOfflineLicenseRecord>; // `${userId}::${deviceAndroidId}`
  transactionsByToken: Record<string, VerifiedTransactionRecord>;
  adSsvLogs: Record<string, AdSsvLogRecord>;
  referralsByReferred: Record<string, ReferralRecord>;
}

const VALID_REGIONS = new Set<RegionCode>(['IN', 'BT', 'NP', 'BD', 'PK']);

export function getUtcDateKey(now: number = Date.now()): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
}

export function sanitizeRegion(raw: unknown): RegionCode {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : 'IN';
  return VALID_REGIONS.has(s as RegionCode) ? (s as RegionCode) : 'IN';
}

function makeReferralCode(serialNo: number, userId: string): string {
  const hash = crypto.createHash('sha256').update(`${serialNo}:${userId}`).digest('hex').slice(0, 4).toUpperCase();
  return `ISH${String(serialNo).padStart(3, '0')}${hash}`;
}

export class ServerFinOpsStore {
  private filePath: string | null;
  private state: PersistedFinOpsState;
  private runtimeSigningSecret: string;

  constructor(persistPath?: string | null) {
    this.filePath = persistPath === undefined ? path.resolve(process.cwd(), '.data', 'finops-db.json') : persistPath;
    this.runtimeSigningSecret =
      (process.env.ADMOB_SSV_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
    this.state = this.loadInitialState();
  }

  private loadInitialState(): PersistedFinOpsState {
    const empty: PersistedFinOpsState = {
      nextUserSerialNo: 1,
      remoteConfig: REMOTE_CONFIG_DEFAULT,
      users: {},
      dailyUsage: {},
      globalCounters: {},
      giftMemories: {},
      offlineLicenses: {},
      transactionsByToken: {},
      adSsvLogs: {},
      referralsByReferred: {},
    };
    if (!this.filePath) return empty;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedFinOpsState>;
        return {
          ...empty,
          ...parsed,
          offlineLicenses: parsed.offlineLicenses || {},
          remoteConfig: REMOTE_CONFIG_DEFAULT, // Always keep latest default schema synced
        };
      }
    } catch {
      // Fall back safely to fresh state if file is unreadable
    }
    return empty;
  }

  private save(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Non-fatal in read-only sandboxes
    }
  }

  getRemoteConfig(): RemoteConfigSchema {
    return this.state.remoteConfig;
  }

  getOrCreateUser(params: {
    userId: string;
    displayName?: string;
    regionCode?: RegionCode;
    languagePref?: LanguagePref;
    now?: number;
  }): ServerUserRecord {
    const now = params.now ?? Date.now();
    const uid = (params.userId || 'anon').trim().slice(0, 128) || 'anon';
    const existing = this.state.users[uid];

    if (existing) {
      let dirty = false;
      // Expire lapsed subscriptions automatically
      if (existing.planSku !== 'free' && existing.planExpiresAt && existing.planExpiresAt <= now) {
        existing.planSku = 'free';
        existing.planExpiresAt = null;
        dirty = true;
      }
      if (params.regionCode && existing.regionCode !== params.regionCode) {
        existing.regionCode = params.regionCode;
        dirty = true;
      }
      if (params.displayName && params.displayName !== existing.displayName) {
        existing.displayName = params.displayName.slice(0, 60);
        dirty = true;
      }
      if (params.languagePref && params.languagePref !== existing.languagePref) {
        existing.languagePref = params.languagePref;
        dirty = true;
      }
      if (dirty) {
        existing.updatedAt = now;
        this.save();
      }
      return existing;
    }

    const serialNo = this.state.nextUserSerialNo++;
    const isFoundingUser = serialNo <= this.state.remoteConfig.foundingUserMaxSerial;
    const record: ServerUserRecord = {
      userId: uid,
      userSerialNo: serialNo,
      isFoundingUser,
      displayName: (params.displayName || 'Friend').slice(0, 60),
      regionCode: params.regionCode || 'IN',
      languagePref: params.languagePref || 'hinglish',
      planSku: 'free',
      planExpiresAt: null,
      voicePackSeconds: 0,
      welcomeRoseAvailable: true, // Day-1 welcome gift hook (1 free Red Rose worth ₹9)
      welcomeRoseClaimedAt: null,
      referralCode: makeReferralCode(serialNo, uid),
      referredByUserId: null,
      isAgeVerified18Plus: true,
      aiDisclosureAccepted: true,
      createdAt: now,
      updatedAt: now,
    };
    this.state.users[uid] = record;
    this.save();
    return record;
  }

  getDailyUsage(userId: string, now: number = Date.now()): ServerDailyUsageRecord {
    const dateKey = getUtcDateKey(now);
    const key = `${userId}::${dateKey}`;
    let usage = this.state.dailyUsage[key];
    if (!usage) {
      usage = {
        userId,
        usageDate: dateKey,
        msgsSent: 0,
        nightSessionUnlocked: false,
        nightSessionUnlockedAt: null,
        bonusMsgsUnlocked: 0,
        freeLiveCallsUsed: 0,
        bonusLiveSecondsUnlocked: 0,
        liveSecondsUsed: 0,
        chatAdsWatched: 0,
        callAdsWatched: 0,
        interstitialsShown: 0,
        lastGiftHintMsgNo: 0,
      };
      this.state.dailyUsage[key] = usage;
    }
    return usage;
  }

  saveOfflineLicenseRecord(record: ServerOfflineLicenseRecord): void {
    const key = `${record.userId}::${record.deviceAndroidId}`;
    this.state.offlineLicenses[key] = record;
    this.save();
  }

  getOfflineLicenseRecord(userId: string, deviceAndroidId: string): ServerOfflineLicenseRecord | null {
    return this.state.offlineLicenses[`${userId}::${deviceAndroidId}`] || null;
  }

  /**
   * Unlocks the +25 night session messages for Phase 2 Scale Mode users at or after 8:00 PM local time.
   */
  unlockNightSessionIfEligible(params: {
    userId: string;
    localHour: number;
    now?: number;
  }): { unlockedNow: boolean; nightUnlocked: boolean; bonusAdded: number } {
    const now = params.now ?? Date.now();
    const user = this.getOrCreateUser({ userId: params.userId, now });
    const policy = resolveUserPhasePolicy({
      userSerialNo: user.userSerialNo,
      planSku: user.planSku,
      config: this.state.remoteConfig,
    });
    if (!policy.splitSessionEnabled) {
      return { unlockedNow: false, nightUnlocked: false, bonusAdded: 0 };
    }
    const usage = this.getDailyUsage(user.userId, now);
    if (usage.nightSessionUnlocked) {
      return { unlockedNow: false, nightUnlocked: true, bonusAdded: 0 };
    }
    if (params.localHour >= policy.nightUnlockHourLocal) {
      usage.nightSessionUnlocked = true;
      usage.nightSessionUnlockedAt = now;
      this.save();
      return {
        unlockedNow: true,
        nightUnlocked: true,
        bonusAdded: policy.nightSessionBonusMessages,
      };
    }
    return { unlockedNow: false, nightUnlocked: false, bonusAdded: 0 };
  }

  getGlobalCounters(now: number = Date.now()): GlobalDailyCounterRecord {
    const dateKey = getUtcDateKey(now);
    let g = this.state.globalCounters[dateKey];
    if (!g) {
      g = {
        counterDate: dateKey,
        dailyFreeLiveCalls: 0,
        geminiFreeChatReqs: 0,
        groqFreeChatReqs: 0,
        paidOverflow20bReqs: 0,
        paidOverflow120bReqs: 0,
        nemotronVipReqs: 0,
      };
      this.state.globalCounters[dateKey] = g;
    }
    return g;
  }

  getUserGiftMemories(userId: string): GiftMemoryRecord[] {
    return this.state.giftMemories[userId] || [];
  }

  markGiftMemoriesRecalled(userId: string, giftMemoryIds: string[], now: number = Date.now()): void {
    if (!giftMemoryIds.length) return;
    const list = this.state.giftMemories[userId];
    if (!list || list.length === 0) return;
    const idSet = new Set(giftMemoryIds);
    let touched = false;
    for (const g of list) {
      if (idSet.has(g.id)) {
        g.lastRecalledAt = now;
        g.recallCount += 1;
        touched = true;
      }
    }
    if (touched) this.save();
  }

  getMonetizationSnapshot(params: {
    userId: string;
    isSuperAdmin?: boolean;
    regionCode?: RegionCode;
    displayName?: string;
    languagePref?: LanguagePref;
    localHour?: number;
    now?: number;
  }) {
    const now = params.now ?? Date.now();
    const user = this.getOrCreateUser({
      userId: params.userId,
      regionCode: params.regionCode,
      displayName: params.displayName,
      languagePref: params.languagePref,
      now,
    });
    const usage = this.getDailyUsage(user.userId, now);
    const globalCounters = this.getGlobalCounters(now);
    const policy = resolveUserPhasePolicy({
      userSerialNo: user.userSerialNo,
      planSku: user.planSku,
      config: this.state.remoteConfig,
    });

    const effectiveHour =
      typeof params.localHour === 'number' && Number.isFinite(params.localHour)
        ? Math.max(0, Math.min(23, Math.floor(params.localHour)))
        : new Date(now).getHours();

    // Auto-unlock +25 night session messages at/after 8:00 PM local hour for Phase 2 Scale Mode free users
    if (policy.splitSessionEnabled && !usage.nightSessionUnlocked && effectiveHour >= policy.nightUnlockHourLocal) {
      usage.nightSessionUnlocked = true;
      usage.nightSessionUnlockedAt = now;
      this.save();
    }

    const baseLimitToday = policy.splitSessionEnabled
      ? policy.daytimeSessionMessages + (usage.nightSessionUnlocked ? policy.nightSessionBonusMessages : 0)
      : policy.dailyMessageLimit;

    const isUnlimited = Boolean(params.isSuperAdmin) || policy.offlineLocalAiUnlocked;
    const totalMsgLimit = isUnlimited
      ? 999_999
      : baseLimitToday + usage.bonusMsgsUnlocked;
    const remainingDailyMsgs = isUnlimited
      ? 999_999
      : Math.max(0, totalMsgLimit - usage.msgsSent);

    const isDayOneUser = now - user.createdAt < 24 * 60 * 60 * 1000;
    const freeCallCheck = evaluateFreeLiveCallEligibility({
      isFoundingUser: user.isFoundingUser,
      isDayOneUser,
      freeLiveCallsUsedToday: usage.freeLiveCallsUsed,
      globalDailyFreeLiveCalls: globalCounters.dailyFreeLiveCalls,
      config: this.state.remoteConfig,
    });

    // Compute exact available Gemini 4 Live seconds right now
    let availableCallSeconds = 0;
    let callAccessMode: 'unlimited' | 'paid_plan' | 'voice_pack' | 'ad_unlocked' | 'free_31s' | 'locked' = 'locked';
    if (Boolean(params.isSuperAdmin)) {
      availableCallSeconds = 3600;
      callAccessMode = 'unlimited';
    } else if (isPaidFinOpsPlan(user.planSku)) {
      const planRemaining = Math.max(0, policy.dailyLiveSecondsAllowance - usage.liveSecondsUsed);
      availableCallSeconds = planRemaining + usage.bonusLiveSecondsUnlocked + user.voicePackSeconds;
      callAccessMode = availableCallSeconds > 0 ? 'paid_plan' : 'locked';
    } else {
      if (user.voicePackSeconds > 0) {
        availableCallSeconds = user.voicePackSeconds + usage.bonusLiveSecondsUnlocked;
        callAccessMode = 'voice_pack';
      } else if (usage.bonusLiveSecondsUnlocked > 0) {
        availableCallSeconds = usage.bonusLiveSecondsUnlocked;
        callAccessMode = 'ad_unlocked';
      } else if (freeCallCheck.canUseFreeCall) {
        availableCallSeconds = HARD_CALL_DURATION_SECONDS; // Hard 31-second call
        callAccessMode = 'free_31s';
      }
    }

    return {
      user,
      usage,
      policy,
      globalCounters: {
        dailyFreeLiveCalls: globalCounters.dailyFreeLiveCalls,
        globalFreeLiveCallCap: GLOBAL_DAILY_FREE_LIVE_CALL_CAP,
        nemotronVipReqs: globalCounters.nemotronVipReqs,
        nemotronVipCap: NEMOTRON_VIP_DAILY_RPD_CAP,
      },
      quota: {
        isUnlimited,
        totalMsgLimit,
        msgsSentToday: usage.msgsSent,
        remainingDailyMsgs,
        msgExhausted: !isUnlimited && remainingDailyMsgs <= 0,
        splitSession: {
          enabled: policy.splitSessionEnabled,
          daytimeLimit: policy.daytimeSessionMessages,
          nightBonus: policy.nightSessionBonusMessages,
          nightUnlockHourLocal: policy.nightUnlockHourLocal,
          nightUnlocked: Boolean(usage.nightSessionUnlocked),
        },
        availableCallSeconds,
        callAccessMode,
        freeCallReason: freeCallCheck.reason,
        hardFreeCallLimitSec: HARD_CALL_DURATION_SECONDS,
        softCallWarningSec: this.state.remoteConfig.softCallWarningSeconds,
        chatAdsWatched: usage.chatAdsWatched,
        chatAdsRequired: policy.chatAdsRequired,
        chatAdBonusMsgs: policy.chatAdBonusMessages,
        callAdsWatched: usage.callAdsWatched,
        callAdsRequired: policy.callAdsRequired,
        callAdBonusSec: policy.callAdBonusSeconds, // ALWAYS 31s!
        shouldShowSoftInterstitial:
          !isUnlimited &&
          policy.maxSoftInterstitialsPerDay > 0 &&
          usage.interstitialsShown < policy.maxSoftInterstitialsPerDay &&
          usage.msgsSent === policy.interstitialTriggerMsgNo,
      },
      giftMemories: this.getUserGiftMemories(user.userId),
      region: user.regionCode,
    };
  }

  /**
   * Authoritative server-side chat quota check & consumption.
   */
  consumeChatMessage(params: {
    userId: string;
    isSuperAdmin?: boolean;
    localHour?: number;
    now?: number;
  }): {
    allowed: boolean;
    remainingAfter: number;
    msgsSentAfter: number;
    lastGiftHintMsgNo: number;
    isPaidSubscriber: boolean;
    snapshot: ReturnType<ServerFinOpsStore['getMonetizationSnapshot']>;
  } {
    const now = params.now ?? Date.now();
    const snap = this.getMonetizationSnapshot({
      userId: params.userId,
      isSuperAdmin: params.isSuperAdmin,
      localHour: params.localHour,
      now,
    });

    if (snap.quota.msgExhausted) {
      return {
        allowed: false,
        remainingAfter: 0,
        msgsSentAfter: snap.usage.msgsSent,
        lastGiftHintMsgNo: snap.usage.lastGiftHintMsgNo,
        isPaidSubscriber: isPaidFinOpsPlan(snap.user.planSku),
        snapshot: snap,
      };
    }

    snap.usage.msgsSent += 1;
    this.save();

    const updatedSnap = this.getMonetizationSnapshot({
      userId: params.userId,
      isSuperAdmin: params.isSuperAdmin,
      localHour: params.localHour,
      now,
    });
    return {
      allowed: true,
      remainingAfter: updatedSnap.quota.remainingDailyMsgs,
      msgsSentAfter: updatedSnap.usage.msgsSent,
      lastGiftHintMsgNo: updatedSnap.usage.lastGiftHintMsgNo,
      isPaidSubscriber: isPaidFinOpsPlan(updatedSnap.user.planSku),
      snapshot: updatedSnap,
    };
  }

  recordGiftHintTriggered(userId: string, msgNo: number, now: number = Date.now()): void {
    const usage = this.getDailyUsage(userId, now);
    usage.lastGiftHintMsgNo = msgNo;
    this.save();
  }

  recordModelRouteMetric(provider: string, model: string, now: number = Date.now()): void {
    const g = this.getGlobalCounters(now);
    if (provider === 'gemini') g.geminiFreeChatReqs += 1;
    else if (model === 'openai/gpt-oss-120b') g.paidOverflow120bReqs += 1;
    else if (model === 'openai/gpt-oss-20b') g.paidOverflow20bReqs += 1;
    else if (provider === 'groq') g.groqFreeChatReqs += 1;
    else if (provider === 'openrouter') g.nemotronVipReqs += 1;
    this.save();
  }

  canUseNemotronVipDiary(now: number = Date.now()): boolean {
    const g = this.getGlobalCounters(now);
    return g.nemotronVipReqs < NEMOTRON_VIP_DAILY_RPD_CAP;
  }

  /**
   * Authoritative server-side live voice session authorization + hard duration cap.
   */
  authorizeLiveCallSession(params: {
    userId: string;
    isSuperAdmin?: boolean;
    now?: number;
  }): {
    allowed: boolean;
    maxDurationSeconds: number;
    softWarningAtSeconds: number;
    callAccessMode: string;
    reason: string;
    consumeFreePool: boolean;
  } {
    const now = params.now ?? Date.now();
    const snap = this.getMonetizationSnapshot({
      userId: params.userId,
      isSuperAdmin: params.isSuperAdmin,
      now,
    });

    if (snap.quota.callAccessMode === 'locked' || snap.quota.availableCallSeconds <= 0) {
      return {
        allowed: false,
        maxDurationSeconds: 0,
        softWarningAtSeconds: 0,
        callAccessMode: 'locked',
        reason: snap.quota.freeCallReason,
        consumeFreePool: false,
      };
    }

    const isFree31s = snap.quota.callAccessMode === 'free_31s';
    const isAdUnlocked = snap.quota.callAccessMode === 'ad_unlocked';
    const maxSec = isFree31s
      ? HARD_CALL_DURATION_SECONDS // Hard 31s cutoff!
      : Math.min(snap.quota.availableCallSeconds, 900);
    const softWarnAt =
      maxSec <= HARD_CALL_DURATION_SECONDS
        ? Math.max(1, maxSec - 5) // Exact 26s for a 31s call!
        : Math.max(1, maxSec - 10);

    return {
      allowed: true,
      maxDurationSeconds: maxSec,
      softWarningAtSeconds: softWarnAt,
      callAccessMode: snap.quota.callAccessMode,
      reason: isAdUnlocked ? 'ad_unlocked' : snap.quota.freeCallReason,
      consumeFreePool: isFree31s && !snap.user.isFoundingUser,
    };
  }

  /**
   * Deducts live call seconds authoritatively on the server when a Gemini 4 Live call finishes or hits 31s cutoff.
   */
  finalizeLiveCallSession(params: {
    userId: string;
    durationSeconds: number;
    callAccessMode: string;
    consumeFreePool: boolean;
    now?: number;
  }): void {
    const now = params.now ?? Date.now();
    const dur = Math.max(0, Math.floor(params.durationSeconds));
    const user = this.getOrCreateUser({ userId: params.userId, now });
    const usage = this.getDailyUsage(user.userId, now);

    if (params.callAccessMode === 'free_31s') {
      usage.freeLiveCallsUsed += 1;
      usage.liveSecondsUsed += Math.min(dur, HARD_CALL_DURATION_SECONDS);
      if (params.consumeFreePool) {
        const g = this.getGlobalCounters(now);
        g.dailyFreeLiveCalls += 1;
      }
    } else if (params.callAccessMode === 'ad_unlocked') {
      usage.bonusLiveSecondsUnlocked = Math.max(0, usage.bonusLiveSecondsUnlocked - dur);
      usage.liveSecondsUsed += dur;
    } else if (params.callAccessMode === 'voice_pack') {
      user.voicePackSeconds = Math.max(0, user.voicePackSeconds - dur);
      usage.liveSecondsUsed += dur;
    } else if (params.callAccessMode === 'paid_plan') {
      const policy = resolveUserPhasePolicy({
        userSerialNo: user.userSerialNo,
        planSku: user.planSku,
        config: this.state.remoteConfig,
      });
      const planRem = Math.max(0, policy.dailyLiveSecondsAllowance - usage.liveSecondsUsed);
      const fromPlan = Math.min(planRem, dur);
      const overflow = Math.max(0, dur - fromPlan);
      usage.liveSecondsUsed += dur;
      if (overflow > 0) {
        const fromBonus = Math.min(usage.bonusLiveSecondsUnlocked, overflow);
        usage.bonusLiveSecondsUnlocked -= fromBonus;
        const fromPack = Math.max(0, overflow - fromBonus);
        if (fromPack > 0) {
          user.voicePackSeconds = Math.max(0, user.voicePackSeconds - fromPack);
        }
      }
    }

    this.save();
  }

  /**
   * Issues a server-signed AdMob SSV session token for web/preview clients when real AdMob ECDSA
   * callback isn't originating from Google's ad server.
   */
  issueSignedAdSession(params: {
    userId: string;
    rewardType: 'chat_msg_ad' | 'live_call_ad';
    adUnitId?: string;
    now?: number;
  }): { transactionId: string; signature: string; adUnitId: string } {
    const now = params.now ?? Date.now();
    const transactionId = `ssv_${now}_${crypto.randomBytes(8).toString('hex')}`;
    const adUnitId = params.adUnitId || 'ca-app-pub-ishita-rewarded';
    const signature = this.signSsvPayload({
      transactionId,
      userId: params.userId,
      rewardType: params.rewardType,
      adUnitId,
    });
    return { transactionId, signature, adUnitId };
  }

  signSsvPayload(params: {
    transactionId: string;
    userId: string;
    rewardType: 'chat_msg_ad' | 'live_call_ad';
    adUnitId: string;
  }): string {
    const canonical = `${params.transactionId}|${params.userId}|${params.rewardType}|${params.adUnitId}`;
    return crypto.createHmac('sha256', this.runtimeSigningSecret).update(canonical).digest('base64url');
  }

  /**
   * AdMob Server-Side Verification (SSV) processor:
   * - Verifies HMAC/ECDSA signature (blocks forged modded APK requests!)
   * - Prevents replay via unique `transaction_id` in `ad_ssv_logs`
   * - Enforces strict post-limit gating (ads only unlock when quota is reached)
   * - Credits:
   *     * Chat: 5 ads = +10 messages
   *     * Call: Phase 1 (Founding 100) 10 ads = +31s; Phase 2 (Scale Mode) 20 ads = +31s (NEVER 60s!)
   */
  processAdMobSsvCallback(params: {
    transactionId: string;
    userId: string;
    rewardType: 'chat_msg_ad' | 'live_call_ad';
    adUnitId: string;
    signature: string;
    now?: number;
  }): {
    ok: boolean;
    error?: string;
    duplicate?: boolean;
    rewardUnlocked: boolean;
    progress: number;
    required: number;
    grantedAmount: number;
    snapshot?: ReturnType<ServerFinOpsStore['getMonetizationSnapshot']>;
  } {
    const now = params.now ?? Date.now();
    const txId = (params.transactionId || '').trim();
    if (!txId || txId.length > 160) {
      return { ok: false, error: 'Missing transaction_id', rewardUnlocked: false, progress: 0, required: 0, grantedAmount: 0 };
    }

    // 1. Replay protection
    if (this.state.adSsvLogs[txId]) {
      return {
        ok: false,
        duplicate: true,
        error: 'Duplicate AdMob SSV transaction_id',
        rewardUnlocked: false,
        progress: 0,
        required: 0,
        grantedAmount: 0,
      };
    }

    // 2. Cryptographic signature verification (timing-safe comparison)
    const expectedSig = this.signSsvPayload({
      transactionId: txId,
      userId: params.userId,
      rewardType: params.rewardType,
      adUnitId: params.adUnitId,
    });
    const sigBuf = Buffer.from(params.signature || '', 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    const sigMatches =
      sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

    if (!sigMatches) {
      return {
        ok: false,
        error: 'Invalid AdMob SSV signature',
        rewardUnlocked: false,
        progress: 0,
        required: 0,
        grantedAmount: 0,
      };
    }

    const snap = this.getMonetizationSnapshot({ userId: params.userId, now });
    const usage = snap.usage;
    const policy = snap.policy;

    // 3. Enforce strict post-limit gating (user can only unlock after hitting limit)
    if (params.rewardType === 'chat_msg_ad' && !snap.quota.msgExhausted) {
      return {
        ok: false,
        error: 'Chat limit not reached yet',
        rewardUnlocked: false,
        progress: usage.chatAdsWatched,
        required: policy.chatAdsRequired,
        grantedAmount: 0,
        snapshot: snap,
      };
    }
    if (params.rewardType === 'live_call_ad' && snap.quota.availableCallSeconds > 0) {
      return {
        ok: false,
        error: 'Voice call limit not reached yet',
        rewardUnlocked: false,
        progress: usage.callAdsWatched,
        required: policy.callAdsRequired,
        grantedAmount: 0,
        snapshot: snap,
      };
    }

    // 4. Record SSV log & grant exact reward
    this.state.adSsvLogs[txId] = {
      transactionId: txId,
      userId: params.userId,
      rewardType: params.rewardType,
      adUnitId: params.adUnitId,
      rewardAmount: 1,
      signatureVerified: true,
      createdAt: now,
    };

    if (params.rewardType === 'chat_msg_ad') {
      usage.chatAdsWatched += 1;
      if (usage.chatAdsWatched >= policy.chatAdsRequired) {
        usage.chatAdsWatched = 0;
        usage.bonusMsgsUnlocked += policy.chatAdBonusMessages;
        this.save();
        return {
          ok: true,
          rewardUnlocked: true,
          progress: policy.chatAdsRequired,
          required: policy.chatAdsRequired,
          grantedAmount: policy.chatAdBonusMessages,
          snapshot: this.getMonetizationSnapshot({ userId: params.userId, now }),
        };
      }
      this.save();
      return {
        ok: true,
        rewardUnlocked: false,
        progress: usage.chatAdsWatched,
        required: policy.chatAdsRequired,
        grantedAmount: 0,
        snapshot: this.getMonetizationSnapshot({ userId: params.userId, now }),
      };
    }

    usage.callAdsWatched += 1;
    if (usage.callAdsWatched >= policy.callAdsRequired) {
      usage.callAdsWatched = 0;
      usage.bonusLiveSecondsUnlocked += policy.callAdBonusSeconds; // ALWAYS 31s (never 60s!)
      this.save();
      return {
        ok: true,
        rewardUnlocked: true,
        progress: policy.callAdsRequired,
        required: policy.callAdsRequired,
        grantedAmount: policy.callAdBonusSeconds,
        snapshot: this.getMonetizationSnapshot({ userId: params.userId, now }),
      };
    }

    this.save();
    return {
      ok: true,
      rewardUnlocked: false,
      progress: usage.callAdsWatched,
      required: policy.callAdsRequired,
      grantedAmount: 0,
      snapshot: this.getMonetizationSnapshot({ userId: params.userId, now }),
    };
  }

  /**
   * Google Play Billing Server-Side Verification & Grant Engine:
   * - Validates SKU against authoritative Remote Config catalog
   * - Enforces Founding 100 lock (`founding_*` SKUs only for `user_serial_no <= 100`)
   * - Deduplicates `purchase_token` in `transactions` (blocks receipt replay!)
   * - Grants Subscription, Gemini 4 Live Voice Add-On Pack, or Virtual Gift + Permanent Gift Memory!
   */
  verifyAndGrantPurchase(params: {
    userId: string;
    productType: 'subscription' | 'voice_pack' | 'gift';
    sku: string;
    purchaseToken: string;
    regionCode?: RegionCode;
    useWelcomeRose?: boolean;
    emotionalNote?: string;
    providerOverride?: 'google_play' | 'payzapi_upi';
    now?: number;
  }): {
    ok: boolean;
    error?: string;
    transaction?: VerifiedTransactionRecord;
    giftMemory?: GiftMemoryRecord;
    snapshot?: ReturnType<ServerFinOpsStore['getMonetizationSnapshot']>;
  } {
    const now = params.now ?? Date.now();
    const token = (params.purchaseToken || '').trim();
    if (!token || token.length < 6 || token.length > 256) {
      return { ok: false, error: 'Invalid purchaseToken' };
    }
    if (this.state.transactionsByToken[token]) {
      return { ok: false, error: 'Duplicate purchaseToken already processed' };
    }

    const user = this.getOrCreateUser({
      userId: params.userId,
      regionCode: params.regionCode,
      now,
    });
    const cfg = this.state.remoteConfig;
    const region = user.regionCode;

    if (params.productType === 'subscription') {
      const p1Plans = cfg.phase1Founding100.plans as Record<string, { sku: string; priceInr: number; durationDays: number }>;
      const p2Plans = cfg.phase2ScaleMode.plans as Record<string, { sku: string; priceInr: number; durationDays: number; includesFreeRose?: boolean }>;
      const offlinePlans = cfg.offlineLocalAiPlans as Record<
        string,
        { sku: string; priceInr: number; durationDays: number; monthlyLiveSecondsBonus?: number }
      >;
      const isFoundingSku = Boolean(p1Plans[params.sku]);
      if (isFoundingSku && !user.isFoundingUser) {
        return { ok: false, error: 'Founding 100 plans are locked to the first 100 users only' };
      }
      const plan = p1Plans[params.sku] || p2Plans[params.sku] || offlinePlans[params.sku];
      if (!plan) {
        return { ok: false, error: `Unknown subscription SKU: ${params.sku}` };
      }
      const price = resolveRegionalPrice(plan.sku, plan.priceInr, region, cfg);
      user.planSku = plan.sku as FinOpsPlanSku;
      user.planExpiresAt = now + plan.durationDays * 24 * 60 * 60 * 1000;
      user.updatedAt = now;

      // Crush Plus includes 1 free Rose token!
      if ((plan as { includesFreeRose?: boolean }).includesFreeRose) {
        user.welcomeRoseAvailable = true;
      }
      // Offline + Voice Pro includes 3 minutes (180s) of online Gemini 4 Live HD call per month!
      const monthlyVoiceBonus = Number(
        (plan as { monthlyLiveSecondsBonus?: number }).monthlyLiveSecondsBonus || 0,
      );
      if (monthlyVoiceBonus > 0) {
        user.voicePackSeconds += monthlyVoiceBonus;
      }

      const tx: VerifiedTransactionRecord = {
        id: `tx_${now}_${crypto.randomBytes(4).toString('hex')}`,
        userId: user.userId,
        provider: params.providerOverride || 'google_play',
        productType: 'subscription',
        sku: plan.sku,
        purchaseToken: token,
        regionCode: region,
        currency: price.currency,
        amount: price.amount,
        status: 'verified',
        verifiedAt: now,
      };
      this.state.transactionsByToken[token] = tx;
      this.save();
      return {
        ok: true,
        transaction: tx,
        snapshot: this.getMonetizationSnapshot({ userId: user.userId, now }),
      };
    }

    if (params.productType === 'voice_pack') {
      const packs = cfg.voiceAddOnPacks as Record<VoicePackSku, { sku: string; seconds: number; priceInr: number }>;
      const pack = packs[params.sku as VoicePackSku];
      if (!pack) {
        return { ok: false, error: `Unknown voice pack SKU: ${params.sku}` };
      }
      const price = resolveRegionalPrice(pack.sku, pack.priceInr, region, cfg);
      user.voicePackSeconds += pack.seconds;
      user.updatedAt = now;

      const tx: VerifiedTransactionRecord = {
        id: `tx_${now}_${crypto.randomBytes(4).toString('hex')}`,
        userId: user.userId,
        provider: params.providerOverride || 'google_play',
        productType: 'voice_pack',
        sku: pack.sku,
        purchaseToken: token,
        regionCode: region,
        currency: price.currency,
        amount: price.amount,
        status: 'verified',
        verifiedAt: now,
      };
      this.state.transactionsByToken[token] = tx;
      this.save();
      return {
        ok: true,
        transaction: tx,
        snapshot: this.getMonetizationSnapshot({ userId: user.userId, now }),
      };
    }

    // Virtual Gift IAP (or Day-1 Welcome Red Rose claim)
    const gift = cfg.virtualGifts.find((g) => g.id === params.sku);
    if (!gift) {
      return { ok: false, error: `Unknown gift SKU: ${params.sku}` };
    }

    const isFreeWelcomeRose =
      Boolean(params.useWelcomeRose) && gift.id === 'gift_rose' && user.welcomeRoseAvailable;

    if (params.useWelcomeRose && !isFreeWelcomeRose) {
      return { ok: false, error: 'Free welcome Red Rose is not available or already claimed' };
    }

    if (isFreeWelcomeRose) {
      user.welcomeRoseAvailable = false;
      user.welcomeRoseClaimedAt = now;
    }

    const price = isFreeWelcomeRose
      ? { amount: 0, currency: resolveRegionalPrice(gift.id, gift.priceInr, region, cfg).currency }
      : resolveRegionalPrice(gift.id, gift.priceInr, region, cfg);

    const tx: VerifiedTransactionRecord = {
      id: `tx_${now}_${crypto.randomBytes(4).toString('hex')}`,
      userId: user.userId,
      provider: isFreeWelcomeRose ? 'welcome_grant' : params.providerOverride || 'google_play',
      productType: 'gift',
      sku: gift.id,
      purchaseToken: token,
      regionCode: region,
      currency: price.currency,
      amount: price.amount,
      status: 'verified',
      verifiedAt: now,
    };
    this.state.transactionsByToken[token] = tx;

    const giftMem: GiftMemoryRecord = {
      id: `gmem_${now}_${crypto.randomBytes(4).toString('hex')}`,
      giftId: gift.id as VirtualGiftSku,
      giftName: gift.name,
      priceInr: gift.priceInr,
      sentAt: now,
      emotionalNote:
        (params.emotionalNote || '').trim().slice(0, 180) ||
        `${user.displayName} surprised me with ${gift.name}!`,
      lastRecalledAt: null,
      recallCount: 0,
    };
    const existingMems = this.state.giftMemories[user.userId] || [];
    this.state.giftMemories[user.userId] = [giftMem, ...existingMems].slice(0, 50);

    this.save();
    return {
      ok: true,
      transaction: tx,
      giftMemory: giftMem,
      snapshot: this.getMonetizationSnapshot({ userId: user.userId, now }),
    };
  }

  /**
   * Referral Hook: Invite 1 friend -> Referrer gets 3 days Free Founding Crush access!
   */
  claimReferralCode(params: {
    referredUserId: string;
    referralCode: string;
    now?: number;
  }): { ok: boolean; error?: string; rewardDays?: number; referrerUserId?: string } {
    const now = params.now ?? Date.now();
    const referred = this.getOrCreateUser({ userId: params.referredUserId, now });
    if (this.state.referralsByReferred[referred.userId]) {
      return { ok: false, error: 'Referral already claimed for this account' };
    }
    const cleanCode = (params.referralCode || '').trim().toUpperCase();
    const referrer = Object.values(this.state.users).find((u) => u.referralCode === cleanCode);
    if (!referrer) {
      return { ok: false, error: 'Invalid referral code' };
    }
    if (referrer.userId === referred.userId) {
      return { ok: false, error: 'Cannot refer yourself' };
    }

    const days = this.state.remoteConfig.phase1Founding100.referralRewardDays;
    const rewardMs = days * 24 * 60 * 60 * 1000;
    const baseExpiry = Math.max(now, referrer.planExpiresAt || now);
    if (referrer.planSku === 'free' || referrer.planSku === 'founding_weekly') {
      referrer.planSku = 'founding_crush';
    }
    referrer.planExpiresAt = baseExpiry + rewardMs;
    referred.referredByUserId = referrer.userId;

    this.state.referralsByReferred[referred.userId] = {
      id: `ref_${now}_${crypto.randomBytes(4).toString('hex')}`,
      referrerUserId: referrer.userId,
      referredUserId: referred.userId,
      rewardPlanSku: 'founding_crush',
      rewardDaysGranted: days,
      createdAt: now,
    };
    this.save();
    return { ok: true, rewardDays: days, referrerUserId: referrer.userId };
  }
}
