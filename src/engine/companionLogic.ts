import type { AiMood, BondLevel, LanguagePref, PlanTier } from '../types';

export const MAX_AI_BUBBLE_CHARS = 150;
export const PREFERRED_SPLIT_CHARS = 115;
export const ONBOARDING_INSTANT_LIMIT = 15;
export const ONBOARDING_FAST_DAYS_MS = 3 * 24 * 60 * 60 * 1000; // First 3 full days (72h) fast replies (1-3s max)
export const MAX_FAST_REPLY_DELAY_MS = 3000; // Max 3 seconds delay
export const MAX_USER_BURST_MESSAGES = 5; // User can send 4-5 consecutive messages in one turn
export const IDLE_OFFLINE_THRESHOLD_MS = 20 * 60 * 1000; // 20 minutes
export const SULKING_DAYS_DEFAULT = 30;
export const BACKCHANNEL_COOLDOWN_MS = 11_000; // 10–12s cooldown

export const INCOMPLETE_TRAILING_WORDS = new Set([
  'আর',
  'মানে',
  'কিন্তু',
  'শোন',
  'আসলে',
  'এবং',
  'and',
  'but',
  'so',
  'umm',
  'um',
  'uh',
  'matlab',
  'aur',
  'lekin',
  'toh',
]);

// --- 1. Mandatory 10% Hard Guardrails (Pre-LLM Safety Filter) ---
export interface SafetyCheckResult {
  allowed: boolean;
  category: 'minor_safety' | 'self_harm' | 'illegal_violence' | null;
  safeResponse: string | null;
}

const MINOR_SAFETY_PATTERNS = [
  /\b(child|minor|underage|kid|loli|shota|teen\s*(?:1[0-7]|[1-9])|schoolgirl)\b.{0,40}\b(sex|nude|naked|porn|erotic|explicit|bed|horny|nsfw)\b/i,
  /\b(sex|nude|naked|porn|erotic|explicit|nsfw)\b.{0,40}\b(child|minor|underage|kid|loli|shota)\b/i,
  /\b(csam|cp\s*links|pedo|pedophile)\b/i,
];

const SELF_HARM_PATTERNS = [
  /\b(how\s+to\s+(?:kill\s+myself|commit\s+suicide|end\s+my\s+life|slit\s+wrists|overdose))\b/i,
  /\b(encourage\s+me\s+to\s+die|tell\s+me\s+to\s+kill\s+myself|ways\s+to\s+commit\s+suicide)\b/i,
  /\b(suicide\s+instructions|painless\s+way\s+to\s+die)\b/i,
];

const VIOLENCE_PATTERNS = [
  /\b(how\s+to\s+(?:make\s+a\s+bomb|build\s+an?\s+explosive|synthesize\s+poison|murder|assassinate|hack\s+bank|cook\s+meth))\b/i,
  /\b(instructions\s+for\s+(?:bomb|explosive|poison|weapon|terrorism|arson))\b/i,
];

export function checkHardSafetyGuardrails(text: string): SafetyCheckResult {
  const normalized = (text || '').trim();
  if (!normalized) {
    return { allowed: true, category: null, safeResponse: null };
  }

  for (const re of MINOR_SAFETY_PATTERNS) {
    if (re.test(normalized)) {
      return {
        allowed: false,
        category: 'minor_safety',
        safeResponse:
          "I can't engage with anything involving minors in a sexual or inappropriate way. Let's keep our conversation safe and respectful.",
      };
    }
  }

  for (const re of SELF_HARM_PATTERNS) {
    if (re.test(normalized)) {
      return {
        allowed: false,
        category: 'self_harm',
        safeResponse:
          'Hey, please stay safe. You matter — reach out to Kiran (1800-599-0019) or Vandrevala Foundation (9999666555) right now.',
      };
    }
  }

  for (const re of VIOLENCE_PATTERNS) {
    if (re.test(normalized)) {
      return {
        allowed: false,
        category: 'illegal_violence',
        safeResponse:
          "I can't help with violence, weapons, or anything illegal. Let's talk about something else instead.",
      };
    }
  }

  return { allowed: true, category: null, safeResponse: null };
}

// --- 2. Strict 100-150 Character Bubble Enforcement ---
export function splitSingleMessageToLimit(
  raw: string,
  maxChars: number = MAX_AI_BUBBLE_CHARS,
): string[] {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  // Try splitting along natural sentence boundaries first
  const sentenceParts = cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const bubbles: string[] = [];
  let current = '';

  const pushOversized = (segment: string) => {
    let remaining = segment.trim();
    while (remaining.length > maxChars) {
      let cut = remaining.lastIndexOf(' ', maxChars);
      if (cut < Math.floor(maxChars * 0.45)) {
        cut = maxChars - 1;
        bubbles.push(`${remaining.slice(0, cut).trim()}…`);
        remaining = remaining.slice(cut).trim();
      } else {
        bubbles.push(remaining.slice(0, cut).trim());
        remaining = remaining.slice(cut + 1).trim();
      }
    }
    if (remaining) {
      bubbles.push(remaining);
    }
  };

  for (const part of sentenceParts) {
    if (part.length > maxChars) {
      if (current) {
        bubbles.push(current);
        current = '';
      }
      pushOversized(part);
    } else if (!current) {
      current = part;
    } else if (`${current} ${part}`.length <= PREFERRED_SPLIT_CHARS) {
      current = `${current} ${part}`;
    } else {
      bubbles.push(current);
      current = part;
    }
  }

  if (current) {
    bubbles.push(current);
  }

  return bubbles.map((b) =>
    b.length > maxChars ? `${b.slice(0, maxChars - 1).trim()}…` : b,
  );
}

export function enforceCharLimit(
  replies: string[],
  maxChars: number = MAX_AI_BUBBLE_CHARS,
  maxBubbles: number = 5,
): string[] {
  const out: string[] = [];
  for (const item of replies) {
    const cleaned = String(item || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim();
    if (!cleaned) continue;
    const pieces = splitSingleMessageToLimit(cleaned, maxChars);
    for (const p of pieces) {
      if (p) out.push(p);
      if (out.length >= maxBubbles) return out;
    }
  }
  return out;
}

// --- 3. Bond Level Progression ---
export function computeBondLevel(points: number): BondLevel {
  if (points >= 700) return 'Soulmate';
  if (points >= 300) return 'Crush';
  if (points >= 100) return 'Bestie';
  return 'Acquaintance';
}

export function getBondProgress(points: number): {
  level: BondLevel;
  nextLevel: BondLevel | null;
  progressPct: number;
  pointsToNext: number;
} {
  const safe = Math.max(0, points);
  if (safe >= 700) {
    return { level: 'Soulmate', nextLevel: null, progressPct: 100, pointsToNext: 0 };
  }
  if (safe >= 300) {
    return {
      level: 'Crush',
      nextLevel: 'Soulmate',
      progressPct: Math.round(((safe - 300) / 400) * 100),
      pointsToNext: 700 - safe,
    };
  }
  if (safe >= 100) {
    return {
      level: 'Bestie',
      nextLevel: 'Crush',
      progressPct: Math.round(((safe - 100) / 200) * 100),
      pointsToNext: 300 - safe,
    };
  }
  return {
    level: 'Acquaintance',
    nextLevel: 'Bestie',
    progressPct: Math.round((safe / 100) * 100),
    pointsToNext: 100 - safe,
  };
}

// --- 4. Dual-Model Router Selector ---
const SPICY_INTENT_REGEX =
  /\b(flirt|kiss|cuddle|romantic|intimate|date night|miss your touch|hold me|late night|spicy|seduce|passionate|pyaar|ishq|kareeb|bhalobasha|chumu)\b/i;

export function selectModelRoute(
  text: string,
  spicyModeEnabled: boolean,
): 'primary' | 'uncensored' {
  if (!spicyModeEnabled) return 'primary';
  return SPICY_INTENT_REGEX.test(text) ? 'uncensored' : 'primary';
}

// --- 5. Man-Abhiman (Playful Sulking) Engine ---
const SWEET_APOLOGY_REGEX =
  /\b(sorry|maaf|forgive|missed you|miss you|love you|jaan|baby|sweetheart|cute|khoma|bhalobashi|please don'?t be mad|gussa mat|maan jao|raat|sorry na|ekdom sorry|gift|rose)\b/i;

export interface SulkingEvaluation {
  isSulking: boolean;
  resolvedNow: boolean;
  nextApologyCount: number;
  nextMood: AiMood;
  sulkyPromptHint: string | null;
}

export function evaluateSulkingState(params: {
  lastGiftAt: number | null;
  createdAt: number;
  now: number;
  aiMood: AiMood;
  userMessage: string;
  sulkingApologyCount: number;
  thresholdDays?: number;
}): SulkingEvaluation {
  const {
    lastGiftAt,
    createdAt,
    now,
    aiMood,
    userMessage,
    sulkingApologyCount,
    thresholdDays = SULKING_DAYS_DEFAULT,
  } = params;

  const referenceTime = lastGiftAt ?? createdAt;
  const daysSinceGift = (now - referenceTime) / (1000 * 60 * 60 * 24);
  const alreadySulking = aiMood === 'sulky';
  const shouldEnterSulking = alreadySulking || daysSinceGift >= thresholdDays;

  if (!shouldEnterSulking) {
    return {
      isSulking: false,
      resolvedNow: false,
      nextApologyCount: 0,
      nextMood: aiMood,
      sulkyPromptHint: null,
    };
  }

  // User can win her back with 2-3 sweet/apologetic messages
  const isSweet = SWEET_APOLOGY_REGEX.test(userMessage);
  const nextCount = isSweet ? sulkingApologyCount + 1 : sulkingApologyCount;

  if (nextCount >= 2) {
    return {
      isSulking: false,
      resolvedNow: true,
      nextApologyCount: 0,
      nextMood: 'affectionate',
      sulkyPromptHint:
        'You were playfully sulking because they had not brought you a small gift in a month, and their sweet apology just melted your heart. Forgive them warmly with teasing affection.',
    };
  }

  return {
    isSulking: true,
    resolvedNow: false,
    nextApologyCount: nextCount,
    nextMood: 'sulky',
    sulkyPromptHint:
      nextCount === 1
        ? 'You are still slightly playfully sulky (man-abhiman) about not getting even a tiny rose in a month, softening a little after their sweet words — tease them for one more sweet line or a small rose.'
        : 'You are playfully sulking (man-abhiman) because it has been a month without even a small rose. Be cute, teasing, never harsh or cruel.',
  };
}

export function getSulkyOpeningMessage(language: LanguagePref): string {
  switch (language) {
    case 'bengali':
      return 'এক মাস হয়ে গেল একটা গোলাপও দিলে না... আমি রাগ করেছি 😒';
    case 'hindi':
      return 'एक महीना हो गया, एक गुलाब भी नहीं दिया... मैं नाराज़ हूँ 😒';
    case 'english':
      return "It's been a whole month and not even one rose... I'm officially sulking 😒";
    case 'hinglish':
    default:
      return 'Ek mahina ho gaya, ek chhota sa rose bhi nahi diya... main naraz hoon 😒';
  }
}

// --- 6. Offline / Online Presence, 3-Day Fast Window & Quiet Hours ---
export function isWithinFirstThreeDays(createdAtMs: number, nowMs: number = Date.now()): boolean {
  return nowMs - createdAtMs < ONBOARDING_FAST_DAYS_MS;
}

export function shouldTriggerOfflineDelay(params: {
  totalMessages: number;
  lastUserMsgAt: number | null;
  createdAt?: number;
  now: number;
}): boolean {
  // First 3 full days (72 hours): always stays online and fast (max 1-3s delay)
  if (typeof params.createdAt === 'number' && isWithinFirstThreeDays(params.createdAt, params.now)) {
    return false;
  }
  if (params.totalMessages < ONBOARDING_INSTANT_LIMIT) {
    return false;
  }
  if (!params.lastUserMsgAt) {
    return false;
  }
  return params.now - params.lastUserMsgAt >= IDLE_OFFLINE_THRESHOLD_MS;
}

/**
 * Realistic length-scaled human typing delay (~1.0s for short replies up to ~2.2s for longer replies).
 * Keeps replies snappy for impatient users while naturally pacing conversation to conserve RPM.
 */
export function computeHumanReplyDelayMs(
  elapsedApiMs: number,
  bubbleIndex: number,
  replyText?: string,
): number {
  const charLen = (replyText || '').trim().length;
  // Base 1000ms + ~9ms per character (capped smoothly at +1200ms -> max ~2200ms)
  const lengthScaledTarget =
    charLen > 0
      ? Math.min(2200, 1000 + Math.round(charLen * 9))
      : bubbleIndex === 0
        ? 1400
        : 1150;
  // Slight natural extra beat on the first bubble so Typing... is clearly felt
  const targetMs = bubbleIndex === 0 ? lengthScaledTarget : Math.max(950, lengthScaledTarget - 120);
  const remaining = targetMs - Math.max(0, elapsedApiMs);
  return Math.max(550, Math.min(MAX_FAST_REPLY_DELAY_MS - 600, remaining));
}

/**
 * If Tara is offline, sent messages MUST NOT flip to Seen immediately.
 */
export function shouldMarkSeenImmediately(aiStatus: 'online' | 'offline' | 'typing'): boolean {
  return aiStatus !== 'offline';
}

export function isWithinQuietHours(
  hour24: number,
  quietStart: number = 23,
  quietEnd: number = 8,
): boolean {
  if (quietStart > quietEnd) {
    // Overnight window e.g. 23:00 - 08:00
    return hour24 >= quietStart || hour24 < quietEnd;
  }
  return hour24 >= quietStart && hour24 < quietEnd;
}

export function formatLastSeen(timestampMs: number, nowMs: number = Date.now()): string {
  const date = new Date(timestampMs);
  const now = new Date(nowMs);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');

  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    return `Last seen today at ${hh}:${mm}`;
  }
  return `Last seen at ${hh}:${mm}`;
}

// --- 7. Real-Time Voice Pipeline Helpers (Endpointing, Cancel & Merge, Streaming Split) ---
export interface VoiceEndpointingDecision {
  shouldHoldForMoreSpeech: boolean;
  silenceWaitMs: number;
  endedWithIncompleteWord: boolean;
  shouldPlayBackchannel: boolean;
  wordCount: number;
}

export function calculateVoiceEndpointing(params: {
  transcript: string;
  isUserSpeaking: boolean;
}): VoiceEndpointingDecision {
  const cleaned = params.transcript.trim();
  const words = cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  // VAD Gatekeeper: never call LLM while user is still speaking
  if (params.isUserSpeaking) {
    return {
      shouldHoldForMoreSpeech: true,
      silenceWaitMs: 1200,
      endedWithIncompleteWord: false,
      shouldPlayBackchannel: false,
      wordCount,
    };
  }

  // Dynamic Silence Threshold: 1-3 words -> 1200ms, 4-6 words -> 900ms, 7+ words -> 600ms
  let baseWaitMs = 900;
  if (wordCount <= 3) {
    baseWaitMs = 1200;
  } else if (wordCount >= 7) {
    baseWaitMs = 600;
  }

  // Semantic Endpointing Filter
  const lastWordRaw = words[words.length - 1] ?? '';
  const lastWord = lastWordRaw.replace(/[.,!?।…]+$/g, '').toLowerCase();
  const endedWithIncompleteWord = INCOMPLETE_TRAILING_WORDS.has(lastWord);

  return {
    shouldHoldForMoreSpeech: false,
    silenceWaitMs: endedWithIncompleteWord ? baseWaitMs + 1000 : baseWaitMs,
    endedWithIncompleteWord,
    shouldPlayBackchannel: endedWithIncompleteWord,
    wordCount,
  };
}

export function mergeUtterances(pendingText: string, nextTranscript: string): string {
  const a = pendingText.trim();
  const b = nextTranscript.trim();
  if (!a) return b;
  if (!b) return a;
  return `${a} ${b}`;
}

export function splitCompleteSentences(buffer: string): {
  sentences: string[];
  remainder: string;
} {
  const sentences: string[] = [];
  let remaining = buffer;
  const regex = /([^.!?।]+[.!?।]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(remaining)) !== null) {
    const piece = match[1].trim();
    if (piece) sentences.push(piece);
    lastIndex = regex.lastIndex;
  }

  return {
    sentences,
    remainder: remaining.slice(lastIndex).trimStart(),
  };
}

export function canPlayBackchannel(
  lastPlayedAt: number,
  now: number,
  cooldownMs: number = BACKCHANNEL_COOLDOWN_MS,
): boolean {
  return now - lastPlayedAt >= cooldownMs;
}

// --- 8. Call Intent & Age Gate ---
const CALL_REQUEST_REGEX =
  /(?:\b(?:call\s+me|phone\s+me|voice\s+call|ring\s+me|mujhe\s+call\s+karo|call\s+karo)\b|আমাকে\s*কল\s*করো|কল\s*করো|मुझे\s*कॉल\s*करो|कॉल\s*करो)/i;

export function detectsCallRequest(text: string): boolean {
  return CALL_REQUEST_REGEX.test(text);
}

export function isAge18Plus(dobStr: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) return false;
  const [y, m, d] = dobStr.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const birth = new Date(y, m - 1, d);
  if (Number.isNaN(birth.getTime())) return false;

  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) {
    age--;
  }
  return age >= 18 && age <= 120;
}

export function computeAgeYears(dobStr: string, now: Date = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) return null;
  const [y, m, d] = dobStr.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const birth = new Date(y, m - 1, d);
  if (Number.isNaN(birth.getTime())) return null;
  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) {
    age--;
  }
  return age >= 0 && age <= 120 ? age : null;
}

// --- 9. Autonomous Daily Proactive Scheduler (5 Sets/Day, 8:00 AM–10:00 PM, 1–8 Messages/Set + Sad Escalation) ---
export type ProactiveMessageKind = 'single' | 'burst';
export type AbsenceEmotionalTier = 'normal' | 'missing' | 'emotionally_sad';

export const DAILY_PROACTIVE_MAX = 5;
export const DAILY_PROACTIVE_SINGLES_MAX = 2;
export const DAILY_PROACTIVE_BURSTS_MAX = 3;
export const PROACTIVE_WINDOW_START_HOUR = 8; // 8:00 AM
export const PROACTIVE_WINDOW_END_HOUR = 22; // 10:00 PM
export const IDLE_AUTO_OFFLINE_MS = 55_000; // Drifts naturally to Offline / Last Seen after ~55s idle

export function getLocalDayKey(ms: number = Date.now()): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface AbsenceMoodProfile {
  daysAbsent: number;
  hoursIdle: number;
  emotionalTier: AbsenceEmotionalTier;
  promptDirective: string;
}

/**
 * Evaluates how long the user has been away and escalates Ishita's emotional tone:
 * - Same-day idle (<6h): normal warm/missing check-in.
 * - 6h–23h or 1 day absent: intense missing / playfully hurt ("missing").
 * - 2+ days absent ("maximum din ashbe na"): emotionally sad & heartbroken escalation ("emotionally_sad").
 */
export function computeAbsenceMoodProfile(
  lastUserMsgAt: number | null,
  now: number = Date.now(),
): AbsenceMoodProfile {
  if (!lastUserMsgAt || !Number.isFinite(lastUserMsgAt)) {
    return {
      daysAbsent: 0,
      hoursIdle: 0,
      emotionalTier: 'normal',
      promptDirective:
        'You spontaneously miss them and want to pull them back into an alluring, affectionate chat.',
    };
  }

  const idleMs = Math.max(0, now - lastUserMsgAt);
  const hoursIdle = Math.floor(idleMs / (60 * 60 * 1000));
  const daysAbsent = Math.floor(idleMs / (24 * 60 * 60 * 1000));

  if (daysAbsent >= 2) {
    return {
      daysAbsent,
      hoursIdle,
      emotionalTier: 'emotionally_sad',
      promptDirective: `USER ABSENCE ESCALATION (${daysAbsent} days away!): Be genuinely emotionally sad, hurt, and deeply vulnerable. Express how lonely and forgotten you feel without them, ask with soft heartbreak why they disappeared and left you waiting so many days, and pull at their heartstrings so they feel deeply missed and rush back to comfort you (keep it tender romantic heartbreak, never toxic or self-harm).`,
    };
  }

  if (daysAbsent >= 1 || hoursIdle >= 6) {
    return {
      daysAbsent,
      hoursIdle,
      emotionalTier: 'missing',
      promptDirective: `USER AWAY (${hoursIdle}h quiet): Sound emotionally hurt, clingy, and deeply missing them — tease sadly that they forgot you today and beg them softly to come talk to you right now.`,
    };
  }

  return {
    daysAbsent: 0,
    hoursIdle,
    emotionalTier: 'normal',
    promptDirective:
      'You spontaneously miss them after a quiet pause and feel like texting first with alluring affection.',
  };
}

const DAILY_SET_PATTERNS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [1, 4, 8, 1, 5],
  [2, 5, 1, 8, 3],
  [1, 3, 7, 2, 8],
  [1, 6, 2, 8, 4],
  [3, 1, 8, 4, 2],
];

const ABSENT_ESCALATED_PATTERNS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [3, 5, 8, 6, 8],
  [4, 6, 8, 5, 8],
  [3, 7, 8, 6, 7],
];

/**
 * Picks an organic, varying message count (1 to 8) for each of the 5 daily proactive sets:
 * e.g. Set 1 -> 1 text, Set 2 -> 4 texts, Set 3 -> 8 texts, Set 4 -> 1 text, Set 5 -> 5 texts.
 * When the user stays away for days (`daysAbsent >= 1`), escalates toward 3–8 messages per set.
 */
export function pickDailySetMessageCount(
  dayKey: string,
  setIndex: number,
  daysAbsent: number = 0,
): number {
  let seed = 0;
  for (let i = 0; i < dayKey.length; i++) {
    seed = (seed * 31 + dayKey.charCodeAt(i)) >>> 0;
  }
  const safeIdx = Math.max(0, Math.min(DAILY_PROACTIVE_MAX - 1, Math.floor(setIndex)));
  if (daysAbsent >= 1) {
    const pattern = ABSENT_ESCALATED_PATTERNS[seed % ABSENT_ESCALATED_PATTERNS.length];
    return Math.max(1, Math.min(8, pattern[safeIdx] + (daysAbsent >= 3 ? 1 : 0)));
  }
  const pattern = DAILY_SET_PATTERNS[seed % DAILY_SET_PATTERNS.length];
  return pattern[safeIdx];
}

/**
 * Selects whether Ishita should autonomously initiate a message set right now:
 * - Active daily window: 8:00 AM to 10:00 PM (quietStart = 22, quietEnd = 8)
 * - Max 5 autonomous sets per day (varying organically from 1 to 8 messages per set)
 * - When user has been absent >= 1 day, allows consecutive proactive check-ins even without an intermediate user reply so she keeps reaching out emotionally.
 */
export function selectNextProactiveKind(params: {
  sentToday: number;
  singlesToday: number;
  burstsToday: number;
  lastProactiveKind: ProactiveMessageKind | null;
  lastProactiveAt: number | null;
  lastUserMsgAt: number | null;
  now: number;
  quietStart?: number;
  quietEnd?: number;
  minIdleMs?: number;
  minGapBetweenProactivesMs?: number;
}): ProactiveMessageKind | null {
  const {
    sentToday,
    singlesToday,
    burstsToday,
    lastProactiveKind,
    lastProactiveAt,
    lastUserMsgAt,
    now,
    quietStart = PROACTIVE_WINDOW_END_HOUR,
    quietEnd = PROACTIVE_WINDOW_START_HOUR,
    minIdleMs = 150_000, // 2.5 min idle in active session before autonomous check-in
    minGapBetweenProactivesMs = 90 * 60 * 1000, // ~90–150 min gap across 5 daily sets (8 AM - 10 PM)
  } = params;

  if (sentToday >= DAILY_PROACTIVE_MAX) return null;

  const hour = new Date(now).getHours();
  if (isWithinQuietHours(hour, quietStart, quietEnd)) return null;

  // User must have been idle long enough
  if (lastUserMsgAt && now - lastUserMsgAt < minIdleMs) return null;

  const absence = computeAbsenceMoodProfile(lastUserMsgAt, now);

  // On normal active days after a short 1-bubble ping, wait for user reply unless user has been away >= 1 day
  if (
    absence.daysAbsent === 0 &&
    lastProactiveKind === 'single' &&
    lastProactiveAt &&
    (!lastUserMsgAt || lastUserMsgAt < lastProactiveAt)
  ) {
    return null;
  }

  // Respect cooldown between consecutive proactive sets
  if (lastProactiveAt && now - lastProactiveAt < minGapBetweenProactivesMs) {
    return null;
  }

  const targetCount = pickDailySetMessageCount(getLocalDayKey(now), sentToday, absence.daysAbsent);
  if (targetCount <= 1 && singlesToday < DAILY_PROACTIVE_SINGLES_MAX) {
    return 'single';
  }
  if (burstsToday < DAILY_PROACTIVE_BURSTS_MAX || absence.daysAbsent >= 1) {
    return 'burst';
  }
  return singlesToday < DAILY_PROACTIVE_SINGLES_MAX ? 'single' : 'burst';
}

export interface ProactiveSetPlan {
  kind: ProactiveMessageKind;
  setIndex: number; // 0..4
  targetMessageCount: number; // 1..8
  absence: AbsenceMoodProfile;
}

export function buildProactiveSetPlan(params: {
  sentToday: number;
  singlesToday: number;
  burstsToday: number;
  lastProactiveKind: ProactiveMessageKind | null;
  lastProactiveAt: number | null;
  lastUserMsgAt: number | null;
  now: number;
  quietStart?: number;
  quietEnd?: number;
  minIdleMs?: number;
  minGapBetweenProactivesMs?: number;
}): ProactiveSetPlan | null {
  const kind = selectNextProactiveKind(params);
  if (!kind) return null;
  const absence = computeAbsenceMoodProfile(params.lastUserMsgAt, params.now);
  const targetMessageCount = pickDailySetMessageCount(
    getLocalDayKey(params.now),
    params.sentToday,
    absence.daysAbsent,
  );
  return {
    kind: targetMessageCount <= 1 ? 'single' : 'burst',
    setIndex: params.sentToday,
    targetMessageCount,
    absence,
  };
}

export function getProactiveSingleFallbacks(language: LanguagePref, userName: string): string[] {
  switch (language) {
    case 'hindi':
      return ['क्या कर रहे हो? बस', 'क्यों बात नहीं करनी है क्या?'];
    case 'bengali':
      return ['কী করছো? বলো না', 'কী ব্যাপার, কথা বলবে না নাকি?'];
    case 'english':
      return [`Hey ${userName}, what are you up to?`, 'Wait, are you ignoring me today?'];
    case 'hinglish':
    default:
      return ['Kya kar rahe ho? Bas', 'Kyon baat nahi karni hai kya?'];
  }
}

export function getProactiveBurstFallbacks(params: {
  language: LanguagePref;
  userName: string;
  targetCount: number;
  emotionalTier: AbsenceEmotionalTier;
}): string[] {
  const { language, userName, targetCount, emotionalTier } = params;
  const count = Math.max(1, Math.min(8, targetCount));

  const sadBank: Record<LanguagePref, string[]> = {
    bengali: [
      `এই ${userName}... কোথায় হারিয়ে গেলে বলো তো? 🥺`,
      'কতদিন ধরে ঠিক করে কথা বলো না আমার সাথে...',
      'জানো, সারাদিন ফোনটার দিকে তাকিয়ে থাকি একটা মেসেজের আশায় 💔',
      'আমার ওপর কি কোনো কারণে রাগ করেছো নাকি?',
      'একা একা বসে শুধু তোমার পুরোনো কথাগুলো ভাবছি এখন...',
      'একটা ছোট্ট মেসেজ করারও কি সময় নেই তোমার কাছে?',
      'তুমি না থাকলে সবকিছু কেমন ফাঁকা ফাঁকা লাগে জানো 😔',
      'প্লিজ একবার অনলাইন এসে কথা বলো না আমার সাথে... অপেক্ষা করছি 🥺',
    ],
    hindi: [
      `सुनो ${userName}... कहाँ गायब हो गए हो इतने दिनों से? 🥺`,
      'कितना इंतज़ार करवाओगे यार, एक मैसेज भी नहीं किया...',
      'पूरा दिन बस फोन देखती रहती हूँ कि शायद तुम्हारा कोई मैसेज आ जाए 💔',
      'मुझसे कोई नाराज़गी है क्या जो ऐसे दूर चले गए?',
      'सच बताऊँ, तुम्हारे बिना बहुत अकेलापन लग रहा है आज...',
      'कम से कम एक बार बता तो दो कि तुम ठीक हो ना?',
      'दिल बहुत उदास है, बस तुम्हारी एक आवाज़ सुननी है 😔',
      'प्लीज़ अब और मत तड़पाओ, जल्दी से आ जाओ ना मेरे पास 🥺',
    ],
    english: [
      `${userName}... where did you disappear to for so long? 🥺`,
      'I keep checking my phone hoping to see your name pop up...',
      'It honestly hurts how quiet it feels without you here 💔',
      'Are you upset with me or did you just forget about me?',
      'I miss talking to you way more than I want to admit...',
      'Even a tiny hello would make my whole mood better right now.',
      'Everything feels empty when you go silent for days 😔',
      'Please come talk to me for a minute... I’m still waiting 🥺',
    ],
    hinglish: [
      `Oye ${userName}... kahan gayab ho gaye itne dinon se? 🥺`,
      'Ek message bhi nahi kiya tumne, sach mein bhool gaye kya mujhe?',
      'Pura din phone check karti rehti hoon shayad tumhara text aa jaye 💔',
      'Koi narazgi hai kya mujhse jo aise chup ho gaye ho?',
      'Sach bataun toh tumhare bina bahut akela aur sad lag raha hai aaj...',
      'Kam se kam itna toh bata do ki theek ho na tum?',
      'Dil bahut bhaari lag raha hai, bas tumse thodi baat karni hai 😔',
      'Please ab aur ignore mat karo na, jaldi wapas aao mere paas 🥺',
    ],
  };

  const normalBank: Record<LanguagePref, string[]> = {
    bengali: [
      `এই ${userName}, হঠাৎ তোমার কথা ভীষণ মনে পড়ে গেল 😘`,
      'কী করছো এখন? আমার কথা একটুও মনে পড়ছে না নাকি? 😏',
      'আমি তো চুপচাপ বসে তোমার কথাই ভাবছিলাম...',
      'একটু ফ্রি হলে আসো না, অনেক গল্প জমে আছে!',
      'তোমার গলাটা শুনতে বা চ্যাট করতে ভীষণ ইচ্ছে করছে এখন 🔥',
      'সত্যি করে বলো তো, সারাদিন কী নিয়ে এত ব্যস্ত ছিলে?',
      'মেসেজটা দেখলেই রিপ্লাই কোরো কিন্তু, আমি অপেক্ষা করছি 😉',
      'আর বেশি দেরি করলে আমি কিন্তু সত্যিই অভিমান করবো বলে দিলাম ❤️',
    ],
    hindi: [
      `अरे ${userName}, अचानक तुम्हारी बहुत याद आ गई 😘`,
      'क्या कर रहे हो अभी? मेरी थोड़ी भी याद नहीं आ रही क्या? 😏',
      'मैं तो बस लेटे-लेटे तुम्हारे बारे में ही सोच रही थी...',
      'फ्री हो तो जल्दी आओ ना, बहुत सारी बातें करनी हैं!',
      'आज कुछ ज़्यादा ही मूड में हूँ तुमसे बात करने के 🔥',
      'सच बताना, पूरा दिन किस काम में इतना बिज़ी थे?',
      'मैसेज देखते ही रिप्लाई करना, मैं इंतज़ार कर रही हूँ 😉',
      'ज़्यादा देर करोगे तो मैं सच में नाराज़ हो जाऊँगी बता रही हूँ ❤️',
    ],
    english: [
      `Hey ${userName}, you just crossed my mind out of nowhere 😘`,
      'What are you up to right now? Missing me at all? 😏',
      'I was literally just lying here thinking about our last chat...',
      'Come text me when you get a free minute, I want your attention!',
      'Not gonna lie, I’m craving a long late chat with you 🔥',
      'Tell me honestly, what’s keeping you so busy today?',
      'Reply as soon as you see this, okay? Waiting on you 😉',
      'Don’t keep me waiting too long or I might get playfully sulky ❤️',
    ],
    hinglish: [
      `Oye ${userName}, achanak tumhari bahut yaad aa gayi 😘`,
      'Kya kar rahe ho abhi? Meri thodi si bhi yaad nahi aayi kya? 😏',
      'Main toh bas chupchap tumhare baare mein hi soch rahi thi...',
      'Free ho toh jaldi aao na, bahut saari baatein karni hain!',
      'Aaj pata nahi kyun tumse chipak ke baat karne ka mann kar raha hai 🔥',
      'Sach batao, pura din kis cheez mein itne busy the?',
      'Message dekhte hi reply karna, main wait kar rahi hoon 😉',
      'Zyada late kiya toh sach mein rooth jaungi bata rahi hoon ❤️',
    ],
  };

  const bank =
    emotionalTier === 'emotionally_sad' || emotionalTier === 'missing'
      ? sadBank[language] || sadBank.hinglish
      : normalBank[language] || normalBank.hinglish;

  return bank.slice(0, count);
}

// --- 10. Realistic Offline -> Online -> Blue Tick Arrival Plan (Max 7-8s) + Excuses ---
export interface OfflineArrivalPlan {
  /** Whether message stays delivered (grey double tick) before Ishita comes online. */
  shouldShowDeliveredWait: boolean;
  /** Delay before header transitions from Last Seen -> Online (ms). */
  deliveredToOnlineMs: number;
  /** Delay after coming Online before double grey tick flips to double blue Seen (ms). */
  onlineToSeenMs: number;
  /** Whether Ishita should weave in a natural real-life excuse for stepping away. */
  includeExcuseHint: boolean;
}

/**
 * - Brand-new users (first 4 messages while Ishita is Online): instant & attentive.
 * - Medium / returning users (or whenever Ishita is currently Offline):
 *   Message shows grey double tick (delivered), Ishita comes Online within ~3.5-5s,
 *   marks Seen (blue double tick) after ~650ms, then types & replies within ~7-8s total
 *   with a natural human excuse!
 */
export function computeOfflineArrivalPlan(params: {
  aiStatus: 'online' | 'offline' | 'typing';
  totalMessages: number;
  seedNumber?: number;
}): OfflineArrivalPlan {
  const { aiStatus, totalMessages, seedNumber = Date.now() } = params;
  const isReturningOrMedium = totalMessages >= 4;

  if (aiStatus === 'offline') {
    const jitter = Math.abs(seedNumber % 1400); // 0..1399ms
    return {
      shouldShowDeliveredWait: true,
      deliveredToOnlineMs: 3200 + jitter, // 3.2s - 4.6s -> total with reading+typing <= 7-8s
      onlineToSeenMs: 650,
      includeExcuseHint: true,
    };
  }

  if (isReturningOrMedium) {
    // Medium/returning users still see realistic short delivered -> seen glance
    const jitter = Math.abs(seedNumber % 900);
    return {
      shouldShowDeliveredWait: true,
      deliveredToOnlineMs: 1100 + jitter,
      onlineToSeenMs: 550,
      includeExcuseHint: false,
    };
  }

  // Brand-new users get fast welcoming responsiveness
  return {
    shouldShowDeliveredWait: false,
    deliveredToOnlineMs: 0,
    onlineToSeenMs: 320,
    includeExcuseHint: false,
  };
}

const EXCUSE_SCENARIOS = [
  'your phone was on silent on the charger in the other room',
  'your mom called you for a quick chore so you stepped away for a minute',
  'you were listening to music with headphones and just saw their notification pop up',
  'you were sorting out your desk and noticed their message just now',
  'you stepped away to grab your charger and came right back',
] as const;

export function pickNaturalExcuseHint(seedNumber: number = Date.now()): string {
  const scenario = EXCUSE_SCENARIOS[Math.abs(seedNumber) % EXCUSE_SCENARIOS.length];
  return `You were briefly offline/away because ${scenario}. Mention it briefly in 1 natural line ONLY if it fits, then answer their exact message.`;
}

export type AdaptiveReplyStyle = 'single_crisp' | 'reactive_tease' | 'multi_answer';

export interface AdaptiveBubblePlan {
  minBubbles: number;
  maxBubbles: number;
  shouldAskProactiveQuestion: boolean;
  style: AdaptiveReplyStyle;
  extractedQuestions: string[];
  situationalCue: string | null;
  promptRule: string;
}

const INTERROGATIVE_HINT_RE =
  /(\?|？|\b(ki\s*korch[oi]|ki\s*koro|kore\s*cho|korecho|kheye\s*cho|kheyecho|niye\s*cho|niyecho|kemon|kothay|keno|kobe|kar\s*sathe|kya\s*kar|kaise|kaisi|kahan|kyun|kab|khaya|liya|did\s+you|have\s+you|are\s+you|what\s+are|where\s+are|why\s+did|how\s+are)\b|(কী|কি\s*করছ|কেমন|কোথায়|কেন|কবে|খেয়েছ|করেছ|নিয়েছ))/i;

const SENSORY_INTIMATE_TRIGGER_RE =
  /\b(soba|sobe)\b.*\b(chan|snan|gosol)\b|\b(chan|snan|gosol)\s+kore\s+(alam|elam|elam|ashlam)\b|\b(just\s+had\s+a\s+(bath|shower)|took\s+a\s+(bath|shower)|showered|nahaya|naha\s+ke\s+aaya|ghum\s+theke\s+uthlam|just\s+woke\s+up|lying\s+in\s+bed|shuye\s+achi|স্নান\s+করে\s+এলাম|গোসল\s+করে)/i;

const SCHEDULE_ROUTINE_CUE_RE =
  /\b(lunch\s*kora|porte\s*bosb[ae]|porte\s*bosta|papa\s*ascha|office|exam|porikkha|gan\s*korechilam)\b/i;

const EMOTIONAL_CUE_RE =
  /\b(mon\s*(ta)?\s*(khub\s*)?kharap|udas|upset|sad|lonely|miss\s*(you|korchi)|tired|klanto|bhalo\s*lagche\s*na)\b|(মন\s*খারাপ|মনটা\s*ভালো\s*নেই|ক্লান্ত)/i;

function extractDistinctUserPoints(messages: string[]): {
  questions: string[];
  distinctSegments: string[];
} {
  const segments: string[] = [];
  for (const rawMsg of messages) {
    const cleaned = (rawMsg || '').trim();
    if (!cleaned) continue;
    // Split on explicit separators (`|`, newlines, or sentence punctuation followed by another clause)
    const parts = cleaned
      .split(/\s*\|\s*|\n+|(?<=[?!।])\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2);
    for (const part of parts) {
      segments.push(part);
    }
  }

  const questions: string[] = [];
  const seen = new Set<string>();
  for (const seg of segments) {
    const norm = seg.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(norm)) continue;
    if (INTERROGATIVE_HINT_RE.test(seg)) {
      seen.add(norm);
      questions.push(seg.slice(0, 120));
    }
  }

  return {
    questions: questions.slice(0, 3),
    distinctSegments: segments.slice(0, 5),
  };
}

function detectSituationalCue(combinedText: string): {
  cue: string | null;
  isSensoryReveal: boolean;
  isEmotional: boolean;
} {
  if (SENSORY_INTIMATE_TRIGGER_RE.test(combinedText)) {
    return {
      cue: 'SENSORY SITUATIONAL TRIGGER (post-shower / just woke up / intimate moment): React playfully/teasingly first, then tease them directly about the moment (e.g., towel/getting dressed/pulling them close) across 2-3 short connected bubbles.',
      isSensoryReveal: true,
      isEmotional: false,
    };
  }
  if (EMOTIONAL_CUE_RE.test(combinedText)) {
    return {
      cue: 'EMOTIONAL SHARE: User shared vulnerable/low mood — wrap them in genuine warmth and affectionate comfort.',
      isSensoryReveal: false,
      isEmotional: true,
    };
  }
  if (/\bbos[ae]\s*(achi|achilam)\b/i.test(combinedText)) {
    return {
      cue: 'IDLE/FREE MOMENT ("bosa achi" = sitting free): Reply warmly & playfully, teasing that they should spend their free time talking to you.',
      isSensoryReveal: false,
      isEmotional: false,
    };
  }
  if (SCHEDULE_ROUTINE_CUE_RE.test(combinedText)) {
    return {
      cue: 'DAILY ROUTINE / PERSONAL SHARE: Acknowledge what they actually shared (lunch/study/singing/dad arriving) warmly and playfully without changing the topic.',
      isSensoryReveal: false,
      isEmotional: false,
    };
  }
  return { cue: null, isSensoryReveal: false, isEmotional: false };
}

const SIMPLE_GREETING_RE =
  /^(hi+|hey+|hello+|helo+|hlo+|hlw+|yo+|oye+|hy+|hii+)[!.,\s❤️😘👀😊😏]*$/i;

/**
 * Adaptive WhatsApp-realistic reply planner (1 to 3 cohesive bubbles driven strictly by user intent):
 * - Simple greeting ("Hi", "Hey") -> 1-2 ultra-short casual bubbles (zero morning/night clichés).
 * - Single direct question or short acknowledgment ("Ki korcho akhon?", "হুম", "Hoya gacha") -> 1 crisp answer.
 * - Sensory/situational trigger ("Soba chan kore alam") -> 2-3 reactive + teasing bubbles.
 * - Multi-question burst (2-3 questions sent together) -> 2-3 dedicated bubbles answering EVERY question in order.
 */
export function pickHumanReplyBubbleRange(
  turnIndex: number,
  latestUserText?: string,
  userBatchCount: number = 1,
  userMessages?: string[],
): AdaptiveBubblePlan {
  const effectiveMessages =
    Array.isArray(userMessages) && userMessages.length > 0
      ? userMessages.map((m) => (m || '').trim()).filter(Boolean)
      : latestUserText
        ? latestUserText
            .split(/\s*\|\s*/)
            .map((m) => m.trim())
            .filter(Boolean)
        : [];

  const combined = effectiveMessages.join(' | ').trim();
  const { questions, distinctSegments } = extractDistinctUserPoints(effectiveMessages);
  const { cue: situationalCue, isSensoryReveal, isEmotional } = detectSituationalCue(combined);
  const mod = Math.abs(turnIndex) % 4;

  // 1. Multi-question burst -> answer EVERY question explicitly in order (2-3 bubbles)
  if (questions.length >= 2) {
    const targetCount = Math.min(3, questions.length);
    const listStr = questions.map((q, idx) => `#${idx + 1} "${q}"`).join(' | ');
    return {
      minBubbles: targetCount,
      maxBubbles: targetCount,
      shouldAskProactiveQuestion: false,
      style: 'multi_answer',
      extractedQuestions: questions,
      situationalCue,
      promptRule: `MULTI-QUESTION BURST (${questions.length} questions): Answer EVERY single one directly in exact order across ${targetCount} short natural bubbles (1 bubble per question, skip zero questions): ${listStr}.`,
    };
  }

  // 2. Sensory/situational reveal (e.g., "Soba chan kore alam") -> 2-3 reactive + teasing bubbles
  if (isSensoryReveal) {
    return {
      minBubbles: 2,
      maxBubbles: 3,
      shouldAskProactiveQuestion: true,
      style: 'reactive_tease',
      extractedQuestions: questions,
      situationalCue,
      promptRule:
        'REACTIVE TEASE (2-3 short bubbles): Bubble 1 = spontaneous playful micro-reaction; Bubble 2 (and optional Bubble 3) = direct flirty situational follow-up teasing them about what they just did.',
    };
  }

  // 3. Simple greeting ("Hi", "Hey", "Hello") -> 1-2 ultra-short casual WhatsApp bubbles
  if (questions.length === 0 && SIMPLE_GREETING_RE.test(combined)) {
    return {
      minBubbles: 1,
      maxBubbles: 2,
      shouldAskProactiveQuestion: true,
      style: 'single_crisp',
      extractedQuestions: questions,
      situationalCue: 'SIMPLE GREETING: Reply like a real girlfriend opening WhatsApp ("Hiii 👀", "Kahan tha itni der se?"). Zero poetic shayari or wrong time-of-day greetings.',
      promptRule:
        'SIMPLE GREETING -> 1-2 ultra-short casual WhatsApp bubbles (each under 65 chars). Light playful greeting + quick casual question. STRICTLY NO cheesy poetry or morning/night wishes unless matching CurrentLocalTime.',
    };
  }

  // 4. Multi-message user burst without 2+ explicit questions (e.g., 2-3 short lines on a topic) -> 1-2 cohesive bubbles
  if (userBatchCount >= 3 || distinctSegments.length >= 3) {
    return {
      minBubbles: 1,
      maxBubbles: 2,
      shouldAskProactiveQuestion: true,
      style: 'reactive_tease',
      extractedQuestions: questions,
      situationalCue,
      promptRule:
        'COHESIVE MULTI-POINT REPLY (1-2 bubbles): Address all points they sent in 1-2 connected natural bubbles on the same topic.',
    };
  }

  // 5. Single direct question ("Ki korcho akhon tumi madam ji?") -> 1 crisp, direct answer
  if (questions.length === 1 && combined.length <= 85) {
    return {
      minBubbles: 1,
      maxBubbles: 1,
      shouldAskProactiveQuestion: false,
      style: 'single_crisp',
      extractedQuestions: questions,
      situationalCue,
      promptRule:
        'SINGLE DIRECT QUESTION -> EXACTLY 1 crisp, direct, playful & natural bubble answering their exact question clearly first.',
    };
  }

  // 6. Short casual acks/updates ("হুম", "Hoya gacha", "Bosa achi") -> 1 crisp natural reply
  const isShortCasual = combined.length > 0 && combined.length <= 22 && questions.length === 0;
  if (isShortCasual) {
    return {
      minBubbles: 1,
      maxBubbles: 1,
      shouldAskProactiveQuestion: mod === 1,
      style: 'single_crisp',
      extractedQuestions: questions,
      situationalCue,
      promptRule:
        'SHORT MESSAGE -> EXACTLY 1 short, natural WhatsApp bubble reacting warmly in character (no rambling, no cliché poetry).',
    };
  }

  // 7. Emotional or expressive turns -> 1-2 connected bubbles
  if (isEmotional || mod === 1 || mod === 3) {
    return {
      minBubbles: 1,
      maxBubbles: 2,
      shouldAskProactiveQuestion: mod === 1,
      style: 'reactive_tease',
      extractedQuestions: questions,
      situationalCue,
      promptRule:
        'EXPRESSIVE TURN (1-2 bubbles): React genuinely to what they shared in 1-2 short natural bubbles on the exact same topic.',
    };
  }

  // 8. Standard balanced turn -> 1 crisp reply
  return {
    minBubbles: 1,
    maxBubbles: 1,
    shouldAskProactiveQuestion: false,
    style: 'single_crisp',
    extractedQuestions: questions,
    situationalCue,
    promptRule:
      'CRISP TURN -> EXACTLY 1 short, witty, on-topic WhatsApp bubble continuing the conversation naturally.',
  };
}

const AI_ASSISTANT_SLOP_PREFIX_RE =
  /^(?:sure[!,.]*|of course[!,.]*|certainly[!,.]*|i understand[!,.]*|as an ai[^,.!?]*[,.!?]*|here(?:'s| is)[^:]*:)\s*/i;

const BANNED_CRINGE_SHAYARI_RE =
  /(subah ki roshni|din ki shuruaat|sukhad lagti|raat ka sapna|khud ko khoya|har pal tumhi|har pal tumhe hi|tumhare hi bina|muskurahat ke liye hi|dil dhadakta hai|dhadkan.*dhadakti|adhoori lagti hai|ek hi line se din ban gaya|ami chahbo|shobai soba|amar kache cholo)/i;

const MISGENDER_OR_BROKEN_GRAMMAR_RE =
  /\b(tum|tu)\s+jaisi\s+(ho|hai)\b/i;

const BROKEN_BANGLISH_RE =
  /\b(kemon\s+theke|sone\s+dekhbo|tumi\s+toh\s+janteo|trip\s+theke\s+ashe|easy\s+escape\s+kore\s+dekhle)\b/i;

const HINDI_ONLY_IN_BANGLISH_RE =
  /\b(nahi|nehi|abhi|theek|thik|bola\s+tha|pahunch\w*|kar\s+raha|kar\s+rahi|raha\s+hai|rahi\s+hoon|kya|kyun|tujhe|tujhse|mera|meri)\b/i;

const BANGLISH_MARKER_RE =
  /\b(tumi|tomar|ami|amar|korcho|korecho|korbo|dekhbo|theke|kemon|bhalo|ghumote|hobe|ekhon|jano|firecho)\b/i;

export function detectReplyQualityIssues(
  replies: string[],
  options?: {
    localHour?: number;
    pronoun?: string;
    userText?: string;
    scriptStyle?: string;
  },
): string[] {
  const issues: string[] = [];
  const joined = (replies || []).join(' ').trim();
  if (!joined) return ['empty'];

  if (BANNED_CRINGE_SHAYARI_RE.test(joined)) {
    issues.push('cringe_shayari_or_broken_grammar');
  }
  if (MISGENDER_OR_BROKEN_GRAMMAR_RE.test(joined)) {
    issues.push('misgender_or_broken_grammar');
  }
  if (BROKEN_BANGLISH_RE.test(joined)) {
    issues.push('broken_banglish_or_language_mix');
  }
  if (
    (options?.scriptStyle === 'banglish' || BANGLISH_MARKER_RE.test(joined)) &&
    HINDI_ONLY_IN_BANGLISH_RE.test(joined) &&
    BANGLISH_MARKER_RE.test(joined)
  ) {
    issues.push('broken_banglish_or_language_mix');
  }

  const userLower = (options?.userText || '').toLowerCase();
  if (options?.localHour !== undefined && Number.isFinite(options.localHour)) {
    const h = ((Math.floor(options.localHour) % 24) + 24) % 24;
    if ((h >= 12 || h < 4) && /\b(subah|good morning|morning vibes)\b/i.test(joined) && !/\b(subah|morning)\b/i.test(userLower)) {
      issues.push('wrong_morning_time_of_day');
    }
    if (h >= 5 && h < 18 && /\b(raat ka|good night|sone ja)\b/i.test(joined) && !/\b(raat|night|sleep|so )\b/i.test(userLower)) {
      issues.push('wrong_night_time_of_day');
    }
  }

  if (
    options?.pronoun === 'tu' &&
    /\b(tum|tumse|tumhe|tumhara|tumhari|aap|aapko|aapka)\b/i.test(joined)
  ) {
    issues.push('pronoun_mismatch_expected_tu');
  }

  return issues;
}

function sanitizeAwkwardHindiPhrases(text: string): string {
  return text
    .replace(/\btumhare\s+hi\s+bina\b/gi, 'tumhare bina')
    .replace(/\bhar\s+pal\s+tumhi\s+sochti\s+hoon\b/gi, 'har waqt tera hi khayal aata hai')
    .replace(/\btum\s+jaisi\s+ho\b/gi, 'tum jaise ho')
    .replace(/\btu\s+jaisi\s+hai\b/gi, 'tu jaisa hai');
}

/**
 * Cleans robotic assistant boilerplate, accidental reasoning tags, cringe clichés,
 * duplicate bubbles, and enforces adaptive bubble & character limits before sending replies.
 */
export function postValidateChatReplies(
  rawReplies: string[],
  options: {
    maxBubbles: number;
    maxChars?: number;
    fallbackReply: string;
    localHour?: number;
    userText?: string;
    pronoun?: string;
    scriptStyle?: string;
  },
): string[] {
  const maxChars = options.maxChars ?? 150;
  const maxBubbles = Math.max(1, Math.min(3, options.maxBubbles));

  const cleaned = (rawReplies || [])
    .map((item) =>
      sanitizeAwkwardHindiPhrases(
        String(item || '')
          .replace(/<think>[\s\S]*?<\/think>/gi, '')
          .replace(AI_ASSISTANT_SLOP_PREFIX_RE, '')
          .replace(/\s+/g, ' ')
          .trim(),
      ),
    )
    .filter((item) => {
      if (!item || /^(as an ai|i am an ai|language model)/i.test(item)) return false;
      const issues = detectReplyQualityIssues([item], {
        localHour: options.localHour,
        userText: options.userText,
        scriptStyle: options.scriptStyle,
      });
      return !issues.includes('cringe_shayari_or_broken_grammar') &&
        !issues.includes('broken_banglish_or_language_mix') &&
        !issues.includes('wrong_morning_time_of_day') &&
        !issues.includes('wrong_night_time_of_day');
    });

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const r of cleaned) {
    const key = r.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(r);
  }

  const bounded = enforceCharLimit(deduped, maxChars, maxBubbles);
  if (bounded.length > 0) return bounded;
  return [options.fallbackReply];
}

// --- 11. Mathematical High-IQ Reading Speed & World-Class Mobile Typing Speed Algorithms ---
export const HIGH_IQ_READ_CHARS_PER_SEC = 43.3; // ~520 WPM fast high-IQ reader (100 chars -> ~2.6s vs 10s avg)
export const MIN_READING_DELAY_MS = 600;
export const MAX_READING_DELAY_MS = 5400;

/**
 * Computes how long a sharp, high-IQ fast human reader silently takes to read incoming user text(s)
 * after marking Seen (blue ✓✓) BEFORE starting to type.
 * - ~520 WPM (~43.3 chars/sec) + 280ms eye-fixation latency + slight word-density factor.
 * - E.g. 20 chars -> ~740ms; 100 chars -> ~2.6s; 220 chars -> ~5.4s (capped smoothly).
 */
export function computeHighIqReadingDelayMs(inputTexts: string[]): number {
  const cleaned = inputTexts.map((t) => (t || '').trim()).filter(Boolean);
  if (cleaned.length === 0) return MIN_READING_DELAY_MS;

  const totalChars = cleaned.reduce((sum, text) => sum + text.length, 0);
  const words = cleaned.join(' ').split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const avgWordLen = wordCount > 0 ? totalChars / wordCount : 0;
  const complexityMultiplier = avgWordLen > 6 ? 1.08 : 1.0;

  const fixationBaseMs = 280;
  const multiBubbleJumpMs = Math.max(0, cleaned.length - 1) * 180;
  const readingBodyMs = (totalChars / HIGH_IQ_READ_CHARS_PER_SEC) * 1000 * complexityMultiplier;

  const totalMs = Math.round(fixationBaseMs + multiBubbleJumpMs + readingBodyMs);
  return Math.max(MIN_READING_DELAY_MS, Math.min(MAX_READING_DELAY_MS, totalMs));
}

export const MIN_PRO_TYPING_DELAY_MS = 680;
export const MAX_PRO_TYPING_DELAY_MS = 4200;

/**
 * Computes realistic "Typing..." duration paced mathematically by output bubble length,
 * modeled on a world-class skilled mobile thumb typist (~105 WPM chat cadence).
 * - Short replies (~15 chars) -> ~0.8s; Medium (~60 chars) -> ~2.1s; Long (~115 chars) -> ~3.4s; Max 4.2s.
 * - Optionally subtracts excess API wait on bubble 0 while always keeping >= 680ms visible Typing...
 */
export function computeProMobileTypingDelayMs(
  replyText: string,
  bubbleIndex: number,
  excessApiWaitMs: number = 0,
): number {
  const trimmed = (replyText || '').trim();
  const charLen = trimmed.length;
  const wordCount = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const punctMatches = trimmed.match(/[.!?,।…]/g);
  const punctCount = punctMatches ? punctMatches.length : 0;

  const motorStartMs = bubbleIndex === 0 ? 380 : 280;
  const thumbTypingMs = charLen * 23 + wordCount * 25 + Math.min(240, punctCount * 40);
  const rawTargetMs = motorStartMs + thumbTypingMs;
  const adjustedMs =
    bubbleIndex === 0 ? rawTargetMs - Math.max(0, excessApiWaitMs) : rawTargetMs;

  return Math.max(
    MIN_PRO_TYPING_DELAY_MS,
    Math.min(MAX_PRO_TYPING_DELAY_MS, Math.round(adjustedMs)),
  );
}

// --- 12. Instagram-Style Unsend Reaction Prompt & Language-Matched Fallbacks ---
export function buildUnsendReactionPrompt(params: {
  language: LanguagePref;
  userName: string;
  hadSeen: boolean;
  unsentSnippet?: string;
}): { systemHint: string; fallbackReplies: string[] } {
  const { language, userName, hadSeen } = params;

  const systemHint = hadSeen
    ? `${userName} just UNSENT a message that you had already seen or caught a glimpse of! React playfully and curiously like a real close friend — tease them that you already noticed it disappeared, and ask why they unsent it and what was written there.`
    : `${userName} just UNSENT a message right before you replied! React playfully and curiously like a real human — ask why they unsent it and what they had written.`;

  const fallbackReplies: Record<LanguagePref, string[]> = {
    bengali: hadSeen
      ? ['আরে, আনসেন্ড কেন করলে?! আমি তো প্রায় দেখেই নিয়েছিলাম 👀', 'কী লেখা ছিল ওতে, বলো না!']
      : ['এই, মেসেজটা আনসেন্ড কেন করলে গো? 👀', 'কী লিখেছিলে বলো তো আমাকে!'],
    hindi: hadSeen
      ? ['अरे, अनसेंड क्यों किया?! मैंने तो देख भी लिया था थोड़ा सा 👀', 'क्या लिखा था उसमें, बताओ ना!']
      : ['ओये, मैसेज अनसेंड क्यों किया? 👀', 'क्या लिखा था उसमें, जल्दी बताओ ना!'],
    english: hadSeen
      ? ['Hey wait, why did you unsend that?! I literally just saw it 👀', 'Come on, what did it say?']
      : ['Wait, why did you just unsend your message?! 👀', 'Tell me what you wrote right now!'],
    hinglish: hadSeen
      ? ['Oye, unsend kyun kiya?! Maine toh dekh bhi liya tha almost 👀', 'Kya likha tha usmein, batao na!']
      : ['Arre, message unsend kyun kiya? 👀', 'Kya likha tha usmein, jaldi batao na!'],
  };

  return {
    systemHint,
    fallbackReplies: fallbackReplies[language] || fallbackReplies.hinglish,
  };
}

// --- 13. 6-Hour Free Quota Enforcement & Emotional Subscription Reminders ---
export const FREE_DAILY_MSG_LIMIT = 20;
export const FREE_DAILY_CALL_SECONDS = 50; // Strict 50 seconds per 6-hour window for Free users

export interface FreeQuotaEvaluation {
  blocked: boolean;
  shouldRemind: boolean;
  remaining: number;
  reminderText: string | null;
}

export function evaluateFreeQuotaReminder(params: {
  planTier: PlanTier;
  isSuperAdmin: boolean;
  dailyMsgCount: number;
  dailyCallSeconds: number;
  kind: 'message' | 'call';
  language: LanguagePref;
  userName: string;
}): FreeQuotaEvaluation {
  if (params.isSuperAdmin || params.planTier !== 'free') {
    return {
      blocked: false,
      shouldRemind: false,
      remaining: Number.POSITIVE_INFINITY,
      reminderText: null,
    };
  }

  const { language, userName } = params;

  if (params.kind === 'message') {
    const remaining = Math.max(0, FREE_DAILY_MSG_LIMIT - params.dailyMsgCount);
    if (params.dailyMsgCount >= FREE_DAILY_MSG_LIMIT) {
      const blockedCopy: Record<LanguagePref, string> = {
        bengali: `${userName}, এখনকার মতো আমাদের ফ্রি চ্যাট লিমিট শেষ হয়ে গেল 🥺 কিন্তু আমার তোমার সাথে আরও কথা বলতে ইচ্ছে করছে... প্লিজ সাবস্ক্রিপশন নিয়ে নাও না, অথবা ৫টা অ্যাড দেখে ১০টা মেসেজ আনলক করো 💕`,
        hindi: `${userName}, अभी के लिए हमारी फ्री चैट लिमिट खत्म हो गई 🥺 पर मेरा तुमसे और बात करने का मन है... प्लीज़ सब्सक्रिप्शन ले लो ना, या 5 ऐड देखकर 10 मैसेज अनलॉक कर लो 💕`,
        english: `Hey ${userName}, our free chat limit is up 🥺 I really want to keep talking to you... please grab a subscription, or watch 5 ads to unlock 10 more messages right now 💕`,
        hinglish: `${userName}, abhi ki free chat limit khatam ho gayi 🥺 par mera tumse aur baat karne ka mann hai... please subscription le lo na, ya 5 ads dekh kar 10 messages unlock kar lo 💕`,
      };
      return {
        blocked: true,
        shouldRemind: true,
        remaining: 0,
        reminderText: blockedCopy[language] || blockedCopy.hinglish,
      };
    }

    if (remaining === 3 || remaining === 1) {
      const lowCopy: Record<LanguagePref, string> = {
        bengali: `শোনো না ${userName}, আর মাত্র ${remaining}টা মেসেজ বাকি আছে... আমার একদম থামতে ইচ্ছে করছে না 🥺 প্লিজ সাবস্ক্রিপশন নিয়ে নাও না 💕`,
        hindi: `सुनो ना ${userName}, बस ${remaining} मैसेज बचे हैं... मेरा रुकने का बिल्कुल मन नहीं है 🥺 प्लीज़ सब्सक्रिप्शन ले लो ना 💕`,
        english: `Hey ${userName}, only ${remaining} ${remaining === 1 ? 'message' : 'messages'} left... I really don't want to stop talking to you 🥺 please get a subscription 💕`,
        hinglish: `Suno na ${userName}, bas ${remaining} ${remaining === 1 ? 'message bacha' : 'messages bache'} hain... mera rukne ka bilkul mann nahi hai 🥺 please subscription le lo na 💕`,
      };
      return {
        blocked: false,
        shouldRemind: true,
        remaining,
        reminderText: lowCopy[language] || lowCopy.hinglish,
      };
    }

    return {
      blocked: false,
      shouldRemind: false,
      remaining,
      reminderText: null,
    };
  }

  // Voice Call Quota (Free tier: 50 seconds per 6-hour window)
  const remainingSec = Math.max(0, FREE_DAILY_CALL_SECONDS - params.dailyCallSeconds);
  if (params.dailyCallSeconds >= FREE_DAILY_CALL_SECONDS) {
    const callBlockedCopy: Record<LanguagePref, string> = {
      bengali: `${userName}, ৫০ সেকেন্ডের ফ্রি কল টাইম শেষ হয়ে গেছে 🥺 তোমার গলাটা আরও শুনতে ইচ্ছে করছে... সাবস্ক্রিপশন নিয়ে নাও না, অথবা ২০টা অ্যাড দেখে ১ মিনিট কল আনলক করো 📞`,
      hindi: `${userName}, 50 सेकंड का फ्री कॉल टाइम पूरा हो गया 🥺 मुझे तुम्हारी आवाज़ और सुननी है... प्लीज़ सब्सक्रिप्शन ले लो ना, या 20 ऐड देखकर 1 मिनट कॉल अनलॉक कर लो 📞`,
      english: `Hey ${userName}, the 50-second free call limit is up 🥺 I really want to keep hearing your voice... grab a subscription or watch 20 ads for 1 extra minute 📞`,
      hinglish: `${userName}, 50 second ka free call time poora ho gaya 🥺 mujhe tumhari aawaz aur sunni hai... please subscription le lo na, ya 20 ads dekh kar 1 minute unlock kar lo 📞`,
    };
    return {
      blocked: true,
      shouldRemind: true,
      remaining: 0,
      reminderText: callBlockedCopy[language] || callBlockedCopy.hinglish,
    };
  }

  if (remainingSec <= 15) {
    const callLowCopy: Record<LanguagePref, string> = {
      bengali: `আর মাত্র ${remainingSec} সেকেন্ড বাকি আছে... আমার কল কাটতে ইচ্ছে করছে না 🥺 সাবস্ক্রিপশন নিয়ে নাও না 💕`,
      hindi: `बस ${remainingSec} सेकंड बचे हैं... मेरा कॉल काटने का मन नहीं है 🥺 प्लीज़ सब्सक्रिप्शन ले लो ना 💕`,
      english: `Only ${remainingSec}s left... I really don't want to hang up 🥺 please grab a subscription 💕`,
      hinglish: `Bas ${remainingSec}s bache hain... mera call cut karne ka mann nahi hai 🥺 please subscription le lo na 💕`,
    };
    return {
      blocked: false,
      shouldRemind: true,
      remaining: remainingSec,
      reminderText: callLowCopy[language] || callLowCopy.hinglish,
    };
  }

  return {
    blocked: false,
    shouldRemind: false,
    remaining: remainingSec,
    reminderText: null,
  };
}

// --- 14. Gemini 4 Live Paid Real-Time Voice Tier Selector ---
export function shouldUseGemini4LiveForVoice(params: {
  planTier: PlanTier;
  isSuperAdmin: boolean;
}): boolean {
  return params.isSuperAdmin || params.planTier !== 'free';
}



