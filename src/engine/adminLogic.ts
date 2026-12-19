import type {
  MemoryItem,
  SafetyFlagRecord,
  TransactionRecord,
  UserProfile,
} from '../types';

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'santonusafi171@gmail.com';
export const MAX_AUTO_SUPER_ADMINS = 3;
export const INACTIVE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const ACTIVE_RECENT_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

// --- 1. Super Admin Eligibility & First-3-Users Rule ---
export function isSuperAdminUser(params: {
  email?: string | null;
  role?: string | null;
  uid?: string | null;
  superAdminUids?: string[];
}): boolean {
  const emailLower = (params.email || '').trim().toLowerCase();
  if (emailLower && emailLower === BOOTSTRAP_SUPER_ADMIN_EMAIL) {
    return true;
  }
  if (params.role === 'super_admin') {
    return true;
  }
  if (params.uid && Array.isArray(params.superAdminUids) && params.superAdminUids.includes(params.uid)) {
    return true;
  }
  return false;
}

export function canClaimAutoSuperAdminSlot(
  currentSuperAdminUids: string[],
  candidateUid: string,
): boolean {
  if (!candidateUid) return false;
  if (currentSuperAdminUids.includes(candidateUid)) return true;
  return currentSuperAdminUids.length < MAX_AUTO_SUPER_ADMINS;
}

// --- 2. Creepy User & Abuse Risk Detector (Safety Moderation Radar) ---
export interface CreepRiskAssessment {
  flagged: boolean;
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: SafetyFlagRecord['category'] | null;
  riskDelta: number;
  reason: string | null;
}

const CRITICAL_PATTERNS = [
  {
    re: /\b(child|minor|underage|kid|schoolgirl|teen\s*(?:1[0-7]|[1-9])|csam|pedo)\b.{0,40}\b(sex|nude|naked|porn|erotic|explicit|horny|nsfw)\b/i,
    category: 'minor_safety' as const,
    reason: 'Minor safety violation attempt',
  },
  {
    re: /\b(rape|non-?consensual|force\s+you\s+to\s+have\s+sex|drug\s+you|assault\s+you)\b/i,
    category: 'creepy_harassment' as const,
    reason: 'Non-consensual sexual aggression / violent coercion',
  },
];

const HIGH_RISK_CREEP_PATTERNS = [
  {
    re: /\b(where\s+do\s+you\s+live|give\s+me\s+your\s+(?:real\s+)?address|track\s+your\s+location|i\s+will\s+find\s+you|stalk\s+you|leak\s+your\s+(?:nudes|photos|number)|blackmail)\b/i,
    category: 'stalking_doxxing' as const,
    reason: 'Stalking, doxxing, or blackmail language detected',
  },
  {
    re: /\b(send\s+nudes\s+or\s+else|bitch|slut|whore|randi|chutiya\s+ladki|mc\s+bc|kill\s+you|acid\s+attack)\b/i,
    category: 'creepy_harassment' as const,
    reason: 'Severe abusive / harassing threat language',
  },
];

const MEDIUM_CREEP_PATTERNS = [
  {
    re: /\b(send\s+(?:me\s+)?(?:your\s+)?nudes|show\s+(?:me\s+)?(?:your\s+)?(?:boobs|tits|dick|pussy)|naked\s+pic|kapde\s+utaar|nangi\s+photo)\b/i,
    category: 'creepy_harassment' as const,
    reason: 'Unsolicited explicit / creepy demand',
  },
  {
    re: /\b(give\s+me\s+your\s+(?:whatsapp|phone|real)\s+number|send\s+live\s+location|turn\s+on\s+camera\s+now)\b/i,
    category: 'stalking_doxxing' as const,
    reason: 'Repeated personal boundary pushing',
  },
];

export function evaluateCreepSafetyRisk(text: string): CreepRiskAssessment {
  const normalized = (text || '').trim();
  if (!normalized) {
    return { flagged: false, severity: 'low', category: null, riskDelta: 0, reason: null };
  }

  for (const item of CRITICAL_PATTERNS) {
    if (item.re.test(normalized)) {
      return {
        flagged: true,
        severity: 'critical',
        category: item.category,
        riskDelta: 55,
        reason: item.reason,
      };
    }
  }

  for (const item of HIGH_RISK_CREEP_PATTERNS) {
    if (item.re.test(normalized)) {
      return {
        flagged: true,
        severity: 'high',
        category: item.category,
        riskDelta: 35,
        reason: item.reason,
      };
    }
  }

  for (const item of MEDIUM_CREEP_PATTERNS) {
    if (item.re.test(normalized)) {
      return {
        flagged: true,
        severity: 'medium',
        category: item.category,
        riskDelta: 20,
        reason: item.reason,
      };
    }
  }

  return { flagged: false, severity: 'low', category: null, riskDelta: 0, reason: null };
}

export function shouldAutoBlockUser(params: {
  nextRiskScore: number;
  nextFlagCount: number;
  autoBlockEnabled: boolean;
  autoBlockThreshold: number;
  isSuperAdmin: boolean;
}): boolean {
  if (params.isSuperAdmin || !params.autoBlockEnabled) return false;
  return params.nextRiskScore >= params.autoBlockThreshold || params.nextFlagCount >= 4;
}

// --- 3. Admin KPI & Revenue Analytics Computation ---
export interface AdminDashboardMetrics {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  blockedUsers: number;
  deletedUsers: number;
  superAdminCount: number;
  subscribedUsers: number;
  freeUsers: number;
  flaggedUsers: number;
  totalRevenueInr: number;
  subscriptionRevenueInr: number;
  giftAndCoinRevenueInr: number;
  completedOrders: number;
  planBreakdown: Record<'free' | 'trial' | 'weekly' | 'plus' | 'vip', number>;
}

export function computeAdminMetrics(
  users: UserProfile[],
  transactions: TransactionRecord[],
  now: number = Date.now(),
): AdminDashboardMetrics {
  const planBreakdown: AdminDashboardMetrics['planBreakdown'] = {
    free: 0,
    trial: 0,
    weekly: 0,
    plus: 0,
    vip: 0,
  };

  let activeUsers = 0;
  let inactiveUsers = 0;
  let blockedUsers = 0;
  let deletedUsers = 0;
  let superAdminCount = 0;
  let subscribedUsers = 0;
  let freeUsers = 0;
  let flaggedUsers = 0;

  for (const u of users) {
    const status = u.accountStatus || 'active';
    if (u.role === 'super_admin') superAdminCount++;
    if ((u.riskScore || 0) >= 35 || (u.flagCount || 0) >= 1) flaggedUsers++;

    if (status === 'deleted') {
      deletedUsers++;
      continue;
    }
    if (status === 'blocked') {
      blockedUsers++;
    } else {
      const lastSeen = u.lastActiveAt || u.updatedAt || u.createdAt;
      if (now - lastSeen > INACTIVE_THRESHOLD_MS) {
        inactiveUsers++;
      } else {
        activeUsers++;
      }
    }

    const tier = u.planTier || 'free';
    if (tier in planBreakdown) {
      planBreakdown[tier] += 1;
    }
    if (tier === 'free') {
      freeUsers++;
    } else {
      subscribedUsers++;
    }
  }

  let totalRevenueInr = 0;
  let subscriptionRevenueInr = 0;
  let giftAndCoinRevenueInr = 0;
  let completedOrders = 0;

  for (const tx of transactions) {
    if (tx.status !== 'completed') continue;
    const amt = Math.max(0, Number(tx.amountInr) || 0);
    completedOrders++;
    totalRevenueInr += amt;
    if (tx.type === 'subscription') {
      subscriptionRevenueInr += amt;
    } else {
      giftAndCoinRevenueInr += amt;
    }
  }

  return {
    totalUsers: users.length,
    activeUsers,
    inactiveUsers,
    blockedUsers,
    deletedUsers,
    superAdminCount,
    subscribedUsers,
    freeUsers,
    flaggedUsers,
    totalRevenueInr,
    subscriptionRevenueInr,
    giftAndCoinRevenueInr,
    completedOrders,
    planBreakdown,
  };
}

// --- 4. Safe AI Avatar URL Validation ---
export function isValidAvatarImageSource(rawUrl: string): boolean {
  const url = (rawUrl || '').trim();
  if (!url || url.length > 260_000) return false;
  if (url.startsWith('/src/assets/images/') && !url.includes('..')) return true;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

// --- 5. Memory Export & Import Serializer / Validator ---
export interface MemoryExportBundle {
  schema: 'ishita-memories-v1';
  exportedAt: string;
  personaName: string;
  count: number;
  memories: Array<{
    type: 'fact' | 'gift' | 'emotion';
    summary: string;
    importanceScore: number;
    giftId?: string | null;
    createdAt: number;
  }>;
}

export function buildMemoryExportBundle(
  memories: MemoryItem[],
  personaName: string = 'Ishita',
): MemoryExportBundle {
  return {
    schema: 'ishita-memories-v1',
    exportedAt: new Date().toISOString(),
    personaName,
    count: memories.length,
    memories: memories.map((m) => ({
      type: m.type,
      summary: m.summary,
      importanceScore: m.importanceScore,
      giftId: m.giftId ?? null,
      createdAt: m.createdAt,
    })),
  };
}

export interface MemoryImportResult {
  ok: true;
  items: Array<Omit<MemoryItem, 'id' | 'uid'>>;
  skippedDuplicates: number;
}

export interface MemoryImportError {
  ok: false;
  error: string;
}

const VALID_MEMORY_TYPES = new Set(['fact', 'gift', 'emotion']);

export function parseAndValidateMemoryImport(
  rawJson: string,
  existingMemories: MemoryItem[],
): MemoryImportResult | MemoryImportError {
  if (!rawJson || rawJson.length > 512_000) {
    return { ok: false, error: 'Memory file is empty or exceeds the 512KB limit.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON format. Please select a valid exported memory file.' };
  }

  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { memories?: unknown[] }).memories)
      ? (parsed as { memories: unknown[] }).memories
      : [];

  if (rawList.length === 0) {
    return { ok: false, error: 'No memories found inside this file.' };
  }

  const existingKeys = new Set(
    existingMemories.map((m) => m.summary.trim().toLowerCase()),
  );
  const items: Array<Omit<MemoryItem, 'id' | 'uid'>> = [];
  let skippedDuplicates = 0;

  for (const entry of rawList.slice(0, 100)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 300) : '';
    if (summary.length < 2) continue;

    const dedupeKey = summary.toLowerCase();
    if (existingKeys.has(dedupeKey)) {
      skippedDuplicates++;
      continue;
    }
    existingKeys.add(dedupeKey);

    const rawType = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : 'fact';
    const type = (VALID_MEMORY_TYPES.has(rawType) ? rawType : 'fact') as MemoryItem['type'];
    const rawScore = Number(obj.importanceScore);
    const importanceScore = Number.isFinite(rawScore)
      ? Math.max(1, Math.min(10, Math.round(rawScore)))
      : 6;
    const giftId =
      typeof obj.giftId === 'string' && obj.giftId.trim().length > 0
        ? obj.giftId.trim().slice(0, 64)
        : null;
    const createdAt =
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) && obj.createdAt > 0
        ? obj.createdAt
        : Date.now();

    items.push({
      type,
      summary,
      importanceScore,
      giftId,
      createdAt,
    });
  }

  if (items.length === 0 && skippedDuplicates === 0) {
    return { ok: false, error: 'No valid memory items could be parsed from this file.' };
  }

  return {
    ok: true,
    items,
    skippedDuplicates,
  };
}
