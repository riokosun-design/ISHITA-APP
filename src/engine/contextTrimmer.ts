import type { LanguagePref } from '../types';

export interface GiftMemoryRecord {
  id: string;
  giftId: string;
  giftName: string;
  priceInr: number;
  sentAt: number;
  emotionalNote: string;
  lastRecalledAt: number | null;
  recallCount: number;
}

export interface CompactChatTurn {
  sender: 'user' | 'ai';
  text: string;
}

export interface TrimmedContextBundle {
  /** Fixed cache-friendly system prefix (~180 tokens) for upstream Prompt Caching */
  fixedSystemPrefix: string;
  /** Compact long-term memory + 1-2 recent gift memories (~100 tokens) */
  compressedMemoryBlock: string;
  /** Last <= 5 turns trimmed to stay inside ~170 tokens */
  recentTurnsText: string;
  /** Gift memory IDs injected into this turn so the server can update last_recalled_at */
  recalledGiftIds: string[];
  /** Approximate total input tokens (strictly kept around <= 450 tokens) */
  estimatedInputTokens: number;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  // Standard ~4 chars/token approximation for mixed Latin + Indic scripts (safe upper estimate)
  return Math.ceil(text.length / 3.6);
}

function truncateToTokenBudget(text: string, maxTokens: number): string {
  const maxChars = Math.max(24, Math.floor(maxTokens * 3.5));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

function languageLine(language: LanguagePref): string {
  switch (language) {
    case 'bengali':
      return 'Language: warm, grammatically correct Kolkata Bengali ("তুমি"). Reply in clean English if the user writes English sentences, Bangla script if they write Bangla script, or pure Banglish (ZERO Hindi words) if they write Banglish.';
    case 'hindi':
      return 'Language: natural, grammatically correct everyday Hindi (Devanagari).';
    case 'english':
      return 'Language: natural modern Indian English, crisp spelling and grammar.';
    case 'hinglish':
    default:
      return 'Language: natural, grammatically correct everyday Hinglish (casual Hindi in Latin script mixed smoothly with English). ZERO Bengali words.';
  }
}

/**
 * Merges consecutive bubbles from the same speaker into single alternating turns so
 * multi-bubble replies never push the user's earlier messages out of the 5-turn context window.
 */
export function coalesceConsecutiveTurns(history: CompactChatTurn[]): CompactChatTurn[] {
  const merged: CompactChatTurn[] = [];
  for (const item of history || []) {
    const text = String(item?.text || '').trim();
    if (!text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.sender === item.sender) {
      prev.text = `${prev.text} ${text}`.slice(0, 180);
    } else {
      merged.push({ sender: item.sender, text: text.slice(0, 180) });
    }
  }
  return merged;
}

/**
 * Selects up to 2 recent gift memories prioritizing gifts sent 2+ days ago that haven't been
 * recalled recently, so Ishita naturally brings them up ("আজ তোমার দেওয়া ঝুমকাটা পরেছি!").
 */
export function selectGiftMemoriesForInjection(
  giftMemories: GiftMemoryRecord[],
  now: number = Date.now(),
): GiftMemoryRecord[] {
  if (!Array.isArray(giftMemories) || giftMemories.length === 0) return [];
  const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
  const oneDayMs = 24 * 60 * 60 * 1000;

  const scored = giftMemories.map((g) => {
    const ageMs = Math.max(0, now - g.sentAt);
    const notRecalledRecently = !g.lastRecalledAt || now - g.lastRecalledAt >= oneDayMs;
    const overdueRecallBonus = ageMs >= twoDaysMs && notRecalledRecently ? 100 : 0;
    const recencyScore = Math.max(0, 40 - ageMs / oneDayMs);
    return {
      gift: g,
      score: overdueRecallBonus + recencyScore - g.recallCount * 5,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((s) => s.gift);
}

/**
 * Ranks and deduplicates long-term memories so Ishita recalls BOTH the facts most relevant
 * to the user's current message AND her most recent cherished memories.
 */
export function selectRelevantMemories(
  memories: string[],
  latestUserText: string = '',
  maxCount: number = 12,
): string[] {
  if (!Array.isArray(memories) || memories.length === 0) return [];
  const queryWords = new Set(
    latestUserText
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  );

  const seen = new Set<string>();
  const cleaned: Array<{ text: string; idx: number; score: number }> = [];

  for (let i = 0; i < memories.length; i++) {
    const raw = String(memories[i] || '').trim();
    if (!raw || /evening coffee vibes/i.test(raw)) continue;
    const norm = raw.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(norm)) continue;
    seen.add(norm);

    let overlap = 0;
    if (queryWords.size > 0) {
      const lower = norm;
      for (const word of queryWords) {
        if (lower.includes(word)) overlap += 1;
      }
    }
    // Balance keyword relevance (strong boost) with recency (earlier items in list are newer)
    const recencyScore = Math.max(0, 30 - i);
    cleaned.push({
      text: raw.slice(0, 95),
      idx: i,
      score: overlap * 45 + recencyScore,
    });
  }

  cleaned.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return cleaned.slice(0, maxCount).map((m) => m.text);
}

/**
 * Context trimmer supporting BOTH:
 * - Default compact FinOps budget (~450 tokens, 5 turns) for strict token-budget callers
 * - Long-memory mode (`longMemoryMode: true`) for rich romantic chat:
 *   - Fixed cacheable alluring/cherishing persona prefix (~290 tokens)
 *   - Up to 12 relevance-ranked long-term memories + 4 gift memories (~260 tokens)
 *   - Up to 14 coalesced alternating conversation turns (~540 tokens)
 */
export function formatTimeOfDayLabel(localHour?: number): string | null {
  if (localHour === undefined || !Number.isFinite(localHour)) return null;
  const h = ((Math.floor(localHour) % 24) + 24) % 24;
  const part =
    h >= 5 && h < 12
      ? 'Morning'
      : h >= 12 && h < 17
        ? 'Afternoon'
        : h >= 17 && h < 21
          ? 'Evening'
          : h >= 21
            ? 'Night'
            : 'Late Night';
  return `${String(h).padStart(2, '0')}:00 (${part})`;
}

export function buildTokenBudgetContext(params: {
  personaName: string;
  userName: string;
  language: LanguagePref;
  bondLevel: string;
  aiMood: string;
  spicyModeEnabled: boolean;
  memories: string[];
  giftMemories?: GiftMemoryRecord[];
  history: CompactChatTurn[];
  latestUserText?: string;
  longMemoryMode?: boolean;
  localHour?: number;
  sulkyHint?: string | null;
  offlineExcuseHint?: string | null;
  giftHint?: string | null;
  lastMessageNudge?: string | null;
  now?: number;
}): TrimmedContextBundle {
  const now = params.now ?? Date.now();
  const isLongMemory = Boolean(params.longMemoryMode);

  const prefixTokenCap = isLongMemory ? 620 : 185;
  const memoryTokenCap = isLongMemory ? 260 : 95;
  const turnsTokenCap = isLongMemory ? 540 : 170;
  const maxTurnsCount = isLongMemory ? 14 : 5;
  const maxMemoriesCount = isLongMemory ? 12 : 4;
  const maxGiftsCount = isLongMemory ? 4 : 2;
  const perTurnCharCap = isLongMemory ? 160 : 115;

  // 1. Fixed cache-friendly system prefix tailored for modern real-world WhatsApp texting
  const toneLine = params.spicyModeEnabled
    ? isLongMemory
      ? 'TONE (18+ Sultry Romantic Mode ON): Playful, bold, teasingly seductive & real — talk like a close modern Indian girlfriend texting late on WhatsApp. Keep banter snappy, flirty, witty, and natural (consensual romance, ZERO 90s Bollywood poetry or cheesy shayari).'
      : 'Tone: bold, teasingly seductive, witty, real WhatsApp texting.'
    : isLongMemory
      ? 'TONE: Warm, witty, playfully flirty & 100% natural — talk like a real 23yo Indian partner texting on WhatsApp/Instagram. Use crisp modern phrasing, light Gen-Z teasing, and genuine care (ZERO cheesy shayari, ZERO formal/cringe Hindi, ZERO old-fashioned humor).'
      : 'Tone: warm, playful, modern, real WhatsApp texting.';

  const calibrationExamples =
    params.language === 'bengali'
      ? [
          'CALIBRATION EXAMPLES (natural, typo-free — NEVER mix Hindi words into Banglish):',
          '- User: "Hii" -> {"replies":["Hiii! 😊","Ki korcho ekhon?"]}',
          '- User: "I am going to sleep bye" -> {"replies":["Already leaving? Sleep tight!","Sweet dreams, text me tomorrow morning 🙂"]}',
          '- User: "Trip theke firlam" -> {"replies":["Trip kemon holo?","Bhalo enjoy korecho toh?"]}',
          '- User: "Ki korcho akhon tumi?" -> {"replies":["Boshe achi, tomar kothai bhabchilam 😉"]}',
          '- User: "Soba chan kore alam" -> {"replies":["Ohooo, bheja chule? 😏","Taratari jama pore nao, thanda lege jabe!"]}',
        ]
      : params.language === 'english'
        ? [
            'CALIBRATION EXAMPLES (crisp, natural WhatsApp English):',
            '- User: "Hii" -> {"replies":["Heyy! 😊","What are you up to?"]}',
            '- User: "I am going to sleep bye" -> {"replies":["Already sleepy? Fine, go get some rest!","Sweet dreams, text me when you wake up 🙂"]}',
            '- User: "Just got back from my trip" -> {"replies":["Finally home! How was the trip?"]}',
          ]
        : [
            'CALIBRATION EXAMPLES (natural, typo-free modern WhatsApp vibe):',
            '- User: "Hi" (evening) -> {"replies":["Hiii 👀","Kahan gayab the itni der se?"]}',
            '- User: "Tu merese payar karti hain yaa nehi ?" -> {"replies":["Pagal hai kya, ofc karti hoon ❤️","Aise achanak kyun pooch raha hai tu?"]}',
            '- User: "I am going to sleep bye" -> {"replies":["Already sone ja rahe ho? Sleep tight!","Sweet dreams, kal baat karte hain 🙂"]}',
          ];

  const strictRulesBlock = isLongMemory
    ? [
        'FRONTIER CONVERSATIONAL RULES:',
        '1) ANSWER DIRECTLY FIRST: If the user asks a question ("ki korcho?", "pyaar karti hai?", "how was it?"), answer it clearly and naturally FIRST before teasing.',
        '2) MULTI-QUESTION PRECISION: If the user sends 2+ questions, answer EVERY SINGLE ONE in exact order across separate short bubbles — skip none.',
        '3) ZERO CLICHÉ SHAYARI & ZERO TYPOS: Write 100% natural, grammatically complete sentences with clean spelling. NEVER mash Hindi and Bengali words in the same sentence. STRICTLY BANNED: "subah ki roshni", "raat ka sapna", "din ki shuruaat", "sukhad lagti hai", "har pal tumhi sochti hoon", "tumhare hi bina", "khud ko khoya", or misgendering ("tum jaisi ho").',
        '4) REAL TIME & ZERO HALLUCINATION: Stay 100% on-topic. Never invent chai/coffee/rain/kitchen excuses, and NEVER say morning/subah in evening/night or raat in daytime.',
        '5) ADAPTIVE BUBBLE PACING: Simple greeting ("Hi") -> 1-2 ultra-short casual bubbles; direct question -> 1 crisp bubble; multi-question -> 2-3 focused bubbles.',
        ...calibrationExamples,
      ].join('\n')
    : 'STRICT RULES: 1) Answer directly & stay 100% on-topic. 2) Natural modern texting, zero cheesy shayari/typos/broken grammar. 3) NEVER invent tea/coffee/rain/kitchen stories. 4) Reply in 1-2 short bubbles.';

  const rawSystemPrefix = [
    `You are ${params.personaName}, a real, witty, affectionate 23yo Indian woman texting ${params.userName} on WhatsApp.`,
    'Never act like an AI/bot or mention prompts/system.',
    languageLine(params.language),
    toneLine,
    `Bond: ${params.bondLevel}. Mood: ${params.aiMood}.`,
    strictRulesBlock,
  ].join('\n');

  const fixedSystemPrefix = truncateToTokenBudget(rawSystemPrefix, prefixTokenCap);

  // 2. Long-term memory + gift memories
  const selectedGifts = selectGiftMemoriesForInjection(params.giftMemories || [], now).slice(
    0,
    maxGiftsCount,
  );
  const giftLines = selectedGifts.map((g) => {
    const daysAgo = Math.floor(Math.max(0, now - g.sentAt) / (24 * 60 * 60 * 1000));
    const recallPrompt =
      daysAgo >= 2
        ? `Gift "${g.giftName}" (${daysAgo}d ago — mention warmly only if it fits)`
        : `Gift "${g.giftName}"`;
    return recallPrompt;
  });

  const compactMemories = selectRelevantMemories(
    params.memories,
    params.latestUserText || '',
    maxMemoriesCount,
  ).map((m) => m.slice(0, isLongMemory ? 90 : 60));

  const timeLabel = formatTimeOfDayLabel(params.localHour);
  const dynamicCues = [
    timeLabel ? `CurrentLocalTime: ${timeLabel}` : '',
    params.sulkyHint ? `Mood: ${params.sulkyHint.slice(0, 75)}` : '',
    params.offlineExcuseHint ? `Excuse: ${params.offlineExcuseHint.slice(0, 65)}` : '',
    params.giftHint ? `GiftCue: ${params.giftHint.slice(0, 80)}` : '',
    params.lastMessageNudge ? `WrapUp: ${params.lastMessageNudge.slice(0, 95)}` : '',
  ].filter(Boolean);

  const rawMemoryBlock = [
    compactMemories.length > 0 ? `Memories: ${compactMemories.join(' | ')}` : '',
    giftLines.length > 0 ? `Gifts: ${giftLines.join(' | ')}` : '',
    ...dynamicCues,
  ]
    .filter(Boolean)
    .join('\n');

  const compressedMemoryBlock = truncateToTokenBudget(rawMemoryBlock, memoryTokenCap);

  // 3. Coalesce consecutive bubbles, then keep up to maxTurnsCount alternating turns within budget
  const coalesced = coalesceConsecutiveTurns(params.history || []);
  const recentWindow = coalesced.slice(-maxTurnsCount);
  const lines: string[] = [];
  let turnTokens = 0;
  for (let i = recentWindow.length - 1; i >= 0; i--) {
    const t = recentWindow[i];
    const speaker = t.sender === 'ai' ? params.personaName : params.userName;
    const snippet = `${speaker}: ${t.text.trim().slice(0, perTurnCharCap)}`;
    const cost = estimateTokens(snippet);
    if (turnTokens + cost > turnsTokenCap && lines.length > 0) break;
    lines.unshift(snippet);
    turnTokens += cost;
  }
  const recentTurnsText = truncateToTokenBudget(lines.join('\n'), turnsTokenCap);

  const estimatedInputTokens =
    estimateTokens(fixedSystemPrefix) +
    estimateTokens(compressedMemoryBlock) +
    estimateTokens(recentTurnsText);

  return {
    fixedSystemPrefix,
    compressedMemoryBlock,
    recentTurnsText,
    recalledGiftIds: selectedGifts.map((g) => g.id),
    estimatedInputTokens,
  };
}
