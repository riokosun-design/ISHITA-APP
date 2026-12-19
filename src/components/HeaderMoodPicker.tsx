import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { SmilePlus, X } from 'lucide-react';
import { HEADER_MOOD_REACTIONS } from '../engine/moodReaction';
import type { ChatMessage } from '../types';

interface HeaderMoodPickerProps {
  personaName: string;
  latestAiMessage: ChatMessage | null;
  onSelectMoodEmoji: (emoji: string) => void;
}

export const HeaderMoodPicker: React.FC<HeaderMoodPickerProps> = ({
  personaName,
  latestAiMessage,
  onSelectMoodEmoji,
}) => {
  const [open, setOpen] = useState(false);
  const [burstEmoji, setBurstEmoji] = useState<{ emoji: string; key: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeEmoji = latestAiMessage?.reactionUser || null;
  const activeOption = activeEmoji
    ? HEADER_MOOD_REACTIONS.find((opt) => opt.emoji === activeEmoji) ?? null
    : null;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (ev: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const handlePick = (emoji: string) => {
    const isRemoving = activeEmoji === emoji;
    onSelectMoodEmoji(emoji);
    setOpen(false);
    if (!isRemoving) {
      const key = Date.now();
      setBurstEmoji({ emoji, key });
      window.setTimeout(() => {
        setBurstEmoji((prev) => (prev?.key === key ? null : prev));
      }, 850);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={!latestAiMessage}
        onClick={() => setOpen((v) => !v)}
        aria-label={
          activeOption
            ? `Your reaction to ${personaName}'s reply: ${activeOption.label}. Change mood reaction`
            : `React to ${personaName}'s latest reply`
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="header-mood-picker-btn"
        title={
          activeOption
            ? `Feeling ${activeOption.label} — tap to change`
            : `How did ${personaName}'s reply make you feel?`
        }
        className={`relative min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] px-1 sm:px-1.5 rounded-xl flex items-center justify-center gap-1 transition-colors active:scale-95 disabled:opacity-35 cursor-pointer ${
          open || activeEmoji
            ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
            : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
        }`}
      >
        {activeEmoji ? (
          <motion.span
            key={activeEmoji}
            initial={{ scale: 0.55, rotate: -10 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            data-testid="header-mood-active-emoji"
            className="text-[18px] leading-none select-none"
          >
            {activeEmoji}
          </motion.span>
        ) : (
          <SmilePlus className="w-[19px] h-[19px]" />
        )}
      </button>

      {/* Subtle Floating Emoji Confirmation Pop */}
      <AnimatePresence>
        {burstEmoji && (
          <motion.span
            key={burstEmoji.key}
            aria-hidden="true"
            initial={{ opacity: 0.95, y: 2, scale: 0.7 }}
            animate={{ opacity: 0, y: -26, scale: 1.25 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.72, ease: 'easeOut' }}
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 -top-1 text-lg select-none z-50"
          >
            {burstEmoji.emoji}
          </motion.span>
        )}
      </AnimatePresence>

      {/* Quick-Access Mood Reaction Popover */}
      <AnimatePresence>
        {open && latestAiMessage && (
          <motion.div
            role="dialog"
            aria-label={`React to ${personaName}'s latest reply`}
            data-testid="header-mood-popover"
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            className="fixed sm:absolute right-3 sm:right-0 top-[60px] sm:top-[calc(100%+8px)] z-50 w-[min(308px,calc(100vw-24px))] rounded-2xl bg-white dark:bg-[#1e1e22] border border-zinc-200 dark:border-zinc-700/90 shadow-xl shadow-black/15 dark:shadow-black/50 p-3 text-zinc-900 dark:text-zinc-100"
          >
            <div className="flex items-start justify-between gap-2 mb-2.5">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  How did {personaName}&apos;s reply feel?
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  “{latestAiMessage.text}”
                </p>
              </div>
              {activeEmoji && (
                <button
                  type="button"
                  onClick={() => handlePick(activeEmoji)}
                  aria-label="Clear mood reaction"
                  data-testid="header-mood-clear-btn"
                  className="shrink-0 h-6 px-2 rounded-lg text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {HEADER_MOOD_REACTIONS.map((item) => {
                const isSelected = activeEmoji === item.emoji;
                return (
                  <motion.button
                    key={item.emoji}
                    whileTap={{ scale: 0.93 }}
                    type="button"
                    data-testid={`header-mood-opt-${item.label.toLowerCase()}`}
                    aria-pressed={isSelected}
                    onClick={() => handlePick(item.emoji)}
                    className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl border text-center transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-rose-500/12 border-rose-500/50 text-rose-700 dark:text-rose-300'
                        : 'bg-zinc-50 dark:bg-[#26262b] border-zinc-200/70 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/90'
                    }`}
                  >
                    <span className="text-xl leading-none select-none">{item.emoji}</span>
                    <span className="text-[11px] font-medium leading-none">{item.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
