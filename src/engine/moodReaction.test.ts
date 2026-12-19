import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HEADER_MOOD_REACTIONS,
  findLatestAiMessage,
  resolveHeaderMoodReaction,
} from './moodReaction.ts';
import type { ChatMessage } from '../types.ts';

function makeMsg(id: string, sender: 'user' | 'ai', reactionUser: string | null = null): ChatMessage {
  return {
    id,
    uid: 'u1',
    sender,
    text: `Message ${id}`,
    status: 'seen',
    reactionUser,
    reactionAi: null,
    createdAt: Date.now(),
  };
}

test('findLatestAiMessage returns most recent AI message ignoring trailing user messages', () => {
  const list = [
    makeMsg('a1', 'ai'),
    makeMsg('u1', 'user'),
    makeMsg('a2', 'ai'),
    makeMsg('u2', 'user'),
  ];
  assert.equal(findLatestAiMessage(list)?.id, 'a2');
  assert.equal(findLatestAiMessage([makeMsg('u1', 'user')]), null);
  assert.equal(findLatestAiMessage([]), null);
});

test('resolveHeaderMoodReaction applies reaction, awards XP once per message, and toggles off cleanly', () => {
  const rewarded = new Set<string>();
  const latestAi = makeMsg('a2', 'ai', null);

  const first = resolveHeaderMoodReaction({
    latestAiMessage: latestAi,
    selectedEmoji: '❤️',
    alreadyRewardedMessageIds: rewarded,
  });
  assert.ok(first);
  assert.equal(first.targetMessageId, 'a2');
  assert.equal(first.nextEmoji, '❤️');
  assert.equal(first.cleared, false);
  assert.equal(first.companionMood, 'affectionate');
  assert.equal(first.xpDelta, 2);

  rewarded.add('a2');

  // Switching to another mood on the same message updates emoji/mood without farming extra XP
  const switched = resolveHeaderMoodReaction({
    latestAiMessage: { ...latestAi, reactionUser: '❤️' },
    selectedEmoji: '😂',
    alreadyRewardedMessageIds: rewarded,
  });
  assert.ok(switched);
  assert.equal(switched.nextEmoji, '😂');
  assert.equal(switched.companionMood, 'playful');
  assert.equal(switched.xpDelta, 0);

  // Clicking the active emoji toggles it off cleanly
  const cleared = resolveHeaderMoodReaction({
    latestAiMessage: { ...latestAi, reactionUser: '😂' },
    selectedEmoji: '😂',
    alreadyRewardedMessageIds: rewarded,
  });
  assert.ok(cleared);
  assert.equal(cleared.nextEmoji, null);
  assert.equal(cleared.cleared, true);
  assert.equal(cleared.xpDelta, 0);
});

test('resolveHeaderMoodReaction handles missing AI message and invalid emoji safely', () => {
  assert.equal(HEADER_MOOD_REACTIONS.length, 6);
  assert.equal(
    resolveHeaderMoodReaction({
      latestAiMessage: null,
      selectedEmoji: '❤️',
      alreadyRewardedMessageIds: new Set(),
    }),
    null,
  );
  assert.equal(
    resolveHeaderMoodReaction({
      latestAiMessage: makeMsg('a1', 'ai'),
      selectedEmoji: '🦖',
      alreadyRewardedMessageIds: new Set(),
    }),
    null,
  );
});
