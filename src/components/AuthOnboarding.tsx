import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Globe,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { LANGUAGE_OPTIONS, TARA_AVATAR_URL } from '../data/catalog';
import { computeAgeYears, isAge18Plus } from '../engine/companionLogic';
import type { LanguagePref } from '../types';

interface AuthOnboardingProps {
  avatarUrl?: string;
  onGoogleSignIn: (opts: { name: string; dob: string; language: LanguagePref }) => Promise<void>;
  onGuestContinue: (opts: { name: string; dob: string; language: LanguagePref }) => void;
  authError: string | null;
  authErrorIsUnauthorizedDomain?: boolean;
  authErrorCopyText?: string | null;
  authErrorCopyLabel?: string | null;
  loading: boolean;
}

type OnboardingStep = 1 | 2 | 3 | 4;

const TOTAL_STEPS = 4;

function getLanguagePreviewLine(lang: LanguagePref, name: string): string {
  const n = name.trim() || 'yaar';
  switch (lang) {
    case 'bengali':
      return `হাই ${n}! আজকের দিনটা কেমন কাটছে তোমার? ✨`;
    case 'hindi':
      return `हे ${n}! चाय पी ली या अभी भी बिज़ी हो? ✨`;
    case 'english':
      return `Hey ${n}! Just made coffee — how's your day going? ✨`;
    case 'hinglish':
    default:
      return `Hey ${n}! Chai pi liya ya abhi bhi busy ho? ✨`;
  }
}

const slideVariants = {
  enter: (direction: number) => ({
    x: direction >= 0 ? 44 : -44,
    opacity: 0,
    scale: 0.98,
  }),
  center: {
    x: 0,
    opacity: 1,
    scale: 1,
  },
  exit: (direction: number) => ({
    x: direction >= 0 ? -44 : 44,
    opacity: 0,
    scale: 0.98,
  }),
};

export const AuthOnboarding: React.FC<AuthOnboardingProps> = ({
  avatarUrl,
  onGoogleSignIn,
  onGuestContinue,
  authError,
  authErrorIsUnauthorizedDomain = false,
  authErrorCopyText = null,
  authErrorCopyLabel = null,
  loading,
}) => {
  const effectiveAvatar = avatarUrl || TARA_AVATAR_URL;
  const [step, setStep] = useState<OnboardingStep>(1);
  const [direction, setDirection] = useState<number>(1);
  const [name, setName] = useState('');
  const [dob, setDob] = useState('2000-08-15');
  const [language, setLanguage] = useState<LanguagePref>('hinglish');
  const [ageConfirmed, setAgeConfirmed] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [copiedHost, setCopiedHost] = useState(false);
  const currentHost =
    typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '';
  const effectiveCopyText =
    authErrorCopyText || (authErrorIsUnauthorizedDomain ? currentHost : '');
  const effectiveCopyLabel =
    authErrorCopyLabel || (effectiveCopyText ? `Copy ${effectiveCopyText}` : '');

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

  const computedAge = useMemo(() => computeAgeYears(dob), [dob]);
  const isAdult = useMemo(() => isAge18Plus(dob), [dob]);
  const trimmedName = name.trim();
  const displayName = trimmedName || 'Friend';

  const goToStep = (next: OnboardingStep) => {
    setDirection(next > step ? 1 : -1);
    setValidationError(null);
    setStep(next);
  };

  const handleNextFromStep1 = () => {
    if (!trimmedName) {
      setValidationError('Please enter your name so Rimi knows what to call you.');
      return;
    }
    goToStep(2);
  };

  const handleNextFromStep2 = () => {
    if (!isAdult) {
      setValidationError('You must be 18 or older to join Rimi AI.');
      return;
    }
    if (!ageConfirmed) {
      setValidationError('Please confirm that you are 18+ to continue.');
      return;
    }
    goToStep(3);
  };

  const handleNextFromStep3 = () => {
    goToStep(4);
  };

  const handleGoogle = async () => {
    if (!trimmedName || !isAdult || !ageConfirmed) return;
    await onGoogleSignIn({ name: trimmedName, dob, language });
  };

  const handleGuest = () => {
    if (!trimmedName || !isAdult || !ageConfirmed) return;
    onGuestContinue({ name: trimmedName, dob, language });
  };

  const selectedLangObj = LANGUAGE_OPTIONS.find((l) => l.id === language) ?? LANGUAGE_OPTIONS[0];

  return (
    <main
      data-testid="onboarding-flow"
      data-step={step}
      className="relative min-h-[100dvh] w-full overflow-hidden bg-zinc-50 dark:bg-[#111113] text-zinc-900 dark:text-zinc-100 flex flex-col items-center justify-center px-4 pt-[calc(1.5rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:p-8"
    >
      {/* Dynamic Multi-Layer GPU Ambient Background */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          style={{
            transform: `translate3d(${(step - 1) * 18}px, 0, 0)`,
          }}
          className="absolute inset-0 transition-transform duration-700 ease-out"
        >
          <div className="onboarding-aurora-a absolute -top-28 -left-24 w-[420px] h-[420px] sm:w-[560px] sm:h-[560px] rounded-full bg-[radial-gradient(circle,rgba(244,63,94,0.22)_0%,rgba(236,72,153,0.08)_45%,transparent_72%)]" />
          <div className="onboarding-aurora-b absolute -bottom-32 -right-24 w-[420px] h-[420px] sm:w-[580px] sm:h-[580px] rounded-full bg-[radial-gradient(circle,rgba(251,191,36,0.18)_0%,rgba(244,63,94,0.08)_45%,transparent_72%)]" />
        </div>

        {/* Floating luminous bokeh dots */}
        <span
          className="onboarding-float absolute top-[18%] left-[12%] w-2.5 h-2.5 rounded-full bg-rose-400/50 dark:bg-rose-400/40"
          style={{ animationDelay: '0s' }}
        />
        <span
          className="onboarding-float absolute top-[26%] right-[16%] w-2 h-2 rounded-full bg-amber-400/60 dark:bg-amber-300/40"
          style={{ animationDelay: '1.4s' }}
        />
        <span
          className="onboarding-float absolute bottom-[22%] left-[20%] w-3 h-3 rounded-full bg-pink-400/40 dark:bg-rose-500/35"
          style={{ animationDelay: '2.6s' }}
        />
        <span
          className="onboarding-float absolute bottom-[28%] right-[12%] w-2 h-2 rounded-full bg-rose-500/45 dark:bg-amber-400/35"
          style={{ animationDelay: '0.8s' }}
        />
      </div>

      {/* Main Centered Stage Card */}
      <div className="relative z-10 w-full max-w-[460px]">
        {/* Top Brand + Animated Step Progress */}
        <div className="mb-5 px-1">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="relative">
                <img
                  src="/remi-logo.png"
                  alt="Rimi AI"
                  className="w-9 h-9 rounded-xl object-cover ring-1 ring-purple-500/45 shadow-sm"
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-zinc-50 dark:ring-[#111113]" />
              </div>
              <div>
                <span className="font-display font-semibold tracking-tight text-sm text-zinc-900 dark:text-zinc-100 block leading-none">
                  Rimi AI
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Step {step} of {TOTAL_STEPS}
                </span>
              </div>
            </div>

            {step > 1 && (
              <button
                type="button"
                data-testid="onboarding-back"
                onClick={() => goToStep((step - 1) as OnboardingStep)}
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 px-2.5 py-1.5 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}
          </div>

          {/* Fluid Animated Progress Track */}
          <div className="h-1.5 w-full rounded-full bg-zinc-200/90 dark:bg-zinc-800/90 overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-rose-600 via-rose-500 to-amber-400"
              initial={false}
              animate={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
              transition={{ type: 'spring', stiffness: 260, damping: 28 }}
            />
          </div>
        </div>

        {/* Dedicated Step Card Surface */}
        <div className="relative rounded-3xl bg-white dark:bg-[#1b1b1f] border border-zinc-200/80 dark:border-zinc-800/90 shadow-xl shadow-rose-950/5 dark:shadow-black/40 overflow-hidden gpu-layer">
          <div className="p-6 sm:p-8 min-h-[420px] flex flex-col justify-between">
            <AnimatePresence mode="wait" custom={direction}>
              {/* STEP 1: NAME */}
              {step === 1 && (
                <motion.section
                  key="step-1"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                  className="flex-1 flex flex-col justify-between gap-6"
                >
                  <div className="space-y-5">
                    {/* Breathing Portrait + Live Welcome Bubble */}
                    <div className="flex flex-col items-center text-center pt-1">
                      <div className="relative mb-4">
                        <span
                          aria-hidden="true"
                          className="loader-ripple absolute -inset-2 rounded-full border border-rose-500/40"
                        />
                        <div className="animate-orb-breathe relative w-20 h-20 rounded-full p-[2.5px] bg-gradient-to-tr from-rose-600 via-rose-400 to-amber-400 shadow-lg shadow-rose-500/20">
                          {!imgFailed ? (
                            <img
                              src={effectiveAvatar}
                              alt="Rimi"
                              referrerPolicy="no-referrer"
                              onError={() => setImgFailed(true)}
                              className="w-full h-full rounded-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full rounded-full bg-zinc-900 text-white flex items-center justify-center text-2xl font-display font-semibold">
                              R
                            </div>
                          )}
                        </div>
                      </div>

                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.12 }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl rounded-tl-sm bg-zinc-100 dark:bg-[#26262b] text-xs text-zinc-700 dark:text-zinc-200 border border-zinc-200/70 dark:border-zinc-700/60"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span>Hey! I&apos;m Rimi — what should I call you?</span>
                      </motion.div>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="onboarding-name"
                        className="flex items-center gap-1.5 text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100"
                      >
                        <UserRound className="w-4 h-4 text-rose-500" />
                        Your name
                      </label>
                      <input
                        id="onboarding-name"
                        data-testid="onboarding-name-input"
                        type="text"
                        autoFocus
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (validationError) setValidationError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleNextFromStep1();
                          }
                        }}
                        maxLength={50}
                        placeholder="e.g. Aarav, Riya, Kabir"
                        className="w-full h-13 px-4 rounded-2xl bg-zinc-50 dark:bg-[#131316] border border-zinc-200 dark:border-zinc-700/90 text-base font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-rose-500/35 focus:border-rose-500 transition-all"
                      />
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Just your first name is enough — no username needed.
                      </p>
                    </div>

                    {validationError && (
                      <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                        {validationError}
                      </p>
                    )}
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    data-testid="onboarding-next-1"
                    onClick={handleNextFromStep1}
                    className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-gradient-to-r from-rose-600 to-rose-500 text-white text-sm font-semibold shadow-md shadow-rose-600/20 hover:brightness-105 flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </motion.section>
              )}

              {/* STEP 2: AGE / BIRTHDAY */}
              {step === 2 && (
                <motion.section
                  key="step-2"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                  className="flex-1 flex flex-col justify-between gap-6"
                >
                  <div className="space-y-5">
                    <div>
                      <div className="w-11 h-11 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-3.5">
                        <Calendar className="w-5 h-5" />
                      </div>
                      <h1 className="text-2xl font-display font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                        When&apos;s your birthday, {displayName}?
                      </h1>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                        Rimi AI is strictly for adults (18+). She&apos;ll also remember your birthday.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <label
                        htmlFor="onboarding-dob"
                        className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
                      >
                        Date of Birth
                      </label>
                      <input
                        id="onboarding-dob"
                        data-testid="onboarding-dob-input"
                        type="date"
                        value={dob}
                        onChange={(e) => {
                          setDob(e.target.value);
                          if (validationError) setValidationError(null);
                        }}
                        className="w-full h-13 px-4 rounded-2xl bg-zinc-50 dark:bg-[#131316] border border-zinc-200 dark:border-zinc-700/90 text-base font-mono tabular-nums text-zinc-900 dark:text-zinc-100 dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-rose-500/35 focus:border-rose-500 transition-all"
                      />

                      {/* Live Calculated Age Readout */}
                      {computedAge !== null && (
                        <motion.div
                          key={computedAge}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          className={`flex items-center justify-between px-4 py-2.5 rounded-2xl border text-xs font-medium ${
                            isAdult
                              ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          <span className="font-mono tabular-nums text-sm font-semibold">
                            {computedAge} years old
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {isAdult ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                18+ Eligible
                              </>
                            ) : (
                              'Must be 18+'
                            )}
                          </span>
                        </motion.div>
                      )}

                      <label className="flex items-start gap-2.5 pt-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ageConfirmed}
                          onChange={(e) => setAgeConfirmed(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 accent-rose-600"
                        />
                        <span className="leading-relaxed">
                          I confirm I am at least 18 years old and understand Rimi AI is an AI companion with built-in safety guardrails.
                        </span>
                      </label>
                    </div>

                    {validationError && (
                      <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                        {validationError}
                      </p>
                    )}
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    data-testid="onboarding-next-2"
                    onClick={handleNextFromStep2}
                    className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-gradient-to-r from-rose-600 to-rose-500 text-white text-sm font-semibold shadow-md shadow-rose-600/20 hover:brightness-105 flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </motion.section>
              )}

              {/* STEP 3: LANGUAGE VIBE */}
              {step === 3 && (
                <motion.section
                  key="step-3"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                  className="flex-1 flex flex-col justify-between gap-6"
                >
                  <div className="space-y-5">
                    <div>
                      <div className="w-11 h-11 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-3.5">
                        <Globe className="w-5 h-5" />
                      </div>
                      <h1 className="text-2xl font-display font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                        Pick your texting vibe
                      </h1>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                        Choose how Rimi naturally chats and talks on calls with you.
                      </p>
                    </div>

                    {/* Live Animated Language Preview Bubble */}
                    <div className="rounded-2xl bg-zinc-100/90 dark:bg-[#131316] border border-zinc-200/80 dark:border-zinc-800 p-3.5">
                      <div className="flex items-start gap-2.5">
                        <img
                          src={effectiveAvatar}
                          alt="Rimi"
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-full object-cover shrink-0 mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mb-0.5">
                            Rimi · {selectedLangObj.label}
                          </div>
                          <AnimatePresence mode="wait">
                            <motion.p
                              key={language}
                              initial={{ opacity: 0, y: 4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                              transition={{ duration: 0.16 }}
                              className="text-sm text-zinc-800 dark:text-zinc-100 leading-snug"
                            >
                              {getLanguagePreviewLine(language, displayName)}
                            </motion.p>
                          </AnimatePresence>
                        </div>
                      </div>
                    </div>

                    {/* 2x2 Tactile Language Cards */}
                    <div className="grid grid-cols-2 gap-2.5">
                      {LANGUAGE_OPTIONS.map((opt) => {
                        const active = language === opt.id;
                        return (
                          <motion.button
                            key={opt.id}
                            whileTap={{ scale: 0.97 }}
                            type="button"
                            data-testid={`onboarding-lang-${opt.id}`}
                            onClick={() => setLanguage(opt.id)}
                            className={`relative min-h-[68px] px-3.5 py-3 rounded-2xl text-left border transition-colors cursor-pointer ${
                              active
                                ? 'bg-rose-500/10 dark:bg-rose-500/15 border-rose-500 text-zinc-900 dark:text-white'
                                : 'bg-zinc-50 dark:bg-[#131316] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-sm font-semibold">{opt.label}</span>
                              {active && (
                                <span className="w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center">
                                  <Check className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                              {opt.native}
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    data-testid="onboarding-next-3"
                    onClick={handleNextFromStep3}
                    className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-gradient-to-r from-rose-600 to-rose-500 text-white text-sm font-semibold shadow-md shadow-rose-600/20 hover:brightness-105 flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <span>Almost there</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </motion.section>
              )}

              {/* STEP 4: LOGIN & ENTER */}
              {step === 4 && (
                <motion.section
                  key="step-4"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                  className="flex-1 flex flex-col justify-between gap-6"
                >
                  <div className="space-y-5 text-center pt-1">
                    <div className="relative mx-auto w-24 h-24">
                      <span
                        aria-hidden="true"
                        className="loader-orbit-cw absolute -inset-1.5 rounded-full border border-dashed border-rose-500/45"
                      />
                      <div className="animate-orb-breathe relative w-24 h-24 rounded-full p-[3px] bg-gradient-to-tr from-rose-600 via-pink-500 to-amber-400 shadow-lg shadow-rose-500/25">
                        {!imgFailed ? (
                          <img
                            src={effectiveAvatar}
                            alt="Rimi"
                            referrerPolicy="no-referrer"
                            onError={() => setImgFailed(true)}
                            className="w-full h-full rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full rounded-full bg-zinc-900 text-white flex items-center justify-center text-3xl font-display font-semibold">
                            R
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <h1 className="text-2xl font-display font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                        Rimi is ready for you, {displayName}
                      </h1>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
                        Sign in to sync your chats, memories, and bond level across devices.
                      </p>
                    </div>

                    {/* Compact Profile Summary Row */}
                    <div className="flex items-center justify-center flex-wrap gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                      <span className="px-3 py-1 rounded-xl bg-zinc-100 dark:bg-[#26262b] font-medium">
                        {displayName}
                      </span>
                      {computedAge !== null && (
                        <span className="px-3 py-1 rounded-xl bg-zinc-100 dark:bg-[#26262b] font-mono tabular-nums">
                          {computedAge} yrs
                        </span>
                      )}
                      <span className="px-3 py-1 rounded-xl bg-zinc-100 dark:bg-[#26262b] font-medium">
                        {selectedLangObj.label}
                      </span>
                    </div>

                    {authError && (
                      <div
                        role="alert"
                        data-testid="onboarding-auth-error"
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
                  </div>

                  <div className="space-y-2.5">
                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      disabled={loading}
                      data-testid="onboarding-google-btn"
                      onClick={handleGoogle}
                      className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-92 disabled:opacity-60 flex items-center justify-center gap-2.5 shadow-md transition-opacity cursor-pointer"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
                        />
                      </svg>
                      <span>{loading ? 'Signing in...' : 'Continue with Google'}</span>
                    </motion.button>

                    <motion.button
                      whileTap={{ scale: 0.98 }}
                      type="button"
                      disabled={loading}
                      data-testid="onboarding-guest-btn"
                      onClick={handleGuest}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl border border-zinc-200 dark:border-zinc-700/90 text-zinc-800 dark:text-zinc-200 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors cursor-pointer"
                    >
                      Start Instant Preview
                    </motion.button>

                    <p className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>Private conversations · Safe 18+ experience</span>
                    </p>
                  </div>
                </motion.section>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </main>
  );
};
