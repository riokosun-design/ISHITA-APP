import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Check, Copy, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { GUEST_PREVIEW_MAX_MESSAGES } from '../engine/guestPreviewLimit';

interface GuestSignInModalProps {
  open: boolean;
  usedMessages: number;
  maxMessages?: number;
  personaName: string;
  userName: string;
  avatarUrl: string;
  authError: string | null;
  authErrorIsUnauthorizedDomain?: boolean;
  authErrorCopyText?: string | null;
  authErrorCopyLabel?: string | null;
  loading: boolean;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
}

export const GuestSignInModal: React.FC<GuestSignInModalProps> = ({
  open,
  usedMessages,
  maxMessages = GUEST_PREVIEW_MAX_MESSAGES,
  personaName,
  userName,
  avatarUrl,
  authError,
  authErrorIsUnauthorizedDomain = false,
  authErrorCopyText = null,
  authErrorCopyLabel = null,
  loading,
  onClose,
  onGoogleSignIn,
}) => {
  const [copiedHost, setCopiedHost] = useState(false);
  const currentHost =
    typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '';
  const effectiveCopyText =
    authErrorCopyText || (authErrorIsUnauthorizedDomain ? currentHost : '');
  const effectiveCopyLabel =
    authErrorCopyLabel || (effectiveCopyText ? `Copy ${effectiveCopyText}` : '');
  const safeUsed = Math.min(usedMessages, maxMessages);
  const reachedLimit = safeUsed >= maxMessages;
  const pct = Math.min(100, Math.round((safeUsed / Math.max(1, maxMessages)) * 100));

  const handleCopyHost = async () => {
    if (!effectiveCopyText || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(effectiveCopyText);
      setCopiedHost(true);
      window.setTimeout(() => setCopiedHost(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="guest-signin-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          data-testid="guest-signin-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-signin-title"
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 340, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[400px] rounded-3xl bg-white dark:bg-[#19191d] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="h-1.5 w-full bg-gradient-to-r from-purple-600 via-rose-500 to-amber-400" />

            <button
              type="button"
              onClick={onClose}
              aria-label="Close sign-in popup"
              data-testid="guest-signin-close"
              className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="p-6 pt-6 space-y-5">
              {/* Header Identity */}
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="relative">
                  <div className="w-16 h-16 rounded-2xl p-[2px] bg-gradient-to-tr from-purple-600 via-rose-500 to-amber-400 shadow-lg shadow-purple-600/20">
                    <img
                      src={avatarUrl}
                      alt={personaName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-[14px] object-cover"
                    />
                  </div>
                  <span className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-rose-500 text-white flex items-center justify-center ring-2 ring-white dark:ring-[#19191d] shadow">
                    <Lock className="w-3.5 h-3.5" />
                  </span>
                </div>

                <div>
                  <h2
                    id="guest-signin-title"
                    className="text-xl font-display font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
                  >
                    {reachedLimit
                      ? 'Preview limit reached'
                      : `Keep chatting with ${personaName}`}
                  </h2>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1.5 leading-relaxed">
                    {reachedLimit
                      ? `You've used all ${maxMessages} free preview messages, ${userName}. Sign in with Google to continue your chat and save memories.`
                      : `You've used ${safeUsed} of ${maxMessages} free preview messages. Sign in with Google to unlock full chatting and cloud sync.`}
                  </p>
                </div>
              </div>

              {/* Usage Progress Bar */}
              <div className="rounded-2xl bg-zinc-50 dark:bg-[#121216] border border-zinc-200/80 dark:border-zinc-800 px-4 py-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-rose-500" />
                    Instant Preview
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                    {safeUsed} / {maxMessages} messages
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                    className="h-full rounded-full bg-gradient-to-r from-purple-600 via-rose-500 to-amber-400"
                  />
                </div>
              </div>

              {/* Inline Error Banner (with copyable domain helper if unauthorized) */}
              {authError && (
                <div
                  role="alert"
                  data-testid="guest-signin-error"
                  className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-left space-y-2"
                >
                  <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                    <span>{authError}</span>
                  </div>
                  {effectiveCopyText && (
                    <button
                      type="button"
                      onClick={() => void handleCopyHost()}
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-800 dark:text-rose-200 transition-colors cursor-pointer"
                    >
                      {copiedHost ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedHost ? 'Copied!' : effectiveCopyLabel}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Actions */}
              <div className="space-y-2.5">
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  disabled={loading}
                  data-testid="guest-signin-google-btn"
                  onClick={() => void onGoogleSignIn()}
                  className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-92 disabled:opacity-60 flex items-center justify-center gap-2.5 shadow-md transition-opacity cursor-pointer"
                >
                  {loading ? (
                    <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
                      />
                    </svg>
                  )}
                  <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
                </motion.button>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {reachedLimit ? 'Read previous messages' : 'Maybe later'}
                </button>
              </div>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Secure Google Sign-In · Your chat history stays safe</span>
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
