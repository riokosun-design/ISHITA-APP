import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkOpfsSpaceForModel,
  computeDownloadTelemetry,
  formatOpfsBytes,
} from './opfsStorage';

test('checkOpfsSpaceForModel approves models with sufficient headroom and rejects insufficient space', () => {
  const plenty = checkOpfsSpaceForModel(258, {
    supported: true,
    freeBytes: 2 * 1024 * 1024 * 1024,
  });
  assert.equal(plenty.ok, true);
  assert.equal(plenty.message, null);

  const tooSmall = checkOpfsSpaceForModel(469, {
    supported: true,
    freeBytes: 300 * 1024 * 1024,
  });
  assert.equal(tooSmall.ok, false);
  assert.ok(tooSmall.message && tooSmall.message.includes('OPFS'));

  const unsupported = checkOpfsSpaceForModel(258, {
    supported: false,
    freeBytes: null,
  });
  assert.equal(unsupported.ok, false);
  assert.ok(unsupported.message && unsupported.message.includes('OPFS'));

  const unknownFree = checkOpfsSpaceForModel(258, {
    supported: true,
    freeBytes: null,
  });
  assert.equal(unknownFree.ok, true);
});

test('formatOpfsBytes renders clean KB, MB, and GB labels', () => {
  assert.equal(formatOpfsBytes(0), '0 MB');
  assert.equal(formatOpfsBytes(512 * 1024), '512 KB');
  assert.equal(formatOpfsBytes(258 * 1024 * 1024), '258 MB');
  assert.equal(formatOpfsBytes(1536 * 1024 * 1024), '1.50 GB');
});

test('computeDownloadTelemetry clamps percentage, speed, ETA, and installing phase accurately', () => {
  const mid = computeDownloadTelemetry({
    loaded: 50 * 1024 * 1024,
    total: 200 * 1024 * 1024,
    elapsedMs: 10_000,
  });
  assert.equal(mid.percent, 25);
  assert.equal(mid.phase, 'downloading');
  assert.ok(mid.speedBytesPerSec > 4 * 1024 * 1024);
  assert.equal(mid.etaSeconds, 30);

  const done = computeDownloadTelemetry({
    loaded: 250 * 1024 * 1024,
    total: 200 * 1024 * 1024,
    elapsedMs: 20_000,
  });
  assert.equal(done.percent, 100);
  assert.equal(done.phase, 'installing');
  assert.equal(done.etaSeconds, null);
});
