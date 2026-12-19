import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BURST_LIFETIME_MS,
  MAX_CONCURRENT_BURSTS,
  generateReactionParticles,
  getSparkPaletteForEmoji,
  pruneReactionBursts,
  shouldEmitReactionParticles,
  type ReactionBurst,
} from './reactionParticles';

test('shouldEmitReactionParticles fires only when adding or switching reactions on Ishita (ai) messages', () => {
  // Adding reaction to Ishita's message -> emit
  assert.equal(
    shouldEmitReactionParticles({ sender: 'ai', prevEmoji: null, nextEmoji: '❤️' }),
    true,
  );
  // Switching reaction on Ishita's message -> emit
  assert.equal(
    shouldEmitReactionParticles({ sender: 'ai', prevEmoji: '❤️', nextEmoji: '😂' }),
    true,
  );
  // Removing reaction on Ishita's message -> do not emit
  assert.equal(
    shouldEmitReactionParticles({ sender: 'ai', prevEmoji: '❤️', nextEmoji: null }),
    false,
  );
  // No change -> do not emit
  assert.equal(
    shouldEmitReactionParticles({ sender: 'ai', prevEmoji: '❤️', nextEmoji: '❤️' }),
    false,
  );
  // User's own message -> do not emit
  assert.equal(
    shouldEmitReactionParticles({ sender: 'user', prevEmoji: null, nextEmoji: '❤️' }),
    false,
  );
});

test('generateReactionParticles creates bounded upward-floating emoji and spark particles with seeded determinism', () => {
  const a = generateReactionParticles({ emoji: '❤️', seed: 12345 });
  const b = generateReactionParticles({ emoji: '❤️', seed: 12345 });
  assert.deepEqual(a, b);
  assert.equal(a.length, 9);

  const emojiParticles = a.filter((p) => p.kind === 'emoji');
  const sparkParticles = a.filter((p) => p.kind === 'spark');
  assert.equal(emojiParticles.length, 5);
  assert.equal(sparkParticles.length, 4);

  for (const p of a) {
    assert.equal(p.emoji, '❤️');
    assert.ok(p.endY <= -40 && p.endY >= -120, `endY out of upward float range: ${p.endY}`);
    assert.ok(Math.abs(p.endX) <= 65, `endX drift too wide for mobile viewport: ${p.endX}`);
    assert.ok(p.durationMs >= 500 && p.durationMs <= 1300);
    assert.ok(p.delayMs >= 0 && p.delayMs <= 220);
  }

  // Known emoji gets dedicated color palette; unknown emoji falls back safely
  assert.equal(getSparkPaletteForEmoji('😂')[0], '#f59e0b');
  assert.ok(getSparkPaletteForEmoji('🎉').length >= 3);
});

test('pruneReactionBursts removes expired bursts and caps concurrent burst count', () => {
  const now = 10_000;
  const sample: ReactionBurst[] = Array.from({ length: 10 }, (_, idx) => ({
    id: `b-${idx}`,
    msgId: `m-${idx}`,
    emoji: '❤️',
    createdAt: idx < 2 ? now - BURST_LIFETIME_MS - 100 : now - (10 - idx) * 50,
    particles: [],
  }));

  const pruned = pruneReactionBursts(sample, now);
  assert.equal(pruned.length, MAX_CONCURRENT_BURSTS);
  // Expired bursts (idx 0, 1) are gone, newest 6 remain
  assert.equal(pruned[0].id, 'b-4');
  assert.equal(pruned[pruned.length - 1].id, 'b-9');
});
