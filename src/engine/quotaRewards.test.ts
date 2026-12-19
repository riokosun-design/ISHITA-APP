import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALL_ADS_REQUIRED,
  CALL_AD_REWARD_SECONDS,
  CHAT_ADS_REQUIRED,
  CHAT_AD_REWARD_MESSAGES,
  PLAN_SIX_HOUR_LIMITS,
  QUOTA_RESET_WINDOW_MS,
  buildEmotionalCallEndedChatNote,
  buildEmotionalChatLimitMessage,
  buildEmotionalPreCallCutoffSpeech,
  canWatchRewardedAd,
  createFreshQuotaWindow,
  formatTimeUntilReset,
  getQuotaSnapshot,
  normalizeQuotaWindow,
  recordWatchedRewardedAd,
  shouldWeaveGiftHint,
} from './quotaRewards';

test('Free plan enforces 50-second voice call limit and resets automatically every 6 hours', () => {
  assert.equal(PLAN_SIX_HOUR_LIMITS.free.callSeconds, 50);
  const t0 = 1_700_000_000_000;
  const state = {
    ...createFreshQuotaWindow(t0),
    msgUsed: 20,
    callSecUsed: 50,
    bonusMsgGranted: 10,
    bonusCallSecGranted: 60,
  };

  // At 5h 59m, window has not reset yet
  const beforeReset = normalizeQuotaWindow(state, t0 + QUOTA_RESET_WINDOW_MS - 60_000);
  assert.equal(beforeReset.msgUsed, 20);
  assert.equal(beforeReset.callSecUsed, 50);

  // At exactly 6h, all limits and bonus counters reset cleanly
  const afterReset = normalizeQuotaWindow(state, t0 + QUOTA_RESET_WINDOW_MS);
  assert.equal(afterReset.msgUsed, 0);
  assert.equal(afterReset.callSecUsed, 0);
  assert.equal(afterReset.bonusMsgGranted, 0);
  assert.equal(afterReset.bonusCallSecGranted, 0);
});

test('Rewarded ads are strictly locked until limit is reached, and work across ALL plans (Free + Paid)', () => {
  const t0 = 1_700_000_000_000;

  // Free user with remaining messages cannot watch chat ads yet
  const freePartial = { ...createFreshQuotaWindow(t0), msgUsed: 12, callSecUsed: 20 };
  assert.equal(
    canWatchRewardedAd({ state: freePartial, planTier: 'free', isSuperAdmin: false, kind: 'chat', now: t0 }).allowed,
    false,
  );
  assert.equal(
    canWatchRewardedAd({ state: freePartial, planTier: 'free', isSuperAdmin: false, kind: 'call', now: t0 }).allowed,
    false,
  );

  // Once Plus user hits Plus chat limit (220), rewarded ads unlock for them too!
  const plusExhausted = { ...createFreshQuotaWindow(t0), msgUsed: PLAN_SIX_HOUR_LIMITS.plus.messages };
  assert.equal(
    canWatchRewardedAd({ state: plusExhausted, planTier: 'plus', isSuperAdmin: false, kind: 'chat', now: t0 }).allowed,
    true,
  );
});

test('Watching 5 ads after chat limit grants +10 chat messages and resets ad counter cleanly', () => {
  const t0 = 1_700_000_000_000;
  let state = { ...createFreshQuotaWindow(t0), msgUsed: 20 };

  for (let i = 1; i < CHAT_ADS_REQUIRED; i++) {
    const res = recordWatchedRewardedAd({
      state,
      planTier: 'free',
      isSuperAdmin: false,
      kind: 'chat',
      now: t0 + i * 1000,
    });
    assert.equal(res.rewardUnlocked, false);
    assert.equal(res.progress, i);
    state = res.nextState;
  }

  // 5th ad unlocks +10 messages
  const fifth = recordWatchedRewardedAd({
    state,
    planTier: 'free',
    isSuperAdmin: false,
    kind: 'chat',
    now: t0 + 6000,
  });
  assert.equal(fifth.rewardUnlocked, true);
  assert.equal(fifth.grantedAmount, CHAT_AD_REWARD_MESSAGES);
  assert.equal(fifth.nextState.bonusMsgGranted, 10);
  assert.equal(fifth.nextState.chatAdProgress, 0);

  const snap = getQuotaSnapshot({
    state: fifth.nextState,
    planTier: 'free',
    isSuperAdmin: false,
    now: t0 + 6000,
  });
  assert.equal(snap.msgRemaining, 10);
  assert.equal(snap.msgExhausted, false);
});

test('Watching 20 ads after 50s voice call limit grants +60s (1 minute) of calling', () => {
  const t0 = 1_700_000_000_000;
  let state = { ...createFreshQuotaWindow(t0), callSecUsed: 50 };

  for (let i = 1; i <= CALL_ADS_REQUIRED; i++) {
    const res = recordWatchedRewardedAd({
      state,
      planTier: 'free',
      isSuperAdmin: false,
      kind: 'call',
      now: t0 + i * 1000,
    });
    state = res.nextState;
    if (i < CALL_ADS_REQUIRED) {
      assert.equal(res.rewardUnlocked, false);
      assert.equal(res.progress, i);
    } else {
      assert.equal(res.rewardUnlocked, true);
      assert.equal(res.grantedAmount, CALL_AD_REWARD_SECONDS);
    }
  }

  const snap = getQuotaSnapshot({
    state,
    planTier: 'free',
    isSuperAdmin: false,
    now: t0 + 30_000,
  });
  assert.equal(snap.callRemainingSec, 60);
  assert.equal(snap.callExhausted, false);
});

test('Emotional call & chat limit copy avoids robotic backend phrasing and gift hint triggers periodically', () => {
  const speech = buildEmotionalPreCallCutoffSpeech({ language: 'bengali', userName: 'Rohan' });
  assert.ok(speech.includes('সাবস্ক্রিপশন'));
  assert.equal(/backend/i.test(speech), false);

  const chatNote = buildEmotionalChatLimitMessage({
    language: 'bengali',
    userName: 'Rohan',
    remaining: 0,
    blocked: true,
    msUntilReset: 3 * 60 * 60 * 1000,
  });
  assert.ok(chatNote.includes('৫টা অ্যাড'));
  assert.ok(chatNote.includes('সাবস্ক্রিপশন'));

  const callNote = buildEmotionalCallEndedChatNote({
    language: 'bengali',
    userName: 'Rohan',
    msUntilReset: 2 * 60 * 60 * 1000,
  });
  assert.ok(callNote.includes('২০টা অ্যাড'));
  assert.equal(formatTimeUntilReset(90 * 60_000), '1h 30m');

  assert.equal(shouldWeaveGiftHint({ turnIndex: 1, lastGiftAt: null }), false);
  assert.equal(shouldWeaveGiftHint({ turnIndex: 5, lastGiftAt: null }), true);
  assert.equal(shouldWeaveGiftHint({ turnIndex: 5, lastGiftAt: Date.now() - 60_000 }), false);
});
