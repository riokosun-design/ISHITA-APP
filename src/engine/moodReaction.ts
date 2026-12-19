import type { ChatMessage } from '../types';

export interface MoodReactionOption {
  emoji: string;
  label: string;
  companionMood: 'affectionate' | 'happy' | 'playful' | 'curious' | null;
  bondXp: number;
  feedbackText: string;
}

export const HEADER_MOOD_REACTIONS: readonly MoodReactionOption[] = [
  {
    emoji: '❤️',
    label: 'Loved',
    companionMood: 'affectionate',
    bondXp: 2,
    feedbackText: 'felt loved',
  },
  {
    emoji: '😊',
    label: 'Warm',
    companionMood: 'happy',
    bondXp: 1,
    feedbackText: 'felt warm',
  },
  {
    emoji: '😂',
    label: 'Amused',
    companionMood: 'playful',
    bondXp: 1,
    feedbackText: 'laughed',
  },
  {
    emoji: '🥹',
    label: 'Touched',
    companionMood: 'affectionate',
    bondXp: 2,
    feedbackText: 'felt touched',
  },
  {
    emoji: '😮',
    label: 'Surprised',
    companionMood: 'curious',
    bondXp: 1,
    feedbackText: 'felt surprised',
  },
  {
    emoji: '😔',
    label: 'Hurt',
    companionMood: null,
    bondXp: 0,
    feedbackText: 'felt a little hurt',
  },
] as const;

export function findLatestAiMessage(messages: readonly ChatMessage[]): ChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].sender === 'ai') {
      return messages[i];
    }
  }
  return null;
}

export interface HeaderMoodReactionOutcome {
  targetMessageId: string;
  nextEmoji: string | null;
  cleared: boolean;
  label: string | null;
  companionMood: MoodReactionOption['companionMood'];
  xpDelta: number;
}

export function resolveHeaderMoodReaction(params: {
  latestAiMessage: ChatMessage | null;
  selectedEmoji: string;
  alreadyRewardedMessageIds: ReadonlySet<string>;
}): HeaderMoodReactionOutcome | null {
  const { latestAiMessage, selectedEmoji, alreadyRewardedMessageIds } = params;
  if (!latestAiMessage) return null;

  const option = HEADER_MOOD_REACTIONS.find((m) => m.emoji === selectedEmoji);
  if (!option) return null;

  const isToggleOff = latestAiMessage.reactionUser === option.emoji;
  if (isToggleOff) {
    return {
      targetMessageId: latestAiMessage.id,
      nextEmoji: null,
      cleared: true,
      label: null,
      companionMood: null,
      xpDelta: 0,
    };
  }

  const canRewardXp = option.bondXp > 0 && !alreadyRewardedMessageIds.has(latestAiMessage.id);

  return {
    targetMessageId: latestAiMessage.id,
    nextEmoji: option.emoji,
    cleared: false,
    label: option.label,
    companionMood: option.companionMood,
    xpDelta: canRewardXp ? option.bondXp : 0,
  };
}
