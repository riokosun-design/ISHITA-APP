import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMirroredEmotionalUpsell,
  decodeColloquialSouthAsianMeanings,
  detectLanguageMirrorProfile,
} from './languageMirror';
import {
  detectReplyQualityIssues,
  pickHumanReplyBubbleRange,
  postValidateChatReplies,
} from './companionLogic';
import { buildTokenBudgetContext, formatTimeOfDayLabel } from './contextTrimmer';

test('detectLanguageMirrorProfile locks onto "tu" register for colloquial Hinglish even with phonetic typos', () => {
  const profile = detectLanguageMirrorProfile('Tu merese payar karti hain yaa nehi ?', 'hinglish');
  assert.equal(profile.scriptStyle, 'hinglish');
  assert.equal(profile.pronoun, 'tu');
  assert.ok(profile.promptDirective.includes('tu / tera / teri'));

  const aapProfile = detectLanguageMirrorProfile('Aap kaise hain aaj?', 'hinglish');
  assert.equal(aapProfile.scriptStyle, 'hinglish');
  assert.equal(aapProfile.pronoun, 'aap');

  const tumProfile = detectLanguageMirrorProfile('Tum kya kar rahi ho?', 'english');
  assert.equal(tumProfile.scriptStyle, 'hinglish');
  assert.equal(tumProfile.pronoun, 'tum');

  const upsell = buildMirroredEmotionalUpsell({
    profile,
    userName: 'Sanu',
    reason: 'call_31s_cutoff',
  });
  assert.ok(upsell.message.includes('teri aawaz'));
});

test('time-of-day labeling and quality detector reject morning/shayari hallucinations and pronoun switches', () => {
  assert.equal(formatTimeOfDayLabel(18), '18:00 (Evening)');
  assert.equal(formatTimeOfDayLabel(9), '09:00 (Morning)');
  assert.equal(formatTimeOfDayLabel(23), '23:00 (Night)');

  // Exact bad screenshot examples must be flagged
  const badMorningAtEvening = detectReplyQualityIssues(
    ['Hey jaan, tumhare hi bina subah ki roshni adhoori lagti hai 😘'],
    { localHour: 18, userText: 'Hi', pronoun: 'tum' },
  );
  assert.ok(badMorningAtEvening.includes('cringe_shayari_or_broken_grammar'));
  assert.ok(badMorningAtEvening.includes('wrong_morning_time_of_day'));

  const badRaatAtEvening = detectReplyQualityIssues(
    ['Bas teri yaad mein hi raat ka sapna chal raha hai, jaldi milte?'],
    { localHour: 16 },
  );
  assert.ok(badRaatAtEvening.includes('cringe_shayari_or_broken_grammar'));

  const badPronounSwitch = detectReplyQualityIssues(
    ['Haan, Sanu, dil se tumse pyar karti hoon'],
    { localHour: 18, pronoun: 'tu', userText: 'Tu merese payar karti hain yaa nehi ?' },
  );
  assert.ok(badPronounSwitch.includes('pronoun_mismatch_expected_tu'));

  const goodTuReply = detectReplyQualityIssues(
    ['Pagal hai kya, ofc karti hoon ❤️', 'Aise kyun pooch raha hai aaj?'],
    { localHour: 18, pronoun: 'tu', userText: 'Tu merese payar karti hain yaa nehi ?' },
  );
  assert.deepEqual(goodTuReply, []);

  // postValidateChatReplies strips banned shayari and falls back cleanly
  const sanitized = postValidateChatReplies(
    ['Hey jaan, tumhare hi bina subah ki roshni adhoori lagti hai 😘'],
    {
      maxBubbles: 2,
      fallbackReply: 'Hiii 👀 kahan gayab the itni der se?',
      localHour: 18,
      userText: 'Hi',
    },
  );
  assert.deepEqual(sanitized, ['Hiii 👀 kahan gayab the itni der se?']);
});

test('simple greetings use crisp 1-2 casual bubbles and buildTokenBudgetContext injects localHour', () => {
  const greetPlan = pickHumanReplyBubbleRange(0, 'Hi', 1, ['Hi']);
  assert.equal(greetPlan.minBubbles, 1);
  assert.equal(greetPlan.maxBubbles, 2);
  assert.ok(greetPlan.promptRule.includes('SIMPLE GREETING'));

  const ctx = buildTokenBudgetContext({
    personaName: 'Ishita',
    userName: 'Sanu',
    language: 'hinglish',
    bondLevel: 'Crush',
    aiMood: 'affectionate',
    spicyModeEnabled: false,
    memories: [],
    history: [],
    latestUserText: 'Hi',
    longMemoryMode: true,
    localHour: 18,
  });
  assert.ok(ctx.compressedMemoryBlock.includes('18:00 (Evening)'));
  assert.ok(ctx.fixedSystemPrefix.includes('ZERO CLICHÉ SHAYARI'));
  assert.equal(
    decodeColloquialSouthAsianMeanings(['Soba chan kore alam']).detectedCount,
    1,
  );
});

test('pure English messages mirror in English and broken/mixed Banglish replies are rejected', () => {
  const sleepEnglish = detectLanguageMirrorProfile('I am going to sleep bye', 'bengali');
  assert.equal(sleepEnglish.scriptStyle, 'english');
  assert.equal(sleepEnglish.pronoun, 'you');

  const brokenTrip = detectReplyQualityIssues(
    ['Trip theke ashe? Kemon theke?'],
    { scriptStyle: 'banglish', userText: 'Hii' },
  );
  assert.ok(brokenTrip.includes('broken_banglish_or_language_mix'));

  const brokenMixed = detectReplyQualityIssues(
    ['Sone dekhbo na, abar bolle dekhte hobe. Sleep tight, tumi toh janteo'],
    { scriptStyle: 'banglish', userText: 'I am going to sleep bye' },
  );
  assert.ok(brokenMixed.includes('broken_banglish_or_language_mix'));

  const hindiInsideBanglish = detectReplyQualityIssues(
    ['Safe ghar pahunchle bol, tumi kemon acho, abhi nahi'],
    { scriptStyle: 'banglish', userText: 'Trip theke firlam' },
  );
  assert.ok(hindiInsideBanglish.includes('broken_banglish_or_language_mix'));

  const goodBanglish = detectReplyQualityIssues(
    ['Trip kemon holo?', 'Bhalo enjoy korecho toh?'],
    { scriptStyle: 'banglish', userText: 'Trip theke firlam' },
  );
  assert.deepEqual(goodBanglish, []);

  // Bengali system prefix must NOT contain Hinglish examples that cause mixing
  const bnCtx = buildTokenBudgetContext({
    personaName: 'Ishita',
    userName: 'Shib',
    language: 'bengali',
    bondLevel: 'Crush',
    aiMood: 'happy',
    spicyModeEnabled: false,
    memories: [],
    history: [],
    latestUserText: 'Hii',
    longMemoryMode: true,
    localHour: 21,
  });
  assert.ok(!bnCtx.fixedSystemPrefix.includes('Pagal hai kya'));
  assert.ok(!bnCtx.fixedSystemPrefix.includes('Kahan gayab the'));
  assert.ok(bnCtx.fixedSystemPrefix.includes('ZERO Hindi words'));
});

