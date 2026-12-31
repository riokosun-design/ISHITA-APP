import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  CornerUpLeft,
  Flag,
  Lock,
  MoreHorizontal,
  PlayCircle,
  SmilePlus,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
} from 'lucide-react';
import { GIFT_CATALOG, REACTION_EMOJIS, TARA_AVATAR_URL } from '../data/catalog';
import {
  BURST_LIFETIME_MS,
  generateReactionParticles,
  pruneReactionBursts,
  shouldEmitReactionParticles,
  type ReactionBurst,
} from '../engine/reactionParticles';
import { ReactionParticleBurst } from './ReactionParticleBurst';
import { VoiceNotePlayer, type VoicePlaybackTelemetry } from './VoiceNotePlayer';
import type { ChatMessage } from '../types';

interface ChatMessageListProps {
  messages: ChatMessage[];
  personaName: string;
  userName: string;
  avatarUrl?: string;
  isTyping: boolean;
  onReactToMessage: (msgId: string, emoji: string) => void;
  onReplyToMessage: (msg: ChatMessage) => void;
  onCopyMessage?: (msg: ChatMessage) => void;
  onUnsendMessage: (msg: ChatMessage) => void;
  onDeleteForMe: (msg: ChatMessage) => void;
  onReportMessage: (msg: ChatMessage) => void;
  onOpenNotificationSettings?: () => void;
  onOpenPlans?: () => void;
  onOpenRewardedAds?: () => void;
  onPlayVoiceNote: (msg: ChatMessage) => void;
  playingMessageId: string | null;
  loadingVoiceMessageId?: string | null;
  getVoicePlaybackTelemetry?: () => VoicePlaybackTelemetry | null;
  ribbonRef?: React.RefObject<HTMLDivElement | null>;
  onOpenPhoto?: (url: string, title: string, subtitle?: string) => void;
  onUnlockPaidPhoto?: (msg: ChatMessage) => void;
}

const SWIPE_REPLY_THRESHOLD = 48;
const SWIPE_MAX_OFFSET = 72;
const LONG_PRESS_MS = 400;
const ACTION_GUARD_MS = 650;

function formatTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatDayLabel(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Yesterday';
  }
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function sameCalendarDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

interface GestureState {
  msgId: string;
  startX: number;
  startY: number;
  dx: number;
  swiping: boolean;
  crossedThreshold: boolean;
}

export const ChatMessageList: React.FC<ChatMessageListProps> = React.memo(
  ({
    messages,
    personaName,
    userName,
    avatarUrl,
    isTyping,
    onReactToMessage,
    onReplyToMessage,
    onCopyMessage,
    onUnsendMessage,
    onDeleteForMe,
    onReportMessage,
    onOpenNotificationSettings,
    onOpenPlans,
    onOpenRewardedAds,
    onPlayVoiceNote,
    playingMessageId,
    loadingVoiceMessageId,
    getVoicePlaybackTelemetry,
    ribbonRef,
    onOpenPhoto,
    onUnlockPaidPhoto,
  }) => {
    const effectiveAvatar = avatarUrl || TARA_AVATAR_URL;
    const containerRef = useRef<HTMLDivElement>(null);
    const bottomRef = useRef<HTMLDivElement>(null);
    const mountTimeRef = useRef<number>(Date.now());
    const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
    const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
    const [showScrollBottom, setShowScrollBottom] = useState(false);
    const [unreadBelow, setUnreadBelow] = useState(0);
    const [reactionBursts, setReactionBursts] = useState<ReactionBurst[]>([]);
    const [activeSwipe, setActiveSwipe] = useState<{ msgId: string; dx: number } | null>(null);

    const longPressTimerRef = useRef<number | null>(null);
    const gestureRef = useRef<GestureState | null>(null);
    const openedAtRef = useRef<number>(0);
    const prevCountRef = useRef(messages.length);
    const showScrollBottomRef = useRef(false);
    const prevReactionsRef = useRef<Map<string, string | null> | null>(null);
    const burstSeedCounterRef = useRef(1);
    const burstTimersRef = useRef<Set<number>>(new Set());

    // Close action sheet cleanly with Escape on desktop
    useEffect(() => {
      if (!activeActionMsgId) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setActiveActionMsgId(null);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeActionMsgId]);

    // Emit floating particle bursts whenever a reaction emoji pill is added or changed on Ishita's messages
    useEffect(() => {
      if (prevReactionsRef.current === null) {
        const initial = new Map<string, string | null>();
        for (const m of messages) {
          initial.set(m.id, m.reactionUser ?? null);
        }
        prevReactionsRef.current = initial;
        return;
      }

      const prevMap = prevReactionsRef.current;
      const now = Date.now();
      const addedBursts: ReactionBurst[] = [];

      for (const msg of messages) {
        if (!prevMap.has(msg.id)) continue;
        const prevEmoji = prevMap.get(msg.id) ?? null;
        const nextEmoji = msg.reactionUser ?? null;
        if (
          shouldEmitReactionParticles({
            sender: msg.sender,
            prevEmoji,
            nextEmoji,
          }) &&
          nextEmoji
        ) {
          const seq = burstSeedCounterRef.current++;
          const seed = (now & 0xffffff) + seq * 7919;
          addedBursts.push({
            id: `burst-${msg.id}-${now}-${seq}`,
            msgId: msg.id,
            emoji: nextEmoji,
            createdAt: now,
            particles: generateReactionParticles({ emoji: nextEmoji, seed }),
          });
        }
      }

      const nextMap = new Map<string, string | null>();
      for (const m of messages) {
        nextMap.set(m.id, m.reactionUser ?? null);
      }
      prevReactionsRef.current = nextMap;

      if (addedBursts.length > 0) {
        setReactionBursts((prev) => pruneReactionBursts([...prev, ...addedBursts], now));
        const timerId = window.setTimeout(() => {
          burstTimersRef.current.delete(timerId);
          setReactionBursts((prev) => pruneReactionBursts(prev, Date.now()));
        }, BURST_LIFETIME_MS + 60);
        burstTimersRef.current.add(timerId);
      }
    }, [messages]);

    useEffect(() => {
      const timers = burstTimersRef.current;
      return () => {
        for (const id of timers) {
          window.clearTimeout(id);
        }
        timers.clear();
      };
    }, []);

    // Zero-re-render passive scroll handler: updates scroll ribbon via DOM ref directly
    const handleScroll = () => {
      const el = containerRef.current;
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const distanceFromBottom = maxScroll - el.scrollTop;
      const away = distanceFromBottom > 140;

      if (ribbonRef?.current) {
        const ratio = maxScroll > 8 ? Math.min(1, Math.max(0.06, el.scrollTop / maxScroll)) : 1;
        ribbonRef.current.style.transform = `scaleX(${ratio})`;
      }

      if (away !== showScrollBottomRef.current) {
        showScrollBottomRef.current = away;
        setShowScrollBottom(away);
        if (!away) setUnreadBelow(0);
      }
    };

    // Always scroll smoothly to latest messages & guarantee the WhatsApp typing bubble is visible
    useEffect(() => {
      const el = containerRef.current;
      const added = messages.length - prevCountRef.current;
      prevCountRef.current = messages.length;

      if (!el) return;
      const distanceFromBottom = el.scrollHeight - el.clientHeight - el.scrollTop;
      const latestMsg = messages.length > 0 ? messages[messages.length - 1] : null;
      const latestIsUser = latestMsg?.sender === 'user';
      const latestHasGift = Boolean(latestMsg?.giftId);

      if (isTyping || latestIsUser || latestHasGift || distanceFromBottom < 260 || added <= 0) {
        requestAnimationFrame(() => {
          bottomRef.current?.scrollIntoView({ behavior: added > 0 || isTyping ? 'smooth' : 'auto' });
        });
        setUnreadBelow(0);
      } else if (added > 0) {
        setUnreadBelow((n) => n + added);
      }
    }, [messages, isTyping]);

    // Keep latest message visible directly above the composer when the soft keyboard opens
    useEffect(() => {
      if (typeof window === 'undefined') return;
      const timeouts: number[] = [];
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

      const scrollIfNearBottom = (force = false) => {
        const el = containerRef.current;
        if (!el) return;
        const distanceFromBottom = el.scrollHeight - el.clientHeight - el.scrollTop;
        if (force || distanceFromBottom < 360) {
          bottomRef.current?.scrollIntoView({ behavior, block: 'end' });
          setUnreadBelow(0);
        }
      };

      const handleComposerFocus = () => {
        timeouts.push(window.setTimeout(() => scrollIfNearBottom(false), 120));
        timeouts.push(window.setTimeout(() => scrollIfNearBottom(false), 320));
      };

      const handleViewportResize = () => {
        scrollIfNearBottom(false);
      };

      const vv = window.visualViewport;
      window.addEventListener('rimi:composer-focus', handleComposerFocus);
      window.addEventListener('resize', handleViewportResize, { passive: true });
      vv?.addEventListener('resize', handleViewportResize, { passive: true });

      return () => {
        timeouts.forEach((id) => window.clearTimeout(id));
        window.removeEventListener('rimi:composer-focus', handleComposerFocus);
        window.removeEventListener('resize', handleViewportResize);
        vv?.removeEventListener('resize', handleViewportResize);
      };
    }, []);

    const scrollToBottom = () => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      setUnreadBelow(0);
    };

    const cancelLongPress = () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };

    const openActionMenu = (msgId: string) => {
      openedAtRef.current = Date.now();
      setActiveActionMsgId(msgId);
    };

    const closeActionMenu = (respectGuard = false) => {
      if (respectGuard && Date.now() - openedAtRef.current < ACTION_GUARD_MS) return;
      setActiveActionMsgId(null);
    };

    const handleBubblePointerDown = (e: React.PointerEvent<HTMLDivElement>, msgId: string) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button')) return;

      cancelLongPress();
      gestureRef.current = {
        msgId,
        startX: e.clientX,
        startY: e.clientY,
        dx: 0,
        swiping: false,
        crossedThreshold: false,
      };

      longPressTimerRef.current = window.setTimeout(() => {
        if (!gestureRef.current || gestureRef.current.msgId !== msgId || gestureRef.current.swiping) {
          return;
        }
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(14);
        }
        openActionMenu(msgId);
        gestureRef.current = null;
      }, LONG_PRESS_MS);
    };

    const handleBubblePointerMove = (e: React.PointerEvent<HTMLDivElement>, msgId: string) => {
      const g = gestureRef.current;
      if (!g || g.msgId !== msgId) return;

      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;

      if (!g.swiping) {
        // Slightly higher jitter tolerance so natural thumb tremor on Android never cancels long-press
        if (Math.abs(dy) > 16 && Math.abs(dy) >= Math.abs(dx)) {
          cancelLongPress();
          gestureRef.current = null;
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          g.swiping = true;
          cancelLongPress();
          if (activeActionMsgId) setActiveActionMsgId(null);
        } else {
          return;
        }
      }

      const clampedDx = Math.max(-SWIPE_MAX_OFFSET, Math.min(SWIPE_MAX_OFFSET, dx));
      g.dx = clampedDx;
      const crossed = Math.abs(clampedDx) >= SWIPE_REPLY_THRESHOLD;
      if (crossed && !g.crossedThreshold) {
        g.crossedThreshold = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10);
        }
      } else if (!crossed && g.crossedThreshold) {
        g.crossedThreshold = false;
      }

      setActiveSwipe({ msgId, dx: clampedDx });
    };

    const finishBubbleGesture = (msg: ChatMessage) => {
      cancelLongPress();
      const g = gestureRef.current;
      gestureRef.current = null;
      if (g && g.msgId === msg.id && g.swiping && Math.abs(g.dx) >= SWIPE_REPLY_THRESHOLD) {
        onReplyToMessage(msg);
      }
      setActiveSwipe((prev) => (prev?.msgId === msg.id ? null : prev));
    };

    const handleCopy = async (msg: ChatMessage) => {
      try {
        await navigator.clipboard?.writeText(msg.text);
      } catch {
        // Fallback copy when clipboard API isn't granted
        try {
          const ta = document.createElement('textarea');
          ta.value = msg.text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        } catch {
          // ignore
        }
      }
      setCopiedMsgId(msg.id);
      window.setTimeout(() => setCopiedMsgId((prev) => (prev === msg.id ? null : prev)), 1400);
      onCopyMessage?.(msg);
      setActiveActionMsgId(null);
    };

    return (
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={containerRef}
          onScroll={handleScroll}
          data-testid="message-feed"
          className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-6 pt-3 pb-5"
          onClick={() => {
            closeActionMenu(true);
          }}
        >
          <div className="max-w-3xl mx-auto flex flex-col">
            {messages.map((msg, idx) => {
              const isUser = msg.sender === 'user';
              const prev = idx > 0 ? messages[idx - 1] : null;
              const next = idx < messages.length - 1 ? messages[idx + 1] : null;

              const showDateSep = !prev || !sameCalendarDay(prev.createdAt, msg.createdAt);
              const isFirstInGroup = showDateSep || !prev || prev.sender !== msg.sender;
              const isLastInGroup =
                !next || next.sender !== msg.sender || !sameCalendarDay(msg.createdAt, next.createdAt);
              const gift = msg.giftId ? GIFT_CATALOG.find((g) => g.id === msg.giftId) : null;
              const reactions = [msg.reactionUser, msg.reactionAi].filter(Boolean) as string[];
              const msgBursts = reactionBursts.filter((b) => b.msgId === msg.id);
              const actionsOpen = activeActionMsgId === msg.id;
              const isPlaying = playingMessageId === msg.id;
              const isFreshMsg = msg.createdAt > mountTimeRef.current;

              const swipeDx = activeSwipe?.msgId === msg.id ? activeSwipe.dx : 0;
              const swipeProgress = Math.min(1, Math.abs(swipeDx) / SWIPE_REPLY_THRESHOLD);
              const swipeReady = Math.abs(swipeDx) >= SWIPE_REPLY_THRESHOLD;

              return (
                <React.Fragment key={msg.id}>
                  {/* Centered WhatsApp-style Date Divider */}
                  {showDateSep && (
                    <div className="flex justify-center my-3 select-none">
                      <span className="px-3 py-1 rounded-lg bg-zinc-200/80 dark:bg-[#1a1a1c]/90 text-[11px] font-medium text-zinc-600 dark:text-zinc-400 tracking-tight">
                        {formatDayLabel(msg.createdAt)}
                      </span>
                    </div>
                  )}

                  <div
                    data-testid={`msg-${msg.sender}`}
                    data-status={msg.status}
                    className={`group relative flex flex-col w-full touch-pan-y select-none [-webkit-touch-callout:none] [-webkit-user-select:none] ${
                      isUser ? 'items-end' : 'items-start'
                    } ${isFirstInGroup ? 'mt-3 first:mt-0' : 'mt-1'} ${
                      reactions.length > 0 ? 'mb-2.5' : ''
                    } ${isFreshMsg ? 'bubble-enter' : ''}`}
                    onPointerDown={(e) => handleBubblePointerDown(e, msg.id)}
                    onPointerMove={(e) => handleBubblePointerMove(e, msg.id)}
                    onPointerUp={() => finishBubbleGesture(msg)}
                    onPointerCancel={() => finishBubbleGesture(msg)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      cancelLongPress();
                      // Android WebView fires contextmenu ~80ms after the 400ms long-press timer;
                      // NEVER toggle the menu closed during that duplicate event!
                      if (Date.now() - openedAtRef.current < ACTION_GUARD_MS) {
                        return;
                      }
                      openActionMenu(msg.id);
                    }}
                  >
                    {/* WhatsApp Swipe-to-Reply Floating Indicator */}
                    {swipeDx !== 0 && (
                      <div
                        aria-hidden="true"
                        style={{
                          opacity: swipeProgress,
                          transform: `translateY(-50%) scale(${0.65 + swipeProgress * 0.4})`,
                        }}
                        className={`absolute top-1/2 pointer-events-none z-10 w-8 h-8 rounded-full flex items-center justify-center transition-colors duration-150 ${
                          swipeDx > 0 ? 'left-1' : 'right-1'
                        } ${
                          swipeReady
                            ? 'bg-rose-600 text-white shadow-md'
                            : 'bg-zinc-200/90 dark:bg-zinc-800/90 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        <CornerUpLeft className="w-4 h-4" />
                      </div>
                    )}

                    {/* Full-width WhatsApp row (smoothly translates on horizontal swipe, springs back cleanly) */}
                    <div
                      style={{
                        transform: swipeDx !== 0 ? `translate3d(${swipeDx}px, 0, 0)` : 'translate3d(0, 0, 0)',
                        transition:
                          swipeDx !== 0
                            ? 'none'
                            : 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                      className={`relative flex items-start gap-2 max-w-[88%] sm:max-w-[78%] ${
                        isUser ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {/* Subtle AI Avatar on desktop only */}
                      {!isUser && (
                        <div className="w-7 pt-0.5 shrink-0 hidden sm:block">
                          {isFirstInGroup ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPhoto?.(effectiveAvatar, personaName, 'Profile Photo');
                              }}
                              aria-label={`View ${personaName}'s photo`}
                              className="rounded-full cursor-zoom-in block"
                            >
                              <img
                                src={effectiveAvatar}
                                alt={personaName}
                                referrerPolicy="no-referrer"
                                className="w-7 h-7 rounded-full object-cover border border-zinc-200 dark:border-zinc-700"
                              />
                            </button>
                          ) : null}
                        </div>
                      )}

                      <div className={`relative flex flex-col ${isUser ? 'items-end' : 'items-start'} min-w-0 max-w-full`}>
                        {/* Optional Gift Card */}
                        {gift && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenPhoto?.(gift.imageUrl, gift.name, `Gift · ₹${gift.priceInr}`);
                            }}
                            className={`mb-1 rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-700/80 bg-white dark:bg-[#262629] w-56 shadow-xs text-left cursor-zoom-in ${
                              isUser ? 'self-end' : 'self-start'
                            }`}
                          >
                            <img
                              src={gift.imageUrl}
                              alt={gift.name}
                              referrerPolicy="no-referrer"
                              onLoad={() => {
                                if (isFreshMsg) {
                                  bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
                                }
                              }}
                              className="w-full h-36 object-cover"
                            />
                            <div className="px-3 py-2">
                              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {gift.name}
                              </div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                ₹{gift.priceInr} · +{gift.bondXp} Bond XP
                              </div>
                            </div>
                          </button>
                        )}

                        {/* Optional Paid Photo Card (Locked frosted preview hides real URL until verified PayZapi unlock) */}
                        {msg.paidPhotoId && (
                          msg.paidPhotoUrl ? (
                            <button
                              type="button"
                              data-testid="unlocked-paid-photo-card"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenPhoto?.(
                                  msg.paidPhotoUrl!,
                                  msg.paidPhotoTitle || 'Special Photo',
                                  msg.paidPhotoCaption || 'Unlocked Photo',
                                );
                              }}
                              className="mb-1.5 rounded-2xl overflow-hidden border border-emerald-500/40 bg-white dark:bg-[#262629] w-60 shadow-sm text-left cursor-zoom-in self-start"
                            >
                              <div className="relative">
                                <img
                                  src={msg.paidPhotoUrl}
                                  alt={msg.paidPhotoTitle || 'Unlocked photo'}
                                  referrerPolicy="no-referrer"
                                  onLoad={() => {
                                    if (isFreshMsg) {
                                      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
                                    }
                                  }}
                                  className="w-full h-52 object-cover"
                                />
                                <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-emerald-600/90 text-white text-[10px] font-semibold flex items-center gap-1">
                                  <Unlock className="w-2.5 h-2.5" />
                                  Unlocked
                                </span>
                              </div>
                              <div className="px-3 py-2">
                                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                  {msg.paidPhotoTitle || 'Special Photo'}
                                </div>
                                {msg.paidPhotoCaption && (
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2 mt-0.5">
                                    {msg.paidPhotoCaption}
                                  </div>
                                )}
                              </div>
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid="locked-paid-photo-card"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUnlockPaidPhoto?.(msg);
                              }}
                              className="mb-1.5 rounded-2xl overflow-hidden border border-rose-500/35 bg-gradient-to-br from-[#2d1220] via-[#1c101b] to-[#141016] w-60 shadow-md text-left cursor-pointer self-start group transition-transform active:scale-[0.98]"
                            >
                              <div className="relative h-48 flex flex-col items-center justify-center px-4 text-center overflow-hidden">
                                <div
                                  aria-hidden="true"
                                  className="absolute -top-10 -left-10 w-36 h-36 rounded-full bg-rose-500/25 blur-2xl pointer-events-none"
                                />
                                <div
                                  aria-hidden="true"
                                  className="absolute -bottom-10 -right-10 w-36 h-36 rounded-full bg-amber-400/20 blur-2xl pointer-events-none"
                                />
                                <div className="relative w-12 h-12 rounded-2xl bg-white/10 border border-white/20 backdrop-blur-md flex items-center justify-center mb-2.5 group-hover:scale-105 transition-transform">
                                  <Lock className="w-5 h-5 text-rose-200" />
                                </div>
                                <div className="relative text-sm font-semibold text-white truncate max-w-full">
                                  {msg.paidPhotoTitle || 'Special Photo'}
                                </div>
                                <div className="relative text-[11px] text-rose-100/75 mt-0.5">
                                  Private gallery photo
                                </div>
                                <div className="relative mt-3 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5">
                                  <Sparkles className="w-3 h-3" />
                                  Unlock · ₹{msg.paidPhotoPriceInr ?? 25}
                                </div>
                              </div>
                            </button>
                          )
                        )}

                        {/* WhatsApp-Exact Bubble (normal tap does NOT open popup; long-press / right-click / swipe only) */}
                        <div
                          data-testid="msg-bubble"
                          className={`relative w-fit max-w-full px-3 py-[7px] text-[15px] leading-[1.38] break-words shadow-2xs select-none transition-transform duration-150 active:scale-[0.988] ${
                            isUser
                              ? `bg-[#881337] dark:bg-[#7a1634] text-white ${
                                  isFirstInGroup
                                    ? 'rounded-2xl rounded-tr-[4px]'
                                    : isLastInGroup
                                      ? 'rounded-2xl rounded-br-2xl'
                                      : 'rounded-2xl'
                                }`
                              : `bg-zinc-100 dark:bg-[#262629] text-zinc-900 dark:text-zinc-100 ${
                                  isFirstInGroup
                                    ? 'rounded-2xl rounded-tl-[4px]'
                                    : isLastInGroup
                                      ? 'rounded-2xl rounded-bl-2xl'
                                      : 'rounded-2xl'
                                }`
                          }`}
                        >
                          {/* Subtle WhatsApp-style Bubble Tail */}
                          {isFirstInGroup && isUser && (
                            <svg
                              viewBox="0 0 8 13"
                              width="8"
                              height="13"
                              aria-hidden="true"
                              className="absolute top-0 -right-[6px] text-[#881337] dark:text-[#7a1634] fill-current pointer-events-none"
                            >
                              <path d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z" />
                            </svg>
                          )}
                          {isFirstInGroup && !isUser && (
                            <svg
                              viewBox="0 0 8 13"
                              width="8"
                              height="13"
                              aria-hidden="true"
                              className="absolute top-0 -left-[6px] text-zinc-100 dark:text-[#262629] fill-current pointer-events-none"
                            >
                              <path d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z" />
                            </svg>
                          )}

                          {/* Desktop-Only Floating Hover Actions positioned OUTSIDE the bubble */}
                          <div
                            className={`hidden sm:flex items-center gap-0.5 absolute top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity z-10 ${
                              isUser ? 'right-full pr-1.5' : 'left-full pl-1.5'
                            }`}
                          >
                            <button
                              type="button"
                              aria-label={`Reply to ${isUser ? userName : personaName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onReplyToMessage(msg);
                              }}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <CornerUpLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Copy ${isUser ? 'your' : personaName + "'s"} message`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopy(msg);
                              }}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`More actions for ${isUser ? 'your' : personaName + "'s"} message`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (actionsOpen) closeActionMenu(false);
                                else openActionMenu(msg.id);
                              }}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              aria-label="React to message"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (actionsOpen) closeActionMenu(false);
                                else openActionMenu(msg.id);
                              }}
                              className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <SmilePlus className="w-3.5 h-3.5" />
                            </button>
                            {!isUser && (
                              <button
                                type="button"
                                aria-label="Report message"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onReportMessage(msg);
                                }}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-rose-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Optional Quoted Reply Preview Block */}
                          {msg.replyToText && (
                            <div
                              className={`mb-1.5 rounded-lg px-2.5 py-1.5 text-xs border-l-2 ${
                                isUser
                                  ? 'bg-black/20 border-rose-300 text-rose-100/90'
                                  : 'bg-black/5 dark:bg-black/25 border-rose-500 text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              <div
                                className={`font-semibold text-[11px] leading-tight mb-0.5 ${
                                  isUser ? 'text-rose-200' : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {msg.replyToSender === 'user' ? 'You' : personaName}
                              </div>
                              <div className="line-clamp-2 opacity-90">{msg.replyToText}</div>
                            </div>
                          )}

                          {/* Message Body + Inline Bottom-Right Timestamp */}
                          {msg.isVoiceNote ? (
                            <VoiceNotePlayer
                              messageId={msg.id}
                              text={msg.text}
                              durationSec={msg.audioDurationSec}
                              isUser={isUser}
                              isPlaying={isPlaying}
                              isLoading={loadingVoiceMessageId === msg.id}
                              timestamp={formatTime(msg.createdAt)}
                              status={msg.status}
                              onTogglePlay={() => onPlayVoiceNote(msg)}
                              getPlaybackTelemetry={isPlaying ? getVoicePlaybackTelemetry : undefined}
                            />
                          ) : (
                            <>
                              <span className="whitespace-pre-wrap break-words">
                                {msg.text}
                                <span
                                  aria-hidden="true"
                                  className={`inline-block align-bottom h-[12px] select-none ${
                                    isUser ? 'w-[60px]' : 'w-[42px]'
                                  }`}
                                />
                              </span>
                              <span
                                className={`absolute right-2.5 bottom-[5px] inline-flex items-center gap-1 text-[10.5px] leading-none font-mono tabular-nums select-none ${
                                  isUser
                                    ? 'text-rose-200/85'
                                    : 'text-zinc-500 dark:text-zinc-400/90'
                                }`}
                              >
                                <span>{formatTime(msg.createdAt)}</span>
                                {isUser && (
                                  <span
                                    data-testid="msg-tick"
                                    data-tick-status={msg.status}
                                    aria-label={
                                      msg.status === 'seen'
                                        ? 'Seen'
                                        : msg.status === 'delivered'
                                          ? 'Delivered'
                                          : 'Sent'
                                    }
                                    title={
                                      msg.status === 'seen'
                                        ? 'Seen'
                                        : msg.status === 'delivered'
                                          ? 'Delivered'
                                          : 'Sent'
                                    }
                                    className="inline-flex items-center"
                                  >
                                    {msg.status === 'seen' ? (
                                      <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                                    ) : msg.status === 'delivered' ? (
                                      <CheckCheck className="w-3.5 h-3.5 text-rose-200/75" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5 text-rose-200/75" />
                                    )}
                                  </span>
                                )}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Emoji Reaction Pill tucked under bubble + Floating Particle Burst */}
                        {(reactions.length > 0 || msgBursts.length > 0) && (
                          <div
                            className={`relative -mt-2 z-20 ${
                              isUser ? 'self-end mr-2' : 'self-start ml-2'
                            }`}
                          >
                            <ReactionParticleBurst bursts={msgBursts} />
                            {reactions.length > 0 && (
                              <motion.button
                                key={`${msg.id}-pill-${reactions.join('')}`}
                                type="button"
                                initial={{ scale: 0.72, opacity: 0.6 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                                data-testid="msg-reaction-pill"
                                aria-label={`Reactions: ${reactions.join(' ')}. Tap to change reaction`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (actionsOpen) closeActionMenu(false);
                                  else openActionMenu(msg.id);
                                }}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-white dark:bg-[#1a1a1c] border border-zinc-200 dark:border-zinc-700 text-xs shadow-xs hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                              >
                                {reactions.map((emoji, rIdx) => (
                                  <span key={`${msg.id}-r-${rIdx}`}>{emoji}</span>
                                ))}
                              </motion.button>
                            )}
                          </div>
                        )}

                        {/* Optional Inline Plan Upgrade + Rewarded Ads Actions on Emotional Quota Reminder Bubbles */}
                        {msg.isQuotaReminder && !isUser && (onOpenPlans || onOpenRewardedAds) && (
                          <div className="mt-1.5 flex items-center flex-wrap gap-2">
                            {onOpenPlans && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenPlans();
                                }}
                                data-testid="quota-upgrade-cta"
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-xs active:scale-95 transition-transform cursor-pointer"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Upgrade Plan</span>
                              </button>
                            )}
                            {onOpenRewardedAds && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenRewardedAds();
                                }}
                                data-testid="quota-watch-ads-cta"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-200/90 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs font-semibold active:scale-95 transition-transform cursor-pointer"
                              >
                                <PlayCircle className="w-3.5 h-3.5 text-rose-500" />
                                <span>Watch Ads</span>
                              </button>
                            )}
                          </div>
                        )}

                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {/* WhatsApp-Style In-Chat Typing Bubble (synchronized with header status) */}
            {isTyping && (
              <div
                data-testid="typing-bubble"
                className="mt-3 flex items-end gap-2 bubble-enter"
                aria-live="polite"
                aria-label={`${personaName} is typing`}
              >
                <img
                  src={effectiveAvatar}
                  alt={personaName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover border border-zinc-200 dark:border-zinc-700 shrink-0 hidden sm:block"
                />
                <div className="relative rounded-2xl rounded-tl-[4px] bg-zinc-100 dark:bg-[#262629] px-4 py-3 flex items-center gap-1.5 shadow-2xs">
                  <svg
                    viewBox="0 0 8 13"
                    width="8"
                    height="13"
                    aria-hidden="true"
                    className="absolute top-0 -left-[6px] text-zinc-100 dark:text-[#262629] fill-current pointer-events-none"
                  >
                    <path d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z" />
                  </svg>
                  <span className="typing-dot w-2 h-2 rounded-full bg-rose-500 dark:bg-rose-400" />
                  <span className="typing-dot w-2 h-2 rounded-full bg-rose-500 dark:bg-rose-400" />
                  <span className="typing-dot w-2 h-2 rounded-full bg-rose-500 dark:bg-rose-400" />
                </div>
              </div>
            )}

            <div ref={bottomRef} className="h-2" />
          </div>
        </div>

        {/* Floating Scroll-to-Bottom Button */}
        <AnimatePresence>
          {showScrollBottom && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.78, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.78, y: 10 }}
              transition={{ type: 'spring', stiffness: 460, damping: 28 }}
              onClick={scrollToBottom}
              aria-label="Scroll to latest messages"
              className="absolute right-4 bottom-4 z-20 w-10 h-10 rounded-full bg-white dark:bg-[#262629] border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 shadow-md flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              <ChevronDown className="w-5 h-5" />
              {unreadBelow > 0 && (
                <span className="absolute -top-1.5 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                  {unreadBelow}
                </span>
              )}
            </motion.button>
          )}
        </AnimatePresence>
        {/* Fixed Non-Clipping Long-Press / Right-Click Action Overlay (WhatsApp-style) */}
        <AnimatePresence>
          {(() => {
            const actionMsg = activeActionMsgId
              ? messages.find((m) => m.id === activeActionMsgId) || null
              : null;
            if (!actionMsg) return null;
            const actionIsUser = actionMsg.sender === 'user';
            return (
              <motion.div
                key={`action-overlay-${actionMsg.id}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => closeActionMenu(true)}
                onContextMenu={(e) => e.preventDefault()}
                className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-end sm:justify-center p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] select-none [-webkit-touch-callout:none]"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.92, y: 18 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.92, y: 18 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                  onClick={(e) => e.stopPropagation()}
                  data-testid="msg-action-popup"
                  className="w-full max-w-[300px] flex flex-col items-center gap-2.5"
                >
                  {/* Selected Message Preview */}
                  <div
                    className={`w-full rounded-2xl px-3.5 py-2.5 text-[13px] leading-snug line-clamp-3 shadow-lg border ${
                      actionIsUser
                        ? 'bg-[#6b1530] border-rose-400/25 text-white'
                        : 'bg-[#262629] border-zinc-700/80 text-zinc-100'
                    }`}
                  >
                    {actionMsg.text}
                  </div>

                  {/* Emoji Quick-Reaction Strip */}
                  <div className="w-full flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-full bg-white dark:bg-[#1c1c1f] border border-zinc-200 dark:border-zinc-700/90 shadow-xl">
                    {REACTION_EMOJIS.map((emoji) => {
                      const activeReaction = actionMsg.reactionUser === emoji;
                      return (
                        <button
                          key={emoji}
                          type="button"
                          aria-label={`React ${emoji}`}
                          onClick={() => {
                            onReactToMessage(actionMsg.id, emoji);
                            setActiveActionMsgId(null);
                          }}
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-xl active:scale-90 transition-transform touch-manipulation cursor-pointer ${
                            activeReaction
                              ? 'bg-rose-500/20 ring-1 ring-rose-500/50 scale-110'
                              : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                  </div>

                  {/* Vertical Action Menu */}
                  <div className="w-full rounded-2xl overflow-hidden bg-white dark:bg-[#1c1c1f] border border-zinc-200 dark:border-zinc-700/90 shadow-2xl divide-y divide-zinc-100 dark:divide-zinc-800">
                    <button
                      type="button"
                      data-testid="msg-action-reply"
                      aria-label="Reply to message"
                      onClick={() => {
                        onReplyToMessage(actionMsg);
                        setActiveActionMsgId(null);
                      }}
                      className="w-full px-4 py-3 text-left text-[14px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 active:bg-zinc-200/80 dark:active:bg-zinc-700/80 flex items-center justify-between gap-3 touch-manipulation cursor-pointer"
                    >
                      <span>Reply</span>
                      <CornerUpLeft className="w-4 h-4 text-zinc-400" />
                    </button>

                    <button
                      type="button"
                      data-testid="msg-action-copy"
                      aria-label="Copy message"
                      onClick={() => void handleCopy(actionMsg)}
                      className="w-full px-4 py-3 text-left text-[14px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 active:bg-zinc-200/80 dark:active:bg-zinc-700/80 flex items-center justify-between gap-3 touch-manipulation cursor-pointer"
                    >
                      <span>{copiedMsgId === actionMsg.id ? 'Copied!' : 'Copy'}</span>
                      <Copy className="w-4 h-4 text-zinc-400" />
                    </button>

                    {actionIsUser && (
                      <button
                        type="button"
                        data-testid="msg-action-unsend"
                        aria-label="Unsend message"
                        onClick={() => {
                          setActiveActionMsgId(null);
                          onUnsendMessage(actionMsg);
                        }}
                        className="w-full px-4 py-3 text-left text-[14px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 active:bg-rose-100 dark:active:bg-rose-500/20 flex items-center justify-between gap-3 touch-manipulation cursor-pointer"
                      >
                        <span>Unsend</span>
                        <Undo2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="msg-action-delete-for-me"
                      aria-label="Delete message for you"
                      onClick={() => {
                        setActiveActionMsgId(null);
                        onDeleteForMe(actionMsg);
                      }}
                      className="w-full px-4 py-3 text-left text-[14px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 active:bg-zinc-200/80 dark:active:bg-zinc-700/80 flex items-center justify-between gap-3 touch-manipulation cursor-pointer"
                    >
                      <span>Delete for you</span>
                      <Trash2 className="w-4 h-4 text-zinc-400" />
                    </button>

                    {onOpenNotificationSettings && (
                      <button
                        type="button"
                        data-testid="msg-action-notifications"
                        aria-label="Notification settings"
                        onClick={() => {
                          setActiveActionMsgId(null);
                          onOpenNotificationSettings();
                        }}
                        className="w-full px-4 py-3 text-left text-[14px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 active:bg-zinc-200/80 dark:active:bg-zinc-700/80 flex items-center justify-between gap-3 touch-manipulation cursor-pointer"
                      >
                        <span>Notifications</span>
                        <Bell className="w-4 h-4 text-zinc-400" />
                      </button>
                    )}

                    {!actionIsUser && (
                      <button
                        type="button"
                        aria-label="Report message"
                        onClick={() => {
                          setActiveActionMsgId(null);
                          onReportMessage(actionMsg);
                        }}
                        className="w-full px-4 py-3 text-left text-[14px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 active:bg-zinc-200/80 dark:active:bg-zinc-700/80 flex items-center justify-between gap-3 touch-manipulation cursor-pointer"
                      >
                        <span>Report</span>
                        <Flag className="w-4 h-4 text-zinc-400" />
                      </button>
                    )}
                  </div>
                </motion.div>
              </motion.div>
            );
          })()}
        </AnimatePresence>
      </div>
    );
  },
);
