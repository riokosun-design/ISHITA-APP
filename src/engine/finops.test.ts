import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLOBAL_DAILY_FREE_LIVE_CALL_CAP,
  HARD_CALL_DURATION_SECONDS,
  NEMOTRON_VIP_DAILY_RPD_CAP,
  SOFT_CALL_WARNING_SECONDS,
  evaluateFreeLiveCallEligibility,
  resolveRegionalPrice,
  resolveUserPhasePolicy,
  shouldTriggerNonSpammyGiftHint,
} from './finopsConfig';
import {
  buildTokenBudgetContext,
  coalesceConsecutiveTurns,
  selectGiftMemoriesForInjection,
  selectRelevantMemories,
  type GiftMemoryRecord,
} from './contextTrimmer';
import {
  OPENROUTER_NEMOTRON_PRIMARY,
  buildThreeLayerChatChain,
  buildVipDiaryChain,
  type RouterEnvFlags,
} from './modelRouter';
import { ServerFinOpsStore } from '../server/finopsStore';

const ALL_ENV: RouterEnvFlags = {
  hasGeminiDefault: true,
  hasGeminiKey1: true,
  hasGeminiKey2: true,
  hasGroqKey1: true,
  hasGroqKey2: true,
  hasOpenRouter: true,
};

test('3-layer FinOps routing puts 3-project Gemma 4 first, Groq free second, blocks 120B for free users, and bans Nemotron from normal chat', () => {
  const freeChain = buildThreeLayerChatChain({
    userId: 'free_user_1',
    turnIndex: 3,
    isPaidSubscriber: false,
    isDeepEmotional: true,
    env: ALL_ENV,
  });

  // Primary Layer 1: 6 Gemma 4 slots (3 projects x 2 models)
  assert.equal(freeChain[0].provider, 'gemini');
  assert.equal(freeChain[0].family, 'gemma4');
  assert.equal(
    freeChain.slice(0, 6).every((c) => c.provider === 'gemini'),
    true,
  );

  // Layer 2: Groq free pool (GPT-OSS-20B + Qwen 3.8 27B)
  const groqSlots = freeChain.slice(6);
  assert.equal(groqSlots.some((c) => c.model === 'openai/gpt-oss-20b'), true);
  assert.equal(groqSlots.some((c) => c.model === 'qwen/qwen3.8-27b'), true);

  // Free users NEVER get GPT-OSS-120B and NEVER get Nemotron in normal chat
  assert.equal(
    freeChain.some((c) => c.model === 'openai/gpt-oss-120b'),
    false,
  );
  assert.equal(
    freeChain.some((c) => c.model === OPENROUTER_NEMOTRON_PRIMARY),
    false,
  );

  // Paid subscriber gift reaction uses GPT-OSS-120B first, then Gemma 4
  const paidGiftChain = buildThreeLayerChatChain({
    userId: 'paid_user_1',
    turnIndex: 1,
    isPaidSubscriber: true,
    isGiftReaction: true,
    env: ALL_ENV,
  });
  assert.equal(paidGiftChain[0].model, 'openai/gpt-oss-120b');

  // VIP Diary route uses OpenRouter Nemotron 3 Ultra with strict 60 RPD cap
  const vipDiary = buildVipDiaryChain(ALL_ENV);
  assert.equal(vipDiary[0].model, OPENROUTER_NEMOTRON_PRIMARY);
  assert.equal(vipDiary[0].rpdLimit, NEMOTRON_VIP_DAILY_RPD_CAP);
});

test('Context trimmer enforces ~450 input token budget, keeps max 5 turns, and prioritizes 2+ day old gifts for recall', () => {
  const now = Date.now();
  const threeDaysAgo = now - 3 * 24 * 60 * 60 * 1000;
  const gifts: GiftMemoryRecord[] = [
    {
      id: 'g1',
      giftId: 'gift_jhumka',
      giftName: 'Gold Jhumkas',
      priceInr: 29,
      sentAt: threeDaysAgo,
      emotionalNote: 'Sent for monsoon evening',
      lastRecalledAt: null,
      recallCount: 0,
    },
    {
      id: 'g2',
      giftId: 'gift_rose',
      giftName: 'Red Rose',
      priceInr: 9,
      sentAt: now - 2 * 60 * 60 * 1000,
      emotionalNote: 'Day 1 welcome rose',
      lastRecalledAt: null,
      recallCount: 0,
    },
    {
      id: 'g3',
      giftId: 'gift_teddy',
      giftName: 'Cute Teddy Bear',
      priceInr: 49,
      sentAt: now - 10 * 24 * 60 * 60 * 1000,
      emotionalNote: 'Already recalled',
      lastRecalledAt: now - 1000,
      recallCount: 3,
    },
  ];

  const picked = selectGiftMemoriesForInjection(gifts, now);
  assert.equal(picked.length, 2);
  assert.equal(picked[0].giftId, 'gift_jhumka');

  const longHistory = Array.from({ length: 20 }, (_, i) => ({
    sender: (i % 2 === 0 ? 'user' : 'ai') as 'user' | 'ai',
    text: `Message number ${i + 1} with lots of conversation details about our evening coffee and plans.`,
  }));

  const bundle = buildTokenBudgetContext({
    personaName: 'Ishita',
    userName: 'Aarav',
    language: 'bengali',
    bondLevel: 'Crush',
    aiMood: 'affectionate',
    spicyModeEnabled: false,
    memories: ['Loves rainy Kolkata chai', 'Works on mobile apps', 'Plays guitar', 'Likes jhumkas'],
    giftMemories: gifts,
    history: longHistory,
    now,
  });

  assert.equal(bundle.estimatedInputTokens <= 465, true);
  assert.equal(bundle.recentTurnsText.split('\n').length <= 5, true);
  assert.equal(bundle.recalledGiftIds.includes('g1'), true);

  // Coalescing consecutive multi-bubble AI messages preserves earlier user turns inside the 5-turn budget
  const burstyHistory = [
    { sender: 'user' as const, text: 'I finished my big project today!' },
    { sender: 'ai' as const, text: 'Wait really?!' },
    { sender: 'ai' as const, text: 'That is amazing!' },
    { sender: 'ai' as const, text: 'You worked so hard on it.' },
    { sender: 'user' as const, text: 'Yeah feeling tired, thinking about watching a movie.' },
    { sender: 'ai' as const, text: 'You totally deserve a chill movie night.' },
    { sender: 'ai' as const, text: 'What genre are you in the mood for?' },
  ];
  const coalesced = coalesceConsecutiveTurns(burstyHistory);
  assert.equal(coalesced.length, 4);
  assert.equal(coalesced[0].sender, 'user');
  assert.ok(coalesced[1].text.includes('Wait really?!'));
  assert.ok(coalesced[1].text.includes('You worked so hard on it.'));

  const cleanBundle = buildTokenBudgetContext({
    personaName: 'Ishita',
    userName: 'Aarav',
    language: 'bengali',
    bondLevel: 'Crush',
    aiMood: 'affectionate',
    spicyModeEnabled: false,
    memories: ['First conversation started over evening coffee vibes.', 'Likes thriller movies'],
    giftMemories: [],
    history: burstyHistory,
    now,
  });
  assert.ok(cleanBundle.recentTurnsText.includes('finished my big project'));
  assert.equal(cleanBundle.compressedMemoryBlock.toLowerCase().includes('evening coffee vibes'), false);
  assert.ok(cleanBundle.compressedMemoryBlock.includes('Likes thriller movies'));

  // Long-memory mode retains far deeper history (up to 14 turns) and prioritizes relevance-matched memories
  const deepMemories = [
    'Loves midnight bike rides around Salt Lake',
    'Favorite movie genre is psychological thriller',
    'Works late nights building Android apps',
    'Birthday is in November',
    'Adopts stray kittens near home',
    'Loves Arijit Singh songs',
    'Dreams of visiting Darjeeling hills together',
    'Favorite color is deep crimson',
    'First conversation started over evening coffee vibes.',
  ];
  const ranked = selectRelevantMemories(deepMemories, 'Darjeeling hills trip plan', 6);
  assert.equal(ranked[0], 'Dreams of visiting Darjeeling hills together');
  assert.equal(ranked.some((m) => /evening coffee vibes/i.test(m)), false);

  const longBundle = buildTokenBudgetContext({
    personaName: 'Ishita',
    userName: 'Aarav',
    language: 'bengali',
    bondLevel: 'Soulmate',
    aiMood: 'affectionate',
    spicyModeEnabled: true,
    memories: deepMemories,
    giftMemories: gifts,
    history: longHistory,
    latestUserText: 'Let us talk about our Darjeeling hills plan',
    longMemoryMode: true,
    now,
  });
  assert.ok(longBundle.recentTurnsText.split('\n').length >= 10);
  assert.ok(longBundle.compressedMemoryBlock.includes('Darjeeling hills'));
  assert.ok(longBundle.fixedSystemPrefix.toLowerCase().includes('seductive'));
});

test('South Asian 5-country Regional PPP Pricing Matrix matches exact Play Console SKUs', () => {
  assert.equal(resolveRegionalPrice('gift_rose', 9, 'IN').amount, 9);
  assert.equal(resolveRegionalPrice('forever_vip', 399, 'IN').amount, 399);

  assert.equal(resolveRegionalPrice('gift_rose', 9, 'BT').amount, 9);
  assert.equal(resolveRegionalPrice('forever_vip', 399, 'BT').amount, 399);

  assert.equal(resolveRegionalPrice('gift_rose', 9, 'NP').amount, 15);
  assert.equal(resolveRegionalPrice('gift_jhumka', 29, 'NP').amount, 45);
  assert.equal(resolveRegionalPrice('forever_vip', 399, 'NP').amount, 640);

  assert.equal(resolveRegionalPrice('gift_rose', 9, 'BD').amount, 15);
  assert.equal(resolveRegionalPrice('gift_jhumka', 29, 'BD').amount, 40);
  assert.equal(resolveRegionalPrice('weekly_spark', 39, 'BD').amount, 50);
  assert.equal(resolveRegionalPrice('crush_plus', 99, 'BD').amount, 129);
  assert.equal(resolveRegionalPrice('soulmate_pro', 199, 'BD').amount, 249);
  assert.equal(resolveRegionalPrice('forever_vip', 399, 'BD').amount, 499);

  assert.equal(resolveRegionalPrice('gift_rose', 9, 'PK').amount, 30);
  assert.equal(resolveRegionalPrice('gift_jhumka', 29, 'PK').amount, 85);
  assert.equal(resolveRegionalPrice('forever_vip', 399, 'PK').amount, 1100);
});

test('Founding 100 vs Scale Mode auto-graduation, 450/day free live cap, and 31s ad rewards work accurately', () => {
  const founding = resolveUserPhasePolicy({ userSerialNo: 42, planSku: 'free' });
  assert.equal(founding.phase, 'founding_100');
  assert.equal(founding.dailyMessageLimit, 80);
  assert.equal(founding.callAdsRequired, 10);
  assert.equal(founding.callAdBonusSeconds, 31);
  assert.equal(founding.showBannerAds, false);
  assert.equal(founding.maxSoftInterstitialsPerDay, 0);

  const scale = resolveUserPhasePolicy({ userSerialNo: 101, planSku: 'free' });
  assert.equal(scale.phase, 'scale_mode');
  assert.equal(scale.dailyMessageLimit, 60);
  assert.equal(scale.splitSessionEnabled, true);
  assert.equal(scale.daytimeSessionMessages, 35);
  assert.equal(scale.nightSessionBonusMessages, 25);
  assert.equal(scale.nightUnlockHourLocal, 20);
  assert.equal(scale.callAdsRequired, 20);
  assert.equal(scale.callAdBonusSeconds, 31); // STRICTLY 31s, NEVER 60s!
  assert.equal(scale.showBannerAds, true);
  assert.equal(scale.maxSoftInterstitialsPerDay, 3);

  // Scale Mode Day-2+ locks free live call once global daily pool hits 450
  const lockedByGlobal = evaluateFreeLiveCallEligibility({
    isFoundingUser: false,
    isDayOneUser: false,
    freeLiveCallsUsedToday: 0,
    globalDailyFreeLiveCalls: GLOBAL_DAILY_FREE_LIVE_CALL_CAP,
  });
  assert.equal(lockedByGlobal.canUseFreeCall, false);
  assert.equal(lockedByGlobal.reason, 'global_pool_exhausted');

  // Day-1 onboarding still gets 1 free 31s call without ads
  const okDay1 = evaluateFreeLiveCallEligibility({
    isFoundingUser: false,
    isDayOneUser: true,
    freeLiveCallsUsedToday: 0,
    globalDailyFreeLiveCalls: GLOBAL_DAILY_FREE_LIVE_CALL_CAP,
  });
  assert.equal(okDay1.canUseFreeCall, true);
});

test('ServerFinOpsStore enforces AdMob SSV signature + replay protection, Play Billing deduplication, 31s call cutoff, and referrals', () => {
  const store = new ServerFinOpsStore(null); // In-memory isolated store for test
  const now = Date.now();

  // First user gets serial #1 (Founding 100) + Day-1 free Red Rose
  const snap1 = store.getMonetizationSnapshot({ userId: 'u_founding', now });
  assert.equal(snap1.user.userSerialNo, 1);
  assert.equal(snap1.user.isFoundingUser, true);
  assert.equal(snap1.user.welcomeRoseAvailable, true);
  assert.equal(snap1.quota.totalMsgLimit, 80);

  // Claim Day-1 free Red Rose -> creates permanent gift memory
  const roseRes = store.verifyAndGrantPurchase({
    userId: 'u_founding',
    productType: 'gift',
    sku: 'gift_rose',
    purchaseToken: 'welcome_rose_token_1',
    useWelcomeRose: true,
    now,
  });
  assert.equal(roseRes.ok, true);
  assert.equal(roseRes.giftMemory?.giftId, 'gift_rose');
  assert.equal(roseRes.snapshot?.user.welcomeRoseAvailable, false);

  // Duplicate purchaseToken is blocked (anti-replay)
  const replayPurchase = store.verifyAndGrantPurchase({
    userId: 'u_founding',
    productType: 'voice_pack',
    sku: 'live_pack_2m',
    purchaseToken: 'welcome_rose_token_1',
    now,
  });
  assert.equal(replayPurchase.ok, false);

  // Authorize 31s free live call -> hard 31s cutoff, soft warning at 26s
  const callAuth = store.authorizeLiveCallSession({ userId: 'u_founding', now });
  assert.equal(callAuth.allowed, true);
  assert.equal(callAuth.maxDurationSeconds, HARD_CALL_DURATION_SECONDS);
  assert.equal(callAuth.softWarningAtSeconds, SOFT_CALL_WARNING_SECONDS);

  // Exhaust 80 daily messages, then verify AdMob SSV blocks forged signature and grants +10 after 5 verified ads
  for (let i = 0; i < 80; i++) {
    const c = store.consumeChatMessage({ userId: 'u_founding', now });
    assert.equal(c.allowed, true);
  }
  assert.equal(store.consumeChatMessage({ userId: 'u_founding', now }).allowed, false);

  // Forged signature rejected
  const forged = store.processAdMobSsvCallback({
    transactionId: 'forged_tx_1',
    userId: 'u_founding',
    rewardType: 'chat_msg_ad',
    adUnitId: 'unit_1',
    signature: 'invalid_mod_apk_sig',
    now,
  });
  assert.equal(forged.ok, false);

  // 5 genuine signed SSV callbacks grant +10 messages
  let lastAdRes = forged;
  for (let i = 0; i < 5; i++) {
    const sess = store.issueSignedAdSession({
      userId: 'u_founding',
      rewardType: 'chat_msg_ad',
      now: now + i,
    });
    lastAdRes = store.processAdMobSsvCallback({
      transactionId: sess.transactionId,
      userId: 'u_founding',
      rewardType: 'chat_msg_ad',
      adUnitId: sess.adUnitId,
      signature: sess.signature,
      now: now + i,
    });
    assert.equal(lastAdRes.ok, true);
    // Replay of same transactionId rejected
    const replay = store.processAdMobSsvCallback({
      transactionId: sess.transactionId,
      userId: 'u_founding',
      rewardType: 'chat_msg_ad',
      adUnitId: sess.adUnitId,
      signature: sess.signature,
      now: now + i,
    });
    assert.equal(replay.duplicate, true);
  }
  assert.equal(lastAdRes.rewardUnlocked, true);
  assert.equal(lastAdRes.grantedAmount, 10);
  assert.equal(lastAdRes.snapshot?.quota.remainingDailyMsgs, 10);

  // Referral: friend uses u_founding's code -> u_founding receives 3 days Founding Crush
  const refRes = store.claimReferralCode({
    referredUserId: 'u_friend_2',
    referralCode: snap1.user.referralCode,
    now,
  });
  assert.equal(refRes.ok, true);
  assert.equal(refRes.rewardDays, 3);
  const afterRef = store.getMonetizationSnapshot({ userId: 'u_founding', now });
  assert.equal(afterRef.user.planSku, 'founding_crush');
});

test('Non-spammy gift hint triggers at most once per 25-30 messages in romantic/sentimental tone', () => {
  assert.equal(
    shouldTriggerNonSpammyGiftHint({
      msgsSentToday: 12,
      lastGiftHintMsgNo: 0,
      latestUserText: 'I miss you so much',
      aiMood: 'affectionate',
    }),
    false,
  );
  assert.equal(
    shouldTriggerNonSpammyGiftHint({
      msgsSentToday: 26,
      lastGiftHintMsgNo: 0,
      latestUserText: 'It is raining outside and I miss you',
      aiMood: 'affectionate',
    }),
    true,
  );
  assert.equal(
    shouldTriggerNonSpammyGiftHint({
      msgsSentToday: 35,
      lastGiftHintMsgNo: 26,
      latestUserText: 'Love you',
      aiMood: 'affectionate',
    }),
    false,
  );
});
