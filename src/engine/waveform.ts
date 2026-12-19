/**
 * Pure deterministic voice-note waveform generator & live frame modulator.
 * Runs cleanly with zero DOM dependencies so it can be unit tested directly.
 */

export const DEFAULT_WAVEFORM_BARS = 28;

function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Generates a natural speech-like waveform silhouette in [0.18, 1.0]
 * unique to each voice note seed (message id + text).
 */
export function generateWaveformProfile(
  seed: string,
  barCount: number = DEFAULT_WAVEFORM_BARS,
): number[] {
  const count = Math.max(8, Math.min(64, Math.round(barCount)));
  let state = fnv1aHash(seed || 'ishita-voice-note') || 0x9e3779b9;

  const nextRand = (): number => {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0xffffffff;
  };

  // Pick 2–3 natural syllable-group phrase peaks along the clip
  const phraseFreq = 1.6 + nextRand() * 1.4;
  const phrasePhase = nextRand() * Math.PI * 2;
  const pauseCenter = 0.35 + nextRand() * 0.3;

  const raw: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    // Gentle voice fade-in & fade-out envelope at ends
    const edgeEnvelope = Math.sin(Math.PI * (0.08 + t * 0.84));
    // Phrase cadence modulation
    const phraseWave = 0.55 + 0.45 * Math.sin(t * Math.PI * phraseFreq * 2 + phrasePhase);
    // Natural breath pause dip
    const pauseDip = 1 - 0.38 * Math.exp(-Math.pow((t - pauseCenter) / 0.11, 2));
    // Micro syllable randomness
    const jitter = 0.48 + nextRand() * 0.52;

    const val = edgeEnvelope * phraseWave * pauseDip * jitter;
    raw.push(val);
  }

  // Light 3-tap smoothing so adjacent bars feel acoustically cohesive
  const smoothed = raw.map((v, i) => {
    const prev = i > 0 ? raw[i - 1] : v;
    const next = i < raw.length - 1 ? raw[i + 1] : v;
    return prev * 0.2 + v * 0.6 + next * 0.2;
  });

  const maxVal = Math.max(...smoothed, 0.001);
  return smoothed.map((v) => {
    const normalized = v / maxVal;
    return Number((0.18 + normalized * 0.82).toFixed(3));
  });
}

export interface DynamicWaveformParams {
  baseBars: number[];
  /** Normalized playback progress in [0, 1]. */
  progress: number;
  /** Elapsed animation clock in seconds. */
  timeSec: number;
  /** Optional real-time FFT byte frequency bins (0..255) from Web Audio AnalyserNode. */
  frequencyBins?: Uint8Array | null;
  /** True while audio is fetching/decoding before playback starts. */
  isLoading?: boolean;
}

/**
 * Computes dynamic per-bar amplitude heights in [0.16, 1.0] for the current animation frame.
 * Blends live Web Audio frequency energy when present, or falls back to a smooth
 * speech-cadence wave anchored around the active playhead.
 */
export function computeDynamicWaveformFrame(params: DynamicWaveformParams): number[] {
  const { baseBars, progress, timeSec, frequencyBins, isLoading } = params;
  const count = baseBars.length;
  if (count === 0) return [];

  const clampedProgress = Math.max(0, Math.min(1, progress));

  if (isLoading) {
    return baseBars.map((base, i) => {
      const t = i / Math.max(1, count - 1);
      const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 6.2 - t * Math.PI * 2.4);
      const val = base * (0.48 + shimmer * 0.44);
      return Math.max(0.16, Math.min(1, val));
    });
  }

  // Detect whether real live FFT audio energy is flowing from AnalyserNode
  let hasLiveSignal = false;
  if (frequencyBins && frequencyBins.length > 0) {
    let peak = 0;
    for (let i = 0; i < frequencyBins.length; i++) {
      if (frequencyBins[i] > peak) peak = frequencyBins[i];
    }
    hasLiveSignal = peak > 6;
  }

  const playheadIdx = clampedProgress * (count - 1);

  return baseBars.map((base, i) => {
    const distFromHead = Math.abs(i - playheadIdx);
    // Gaussian spotlight right around the active playhead
    const headFocus = Math.exp(-Math.pow(distFromHead / 4.2, 2));

    if (hasLiveSignal && frequencyBins) {
      // Map bar index across the speech-rich lower/mid FFT bins (first 75% of bins)
      const usableBins = Math.max(1, Math.floor(frequencyBins.length * 0.75));
      const binIdx = Math.min(usableBins - 1, Math.floor((i / count) * usableBins));
      const binEnergy = frequencyBins[binIdx] / 255;
      // Blend live FFT amplitude with the clip's base silhouette + playhead highlight
      const dynamic =
        base * 0.42 +
        binEnergy * (0.48 + headFocus * 0.34) +
        0.08 * Math.sin(timeSec * 9 + i * 0.65) * headFocus;
      return Math.max(0.18, Math.min(1, dynamic));
    }

    // Organic speech-cadence oscillation when playing via SpeechSynthesis or silent/headless audio
    const speechPulse =
      0.5 +
      0.3 * Math.sin(timeSec * 10.5 + i * 0.72) +
      0.2 * Math.cos(timeSec * 6.4 - i * 1.15);
    const playedBoost = i <= playheadIdx ? 0.08 : -0.05;
    const bounce = headFocus * (0.28 + speechPulse * 0.42) + (1 - headFocus) * (speechPulse * 0.14);
    const val = base * 0.64 + bounce + playedBoost;
    return Math.max(0.16, Math.min(1, val));
  });
}

export function formatVoiceTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
