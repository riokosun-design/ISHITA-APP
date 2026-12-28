import React from 'react';
import { motion } from 'motion/react';

interface AppLoaderProps {
  personaName?: string;
  avatarUrl?: string;
}

/**
 * Lightweight GPU-composited splash animation for Rimi AI.
 * Respects persisted light/dark theme immediately and displays zero "Loading app" text.
 */
export const AppLoader: React.FC<AppLoaderProps> = ({ personaName = 'Rimi AI' }) => {
  const brandLabel = personaName.trim().toLowerCase() === 'rimi' ? 'RIMI AI' : personaName.toUpperCase();
  return (
    <motion.div
      data-testid="app-loader"
      role="status"
      aria-label={personaName}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: 'none' }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-[#0b0314] pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] select-none overflow-hidden"
    >
      {/* Center Orbital Emblem (pure CSS GPU transforms — zero main-thread lag) */}
      <div className="relative w-36 h-36 flex items-center justify-center">
        <span
          aria-hidden="true"
          className="loader-ripple absolute w-28 h-28 rounded-3xl border border-purple-500/45 pointer-events-none"
        />
        <span
          aria-hidden="true"
          style={{ animationDelay: '0.95s' }}
          className="loader-ripple absolute w-28 h-28 rounded-3xl border border-fuchsia-400/35 pointer-events-none"
        />

        <svg
          aria-hidden="true"
          viewBox="0 0 128 128"
          className="loader-orbit-cw absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <linearGradient id="remiOrbitPrimary" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#a855f7" />
              <stop offset="55%" stopColor="#e879f9" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle
            cx="64"
            cy="64"
            r="60"
            fill="none"
            stroke="url(#remiOrbitPrimary)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray="160 220"
          />
        </svg>

        <svg
          aria-hidden="true"
          viewBox="0 0 128 128"
          className="loader-orbit-ccw absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] pointer-events-none"
        >
          <defs>
            <linearGradient id="remiOrbitSecondary" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#c084fc" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#7e22ce" stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle
            cx="64"
            cy="64"
            r="56"
            fill="none"
            stroke="url(#remiOrbitSecondary)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray="95 245"
          />
        </svg>

        <div className="animate-orb-breathe relative w-24 h-24 rounded-2xl overflow-hidden shadow-lg shadow-purple-900/50 ring-1 ring-purple-400/40 bg-[#0b0314]">
          <img
            src="/remi-logo.png"
            alt="Rimi AI"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {/* Lightweight CSS Wave Bars */}
      <div aria-hidden="true" className="mt-6 flex items-end justify-center gap-1.5 h-5">
        {[0, 0.12, 0.24, 0.36, 0.48].map((delay, i) => (
          <span
            key={i}
            style={{ animationDelay: `${delay}s` }}
            className="loader-wave-bar w-1 h-5 rounded-full bg-gradient-to-t from-purple-700 via-purple-400 to-fuchsia-300 origin-bottom"
          />
        ))}
      </div>

      {/* Clean Brand Mark Only — Zero "Loading" text */}
      <span className="mt-3.5 text-sm font-display font-semibold tracking-[0.22em] text-purple-100">
        {brandLabel}
      </span>
    </motion.div>
  );
};
