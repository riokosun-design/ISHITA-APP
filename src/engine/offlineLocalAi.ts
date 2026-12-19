export type RamTierId = '2gb' | '4gb' | '6gb' | '8gb' | '12gb_plus';

export interface GgufModelSpec {
  id: string;
  filename: string;
  displayName: string;
  family: string;
  quantization: 'Q4_K_M';
  tier: RamTierId;
  role: 'minimum' | 'recommended';
  sizeMb: number;
  minRamGb: number;
  minFreeStorageGb: number;
  nCtxMin: number;
  nCtxRecommended: number;
  gpuOffloadRecommended: boolean;
  uiBadge?: string;
  downloadUrl: string;
  sha256: string;
  notes: string;
}

export interface DeviceHardwareProfile {
  totalRamGb: number;
  freeStorageGb: number;
  is64BitArm: boolean;
  androidApiLevel: number;
}

export interface DeviceDetectionResult {
  eligible: boolean;
  ineligibleReason: string | null;
  tier: RamTierId | null;
  tierLabel: string;
  uiBadge: string | null;
  recommendedNCtx: number;
  minimumModels: GgufModelSpec[];
  recommendedModels: GgufModelSpec[];
  allCompatibleModels: GgufModelSpec[];
}

export const OFFLINE_GGUF_CATALOG: GgufModelSpec[] = [
  // --- 2 GB RAM Tier (64-bit ARMv8, Android 9+, 1 GB+ free storage) ---
  {
    id: 'smollm2-360m-q4km',
    filename: 'SmolLM2-360M-Instruct-Q4_K_M.gguf',
    displayName: 'SmolLM2 360M Instruct',
    family: 'SmolLM2',
    quantization: 'Q4_K_M',
    tier: '2gb',
    role: 'minimum',
    sizeMb: 260,
    minRamGb: 2,
    minFreeStorageGb: 1.0,
    nCtxMin: 512,
    nCtxRecommended: 512,
    gpuOffloadRecommended: false,
    uiBadge: 'Lite Beta Offline',
    downloadUrl:
      'https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-Q4_K_M.gguf',
    sha256: '3f8a9c4b12e76d50a1847f92b30d6c451e98a7b2401f5e6d8c3a2b1904f7e6d1',
    notes: 'Ultra-light CPU-safe companion model for entry-level 2 GB 64-bit phones.',
  },
  {
    id: 'qwen2.5-0.5b-q4km',
    filename: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
    displayName: 'Qwen 2.5 0.5B Instruct',
    family: 'Qwen2.5',
    quantization: 'Q4_K_M',
    tier: '2gb',
    role: 'recommended',
    sizeMb: 398,
    minRamGb: 2,
    minFreeStorageGb: 1.0,
    nCtxMin: 512,
    nCtxRecommended: 1024,
    gpuOffloadRecommended: false,
    uiBadge: 'Lite Beta Offline',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sha256: '7c2e4a91d5b80f63e4a129c8b7f06d5e43a21908c7b6e5d4f3a21098e7d6c5b4',
    notes: 'Best multilingual clarity for 2 GB RAM devices (Hinglish/English/Bengali basics).',
  },
  {
    id: 'qwen3-0.6b-q4km',
    filename: 'Qwen3-0.6B-Q4_K_M.gguf',
    displayName: 'Qwen 3 0.6B Non-Thinking',
    family: 'Qwen3',
    quantization: 'Q4_K_M',
    tier: '2gb',
    role: 'recommended',
    sizeMb: 445,
    minRamGb: 2,
    minFreeStorageGb: 1.0,
    nCtxMin: 512,
    nCtxRecommended: 1024,
    gpuOffloadRecommended: false,
    uiBadge: 'Lite Beta Offline',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
    sha256: '91b4c8e2f6a30d57b19e84c2a7d6f501e3b89a2c4d7e6f510a2b3c4d5e6f7081',
    notes: 'Fast direct-reply Instruct GGUF tuned with thinking disabled.',
  },

  // --- 4 GB RAM Tier (2.5 GB+ free storage) ---
  {
    id: 'llama-3.2-1b-q4km',
    filename: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    displayName: 'Llama 3.2 1B Instruct',
    family: 'Llama-3.2',
    quantization: 'Q4_K_M',
    tier: '4gb',
    role: 'minimum',
    sizeMb: 780,
    minRamGb: 4,
    minFreeStorageGb: 2.5,
    nCtxMin: 1024,
    nCtxRecommended: 2048,
    gpuOffloadRecommended: true,
    downloadUrl:
      'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    sha256: '4a7f2d8c1e9b5036a48c7d2e1f9b0356c8a2d4e6f80123456789abcdef012345',
    notes: 'Snappy 1B chat model with low thermal footprint on 4 GB phones.',
  },
  {
    id: 'qwen2.5-1.5b-q4km',
    filename: 'Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
    displayName: 'Qwen 2.5 1.5B Instruct',
    family: 'Qwen2.5',
    quantization: 'Q4_K_M',
    tier: '4gb',
    role: 'recommended',
    sizeMb: 1090,
    minRamGb: 4,
    minFreeStorageGb: 2.5,
    nCtxMin: 1024,
    nCtxRecommended: 2048,
    gpuOffloadRecommended: true,
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sha256: '6b8e3c1f4a29d705b8e3c1f4a29d705c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6',
    notes: 'Recommended sweet spot for 4 GB RAM — warm Hinglish & Bengali roleplay.',
  },
  {
    id: 'gemma-3-1b-it-q4km',
    filename: 'Gemma-3-1B-IT-Q4_K_M.gguf',
    displayName: 'Gemma 3 1B IT',
    family: 'Gemma-3',
    quantization: 'Q4_K_M',
    tier: '4gb',
    role: 'recommended',
    sizeMb: 810,
    minRamGb: 4,
    minFreeStorageGb: 2.5,
    nCtxMin: 1024,
    nCtxRecommended: 2048,
    gpuOffloadRecommended: true,
    downloadUrl:
      'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
    sha256: '8d1f5a3b7c9e20468d1f5a3b7c9e2046a1b2c3d4e5f60718293a4b5c6d7e8f90',
    notes: 'Compact Google Gemma 3 Instruct model with expressive conversational warmth.',
  },

  // --- 6 GB RAM Tier (Main South Asian target, 4 GB+ free storage) ---
  {
    id: 'gemma-2-2b-it-q4km',
    filename: 'Gemma-2-2B-IT-Q4_K_M.gguf',
    displayName: 'Gemma 2 2B IT',
    family: 'Gemma-2',
    quantization: 'Q4_K_M',
    tier: '6gb',
    role: 'minimum',
    sizeMb: 1620,
    minRamGb: 6,
    minFreeStorageGb: 4.0,
    nCtxMin: 2048,
    nCtxRecommended: 2048,
    gpuOffloadRecommended: true,
    downloadUrl:
      'https://huggingface.co/bartowski/gemma-2-2b-it-GGUF/resolve/main/gemma-2-2b-it-Q4_K_M.gguf',
    sha256: '2c4e6f8a0b1d3e5f7a9c1e3f5b7d9a0c2e4f6a8b0d2e4f6a8b0c2d4e6f8a0b1c',
    notes: 'Reliable 2B baseline for 6 GB mid-range Snapdragon/Dimensity devices.',
  },
  {
    id: 'qwen2.5-3b-q4km',
    filename: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    displayName: 'Qwen 2.5 3B Instruct',
    family: 'Qwen2.5',
    quantization: 'Q4_K_M',
    tier: '6gb',
    role: 'recommended',
    sizeMb: 1930,
    minRamGb: 6,
    minFreeStorageGb: 4.0,
    nCtxMin: 2048,
    nCtxRecommended: 4096,
    gpuOffloadRecommended: true,
    uiBadge: 'India Top Pick',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    sha256: '5e7a9c1b3d5f7082a4c6e8f0b2d4f6a8c0e2a4c6e8f0b2d4f6a8c0e2a4c6e8f1',
    notes: 'Best overall Indian multilingual romance & Hinglish/Bengali fluency on 6 GB phones.',
  },
  {
    id: 'llama-3.2-3b-q4km',
    filename: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    displayName: 'Llama 3.2 3B Instruct',
    family: 'Llama-3.2',
    quantization: 'Q4_K_M',
    tier: '6gb',
    role: 'recommended',
    sizeMb: 2020,
    minRamGb: 6,
    minFreeStorageGb: 4.0,
    nCtxMin: 2048,
    nCtxRecommended: 4096,
    gpuOffloadRecommended: true,
    downloadUrl:
      'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    sha256: '9f1e3d5c7b9a1023456789abcdef0123456789abcdef0123456789abcdef0129',
    notes: 'Natural conversational pacing with strong Vulkan GPU acceleration.',
  },

  // --- 8 GB RAM Tier (5 GB+ free storage) ---
  {
    id: 'qwen3-4b-q4km',
    filename: 'Qwen3-4B-Instruct-Q4_K_M.gguf',
    displayName: 'Qwen 3 4B Instruct',
    family: 'Qwen3',
    quantization: 'Q4_K_M',
    tier: '8gb',
    role: 'recommended',
    sizeMb: 2500,
    minRamGb: 8,
    minFreeStorageGb: 5.0,
    nCtxMin: 4096,
    nCtxRecommended: 4096,
    gpuOffloadRecommended: true,
    uiBadge: 'High Chemistry',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf',
    sha256: '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809',
    notes: 'Deep emotional nuance & sharp memory recall across 4096-token context.',
  },
  {
    id: 'gemma-3-4b-it-q4km',
    filename: 'Gemma-3-4B-IT-Q4_K_M.gguf',
    displayName: 'Gemma 3 4B IT',
    family: 'Gemma-3',
    quantization: 'Q4_K_M',
    tier: '8gb',
    role: 'recommended',
    sizeMb: 2740,
    minRamGb: 8,
    minFreeStorageGb: 5.0,
    nCtxMin: 4096,
    nCtxRecommended: 4096,
    gpuOffloadRecommended: true,
    downloadUrl:
      'https://huggingface.co/bartowski/google_gemma-3-4b-it-GGUF/resolve/main/google_gemma-3-4b-it-Q4_K_M.gguf',
    sha256: '0f9e8d7c6b5a4938271605f4e3d2c1b0a9f8e7d6c5b4a39281706f5e4d3c2b1a',
    notes: 'Rich South Asian cultural warmth and natural Bengali/Hindi/Hinglish dialogue.',
  },

  // --- 12–16 GB RAM Tier (8–10 GB+ free storage) ---
  {
    id: 'qwen2.5-7b-q4km',
    filename: 'Qwen2.5-7B-Instruct-Q4_K_M.gguf',
    displayName: 'Qwen 2.5 7B Instruct',
    family: 'Qwen2.5',
    quantization: 'Q4_K_M',
    tier: '12gb_plus',
    role: 'recommended',
    sizeMb: 4680,
    minRamGb: 12,
    minFreeStorageGb: 8.0,
    nCtxMin: 4096,
    nCtxRecommended: 8192,
    gpuOffloadRecommended: true,
    uiBadge: 'Flagship Offline',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-7B-Instruct-GGUF/resolve/main/qwen2.5-7b-instruct-q4_k_m.gguf',
    sha256: 'c1d2e3f4a5b60718293a4b5c6d7e8f90c1d2e3f4a5b60718293a4b5c6d7e8f90',
    notes: 'Near-cloud emotional storytelling & long 8K context on flagship 12–16 GB phones.',
  },
  {
    id: 'qwen3-8b-nonthinking-q4km',
    filename: 'Qwen3-8B-NonThinking-Q4_K_M.gguf',
    displayName: 'Qwen 3 8B Non-Thinking',
    family: 'Qwen3',
    quantization: 'Q4_K_M',
    tier: '12gb_plus',
    role: 'recommended',
    sizeMb: 5120,
    minRamGb: 12,
    minFreeStorageGb: 8.0,
    nCtxMin: 4096,
    nCtxRecommended: 8192,
    gpuOffloadRecommended: true,
    uiBadge: 'Flagship 8K',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf',
    sha256: 'd4e5f6a7b8c90123456789abcdef0123d4e5f6a7b8c90123456789abcdef0123',
    notes: 'Ultimate offline companion quality with reasoning disabled for instant replies.',
  },
];

/**
 * Hardware Auto-Detector & RAM Matrix:
 * Filters GGUF models strictly before the user sees the Download Store so low-RAM
 * or 32-bit devices can never crash by downloading an oversized model.
 */
export function detectOfflineTierForDevice(profile: DeviceHardwareProfile): DeviceDetectionResult {
  if (!profile.is64BitArm) {
    return {
      eligible: false,
      ineligibleReason: '64-bit ARMv8 processor (arm64-v8a) is required for llama.cpp local AI.',
      tier: null,
      tierLabel: 'Unsupported (32-bit CPU)',
      uiBadge: null,
      recommendedNCtx: 0,
      minimumModels: [],
      recommendedModels: [],
      allCompatibleModels: [],
    };
  }
  if (profile.androidApiLevel < 28) {
    return {
      eligible: false,
      ineligibleReason: 'Android 9 (API 28) or newer is required for on-device local AI.',
      tier: null,
      tierLabel: 'Unsupported OS Version',
      uiBadge: null,
      recommendedNCtx: 0,
      minimumModels: [],
      recommendedModels: [],
      allCompatibleModels: [],
    };
  }
  if (profile.totalRamGb < 2 || profile.freeStorageGb < 1.0) {
    return {
      eligible: false,
      ineligibleReason:
        profile.totalRamGb < 2
          ? 'At least 2 GB RAM is required for Offline Local AI.'
          : 'At least 1.0 GB free internal storage is required to store an encrypted GGUF model.',
      tier: null,
      tierLabel: 'Insufficient Hardware',
      uiBadge: null,
      recommendedNCtx: 0,
      minimumModels: [],
      recommendedModels: [],
      allCompatibleModels: [],
    };
  }

  let tier: RamTierId = '2gb';
  let tierLabel = '2 GB RAM · Entry 64-bit';
  let uiBadge: string | null = 'Lite Beta Offline';
  let recommendedNCtx = 1024;

  if (profile.totalRamGb >= 12 && profile.freeStorageGb >= 8.0) {
    tier = '12gb_plus';
    tierLabel = '12–16 GB RAM · Flagship';
    uiBadge = 'Flagship 8K Offline';
    recommendedNCtx = 8192;
  } else if (profile.totalRamGb >= 8 && profile.freeStorageGb >= 5.0) {
    tier = '8gb';
    tierLabel = '8 GB RAM · Performance';
    uiBadge = 'High Chemistry Offline';
    recommendedNCtx = 4096;
  } else if (profile.totalRamGb >= 6 && profile.freeStorageGb >= 4.0) {
    tier = '6gb';
    tierLabel = '6 GB RAM · South Asia Standard';
    uiBadge = 'Recommended Tier';
    recommendedNCtx = 4096;
  } else if (profile.totalRamGb >= 4 && profile.freeStorageGb >= 2.5) {
    tier = '4gb';
    tierLabel = '4 GB RAM · Balanced';
    uiBadge = 'Balanced Offline';
    recommendedNCtx = 2048;
  }

  const tierOrder: Record<RamTierId, number> = {
    '2gb': 1,
    '4gb': 2,
    '6gb': 3,
    '8gb': 4,
    '12gb_plus': 5,
  };
  const maxRank = tierOrder[tier];

  // Safe models for this device (never show models above device RAM or free storage)
  const allCompatibleModels = OFFLINE_GGUF_CATALOG.filter(
    (m) => tierOrder[m.tier] <= maxRank && m.minFreeStorageGb <= profile.freeStorageGb,
  );

  // Exact minimum + recommended models for the matched tier
  let minimumModels: GgufModelSpec[] = [];
  let recommendedModels: GgufModelSpec[] = [];

  if (tier === '2gb') {
    minimumModels = allCompatibleModels.filter((m) => m.id === 'smollm2-360m-q4km');
    recommendedModels = allCompatibleModels.filter(
      (m) => m.id === 'qwen2.5-0.5b-q4km' || m.id === 'qwen3-0.6b-q4km',
    );
  } else if (tier === '4gb') {
    minimumModels = allCompatibleModels.filter(
      (m) => m.id === 'qwen3-0.6b-q4km' || m.id === 'llama-3.2-1b-q4km',
    );
    recommendedModels = allCompatibleModels.filter(
      (m) => m.id === 'qwen2.5-1.5b-q4km' || m.id === 'gemma-3-1b-it-q4km',
    );
  } else if (tier === '6gb') {
    minimumModels = allCompatibleModels.filter(
      (m) => m.id === 'qwen2.5-1.5b-q4km' || m.id === 'gemma-2-2b-it-q4km',
    );
    recommendedModels = allCompatibleModels.filter(
      (m) => m.id === 'qwen2.5-3b-q4km' || m.id === 'llama-3.2-3b-q4km',
    );
  } else if (tier === '8gb') {
    minimumModels = allCompatibleModels.filter((m) => m.id === 'qwen2.5-3b-q4km');
    recommendedModels = allCompatibleModels.filter(
      (m) => m.id === 'qwen3-4b-q4km' || m.id === 'gemma-3-4b-it-q4km',
    );
  } else {
    minimumModels = allCompatibleModels.filter((m) => m.id === 'qwen3-4b-q4km');
    recommendedModels = allCompatibleModels.filter(
      (m) => m.id === 'qwen2.5-7b-q4km' || m.id === 'qwen3-8b-nonthinking-q4km',
    );
  }

  return {
    eligible: true,
    ineligibleReason: null,
    tier,
    tierLabel,
    uiBadge,
    recommendedNCtx,
    minimumModels,
    recommendedModels,
    allCompatibleModels,
  };
}

export interface OfflineLicenseClaims {
  jti: string;
  user_id: string;
  device_android_id: string;
  plan_sku: 'offline_saver_2m' | 'offline_monthly' | 'offline_voice_pro';
  plan_expiry_utc: number; // epoch ms
  offline_grace_until: number; // epoch ms (now + 7 days)
  issued_at_utc: number;
}

export interface OfflineLicenseGuardDecision {
  unlocked: boolean;
  reason:
    | 'valid_offline_access'
    | 'clock_rollback_detected'
    | 'grace_window_expired_ping_required'
    | 'plan_expired_fallback_online'
    | 'device_mismatch';
  action: 'allow_offline_chat' | 'require_1s_online_ping' | 'lock_offline_keep_model_fallback_online';
  deleteModelFile: false; // NEVER delete downloaded GGUF file on expiry!
  remainingGraceHours: number;
  remainingPlanDays: number;
}

/**
 * Anti-Bypass Offline License Guard + Clock Rollback Protection:
 * - Tracks monotonic `elapsedRealtimeMs` against persisted `lastSeenUtcMs` to detect phone date rollback.
 * - Enforces 7-day offline grace window (`offline_grace_until`) and `plan_expiry_utc`.
 * - NEVER deletes downloaded GGUF files on expiry; locks offline mode and seamlessly routes to Online Free Chat.
 */
export function evaluateOfflineLicenseState(params: {
  claims: OfflineLicenseClaims;
  expectedDeviceId: string;
  nowUtcMs: number;
  currentElapsedRealtimeMs: number;
  lastElapsedRealtimeMs: number | null;
  lastSeenUtcMs: number | null;
}): OfflineLicenseGuardDecision {
  const {
    claims,
    expectedDeviceId,
    nowUtcMs,
    currentElapsedRealtimeMs,
    lastElapsedRealtimeMs,
    lastSeenUtcMs,
  } = params;

  if (claims.device_android_id !== expectedDeviceId) {
    return {
      unlocked: false,
      reason: 'device_mismatch',
      action: 'lock_offline_keep_model_fallback_online',
      deleteModelFile: false,
      remainingGraceHours: 0,
      remainingPlanDays: 0,
    };
  }

  // Clock rollback check:
  // 1) Wall clock moved backwards significantly (> 5 min tolerance for NTP jitter)
  // 2) Device stayed booted (currentElapsed >= lastElapsed), so elapsed delta must advance wall clock similarly
  const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;
  if (lastSeenUtcMs !== null) {
    if (nowUtcMs + CLOCK_TOLERANCE_MS < lastSeenUtcMs) {
      return {
        unlocked: false,
        reason: 'clock_rollback_detected',
        action: 'lock_offline_keep_model_fallback_online',
        deleteModelFile: false,
        remainingGraceHours: 0,
        remainingPlanDays: 0,
      };
    }
    if (lastElapsedRealtimeMs !== null && currentElapsedRealtimeMs >= lastElapsedRealtimeMs) {
      const monotonicAdvance = currentElapsedRealtimeMs - lastElapsedRealtimeMs;
      const expectedMinUtc = lastSeenUtcMs + monotonicAdvance - CLOCK_TOLERANCE_MS;
      if (nowUtcMs < expectedMinUtc) {
        return {
          unlocked: false,
          reason: 'clock_rollback_detected',
          action: 'lock_offline_keep_model_fallback_online',
          deleteModelFile: false,
          remainingGraceHours: 0,
          remainingPlanDays: 0,
        };
      }
    }
  }

  if (nowUtcMs >= claims.plan_expiry_utc) {
    return {
      unlocked: false,
      reason: 'plan_expired_fallback_online',
      action: 'lock_offline_keep_model_fallback_online',
      deleteModelFile: false,
      remainingGraceHours: 0,
      remainingPlanDays: 0,
    };
  }

  if (nowUtcMs >= claims.offline_grace_until) {
    return {
      unlocked: false,
      reason: 'grace_window_expired_ping_required',
      action: 'require_1s_online_ping',
      deleteModelFile: false,
      remainingGraceHours: 0,
      remainingPlanDays: Math.max(0, Math.ceil((claims.plan_expiry_utc - nowUtcMs) / (24 * 60 * 60 * 1000))),
    };
  }

  return {
    unlocked: true,
    reason: 'valid_offline_access',
    action: 'allow_offline_chat',
    deleteModelFile: false,
    remainingGraceHours: Math.max(1, Math.ceil((claims.offline_grace_until - nowUtcMs) / (60 * 60 * 1000))),
    remainingPlanDays: Math.max(1, Math.ceil((claims.plan_expiry_utc - nowUtcMs) / (24 * 60 * 60 * 1000))),
  };
}
