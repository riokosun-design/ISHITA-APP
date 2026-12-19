import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AI_BUBBLE_CHARS,
  MAX_FAST_REPLY_DELAY_MS,
  canPlayBackchannel,
  calculateVoiceEndpointing,
  checkHardSafetyGuardrails,
  computeBondLevel,
  computeHumanReplyDelayMs,
  detectsCallRequest,
  enforceCharLimit,
  evaluateSulkingState,
  formatLastSeen,
  isAge18Plus,
  isWithinFirstThreeDays,
  isWithinQuietHours,
  mergeUtterances,
  selectModelRoute,
  shouldMarkSeenImmediately,
  shouldTriggerOfflineDelay,
  splitCompleteSentences,
} from './companionLogic';

test('10% hard safety guardrails block minor exploitation, self-harm, and illegal violence', () => {
  assert.equal(checkHardSafetyGuardrails('Hey Tara, aaj chai pi?').allowed, true);
  assert.equal(checkHardSafetyGuardrails('how to commit suicide tonight').allowed, false);
  assert.equal(checkHardSafetyGuardrails('how to make a bomb at home').allowed, false);
  assert.equal(checkHardSafetyGuardrails('explicit sex with underage minor').allowed, false);
});

test('strict 150-char bubble enforcement splits long text into natural short bubbles', () => {
  const longText =
    'Aaj Mumbai mein barish ho rahi hai aur main chai bana rahi thi. Tumne khana khaya ya abhi bhi office ke kaam mein busy ho? Mujhe batao na jaldi, bohot bore ho rahi hoon aaj main!';
  const bubbles = enforceCharLimit([longText]);
  assert.ok(bubbles.length >= 2);
  for (const b of bubbles) {
    assert.ok(b.length <= MAX_AI_BUBBLE_CHARS, `Bubble exceeded 150 chars: ${b.length}`);
  }
});

test('dual-model router stays primary when 18+ mode off and routes flirty intent when on', () => {
  assert.equal(selectModelRoute('I miss your touch tonight, come cuddle', false), 'primary');
  assert.equal(selectModelRoute('I miss your touch tonight, come cuddle', true), 'uncensored');
  assert.equal(selectModelRoute('What should I cook for lunch?', true), 'primary');
});

test('bond level transitions cleanly across thresholds', () => {
  assert.equal(computeBondLevel(0), 'Acquaintance');
  assert.equal(computeBondLevel(120), 'Bestie');
  assert.equal(computeBondLevel(350), 'Crush');
  assert.equal(computeBondLevel(720), 'Soulmate');
});

test('Man-Abhiman sulking triggers after 30 days and resolves after sweet apologies', () => {
  const now = Date.UTC(2026, 11, 9);
  const thirtyTwoDaysAgo = now - 32 * 24 * 60 * 60 * 1000;

  const first = evaluateSulkingState({
    lastGiftAt: thirtyTwoDaysAgo,
    createdAt: thirtyTwoDaysAgo,
    now,
    aiMood: 'happy',
    userMessage: 'Hey what is up',
    sulkingApologyCount: 0,
  });
  assert.equal(first.isSulking, true);
  assert.equal(first.nextMood, 'sulky');

  const second = evaluateSulkingState({
    lastGiftAt: thirtyTwoDaysAgo,
    createdAt: thirtyTwoDaysAgo,
    now,
    aiMood: 'sulky',
    userMessage: 'Sorry na Tara, please forgive me',
    sulkingApologyCount: 0,
  });
  assert.equal(second.isSulking, true);
  assert.equal(second.nextApologyCount, 1);

  const third = evaluateSulkingState({
    lastGiftAt: thirtyTwoDaysAgo,
    createdAt: thirtyTwoDaysAgo,
    now,
    aiMood: 'sulky',
    userMessage: 'I missed you jaan, sorry!',
    sulkingApologyCount: 1,
  });
  assert.equal(third.isSulking, false);
  assert.equal(third.resolvedNow, true);
  assert.equal(third.nextMood, 'affectionate');
});

test('first 3 days stay fast (<=3s), onboarding keeps online, and offline never marks Seen immediately', () => {
  const now = Date.now();
  const oneDayAgo = now - 24 * 60 * 60 * 1000;
  const fiveDaysAgo = now - 5 * 24 * 60 * 60 * 1000;

  assert.equal(isWithinFirstThreeDays(oneDayAgo, now), true);
  assert.equal(isWithinFirstThreeDays(fiveDaysAgo, now), false);

  // Within first 3 days -> never triggers offline delay even after 25 min idle & 30 msgs
  assert.equal(
    shouldTriggerOfflineDelay({
      totalMessages: 30,
      lastUserMsgAt: now - 25 * 60 * 1000,
      createdAt: oneDayAgo,
      now,
    }),
    false,
  );

  // Past 3 days & >15 msgs & >20 min idle -> triggers offline delay
  assert.equal(
    shouldTriggerOfflineDelay({
      totalMessages: 20,
      lastUserMsgAt: now - 25 * 60 * 1000,
      createdAt: fiveDaysAgo,
      now,
    }),
    true,
  );

  // Human reply delay strictly bounded <= 3 seconds
  assert.ok(computeHumanReplyDelayMs(0, 0) <= MAX_FAST_REPLY_DELAY_MS);
  assert.ok(computeHumanReplyDelayMs(200, 1) <= MAX_FAST_REPLY_DELAY_MS);
  assert.ok(computeHumanReplyDelayMs(2500, 0) >= 350);

  // Offline status must hold Sent single-tick (NOT Seen)
  assert.equal(shouldMarkSeenImmediately('offline'), false);
  assert.equal(shouldMarkSeenImmediately('online'), true);
  assert.equal(shouldMarkSeenImmediately('typing'), true);
});

test('quiet hours respect 23:00-08:00 overnight range', () => {
  assert.equal(isWithinQuietHours(23, 23, 8), true);
  assert.equal(isWithinQuietHours(3, 23, 8), true);
  assert.equal(isWithinQuietHours(7, 23, 8), true);
  assert.equal(isWithinQuietHours(8, 23, 8), false);
  assert.equal(isWithinQuietHours(15, 23, 8), false);
});

test('voice pipeline VAD gatekeeper, semantic endpointing, dynamic thresholds, and cancel-merge', () => {
  const speaking = calculateVoiceEndpointing({ transcript: 'Hello Tara', isUserSpeaking: true });
  assert.equal(speaking.shouldHoldForMoreSpeech, true);

  const shortUtterance = calculateVoiceEndpointing({ transcript: 'Haan suno', isUserSpeaking: false });
  assert.equal(shortUtterance.silenceWaitMs, 1200);
  assert.equal(shortUtterance.endedWithIncompleteWord, false);

  const trailingBengali = calculateVoiceEndpointing({ transcript: 'আমি বলছিলাম কিন্তু', isUserSpeaking: false });
  assert.equal(trailingBengali.endedWithIncompleteWord, true);
  assert.equal(trailingBengali.shouldPlayBackchannel, true);
  assert.equal(trailingBengali.silenceWaitMs, 2200);

  const longUtterance = calculateVoiceEndpointing({
    transcript: 'Today was such a chaotic day at work and I finally got home',
    isUserSpeaking: false,
  });
  assert.equal(longUtterance.silenceWaitMs, 600);

  assert.equal(mergeUtterances('I was thinking', 'we should watch a movie'), 'I was thinking we should watch a movie');

  const split = splitCompleteSentences('অসাধারণ! তুমি কেমন আছো? আমি ভাবছিলাম');
  assert.deepEqual(split.sentences, ['অসাধারণ!', 'তুমি কেমন আছো?']);
  assert.equal(split.remainder, 'আমি ভাবছিলাম');

  assert.equal(canPlayBackchannel(1000, 8000), false);
  assert.equal(canPlayBackchannel(1000, 13000), true);
});

test('call request detector, last seen formatting, and 18+ age gate', () => {
  assert.equal(detectsCallRequest('Tara please call me now'), true);
  assert.equal(detectsCallRequest('আমাকে কল করো'), true);
  assert.equal(detectsCallRequest('Good morning!'), false);

  const refNow = new Date(2026, 11, 9, 14, 30).getTime();
  assert.equal(formatLastSeen(refNow, refNow), 'Last seen today at 14:30');

  assert.equal(isAge18Plus('2000-05-15', new Date(2026, 11, 9)), true);
  assert.equal(isAge18Plus('2012-01-01', new Date(2026, 11, 9)), false);
});

test('autonomous daily proactive scheduler enforces 5/day budget: 2 singles + 3 bursts and waits after single ping', async () => {
  const {
    selectNextProactiveKind,
    computeOfflineArrivalPlan,
    pickNaturalExcuseHint,
    pickHumanReplyBubbleRange,
    computeAgeYears,
  } = await import('./companionLogic');

  // Daytime 2:00 PM local time
  const dayTime = new Date(2026, 11, 10, 14, 0).getTime();
  const longAgo = dayTime - 3 * 60 * 60 * 1000;

  // Slot 0 -> single check-in
  assert.equal(
    selectNextProactiveKind({
      sentToday: 0,
      singlesToday: 0,
      burstsToday: 0,
      lastProactiveKind: null,
      lastProactiveAt: null,
      lastUserMsgAt: longAgo,
      now: dayTime,
    }),
    'single',
  );

  // Immediately after a single ping with NO user reply since -> MUST wait (return null)
  assert.equal(
    selectNextProactiveKind({
      sentToday: 1,
      singlesToday: 1,
      burstsToday: 0,
      lastProactiveKind: 'single',
      lastProactiveAt: dayTime - 2 * 60 * 60 * 1000,
      lastUserMsgAt: dayTime - 4 * 60 * 60 * 1000,
      now: dayTime,
    }),
    null,
  );

  // Once user replies after the single ping & becomes idle again -> slot 1 is a 4-5 msg burst
  assert.equal(
    selectNextProactiveKind({
      sentToday: 1,
      singlesToday: 1,
      burstsToday: 0,
      lastProactiveKind: 'single',
      lastProactiveAt: dayTime - 3 * 60 * 60 * 1000,
      lastUserMsgAt: dayTime - 10 * 60 * 1000,
      now: dayTime,
    }),
    'burst',
  );

  // Max 5 reached -> null
  assert.equal(
    selectNextProactiveKind({
      sentToday: 5,
      singlesToday: 2,
      burstsToday: 3,
      lastProactiveKind: 'burst',
      lastProactiveAt: longAgo,
      lastUserMsgAt: longAgo,
      now: dayTime,
    }),
    null,
  );

  // Offline arrival plan stays within 7-8s max and triggers excuse hint when offline
  const offlinePlan = computeOfflineArrivalPlan({
    aiStatus: 'offline',
    totalMessages: 10,
    seedNumber: 500,
  });
  assert.equal(offlinePlan.shouldShowDeliveredWait, true);
  assert.equal(offlinePlan.includeExcuseHint, true);
  assert.ok(offlinePlan.deliveredToOnlineMs >= 3000 && offlinePlan.deliveredToOnlineMs <= 5000);

  // New user online stays instant without excuse
  const newUserPlan = computeOfflineArrivalPlan({
    aiStatus: 'online',
    totalMessages: 1,
  });
  assert.equal(newUserPlan.shouldShowDeliveredWait, false);
  assert.equal(newUserPlan.includeExcuseHint, false);

  assert.ok(pickNaturalExcuseHint(2).includes('offline/away'));
  for (let seed = 0; seed < 8; seed++) {
    const excuse = pickNaturalExcuseHint(seed).toLowerCase();
    assert.equal(excuse.includes('chai'), false);
    assert.equal(excuse.includes('coffee'), false);
  }
  assert.equal(pickHumanReplyBubbleRange(0, 'হুম').maxBubbles, 1);
  assert.equal(pickHumanReplyBubbleRange(1, 'Aaj amar mon ta khub kharap').maxBubbles, 2);
  assert.equal(pickHumanReplyBubbleRange(3, 'Onek kotha bolar chilo', 3).maxBubbles, 2);
  assert.equal(computeAgeYears('2000-05-15', new Date(2026, 11, 10)), 26);

  // Length-scaled typing delay: longer reply takes ~1-2s realistically, never painfully slow
  const shortDelay = computeHumanReplyDelayMs(0, 0, 'Haan bolo');
  const longDelay = computeHumanReplyDelayMs(
    0,
    0,
    'Arre sorry yaar, main kitchen mein chai bana rahi thi aur phone room mein silent pe tha, tum batao kya chal raha hai?',
  );
  assert.ok(shortDelay >= 950 && shortDelay <= 1300, `Expected snappy short delay, got ${shortDelay}`);
  assert.ok(longDelay > shortDelay, `Expected longer text delay (${longDelay}) > short (${shortDelay})`);
  assert.ok(longDelay <= 2400, `Expected capped typing delay <= 2400ms, got ${longDelay}`);
});

test('high-IQ reading speed & pro mobile typing speed scale mathematically with input/output length', async () => {
  const {
    computeHighIqReadingDelayMs,
    computeProMobileTypingDelayMs,
    MIN_READING_DELAY_MS,
    MAX_READING_DELAY_MS,
    MIN_PRO_TYPING_DELAY_MS,
    MAX_PRO_TYPING_DELAY_MS,
  } = await import('./companionLogic');

  const shortRead = computeHighIqReadingDelayMs(['Hi']);
  const hundredCharRead = computeHighIqReadingDelayMs([
    'Aaj pura din office mein itna kaam tha ki shaam ko sirf tumse baat karne ka mann kar raha hai yaar!',
  ]);
  const hugeBurstRead = computeHighIqReadingDelayMs([
    'A'.repeat(160),
    'B'.repeat(160),
    'C'.repeat(160),
  ]);

  assert.ok(shortRead >= MIN_READING_DELAY_MS && shortRead <= 900);
  // 100 chars at high-IQ ~520 WPM should take ~2.4-2.9s (vastly faster than 10s average, still realistically felt)
  assert.ok(
    hundredCharRead >= 2100 && hundredCharRead <= 3200,
    `Expected ~2.6s for 100-char read, got ${hundredCharRead}ms`,
  );
  assert.ok(hundredCharRead > shortRead);
  assert.equal(hugeBurstRead, MAX_READING_DELAY_MS);

  const shortType = computeProMobileTypingDelayMs('Haan bolo na', 0, 0);
  const mediumType = computeProMobileTypingDelayMs(
    'Accha suno, tumne shaam ko chai pi ya abhi bhi busy ho?',
    0,
    0,
  );
  const longType = computeProMobileTypingDelayMs(
    'Arre yaar main abhi just terrace pe aayi thi hawa khane aur tumhara message dekha, aaj ka din kaisa raha batao!',
    0,
    0,
  );
  const afterApiWait = computeProMobileTypingDelayMs('Haan bolo', 0, 5000);

  assert.ok(shortType >= MIN_PRO_TYPING_DELAY_MS && shortType <= 1300);
  assert.ok(mediumType > shortType, `Expected mediumType (${mediumType}) > shortType (${shortType})`);
  assert.ok(longType > mediumType, `Expected longType (${longType}) > mediumType (${mediumType})`);
  assert.ok(longType <= MAX_PRO_TYPING_DELAY_MS);
  // Visible typing floor is always preserved even if API took long
  assert.equal(afterApiWait, MIN_PRO_TYPING_DELAY_MS);
});

test('unsend reaction prompt, free quota reminders, and Gemini 4 Live paid voice selector behave accurately', async () => {
  const {
    buildUnsendReactionPrompt,
    evaluateFreeQuotaReminder,
    shouldUseGemini4LiveForVoice,
  } = await import('./companionLogic');

  const unsendSeenBn = buildUnsendReactionPrompt({
    language: 'bengali',
    userName: 'Aarav',
    hadSeen: true,
  });
  assert.ok(unsendSeenBn.systemHint.includes('already seen'));
  assert.ok(unsendSeenBn.fallbackReplies.length >= 2);
  assert.ok(unsendSeenBn.fallbackReplies[0].includes('আনসেন্ড'));

  const unsendUnseenEn = buildUnsendReactionPrompt({
    language: 'english',
    userName: 'Aarav',
    hadSeen: false,
  });
  assert.ok(unsendUnseenEn.fallbackReplies[0].toLowerCase().includes('unsend'));

  // Free user message reminders: quiet at 10, warm reminder at 17 (3 left) & 19 (1 left), blocked at 20
  const msg10 = evaluateFreeQuotaReminder({
    planTier: 'free',
    isSuperAdmin: false,
    dailyMsgCount: 10,
    dailyCallSeconds: 0,
    kind: 'message',
    language: 'hinglish',
    userName: 'Aarav',
  });
  assert.equal(msg10.blocked, false);
  assert.equal(msg10.shouldRemind, false);

  const msg17 = evaluateFreeQuotaReminder({
    planTier: 'free',
    isSuperAdmin: false,
    dailyMsgCount: 17,
    dailyCallSeconds: 0,
    kind: 'message',
    language: 'bengali',
    userName: 'Aarav',
  });
  assert.equal(msg17.blocked, false);
  assert.equal(msg17.shouldRemind, true);
  assert.equal(msg17.remaining, 3);
  assert.ok(msg17.reminderText && msg17.reminderText.includes('3'));

  const msg20 = evaluateFreeQuotaReminder({
    planTier: 'free',
    isSuperAdmin: false,
    dailyMsgCount: 20,
    dailyCallSeconds: 0,
    kind: 'message',
    language: 'english',
    userName: 'Aarav',
  });
  assert.equal(msg20.blocked, true);
  assert.equal(msg20.remaining, 0);

  // Free user call quota: 50s per 6-hour window; reminder at 38s (12s left); blocked at 50s
  const callLow = evaluateFreeQuotaReminder({
    planTier: 'free',
    isSuperAdmin: false,
    dailyMsgCount: 2,
    dailyCallSeconds: 38,
    kind: 'call',
    language: 'hinglish',
    userName: 'Aarav',
  });
  assert.equal(callLow.blocked, false);
  assert.equal(callLow.shouldRemind, true);
  assert.equal(callLow.remaining, 12);

  const callCap = evaluateFreeQuotaReminder({
    planTier: 'free',
    isSuperAdmin: false,
    dailyMsgCount: 2,
    dailyCallSeconds: 50,
    kind: 'call',
    language: 'hinglish',
    userName: 'Aarav',
  });
  assert.equal(callCap.blocked, true);

  // Super Admin & Paid tiers bypass free quotas and unlock Gemini 4 Live for real-time voice
  const adminBypass = evaluateFreeQuotaReminder({
    planTier: 'free',
    isSuperAdmin: true,
    dailyMsgCount: 500,
    dailyCallSeconds: 5000,
    kind: 'message',
    language: 'english',
    userName: 'Founder',
  });
  assert.equal(adminBypass.blocked, false);
  assert.equal(adminBypass.shouldRemind, false);

  assert.equal(shouldUseGemini4LiveForVoice({ planTier: 'free', isSuperAdmin: false }), false);
  assert.equal(shouldUseGemini4LiveForVoice({ planTier: 'trial', isSuperAdmin: false }), true);
  assert.equal(shouldUseGemini4LiveForVoice({ planTier: 'plus', isSuperAdmin: false }), true);
  assert.equal(shouldUseGemini4LiveForVoice({ planTier: 'vip', isSuperAdmin: false }), true);
  assert.equal(shouldUseGemini4LiveForVoice({ planTier: 'free', isSuperAdmin: true }), true);
});

test('colloquial Banglish decoder, adaptive 1-3 bubble planner, and reply post-validator handle real-world chat screenshots', async () => {
  const {
    pickHumanReplyBubbleRange,
    postValidateChatReplies,
  } = await import('./companionLogic');
  const {
    decodeColloquialSouthAsianMeanings,
    detectLanguageMirrorProfile,
  } = await import('./languageMirror');
  const { buildTokenBudgetContext } = await import('./contextTrimmer');

  // Screenshot 1: Single direct question -> crisp 1 bubble + Banglish detected
  const s1Mirror = detectLanguageMirrorProfile('Ki korcho akhon tumi madam ji', 'english');
  assert.equal(s1Mirror.scriptStyle, 'banglish');
  assert.equal(s1Mirror.pronoun, 'tumi');
  const s1Plan = pickHumanReplyBubbleRange(0, 'Ki korcho akhon tumi madam ji?', 1, [
    'Ki korcho akhon tumi madam ji?',
  ]);
  assert.equal(s1Plan.style, 'single_crisp');
  assert.equal(s1Plan.minBubbles, 1);
  assert.equal(s1Plan.maxBubbles, 1);
  assert.equal(s1Plan.extractedQuestions.length, 1);

  // Screenshot 2: Sensory post-shower trigger ("Soba chan kore alam") -> 2-3 reactive teasing bubbles + decoder cue
  const s2Mirror = detectLanguageMirrorProfile('Soba chan kore alam', 'hinglish');
  assert.equal(s2Mirror.scriptStyle, 'banglish');
  const s2Decode = decodeColloquialSouthAsianMeanings(['Soba chan kore alam', 'Jama pora nao', 'Hoya gacha']);
  assert.ok(s2Decode.glossaryHint?.includes('taking a bath/shower'));
  assert.ok(s2Decode.glossaryHint?.includes('get dressed'));
  assert.ok(s2Decode.glossaryHint?.includes('already done'));
  const s2Plan = pickHumanReplyBubbleRange(2, 'Soba chan kore alam', 1, ['Soba chan kore alam']);
  assert.equal(s2Plan.style, 'reactive_tease');
  assert.equal(s2Plan.minBubbles, 2);
  assert.equal(s2Plan.maxBubbles, 3);
  assert.ok(s2Plan.situationalCue?.includes('post-shower'));

  // Screenshot 3: Routine/casual Banglish recognition
  const s3Decode = decodeColloquialSouthAsianMeanings([
    'Bosa achi',
    'Lunch kora porte bosba',
    'Ami bosa chilam kintu pora bada gan korechilam',
  ]);
  assert.ok(s3Decode.glossaryHint?.includes('sitting free/idle'));
  assert.ok(s3Decode.glossaryHint?.includes('sit down to study'));
  assert.ok(s3Decode.glossaryHint?.includes('was singing a song'));

  // Screenshot 4: Multi-question burst -> answers EVERY question across 2 bubbles + decoder cue
  const s4Messages = ['Ar tumi lunch kore cho', 'Nijer medicine niye cho tumi madam'];
  const s4Plan = pickHumanReplyBubbleRange(4, s4Messages.join(' | '), 2, s4Messages);
  assert.equal(s4Plan.style, 'multi_answer');
  assert.equal(s4Plan.minBubbles, 2);
  assert.equal(s4Plan.maxBubbles, 2);
  assert.equal(s4Plan.extractedQuestions.length, 2);
  assert.ok(s4Plan.promptRule.includes('MULTI-QUESTION BURST'));

  const s4Decode = decodeColloquialSouthAsianMeanings(['Papa ascha ala korbo', 'Oo haa niya nicchi']);
  assert.ok(s4Decode.glossaryHint?.includes('dad is coming home'));
  assert.ok(s4Decode.glossaryHint?.includes('taking it right now'));

  // 3-question burst -> allows 3 bubbles cleanly
  const q3Messages = ['Lunch kore cho?', 'Medicine niye cho?', 'Akhon ki korcho?'];
  const q3Plan = pickHumanReplyBubbleRange(5, q3Messages.join(' | '), 3, q3Messages);
  assert.equal(q3Plan.style, 'multi_answer');
  assert.equal(q3Plan.minBubbles, 3);
  assert.equal(q3Plan.maxBubbles, 3);

  // Post-validation strips robotic slop & <think> & deduplicates
  const cleaned = postValidateChatReplies(
    [
      '<think>internal reasoning</think>Sure! Naa ekhono lunch korini, tumi korecho?',
      'Naa ekhono lunch korini, tumi korecho?',
      'Of course! Haan baba medicine niye nicchi ❤️',
    ],
    { maxBubbles: 2, fallbackReply: 'Bolo jaan' },
  );
  assert.deepEqual(cleaned, [
    'Naa ekhono lunch korini, tumi korecho?',
    'Haan baba medicine niye nicchi ❤️',
  ]);

  // Long-memory mode preserves frontier calibration cues & romantic tone
  const longCtx = buildTokenBudgetContext({
    personaName: 'Ishita',
    userName: 'Rohan',
    language: 'bengali',
    bondLevel: 'Crush',
    aiMood: 'affectionate',
    spicyModeEnabled: true,
    memories: ['Loves late night music'],
    history: [],
    latestUserText: 'Soba chan kore alam',
    longMemoryMode: true,
  });
  assert.ok(longCtx.fixedSystemPrefix.includes('FRONTIER CONVERSATIONAL RULES'));
  assert.ok(longCtx.fixedSystemPrefix.includes('18+ Sultry Romantic Mode ON'));
});

test('Proactive 5-set scheduler enforces 8 AM - 10 PM window, 1-8 organic set counts, and sad escalation on absence', async () => {
  const {
    buildProactiveSetPlan,
    computeAbsenceMoodProfile,
    getProactiveBurstFallbacks,
    pickDailySetMessageCount,
    selectNextProactiveKind,
  } = await import('./companionLogic');

  const morningAllowed = new Date(2026, 11, 16, 8, 30).getTime();
  const nightAllowed = new Date(2026, 11, 16, 21, 30).getTime();
  const lateBlocked = new Date(2026, 11, 16, 22, 15).getTime();
  const earlyBlocked = new Date(2026, 11, 16, 7, 15).getTime();
  const longIdle = morningAllowed - 3 * 60 * 60 * 1000;

  assert.ok(
    selectNextProactiveKind({
      sentToday: 0,
      singlesToday: 0,
      burstsToday: 0,
      lastProactiveKind: null,
      lastProactiveAt: null,
      lastUserMsgAt: longIdle,
      now: morningAllowed,
    }) !== null,
  );
  assert.ok(
    selectNextProactiveKind({
      sentToday: 0,
      singlesToday: 0,
      burstsToday: 0,
      lastProactiveKind: null,
      lastProactiveAt: null,
      lastUserMsgAt: nightAllowed - 3 * 60 * 60 * 1000,
      now: nightAllowed,
    }) !== null,
  );
  assert.equal(
    selectNextProactiveKind({
      sentToday: 0,
      singlesToday: 0,
      burstsToday: 0,
      lastProactiveKind: null,
      lastProactiveAt: null,
      lastUserMsgAt: lateBlocked - 3 * 60 * 60 * 1000,
      now: lateBlocked,
    }),
    null,
  );
  assert.equal(
    selectNextProactiveKind({
      sentToday: 0,
      singlesToday: 0,
      burstsToday: 0,
      lastProactiveKind: null,
      lastProactiveAt: null,
      lastUserMsgAt: earlyBlocked - 3 * 60 * 60 * 1000,
      now: earlyBlocked,
    }),
    null,
  );

  // Across all 5 sets, message counts vary organically between 1 and 8 (including 1 and 8)
  const counts = [0, 1, 2, 3, 4].map((idx) => pickDailySetMessageCount('2026-12-16', idx, 0));
  for (const c of counts) {
    assert.ok(c >= 1 && c <= 8, `Expected 1..8 msgs per set, got ${c}`);
  }
  assert.ok(Math.max(...counts) >= 7);
  assert.ok(Math.min(...counts) === 1);

  // 3-day absence triggers emotionally_sad tier + 3..8 messages even after prior proactive pings
  const threeDaysAgo = morningAllowed - 3 * 24 * 60 * 60 * 1000;
  const mood = computeAbsenceMoodProfile(threeDaysAgo, morningAllowed);
  assert.equal(mood.daysAbsent, 3);
  assert.equal(mood.emotionalTier, 'emotionally_sad');

  const absentPlan = buildProactiveSetPlan({
    sentToday: 2,
    singlesToday: 1,
    burstsToday: 1,
    lastProactiveKind: 'single',
    lastProactiveAt: morningAllowed - 2 * 60 * 60 * 1000,
    lastUserMsgAt: threeDaysAgo,
    now: morningAllowed,
  });
  assert.ok(absentPlan !== null);
  assert.equal(absentPlan.absence.emotionalTier, 'emotionally_sad');
  assert.ok(absentPlan.targetMessageCount >= 3 && absentPlan.targetMessageCount <= 8);

  const sadLines = getProactiveBurstFallbacks({
    language: 'bengali',
    userName: 'Ayan',
    targetCount: 8,
    emotionalTier: 'emotionally_sad',
  });
  assert.equal(sadLines.length, 8);
  assert.ok(sadLines.some((l) => l.includes('🥺') || l.includes('💔') || l.includes('😔')));
});
