export const LIVE_INPUT_SAMPLE_RATE = 16000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24000;

/**
 * Encodes a Uint8Array to base64 safely in chunks (avoids call-stack overflow on large buffers)
 * in both browser and Node.js runtimes.
 */
export function encodeBytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let part = '';
    for (let j = 0; j < slice.length; j++) {
      part += String.fromCharCode(slice[j]);
    }
    binary += part;
  }
  return btoa(binary);
}

/**
 * Decodes a base64 string into a Uint8Array in both browser and Node.js runtimes.
 */
export function decodeBase64ToBytes(base64: string): Uint8Array {
  const cleaned = (base64 || '').trim();
  if (!cleaned) return new Uint8Array(0);
  if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
    const buf = Buffer.from(cleaned, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Converts Web Audio Float32 samples [-1, 1] into signed 16-bit little-endian PCM bytes
 * encoded as base64 for Gemini 4 Live (`audio/pcm;rate=16000`).
 */
export function float32ToPcm16Base64(samples: Float32Array): string {
  if (samples.length === 0) return '';
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(i * 2, int16, true); // little-endian
  }
  return encodeBytesToBase64(new Uint8Array(buffer));
}

/**
 * Converts base64-encoded signed 16-bit little-endian PCM audio (24kHz from Gemini 4 Live)
 * into Web Audio Float32 samples [-1, 1].
 */
export function pcm16Base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const bytes = decodeBase64ToBytes(base64);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount === 0) return new Float32Array(new ArrayBuffer(0));
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const out = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

/**
 * Computes root-mean-square signal amplitude for live orb & equalizer visualization.
 */
export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Computes the next gapless playback start timestamp on an AudioContext timeline.
 */
export function computeNextAudioStartTime(currentTime: number, scheduledCursor: number): number {
  return Math.max(currentTime, scheduledCursor);
}
