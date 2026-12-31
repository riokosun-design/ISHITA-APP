import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, Gift, Mic, Phone, Square, X } from 'lucide-react';
import type { ChatMessage } from '../types';

interface ChatComposerProps {
  onSendMessage: (text: string) => void;
  onSendVoiceNote: (audioBlob: Blob, durationSec: number) => Promise<void>;
  onOpenGifts: () => void;
  onStartVoiceCall: () => void;
  personaName: string;
  replyTarget: ChatMessage | null;
  onClearReply: () => void;
  chatLocked?: boolean;
  onOpenRewardedAds?: () => void;
  onOpenPlans?: () => void;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  onSendMessage,
  onSendVoiceNote,
  onOpenGifts,
  onStartVoiceCall,
  personaName,
  replyTarget,
  onClearReply,
  chatLocked = false,
  onOpenRewardedAds,
  onOpenPlans,
}) => {
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [sendPulseKey, setSendPulseKey] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startMsRef = useRef<number>(0);

  useEffect(() => {
    if (replyTarget) {
      inputRef.current?.focus();
    }
  }, [replyTarget]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  // Never block user from sending consecutive messages (supports 4-5 rapid messages in a row!)
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setSendPulseKey((k) => k + 1);
    onSendMessage(trimmed);
    setText('');
    inputRef.current?.focus();
  };

  const startRecording = async () => {
    setMicError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('Voice notes require microphone permission in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const duration = Math.max(1, Math.round((Date.now() - startMsRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          void onSendVoiceNote(blob, duration);
        }
      };
      startMsRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);
      recorder.start();
      mediaRecorderRef.current = recorder;
      timerRef.current = window.setInterval(() => {
        setRecordSec((s) => s + 1);
      }, 1000);
    } catch {
      setMicError('Microphone access was denied.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const hasText = text.trim().length > 0;

  return (
    <div className="shrink-0 px-3 sm:px-6 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-1 bg-white dark:bg-[#212121]">
      <div className="max-w-3xl mx-auto">
        {micError && (
          <p className="text-xs text-rose-500 mb-1.5 px-3" role="alert">
            {micError}
          </p>
        )}

        {/* Spring Quoted Reply Preview Bar */}
        <AnimatePresence>
          {replyTarget && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 480, damping: 28 }}
              className="mb-1.5 mx-1 px-3 py-2 rounded-2xl bg-zinc-100 dark:bg-[#2a2a2d] border-l-2 border-rose-500 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  Replying to {replyTarget.sender === 'user' ? 'yourself' : personaName}
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-300 truncate">
                  {replyTarget.text}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearReply}
                aria-label="Cancel reply"
                className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Locked Chat Limit Strip when remaining_daily_msgs == 0 */}
        {chatLocked ? (
          <div
            data-testid="chat-limit-lock-bar"
            className="rounded-2xl bg-zinc-100 dark:bg-[#2a2a2e] border border-zinc-200 dark:border-zinc-700/80 p-3 space-y-2"
          >
            <p className="text-xs text-center text-zinc-600 dark:text-zinc-300">
              আজকের ফ্রি চ্যাট লিমিট শেষ হয়েছে · {personaName} তোমার অপেক্ষায় আছে
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenRewardedAds && (
                <button
                  type="button"
                  data-testid="locked-watch-ads-btn"
                  onClick={onOpenRewardedAds}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                >
                  5টি অ্যাড দেখে +10 মেসেজ
                </button>
              )}
              {onOpenPlans && (
                <button
                  type="button"
                  data-testid="locked-upgrade-plan-btn"
                  onClick={onOpenPlans}
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  Weekly Pass / সাবস্ক্রিপশন
                </button>
              )}
            </div>
          </div>
        ) : (
        /* Tactile Spring Composer Bar */
        <motion.form
          onSubmit={handleSubmit}
          animate={sendPulseKey > 0 ? { scale: [1, 0.992, 1] } : undefined}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          key={`bar-${Math.floor(sendPulseKey / 1000)}`}
          className="flex items-center gap-1.5 rounded-full bg-zinc-100 dark:bg-[#2c2c30] border border-zinc-200/90 dark:border-zinc-700/70 px-1.5 py-1.5 focus-within:border-rose-500/60 dark:focus-within:border-rose-400/50 transition-colors shadow-2xs"
        >
          {/* Quick Gift Button */}
          <motion.button
            type="button"
            whileHover={{ scale: 1.07 }}
            whileTap={{ scale: 0.88 }}
            onClick={onOpenGifts}
            aria-label="Send a gift"
            className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-rose-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/60 transition-colors shrink-0 cursor-pointer"
          >
            <Gift className="w-[19px] h-[19px]" />
          </motion.button>

          {/* Text Input or Live Animated Waveform Recording Bar */}
          {recording ? (
            <div className="flex-1 flex items-center justify-between px-2 text-sm text-rose-600 dark:text-rose-400 font-medium">
              <div className="flex items-center gap-2">
                <div className="flex items-end gap-0.5 h-4">
                  {[0.5, 1, 0.7, 0.95, 0.6].map((h, i) => (
                    <motion.span
                      key={i}
                      animate={{ scaleY: [0.35, h, 0.4] }}
                      transition={{
                        repeat: Infinity,
                        duration: 0.65,
                        delay: i * 0.1,
                        ease: 'easeInOut',
                      }}
                      className="w-1 h-4 rounded-full bg-rose-500 origin-bottom"
                    />
                  ))}
                </div>
                <span className="text-xs sm:text-sm">Recording voice note...</span>
              </div>
              <span className="font-mono tabular-nums text-xs">
                0:{String(recordSec).padStart(2, '0')}
              </span>
            </div>
          ) : (
            <input
              ref={inputRef}
              type="text"
              enterKeyHint="send"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('rimi:composer-focus'));
                }
              }}
              maxLength={480}
              placeholder={`Message ${personaName}...`}
              aria-label={`Message ${personaName}`}
              className="flex-1 bg-transparent border-0 text-[15px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none px-1.5 min-w-0"
            />
          )}

          {/* Voice Note Mic Button (visible when empty or recording) */}
          {!hasText && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={recording ? stopRecording : startRecording}
              aria-label={recording ? 'Stop and send voice note' : 'Record voice note'}
              className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                recording
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/60'
              }`}
            >
              {recording ? (
                <Square className="w-4 h-4 fill-current" />
              ) : (
                <Mic className="w-[19px] h-[19px]" />
              )}
            </motion.button>
          )}

          {/* Dynamic Kinetic Morphing Send / Voice Call Button */}
          {!recording && (
            <AnimatePresence mode="popLayout" initial={false}>
              {hasText ? (
                <motion.button
                  key="send-btn"
                  type="submit"
                  initial={{ scale: 0.6, rotate: -45, opacity: 0 }}
                  animate={{ scale: 1, rotate: 0, opacity: 1 }}
                  exit={{ scale: 0.6, rotate: 45, opacity: 0 }}
                  whileHover={{ scale: 1.07 }}
                  whileTap={{ scale: 0.86, y: -2 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                  aria-label="Send message"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shrink-0 cursor-pointer shadow-xs"
                >
                  <motion.span
                    key={sendPulseKey}
                    initial={{ y: 5, opacity: 0.4 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 600, damping: 20 }}
                  >
                    <ArrowUp className="w-5 h-5 stroke-[2.4]" />
                  </motion.span>
                </motion.button>
              ) : (
                <motion.button
                  key="call-btn"
                  type="button"
                  initial={{ scale: 0.6, rotate: 35, opacity: 0 }}
                  animate={{ scale: 1, rotate: 0, opacity: 1 }}
                  exit={{ scale: 0.6, rotate: -35, opacity: 0 }}
                  whileHover={{ scale: 1.07 }}
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                  onClick={onStartVoiceCall}
                  aria-label="Start live voice call"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Phone className="w-4 h-4" />
                </motion.button>
              )}
            </AnimatePresence>
          )}
        </motion.form>
        )}
      </div>
    </div>
  );
};
