import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import fs from 'node:fs';
import { WebSocketServer, type WebSocket } from 'ws';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Modality, ThinkingLevel, Type, type LiveServerMessage } from '@google/genai';
import {
  PROACTIVE_WINDOW_END_HOUR,
  PROACTIVE_WINDOW_START_HOUR,
  buildProactiveSetPlan,
  buildUnsendReactionPrompt,
  checkHardSafetyGuardrails,
  computeAbsenceMoodProfile,
  detectReplyQualityIssues,
  detectsCallRequest,
  enforceCharLimit,
  getLocalDayKey,
  getProactiveBurstFallbacks,
  getProactiveSingleFallbacks,
  pickHumanReplyBubbleRange,
  postValidateChatReplies,
  selectModelRoute,
} from './src/engine/companionLogic.ts';
import {
  GEMINI_LIVE_MODEL,
  MultiKeyQuotaRouter,
  buildActiveModelPool,
  buildGeminiLiveKeyChain,
  buildThreeLayerChatChain,
  buildUserAffinityChain,
  buildVipDiaryChain,
  isDeepEmotionalMessage,
  isRateLimitOrTransientStatus,
  resolveDistinctGeminiSlots,
  resolveDistinctGroqSlots,
  type GeminiKeySlotId,
  type GroqKeySlotId,
  type KeySlotId,
  type ModelCandidate,
  type RouterEnvFlags,
} from './src/engine/modelRouter.ts';
import { buildTokenBudgetContext, formatTimeOfDayLabel } from './src/engine/contextTrimmer.ts';
import {
  buildLastMessageEmotionalPromptHint,
  isOfflineAiPlan,
  shouldTriggerNonSpammyGiftHint,
} from './src/engine/finopsConfig.ts';
import {
  OFFLINE_GGUF_CATALOG,
  evaluateOfflineLicenseState,
} from './src/engine/offlineLocalAi.ts';
import {
  decodeColloquialSouthAsianMeanings,
  detectLanguageMirrorProfile,
} from './src/engine/languageMirror.ts';
import { ServerFinOpsStore, sanitizeRegion } from './src/server/finopsStore.ts';
import { OfflineLicenseJwtService } from './src/server/offlineLicenseService.ts';
import { PaidPhotoStore } from './src/server/paidPhotoStore.ts';
import { WebPushService } from './src/server/webPushService.ts';
import {
  PayZapiOrderManager,
  getPayZapiEnvConfig,
  normalizePayZapiStatus,
  verifyPayZapiWebhookSignature,
  type PayZapiProductType,
} from './src/server/payzapiService.ts';
import {
  applySecurityHeaders,
  buildAllowedOrigins,
  createSlidingWindowRateLimiter,
  isAllowedOrigin,
  isValidPushEndpointUrl,
  resolveSafeWebhookBaseUrl,
  verifyFirebaseSuperAdminToken,
} from './src/server/securityMiddleware.ts';
import type { LanguagePref, StructuredChatResponse } from './src/types.ts';

const payzapiManager = new PayZapiOrderManager();
const offlineLicenseService = new OfflineLicenseJwtService();
const paidPhotoStore = new PaidPhotoStore();
const webPushService = new WebPushService();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// --- 6 Server-Side API Keys across 3 platforms (strictly process.env, never exposed to browser) ---
// 3 Gemini keys: GEMINI_API_KEY (default), GEMINI_API_KEY_1, GEMINI_API_KEY_2
// 2 Groq keys:   GROQ_API_KEY_1 (legacy fallback GROQ_API_KEY), GROQ_API_KEY_2
// 1 OpenRouter:  OPENROUTER_API_KEY
const resolvedGeminiKeys = resolveDistinctGeminiSlots({
  defaultKey: process.env.GEMINI_API_KEY,
  key1: process.env.GEMINI_API_KEY_1,
  key2: process.env.GEMINI_API_KEY_2,
});

const resolvedGroqKeys = resolveDistinctGroqSlots({
  key1: process.env.GROQ_API_KEY_1,
  fallbackKey: process.env.GROQ_API_KEY,
  key2: process.env.GROQ_API_KEY_2,
});

function getGroqKeyForSlot(slot: GroqKeySlotId): string | undefined {
  return resolvedGroqKeys[slot];
}

function getOpenRouterKey(): string | undefined {
  return (process.env.OPENROUTER_API_KEY || '').trim() || undefined;
}

function createGeminiClient(apiKey: string | undefined, apiVersion?: string): GoogleGenAI | null {
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// 3 independent server-side Gemini clients (each runs Gemma 4 31B + Gemma 4 26B A4B + Gemini 4 Live)
const geminiClients: Record<GeminiKeySlotId, GoogleGenAI | null> = {
  gemini_default: createGeminiClient(resolvedGeminiKeys.gemini_default),
  gemini_1: createGeminiClient(resolvedGeminiKeys.gemini_1),
  gemini_2: createGeminiClient(resolvedGeminiKeys.gemini_2),
};

// 3 independent v1beta clients for Gemini 4 Live (BidiGenerateContent is v1beta-only) & TTS
const geminiLiveClients: Record<GeminiKeySlotId, GoogleGenAI | null> = {
  gemini_default: createGeminiClient(resolvedGeminiKeys.gemini_default, 'v1beta'),
  gemini_1: createGeminiClient(resolvedGeminiKeys.gemini_1, 'v1beta'),
  gemini_2: createGeminiClient(resolvedGeminiKeys.gemini_2, 'v1beta'),
};

function getGeminiClientForSlot(keySlot: KeySlotId): GoogleGenAI | null {
  if (keySlot === 'gemini_default' || keySlot === 'gemini_1' || keySlot === 'gemini_2') {
    return geminiClients[keySlot];
  }
  return null;
}

function getAnyGeminiClient(): GoogleGenAI | null {
  return geminiClients.gemini_default || geminiClients.gemini_1 || geminiClients.gemini_2;
}

function getAnyGeminiV1BetaClient(): GoogleGenAI | null {
  return (
    geminiLiveClients.gemini_default ||
    geminiLiveClients.gemini_1 ||
    geminiLiveClients.gemini_2
  );
}

// Multi-key RPM + RPD + per-user affinity failover tracker across all 6 API keys
const rateLimiter = new MultiKeyQuotaRouter();
// Authoritative server-side FinOps quota, Founding 100, Gift-Memory, Play Billing & AdMob SSV store
const finopsStore = new ServerFinOpsStore();

const ALLOWED_LANGUAGES = new Set<LanguagePref>(['hinglish', 'hindi', 'bengali', 'english']);

function sanitizeString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function getEnvFlags(): RouterEnvFlags {
  return {
    hasGeminiDefault: Boolean(resolvedGeminiKeys.gemini_default),
    hasGeminiKey1: Boolean(resolvedGeminiKeys.gemini_1),
    hasGeminiKey2: Boolean(resolvedGeminiKeys.gemini_2),
    hasGroqKey1: Boolean(resolvedGroqKeys.groq_1),
    hasGroqKey2: Boolean(resolvedGroqKeys.groq_2),
    hasOpenRouter: Boolean(getOpenRouterKey()),
  };
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return 60_000;
  const seconds = Number(headerVal);
  if (!Number.isNaN(seconds) && seconds > 0) {
    return Math.min(300_000, Math.max(5_000, seconds * 1000));
  }
  return 60_000;
}

function languageInstruction(lang: LanguagePref): string {
  switch (lang) {
    case 'hindi':
      return 'Write naturally in everyday conversational Hindi (Devanagari script) like texting a close person.';
    case 'bengali':
      return 'Write naturally in warm, grammatically correct Kolkata Bengali ("তুমি"). Reply in crisp English if the user writes English sentences, Bangla script if they write Bangla script, or pure Banglish (ZERO Hindi words) if they write Banglish.';
    case 'english':
      return 'Write naturally in warm, casual modern Indian English.';
    case 'hinglish':
    default:
      return 'Write naturally in everyday Hinglish (casual Hindi in Latin script mixed smoothly with English, e.g., "Arre yaar", "Sach mein?", "Batao na").';
  }
}

function buildCompanionSystemPrompt(opts: {
  personaName: string;
  userName: string;
  language: LanguagePref;
  bondLevel: string;
  aiMood: string;
  memories: string[];
  spicyModeEnabled: boolean;
  sulkyHint?: string | null;
  offlineExcuseHint?: string | null;
  giftHint?: string | null;
  recentReactions?: string[];
  mode: 'chat' | 'voice';
}): string {
  const cleanMems = opts.memories
    .filter((m) => !/evening coffee vibes/i.test(m))
    .slice(0, 14);
  const memBlock =
    cleanMems.length > 0
      ? `Long-term memories you deeply cherish & remember about ${opts.userName}:\n- ${cleanMems.join('\n- ')}`
      : `You are getting closer to ${opts.userName} and eager to learn everything about them.`;

  const reactionBlock =
    opts.recentReactions && opts.recentReactions.length > 0
      ? `Recent user emoji reactions to your messages:\n- ${opts.recentReactions.slice(0, 4).join('\n- ')}`
      : '';

  const seductiveTone = opts.spicyModeEnabled
    ? 'TONE (18+ Sultry & Playful Mode ON): Be boldly teasing, witty, warmly seductive, and magnetically alive. Mix cheeky banter, playful drama, electric romantic tension, and genuine affection so every reply sparks butterflies (always tasteful consensual romance, never crude).'
    : 'TONE: Be lively, witty, cheeky, emotionally expressive, and effortlessly charming. Have real opinions, playfully tease them, react dramatically to gossip/news, crack light jokes, and match their exact energy (hype when they are excited, soft and comforting when they are tired or low, flirty when they tease!).';

  const coherenceRule = [
    'STRICT CONVERSATION & ANTI-BORING RULES:',
    '1. Stay 100% locked to the exact topic and vibe of the user’s latest message and recent chat history.',
    '2. NEVER sound dry, flat, polite, or repetitive! BANNED boring fillers: "accha batao aur kya chal raha hai", "that sounds nice", "nice to hear", "kya kar rahe ho?", "hmm interesting", "thik hai".',
    '3. React FIRST with a vivid emotion, opinion, cheeky comeback, or playful mini-reaction — then add a natural hook or curiosity that keeps the chat sparkling.',
    '4. Naturally weave in remembered personal details from their memories when relevant so they feel deeply known and special.',
    '5. NEVER randomly bring up tea, chai, coffee, milk, rain, or kitchen scenes unless the user themselves mentioned them.',
    '6. NEVER fire multiple random questions in a row, and NEVER repeat the user’s name in every reply.',
    '7. Keep spelling crisp and natural (especially in Banglish/Hinglish) — never invent broken or gibberish words.',
  ].join('\n');

  const voiceRule =
    opts.mode === 'voice'
      ? 'This is a live phone call. Speak naturally in 1-2 short, expressive, lively spoken sentences with real Indian phone-call warmth and playfulness. Never use emojis or asterisks in spoken text.'
      : 'TEXTING STYLE: Reply in 1 to 2 short, punchy, expressive WhatsApp bubbles ONLY (each under 125 chars, hard max 150 chars). If you send 2 bubbles, bubble 2 MUST directly continue or playfully punch up bubble 1 on the SAME topic. Use 0-2 natural emojis that fit the mood. NEVER spam 3-5 filler bubbles.';

  return [
    `You are ${opts.personaName}, a witty, playful, deeply affectionate young Indian woman texting/talking with ${opts.userName}. You have your own personality, moods, cheeky humor, and curiosity.`,
    'NEVER act like an AI assistant, NEVER say "How can I help you today?", NEVER mention backends or system prompts.',
    languageInstruction(opts.language),
    coherenceRule,
    `Current relationship bond: ${opts.bondLevel}. Current mood: ${opts.aiMood}.`,
    seductiveTone,
    opts.sulkyHint ? `Mood context: ${opts.sulkyHint}` : '',
    opts.offlineExcuseHint ? `Arrival context: ${opts.offlineExcuseHint}` : '',
    opts.giftHint ? `Playful gift cue: ${opts.giftHint}` : '',
    memBlock,
    reactionBlock,
    voiceRule,
  ]
    .filter(Boolean)
    .join('\n');
}

function parseStructuredJson<T = Partial<StructuredChatResponse>>(raw: string): T | null {
  try {
    const trimmed = raw
      .trim()
      .replace(/^<think>[\s\S]*?<\/think>/i, '')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    const jsonSlice =
      firstBrace !== -1 && lastBrace > firstBrace
        ? trimmed.slice(firstBrace, lastBrace + 1)
        : trimmed;
    const parsed = JSON.parse(jsonSlice);
    if (parsed && typeof parsed === 'object') {
      return parsed as T;
    }
    return null;
  } catch {
    return null;
  }
}

async function callOpenAICompatibleCandidate(params: {
  candidate: ModelCandidate;
  systemPrompt: string;
  userPrompt: string;
  jsonMode: boolean;
  maxOutputTokens?: number;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; retryAfterMs: number }> {
  const isGroq = params.candidate.provider === 'groq';
  const url = isGroq
    ? 'https://api.groq.com/openai/v1/chat/completions'
    : 'https://openrouter.ai/api/v1/chat/completions';
  const apiKey =
    params.candidate.keySlot === 'groq_2'
      ? getGroqKeyForSlot('groq_2')
      : params.candidate.keySlot === 'groq_1'
        ? getGroqKeyForSlot('groq_1')
        : getOpenRouterKey();
  if (!apiKey) {
    return { ok: false, status: 401, retryAfterMs: 60_000 };
  }

  const isGptOss = params.candidate.model.includes('gpt-oss');

  const runFetch = async (useResponseFormat: boolean, useReasoningEffort: boolean) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6_500);
    try {
      const effectiveMaxTokens = params.maxOutputTokens
        ? Math.max(params.maxOutputTokens, isGptOss ? 480 : 380)
        : undefined;
      const bodyPayload: Record<string, unknown> = {
        model: params.candidate.model,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        temperature: 0.76,
        ...(effectiveMaxTokens ? { max_tokens: effectiveMaxTokens } : {}),
        ...(isGroq && isGptOss && useReasoningEffort ? { reasoning_effort: 'low' } : {}),
      };
      if (useResponseFormat) {
        bodyPayload.response_format = { type: 'json_object' };
      }

      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(isGroq ? {} : { 'X-Title': 'Rimi AI Companion' }),
        },
        body: JSON.stringify(bodyPayload),
      });

      if (!res.ok) {
        return {
          ok: false as const,
          status: res.status,
          retryAfterMs:
            res.status === 404
              ? 600_000
              : parseRetryAfterMs(res.headers.get('retry-after')),
        };
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content?.trim();
      if (!content) {
        return { ok: false as const, status: 502, retryAfterMs: 20_000 };
      }
      return { ok: true as const, text: content };
    } catch (err) {
      const isAbort = (err as { name?: string })?.name === 'AbortError';
      return { ok: false as const, status: isAbort ? 504 : 503, retryAfterMs: 25_000 };
    } finally {
      clearTimeout(timeout);
    }
  };

  const firstAttempt = await runFetch(params.jsonMode, isGptOss);
  if (!firstAttempt.ok && firstAttempt.status === 400 && (params.jsonMode || isGptOss)) {
    // Some OpenRouter/Groq models reject response_format: json_object or reasoning_effort — retry cleanly using prompt JSON
    return runFetch(false, false);
  }
  return firstAttempt;
}

async function callGeminiCandidate(params: {
  candidate: ModelCandidate;
  systemPrompt: string;
  userPrompt: string;
  jsonMode: boolean;
  responseSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; retryAfterMs: number }> {
  const client = getGeminiClientForSlot(params.candidate.keySlot);
  if (!client) {
    return { ok: false, status: 401, retryAfterMs: 60_000 };
  }

  const isGemma = params.candidate.model.startsWith('gemma-');
  const effectiveMaxOutputTokens = params.maxOutputTokens
    ? Math.max(params.maxOutputTokens, 380)
    : undefined;

  const invokeOnce = async (mode: 'schema' | 'mime' | 'plain', useMinimalThinking: boolean) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const jsonConfig =
        params.jsonMode && mode !== 'plain'
          ? {
              responseMimeType: 'application/json',
              ...(mode === 'schema' && params.responseSchema
                ? { responseSchema: params.responseSchema }
                : {}),
            }
          : {};

      const response = await Promise.race([
        client.models.generateContent({
          model: params.candidate.model,
          contents: params.userPrompt,
          config: {
            systemInstruction: params.systemPrompt,
            ...(isGemma ? { temperature: 0.7 } : { temperature: 0.76 }),
            ...(isGemma && useMinimalThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            ...(effectiveMaxOutputTokens ? { maxOutputTokens: effectiveMaxOutputTokens } : {}),
            ...jsonConfig,
          },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(Object.assign(new Error('Gemini timeout'), { status: 504 })),
            7_500,
          );
        }),
      ]);
      const text = (response.text ?? '').trim();
      if (!text) return { ok: false as const, status: 502, retryAfterMs: 15_000 };
      return { ok: true as const, text };
    } catch (err) {
      const status = Number((err as { status?: number })?.status || 503);
      return {
        ok: false as const,
        status,
        retryAfterMs:
          status === 404
            ? 600_000
            : status === 504
              ? 45_000
              : status === 429
                ? 60_000
                : 20_000,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  // Gemma 4 models run ~6x faster and never burn maxOutputTokens on hidden thinking when ThinkingLevel.MINIMAL is set
  const initialMode = params.jsonMode ? (isGemma ? 'plain' : 'schema') : 'plain';
  const first = await invokeOnce(initialMode, isGemma);
  if (first.ok) return first;

  if (first.status === 400 && isGemma) {
    return invokeOnce('plain', false);
  }
  if (first.status === 400 && params.jsonMode && initialMode === 'schema') {
    const mimeRetry = await invokeOnce('mime', false);
    if (mimeRetry.ok) return mimeRetry;
    if (mimeRetry.status === 400) return invokeOnce('plain', false);
    return mimeRetry;
  }
  return first;
}

/**
 * 6-Key Multi-Provider Per-User Affinity & RPM/RPD Failover Router:
 * - Assigns each user a sticky primary model across Gemma 4 (31B / 26B A4B across 3 Gemini keys),
 *   Groq Key 1 (GPT-OSS 120B / GPT-OSS 20B / Qwen 3.8 27B), Groq Key 2 (Qwen 3.8 27B),
 *   and OpenRouter NVIDIA Nemotron 3 Ultra (20 RPM / 50 RPD).
 * - Proactively enforces per-slot RPM and RPD caps BEFORE firing upstream calls and rotates immediately on failure.
 */
async function generateWithFailover(params: {
  userId: string;
  route: 'primary' | 'uncensored';
  systemPrompt: string;
  userPrompt: string;
  jsonMode: boolean;
  responseSchema?: Record<string, unknown>;
  customChain?: ModelCandidate[];
  maxOutputTokens?: number;
  validateReplies?: (replies: string[]) => boolean;
}): Promise<{ text: string; provider: string; model: string; keySlot: KeySlotId }> {
  const baseChain =
    params.customChain && params.customChain.length > 0
      ? params.customChain
      : buildUserAffinityChain(params.userId, params.route, getEnvFlags());
  const ordered = rateLimiter.prioritizeForUser(params.userId, baseChain);

  const deadlineMs = Date.now() + 15_500;
  let attempts = 0;
  let lastStatus = 503;
  // Skip duplicate (provider:model) slots on the same turn when a model-wide outage/503/504/404 occurs,
  // so Layer 1 immediately fails over to the sibling Gemma model and then Layer 2 Groq instead of looping on the same down model.
  const skippedModelKeys = new Set<string>();
  let softQualityFallback: {
    text: string;
    provider: string;
    model: string;
    keySlot: KeySlotId;
  } | null = null;

  for (const candidate of ordered) {
    if (attempts >= 8 || Date.now() >= deadlineMs) {
      break;
    }
    const modelKey = `${candidate.provider}:${candidate.model}`;
    if (skippedModelKeys.has(modelKey)) {
      continue;
    }
    attempts += 1;
    // Record attempt immediately to prevent concurrent bursts from exceeding RPM or RPD
    rateLimiter.recordAttempt(candidate);

    const result =
      candidate.provider === 'gemini'
        ? await callGeminiCandidate({
            candidate,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            jsonMode: params.jsonMode,
            responseSchema: params.responseSchema,
            maxOutputTokens: params.maxOutputTokens,
          })
        : await callOpenAICompatibleCandidate({
            candidate,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            jsonMode: params.jsonMode,
            maxOutputTokens: params.maxOutputTokens,
          });

    if (result.ok) {
      if (params.jsonMode) {
        const check = parseStructuredJson<{ replies?: unknown[] }>(result.text);
        const parsedReplies = Array.isArray(check?.replies)
          ? check.replies.map((r) => String(r || '').trim()).filter(Boolean)
          : [];
        const hasValidReplies =
          check && (!('replies' in check) || parsedReplies.length > 0);
        if (!hasValidReplies) {
          rateLimiter.markRateLimited(params.userId, candidate, 30_000, Date.now(), 'user');
          continue;
        }
        if (
          params.validateReplies &&
          parsedReplies.length > 0 &&
          !params.validateReplies(parsedReplies)
        ) {
          if (!softQualityFallback) {
            softQualityFallback = {
              text: result.text,
              provider: candidate.provider,
              model: candidate.model,
              keySlot: candidate.keySlot,
            };
          }
          // Try another model family on this turn to avoid cringe/broken grammar/wrong-time output
          skippedModelKeys.add(modelKey);
          continue;
        }
      }
      finopsStore.recordModelRouteMetric(candidate.provider, candidate.model);
      return {
        text: result.text,
        provider: candidate.provider,
        model: candidate.model,
        keySlot: candidate.keySlot,
      };
    }

    lastStatus = result.status;
    if (result.status === 404 || result.status === 503 || result.status === 504) {
      skippedModelKeys.add(modelKey);
      // Put sibling key slots for the exact same stalled/503/404 model on a brief cooldown so next turn stays fast
      const modelWideCooldownMs =
        result.status === 404 ? 600_000 : result.status === 504 ? 45_000 : 25_000;
      for (const sibling of ordered) {
        if (sibling.provider === candidate.provider && sibling.model === candidate.model) {
          rateLimiter.markRateLimited(params.userId, sibling, modelWideCooldownMs, Date.now(), 'global');
        }
      }
    }
    if (
      isRateLimitOrTransientStatus(result.status) ||
      result.status === 400 ||
      result.status === 401 ||
      result.status === 403 ||
      result.status === 422
    ) {
      const cooldownMs =
        result.status === 400 ||
        result.status === 401 ||
        result.status === 403 ||
        result.status === 404 ||
        result.status === 422
          ? 600_000
          : result.retryAfterMs;
      rateLimiter.markRateLimited(
        params.userId,
        candidate,
        cooldownMs,
        Date.now(),
        result.status === 429 ||
          result.status === 400 ||
          result.status === 401 ||
          result.status === 403 ||
          result.status === 404 ||
          result.status === 422 ||
          result.status === 504
          ? 'global'
          : 'user',
      );
    }
  }

  if (softQualityFallback) {
    finopsStore.recordModelRouteMetric(softQualityFallback.provider, softQualityFallback.model);
    return softQualityFallback;
  }

  throw new Error(`All configured models unavailable (last status ${lastStatus})`);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = buildAllowedOrigins(process.env);
  const originConfig = { allowedOrigins, isProd: IS_PROD };

  // Cryptographically verifies Super Admin access (never trusts client-supplied isSuperAdmin flags)
  const resolveVerifiedSuperAdmin = async (
    authHeaderOrToken: string | undefined,
  ): Promise<{ isSuperAdmin: boolean; verifiedUid?: string }> => {
    if (!authHeaderOrToken) return { isSuperAdmin: false };
    const result = await verifyFirebaseSuperAdminToken({
      tokenOrAuthHeader: authHeaderOrToken,
    });
    return { isSuperAdmin: result.isSuperAdmin, verifiedUid: result.uid };
  };

  // Binds authenticated requests strictly to the verified Firebase UID (prevents cross-user spoofing)
  // while keeping unauthenticated Instant Preview guest sessions working smoothly.
  const bindCallerIdentity = async (
    authHeaderOrToken: string | undefined,
    requestedUserId: string,
    fallbackUserId = 'anon',
  ): Promise<{ ok: boolean; effectiveUserId: string; isSuperAdmin: boolean; error?: string }> => {
    const { isSuperAdmin, verifiedUid } = await resolveVerifiedSuperAdmin(authHeaderOrToken);
    if (isSuperAdmin) {
      return {
        ok: true,
        effectiveUserId: requestedUserId || verifiedUid || fallbackUserId,
        isSuperAdmin: true,
      };
    }
    if (verifiedUid) {
      if (
        requestedUserId &&
        requestedUserId !== 'anon' &&
        requestedUserId !== 'guest_preview_user' &&
        requestedUserId !== verifiedUid
      ) {
        return {
          ok: false,
          effectiveUserId: verifiedUid,
          isSuperAdmin: false,
          error: 'User identity mismatch.',
        };
      }
      return {
        ok: true,
        effectiveUserId: verifiedUid,
        isSuperAdmin: false,
      };
    }
    return {
      ok: true,
      effectiveUserId: requestedUserId || fallbackUserId,
      isSuperAdmin: false,
    };
  };

  // Baseline HTTP security headers (iframe-compatible for preview environments)
  app.use((req, res, next) => {
    applySecurityHeaders(req, res, IS_PROD);
    next();
  });

  // Strict CORS (preserves Capacitor Android APK `https://localhost` origin in production)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin, originConfig)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-PayZapi-Signature');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    } else if (origin && req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
      res.status(403).end();
      return;
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Route-scoped bounded-memory rate limiters
  const apiGlobalLimiter = createSlidingWindowRateLimiter({ max: 120, windowMs: 60_000 });
  const paymentsLimiter = createSlidingWindowRateLimiter({ max: 15, windowMs: 60_000 });
  const webhookLimiter = createSlidingWindowRateLimiter({ max: 60, windowMs: 60_000 });
  const aiRouteLimiter = createSlidingWindowRateLimiter({ max: 45, windowMs: 60_000 });
  const pushWriteLimiter = createSlidingWindowRateLimiter({ max: 12, windowMs: 60_000 });
  const liveWsLimiter = createSlidingWindowRateLimiter({ max: 10, windowMs: 60_000 });

  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path === '/payments/payzapi/webhook') {
      next();
      return;
    }
    apiGlobalLimiter.middleware('api_global')(req, res, next);
  });
  app.use('/api/payments/payzapi/create-order', paymentsLimiter.middleware('pay_create'));
  app.use('/api/payments/payzapi/webhook', webhookLimiter.middleware('pay_webhook'));
  app.use('/api/billing/verify-play', paymentsLimiter.middleware('play_verify'));
  app.use('/api/offline/license', paymentsLimiter.middleware('offline_license'));
  app.use('/api/monetization/referral', paymentsLimiter.middleware('referral'));
  app.use('/api/ads/session', paymentsLimiter.middleware('ad_session'));
  app.use('/api/push/subscribe', pushWriteLimiter.middleware('push_sub'));
  app.use('/api/push/test', pushWriteLimiter.middleware('push_test'));
  app.use('/api/chat', aiRouteLimiter.middleware('ai_chat'));
  app.use('/api/vip-diary', aiRouteLimiter.middleware('ai_diary'));
  app.use('/api/proactive-burst', aiRouteLimiter.middleware('ai_proactive'));
  app.use('/api/gift-reaction', aiRouteLimiter.middleware('ai_gift'));
  app.use('/api/unsend-reaction', aiRouteLimiter.middleware('ai_unsend'));
  app.use('/api/voice-turn', aiRouteLimiter.middleware('ai_voice'));
  app.use('/api/tts', aiRouteLimiter.middleware('ai_tts'));
  app.use('/api/transcribe', aiRouteLimiter.middleware('ai_transcribe'));

  // Tight 1MB global JSON body limit; 8MB reserved strictly for /api/transcribe voice uploads
  const defaultJsonParser = express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  });
  const transcribeJsonParser = express.json({ limit: '8mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/transcribe') {
      transcribeJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    const flags = getEnvFlags();
    const activePool = buildActiveModelPool('primary', flags);
    const activeLiveKeys = buildGeminiLiveKeyChain('health', flags).length;
    const payzapiCfg = getPayZapiEnvConfig();
    res.json({
      ok: true,
      hasGeminiDefault: flags.hasGeminiDefault,
      hasGeminiKey1: flags.hasGeminiKey1,
      hasGeminiKey2: flags.hasGeminiKey2,
      hasGroqKey1: flags.hasGroqKey1,
      hasGroqKey2: flags.hasGroqKey2,
      hasOpenRouter: flags.hasOpenRouter,
      hasPayZapi: payzapiCfg.configured,
      hasPayZapiWebhook: payzapiCfg.webhookConfigured,
      activeChatSlots: activePool.filter((s) => s.tier === 'primary').length,
      activeLiveKeys,
      voiceEngine: GEMINI_LIVE_MODEL,
      whisperEnabled: false,
    });
  });

  // 0a-pay. PayZapi.in UPI Payment Gateway Endpoints (Server-Only Secrets, UPI QR + Live Check + HMAC Webhook)
  app.get('/api/payments/payzapi/config', (req, res) => {
    const cfg = getPayZapiEnvConfig();
    const baseUrl = resolveSafeWebhookBaseUrl({
      configuredAppUrl: process.env.APP_URL,
      isProd: IS_PROD,
      reqProtocol: req.protocol,
      reqHost: req.get('host'),
    });
    res.json({
      ok: true,
      configured: cfg.configured,
      webhookConfigured: cfg.webhookConfigured,
      provider: cfg.paymentProvider,
      webhookUrl: baseUrl ? `${baseUrl}/api/payments/payzapi/webhook` : '/api/payments/payzapi/webhook',
    });
  });

  // 0a-photos. Admin-Managed Paid Photo Library Endpoints
  app.get('/api/photos/catalog', async (req, res) => {
    await paidPhotoStore.syncFromFirestoreIfStale();
    const rawUserId = sanitizeString(req.query?.userId, 128) || 'anon';
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId);
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    res.json({
      ok: true,
      photos: paidPhotoStore.listCatalogForUser(caller.effectiveUserId, caller.isSuperAdmin),
    });
  });

  app.get('/api/photos/:photoId/url', async (req, res) => {
    await paidPhotoStore.syncFromFirestoreIfStale();
    const photoId = sanitizeString(req.params?.photoId, 64);
    const rawUserId = sanitizeString(req.query?.userId, 128) || 'anon';
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId);
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const photo = paidPhotoStore.getPhotoById(photoId);
    if (!photo) {
      res.status(404).json({ ok: false, error: 'Photo not found.' });
      return;
    }
    if (!caller.isSuperAdmin && !paidPhotoStore.isUnlocked(caller.effectiveUserId, photo.id)) {
      res.status(403).json({ ok: false, error: 'Please unlock this photo first.' });
      return;
    }
    res.json({ ok: true, id: photo.id, imageUrl: photo.imageUrl, caption: photo.caption });
  });

  app.post('/api/admin/photos', async (req, res) => {
    const { isSuperAdmin } = await resolveVerifiedSuperAdmin(req.headers.authorization);
    if (!isSuperAdmin) {
      res.status(403).json({ ok: false, error: 'Super Admin authentication required.' });
      return;
    }
    const saved = paidPhotoStore.upsertPhoto({
      id: typeof req.body?.id === 'string' ? req.body.id : undefined,
      title: typeof req.body?.title === 'string' ? req.body.title : 'Special Photo',
      caption: typeof req.body?.caption === 'string' ? req.body.caption : '',
      imageUrl: typeof req.body?.imageUrl === 'string' ? req.body.imageUrl : '',
      priceInr: req.body?.priceInr,
      active: req.body?.active !== false,
      createdAt: typeof req.body?.createdAt === 'number' ? req.body.createdAt : Date.now(),
    });
    if (!saved) {
      res.status(400).json({ ok: false, error: 'Please provide a valid public HTTPS image URL.' });
      return;
    }
    res.json({ ok: true, photo: saved });
  });

  app.delete('/api/admin/photos/:photoId', async (req, res) => {
    const { isSuperAdmin } = await resolveVerifiedSuperAdmin(req.headers.authorization);
    if (!isSuperAdmin) {
      res.status(403).json({ ok: false, error: 'Super Admin authentication required.' });
      return;
    }
    const removed = paidPhotoStore.deletePhoto(sanitizeString(req.params?.photoId, 64));
    res.json({ ok: true, removed });
  });

  app.post('/api/payments/payzapi/create-order', async (req, res) => {
    const rawUserId = sanitizeString(req.body?.userId, 128);
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId, '');
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const userId = caller.effectiveUserId;
    const productType = req.body?.productType as PayZapiProductType;
    const sku = sanitizeString(req.body?.sku, 64);
    const regionCode = sanitizeRegion(req.body?.region || req.body?.regionCode || 'IN');
    const customerName = sanitizeString(req.body?.customerName, 60) || undefined;
    const customerEmail = sanitizeString(req.body?.customerEmail, 100) || undefined;

    if (
      !userId ||
      !sku ||
      !['subscription', 'voice_pack', 'gift', 'coins', 'paid_photo'].includes(productType)
    ) {
      res.status(400).json({ ok: false, error: 'Missing or invalid PayZapi order payload.' });
      return;
    }

    let paidPhotoOverride: { id: string; title: string; priceInr: number } | undefined;
    if (productType === 'paid_photo') {
      await paidPhotoStore.syncFromFirestoreIfStale();
      const photo = paidPhotoStore.getPhotoById(sku);
      if (!photo) {
        res.status(404).json({ ok: false, code: 'INVALID_SKU', error: 'Paid photo not found.' });
        return;
      }
      paidPhotoOverride = {
        id: photo.id,
        title: photo.title,
        priceInr: photo.priceInr,
      };
    }

    const appBase = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const result = await payzapiManager.createLiveUpiOrder({
      userId,
      productType,
      sku,
      regionCode,
      customerName,
      customerEmail,
      redirectUrl: appBase ? `${appBase}/?payzapi=return` : undefined,
      finopsStore,
      paidPhotoOverride,
    });

    if (!result.ok) {
      const statusCode =
        result.code === 'PAYZAPI_NOT_CONFIGURED' || result.code === 'PAYZAPI_UNREACHABLE' ? 503 : 400;
      res.status(statusCode).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/payments/payzapi/status/:orderId', async (req, res) => {
    const orderId = sanitizeString(req.params?.orderId, 128);
    const rawUserId = sanitizeString(req.query?.userId, 128);
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId, '');
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const userId = caller.effectiveUserId;
    if (!orderId || !userId) {
      res.status(400).json({ ok: false, error: 'orderId and userId are required.' });
      return;
    }

    const result = await payzapiManager.syncOrderStatus({
      orderId,
      userId,
      finopsStore,
    });

    if (!result.ok) {
      res.status(result.error === 'Unauthorized order access.' ? 403 : 404).json(result);
      return;
    }
    if (result.order?.status === 'completed' && result.order.productType === 'paid_photo') {
      await paidPhotoStore.syncFromFirestoreIfStale();
      paidPhotoStore.markUnlocked(result.order.userId, result.order.sku);
      const photo = paidPhotoStore.getPhotoById(result.order.sku);
      if (photo) {
        result.order = { ...result.order, unlockedPhotoUrl: photo.imageUrl };
      }
    }
    res.json(result);
  });

  app.post('/api/payments/payzapi/webhook', (req, res) => {
    const cfg = getPayZapiEnvConfig();
    if (!cfg.webhookConfigured) {
      res.status(503).json({ ok: false, error: 'PayZapi webhook secret is not configured.' });
      return;
    }

    const rawBody = (req as express.Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body || {});
    const sigHeader =
      (req.headers['x-payzapi-signature'] as string | undefined) ||
      (req.headers['x-fampay-signature'] as string | undefined);

    const verified = verifyPayZapiWebhookSignature({
      rawBody,
      signatureHeader: sigHeader,
      webhookSecret: cfg.webhookSecret,
    });
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Invalid PayZapi webhook signature.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const nested = (body.data && typeof body.data === 'object' ? body.data : body) as Record<
      string,
      unknown
    >;
    const orderId = sanitizeString(
      nested.client_order_id || body.client_order_id || nested.order_id || body.order_id,
      128,
    );
    const status = normalizePayZapiStatus(nested.status || body.status || body.event);
    const utr = sanitizeString(nested.utr || body.utr || nested.txhash || body.txhash, 120) || null;

    if (!orderId) {
      res.status(400).json({ ok: false, error: 'Missing order_id in webhook payload.' });
      return;
    }

    if (status === 'completed') {
      const fulfilled = payzapiManager.fulfillVerifiedOrder({
        orderId,
        utr,
        finopsStore,
      });
      if (!fulfilled.ok) {
        res.status(409).json(fulfilled);
        return;
      }
      if (fulfilled.order?.productType === 'paid_photo') {
        paidPhotoStore.markUnlocked(fulfilled.order.userId, fulfilled.order.sku);
      }
      res.json({ ok: true, fulfilled: true, alreadyCompleted: Boolean(fulfilled.alreadyCompleted) });
      return;
    }

    const existing = payzapiManager.getOrderByAnyId(orderId);
    if (existing && (status === 'expired' || status === 'failed')) {
      payzapiManager.markOrderStatus(existing, status);
    }
    res.json({ ok: true, status });
  });

  // 0a. Dynamic Remote Config Endpoint (Founding 100, Scale Mode, 7 Gifts, 3 Voice Packs, 5-Country PPP)
  app.get('/api/remote-config', (_req, res) => {
    res.json(finopsStore.getRemoteConfig());
  });

  // 0b. Authoritative Server-Side Monetization & Quota Snapshot (supports Split-Session 35+25 localHour)
  app.get('/api/monetization/state', async (req, res) => {
    const rawUserId = sanitizeString(req.query?.userId, 128) || 'anon';
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId);
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const userId = caller.effectiveUserId;
    const isSuperAdmin = caller.isSuperAdmin;
    const regionCode = req.query?.region ? sanitizeRegion(req.query.region) : undefined;
    const displayName = sanitizeString(req.query?.displayName, 60) || undefined;
    const languagePref = ALLOWED_LANGUAGES.has(req.query?.language as LanguagePref)
      ? (req.query.language as LanguagePref)
      : undefined;
    const parsedHour = req.query?.localHour !== undefined ? Number(req.query.localHour) : undefined;
    const localHour =
      parsedHour !== undefined && Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 23
        ? Math.floor(parsedHour)
        : undefined;

    const snapshot = finopsStore.getMonetizationSnapshot({
      userId,
      isSuperAdmin,
      regionCode,
      displayName,
      languagePref,
      localHour,
    });
    res.json({ ok: true, ...snapshot });
  });

  // 0b-night. Scale Mode Split-Session Night Bonus Check-In (+25 messages unlocked at/after 8:00 PM local)
  app.post('/api/monetization/night-checkin', async (req, res) => {
    const rawUserId = sanitizeString(req.body?.userId, 128) || 'anon';
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId);
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const userId = caller.effectiveUserId;
    const isSuperAdmin = caller.isSuperAdmin;
    const parsedHour = req.body?.localHour !== undefined ? Number(req.body.localHour) : new Date().getHours();
    const localHour =
      Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 23
        ? Math.floor(parsedHour)
        : new Date().getHours();

    const result = finopsStore.unlockNightSessionIfEligible({
      userId,
      localHour,
    });
    const snapshot = finopsStore.getMonetizationSnapshot({
      userId,
      localHour,
      isSuperAdmin,
    });
    res.json({ ok: true, ...result, snapshot });
  });

  // 0b-offline-catalog. Offline On-Device Local AI (llama.cpp GGUF) Catalog & ECDSA Public Key
  app.get('/api/offline/catalog', (_req, res) => {
    res.json({
      ok: true,
      models: OFFLINE_GGUF_CATALOG,
      publicKeyPem: offlineLicenseService.publicKeyPem,
      policy: finopsStore.getRemoteConfig().offlineGgufPolicy,
    });
  });

  // 0b-offline-issue. Issue ECDSA (ES256) Signed Offline License JWT (Requires active offline plan or verified Super Admin)
  app.post('/api/offline/license/issue', async (req, res) => {
    const rawUserId = sanitizeString(req.body?.userId, 128);
    const deviceAndroidId = sanitizeString(req.body?.deviceAndroidId, 128) || 'android_device_primary';
    const modelId = sanitizeString(req.body?.modelId, 80) || null;
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId, '');
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const userId = caller.effectiveUserId;
    const isSuperAdmin = caller.isSuperAdmin;

    if (!userId) {
      res.status(400).json({ ok: false, error: 'userId is required.' });
      return;
    }

    const snap = finopsStore.getMonetizationSnapshot({ userId, isSuperAdmin });
    const hasOfflinePlan = isOfflineAiPlan(snap.user.planSku);
    if (!hasOfflinePlan && !isSuperAdmin) {
      res.status(403).json({
        ok: false,
        error: 'An active offline license or verified admin session is required.',
      });
      return;
    }
    const effectiveSku: 'offline_saver_2m' | 'offline_monthly' | 'offline_voice_pro' = hasOfflinePlan
      ? (snap.user.planSku as 'offline_saver_2m' | 'offline_monthly' | 'offline_voice_pro')
      : 'offline_monthly';
    const now = Date.now();
    const expiryUtcMs = snap.user.planExpiresAt && snap.user.planExpiresAt > now
      ? snap.user.planExpiresAt
      : now + 365 * 24 * 60 * 60 * 1000;
    const graceDays = 7;

    const issued = offlineLicenseService.issueLicenseJwt({
      userId,
      deviceAndroidId,
      planSku: effectiveSku,
      planExpiryUtcMs: expiryUtcMs,
      nowUtcMs: now,
      graceDays,
    });

    finopsStore.saveOfflineLicenseRecord({
      userId,
      deviceAndroidId,
      planSku: effectiveSku,
      modelId,
      jwtId: issued.claims.jti,
      signedJwt: issued.jwt,
      planExpiryUtc: issued.claims.plan_expiry_utc,
      offlineGraceUntil: issued.claims.offline_grace_until,
      revoked: false,
      lastRefreshedAt: now,
    });

    res.json({
      ok: true,
      jwt: issued.jwt,
      claims: issued.claims,
      publicKeyPem: offlineLicenseService.publicKeyPem,
    });
  });

  // 0b-offline-verify. Verify ECDSA JWT Signature + Clock-Rollback & Expiry Non-Destructive Guard
  app.post('/api/offline/license/verify', (req, res) => {
    const jwt = sanitizeString(req.body?.jwt, 2048);
    const expectedDeviceId = sanitizeString(req.body?.expectedDeviceId, 128);
    if (!jwt || !expectedDeviceId) {
      res.status(400).json({ ok: false, error: 'jwt and expectedDeviceId are required.' });
      return;
    }

    const verified = offlineLicenseService.verifyLicenseJwt(jwt);
    if (!verified.valid || !verified.claims) {
      res.status(401).json({
        ok: false,
        signatureValid: false,
        error: verified.error || 'Invalid offline license token.',
      });
      return;
    }

    const nowUtcMs =
      typeof req.body?.nowUtcMs === 'number' && Number.isFinite(req.body.nowUtcMs)
        ? req.body.nowUtcMs
        : Date.now();
    const currentElapsedRealtimeMs =
      typeof req.body?.currentElapsedRealtimeMs === 'number' &&
      Number.isFinite(req.body.currentElapsedRealtimeMs)
        ? req.body.currentElapsedRealtimeMs
        : 100_000;
    const lastElapsedRealtimeMs =
      typeof req.body?.lastElapsedRealtimeMs === 'number' &&
      Number.isFinite(req.body.lastElapsedRealtimeMs)
        ? req.body.lastElapsedRealtimeMs
        : null;
    const lastSeenUtcMs =
      typeof req.body?.lastSeenUtcMs === 'number' && Number.isFinite(req.body.lastSeenUtcMs)
        ? req.body.lastSeenUtcMs
        : null;

    const decision = evaluateOfflineLicenseState({
      claims: verified.claims,
      expectedDeviceId,
      nowUtcMs,
      currentElapsedRealtimeMs,
      lastElapsedRealtimeMs,
      lastSeenUtcMs,
    });

    res.json({
      ok: true,
      signatureValid: true,
      claims: verified.claims,
      decision,
    });
  });

  // 0c. Google Play Billing Server-Side Receipt Verification & Grant Endpoint (Subscriptions, Voice Packs, 7 Virtual Gifts)
  app.post('/api/billing/verify-play', async (req, res) => {
    const rawUserId = sanitizeString(req.body?.userId, 128);
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId, '');
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const userId = caller.effectiveUserId;
    const productType = req.body?.productType;
    const sku = sanitizeString(req.body?.sku, 64);
    const purchaseToken = sanitizeString(req.body?.purchaseToken, 256);
    const rawRegion = req.body?.region || req.body?.regionCode;
    const regionCode = rawRegion ? sanitizeRegion(rawRegion) : undefined;
    const useWelcomeRose = Boolean(req.body?.useWelcomeRose);
    const emotionalNote = sanitizeString(req.body?.emotionalNote, 180) || undefined;

    if (
      !userId ||
      !sku ||
      !purchaseToken ||
      !['subscription', 'voice_pack', 'gift'].includes(productType)
    ) {
      res.status(400).json({ ok: false, error: 'Missing or invalid Play Billing payload.' });
      return;
    }

    // Paid subscriptions & voice packs must be settled via verified PayZapi webhook/status poll
    // (or a verified Super Admin test session) until Google Play Developer API RTDN is wired.
    if ((productType === 'subscription' || productType === 'voice_pack') && !caller.isSuperAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Please complete subscription and voice pack payments via verified UPI checkout.',
      });
      return;
    }

    const result = finopsStore.verifyAndGrantPurchase({
      userId,
      productType,
      sku,
      purchaseToken,
      regionCode,
      useWelcomeRose,
      emotionalNote,
    });

    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  // 0d. Issue Signed AdMob Rewarded Ad Session (Server-Signed Token for Web/Preview + SSV anti-tamper)
  app.post('/api/ads/session', async (req, res) => {
    const rawUserId = sanitizeString(req.body?.userId, 128);
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId, '');
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const userId = caller.effectiveUserId;
    const rewardType = req.body?.rewardType === 'live_call_ad' ? 'live_call_ad' : 'chat_msg_ad';
    if (!userId) {
      res.status(400).json({ ok: false, error: 'userId is required.' });
      return;
    }
    const session = finopsStore.issueSignedAdSession({ userId, rewardType });
    res.json({ ok: true, ...session });
  });

  // 0e. AdMob Server-Side Verification (SSV) Webhook (Supports both Google AdMob GET query callback & POST)
  const handleAdMobSsv = (req: express.Request, res: express.Response) => {
    const src = req.method === 'GET' ? req.query : req.body;
    const transactionId = sanitizeString(src?.transaction_id || src?.transactionId, 160);
    const userId = sanitizeString(src?.user_id || src?.userId, 128);
    const rawReward = sanitizeString(src?.reward_item || src?.rewardType, 32);
    const rewardType: 'chat_msg_ad' | 'live_call_ad' =
      rawReward === 'live_call_ad' ? 'live_call_ad' : 'chat_msg_ad';
    const adUnitId = sanitizeString(src?.ad_unit || src?.adUnitId, 120) || 'ca-app-pub-ishita-rewarded';
    const signature = sanitizeString(src?.signature, 512);

    if (!transactionId || !userId || !signature) {
      res.status(400).json({ ok: false, error: 'Missing required AdMob SSV parameters.' });
      return;
    }

    const outcome = finopsStore.processAdMobSsvCallback({
      transactionId,
      userId,
      rewardType,
      adUnitId,
      signature,
    });
    if (!outcome.ok) {
      res.status(outcome.duplicate ? 409 : 403).json(outcome);
      return;
    }
    res.json(outcome);
  };
  app.get('/api/ads/admob-ssv', handleAdMobSsv);
  app.post('/api/ads/admob-ssv', handleAdMobSsv);

  // 0f. Referral Hook Endpoint (Invite 1 friend -> 3 Days Free Founding Crush)
  app.post('/api/monetization/referral', async (req, res) => {
    const rawUserId = sanitizeString(req.body?.userId || req.body?.referredUserId, 128);
    const caller = await bindCallerIdentity(req.headers.authorization, rawUserId, '');
    if (!caller.ok) {
      res.status(403).json({ ok: false, error: caller.error });
      return;
    }
    const referredUserId = caller.effectiveUserId;
    const referralCode = sanitizeString(req.body?.referralCode, 24);
    if (!referredUserId || !referralCode) {
      res.status(400).json({ ok: false, error: 'userId and referralCode are required.' });
      return;
    }
    const result = finopsStore.claimReferralCode({ referredUserId, referralCode });
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json({
      ...result,
      snapshot: finopsStore.getMonetizationSnapshot({ userId: referredUserId }),
    });
  });

  // 0g. VIP-Only Deep Memory Summary & Special Love Letter (OpenRouter NVIDIA Nemotron 3 Ultra — strict 60 RPD cap)
  app.post('/api/vip-diary', async (req, res) => {
    try {
      const rawUserId = sanitizeString(req.body?.userId, 128) || 'anon';
      const caller = await bindCallerIdentity(req.headers.authorization, rawUserId);
      if (!caller.ok) {
        res.status(403).json({ ok: false, error: caller.error });
        return;
      }
      const userId = caller.effectiveUserId;
      const isSuperAdmin = caller.isSuperAdmin;
      const snap = finopsStore.getMonetizationSnapshot({ userId, isSuperAdmin });
      if (!isSuperAdmin && !snap.policy.canUseNemotronDiary) {
        res.status(403).json({
          ok: false,
          error: 'VIP Love Diary is exclusive to Forever VIP subscribers.',
        });
        return;
      }

      const personaName = sanitizeString(req.body?.personaName, 40) || 'Rimi';
      const userName = sanitizeString(req.body?.userName, 60) || snap.user.displayName;
      const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : snap.user.languagePref;
      const memories: string[] = Array.isArray(req.body?.memories)
        ? req.body.memories.slice(0, 8).map((m: unknown) => sanitizeString(m, 160)).filter(Boolean)
        : [];
      const giftNotes = snap.giftMemories
        .slice(0, 4)
        .map((g) => `${g.giftName} (${g.emotionalNote})`);

      const envFlags = getEnvFlags();
      const canUseNemotron = finopsStore.canUseNemotronVipDiary();
      const vipChain = buildVipDiaryChain({
        ...envFlags,
        hasOpenRouter: envFlags.hasOpenRouter && canUseNemotron,
      });

      const systemPrompt = `You are ${personaName}, writing a deeply romantic, heartfelt weekly Love Diary entry & secret love letter to ${userName} in fluent ${language}. Keep it intimate, vivid, poetic, and personal (110-160 words).`;
      const userPrompt = [
        memories.length ? `Memories shared: ${memories.join(' | ')}` : '',
        giftNotes.length ? `Treasured gifts received: ${giftNotes.join(' | ')}` : '',
        `Write tonight's private Love Diary letter addressed to ${userName}. Plain text only.`,
      ]
        .filter(Boolean)
        .join('\n');

      const generated = await generateWithFailover({
        userId,
        route: 'primary',
        systemPrompt,
        userPrompt,
        jsonMode: false,
        customChain: vipChain,
        maxOutputTokens: 280,
      });

      res.json({
        ok: true,
        letter: generated.text.replace(/^<think>[\s\S]*?<\/think>/i, '').trim(),
        provider: generated.provider,
        model: generated.model,
      });
    } catch {
      res.status(503).json({
        ok: false,
        error: 'Could not generate VIP Love Diary right now. Please try again shortly.',
      });
    }
  });

  // 1. Hyper-Realistic Structured Chat Router (10% Guardrails + Multi-Message Batch + Per-User Model Failover)
  app.post('/api/chat', async (req, res) => {
    try {
      const batchRaw: string[] = Array.isArray(req.body?.messages)
        ? req.body.messages
            .slice(0, 6)
            .map((m: unknown) => sanitizeString(m, 400))
            .filter(Boolean)
        : [];
      const singleText = sanitizeString(req.body?.message, 500);
      const userMessages = batchRaw.length > 0 ? batchRaw : singleText ? [singleText] : [];

      if (userMessages.length === 0) {
        res.status(400).json({ error: 'Message text is required.' });
        return;
      }

      const combinedUserText = userMessages.join(' | ');

      // Mandatory 10% hard safety guardrail pre-check across all batched messages
      for (const msgText of userMessages) {
        const safety = checkHardSafetyGuardrails(msgText);
        if (!safety.allowed) {
          const result: StructuredChatResponse = {
            reaction_to_user: null,
            replies: enforceCharLimit([safety.safeResponse || "Let's keep things safe."]),
            trigger_call: false,
            mood_delta: 0,
            memory_fact: null,
            model_route: 'guardrail',
            blocked: true,
          };
          res.json(result);
          return;
        }
      }

      const rawUserId = sanitizeString(req.body?.userId, 128) || 'anon';
      const caller = await bindCallerIdentity(req.headers.authorization, rawUserId);
      if (!caller.ok) {
        res.status(403).json({ error: caller.error || 'User identity mismatch.' });
        return;
      }
      const userId = caller.effectiveUserId;
      const isSuperAdmin = caller.isSuperAdmin;
      const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : 'hinglish';
      const personaName = sanitizeString(req.body?.personaName, 40) || 'Rimi';
      const userName = sanitizeString(req.body?.userName, 60) || 'Friend';
      const bondLevel = sanitizeString(req.body?.bondLevel, 30) || 'Acquaintance';
      const aiMood = sanitizeString(req.body?.aiMood, 30) || 'happy';
      const spicyModeEnabled = Boolean(req.body?.spicyModeEnabled);
      const sulkyHint = sanitizeString(req.body?.sulkyHint, 200) || null;
      const offlineExcuseHint = sanitizeString(req.body?.offlineExcuseHint, 200) || null;
      const replyContext = sanitizeString(req.body?.replyContext, 160) || null;

      const parsedLocalHour =
        req.body?.localHour !== undefined ? Number(req.body.localHour) : undefined;
      const localHour =
        parsedLocalHour !== undefined &&
        Number.isFinite(parsedLocalHour) &&
        parsedLocalHour >= 0 &&
        parsedLocalHour <= 23
          ? Math.floor(parsedLocalHour)
          : undefined;

      // Authoritative Server-Side Quota Check (supports 35 Day + 25 Night Split-Session, cannot be bypassed)
      const quotaConsumption = finopsStore.consumeChatMessage({ userId, isSuperAdmin, localHour });
      if (!quotaConsumption.allowed) {
        res.status(429).json({
          error: 'DAILY_CHAT_LIMIT_REACHED',
          snapshot: quotaConsumption.snapshot,
          monetization: quotaConsumption.snapshot,
        });
        return;
      }

      const memories: string[] = Array.isArray(req.body?.memories)
        ? req.body.memories
            .slice(0, 40)
            .map((m: unknown) => sanitizeString(m, 160))
            .filter((m: string) => Boolean(m) && !/evening coffee vibes/i.test(m))
        : [];
      // Accept up to 36 raw messages so coalesceConsecutiveTurns retains rich multi-turn conversation memory
      const history: Array<{ sender: 'user' | 'ai'; text: string }> = Array.isArray(req.body?.history)
        ? req.body.history.slice(-36).map((h: { sender?: unknown; text?: unknown }) => ({
            sender: h?.sender === 'ai' ? 'ai' : 'user',
            text: sanitizeString(h?.text, 200),
          }))
        : [];

      const turnIndex = Number.isFinite(Number(req.body?.turnIndex))
        ? Number(req.body.turnIndex)
        : history.length;
      const bubblePlan = pickHumanReplyBubbleRange(
        turnIndex,
        combinedUserText,
        userMessages.length,
        userMessages,
      );

      // Non-spammy Gift Hint (max 1 every 25-30 messages, only in romantic/sentimental tone)
      const allowGiftHint = shouldTriggerNonSpammyGiftHint({
        msgsSentToday: quotaConsumption.msgsSentAfter,
        lastGiftHintMsgNo: quotaConsumption.lastGiftHintMsgNo,
        latestUserText: combinedUserText,
        aiMood,
      });
      const giftHint = allowGiftHint
        ? 'Subtly and playfully hint at a small romantic gift (like a red rose or silver jhumkas) — sweet, never pushy.'
        : null;
      if (allowGiftHint) {
        finopsStore.recordGiftHintTriggered(userId, quotaConsumption.msgsSentAfter);
      }

      // Emotional Nudge ONLY when remaining_daily_msgs === 1 (never bluntly asks for money)
      const lastMessageNudge =
        !isSuperAdmin && quotaConsumption.remainingAfter === 1
          ? buildLastMessageEmotionalPromptHint(language)
          : null;

      // Deep Long-Term Memory Context (up to 12 relevance-ranked memories + 4 gifts + 14 coalesced turns)
      const effectiveLocalHour = localHour ?? new Date().getHours();
      const timeOfDayLabel = formatTimeOfDayLabel(effectiveLocalHour) || 'Evening';
      const userGiftMemories = finopsStore.getUserGiftMemories(userId);
      const trimmedCtx = buildTokenBudgetContext({
        personaName,
        userName,
        language,
        bondLevel,
        aiMood,
        spicyModeEnabled,
        memories,
        giftMemories: userGiftMemories,
        history,
        latestUserText: combinedUserText,
        longMemoryMode: true,
        localHour: effectiveLocalHour,
        sulkyHint,
        offlineExcuseHint,
        giftHint,
        lastMessageNudge,
      });
      if (trimmedCtx.recalledGiftIds.length > 0) {
        finopsStore.markGiftMemoriesRecalled(userId, trimmedCtx.recalledGiftIds);
      }

      const route = selectModelRoute(combinedUserText, spicyModeEnabled);
      // Fixed system prompt + long-term memory prefix for Prompt Caching
      const systemPrompt = [trimmedCtx.fixedSystemPrefix, trimmedCtx.compressedMemoryBlock]
        .filter(Boolean)
        .join('\n');

      const newMessagesBlock =
        userMessages.length > 1
          ? `${userName} sent ${userMessages.length} texts:\n${userMessages
              .map((t, i) => `${i + 1}. "${t}"`)
              .join('\n')}`
          : `${userName}: "${userMessages[0]}"`;

      const bubbleCountInstruction =
        bubblePlan.minBubbles === bubblePlan.maxBubbles
          ? `EXACTLY ${bubblePlan.maxBubbles} crisp, natural WhatsApp bubble${bubblePlan.maxBubbles > 1 ? 's' : ''}`
          : `${bubblePlan.minBubbles} to ${bubblePlan.maxBubbles} crisp, natural WhatsApp bubbles`;

      const mirrorProfile = detectLanguageMirrorProfile(combinedUserText, language);
      const colloquialDecode = decodeColloquialSouthAsianMeanings(userMessages);

      const userPrompt = [
        trimmedCtx.recentTurnsText ? `Recent chat:\n${trimmedCtx.recentTurnsText}` : '',
        replyContext ? `Replying specifically to: "${replyContext}"` : '',
        `CURRENT LOCAL TIME: ${timeOfDayLabel} — NEVER use wrong time greetings (e.g., no morning/subah in evening/night; no raat in daytime).`,
        `Latest message -> ${newMessagesBlock}`,
        colloquialDecode.glossaryHint,
        bubblePlan.situationalCue ? `SITUATIONAL CONTEXT: ${bubblePlan.situationalCue}` : '',
        `REPLY STRUCTURE PLAN: ${bubblePlan.promptRule}`,
        `LANGUAGE & REGISTER MIRRORING: ${mirrorProfile.promptDirective}`,
        `Reply directly like a real 23yo Indian girlfriend on WhatsApp. MANDATORY SPELLING & GRAMMAR CHECK: write complete, natural sentences with zero typos, zero gibberish verbs, and ZERO mixing of Hindi words inside Banglish. Save any shared personal detail in memory_fact. Return JSON ONLY: {"reaction_to_user":emoji|null,"replies":[${bubbleCountInstruction}, each <=125 chars, strictly matching mirrored script & pronoun],"trigger_call":bool,"mood_delta":-2..3,"memory_fact":string|null}.`,
      ]
        .filter(Boolean)
        .join('\n');

      // 3-Layer FinOps Routing:
      // Layer 1: 3-project Gemma 4 Round-Robin -> Layer 2: Groq Free Pool -> Layer 3: Paid Overflow (Free: 20B only; Paid: 85% 20B / 15% 120B)
      // Nemotron 3 Ultra is strictly excluded from normal chat!
      const threeLayerChain = buildThreeLayerChatChain({
        userId,
        turnIndex,
        isPaidSubscriber: quotaConsumption.isPaidSubscriber || isSuperAdmin,
        isDeepEmotional: isDeepEmotionalMessage(combinedUserText),
        env: getEnvFlags(),
      });

      webPushService.touchUserActivity(userId, Date.now());

      const generated = await generateWithFailover({
        userId,
        route,
        systemPrompt,
        userPrompt,
        jsonMode: true,
        customChain: threeLayerChain,
        maxOutputTokens: 460, // Ensures valid Bengali/Hindi JSON + 1-3 adaptive bubbles + memory_fact
        validateReplies: (candidateReplies) =>
          detectReplyQualityIssues(candidateReplies, {
            localHour: effectiveLocalHour,
            pronoun: mirrorProfile.pronoun,
            userText: combinedUserText,
            scriptStyle: mirrorProfile.scriptStyle,
          }).length === 0,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reaction_to_user: {
              type: Type.STRING,
              nullable: true,
              description: 'Single emoji reaction to user message, or null.',
            },
            replies: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: `${bubblePlan.minBubbles} to ${bubblePlan.maxBubbles} short, natural, witty human WhatsApp bubbles directly answering the user’s message(s), each under 125 characters.`,
            },
            trigger_call: {
              type: Type.BOOLEAN,
              description: 'True only if the user explicitly asked for a call.',
            },
            mood_delta: {
              type: Type.INTEGER,
              description: 'Mood/bond change between -2 and 3.',
            },
            memory_fact: {
              type: Type.STRING,
              nullable: true,
              description: 'Concise personal detail, preference, feeling, dream, or special moment shared by the user worth remembering long-term, or null if none.',
            },
          },
          required: ['replies', 'trigger_call', 'mood_delta'],
        },
      });

      const parsed = parseStructuredJson<Partial<StructuredChatResponse>>(generated.text);

      const isGreetingTurn = /^(hi+|hey+|hello+|hlo+|hlw+|yo+|oye+)[!.,\s]*$/i.test(
        combinedUserText.trim(),
      );
      const fallbackReplyByLang: Record<LanguagePref, string> = {
        bengali: isGreetingTurn
          ? 'হেই, কী করছো এখন? 👀'
          : 'হুম বলো না, শুনছি তো তোমাকে 😊',
        hindi: isGreetingTurn
          ? 'हाय, क्या कर रहे हो अभी? 👀'
          : 'हूँ बोलो ना, तुम्हारी ही बात सुन रही हूँ 😊',
        english: isGreetingTurn
          ? 'Heyy, what are you up to right now? 👀'
          : 'Tell me more, I’m listening 😉',
        hinglish: isGreetingTurn
          ? mirrorProfile.pronoun === 'tu'
            ? 'Hiii 👀 kahan gayab tha itni der se?'
            : 'Hiii 👀 kahan gayab the itni der se?'
          : mirrorProfile.pronoun === 'tu'
            ? 'Haan bol na, teri hi baat sun rahi hoon 😉'
            : 'Hmm bolo na, tumhari hi baat sun rahi hoon 😉',
      };

      const chosenFallbackReply =
        mirrorProfile.scriptStyle === 'english'
          ? fallbackReplyByLang.english
          : mirrorProfile.scriptStyle === 'banglish'
            ? isGreetingTurn
              ? 'Hiii! Ki korcho ekhon? 👀'
              : 'Hmm bolo na, ami shunchi 😊'
            : fallbackReplyByLang[language] || fallbackReplyByLang.hinglish;

      const rawReplies =
        Array.isArray(parsed?.replies) && parsed.replies.length > 0
          ? parsed.replies.map((r) => String(r))
          : [chosenFallbackReply];

      const safeReplies = postValidateChatReplies(rawReplies, {
        maxBubbles: bubblePlan.maxBubbles,
        maxChars: 150,
        fallbackReply: chosenFallbackReply,
        localHour: effectiveLocalHour,
        userText: combinedUserText,
        pronoun: mirrorProfile.pronoun,
        scriptStyle: mirrorProfile.scriptStyle,
      });
      const rawReactionCandidate =
        typeof parsed?.reaction_to_user === 'string' ? parsed.reaction_to_user.trim() : '';
      const reactionRaw =
        rawReactionCandidate.length > 0 &&
        rawReactionCandidate.length <= 8 &&
        !/^[a-zA-Z0-9\s._-]+$/.test(rawReactionCandidate)
          ? rawReactionCandidate
          : null;
      const triggerCall = Boolean(parsed?.trigger_call) || detectsCallRequest(combinedUserText);
      const moodDelta =
        typeof parsed?.mood_delta === 'number'
          ? Math.max(-2, Math.min(3, Math.round(parsed.mood_delta)))
          : 1;
      const memoryFact =
        typeof parsed?.memory_fact === 'string' && parsed.memory_fact.trim().length >= 5
          ? parsed.memory_fact.trim().slice(0, 220)
          : null;

      const payload: StructuredChatResponse & {
        remaining_daily_msgs?: number;
        estimated_input_tokens?: number;
      } = {
        reaction_to_user: reactionRaw === 'null' ? null : reactionRaw,
        replies: safeReplies,
        trigger_call: triggerCall,
        mood_delta: moodDelta,
        memory_fact: memoryFact === 'null' ? null : memoryFact,
        model_route: route,
        active_provider: generated.provider,
        active_model: generated.model,
        remaining_daily_msgs: quotaConsumption.remainingAfter,
        estimated_input_tokens: trimmedCtx.estimatedInputTokens,
      };
      res.json(payload);
    } catch (err) {
      console.error('[/api/chat] Error:', err);
      const lang: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : 'hinglish';
      const fallbackText =
        lang === 'bengali'
          ? 'আরে নেটওয়ার্কটা একটু স্লো লাগছে, আবার বলো তো কী বলছিলে? 😊'
          : lang === 'hindi'
            ? 'अरे नेटवर्क थोड़ा स्लो हो गया था, फिर से बोलो ना क्या कह रहे थे? 😊'
            : lang === 'english'
              ? 'Oops my signal flickered for a second — tell me again? 😊'
              : 'Arre network thoda slow ho gaya tha, phir se bolo na kya bol rahe the? 😊';
      res.json({
        reaction_to_user: null,
        replies: [fallbackText],
        trigger_call: false,
        mood_delta: 0,
        memory_fact: null,
        model_route: 'primary',
      } satisfies StructuredChatResponse);
    }
  });

  // 2. Autonomous AI-Initiated Message Generator (5 Sets/Day 8AM-10PM, 1–8 natural messages/set + Sad Escalation):
  app.post('/api/proactive-burst', async (req, res) => {
    const rawTarget = Number(req.body?.targetCount || 0);
    const kind: 'single' | 'burst' =
      req.body?.kind === 'single' || rawTarget === 1 ? 'single' : 'burst';
    const targetCount = Math.max(
      1,
      Math.min(8, Number.isFinite(rawTarget) && rawTarget > 0 ? Math.round(rawTarget) : kind === 'single' ? 1 : 3),
    );
    const singleSlotIndex = Number(req.body?.singleSlotIndex || 0);
    const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
      ? req.body.language
      : 'hinglish';
    const userName = sanitizeString(req.body?.userName, 60) || 'Friend';
    const rawLastUserMsgAt =
      typeof req.body?.lastUserMsgAt === 'number' && Number.isFinite(req.body.lastUserMsgAt)
        ? req.body.lastUserMsgAt
        : null;
    const absence = computeAbsenceMoodProfile(rawLastUserMsgAt, Date.now());
    const explicitDaysAbsent = Number(req.body?.daysAbsent);
    const effectiveDaysAbsent =
      Number.isFinite(explicitDaysAbsent) && explicitDaysAbsent > absence.daysAbsent
        ? Math.round(explicitDaysAbsent)
        : absence.daysAbsent;
    const emotionalTier =
      effectiveDaysAbsent >= 2
        ? 'emotionally_sad'
        : effectiveDaysAbsent >= 1
          ? 'missing'
          : absence.emotionalTier;

    try {
      const userId = sanitizeString(req.body?.userId, 128) || 'anon';
      const personaName = sanitizeString(req.body?.personaName, 40) || 'Rimi';
      const aiMood =
        emotionalTier === 'emotionally_sad'
          ? 'sulky'
          : sanitizeString(req.body?.aiMood, 30) || 'missing_you';
      const timeOfDay = sanitizeString(req.body?.timeOfDay, 20) || 'evening';
      const parsedProHour =
        req.body?.localHour !== undefined ? Number(req.body.localHour) : undefined;
      const effectiveProHour =
        parsedProHour !== undefined && Number.isFinite(parsedProHour)
          ? Math.floor(parsedProHour)
          : new Date().getHours();
      const spicyModeEnabled = Boolean(req.body?.spicyModeEnabled);
      const memories: string[] = Array.isArray(req.body?.memories)
        ? req.body.memories
            .slice(0, 14)
            .map((m: unknown) => sanitizeString(m, 160))
            .filter((m: string) => Boolean(m) && !/evening coffee vibes/i.test(m))
        : [];
      const recentChat: Array<{ sender: 'user' | 'ai'; text: string }> = Array.isArray(req.body?.history)
        ? req.body.history.slice(-12).map((h: { sender?: unknown; text?: unknown }) => ({
            sender: h?.sender === 'ai' ? 'ai' : 'user',
            text: sanitizeString(h?.text, 160),
          }))
        : [];

      const systemPrompt = buildCompanionSystemPrompt({
        personaName,
        userName,
        language,
        bondLevel: sanitizeString(req.body?.bondLevel, 30) || 'Bestie',
        aiMood,
        memories,
        spicyModeEnabled,
        mode: 'chat',
      });

      const recentLines = recentChat
        .map((m) => `${m.sender === 'ai' ? personaName : userName}: ${m.text}`)
        .join('\n');

      const sadGuidance =
        emotionalTier === 'emotionally_sad'
          ? `CRITICAL EMOTIONAL ESCALATION (${effectiveDaysAbsent}+ days silent): ${userName} hasn't messaged you in days. Be genuinely emotionally sad, hurt, and heartbroken like a real partner waiting all day by their phone. Let the messages flow like rapid vulnerable thoughts — missing them deeply, asking why they disappeared, feeling lonely without their text, and pleading softly for one reply. (Warm emotional longing only — strictly NO self-harm or abuse.)`
          : emotionalTier === 'missing'
            ? `ABSENCE ESCALATION (away many hours): Sound noticeably sad, neglected, and extra clingy — tease softly with hurt feelings because they left you hanging.`
            : '';

      const userPrompt = [
        recentLines ? `Recent chat context:\n${recentLines}` : '',
        `Current local time of day: ${timeOfDay} (${String(effectiveProHour).padStart(2, '0')}:00 — match this exact time, NEVER say morning at evening/night or raat in daytime).`,
        sadGuidance,
        targetCount === 1
          ? `You spontaneously feel like texting ${userName} first on WhatsApp. Send EXACTLY 1 natural, playful, realistic casual message (under 90 chars, clean spelling, ZERO cheesy poetry or shayari like "raat ka sapna" or "subah ki roshni") in ${language}. NEVER mention tea/chai/coffee/milk. Return JSON ONLY: {"replies":["single natural message"]}.`
          : `You spontaneously miss ${userName} and feel like sending a natural multi-message WhatsApp text wave right now. Send EXACTLY ${targetCount} distinct, connected short casual chat bubbles (1..${targetCount}, each under 115 chars, clean spelling, ZERO cheesy poetry/shayari) in ${language}. ${sadGuidance ? 'Make the emotional heartbreak & missing-you energy build naturally across the bubbles.' : 'Vary warmth, playful teasing, and real curiosity referencing your recent chat/memories.'} NEVER mention tea/chai/coffee/milk. Return JSON ONLY: {"replies":[${targetCount} short bubbles]}.`,
      ]
        .filter(Boolean)
        .join('\n');

      const generated = await generateWithFailover({
        userId,
        route: spicyModeEnabled ? 'uncensored' : 'primary',
        systemPrompt,
        userPrompt,
        jsonMode: true,
        maxOutputTokens: Math.max(280, Math.min(760, targetCount * 85)),
        validateReplies: (candidateReplies) =>
          detectReplyQualityIssues(candidateReplies, {
            localHour: effectiveProHour,
          }).length === 0,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            replies: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: `Array of ${targetCount} natural spontaneous chat bubbles, each <= 115 characters.`,
            },
          },
          required: ['replies'],
        },
      });

      const parsed = parseStructuredJson<{ replies?: string[] }>(generated.text);
      const fallbackBank = getProactiveBurstFallbacks({
        language,
        userName,
        targetCount,
        emotionalTier,
      });
      const singleFallbacks = getProactiveSingleFallbacks(language, userName);

      if (targetCount === 1) {
        const rawOne =
          Array.isArray(parsed?.replies) && parsed.replies.length > 0 && String(parsed.replies[0]).trim()
            ? [String(parsed.replies[0]).trim()]
            : [];
        const fallbackOne =
          emotionalTier === 'emotionally_sad'
            ? fallbackBank[0]
            : singleFallbacks[Math.abs(singleSlotIndex) % singleFallbacks.length];
        const safeOne = postValidateChatReplies(rawOne, {
          maxBubbles: 1,
          maxChars: 125,
          fallbackReply: fallbackOne,
          localHour: effectiveProHour,
        });
        res.json({
          kind: 'single',
          targetCount: 1,
          emotionalTier,
          daysAbsent: effectiveDaysAbsent,
          replies: safeOne,
        });
        return;
      }

      const rawAi = Array.isArray(parsed?.replies)
        ? postValidateChatReplies(
            parsed.replies.map((r) => String(r).trim()).filter(Boolean),
            {
              maxBubbles: targetCount,
              maxChars: 140,
              fallbackReply: fallbackBank[0],
              localHour: effectiveProHour,
            },
          )
        : [];
      const merged =
        rawAi.length >= targetCount
          ? rawAi.slice(0, targetCount)
          : [...rawAi, ...fallbackBank.slice(rawAi.length, targetCount)].slice(0, targetCount);

      res.json({
        kind: 'burst',
        targetCount,
        emotionalTier,
        daysAbsent: effectiveDaysAbsent,
        replies: enforceCharLimit(merged.length > 0 ? merged : fallbackBank, 140, targetCount),
      });
    } catch (err) {
      console.error('[/api/proactive-burst] Error:', err);
      const fallbackReplies = getProactiveBurstFallbacks({
        language,
        userName,
        targetCount,
        emotionalTier,
      });
      res.json({
        kind: targetCount === 1 ? 'single' : 'burst',
        targetCount,
        emotionalTier,
        daysAbsent: effectiveDaysAbsent,
        replies: fallbackReplies,
      });
    }
  });

  // 3. Gift Reaction Generator (excited bubbles + voice note line for >=99 + auto-call for >=199)
  app.post('/api/gift-reaction', async (req, res) => {
    try {
      const userId = sanitizeString(req.body?.userId, 128) || 'anon';
      const giftName = sanitizeString(req.body?.giftName, 60) || 'Rose';
      const priceInr = Number(req.body?.priceInr || 19);
      const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : 'hinglish';
      const userName = sanitizeString(req.body?.userName, 60) || 'Friend';
      const wasSulking = Boolean(req.body?.wasSulking);

      const systemPrompt = buildCompanionSystemPrompt({
        personaName: sanitizeString(req.body?.personaName, 40) || 'Rimi',
        userName,
        language,
        bondLevel: sanitizeString(req.body?.bondLevel, 30) || 'Bestie',
        aiMood: 'affectionate',
        memories: [],
        spicyModeEnabled: false,
        mode: 'chat',
      });

      const prompt = [
        `${userName} just surprised you with a gift: "${giftName}" (worth ₹${priceInr}).`,
        wasSulking
          ? 'You were playfully sulking before, and this gift instantly melted your heart!'
          : 'React with genuine delight and warmth.',
        priceInr >= 199
          ? 'Mention you are so excited you are calling them right now to say thank you!'
          : '',
        'Return strict JSON: { "replies": [1-2 bubbles each <= 120 chars], "voiceNoteScript": string (1 short warm spoken thank-you sentence if price >= 99, else null) }',
      ].join('\n');

      const giftChain = buildThreeLayerChatChain({
        userId,
        turnIndex: 1,
        isPaidSubscriber: true,
        isGiftReaction: true,
        env: getEnvFlags(),
      });

      const generated = await generateWithFailover({
        userId,
        route: 'primary',
        systemPrompt,
        userPrompt: prompt,
        jsonMode: true,
        customChain: giftChain,
        maxOutputTokens: 160,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            replies: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            voiceNoteScript: {
              type: Type.STRING,
            },
          },
          required: ['replies'],
        },
      });

      const parsed = parseStructuredJson<{
        replies?: string[];
        voiceNoteScript?: string | null;
      }>(generated.text);

      res.json({
        replies: enforceCharLimit(
          Array.isArray(parsed?.replies) && parsed.replies.length > 0
            ? parsed.replies.map(String)
            : [`Aww ${userName}, ${giftName}!! Tum kitne sweet ho ❤️`],
          150,
          2,
        ),
        voiceNoteScript:
          priceInr >= 99 && typeof parsed?.voiceNoteScript === 'string' && parsed.voiceNoteScript.trim()
            ? parsed.voiceNoteScript.trim().slice(0, 180)
            : null,
        triggerCall: priceInr >= 199,
      });
    } catch (err) {
      console.error('[/api/gift-reaction] Error:', err);
      const giftName = sanitizeString(req.body?.giftName, 60) || 'gift';
      const priceInr = Number(req.body?.priceInr || 19);
      const userName = sanitizeString(req.body?.userName, 60) || 'Friend';
      const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : 'hinglish';
      const fallbackReplies =
        language === 'bengali'
          ? [`আরে ${userName}, ${giftName}!! আমার তো মন ভরে গেল ❤️`]
          : language === 'hindi'
            ? [`अरे ${userName}, ${giftName}!! तुम कितने स्वीट हो ❤️`]
            : language === 'english'
              ? [`Aww ${userName}, a ${giftName}!! You just made my whole day ❤️`]
              : [`Aww ${userName}, ${giftName}!! Tum kitne sweet ho yaar ❤️`];
      res.json({
        replies: fallbackReplies,
        voiceNoteScript:
          priceInr >= 99
            ? `Oh my god ${userName}, thank you so much for the ${giftName}, I literally love it!`
            : null,
        triggerCall: priceInr >= 199,
      });
    }
  });

  // 3b. Instagram-Style Unsend Curious Reaction (asks why they unsent & what was written)
  app.post('/api/unsend-reaction', async (req, res) => {
    const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
      ? req.body.language
      : 'hinglish';
    const userName = sanitizeString(req.body?.userName, 60) || 'Friend';
    const hadSeen = Boolean(req.body?.hadSeen);
    const { systemHint, fallbackReplies } = buildUnsendReactionPrompt({
      language,
      userName,
      hadSeen,
    });

    try {
      const userId = sanitizeString(req.body?.userId, 128) || 'anon';
      const personaName = sanitizeString(req.body?.personaName, 40) || 'Rimi';
      const systemPrompt = buildCompanionSystemPrompt({
        personaName,
        userName,
        language,
        bondLevel: sanitizeString(req.body?.bondLevel, 30) || 'Bestie',
        aiMood: 'curious',
        memories: [],
        spicyModeEnabled: false,
        mode: 'chat',
      });

      const prompt = [
        systemHint,
        'Send 1 to 2 short, playful, genuinely curious human text bubbles (each strictly <= 105 characters) asking why they unsent it and what it said.',
        'Return strict JSON: { "replies": ["short bubble 1", "optional short bubble 2"] }',
      ].join('\n');

      const generated = await generateWithFailover({
        userId,
        route: 'primary',
        systemPrompt,
        userPrompt: prompt,
        jsonMode: true,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            replies: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['replies'],
        },
      });

      const parsed = parseStructuredJson<{ replies?: string[] }>(generated.text);
      const rawReplies =
        Array.isArray(parsed?.replies) && parsed.replies.length > 0
          ? parsed.replies.map(String)
          : fallbackReplies;

      res.json({
        replies: enforceCharLimit(rawReplies, 130, 2),
      });
    } catch {
      res.json({
        replies: enforceCharLimit(fallbackReplies, 130, 2),
      });
    }
  });

  // 4. Low-Latency Voice Call Turn (Free-tier & REST fallback via Multi-Model Failover; Paid uses /api/live-voice Gemini 4 Live)
  app.post('/api/voice-turn', async (req, res) => {
    try {
      const utterance = sanitizeString(req.body?.utterance, 600);
      if (!utterance) {
        res.status(400).json({ error: 'Utterance is required.' });
        return;
      }

      const safety = checkHardSafetyGuardrails(utterance);
      if (!safety.allowed) {
        res.json({
          text: safety.safeResponse,
          sentences: [safety.safeResponse],
          blocked: true,
        });
        return;
      }

      const userId = sanitizeString(req.body?.userId, 128) || 'anon';
      const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : 'hinglish';
      const spicyModeEnabled = Boolean(req.body?.spicyModeEnabled);
      const route = selectModelRoute(utterance, spicyModeEnabled);

      const systemPrompt = buildCompanionSystemPrompt({
        personaName: sanitizeString(req.body?.personaName, 40) || 'Rimi',
        userName: sanitizeString(req.body?.userName, 60) || 'Friend',
        language,
        bondLevel: sanitizeString(req.body?.bondLevel, 30) || 'Bestie',
        aiMood: sanitizeString(req.body?.aiMood, 30) || 'happy',
        memories: Array.isArray(req.body?.memories)
          ? req.body.memories.slice(0, 6).map((m: unknown) => sanitizeString(m, 160)).filter(Boolean)
          : [],
        spicyModeEnabled,
        mode: 'voice',
      });

      const callHistory: Array<{ role: string; text: string }> = Array.isArray(req.body?.history)
        ? req.body.history.slice(-6).map((h: { role?: unknown; text?: unknown }) => ({
            role: h?.role === 'ai' ? 'Rimi' : 'User',
            text: sanitizeString(h?.text, 250),
          }))
        : [];

      const contextText = [
        callHistory.length > 0
          ? `Call so far:\n${callHistory.map((h) => `${h.role}: ${h.text}`).join('\n')}`
          : '',
        `User just said on the phone: "${utterance}"`,
        'Reply naturally in 1 to 2 crisp spoken sentences (under 35 words total) with warm Indian phone-call cadence. Plain spoken text only.',
      ]
        .filter(Boolean)
        .join('\n');

      const generated = await generateWithFailover({
        userId,
        route,
        systemPrompt,
        userPrompt: contextText,
        jsonMode: false,
      });

      const replyText = generated.text
        .replace(/^<think>[\s\S]*?<\/think>/i, '')
        .replace(/[*_#`]/g, '')
        .trim();
      const voiceModelUsed = generated.model;
      const sentences = replyText
        .split(/(?<=[.!?।])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      res.json({
        text: replyText || 'Hmm, accha bolo na!',
        sentences: sentences.length > 0 ? sentences : [replyText || 'Hmm, accha bolo na!'],
        model: voiceModelUsed,
      });
    } catch (err) {
      console.error('[/api/voice-turn] Error:', err);
      const lang: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
        ? req.body.language
        : 'hinglish';
      const fallbackSpoken =
        lang === 'bengali'
          ? 'হ্যালো, আওয়াজটা একটু কেটে গেল — আবার বলো তো!'
          : lang === 'hindi'
            ? 'हेलो, आवाज़ थोड़ी कट गई थी — फिर से बोलो ना!'
            : lang === 'english'
              ? 'Hey, the line broke up for a second — say that again?'
              : 'Hello, aawaz thodi cut gayi thi — phir se bolo na!';
      res.json({
        text: fallbackSpoken,
        sentences: [fallbackSpoken],
      });
    }
  });

  // 5. Server-Side TTS Endpoint (Gemini 3.8 Flash Lite TTS -> audio/wav base64)
  app.post('/api/tts', async (req, res) => {
    try {
      const text = sanitizeString(req.body?.text, 320);
      if (!text) {
        res.status(400).json({ error: 'Text is required for TTS.' });
        return;
      }

      const style =
        sanitizeString(req.body?.style, 120) ||
        'Warm, expressive young Indian woman speaking naturally to a close friend';

      const ttsClient = getAnyGeminiV1BetaClient();
      if (!ttsClient) {
        res.json({ audioBase64: null, fallback: true });
        return;
      }

      let timer: ReturnType<typeof setTimeout> | null = null;
      const response = await Promise.race([
        ttsClient.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text,
                  speechMetadata: { style },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('TTS timeout')), 7_000);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? null;

      if (!base64Audio) {
        res.json({ audioBase64: null, fallback: true });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
      });
    } catch (err) {
      console.error('[/api/tts] Error:', err);
      res.json({ audioBase64: null, fallback: true });
    }
  });

  // 6. Server-Side Voice Note Transcription (Whisper removed — Gemini Transcribe only)
  app.post('/api/transcribe', async (req, res) => {
    try {
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
      const mimeType = sanitizeString(req.body?.mimeType, 40) || 'audio/webm';

      if (!audioBase64 || audioBase64.length > 6_500_000) {
        res.status(400).json({ error: 'Valid audio payload required.' });
        return;
      }

      const fallbackGemini = getAnyGeminiClient();
      if (!fallbackGemini) {
        res.status(502).json({ error: 'Audio transcription unavailable.' });
        return;
      }

      const audioPrompt =
        'Transcribe this Indian conversational voice message accurately (preserving Hinglish, Hindi, Bengali, or English as spoken). Return ONLY the spoken transcript text with no labels or extra commentary. If it is silence or background noise with no speech, return an empty string.';

      // Automatic Fallback: Gemini 3.5 Transcribe
      const response = await fallbackGemini.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            { text: audioPrompt },
          ],
        },
      });

      res.json({
        transcript: (response.text ?? '').trim(),
        provider: 'gemini-transcribe',
      });
    } catch (err) {
      console.error('[/api/transcribe] Error:', err);
      res.status(502).json({ error: 'Audio transcription failed.' });
    }
  });

  // Web Push (Status-Bar Notifications while app is backgrounded or closed)
  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({
      publicKey: webPushService.getPublicKey(),
      subscribers: webPushService.getSubscriptionCount(),
    });
  });

  app.post('/api/push/subscribe', (req, res) => {
    const sub = req.body?.subscription;
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

    if (!endpoint || !p256dh || !authKey || !isValidPushEndpointUrl(endpoint)) {
      res.status(400).json({ error: 'Invalid or unsupported PushSubscription endpoint.' });
      return;
    }

    const userId = sanitizeString(req.body?.userId, 128) || 'anon';
    const userName = sanitizeString(req.body?.userName, 60) || 'Friend';
    const personaName = sanitizeString(req.body?.personaName, 40) || 'Rimi';
    const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
      ? req.body.language
      : 'hinglish';
    const lastUserMsgAt =
      typeof req.body?.lastUserMsgAt === 'number' && Number.isFinite(req.body.lastUserMsgAt)
        ? req.body.lastUserMsgAt
        : null;

    const record = webPushService.upsertSubscription({
      endpoint,
      expirationTime: typeof sub?.expirationTime === 'number' ? sub.expirationTime : null,
      keys: { p256dh, auth: authKey },
      userId,
      userName,
      personaName,
      language,
      lastUserMsgAt,
    });

    res.json({ ok: true, endpoint: record.endpoint });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (!endpoint) {
      res.status(400).json({ error: 'endpoint required' });
      return;
    }
    const removed = webPushService.removeSubscription(endpoint);
    res.json({ ok: true, removed });
  });

  app.post('/api/push/activity', (req, res) => {
    const userId = sanitizeString(req.body?.userId, 128);
    if (userId) {
      webPushService.touchUserActivity(userId, Date.now());
    }
    res.json({ ok: true });
  });

  app.post('/api/push/test', async (req, res) => {
    const userId = sanitizeString(req.body?.userId, 128) || 'anon';
    const personaName = sanitizeString(req.body?.personaName, 40) || 'Rimi';
    const userName = sanitizeString(req.body?.userName, 60) || 'Friend';
    const language: LanguagePref = ALLOWED_LANGUAGES.has(req.body?.language)
      ? req.body.language
      : 'hinglish';
    const sampleLines = getProactiveBurstFallbacks({
      language,
      userName,
      targetCount: 2,
      emotionalTier: 'normal',
    });
    const body = sanitizeString(req.body?.body, 160) || sampleLines[0];

    const result = await webPushService.sendNotificationToUser(userId, {
      title: personaName,
      body,
      tag: 'ishita-test-push',
      url: '/',
      data: { kind: 'test', personaName },
    });
    res.json({ ok: true, ...result, preview: { title: personaName, body } });
  });

  // Vite dev middleware or static dist serving
  // Start Vite initialization asynchronously so httpServer binds PORT immediately (<150ms)
  // and never triggers cold-boot dev-server startup timeouts.
  if (!IS_PROD) {
    const viteReady = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      }),
    );
    viteReady.catch((err) => {
      console.error('Vite middleware initialization failed:', err);
    });
    app.use((req, res, next) => {
      viteReady
        .then((vite) => vite.middlewares(req, res, next))
        .catch((err) => next(err));
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      console.error(
        `Missing production build at ${indexHtmlPath}. Run "npm run build" before starting the server.`,
      );
    }
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Production build missing. Run npm run build first.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  const httpServer = http.createServer(app);

  // 7. Real-Time Gemini 4 Live Bidirectional Voice Bridge (Origin-validated + Connection Rate Limited + Hard 31s Cutoff)
  const liveWss = new WebSocketServer({
    server: httpServer,
    path: '/api/live-voice',
    maxPayload: 512 * 1024,
    verifyClient: (info, done) => {
      const origin = info.req.headers.origin;
      if (origin && !isAllowedOrigin(origin, originConfig)) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      const rawIp = String(
        (info.req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() ||
          info.req.socket?.remoteAddress ||
          'unknown',
      );
      const rateCheck = liveWsLimiter.check(`live_ws:${rawIp}`);
      if (!rateCheck.allowed) {
        done(false, 429, 'Too many voice connections');
        return;
      }
      done(true);
    },
  });

  liveWss.on('connection', (ws: WebSocket, req) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let isClosed = false;
    let isConnecting = false;
    let sessionStartedAtMs: number | null = null;
    let activeUserId = 'anon';
    let activeCallAccessMode = 'free_31s';
    let activeConsumeFreePool = false;
    let sessionFinalized = false;
    let softWarnTimer: ReturnType<typeof setTimeout> | null = null;
    let hardCutoffTimer: ReturnType<typeof setTimeout> | null = null;

    const safeSend = (payload: Record<string, unknown>) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const finalizeUsageOnce = () => {
      if (sessionFinalized || !sessionStartedAtMs) return;
      sessionFinalized = true;
      const elapsedSec = Math.max(1, Math.round((Date.now() - sessionStartedAtMs) / 1000));
      finopsStore.finalizeLiveCallSession({
        userId: activeUserId,
        durationSeconds: elapsedSec,
        callAccessMode: activeCallAccessMode,
        consumeFreePool: activeConsumeFreePool,
      });
    };

    const cleanupSession = () => {
      isClosed = true;
      if (softWarnTimer) {
        clearTimeout(softWarnTimer);
        softWarnTimer = null;
      }
      if (hardCutoffTimer) {
        clearTimeout(hardCutoffTimer);
        hardCutoffTimer = null;
      }
      finalizeUsageOnce();
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    ws.on('close', cleanupSession);
    ws.on('error', cleanupSession);

    ws.on('message', async (rawData) => {
      if (isClosed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = typeof msg.type === 'string' ? msg.type : '';

      if (msgType === 'init') {
        if (liveSession || isConnecting) return;

        const rawToken =
          typeof msg.idToken === 'string' && msg.idToken.trim()
            ? msg.idToken.trim()
            : req?.headers?.authorization;
        const personaName = sanitizeString(msg.personaName, 40) || 'Rimi';
        const userName = sanitizeString(msg.userName, 60) || 'Friend';
        const rawUserId = sanitizeString(msg.userId, 128) || userName || 'anon';
        const caller = await bindCallerIdentity(rawToken, rawUserId);
        if (!caller.ok) {
          safeSend({
            type: 'error',
            code: 'AUTH_MISMATCH',
            message: 'Session identity mismatch. Please sign in again.',
          });
          ws.close();
          return;
        }
        const isSuperAdmin = caller.isSuperAdmin;
        const userId = caller.effectiveUserId;
        activeUserId = userId;

        // Authoritative server-side Gemini 4 Live call authorization (enforces 450/day global free cap & 31s limit)
        const authCheck = finopsStore.authorizeLiveCallSession({ userId, isSuperAdmin });
        if (!authCheck.allowed) {
          safeSend({
            type: 'error',
            code: 'CALL_LIMIT_LOCKED',
            reason: authCheck.reason,
            message: 'Daily free Gemini 4 Live call limit reached. Watch rewarded ads or grab a ₹29 voice pack.',
          });
          ws.close();
          return;
        }
        activeCallAccessMode = authCheck.callAccessMode;
        activeConsumeFreePool = authCheck.consumeFreePool;

        const liveKeyChain = buildGeminiLiveKeyChain(userId, getEnvFlags());
        if (liveKeyChain.length === 0) {
          safeSend({
            type: 'error',
            code: 'UNAVAILABLE',
            message: 'Live voice service is temporarily unavailable.',
          });
          ws.close();
          return;
        }

        isConnecting = true;
        const language: LanguagePref = ALLOWED_LANGUAGES.has(msg.language as LanguagePref)
          ? (msg.language as LanguagePref)
          : 'hinglish';
        const bondLevel = sanitizeString(msg.bondLevel, 30) || 'Bestie';
        const aiMood = sanitizeString(msg.aiMood, 30) || 'happy';
        const spicyModeEnabled = Boolean(msg.spicyModeEnabled);
        const memories = Array.isArray(msg.memories)
          ? msg.memories
              .slice(0, 6)
              .map((m: unknown) => sanitizeString(m, 160))
              .filter(Boolean)
          : [];

        const systemInstruction = `${buildCompanionSystemPrompt({
          personaName,
          userName,
          language,
          bondLevel,
          aiMood,
          memories,
          spicyModeEnabled,
          mode: 'voice',
        })}\n\nREAL-TIME VOICE CALL RULES:\n- You are live on a phone call with ${userName}. Speak naturally, warmly, and expressively like a close young Indian woman.\n- Keep each spoken turn crisp (1-2 natural sentences) so the conversation flows back and forth smoothly.\n- Never read out markdown, asterisks, emojis, or stage directions.`;

        let connectedSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
        let lastConnectErr: unknown = null;

        // Round-robin failover across all 3 independent Gemini projects
        for (const keySlot of liveKeyChain) {
          const client = geminiLiveClients[keySlot];
          if (!client || isClosed) continue;
          try {
            connectedSession = await client.live.connect({
              model: GEMINI_LIVE_MODEL,
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: 'Kore' },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction,
              },
              callbacks: {
                onmessage: (serverMsg: LiveServerMessage) => {
                  if (isClosed) return;
                  const sc = serverMsg.serverContent;
                  if (!sc) return;

                  if (sc.interrupted) {
                    safeSend({ type: 'interrupted' });
                    return;
                  }

                  if (sc.inputTranscription?.text) {
                    safeSend({
                      type: 'inputTranscript',
                      text: sc.inputTranscription.text,
                    });
                  }

                  if (sc.outputTranscription?.text) {
                    safeSend({
                      type: 'outputTranscript',
                      text: sc.outputTranscription.text,
                    });
                  }

                  const parts = sc.modelTurn?.parts;
                  if (Array.isArray(parts)) {
                    for (const part of parts) {
                      const audioData = part.inlineData?.data;
                      if (audioData) {
                        safeSend({ type: 'audio', data: audioData });
                      }
                    }
                  }

                  if (sc.turnComplete) {
                    safeSend({ type: 'turnComplete' });
                  }
                },
                onerror: (err) => {
                  console.error(`[/api/live-voice] Gemini 4 Live (${keySlot}) session error:`, err);
                  safeSend({
                    type: 'error',
                    code: 'LIVE_ERROR',
                    message: 'Live audio connection interrupted.',
                  });
                },
                onclose: () => {
                  liveSession = null;
                  if (!isClosed) {
                    safeSend({ type: 'closed' });
                  }
                },
              },
            });
            break;
          } catch (err) {
            lastConnectErr = err;
            console.error(`[/api/live-voice] Connect failed on ${keySlot}, failing over:`, err);
          }
        }

        if (!connectedSession) {
          isConnecting = false;
          console.error('[/api/live-voice] All Gemini Live keys failed:', lastConnectErr);
          safeSend({
            type: 'error',
            code: 'CONNECT_FAILED',
            message: 'Could not start Gemini 4 Live voice session.',
          });
          ws.close();
          return;
        }

        if (isClosed) {
          try {
            connectedSession.close();
          } catch {
            // ignore
          }
          return;
        }

        liveSession = connectedSession;
        isConnecting = false;
        sessionStartedAtMs = Date.now();

        safeSend({
          type: 'ready',
          model: GEMINI_LIVE_MODEL,
          maxDurationSeconds: authCheck.maxDurationSeconds,
          softWarningAtSeconds: authCheck.softWarningAtSeconds,
          callAccessMode: authCheck.callAccessMode,
        });

        // Hard Server-Side Call Timer: Soft warning at 26s, Hard disconnect at 31s (or plan budget)
        if (!isSuperAdmin && authCheck.maxDurationSeconds > 0 && authCheck.maxDurationSeconds < 3600) {
          softWarnTimer = setTimeout(() => {
            if (isClosed) return;
            const rem = Math.max(1, authCheck.maxDurationSeconds - authCheck.softWarningAtSeconds);
            safeSend({ type: 'softWarning', remainingSeconds: rem });
            try {
              liveSession?.sendRealtimeInput({
                text: `[SYSTEM CUE: Only ${rem} seconds left before this call cuts off! Softly and emotionally tell ${userName} in 1 short sentence in ${language} that the call is about to disconnect and you really want to talk more.]`,
              });
            } catch {
              // ignore
            }
          }, authCheck.softWarningAtSeconds * 1000);

          hardCutoffTimer = setTimeout(() => {
            if (isClosed) return;
            const elapsedSec = Math.max(
              authCheck.maxDurationSeconds,
              Math.round((Date.now() - (sessionStartedAtMs || Date.now())) / 1000),
            );
            safeSend({
              type: 'callCutoff',
              reason: 'limit_reached',
              durationSeconds: elapsedSec,
            });
            cleanupSession();
            try {
              ws.close(4001, 'Call duration limit reached');
            } catch {
              // ignore
            }
          }, authCheck.maxDurationSeconds * 1000);
        }

        if (msg.sendGreeting !== false) {
          const greetingCue =
            language === 'bengali'
              ? `Phone call just connected with ${userName}. Greet them warmly in Bengali in one short natural sentence asking if they can hear you and how they are.`
              : language === 'hindi'
                ? `Phone call just connected with ${userName}. Greet them warmly in Hindi in one short natural sentence asking if they can hear you and how they are.`
                : language === 'english'
                  ? `Phone call just connected with ${userName}. Greet them warmly in English in one short natural sentence asking if they can hear you and how they are.`
                  : `Phone call just connected with ${userName}. Greet them warmly in Hinglish in one short natural sentence asking if they can hear you and how they are.`;
          connectedSession.sendRealtimeInput({ text: greetingCue });
        }
        return;
      }

      if (msgType === 'audio') {
        if (!liveSession) return;
        const data = typeof msg.data === 'string' ? msg.data : '';
        if (!data || data.length > 400_000) return;
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore transient send errors on closing socket
        }
        return;
      }

      if (msgType === 'text') {
        if (!liveSession) return;
        const text = sanitizeString(msg.text, 600);
        if (!text) return;
        const safety = checkHardSafetyGuardrails(text);
        if (!safety.allowed) {
          safeSend({ type: 'outputTranscript', text: safety.safeResponse || '' });
          safeSend({ type: 'turnComplete' });
          return;
        }
        try {
          liveSession.sendRealtimeInput({ text });
        } catch {
          // ignore transient send errors
        }
        return;
      }

      if (msgType === 'close') {
        cleanupSession();
        ws.close();
      }
    });
  });

  // Background Autonomous Proactive Web-Push Scheduler (5 Sets/Day between 8:00 AM–10:00 PM)
  const bgPushTimer = setInterval(() => {
    const now = Date.now();
    const todayKey = getLocalDayKey(now);
    const subs = webPushService.listSubscriptions();
    for (const sub of subs) {
      const sameDay = sub.proactiveDayKey === todayKey;
      const plan = buildProactiveSetPlan({
        sentToday: sameDay ? sub.proactiveSentToday : 0,
        singlesToday: sameDay ? sub.proactiveSingleCountToday : 0,
        burstsToday: sameDay ? sub.proactiveBurstCountToday : 0,
        lastProactiveKind: sameDay ? sub.lastProactiveKind : null,
        lastProactiveAt: sub.lastPushSentAt,
        lastUserMsgAt: sub.lastUserMsgAt,
        now,
        quietStart: PROACTIVE_WINDOW_END_HOUR,
        quietEnd: PROACTIVE_WINDOW_START_HOUR,
        minIdleMs: 15 * 60 * 1000,
        minGapBetweenProactivesMs: 90 * 60 * 1000,
      });
      if (!plan) continue;

      const lines = getProactiveBurstFallbacks({
        language: sub.language,
        userName: sub.userName,
        targetCount: plan.targetMessageCount,
        emotionalTier: plan.absence.emotionalTier,
      });
      const preview =
        lines.length > 1 ? `${lines[0]} (${lines.length} messages)` : lines[0];

      webPushService.recordProactiveSent({
        endpoint: sub.endpoint,
        dayKey: todayKey,
        kind: plan.kind,
        sentAt: now,
      });

      void webPushService
        .sendNotification(sub, {
          title: sub.personaName || 'Rimi',
          body: preview,
          tag: `ishita-proactive-${todayKey}-${plan.setIndex}`,
          url: '/',
          data: {
            kind: plan.kind,
            targetCount: plan.targetMessageCount,
            emotionalTier: plan.absence.emotionalTier,
          },
        })
        .catch(() => {});
    }
  }, 60_000);
  bgPushTimer.unref();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Rimi AI Companion server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
