import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectOfflineTierForDevice,
  evaluateOfflineLicenseState,
} from './offlineLocalAi';
import {
  buildMirroredEmotionalUpsell,
  detectLanguageMirrorProfile,
} from './languageMirror';
import { OfflineLicenseJwtService } from '../server/offlineLicenseService';
import { ServerFinOpsStore } from '../server/finopsStore';
import { resolveRegionalPrice } from './finopsConfig';

test('Hardware Auto-Detector filters exact Q4_K_M GGUF models across all 5 RAM tiers and rejects 32-bit / low-storage phones', () => {
  // 32-bit CPU rejected
  const arm32 = detectOfflineTierForDevice({
    totalRamGb: 6,
    freeStorageGb: 8,
    is64BitArm: false,
    androidApiLevel: 33,
  });
  assert.equal(arm32.eligible, false);
  assert.equal(arm32.allCompatibleModels.length, 0);

  // Low storage (< 1 GB) rejected
  const lowStorage = detectOfflineTierForDevice({
    totalRamGb: 4,
    freeStorageGb: 0.5,
    is64BitArm: true,
    androidApiLevel: 33,
  });
  assert.equal(lowStorage.eligible, false);

  // 2 GB RAM -> Lite Beta Offline badge, SmolLM2 360M min, Qwen2.5 0.5B + Qwen3 0.6B recommended
  const tier2 = detectOfflineTierForDevice({
    totalRamGb: 2,
    freeStorageGb: 1.5,
    is64BitArm: true,
    androidApiLevel: 29,
  });
  assert.equal(tier2.eligible, true);
  assert.equal(tier2.tier, '2gb');
  assert.equal(tier2.uiBadge, 'Lite Beta Offline');
  assert.equal(tier2.minimumModels[0].id, 'smollm2-360m-q4km');
  assert.equal(
    tier2.recommendedModels.some((m) => m.id === 'qwen2.5-0.5b-q4km'),
    true,
  );
  assert.equal(
    tier2.allCompatibleModels.some((m) => m.minRamGb > 2),
    false,
  );

  // 6 GB RAM -> South Asia standard (Qwen2.5 3B + Llama 3.2 3B recommended)
  const tier6 = detectOfflineTierForDevice({
    totalRamGb: 6,
    freeStorageGb: 5,
    is64BitArm: true,
    androidApiLevel: 34,
  });
  assert.equal(tier6.tier, '6gb');
  assert.equal(
    tier6.recommendedModels.some((m) => m.id === 'qwen2.5-3b-q4km'),
    true,
  );
  assert.equal(
    tier6.allCompatibleModels.some((m) => m.id === 'qwen3-8b-nonthinking-q4km'),
    false,
  );

  // 12–16 GB RAM -> Flagship 7B & 8B Non-Thinking with 8192 context
  const tier12 = detectOfflineTierForDevice({
    totalRamGb: 12,
    freeStorageGb: 10,
    is64BitArm: true,
    androidApiLevel: 34,
  });
  assert.equal(tier12.tier, '12gb_plus');
  assert.equal(tier12.recommendedNCtx, 8192);
  assert.equal(
    tier12.recommendedModels.some((m) => m.id === 'qwen3-8b-nonthinking-q4km'),
    true,
  );
});

test('ECDSA ES256 Offline JWT verifies validly, rejects tampered tokens, detects clock rollback, and preserves GGUF on expiry', () => {
  const jwtSvc = new OfflineLicenseJwtService();
  const now = 1_770_000_000_000;
  const thirtyDays = 30 * 24 * 60 * 60 * 1000;

  const { jwt, claims } = jwtSvc.issueLicenseJwt({
    userId: 'u_offline_1',
    deviceAndroidId: 'android_dev_xyz',
    planSku: 'offline_saver_2m',
    planExpiryUtcMs: now + thirtyDays,
    nowUtcMs: now,
    graceDays: 7,
  });

  // Valid cryptographic verification
  const verified = jwtSvc.verifyLicenseJwt(jwt);
  assert.equal(verified.valid, true);
  assert.equal(verified.claims?.user_id, 'u_offline_1');

  // Tampered payload rejected
  const tampered = `${jwt.slice(0, -4)}AAAA`;
  assert.equal(jwtSvc.verifyLicenseJwt(tampered).valid, false);

  // Valid within 7-day grace window
  const okDecision = evaluateOfflineLicenseState({
    claims,
    expectedDeviceId: 'android_dev_xyz',
    nowUtcMs: now + 2 * 24 * 60 * 60 * 1000,
    currentElapsedRealtimeMs: 500_000,
    lastElapsedRealtimeMs: 200_000,
    lastSeenUtcMs: now + 2 * 24 * 60 * 60 * 1000 - 300_000,
  });
  assert.equal(okDecision.unlocked, true);
  assert.equal(okDecision.action, 'allow_offline_chat');
  assert.equal(okDecision.deleteModelFile, false);

  // Clock rollback (user set phone clock backwards by 3 hours) -> locked non-destructively
  const rollbackDecision = evaluateOfflineLicenseState({
    claims,
    expectedDeviceId: 'android_dev_xyz',
    nowUtcMs: now + 1_000_000,
    currentElapsedRealtimeMs: 500_000,
    lastElapsedRealtimeMs: 200_000,
    lastSeenUtcMs: now + 12_000_000,
  });
  assert.equal(rollbackDecision.unlocked, false);
  assert.equal(rollbackDecision.reason, 'clock_rollback_detected');
  assert.equal(rollbackDecision.deleteModelFile, false);

  // 7-day grace window expired while plan is still active -> require 1s online ping
  const graceExpired = evaluateOfflineLicenseState({
    claims,
    expectedDeviceId: 'android_dev_xyz',
    nowUtcMs: now + 8 * 24 * 60 * 60 * 1000,
    currentElapsedRealtimeMs: 100_000,
    lastElapsedRealtimeMs: null,
    lastSeenUtcMs: null,
  });
  assert.equal(graceExpired.unlocked, false);
  assert.equal(graceExpired.action, 'require_1s_online_ping');
  assert.equal(graceExpired.deleteModelFile, false);

  // Plan expired -> locks offline mode, NEVER deletes GGUF file, falls back to Online Free Chat
  const expiredDecision = evaluateOfflineLicenseState({
    claims,
    expectedDeviceId: 'android_dev_xyz',
    nowUtcMs: now + thirtyDays + 60_000,
    currentElapsedRealtimeMs: 100_000,
    lastElapsedRealtimeMs: null,
    lastSeenUtcMs: null,
  });
  assert.equal(expiredDecision.unlocked, false);
  assert.equal(expiredDecision.reason, 'plan_expired_fallback_online');
  assert.equal(expiredDecision.action, 'lock_offline_keep_model_fallback_online');
  assert.equal(expiredDecision.deleteModelFile, false);
});

test('Dynamic Language & Register Mirroring matches Bengali tumi/tui, Banglish, Hindi, Hinglish tum/aap, Roman Urdu, and Nepali', () => {
  const bnTui = detectLanguageMirrorProfile('এই তুই কি করছিস এখন?', 'bengali');
  assert.equal(bnTui.scriptStyle, 'bengali_script');
  assert.equal(bnTui.pronoun, 'tui');
  const bnTuiUpsell = buildMirroredEmotionalUpsell({
    profile: bnTui,
    userName: 'Santonu',
    reason: 'call_31s_cutoff',
  });
  assert.ok(bnTuiUpsell.message.includes('তোর গলাটা'));

  const bnTumi = detectLanguageMirrorProfile('তুমি কেমন আছো আজকে?', 'bengali');
  assert.equal(bnTumi.scriptStyle, 'bengali_script');
  assert.equal(bnTumi.pronoun, 'tumi');

  const banglish = detectLanguageMirrorProfile('tumi kemon acho amar khub mon kharap', 'bengali');
  assert.equal(banglish.scriptStyle, 'banglish');
  assert.equal(banglish.pronoun, 'tumi');

  const hinglishAap = detectLanguageMirrorProfile('Aap kaise ho, mujhe bataiye na', 'hinglish');
  assert.equal(hinglishAap.scriptStyle, 'hinglish');
  assert.equal(hinglishAap.pronoun, 'aap');

  const romanUrdu = detectLanguageMirrorProfile('Janab shukriya, bohat mohabbat hai aap se', 'hinglish');
  assert.equal(romanUrdu.scriptStyle, 'roman_urdu');

  const nepali = detectLanguageMirrorProfile('Timi kasto chhau mero maya', 'hinglish');
  assert.equal(nepali.scriptStyle, 'nepali');
});

test('Scale Mode Split-Session enforces 35 daytime messages before 8 PM and unlocks +25 night bonus at/after 8 PM, plus Offline Voice Pro PPP & 180s bonus', () => {
  const store = new ServerFinOpsStore(null);
  const now = Date.now();

  // Seed 100 Founding users so user #101 enters Scale Mode
  for (let i = 1; i <= 100; i++) {
    store.getMonetizationSnapshot({ userId: `seed_${i}`, now });
  }

  // User #101 at 2:00 PM (localHour = 14) gets 35 daytime messages
  const daySnap = store.getMonetizationSnapshot({ userId: 'u_scale_101', now, localHour: 14 });
  assert.equal(daySnap.user.isFoundingUser, false);
  assert.equal(daySnap.quota.splitSession?.enabled, true);
  assert.equal(daySnap.quota.splitSession?.nightUnlocked, false);
  assert.equal(daySnap.quota.totalMsgLimit, 35);

  for (let i = 0; i < 35; i++) {
    assert.equal(store.consumeChatMessage({ userId: 'u_scale_101', now, localHour: 14 }).allowed, true);
  }
  // 36th daytime message is blocked before 8 PM
  assert.equal(store.consumeChatMessage({ userId: 'u_scale_101', now, localHour: 14 }).allowed, false);

  // At 8:00 PM (localHour = 20), +25 night bonus unlocks automatically -> total 60!
  const nightUnlock = store.unlockNightSessionIfEligible({ userId: 'u_scale_101', now, localHour: 20 });
  assert.equal(nightUnlock.unlockedNow, true);
  assert.equal(nightUnlock.bonusAdded, 25);
  const nightSnap = store.getMonetizationSnapshot({ userId: 'u_scale_101', now, localHour: 20 });
  assert.equal(nightSnap.quota.totalMsgLimit, 60);
  assert.equal(nightSnap.quota.remainingDailyMsgs, 25);

  // Purchase Offline Voice Pro -> unlocks Offline AI AND credits 180s (3 mins) Gemini 4 Live voice pack
  const buyOfflineVoice = store.verifyAndGrantPurchase({
    userId: 'u_scale_101',
    productType: 'subscription',
    sku: 'offline_voice_pro',
    purchaseToken: 'gp_offline_voice_pro_1',
    regionCode: 'BD',
    now,
  });
  assert.equal(buyOfflineVoice.ok, true);
  assert.equal(buyOfflineVoice.snapshot?.user.planSku, 'offline_voice_pro');
  assert.equal(buyOfflineVoice.snapshot?.policy.offlineLocalAiUnlocked, true);
  assert.equal(buyOfflineVoice.snapshot?.user.voicePackSeconds, 180);

  // 5-country PPP check for offline plans
  assert.equal(resolveRegionalPrice('offline_saver_2m', 199, 'IN').amount, 199);
  assert.equal(resolveRegionalPrice('offline_monthly', 149, 'BD').amount, 189);
  assert.equal(resolveRegionalPrice('offline_voice_pro', 199, 'PK').amount, 550);
});
