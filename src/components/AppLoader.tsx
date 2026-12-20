import React from 'react';
import { motion } from 'motion/react';
import { TARA_AVATAR_URL } from '../data/catalog';

interface AppLoaderProps {
  personaName?: string;
  avatarUrl?: string;
}

/**
 * Lightweight GPU-composited splash animation for ISHITA.
 * Respects persisted light/dark theme immediately and displays zero "Loading app" text.
 */
export const AppLoader: React.FC<AppLoaderProps> = ({ personaName = 'ISHITA', avatarUrl }) => {
  const effectiveAvatar = avatarUrl || TARA_AVATAR_URL;
  return (
    <motion.div
      data-testid="app-loader"
      role="status"
      aria-label={personaName}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: 'none' }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-zinc-50 dark:bg-[#141416] pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] select-none overflow-hidden"
    >
      {/* Center Orbital Emblem (pure CSS GPU transforms — zero main-thread lag) */}
      <div className="relative w-32 h-32 flex items-center justify-center">
        <span
          aria-hidden="true"
          className="loader-ripple absolute w-24 h-24 rounded-full border border-rose-500/45 dark:border-rose-400/40 pointer-events-none"
        />
        <span
          aria-hidden="true"
          style={{ animationDelay: '0.95s' }}
          className="loader-ripple absolute w-24 h-24 rounded-full border border-amber-400/35 pointer-events-none"
        />

        <svg
          aria-hidden="true"
          viewBox="0 0 128 128"
          className="loader-orbit-cw absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <linearGradient id="ishitaOrbitPrimary" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#e11d48" />
              <stop offset="55%" stopColor="#fb7185" />
              <stop offset="100%" stopColor="#fbbf24" stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle
            cx="64"
            cy="64"
            r="58"
            fill="none"
            stroke="url(#ishitaOrbitPrimary)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="150 220"
          />
        </svg>

        <svg
          aria-hidden="true"
          viewBox="0 0 128 128"
          className="loader-orbit-ccw absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] pointer-events-none"
        >
          <defs>
            <linearGradient id="ishitaOrbitSecondary" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#e11d48" stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle
            cx="64"
            cy="64"
            r="54"
            fill="none"
            stroke="url(#ishitaOrbitSecondary)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="95 245"
          />
        </svg>

        <div className="animate-orb-breathe relative w-20 h-20 rounded-full p-[2.5px] bg-gradient-to-tr from-rose-600 via-rose-400 to-amber-400 shadow-md">
          <img
            src={effectiveAvatar}
            alt={personaName}
            referrerPolicy="no-referrer"
            className="w-full h-full rounded-full object-cover bg-zinc-200 dark:bg-zinc-900"
          />
        </div>
      </div>

      {/* Lightweight CSS Wave Bars */}
      <div aria-hidden="true" className="mt-6 flex items-end justify-center gap-1.5 h-5">
        {[0, 0.12, 0.24, 0.36, 0.48].map((delay, i) => (
          <span
            key={i}
            style={{ animationDelay: `${delay}s` }}
            className="loader-wave-bar w-1 h-5 rounded-full bg-gradient-to-t from-rose-600 via-rose-400 to-amber-400 origin-bottom"
          />
        ))}
      </div>

      {/* Clean Brand Mark Only — Zero "Loading" text */}
      <span className="mt-3.5 text-sm font-display font-semibold tracking-[0.2em] text-zinc-900 dark:text-zinc-100">
        {personaName.toUpperCase()}
      </span>
    </motion.div>
  );
};
