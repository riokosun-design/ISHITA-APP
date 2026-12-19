import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_LIVE_MODEL,
  MultiKeyQuotaRouter,
  OPENROUTER_NEMOTRON_PRIMARY,
  buildActiveModelPool,
  buildGeminiLiveKeyChain,
  buildGroqWhisperChain,
  buildUserAffinityChain,
  isRateLimitOrTransientStatus,
  resolveDistinctGeminiSlots,
  resolveDistinctGroqSlots,
  type RouterEnvFlags,
} from './modelRouter';

const ALL_SIX_KEYS_ENV: RouterEnvFlags = {
  hasGeminiDefault: true,
  hasGeminiKey1: true,
  hasGeminiKey2: true,
  hasGroqKey1: true,
  hasGroqKey2: true,
  hasOpenRouter: true,
};

test('all 6 API keys build exact requested model slots with zero Flash Lite and zero Hydrogen', () => {
  const pool = buildActiveModelPool('primary', ALL_SIX_KEYS_ENV);
  const bySlot = new Map(pool.map((s) => [s.slotId, s]));

  // Strictly NO gemini-3.5-flash-lite and NO gemini-4-hydrogen anywhere in the pool
  assert.equal(pool.some((s) => s.model.includes('flash-lite')), false);
  assert.equal(pool.some((s) => s.model.includes('hydrogen')), false);

  // 3 independent Gemini keys -> each runs Gemma 4 31B + Gemma 4 26B A4B (30 RPM, 14,400 RPD)
  for (const slot of ['gemini_default', 'gemini_1', 'gemini_2'] as const) {
    assert.equal(bySlot.get(`${slot}:gemma-4-31b-it`)?.rpmLimit, 30);
    assert.equal(bySlot.get(`${slot}:gemma-4-26b-a4b-it`)?.rpmLimit, 30);
    assert.equal(
      pool.filter((s) => s.keySlot === slot).length,
      2,
      `Expected exactly 2 Gemma 4 chat models on ${slot}`,
    );
  }

  // Groq Key 1: GPT-OSS 120B + GPT-OSS 20B + Qwen 3.8 27B (30 RPM, 1000 RPD)
  assert.equal(bySlot.get('groq_1:openai/gpt-oss-120b')?.rpmLimit, 30);
  assert.equal(bySlot.get('groq_1:openai/gpt-oss-20b')?.rpmLimit, 30);
  assert.equal(bySlot.get('groq_1:qwen/qwen3.8-27b')?.rpmLimit, 30);
  assert.equal(pool.filter((s) => s.keySlot === 'groq_1').length, 3);

  // Groq Key 2: Qwen 3.8 27B chat slot
  assert.equal(bySlot.get('groq_2:qwen/qwen3.8-27b')?.rpmLimit, 30);
  assert.equal(pool.filter((s) => s.keySlot === 'groq_2').length, 1);

  // OpenRouter: NVIDIA Nemotron 3 Ultra (20 RPM, 50 RPD free cap)
  const nemotron = bySlot.get(`openrouter_1:${OPENROUTER_NEMOTRON_PRIMARY}`);
  assert.ok(nemotron);
  assert.equal(nemotron.rpmLimit, 20);
  assert.equal(nemotron.rpdLimit, 50);

  // Total primary slots: 6 Gemma 4 + 3 Groq Key 1 + 1 Groq Key 2 + 1 OpenRouter Nemotron = 11
  assert.equal(pool.filter((s) => s.tier === 'primary').length, 11);
});

test('resolveDistinctGeminiSlots and resolveDistinctGroqSlots preserve 3 distinct Gemini + 2 distinct Groq keys and deduplicate identical values', () => {
  const allThree = resolveDistinctGeminiSlots({
    defaultKey: 'AIza-default',
    key1: 'AIza-key-1',
    key2: 'AIza-key-2',
  });
  assert.equal(allThree.gemini_default, 'AIza-default');
  assert.equal(allThree.gemini_1, 'AIza-key-1');
  assert.equal(allThree.gemini_2, 'AIza-key-2');

  const duplicated = resolveDistinctGeminiSlots({
    defaultKey: 'AIza-same',
    key1: 'AIza-same',
    key2: 'AIza-unique',
  });
  assert.equal(duplicated.gemini_default, 'AIza-same');
  assert.equal(duplicated.gemini_1, undefined);
  assert.equal(duplicated.gemini_2, 'AIza-unique');

  const bothGroq = resolveDistinctGroqSlots({
    key1: 'gsk-1',
    key2: 'gsk-2',
  });
  assert.equal(bothGroq.groq_1, 'gsk-1');
  assert.equal(bothGroq.groq_2, 'gsk-2');

  const dupGroq = resolveDistinctGroqSlots({
    fallbackKey: 'gsk-same',
    key2: 'gsk-same',
  });
  assert.equal(dupGroq.groq_1, 'gsk-same');
  assert.equal(dupGroq.groq_2, undefined);

  const key1AndFallback = resolveDistinctGroqSlots({
    key1: 'gsk-primary',
    fallbackKey: 'gsk-secondary',
  });
  assert.equal(key1AndFallback.groq_1, 'gsk-primary');
  assert.equal(key1AndFallback.groq_2, 'gsk-secondary');
});

test('Gemini 4 Live distributes paid/admin users across all 3 Gemini keys with automatic failover order', () => {
  assert.equal(GEMINI_LIVE_MODEL, 'gemini-4-live');
  const seenStarts = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const chain = buildGeminiLiveKeyChain(`vip_user_${i}`, ALL_SIX_KEYS_ENV);
    assert.equal(chain.length, 3);
    assert.equal(new Set(chain).size, 3);
    seenStarts.add(chain[0]);
  }
  assert.deepEqual([...seenStarts].sort(), ['gemini_1', 'gemini_2', 'gemini_default']);
});

test('Groq Whisper load-balances whisper-large-v3-turbo across Groq Key 1 & Key 2 and fails over to Key 2 whisper-large-v3', () => {
  const evenChain = buildGroqWhisperChain(0, ALL_SIX_KEYS_ENV);
  assert.deepEqual(evenChain, [
    { keySlot: 'groq_1', model: 'whisper-large-v3-turbo' },
    { keySlot: 'groq_2', model: 'whisper-large-v3-turbo' },
    { keySlot: 'groq_2', model: 'whisper-large-v3' },
  ]);

  const oddChain = buildGroqWhisperChain(1, ALL_SIX_KEYS_ENV);
  assert.deepEqual(oddChain, [
    { keySlot: 'groq_2', model: 'whisper-large-v3-turbo' },
    { keySlot: 'groq_1', model: 'whisper-large-v3-turbo' },
    { keySlot: 'groq_2', model: 'whisper-large-v3' },
  ]);

  // Key 1 only -> strictly whisper-large-v3-turbo (never whisper-large-v3)
  assert.deepEqual(buildGroqWhisperChain(0, { hasGroqKey1: true, hasGroqKey2: false }), [
    { keySlot: 'groq_1', model: 'whisper-large-v3-turbo' },
  ]);

  // Key 2 only -> whisper-large-v3-turbo then whisper-large-v3
  assert.deepEqual(buildGroqWhisperChain(0, { hasGroqKey1: false, hasGroqKey2: true }), [
    { keySlot: 'groq_2', model: 'whisper-large-v3-turbo' },
    { keySlot: 'groq_2', model: 'whisper-large-v3' },
  ]);
});

test('different users are deterministically distributed across all active model families and all 3 Gemini keys', () => {
  const assignedFamilies = new Set<string>();
  const assignedSlots = new Set<string>();

  for (let i = 0; i < 80; i++) {
    const uid = `user_indian_friend_${i}`;
    const chain1 = buildUserAffinityChain(uid, 'primary', ALL_SIX_KEYS_ENV);
    const chain2 = buildUserAffinityChain(uid, 'primary', ALL_SIX_KEYS_ENV);
    assert.equal(chain1[0].slotId, chain2[0].slotId);
    assignedFamilies.add(chain1[0].family);
    assignedSlots.add(chain1[0].slotId);
  }

  assert.ok(assignedFamilies.has('qwen'), 'Expected some users routed to Qwen');
  assert.ok(assignedFamilies.has('gpt_oss'), 'Expected some users routed to GPT-OSS');
  assert.ok(assignedFamilies.has('gemma4'), 'Expected some users routed to Gemma 4');
  assert.ok(assignedFamilies.has('nemotron'), 'Expected some users routed to NVIDIA Nemotron');
  assert.ok(assignedSlots.size >= 8, `Expected spread across >=8 distinct slots, got ${assignedSlots.size}`);
});

test('Gemma 4 enforces 30 RPM independently on each of the 3 Gemini keys (90 RPM combined per model)', () => {
  const router = new MultiKeyQuotaRouter();
  const pool = buildActiveModelPool('primary', {
    hasGeminiDefault: true,
    hasGeminiKey1: true,
    hasGeminiKey2: true,
    hasGroqKey1: false,
    hasGroqKey2: false,
    hasOpenRouter: false,
  });
  const defaultGemma31 = pool.find((s) => s.slotId === 'gemini_default:gemma-4-31b-it')!;
  const key1Gemma31 = pool.find((s) => s.slotId === 'gemini_1:gemma-4-31b-it')!;
  const key2Gemma31 = pool.find((s) => s.slotId === 'gemini_2:gemma-4-31b-it')!;
  const now = 20_000_000;

  for (let i = 0; i < 30; i++) {
    router.recordAttempt(defaultGemma31, now + i * 10);
    router.recordAttempt(key1Gemma31, now + i * 10);
  }

  assert.equal(router.canUseSlot('u1', defaultGemma31, now + 5000), false);
  assert.equal(router.canUseSlot('u1', key1Gemma31, now + 5000), false);
  assert.equal(router.canUseSlot('u1', key2Gemma31, now + 5000), true);
});

test('OpenRouter Nemotron enforces 50 RPD daily cap and automatically fails over until next day', () => {
  const router = new MultiKeyQuotaRouter();
  const pool = buildActiveModelPool('primary', ALL_SIX_KEYS_ENV);
  const nemotron = pool.find((s) => s.model === OPENROUTER_NEMOTRON_PRIMARY)!;
  const qwen = pool.find((s) => s.slotId === 'groq_1:qwen/qwen3.8-27b')!;
  const day1 = Date.UTC(2026, 11, 10, 10, 0, 0);

  for (let i = 0; i < 50; i++) {
    router.recordAttempt(nemotron, day1 + Math.floor(i / 10) * 65_000 + (i % 10) * 100);
  }

  const after50 = day1 + 10 * 60_000;
  assert.equal(router.canUseSlot('u_kaka', nemotron, after50), false);

  const ordered = router.prioritizeForUser('u_kaka', [nemotron, qwen], after50);
  assert.equal(ordered[0].slotId, qwen.slotId);

  const day2 = Date.UTC(2026, 11, 11, 0, 5, 0);
  assert.equal(router.canUseSlot('u_kaka', nemotron, day2), true);
});

test('429/404/503/504 are recognized as failover statuses', () => {
  assert.equal(isRateLimitOrTransientStatus(429), true);
  assert.equal(isRateLimitOrTransientStatus(404), true);
  assert.equal(isRateLimitOrTransientStatus(503), true);
  assert.equal(isRateLimitOrTransientStatus(504), true);
  assert.equal(isRateLimitOrTransientStatus(200), false);
});
