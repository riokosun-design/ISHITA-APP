export type ParticleKind = 'emoji' | 'spark';

export interface ReactionParticle {
  id: string;
  kind: ParticleKind;
  emoji: string;
  color: string;
  sizePx: number;
  startX: number;
  swayX: number;
  endX: number;
  endY: number;
  rotateDeg: number;
  peakScale: number;
  delayMs: number;
  durationMs: number;
}

export interface ReactionBurst {
  id: string;
  msgId: string;
  emoji: string;
  createdAt: number;
  particles: ReactionParticle[];
}

export const MAX_CONCURRENT_BURSTS = 6;
export const BURST_LIFETIME_MS = 1450;

const EMOJI_SPARK_PALETTES: Record<string, readonly string[]> = {
  '❤️': ['#e11d48', '#fb7185', '#fda4af', '#f43f5e'],
  '🥰': ['#ec4899', '#f43f5e', '#f9a8d4', '#fb7185'],
  '😍': ['#e11d48', '#f59e0b', '#fb7185', '#fbbf24'],
  '😂': ['#f59e0b', '#fbbf24', '#38bdf8', '#fcd34d'],
  '🥹': ['#38bdf8', '#818cf8', '#f472b6', '#93c5fd'],
  '😮': ['#38bdf8', '#a78bfa', '#fbbf24', '#60a5fa'],
  '🔥': ['#f97316', '#ef4444', '#fbbf24', '#fb923c'],
  '😢': ['#38bdf8', '#60a5fa', '#93c5fd', '#818cf8'],
  '😡': ['#ef4444', '#f97316', '#dc2626', '#fb923c'],
  '🙈': ['#ec4899', '#f59e0b', '#fb7185', '#f472b6'],
};

const DEFAULT_SPARK_PALETTE: readonly string[] = ['#e11d48', '#fb7185', '#f59e0b', '#fda4af'];

/**
 * Small deterministic PRNG (Mulberry32) so particle layouts are organic yet reproducible in unit tests.
 */
function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getSparkPaletteForEmoji(emoji: string): readonly string[] {
  return EMOJI_SPARK_PALETTES[emoji] ?? DEFAULT_SPARK_PALETTE;
}

/**
 * Determines whether a reaction state change should emit floating particles.
 * Fires when reacting to Ishita's ('ai') messages by adding or switching an emoji pill.
 */
export function shouldEmitReactionParticles(params: {
  sender: 'user' | 'ai';
  prevEmoji: string | null;
  nextEmoji: string | null;
}): boolean {
  if (params.sender !== 'ai') return false;
  if (!params.nextEmoji) return false;
  return params.prevEmoji !== params.nextEmoji;
}

/**
 * Generates an organic fanned burst of floating emoji particles and subtle accent sparks
 * designed for compositor-only transforms (x, y, scale, rotate, opacity).
 */
export function generateReactionParticles(params: {
  emoji: string;
  seed: number;
  emojiCount?: number;
  sparkCount?: number;
}): ReactionParticle[] {
  const { emoji, seed, emojiCount = 5, sparkCount = 4 } = params;
  const rng = createSeededRng(seed);
  const palette = getSparkPaletteForEmoji(emoji);
  const particles: ReactionParticle[] = [];

  for (let i = 0; i < emojiCount; i++) {
    // Spread evenly across [-1, 1] with natural jitter so emojis fan cleanly without clumping
    const lane = emojiCount > 1 ? (i / (emojiCount - 1)) * 2 - 1 : 0;
    const jitter = (rng() - 0.5) * 0.45;
    const endX = Math.round((lane + jitter) * 38);
    const swayX = Math.round(endX * 0.48 + (rng() - 0.5) * 18);
    const endY = -Math.round(58 + rng() * 54); // -58px to -112px upward float
    const startX = Math.round((rng() - 0.5) * 10);
    const rotateDeg = Math.round((lane * 16) + (rng() - 0.5) * 18);
    const sizePx = Math.round(13 + rng() * 6); // 13px - 19px
    const peakScale = Number((0.92 + rng() * 0.34).toFixed(2));
    const delayMs = Math.round(i * 28 + rng() * 32);
    const durationMs = Math.round(820 + rng() * 340);

    particles.push({
      id: `ep-${seed}-${i}`,
      kind: 'emoji',
      emoji,
      color: palette[i % palette.length],
      sizePx,
      startX,
      swayX,
      endX,
      endY,
      rotateDeg,
      peakScale,
      delayMs,
      durationMs,
    });
  }

  for (let i = 0; i < sparkCount; i++) {
    const lane = sparkCount > 1 ? (i / (sparkCount - 1)) * 2 - 1 : 0;
    const jitter = (rng() - 0.5) * 0.6;
    const endX = Math.round((lane + jitter) * 44);
    const swayX = Math.round(endX * 0.55);
    const endY = -Math.round(42 + rng() * 48); // -42px to -90px crisp pop
    const startX = Math.round((rng() - 0.5) * 8);
    const rotateDeg = Math.round(rng() * 90);
    const sizePx = Math.round(4 + rng() * 3); // 4px - 7px micro-spark
    const peakScale = Number((0.95 + rng() * 0.35).toFixed(2));
    const delayMs = Math.round(rng() * 90);
    const durationMs = Math.round(560 + rng() * 240);

    particles.push({
      id: `sp-${seed}-${i}`,
      kind: 'spark',
      emoji,
      color: palette[i % palette.length],
      sizePx,
      startX,
      swayX,
      endX,
      endY,
      rotateDeg,
      peakScale,
      delayMs,
      durationMs,
    });
  }

  return particles;
}

/**
 * Removes expired particle bursts and caps active burst count for smooth 60fps performance
 * even when rapidly tapping emoji reactions.
 */
export function pruneReactionBursts(
  bursts: ReactionBurst[],
  now: number,
  maxAgeMs: number = BURST_LIFETIME_MS,
  maxCount: number = MAX_CONCURRENT_BURSTS,
): ReactionBurst[] {
  const active = bursts.filter((b) => now - b.createdAt < maxAgeMs);
  if (active.length <= maxCount) return active;
  return active.slice(active.length - maxCount);
}
