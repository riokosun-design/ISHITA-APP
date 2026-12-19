import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WAVEFORM_BARS,
  computeDynamicWaveformFrame,
  formatVoiceTime,
  generateWaveformProfile,
} from './waveform';

test('generateWaveformProfile is deterministic per seed and stays normalized in [0.18, 1.0]', () => {
  const a1 = generateWaveformProfile('msg_vn_1:Oh my god Aarav!', DEFAULT_WAVEFORM_BARS);
  const a2 = generateWaveformProfile('msg_vn_1:Oh my god Aarav!', DEFAULT_WAVEFORM_BARS);
  const b1 = generateWaveformProfile('msg_vn_2:Chai pi liya kya?', DEFAULT_WAVEFORM_BARS);

  assert.equal(a1.length, DEFAULT_WAVEFORM_BARS);
  assert.deepEqual(a1, a2);
  assert.notDeepEqual(a1, b1);

  for (const h of a1) {
    assert.ok(h >= 0.18 && h <= 1.0, `bar height ${h} out of range`);
  }
  assert.ok(Math.max(...a1) >= 0.99, 'peak bar should reach ~1.0');
});

test('computeDynamicWaveformFrame animates bars over time and reacts to live FFT bins', () => {
  const base = generateWaveformProfile('seed-live', 24);
  const frameT0 = computeDynamicWaveformFrame({
    baseBars: base,
    progress: 0.25,
    timeSec: 0.2,
  });
  const frameT1 = computeDynamicWaveformFrame({
    baseBars: base,
    progress: 0.55,
    timeSec: 1.4,
  });

  assert.equal(frameT0.length, 24);
  assert.notDeepEqual(frameT0, frameT1);

  // Feed strong live FFT energy and confirm bars elevate cleanly within [0.16, 1.0]
  const loudBins = new Uint8Array(32).fill(230);
  const quietBins = new Uint8Array(32).fill(15);
  const loudFrame = computeDynamicWaveformFrame({
    baseBars: base,
    progress: 0.5,
    timeSec: 1.0,
    frequencyBins: loudBins,
  });
  const quietFrame = computeDynamicWaveformFrame({
    baseBars: base,
    progress: 0.5,
    timeSec: 1.0,
    frequencyBins: quietBins,
  });

  const avgLoud = loudFrame.reduce((s, v) => s + v, 0) / loudFrame.length;
  const avgQuiet = quietFrame.reduce((s, v) => s + v, 0) / quietFrame.length;
  assert.ok(avgLoud > avgQuiet + 0.15, `expected loud avg (${avgLoud}) > quiet avg (${avgQuiet})`);
  for (const h of loudFrame) {
    assert.ok(h >= 0.16 && h <= 1.0);
  }
});

test('formatVoiceTime formats seconds into m:ss safely', () => {
  assert.equal(formatVoiceTime(0), '0:00');
  assert.equal(formatVoiceTime(6), '0:06');
  assert.equal(formatVoiceTime(65), '1:05');
  assert.equal(formatVoiceTime(-3), '0:00');
  assert.equal(formatVoiceTime(Number.NaN), '0:00');
});
