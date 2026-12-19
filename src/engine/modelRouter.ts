export type ProviderName = 'groq' | 'openrouter' | 'gemini';

export type GeminiKeySlotId = 'gemini_default' | 'gemini_1' | 'gemini_2';
export type GroqKeySlotId = 'groq_1' | 'groq_2';

export type KeySlotId = GeminiKeySlotId | GroqKeySlotId | 'openrouter_1';

export type ModelFamily =
  | 'gemma4'
  | 'qwen'
  | 'gpt_oss'
  | 'nemotron'
  | 'uncensored';

export interface ModelCandidate {
  /** Unique slot identifier combining key slot and model name, e.g. "gemini_default:gemma-4-31b-it" */
  slotId: string;
  provider: ProviderName;
  keySlot: KeySlotId;
  model: string;
  family: ModelFamily;
  tier: 'primary' | 'uncensored' | 'fallback';
  /** Requests per minute cap for this specific (keySlot, model) */
  rpmLimit: number;
  /** Requests per day cap for this specific (keySlot, model) */
  rpdLimit: number;
  /** Relative routing weight when assigning users across active slots */
  weight: number;
  /** Optional shared bucket key (e.g. OpenRouter free-tier 20 RPM / 50 RPD is shared account-wide) */
  sharedBucketId?: string;
  sharedRpmLimit?: number;
  sharedRpdLimit?: number;
}

export interface RouterEnvFlags {
  /** Default Google AI Studio Gemini key (GEMINI_API_KEY) */
  hasGeminiDefault: boolean;
  /** Additional Google AI Studio Gemini Key 1 (GEMINI_API_KEY_1, distinct from default) */
  hasGeminiKey1: boolean;
  /** Additional Google AI Studio Gemini Key 2 (GEMINI_API_KEY_2, distinct from default & Key 1) */
  hasGeminiKey2: boolean;
  /** Groq Cloud Key 1 (GROQ_API_KEY_1 or GROQ_API_KEY): GPT-OSS 120B, GPT-OSS 20B, Qwen 3.8 27B + Whisper Turbo */
  hasGroqKey1: boolean;
  /** Groq Cloud Key 2 (GROQ_API_KEY_2, distinct from Key 1): Qwen 3.8 27B + Whisper Turbo + Whisper Large V3 */
  hasGroqKey2: boolean;
  /** OpenRouter Key (OPENROUTER_API_KEY): NVIDIA Nemotron 3 Ultra (+ Super backup + 18+ uncensored free pool) */
  hasOpenRouter: boolean;
}

export interface GroqWhisperAttempt {
  keySlot: GroqKeySlotId;
  model: 'whisper-large-v3-turbo' | 'whisper-large-v3';
}

// --- Exact Verified Model IDs & Free-Tier Limits ---
// Every active Gemini key (default, Key 1, Key 2) independently runs Gemma 4 31B, Gemma 4 26B A4B, and Gemini 4 Live.
// Gemini 3.5 Flash Lite and Gemini 4 Hydrogen are intentionally excluded.
export const GEMMA_4_MODELS = [
  { model: 'gemma-4-31b-it', rpmLimit: 30, rpdLimit: 14_400, weight: 3 },
  { model: 'gemma-4-26b-a4b-it', rpmLimit: 30, rpdLimit: 14_400, weight: 3 },
] as const;

export const GEMINI_LIVE_MODEL = 'gemini-4-live' as const;

// Groq Cloud Key 1 runs 4 models total: 3 LLMs (GPT-OSS 120B, GPT-OSS 20B, Qwen 3.8 27B) + Whisper Large V3 Turbo
export const GROQ_KEY1_MODELS = [
  { model: 'openai/gpt-oss-120b', family: 'gpt_oss' as const, rpmLimit: 30, rpdLimit: 1_000, weight: 3 },
  { model: 'openai/gpt-oss-20b', family: 'gpt_oss' as const, rpmLimit: 30, rpdLimit: 1_000, weight: 3 },
  { model: 'qwen/qwen3.8-27b', family: 'qwen' as const, rpmLimit: 30, rpdLimit: 1_000, weight: 3 },
] as const;

export const GROQ_KEY1_WHISPER_MODELS = ['whisper-large-v3-turbo'] as const;

// Groq Cloud Key 2 runs 3 models total: Qwen 3.8 27B + Whisper Large V3 Turbo + Whisper Large V3
export const GROQ_KEY2_CHAT_MODEL = {
  model: 'qwen/qwen3.8-27b',
  family: 'qwen' as const,
  rpmLimit: 30,
  rpdLimit: 1_000,
  weight: 3,
} as const;

export const GROQ_KEY2_WHISPER_MODELS = [
  'whisper-large-v3-turbo',
  'whisper-large-v3',
] as const;

export const OPENROUTER_NEMOTRON_PRIMARY = 'nvidia/nemotron-3-ultra-550b-a55b:free';
export const OPENROUTER_NEMOTRON_BACKUP = 'nvidia/nemotron-3-super-120b-a12b:free';
export const OPENROUTER_FREE_RPM_DEFAULT = 20;
export const OPENROUTER_FREE_RPD_DEFAULT = 50;

export const OPENROUTER_UNCENSORED_FREE_MODELS: string[] = [
  'venice/uncensored:free',
  'cognitivecomputations/dolphin-mistral-24b-venice-edition:free',
  'nousresearch/hermes-3-llama-3.1-405b:free',
  'mistralai/mistral-small-3.1-24b-instruct:free',
];

/**
 * Deduplicates configured Gemini API keys by exact string value while preserving all 3 independent slots
 * (default GEMINI_API_KEY, GEMINI_API_KEY_1, GEMINI_API_KEY_2) whenever their secret values differ.
 */
export function resolveDistinctGeminiSlots(raw: {
  defaultKey?: string;
  key1?: string;
  key2?: string;
}): Record<GeminiKeySlotId, string | undefined> {
  const seen = new Set<string>();
  const take = (val?: string): string | undefined => {
    const trimmed = (val || '').trim();
    if (!trimmed || seen.has(trimmed)) return undefined;
    seen.add(trimmed);
    return trimmed;
  };
  return {
    gemini_default: take(raw.defaultKey),
    gemini_1: take(raw.key1),
    gemini_2: take(raw.key2),
  };
}

/**
 * Resolves the 2 independent Groq Cloud API keys (GROQ_API_KEY_1 / legacy GROQ_API_KEY, and GROQ_API_KEY_2),
 * deduplicating only if both env vars contain the exact same key string.
 */
export function resolveDistinctGroqSlots(raw: {
  key1?: string;
  fallbackKey?: string;
  key2?: string;
}): Record<GroqKeySlotId, string | undefined> {
  const key1Trim = (raw.key1 || '').trim();
  const key2Trim = (raw.key2 || '').trim();
  const fallbackTrim = (raw.fallbackKey || '').trim();

  if (!key1Trim && fallbackTrim && key2Trim && fallbackTrim !== key2Trim) {
    return { groq_1: fallbackTrim, groq_2: key2Trim };
  }

  const distinct: string[] = [];
  for (const val of [key1Trim, key2Trim, fallbackTrim]) {
    if (val && !distinct.includes(val)) {
      distinct.push(val);
    }
  }
  return {
    groq_1: distinct[0],
    groq_2: distinct[1],
  };
}

/**
 * Deterministic fast 32-bit FNV-1a string hash for sticky per-user model assignment.
 */
export function hashUserId(userId: string): number {
  const str = (userId || 'anon').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Builds the ordered Gemini API key failover chain for real-time `gemini-4-live` voice calls
 * across all 3 independent Gemini keys (`gemini_default`, `gemini_1`, `gemini_2`).
 */
export function buildGeminiLiveKeyChain(
  userId: string,
  env: Pick<RouterEnvFlags, 'hasGeminiDefault' | 'hasGeminiKey1' | 'hasGeminiKey2'>,
): GeminiKeySlotId[] {
  const active: GeminiKeySlotId[] = [];
  if (env.hasGeminiDefault) active.push('gemini_default');
  if (env.hasGeminiKey1) active.push('gemini_1');
  if (env.hasGeminiKey2) active.push('gemini_2');
  if (active.length <= 1) return active;

  const startIdx = hashUserId(userId) % active.length;
  const rotated: GeminiKeySlotId[] = [];
  for (let i = 0; i < active.length; i++) {
    rotated.push(active[(startIdx + i) % active.length]);
  }
  return rotated;
}

/**
 * Builds the Groq Whisper transcription attempt chain across both Groq keys:
 * - Groq Key 1 runs `whisper-large-v3-turbo`
 * - Groq Key 2 runs `whisper-large-v3-turbo` + `whisper-large-v3`
 * Load-balances `whisper-large-v3-turbo` across Key 1 and Key 2, then fails over to Key 2's `whisper-large-v3`.
 */
export function buildGroqWhisperChain(
  turnIndex: number,
  env: Pick<RouterEnvFlags, 'hasGroqKey1' | 'hasGroqKey2'>,
): GroqWhisperAttempt[] {
  const chain: GroqWhisperAttempt[] = [];
  if (env.hasGroqKey1 && env.hasGroqKey2) {
    const startWithKey1 = Math.abs(turnIndex) % 2 === 0;
    if (startWithKey1) {
      chain.push({ keySlot: 'groq_1', model: 'whisper-large-v3-turbo' });
      chain.push({ keySlot: 'groq_2', model: 'whisper-large-v3-turbo' });
    } else {
      chain.push({ keySlot: 'groq_2', model: 'whisper-large-v3-turbo' });
      chain.push({ keySlot: 'groq_1', model: 'whisper-large-v3-turbo' });
    }
    chain.push({ keySlot: 'groq_2', model: 'whisper-large-v3' });
    return chain;
  }

  if (env.hasGroqKey1) {
    chain.push({ keySlot: 'groq_1', model: 'whisper-large-v3-turbo' });
  }
  if (env.hasGroqKey2) {
    chain.push({ keySlot: 'groq_2', model: 'whisper-large-v3-turbo' });
    chain.push({ keySlot: 'groq_2', model: 'whisper-large-v3' });
  }
  return chain;
}

/**
 * Builds the full pool of configured chat model slots across all 6 API keys:
 * - Gemini Default Key: Gemma 4 31B (30 RPM) + Gemma 4 26B A4B (30 RPM) [+ Gemini 4 Live voice]
 * - Gemini Key 1:       Gemma 4 31B (30 RPM) + Gemma 4 26B A4B (30 RPM) [+ Gemini 4 Live voice]
 * - Gemini Key 2:       Gemma 4 31B (30 RPM) + Gemma 4 26B A4B (30 RPM) [+ Gemini 4 Live voice]
 * - Groq Key 1:         GPT-OSS 120B + GPT-OSS 20B + Qwen 3.8 27B (30 RPM each) [+ Whisper Turbo]
 * - Groq Key 2:         Qwen 3.8 27B (30 RPM) [+ Whisper Turbo + Whisper Large V3]
 * - OpenRouter:         NVIDIA Nemotron 3 Ultra (20 RPM / 50 RPD free cap) + Super fallback + 18+ uncensored
 */
export function buildActiveModelPool(
  route: 'primary' | 'uncensored',
  env: RouterEnvFlags,
): ModelCandidate[] {
  const pool: ModelCandidate[] = [];
  const seen = new Set<string>();
  const orRpd = OPENROUTER_FREE_RPD_DEFAULT;

  const push = (c: Omit<ModelCandidate, 'slotId'>) => {
    const slotId = `${c.keySlot}:${c.model}`;
    if (!c.model || seen.has(slotId)) return;
    seen.add(slotId);
    pool.push({ ...c, slotId });
  };

  // 18+ Spicy Route prioritizes OpenRouter uncensored free models first, then falls back across the full pool
  if (route === 'uncensored' && env.hasOpenRouter) {
    for (const m of OPENROUTER_UNCENSORED_FREE_MODELS) {
      push({
        provider: 'openrouter',
        keySlot: 'openrouter_1',
        model: m,
        family: 'uncensored',
        tier: 'uncensored',
        rpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
        rpdLimit: orRpd,
        weight: 1,
        sharedBucketId: 'openrouter_1:free',
        sharedRpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
        sharedRpdLimit: orRpd,
      });
    }
  }

  // Groq Cloud API Key 1: GPT-OSS 120B + GPT-OSS 20B + Qwen 3.8 27B
  if (env.hasGroqKey1) {
    for (const m of GROQ_KEY1_MODELS) {
      push({
        provider: 'groq',
        keySlot: 'groq_1',
        model: m.model,
        family: m.family,
        tier: 'primary',
        rpmLimit: m.rpmLimit,
        rpdLimit: m.rpdLimit,
        weight: m.weight,
      });
    }
  }

  // Groq Cloud API Key 2: Qwen 3.8 27B (plus Whisper Turbo + Whisper Large V3 via buildGroqWhisperChain)
  if (env.hasGroqKey2) {
    push({
      provider: 'groq',
      keySlot: 'groq_2',
      model: GROQ_KEY2_CHAT_MODEL.model,
      family: GROQ_KEY2_CHAT_MODEL.family,
      tier: 'primary',
      rpmLimit: GROQ_KEY2_CHAT_MODEL.rpmLimit,
      rpdLimit: GROQ_KEY2_CHAT_MODEL.rpdLimit,
      weight: GROQ_KEY2_CHAT_MODEL.weight,
    });
  }

  // 3 Independent Gemini API Keys: each runs Gemma 4 31B + Gemma 4 26B A4B (and Gemini 4 Live for voice)
  const geminiSlots: Array<{ slot: GeminiKeySlotId; active: boolean }> = [
    { slot: 'gemini_default', active: env.hasGeminiDefault },
    { slot: 'gemini_1', active: env.hasGeminiKey1 },
    { slot: 'gemini_2', active: env.hasGeminiKey2 },
  ];

  for (const { slot, active } of geminiSlots) {
    if (!active) continue;
    for (const g of GEMMA_4_MODELS) {
      push({
        provider: 'gemini',
        keySlot: slot,
        model: g.model,
        family: 'gemma4',
        tier: 'primary',
        rpmLimit: g.rpmLimit,
        rpdLimit: g.rpdLimit,
        weight: g.weight,
      });
    }
  }

  // OpenRouter API Key: NVIDIA Nemotron 3 Ultra (20 RPM, 50 RPD free tier) + Super fallback
  if (env.hasOpenRouter) {
    push({
      provider: 'openrouter',
      keySlot: 'openrouter_1',
      model: OPENROUTER_NEMOTRON_PRIMARY,
      family: 'nemotron',
      tier: 'primary',
      rpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
      rpdLimit: orRpd,
      weight: 1,
      sharedBucketId: 'openrouter_1:free',
      sharedRpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
      sharedRpdLimit: orRpd,
    });
    push({
      provider: 'openrouter',
      keySlot: 'openrouter_1',
      model: OPENROUTER_NEMOTRON_BACKUP,
      family: 'nemotron',
      tier: 'fallback',
      rpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
      rpdLimit: orRpd,
      weight: 0,
      sharedBucketId: 'openrouter_1:free',
      sharedRpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
      sharedRpdLimit: orRpd,
    });
  }

  return pool;
}

/**
 * Assigns each user a sticky, capacity-weighted primary model slot from the active pool
 * so different users are naturally handled by different AI models (GPT-OSS, Qwen, Gemma 4 across 3 keys,
 * and NVIDIA Nemotron) and failover order is evenly spread too.
 */
export function buildUserAffinityChain(
  userId: string,
  route: 'primary' | 'uncensored',
  env: RouterEnvFlags,
): ModelCandidate[] {
  const pool = buildActiveModelPool(route, env);
  if (pool.length <= 1) return pool;

  const primaryPool = pool.filter((c) => c.tier === 'primary' && c.weight > 0);
  const uncensoredPool = pool.filter((c) => c.tier === 'uncensored');
  const fallbackPool = pool.filter((c) => c.tier === 'fallback' || c.weight === 0);

  if (primaryPool.length === 0) {
    return pool;
  }

  const weightedRing: ModelCandidate[] = [];
  for (const slot of primaryPool) {
    const copies = Math.max(1, Math.round(slot.weight));
    for (let i = 0; i < copies; i++) {
      weightedRing.push(slot);
    }
  }

  const userHash = hashUserId(userId);
  const assignedPrimary = weightedRing[userHash % weightedRing.length];

  const assignedIdx = primaryPool.findIndex((s) => s.slotId === assignedPrimary.slotId);
  const rotatedPrimaries: ModelCandidate[] = [];
  for (let offset = 0; offset < primaryPool.length; offset++) {
    rotatedPrimaries.push(primaryPool[(assignedIdx + offset) % primaryPool.length]);
  }

  if (route === 'uncensored' && uncensoredPool.length > 0) {
    return [...uncensoredPool, ...rotatedPrimaries, ...fallbackPool];
  }

  return [...rotatedPrimaries, ...fallbackPool];
}

// Legacy alias kept for compatibility
export const buildCandidateChain = (
  route: 'primary' | 'uncensored',
  env: RouterEnvFlags,
  userId: string = 'anon',
): ModelCandidate[] => buildUserAffinityChain(userId, route, env);

function getUtcDayKey(nowMs: number): string {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
}

interface QuotaBucket {
  minuteTimestamps: number[];
  dayKey: string;
  dayCount: number;
}

/**
 * Proactive multi-key RPM + RPD + Error-Cooldown governor across all 6 API keys:
 * - Enforces rolling 60-second RPM caps (30 RPM per Gemma 4 / Qwen / GPT-OSS slot, 20 RPM for OpenRouter).
 * - Enforces daily RPD caps (14,400 RPD for Gemma 4, 1,000 RPD for Groq, 50 RPD for OpenRouter free tier).
 * - Tracks per-slot cooldowns after upstream 429/503/404 responses so exhausted slots are bypassed immediately.
 */
export class MultiKeyQuotaRouter {
  private buckets = new Map<string, QuotaBucket>();
  private globalCooldowns = new Map<string, number>();
  private userCooldowns = new Map<string, number>();

  private getOrCreateBucket(bucketKey: string, now: number): QuotaBucket {
    const dayKey = getUtcDayKey(now);
    let b = this.buckets.get(bucketKey);
    if (!b) {
      b = { minuteTimestamps: [], dayKey, dayCount: 0 };
      this.buckets.set(bucketKey, b);
    }
    if (b.dayKey !== dayKey) {
      b.dayKey = dayKey;
      b.dayCount = 0;
    }
    const cutoff = now - 60_000;
    if (b.minuteTimestamps.length > 0 && b.minuteTimestamps[0] <= cutoff) {
      b.minuteTimestamps = b.minuteTimestamps.filter((ts) => ts > cutoff);
    }
    return b;
  }

  private isBucketWithinLimit(
    bucketKey: string,
    rpmLimit: number,
    rpdLimit: number,
    now: number,
  ): { allowed: boolean; rpmUsed: number; rpdUsed: number } {
    const b = this.getOrCreateBucket(bucketKey, now);
    const allowed = b.minuteTimestamps.length < rpmLimit && b.dayCount < rpdLimit;
    return {
      allowed,
      rpmUsed: b.minuteTimestamps.length,
      rpdUsed: b.dayCount,
    };
  }

  canUseSlot(userId: string, candidate: ModelCandidate, now: number = Date.now()): boolean {
    if (this.isCoolingDown(userId, candidate, now)) return false;

    const slotCheck = this.isBucketWithinLimit(
      candidate.slotId,
      candidate.rpmLimit,
      candidate.rpdLimit,
      now,
    );
    if (!slotCheck.allowed) return false;

    if (candidate.sharedBucketId && candidate.sharedRpmLimit && candidate.sharedRpdLimit) {
      const sharedCheck = this.isBucketWithinLimit(
        candidate.sharedBucketId,
        candidate.sharedRpmLimit,
        candidate.sharedRpdLimit,
        now,
      );
      if (!sharedCheck.allowed) return false;
    }

    return true;
  }

  recordAttempt(candidate: ModelCandidate, now: number = Date.now()): void {
    const b = this.getOrCreateBucket(candidate.slotId, now);
    b.minuteTimestamps.push(now);
    b.dayCount += 1;

    if (candidate.sharedBucketId) {
      const sb = this.getOrCreateBucket(candidate.sharedBucketId, now);
      sb.minuteTimestamps.push(now);
      sb.dayCount += 1;
    }
  }

  markRateLimited(
    userId: string,
    candidate: ModelCandidate,
    cooldownMs: number = 60_000,
    now: number = Date.now(),
    scope: 'user' | 'global' = 'global',
  ): void {
    const expiry = now + Math.max(5_000, cooldownMs);
    if (scope === 'global') {
      this.globalCooldowns.set(candidate.slotId, expiry);
    } else {
      this.userCooldowns.set(`${userId || 'anon'}::${candidate.slotId}`, expiry);
    }

    if (this.userCooldowns.size > 5000) {
      for (const [k, exp] of this.userCooldowns.entries()) {
        if (exp <= now) this.userCooldowns.delete(k);
      }
    }
  }

  isCoolingDown(
    userId: string,
    candidate: ModelCandidate,
    now: number = Date.now(),
  ): boolean {
    const gExp = this.globalCooldowns.get(candidate.slotId);
    if (gExp) {
      if (gExp <= now) {
        this.globalCooldowns.delete(candidate.slotId);
      } else {
        return true;
      }
    }
    const uKey = `${userId || 'anon'}::${candidate.slotId}`;
    const uExp = this.userCooldowns.get(uKey);
    if (uExp) {
      if (uExp <= now) {
        this.userCooldowns.delete(uKey);
      } else {
        return true;
      }
    }
    return false;
  }

  prioritizeForUser(
    userId: string,
    candidates: ModelCandidate[],
    now: number = Date.now(),
  ): ModelCandidate[] {
    const ready: ModelCandidate[] = [];
    const coolingOrRpmFull: ModelCandidate[] = [];
    const rpdExhausted: ModelCandidate[] = [];

    for (const c of candidates) {
      if (this.canUseSlot(userId, c, now)) {
        ready.push(c);
        continue;
      }
      const slotBucket = this.getOrCreateBucket(c.slotId, now);
      const sharedBucket = c.sharedBucketId
        ? this.getOrCreateBucket(c.sharedBucketId, now)
        : null;
      const isRpdGone =
        slotBucket.dayCount >= c.rpdLimit ||
        Boolean(sharedBucket && c.sharedRpdLimit && sharedBucket.dayCount >= c.sharedRpdLimit);
      if (isRpdGone) {
        rpdExhausted.push(c);
      } else {
        coolingOrRpmFull.push(c);
      }
    }

    return [...ready, ...coolingOrRpmFull, ...rpdExhausted];
  }

  getSlotUsageSnapshot(
    candidate: ModelCandidate,
    now: number = Date.now(),
  ): { rpmUsed: number; rpmLimit: number; rpdUsed: number; rpdLimit: number } {
    const b = this.getOrCreateBucket(candidate.slotId, now);
    return {
      rpmUsed: b.minuteTimestamps.length,
      rpmLimit: candidate.rpmLimit,
      rpdUsed: b.dayCount,
      rpdLimit: candidate.rpdLimit,
    };
  }
}

// Backward-compatible export name
export const PerUserModelRateLimiter = MultiKeyQuotaRouter;

export function isRateLimitOrTransientStatus(status: number): boolean {
  return (
    status === 429 ||
    status === 503 ||
    status === 502 ||
    status === 500 ||
    status === 504 ||
    status === 408 ||
    status === 404
  );
}

// ============================================================================
// 3-LAYER FINOPS ROUTING ENGINE (Whisper Excluded; Nemotron VIP-Only 60 RPD)
// ============================================================================

export const OPENROUTER_NEMOTRON_VIP_RPD = 60;

export interface ThreeLayerRouteOptions {
  userId: string;
  turnIndex: number;
  isPaidSubscriber: boolean;
  isGiftReaction?: boolean;
  isDeepEmotional?: boolean;
  env: RouterEnvFlags;
}

export function isDeepEmotionalMessage(text: string): boolean {
  const s = (text || '').trim();
  if (s.length >= 110) return true;
  return /(lonely|cry|crying|heartbreak|broken|depressed|miss you so much|love you|pyaar|bhalobashi|valobashi|kosto|mon kharap|dukh|alone|hurt|promise|forever|soulmate|marry|gift|rose|jhumka|ring)/i.test(
    s,
  );
}

/**
 * Implements strict 3-Layer FinOps Text Chat Routing:
 * - Layer 1 (Primary Free Pool): Round-Robin across all 3 Gemini projects' Gemma 4 31B & 26B A4B (~86,400 RPD combined).
 * - Layer 2 (Secondary Free Fallback on 429/exhaustion): Groq Account 1 (GPT-OSS-20B, Qwen 3.8 27B) & Groq Account 2 (Qwen 3.8 27B).
 * - Layer 3 (Tertiary Paid Overflow):
 *     * Free users: STRICTLY GPT-OSS-20B only (NEVER GPT-OSS-120B).
 *     * Paid subscribers: 85% GPT-OSS-20B, 15% (gift reactions or deep emotional turns) GPT-OSS-120B.
 * - Nemotron 3 Ultra (OpenRouter) is STRICTLY EXCLUDED from normal chat (reserved for VIP Love Diary only).
 */
export function buildThreeLayerChatChain(opts: ThreeLayerRouteOptions): ModelCandidate[] {
  const { userId, turnIndex, isPaidSubscriber, isGiftReaction, isDeepEmotional, env } = opts;
  const layer1Gemini: ModelCandidate[] = [];
  const layer2GroqFree: ModelCandidate[] = [];
  const layer3PaidOverflow: ModelCandidate[] = [];

  // Layer 1: 3 Gemini projects × (Gemma 4 31B + Gemma 4 26B A4B) in Round-Robin order
  const activeGeminiSlots: GeminiKeySlotId[] = [];
  if (env.hasGeminiDefault) activeGeminiSlots.push('gemini_default');
  if (env.hasGeminiKey1) activeGeminiSlots.push('gemini_1');
  if (env.hasGeminiKey2) activeGeminiSlots.push('gemini_2');

  for (const keySlot of activeGeminiSlots) {
    for (const g of GEMMA_4_MODELS) {
      layer1Gemini.push({
        slotId: `${keySlot}:${g.model}`,
        provider: 'gemini',
        keySlot,
        model: g.model,
        family: 'gemma4',
        tier: 'primary',
        rpmLimit: g.rpmLimit,
        rpdLimit: g.rpdLimit,
        weight: g.weight,
      });
    }
  }

  // Round-robin rotate Layer 1 across projects & models per turn + user
  const rotatedLayer1: ModelCandidate[] = [];
  if (layer1Gemini.length > 0) {
    const startIdx = (hashUserId(userId) + Math.abs(turnIndex)) % layer1Gemini.length;
    for (let i = 0; i < layer1Gemini.length; i++) {
      rotatedLayer1.push(layer1Gemini[(startIdx + i) % layer1Gemini.length]);
    }
  }

  // Layer 2: Groq Free Pool (Qwen 3.8 27B across Account 1 & 2 first for stronger Hinglish/Banglish, then GPT-OSS-20B)
  if (env.hasGroqKey1) {
    layer2GroqFree.push({
      slotId: 'groq_1:qwen/qwen3.8-27b',
      provider: 'groq',
      keySlot: 'groq_1',
      model: 'qwen/qwen3.8-27b',
      family: 'qwen',
      tier: 'fallback',
      rpmLimit: 30,
      rpdLimit: 1_000,
      weight: 3,
    });
  }
  if (env.hasGroqKey2) {
    layer2GroqFree.push({
      slotId: 'groq_2:qwen/qwen3.8-27b',
      provider: 'groq',
      keySlot: 'groq_2',
      model: 'qwen/qwen3.8-27b',
      family: 'qwen',
      tier: 'fallback',
      rpmLimit: 30,
      rpdLimit: 1_000,
      weight: 3,
    });
  }
  if (env.hasGroqKey1) {
    layer2GroqFree.push({
      slotId: 'groq_1:openai/gpt-oss-20b',
      provider: 'groq',
      keySlot: 'groq_1',
      model: 'openai/gpt-oss-20b',
      family: 'gpt_oss',
      tier: 'fallback',
      rpmLimit: 30,
      rpdLimit: 1_000,
      weight: 3,
    });
  }

  // Layer 3: Paid Overflow & Premium Gift/Deep-Emotional Routing
  // - Free users: ONLY GPT-OSS-20B (NEVER 120B!)
  // - Paid subscribers: 15% (gift reaction or deep emotional turn) -> GPT-OSS-120B; 85% -> GPT-OSS-20B
  const use120BForPaid =
    isPaidSubscriber &&
    env.hasGroqKey1 &&
    (Boolean(isGiftReaction) ||
      (Boolean(isDeepEmotional) && (hashUserId(userId) + Math.abs(turnIndex)) % 100 < 15));

  if (use120BForPaid) {
    const gpt120: ModelCandidate = {
      slotId: 'groq_1:openai/gpt-oss-120b',
      provider: 'groq',
      keySlot: 'groq_1',
      model: 'openai/gpt-oss-120b',
      family: 'gpt_oss',
      tier: 'primary',
      rpmLimit: 30,
      rpdLimit: 1_000,
      weight: 2,
    };
    if (isGiftReaction) {
      // Gift reactions prefer GPT-OSS-120B -> Gemma 4 31B -> Layer 2
      return [gpt120, ...rotatedLayer1, ...layer2GroqFree];
    }
    layer3PaidOverflow.push(gpt120);
  }

  // Deduplicate by slotId while preserving strict Layer 1 -> Layer 2 -> Layer 3 order
  const combined = [...rotatedLayer1, ...layer2GroqFree, ...layer3PaidOverflow];
  const seen = new Set<string>();
  return combined.filter((c) => {
    if (seen.has(c.slotId)) return false;
    seen.add(c.slotId);
    return true;
  });
}

/**
 * VIP-Only Deep Memory Summary & Special Love Letter Route:
 * Uses OpenRouter NVIDIA Nemotron 3 Ultra (capped at 60 RPD), with Gemma 4 31B fallback if 60 RPD is reached.
 */
export function buildVipDiaryChain(env: RouterEnvFlags): ModelCandidate[] {
  const chain: ModelCandidate[] = [];
  if (env.hasOpenRouter) {
    chain.push({
      slotId: `openrouter_1:${OPENROUTER_NEMOTRON_PRIMARY}`,
      provider: 'openrouter',
      keySlot: 'openrouter_1',
      model: OPENROUTER_NEMOTRON_PRIMARY,
      family: 'nemotron',
      tier: 'primary',
      rpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
      rpdLimit: OPENROUTER_NEMOTRON_VIP_RPD,
      weight: 1,
      sharedBucketId: 'openrouter_1:vip_diary',
      sharedRpmLimit: OPENROUTER_FREE_RPM_DEFAULT,
      sharedRpdLimit: OPENROUTER_NEMOTRON_VIP_RPD,
    });
  }
  const activeGeminiSlots: GeminiKeySlotId[] = [];
  if (env.hasGeminiDefault) activeGeminiSlots.push('gemini_default');
  if (env.hasGeminiKey1) activeGeminiSlots.push('gemini_1');
  if (env.hasGeminiKey2) activeGeminiSlots.push('gemini_2');
  for (const keySlot of activeGeminiSlots) {
    chain.push({
      slotId: `${keySlot}:gemma-4-31b-it`,
      provider: 'gemini',
      keySlot,
      model: 'gemma-4-31b-it',
      family: 'gemma4',
      tier: 'fallback',
      rpmLimit: 30,
      rpdLimit: 14_400,
      weight: 3,
    });
  }
  return chain;
}

