import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  OperationType,
  getPublicFirestoreBatchGetRestUrl,
  getPublicFirestoreDocResourceName,
  handleFirestoreError,
} from './firebase';
import { TARA_AVATAR_URL } from '../data/catalog';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  MAX_AUTO_SUPER_ADMINS,
  canClaimAutoSuperAdminSlot,
  isSuperAdminUser,
} from '../engine/adminLogic';
import type {
  AdminAuditRecord,
  AppGlobalConfig,
  ChatMessage,
  CompanionState,
  LanguagePref,
  MemoryItem,
  SafetyFlagRecord,
  SafetyReportRecord,
  TransactionRecord,
  UserProfile,
} from '../types';

export const GLOBAL_CONFIG_CACHE_KEY = 'ishita_global_config_v1';
export const LOCAL_CHAT_VAULT_PREFIX = 'ishita_local_chats_v1_';
export const LOCAL_ADMIN_FLAGS_KEY = 'ishita_local_safety_flags_v1';
export const LOCAL_ADMIN_AUDIT_KEY = 'ishita_local_admin_audit_v1';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export function getDefaultAppGlobalConfig(): AppGlobalConfig {
  return {
    personaName: 'Rimi',
    avatarUrl: TARA_AVATAR_URL,
    maintenanceMode: false,
    autoBlockHighRisk: true,
    autoBlockThreshold: 80,
    announcementBanner: '',
    localFirstChatDefault: true,
    updatedAt: Date.now(),
  };
}

export function loadCachedGlobalConfig(): AppGlobalConfig {
  try {
    const raw = localStorage.getItem(GLOBAL_CONFIG_CACHE_KEY);
    if (!raw) return getDefaultAppGlobalConfig();
    const parsed = JSON.parse(raw) as Partial<AppGlobalConfig>;
    return {
      ...getDefaultAppGlobalConfig(),
      ...parsed,
      avatarUrl: parsed.avatarUrl || TARA_AVATAR_URL,
      personaName:
        !parsed.personaName ||
        parsed.personaName === 'Tara' ||
        parsed.personaName === 'Ishita' ||
        parsed.personaName === 'Remi'
          ? 'Rimi'
          : parsed.personaName,
    };
  } catch {
    return getDefaultAppGlobalConfig();
  }
}

export function cacheGlobalConfigLocally(cfg: AppGlobalConfig): void {
  try {
    localStorage.setItem(GLOBAL_CONFIG_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

// --- Local-First Phone Chat Vault (keeps regular user chats strictly on device by default) ---
export function loadLocalChatVault(uid: string): ChatMessage[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_CHAT_VAULT_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatMessage[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalChatVault(uid: string, messages: ChatMessage[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${LOCAL_CHAT_VAULT_PREFIX}${uid}`, JSON.stringify(messages.slice(-500)));
  } catch {
    // Ignore storage quota errors
  }
}

export const LOCAL_HIDDEN_MSG_PREFIX = 'ishita_hidden_msgs_v1_';

export function loadHiddenMessageIds(uid: string): string[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_HIDDEN_MSG_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveHiddenMessageIds(uid: string, ids: string[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${LOCAL_HIDDEN_MSG_PREFIX}${uid}`, JSON.stringify(ids.slice(-300)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalSafetyFlags(): SafetyFlagRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ADMIN_FLAGS_KEY);
    const parsed = raw ? (JSON.parse(raw) as SafetyFlagRecord[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendLocalSafetyFlag(flag: SafetyFlagRecord): void {
  try {
    const list = [flag, ...loadLocalSafetyFlags()].slice(0, 120);
    localStorage.setItem(LOCAL_ADMIN_FLAGS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function loadLocalAdminAudit(): AdminAuditRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ADMIN_AUDIT_KEY);
    const parsed = raw ? (JSON.parse(raw) as AdminAuditRecord[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendLocalAdminAudit(entry: AdminAuditRecord): void {
  try {
    const list = [entry, ...loadLocalAdminAudit()].slice(0, 150);
    localStorage.setItem(LOCAL_ADMIN_AUDIT_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function createDefaultUserProfile(
  uid: string,
  name: string,
  dob: string,
  languagePref: LanguagePref = 'hinglish',
  email?: string | null,
  role: 'user' | 'super_admin' = 'user',
): UserProfile {
  const now = Date.now();
  return {
    uid,
    name: name.trim().slice(0, 80) || 'Aarav',
    email: email || null,
    dob,
    is18Plus: true,
    languagePref,
    planTier: role === 'super_admin' ? 'vip' : 'free',
    trialUsed: false,
    dailyMsgCount: 0,
    dailyCallSeconds: 0,
    coinBalance: role === 'super_admin' ? 99999 : 0,
    themePref: 'dark',
    quietHoursStart: 23,
    quietHoursEnd: 8,
    role,
    accountStatus: 'active',
    blockReason: null,
    riskScore: 0,
    flagCount: 0,
    totalSpentInr: 0,
    lastActiveAt: now,
    chatCloudSyncEnabled: false, // Local-first phone storage by default!
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultCompanionState(
  uid: string,
  personaName: string = 'Rimi',
): CompanionState {
  const now = Date.now();
  return {
    uid,
    personaName: personaName.trim().slice(0, 40) || 'Rimi',
    aiStatus: 'online',
    lastSeenAt: now,
    aiMood: 'happy',
    bondPoints: 65,
    bondLevel: 'Acquaintance',
    lastGiftAt: null,
    lastUserMsgAt: null,
    sulkingApologyCount: 0,
    proactiveSentToday: 0,
    lastProactiveAt: null,
    spicyModeEnabled: false,
    totalMessages: 2,
    createdAt: now,
    updatedAt: now,
  };
}

export function createSeedMessages(uid: string, language: LanguagePref, userName: string): ChatMessage[] {
  const now = Date.now();
  const greetings: Record<LanguagePref, [string, string]> = {
    hinglish: [
      `Hey ${userName}... aakhir aa hi gaye tum, kab se wait kar rahi thi ✨`,
      'Batao, kya chal raha hai aaj? 😏',
    ],
    hindi: [
      `अरे ${userName}... आखिर आ ही गए तुम, कब से इंतज़ार कर रही थी ✨`,
      'बताओ, आज क्या चल रहा है? 😏',
    ],
    bengali: [
      `এই ${userName}... অবশেষে এলে! কখন থেকে অপেক্ষা করছিলাম ✨`,
      'বলো তো, আজকে কী করছো? 😏',
    ],
    english: [
      `Hey ${userName}... finally caught you here, I was low-key waiting for you ✨`,
      'Tell me everything — what has been on your mind today? 😏',
    ],
  };
  const [m1, m2] = greetings[language] || greetings.hinglish;
  return [
    {
      id: `seed_msg_1_${uid.slice(0, 8)}`,
      uid,
      sender: 'ai',
      text: m1,
      status: 'seen',
      reactionUser: null,
      reactionAi: null,
      createdAt: now - 90_000,
    },
    {
      id: `seed_msg_2_${uid.slice(0, 8)}`,
      uid,
      sender: 'ai',
      text: m2,
      status: 'seen',
      reactionUser: null,
      reactionAi: null,
      createdAt: now - 82_000,
    },
  ];
}

export function createSeedMemories(uid: string): MemoryItem[] {
  const now = Date.now();
  return [
    {
      id: `seed_mem_1_${uid.slice(0, 8)}`,
      uid,
      type: 'fact',
      summary: 'Met recently and started chatting warmly.',
      importanceScore: 6,
      giftId: null,
      createdAt: now - 120_000,
    },
  ];
}

export function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

// --- First-3-Users Atomic Super Admin Enrollment ---
export async function claimSuperAdminIfEligible(params: {
  uid: string;
  email?: string | null;
}): Promise<{ isSuperAdmin: boolean; seatNumber: number | null }> {
  const emailLower = (params.email || '').trim().toLowerCase();
  const isBootstrap = emailLower === BOOTSTRAP_SUPER_ADMIN_EMAIL;

  try {
    const adminRef = doc(db, 'admins', params.uid);
    const registryRef = doc(db, 'appConfig', 'adminRegistry');
    const [adminSnap, regSnap] = await Promise.all([getDoc(adminRef), getDoc(registryRef)]);

    if (adminSnap.exists()) {
      const seat = Number(adminSnap.data().seatNumber || 1);
      return { isSuperAdmin: true, seatNumber: seat };
    }

    const existingUids: string[] =
      regSnap.exists() && Array.isArray(regSnap.data().superAdminUids)
        ? (regSnap.data().superAdminUids as string[])
        : [];

    if (canClaimAutoSuperAdminSlot(existingUids, params.uid)) {
      const nextUids = existingUids.includes(params.uid)
        ? existingUids
        : [...existingUids, params.uid].slice(0, MAX_AUTO_SUPER_ADMINS);
      const seatNumber = nextUids.indexOf(params.uid) + 1;

      const batch = writeBatch(db);
      if (!regSnap.exists()) {
        batch.set(registryRef, {
          superAdminUids: nextUids,
          updatedAt: serverTimestamp(),
        });
      } else if (!existingUids.includes(params.uid)) {
        batch.update(registryRef, {
          superAdminUids: nextUids,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(adminRef, {
        uid: params.uid,
        email: params.email || null,
        seatNumber,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return { isSuperAdmin: true, seatNumber };
    }

    if (isBootstrap) {
      // Bootstrap owner always retains Super Admin privileges even after first 3 slots
      await setDoc(adminRef, {
        uid: params.uid,
        email: params.email || null,
        seatNumber: 1,
        createdAt: serverTimestamp(),
      }).catch(() => {});
      return { isSuperAdmin: true, seatNumber: 1 };
    }

    return { isSuperAdmin: false, seatNumber: null };
  } catch {
    return { isSuperAdmin: isBootstrap, seatNumber: isBootstrap ? 1 : null };
  }
}

// --- Global App Config (Dynamic AI Avatar + Safety Policy) ---
function parseGlobalCompanionConfigDoc(d: Record<string, unknown>): AppGlobalConfig {
  return {
    personaName:
      typeof d.personaName === 'string' &&
      d.personaName &&
      d.personaName !== 'Tara' &&
      d.personaName !== 'Ishita' &&
      d.personaName !== 'Remi'
        ? d.personaName
        : 'Rimi',
    avatarUrl: typeof d.avatarUrl === 'string' && d.avatarUrl ? d.avatarUrl : TARA_AVATAR_URL,
    maintenanceMode: Boolean(d.maintenanceMode),
    autoBlockHighRisk: d.autoBlockHighRisk !== false,
    autoBlockThreshold: Number(d.autoBlockThreshold || 80),
    announcementBanner: typeof d.announcementBanner === 'string' ? d.announcementBanner : '',
    localFirstChatDefault: d.localFirstChatDefault !== false,
    updatedAt: toMillis(d.updatedAt),
  };
}

function unwrapRestValue(field: Record<string, unknown> | undefined): unknown {
  if (!field) return undefined;
  if ('stringValue' in field) return field.stringValue;
  if ('booleanValue' in field) return field.booleanValue;
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  if ('timestampValue' in field && typeof field.timestampValue === 'string') {
    const ms = Date.parse(field.timestampValue);
    return Number.isFinite(ms) ? ms : 0;
  }
  return undefined;
}

let globalConfigInFlight: Promise<AppGlobalConfig | null> | null = null;

export async function fetchGlobalCompanionConfig(): Promise<AppGlobalConfig | null> {
  if (typeof fetch !== 'function') return null;
  if (globalConfigInFlight) return globalConfigInFlight;

  globalConfigInFlight = (async () => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(getPublicFirestoreBatchGetRestUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documents: [getPublicFirestoreDocResourceName('appConfig/companion')],
        }),
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const json = (await resp.json()) as Array<{
        found?: { fields?: Record<string, Record<string, unknown>> };
        missing?: string;
      }>;
      const entry = Array.isArray(json) ? json[0] : null;
      const fields = entry?.found?.fields;
      if (!fields) return null;
      const raw: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fields)) {
        raw[k] = unwrapRestValue(v);
      }
      const cfg = parseGlobalCompanionConfigDoc(raw);
      cacheGlobalConfigLocally(cfg);
      return cfg;
    } catch {
      // Fall back quietly to cached local config if offline/uninitialized
      return null;
    } finally {
      globalThis.clearTimeout(timer);
      globalThis.setTimeout(() => {
        globalConfigInFlight = null;
      }, 2000);
    }
  })();

  return globalConfigInFlight;
}

export function subscribeGlobalCompanionConfig(
  onData: (cfg: AppGlobalConfig) => void,
): () => void {
  const ref = doc(db, 'appConfig', 'companion');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const cfg = parseGlobalCompanionConfigDoc(snap.data() as Record<string, unknown>);
      cacheGlobalConfigLocally(cfg);
      onData(cfg);
    },
    () => {
      // Fall back quietly to cached local config if offline/uninitialized
    },
  );
}

export async function saveGlobalCompanionConfig(
  cfg: AppGlobalConfig,
  isFirebaseSynced: boolean,
): Promise<void> {
  const sanitized: AppGlobalConfig = {
    personaName: cfg.personaName.trim().slice(0, 40) || 'Rimi',
    avatarUrl: cfg.avatarUrl.trim().slice(0, 260_000) || TARA_AVATAR_URL,
    maintenanceMode: Boolean(cfg.maintenanceMode),
    autoBlockHighRisk: Boolean(cfg.autoBlockHighRisk),
    autoBlockThreshold: Math.max(20, Math.min(100, Math.round(cfg.autoBlockThreshold || 80))),
    announcementBanner: (cfg.announcementBanner || '').trim().slice(0, 240),
    localFirstChatDefault: Boolean(cfg.localFirstChatDefault),
    updatedAt: Date.now(),
  };
  cacheGlobalConfigLocally(sanitized);

  if (!isFirebaseSynced) return;

  const path = 'appConfig/companion';
  try {
    await setDoc(doc(db, 'appConfig', 'companion'), {
      personaName: sanitized.personaName,
      avatarUrl: sanitized.avatarUrl,
      maintenanceMode: sanitized.maintenanceMode,
      autoBlockHighRisk: sanitized.autoBlockHighRisk,
      autoBlockThreshold: sanitized.autoBlockThreshold,
      announcementBanner: sanitized.announcementBanner,
      localFirstChatDefault: sanitized.localFirstChatDefault,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Firestore Operations (strictly adhering to firebase-blueprint.json & firestore.rules) ---
function mapDocToUserProfile(d: Record<string, unknown>, fallbackUid: string): UserProfile {
  return {
    uid: String(d.uid || fallbackUid),
    name: String(d.name || 'Friend'),
    email: typeof d.email === 'string' ? d.email : null,
    dob: String(d.dob || '2000-01-01'),
    is18Plus: Boolean(d.is18Plus),
    languagePref: (d.languagePref as LanguagePref) || 'hinglish',
    planTier: (d.planTier as UserProfile['planTier']) || 'free',
    trialUsed: Boolean(d.trialUsed),
    dailyMsgCount: Number(d.dailyMsgCount || 0),
    dailyCallSeconds: Number(d.dailyCallSeconds || 0),
    coinBalance: Number(d.coinBalance || 0),
    themePref: d.themePref === 'light' ? 'light' : 'dark',
    quietHoursStart: Number(d.quietHoursStart ?? 23),
    quietHoursEnd: Number(d.quietHoursEnd ?? 8),
    role: d.role === 'super_admin' ? 'super_admin' : 'user',
    accountStatus:
      d.accountStatus === 'blocked' || d.accountStatus === 'deleted' ? d.accountStatus : 'active',
    blockReason: typeof d.blockReason === 'string' ? d.blockReason : null,
    riskScore: Number(d.riskScore || 0),
    flagCount: Number(d.flagCount || 0),
    totalSpentInr: Number(d.totalSpentInr || 0),
    lastActiveAt: d.lastActiveAt ? toMillis(d.lastActiveAt) : toMillis(d.updatedAt),
    chatCloudSyncEnabled: Boolean(d.chatCloudSyncEnabled),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export async function ensureFirestoreUserAndCompanion(params: {
  uid: string;
  name: string;
  email?: string | null;
  dob: string;
  languagePref: LanguagePref;
  defaultPersonaName?: string;
}): Promise<{ user: UserProfile; companion: CompanionState; isNew: boolean }> {
  const userPath = `users/${params.uid}`;
  const compPath = `companions/${params.uid}`;

  try {
    // Step 1: Attempt atomic First-3-Users Super Admin enrollment BEFORE creating user doc
    const adminClaim = await claimSuperAdminIfEligible({
      uid: params.uid,
      email: params.email,
    });

    const userRef = doc(db, 'users', params.uid);
    const compRef = doc(db, 'companions', params.uid);
    const [userSnap, compSnap] = await Promise.all([getDoc(userRef), getDoc(compRef)]);

    let isNew = false;
    let userProfile: UserProfile;
    if (!userSnap.exists()) {
      isNew = true;
      const role = adminClaim.isSuperAdmin ? 'super_admin' : 'user';
      userProfile = createDefaultUserProfile(
        params.uid,
        params.name,
        params.dob,
        params.languagePref,
        params.email,
        role,
      );
      await setDoc(userRef, {
        uid: userProfile.uid,
        name: userProfile.name,
        email: userProfile.email,
        dob: userProfile.dob,
        is18Plus: userProfile.is18Plus,
        languagePref: userProfile.languagePref,
        planTier: userProfile.planTier,
        trialUsed: userProfile.trialUsed,
        dailyMsgCount: userProfile.dailyMsgCount,
        dailyCallSeconds: userProfile.dailyCallSeconds,
        coinBalance: userProfile.coinBalance,
        themePref: userProfile.themePref,
        quietHoursStart: userProfile.quietHoursStart,
        quietHoursEnd: userProfile.quietHoursEnd,
        role: userProfile.role,
        accountStatus: 'active',
        blockReason: null,
        riskScore: 0,
        flagCount: 0,
        totalSpentInr: 0,
        lastActiveAt: serverTimestamp(),
        chatCloudSyncEnabled: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      userProfile = mapDocToUserProfile(userSnap.data(), params.uid);
      // Upgrade existing user doc to super_admin if they claimed a top-3 seat or are bootstrap owner
      const computedSuperAdmin =
        adminClaim.isSuperAdmin ||
        isSuperAdminUser({ email: params.email || userProfile.email, role: userProfile.role });
      if (computedSuperAdmin && userProfile.role !== 'super_admin') {
        userProfile = { ...userProfile, role: 'super_admin', planTier: 'vip' };
        await updateDoc(userRef, {
          role: 'super_admin',
          planTier: 'vip',
          lastActiveAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }

    let companion: CompanionState;
    if (!compSnap.exists()) {
      companion = createDefaultCompanionState(params.uid, params.defaultPersonaName || 'Rimi');
      await setDoc(compRef, {
        uid: companion.uid,
        personaName: companion.personaName,
        aiStatus: companion.aiStatus,
        lastSeenAt: serverTimestamp(),
        aiMood: companion.aiMood,
        bondPoints: companion.bondPoints,
        bondLevel: companion.bondLevel,
        lastGiftAt: null,
        lastUserMsgAt: null,
        sulkingApologyCount: companion.sulkingApologyCount,
        proactiveSentToday: companion.proactiveSentToday,
        lastProactiveAt: null,
        spicyModeEnabled: companion.spicyModeEnabled,
        totalMessages: companion.totalMessages,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Seed welcome messages locally (local-first privacy!) and memories in Firestore
      const seeds = createSeedMessages(params.uid, userProfile.languagePref, userProfile.name);
      saveLocalChatVault(params.uid, seeds);
      const mems = createSeedMemories(params.uid);
      for (const mem of mems) {
        await writeMemoryToFirestore(params.uid, mem);
      }
    } else {
      const d = compSnap.data();
      companion = {
        uid: d.uid,
        personaName: d.personaName,
        aiStatus: d.aiStatus,
        lastSeenAt: toMillis(d.lastSeenAt),
        aiMood: d.aiMood,
        bondPoints: Number(d.bondPoints || 0),
        bondLevel: d.bondLevel,
        lastGiftAt: d.lastGiftAt ? toMillis(d.lastGiftAt) : null,
        lastUserMsgAt: d.lastUserMsgAt ? toMillis(d.lastUserMsgAt) : null,
        sulkingApologyCount: Number(d.sulkingApologyCount || 0),
        proactiveSentToday: Number(d.proactiveSentToday || 0),
        lastProactiveAt: d.lastProactiveAt ? toMillis(d.lastProactiveAt) : null,
        spicyModeEnabled: Boolean(d.spicyModeEnabled),
        totalMessages: Number(d.totalMessages || 0),
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      };
    }

    return { user: userProfile, companion, isNew };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${userPath} / ${compPath}`);
  }
}

export async function updateUserFieldsInFirestore(
  uid: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...fields,
      lastActiveAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCompanionFieldsInFirestore(
  uid: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const path = `companions/${uid}`;
  try {
    await updateDoc(doc(db, 'companions', uid), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function writeMessageToFirestore(uid: string, msg: ChatMessage): Promise<void> {
  const path = `conversations/${uid}/messages/${msg.id}`;
  try {
    await setDoc(doc(db, 'conversations', uid, 'messages', msg.id), {
      uid,
      sender: msg.sender,
      text: msg.text.slice(0, 500),
      isVoiceNote: Boolean(msg.isVoiceNote),
      audioDurationSec: Number(msg.audioDurationSec || 0),
      giftId: msg.giftId ?? null,
      replyToText: msg.replyToText ? msg.replyToText.slice(0, 200) : null,
      replyToSender: msg.replyToSender ?? null,
      reactionUser: msg.reactionUser ?? null,
      reactionAi: msg.reactionAi ?? null,
      status: msg.status === 'seen' ? 'seen' : 'sent',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMessageInFirestore(
  uid: string,
  msgId: string,
  fields: {
    status?: 'sent' | 'delivered' | 'seen';
    reactionUser?: string | null;
    reactionAi?: string | null;
  },
): Promise<void> {
  const path = `conversations/${uid}/messages/${msgId}`;
  const remoteFields: Record<string, unknown> = { ...fields };
  if (remoteFields.status === 'delivered') {
    delete remoteFields.status;
  }
  if (Object.keys(remoteFields).length === 0) return;

  try {
    await updateDoc(doc(db, 'conversations', uid, 'messages', msgId), remoteFields);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteMessageInFirestore(uid: string, msgId: string): Promise<void> {
  const path = `conversations/${uid}/messages/${msgId}`;
  try {
    await deleteDoc(doc(db, 'conversations', uid, 'messages', msgId));
  } catch {
    // Best-effort: local-only messages or already-removed docs should not block Unsend UX
    void path;
  }
}

export async function writeMemoryToFirestore(uid: string, mem: MemoryItem): Promise<void> {
  const path = `memories/${uid}/items/${mem.id}`;
  try {
    await setDoc(doc(db, 'memories', uid, 'items', mem.id), {
      uid,
      type: mem.type,
      summary: mem.summary.slice(0, 300),
      importanceScore: Math.max(1, Math.min(10, Math.round(mem.importanceScore))),
      giftId: mem.giftId ?? null,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteMemoryInFirestore(uid: string, memId: string): Promise<void> {
  const path = `memories/${uid}/items/${memId}`;
  try {
    await deleteDoc(doc(db, 'memories', uid, 'items', memId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function writeTransactionToFirestore(tx: TransactionRecord): Promise<void> {
  const path = `transactions/${tx.id}`;
  try {
    await setDoc(doc(db, 'transactions', tx.id), {
      uid: tx.uid,
      provider: tx.provider,
      type: tx.type,
      itemId: tx.itemId.slice(0, 64),
      amountInr: tx.amountInr,
      status: tx.status,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function writeReportToFirestore(report: {
  id: string;
  uid: string;
  messageId: string;
  messageText: string;
  reason: 'inappropriate' | 'harassment' | 'unsafe' | 'other';
  details: string;
}): Promise<void> {
  const path = `reports/${report.id}`;
  try {
    await setDoc(doc(db, 'reports', report.id), {
      uid: report.uid,
      messageId: report.messageId.slice(0, 128),
      messageText: report.messageText.slice(0, 500),
      reason: report.reason,
      details: report.details.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function writeSafetyFlagToFirestore(
  flag: SafetyFlagRecord,
  isFirebaseSynced: boolean,
): Promise<void> {
  appendLocalSafetyFlag(flag);
  if (!isFirebaseSynced) return;
  const path = `safetyFlags/${flag.id}`;
  try {
    await setDoc(doc(db, 'safetyFlags', flag.id), {
      uid: flag.uid,
      userName: flag.userName.slice(0, 80),
      severity: flag.severity,
      category: flag.category,
      riskDelta: Math.max(1, Math.min(100, Math.round(flag.riskDelta))),
      excerpt: flag.excerpt.slice(0, 320),
      resolved: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Keep non-blocking so moderation logging never disrupts safety response
  }
}

export async function writeAdminAuditLog(
  entry: Omit<AdminAuditRecord, 'id' | 'createdAt'>,
  isFirebaseSynced: boolean,
): Promise<AdminAuditRecord> {
  const full: AdminAuditRecord = {
    id: safeId('audit'),
    ...entry,
    reason: entry.reason.trim().slice(0, 300) || 'Admin action',
    createdAt: Date.now(),
  };
  appendLocalAdminAudit(full);

  if (isFirebaseSynced) {
    try {
      await setDoc(doc(db, 'adminAudit', full.id), {
        adminUid: full.adminUid,
        adminName: full.adminName.slice(0, 80),
        action: full.action,
        targetUid: full.targetUid || null,
        reason: full.reason,
        createdAt: serverTimestamp(),
      });
    } catch {
      // ignore if offline
    }
  }
  return full;
}

// --- Super Admin Dashboard Queries (Quota-Efficient Bounded Reads) ---
export interface AdminDashboardSnapshot {
  users: UserProfile[];
  transactions: TransactionRecord[];
  safetyFlags: SafetyFlagRecord[];
  reports: SafetyReportRecord[];
  auditLogs: AdminAuditRecord[];
}

export async function fetchAdminDashboardData(): Promise<AdminDashboardSnapshot> {
  const [usersSnap, txSnap, flagsSnap, reportsSnap, auditSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(150))),
    getDocs(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(150))),
    getDocs(query(collection(db, 'safetyFlags'), orderBy('createdAt', 'desc'), limit(100))).catch(
      () => null,
    ),
    getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100))).catch(
      () => null,
    ),
    getDocs(query(collection(db, 'adminAudit'), orderBy('createdAt', 'desc'), limit(100))).catch(
      () => null,
    ),
  ]);

  const users: UserProfile[] = usersSnap.docs.map((d) => mapDocToUserProfile(d.data(), d.id));
  const transactions: TransactionRecord[] = txSnap.docs.map((docSnap) => {
    const d = docSnap.data();
    return {
      id: docSnap.id,
      uid: String(d.uid || ''),
      provider: d.provider || 'razorpay',
      type: d.type || 'subscription',
      itemId: String(d.itemId || ''),
      amountInr: Number(d.amountInr || 0),
      status: d.status || 'completed',
      createdAt: toMillis(d.createdAt),
    };
  });

  const safetyFlags: SafetyFlagRecord[] = flagsSnap
    ? flagsSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          uid: String(d.uid || ''),
          userName: String(d.userName || 'User'),
          severity: d.severity || 'medium',
          category: d.category || 'creepy_harassment',
          riskDelta: Number(d.riskDelta || 20),
          excerpt: String(d.excerpt || ''),
          resolved: Boolean(d.resolved),
          createdAt: toMillis(d.createdAt),
        };
      })
    : [];

  const reports: SafetyReportRecord[] = reportsSnap
    ? reportsSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          uid: String(d.uid || ''),
          messageId: String(d.messageId || ''),
          messageText: String(d.messageText || ''),
          reason: d.reason || 'other',
          details: typeof d.details === 'string' ? d.details : '',
          createdAt: toMillis(d.createdAt),
        };
      })
    : [];

  const auditLogs: AdminAuditRecord[] = auditSnap
    ? auditSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          adminUid: String(d.adminUid || ''),
          adminName: String(d.adminName || 'Super Admin'),
          action: d.action || 'update_config',
          targetUid: typeof d.targetUid === 'string' ? d.targetUid : null,
          reason: String(d.reason || ''),
          createdAt: toMillis(d.createdAt),
        };
      })
    : [];

  return { users, transactions, safetyFlags, reports, auditLogs };
}

export async function adminUpdateUserInFirestore(
  targetUid: string,
  updates: Partial<{
    accountStatus: 'active' | 'blocked' | 'deleted';
    blockReason: string | null;
    planTier: UserProfile['planTier'];
    coinBalance: number;
    role: 'user' | 'super_admin';
    riskScore: number;
    flagCount: number;
    chatCloudSyncEnabled: boolean;
  }>,
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminResolveSafetyFlagInFirestore(flagId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'safetyFlags', flagId), { resolved: true });
  } catch {
    // ignore if local-only flag
  }
}

/**
 * Privacy-Gated Chat Inspection:
 * Always logs an immutable audit entry BEFORE reading any conversation messages.
 * Checks cloud safety/synced messages first and combines with local device vault if present.
 */
export async function adminInspectUserChats(params: {
  targetUid: string;
  adminUid: string;
  adminName: string;
  reason: string;
  isFirebaseSynced: boolean;
}): Promise<{
  messages: ChatMessage[];
  source: 'cloud_safety_mirror' | 'local_phone_vault' | 'none';
  auditEntry: AdminAuditRecord;
}> {
  const auditEntry = await writeAdminAuditLog(
    {
      adminUid: params.adminUid,
      adminName: params.adminName,
      action: 'inspect_chat',
      targetUid: params.targetUid,
      reason: params.reason,
    },
    params.isFirebaseSynced,
  );

  // Check local phone vault first if inspecting a local/current device account
  const localMessages = loadLocalChatVault(params.targetUid);

  if (params.isFirebaseSynced) {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'conversations', params.targetUid, 'messages'),
          orderBy('createdAt', 'asc'),
          limit(80),
        ),
      );
      if (snap.docs.length > 0) {
        const cloudMsgs: ChatMessage[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            uid: d.uid,
            sender: d.sender,
            text: d.text,
            isVoiceNote: Boolean(d.isVoiceNote),
            audioDurationSec: Number(d.audioDurationSec || 0),
            giftId: d.giftId ?? null,
            replyToText: d.replyToText ?? null,
            replyToSender:
              d.replyToSender === 'user' || d.replyToSender === 'ai' ? d.replyToSender : null,
            reactionUser: d.reactionUser ?? null,
            reactionAi: d.reactionAi ?? null,
            status: d.status === 'seen' ? 'seen' : 'sent',
            createdAt: toMillis(d.createdAt),
          };
        });
        return {
          messages: cloudMsgs,
          source: 'cloud_safety_mirror',
          auditEntry,
        };
      }
    } catch {
      // Fall through to local vault
    }
  }

  if (localMessages.length > 0) {
    return {
      messages: localMessages,
      source: 'local_phone_vault',
      auditEntry,
    };
  }

  return {
    messages: [],
    source: 'none',
    auditEntry,
  };
}

export function subscribeFirestoreMessages(
  uid: string,
  onData: (messages: ChatMessage[]) => void,
): () => void {
  const path = `conversations/${uid}/messages`;
  const q = query(
    collection(db, 'conversations', uid, 'messages'),
    where('uid', '==', uid),
    orderBy('createdAt', 'asc'),
    limit(60),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: ChatMessage[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          uid: d.uid,
          sender: d.sender,
          text: d.text,
          isVoiceNote: Boolean(d.isVoiceNote),
          audioDurationSec: Number(d.audioDurationSec || 0),
          giftId: d.giftId ?? null,
          replyToText: d.replyToText ?? null,
          replyToSender: d.replyToSender === 'user' || d.replyToSender === 'ai' ? d.replyToSender : null,
          reactionUser: d.reactionUser ?? null,
          reactionAi: d.reactionAi ?? null,
          status: d.status === 'seen' ? 'seen' : 'sent',
          createdAt: toMillis(d.createdAt),
        };
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeFirestoreMemories(
  uid: string,
  onData: (items: MemoryItem[]) => void,
): () => void {
  const path = `memories/${uid}/items`;
  const q = query(
    collection(db, 'memories', uid, 'items'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(120),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: MemoryItem[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          uid: d.uid,
          type: d.type,
          summary: d.summary,
          importanceScore: Number(d.importanceScore || 5),
          giftId: d.giftId ?? null,
          createdAt: toMillis(d.createdAt),
        };
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

// --- Admin-Managed Paid Photo Library (/paidPhotos) & Per-User Unlocked Cache ---
const UNLOCKED_PHOTOS_KEY_PREFIX = 'ishita_unlocked_photos_v1_';

export function loadLocalUnlockedPhotoIds(uid: string): string[] {
  try {
    const raw = localStorage.getItem(`${UNLOCKED_PHOTOS_KEY_PREFIX}${uid || 'local'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function saveLocalUnlockedPhotoId(uid: string, photoId: string): void {
  try {
    const prev = loadLocalUnlockedPhotoIds(uid);
    if (prev.includes(photoId)) return;
    localStorage.setItem(
      `${UNLOCKED_PHOTOS_KEY_PREFIX}${uid || 'local'}`,
      JSON.stringify([...prev, photoId]),
    );
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchPaidPhotosFromFirestore(): Promise<
  Array<{
    id: string;
    title: string;
    caption: string;
    imageUrl: string;
    priceInr: number;
    active: boolean;
    createdAt: number;
  }>
> {
  try {
    const snap = await getDocs(query(collection(db, 'paidPhotos'), limit(100)));
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: typeof data.id === 'string' && data.id ? data.id : d.id,
          title: typeof data.title === 'string' ? data.title : 'Special Photo',
          caption: typeof data.caption === 'string' ? data.caption : '',
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          priceInr: typeof data.priceInr === 'number' ? data.priceInr : 25,
          active: data.active !== false,
          createdAt: typeof data.createdAtMs === 'number' ? data.createdAtMs : Date.now(),
        };
      })
      .filter((p) => p.imageUrl.startsWith('https://'))
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function savePaidPhotoToFirestore(photo: {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  priceInr: number;
  active: boolean;
  createdAt: number;
}): Promise<void> {
  const path = `paidPhotos/${photo.id}`;
  try {
    await setDoc(doc(db, 'paidPhotos', photo.id), {
      id: photo.id,
      title: photo.title.slice(0, 80),
      caption: photo.caption.slice(0, 180),
      imageUrl: photo.imageUrl.trim().slice(0, 2048),
      priceInr: Math.max(10, Math.min(299, Math.round(photo.priceInr))),
      active: Boolean(photo.active),
      createdAtMs: photo.createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePaidPhotoFromFirestore(photoId: string): Promise<void> {
  const path = `paidPhotos/${photoId}`;
  try {
    await deleteDoc(doc(db, 'paidPhotos', photoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
