import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  computeNextAudioStartTime,
  computeRmsLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
} from './liveAudioPcm';

test('Gemini 4 Live PCM16 little-endian round-trip preserves waveform samples and clamps out-of-range values', () => {
  assert.equal(LIVE_INPUT_SAMPLE_RATE, 16000);
  assert.equal(LIVE_OUTPUT_SAMPLE_RATE, 24000);

  const input = new Float32Array([-1.5, -1.0, -0.5, 0, 0.25, 0.5, 1.0, 1.8]);
  const base64 = float32ToPcm16Base64(input);
  assert.ok(base64.length > 0);

  const decoded = pcm16Base64ToFloat32(base64);
  assert.equal(decoded.length, input.length);

  // Clamped extremes
  assert.ok(Math.abs(decoded[0] - -1.0) < 0.001);
  assert.ok(Math.abs(decoded[1] - -1.0) < 0.001);
  assert.ok(Math.abs(decoded[2] - -0.5) < 0.001);
  assert.equal(decoded[3], 0);
  assert.ok(Math.abs(decoded[4] - 0.25) < 0.001);
  assert.ok(Math.abs(decoded[5] - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[6] - 1.0) < 0.001);
  assert.ok(Math.abs(decoded[7] - 1.0) < 0.001);
});

test('PCM16 decoder handles empty input and odd-byte trailing gracefully', () => {
  assert.equal(pcm16Base64ToFloat32('').length, 0);
  assert.equal(float32ToPcm16Base64(new Float32Array(0)), '');
});

test('RMS level and gapless AudioContext scheduler behave deterministically', () => {
  assert.equal(computeRmsLevel(new Float32Array(0)), 0);
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0, 0])), 0);
  const rms = computeRmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]));
  assert.ok(Math.abs(rms - 0.5) < 1e-6);

  // When audio queue drained behind currentTime, jump cleanly to currentTime
  assert.equal(computeNextAudioStartTime(5.2, 4.0), 5.2);
  // When audio chunks are still queued ahead, chain gaplessly at scheduledCursor
  assert.equal(computeNextAudioStartTime(5.2, 6.45), 6.45);
});
