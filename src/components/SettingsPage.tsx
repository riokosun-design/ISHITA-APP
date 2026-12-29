import React, { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Bookmark,
  ChevronRight,
  FileText,
  Globe,
  MessageCircle,
  Moon,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
} from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../data/catalog';
import { isNativeAndroidApp } from '../lib/nativeAndroid';
import type { CompanionState, LanguagePref, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsPageProps {
  onBack: () => void;
  user: UserProfile;
  companion: CompanionState;
  memoryCount: number;
  onOpenMemories: () => void;
  onChangeLanguage: (lang: LanguagePref) => void;
  onToggleSpicyMode: () => void;
  onToggleTheme: () => void;
  autonomousMessagesEnabled?: boolean;
  onToggleAutonomousMessages?: () => void;
  pushSupported?: boolean;
  pushPermission?: NotificationPermission;
  pushSubscribed?: boolean;
  pushBusy?: boolean;
  onTogglePushNotifications?: () => Promise<void>;
  onOpenNotificationSettings?: () => Promise<void>;
  onSendTestNotification?: () => Promise<void>;
  onOpenSafetyGuide: () => void;
}

type SettingsSection = 'main' | 'privacy' | 'terms';

/**
 * Dedicated full-screen Settings Page (replaces the popup modal).
 * Houses Memories Vault, Language & Voice, Theme Appearance, 18+ Romantic Chats,
 * Privacy Policy, Terms & Conditions, and Safety Controls.
 */
export const SettingsPage: React.FC<SettingsPageProps> = ({
  onBack,
  user,
  companion,
  memoryCount,
  onOpenMemories,
  onChangeLanguage,
  onToggleSpicyMode,
  onToggleTheme,
  autonomousMessagesEnabled = true,
  onToggleAutonomousMessages,
  pushSupported = true,
  pushPermission = 'default',
  pushSubscribed = false,
  pushBusy = false,
  onTogglePushNotifications,
  onOpenNotificationSettings,
  onSendTestNotification,
  onOpenSafetyGuide,
}) => {
  const [section, setSection] = useState<SettingsSection>('main');
  const isNativeApk = isNativeAndroidApp();

  const handleBackClick = () => {
    if (section !== 'main') {
      setSection('main');
    } else {
      onBack();
    }
  };

  return (
    <div
      data-testid="settings-page"
      className="flex-1 flex flex-col min-w-0 h-full bg-zinc-50 dark:bg-[#1a1a1c] text-zinc-900 dark:text-zinc-100"
    >
      {/* Full-Page Top Navigation Header */}
      <header className="min-h-[3.5rem] h-[calc(3.5rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] shrink-0 px-3 sm:px-6 flex items-center gap-2 border-b border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#212121]">
        <button
          type="button"
          onClick={handleBackClick}
          aria-label={section === 'main' ? 'Back to chat' : 'Back to settings'}
          data-testid="settings-back-btn"
          className="min-h-[44px] min-w-[44px] -ml-1 rounded-xl flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-display font-semibold tracking-tight truncate">
            {section === 'privacy'
              ? 'Privacy Policy'
              : section === 'terms'
                ? 'Terms & Conditions'
                : 'Settings'}
          </h1>
        </div>
      </header>

      {/* Full-Page Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-2xl mx-auto">
          {section === 'main' && (
            <div className="space-y-6">
              {/* 1. Memories Vault */}
              <section className="space-y-2">
                <h2 className="text-xs font-medium text-zinc-500 dark:text-zinc-400 px-1">
                  Companion Memory
                </h2>
                <button
                  type="button"
                  onClick={onOpenMemories}
                  className="w-full min-h-[60px] px-4 py-3.5 rounded-2xl bg-white dark:bg-[#242427] border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3.5">
                    <Bookmark className="w-4 h-4 text-rose-500 shrink-0" />
                    <span className="text-left">
                      <span className="block text-sm font-medium">Memories Vault</span>
                      <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                        View or delete what {companion.personaName} remembers
                      </span>
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                    <span>{memoryCount}</span>
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </button>
              </section>

              {/* 2. Language & Voice */}
              <section className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 px-1">
                  <Globe className="w-3.5 h-3.5" />
                  <span>Language &amp; Voice</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 rounded-2xl bg-white dark:bg-[#242427] border border-zinc-200/80 dark:border-zinc-800">
                  {LANGUAGE_OPTIONS.map((opt) => {
                    const active = user.languagePref === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeLanguage(opt.id)}
                        className={`min-h-[48px] px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'bg-zinc-100/80 dark:bg-[#1a1a1d] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <span className="block text-xs font-semibold">{opt.label}</span>
                        <span className={`block text-[11px] ${active ? 'text-rose-100' : 'opacity-75'}`}>
                          {opt.native}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Appearance & Romantic Mode */}
              <section className="space-y-2">
                <h2 className="text-xs font-medium text-zinc-500 dark:text-zinc-400 px-1">
                  Preferences
                </h2>
                <div className="rounded-2xl bg-white dark:bg-[#242427] border border-zinc-200/80 dark:border-zinc-800 divide-y divide-zinc-200/80 dark:divide-zinc-800 overflow-hidden">
                  {/* Dark / Light Theme */}
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    data-testid="settings-theme-toggle"
                    className="w-full min-h-[60px] px-4 py-3.5 flex items-center justify-between hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3.5">
                      {user.themePref === 'dark' ? (
                        <Moon className="w-4 h-4 text-zinc-400 shrink-0" />
                      ) : (
                        <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <span className="text-left">
                        <span className="block text-sm font-medium">Theme Appearance</span>
                        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                          Currently {user.themePref === 'dark' ? 'Dark Mode' : 'Light Mode'}
                        </span>
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      {user.themePref === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
                    </span>
                  </button>

                  {/* 18+ Romantic Mode */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={companion.spicyModeEnabled}
                    onClick={onToggleSpicyMode}
                    className="w-full min-h-[60px] px-4 py-3.5 flex items-center justify-between hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3.5">
                      <Sparkles className="w-4 h-4 text-rose-500 shrink-0" />
                      <span className="text-left">
                        <span className="block text-sm font-medium">18+ Romantic Chats</span>
                        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                          Flirty &amp; mature companion routing
                        </span>
                      </span>
                    </span>
                    <span
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        companion.spicyModeEnabled
                          ? 'bg-rose-600 justify-end'
                          : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-xs transition-transform" />
                    </span>
                  </button>

                  {/* Autonomous AI-Initiated Messages (5 sets/day 8 AM–10 PM) */}
                  {onToggleAutonomousMessages && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autonomousMessagesEnabled}
                      data-testid="settings-autonomous-toggle"
                      onClick={onToggleAutonomousMessages}
                      className="w-full min-h-[60px] px-4 py-3.5 flex items-center justify-between hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3.5">
                        <MessageCircle className="w-4 h-4 text-rose-500 shrink-0" />
                        <span className="text-left">
                          <span className="block text-sm font-medium">
                            Spontaneous Messages (5 Sets/Day)
                          </span>
                          <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                            {companion.personaName} texts you 8 AM – 10 PM &amp; reaches out if you stay away
                          </span>
                        </span>
                      </span>
                      <span
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                          autonomousMessagesEnabled
                            ? 'bg-rose-600 justify-end'
                            : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-white shadow-xs transition-transform" />
                      </span>
                    </button>
                  )}

                  {/* Phone Status-Bar Push Notifications */}
                  {onTogglePushNotifications && (
                    <div className="px-4 py-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-3.5 min-w-0">
                          <Bell className="w-4 h-4 text-rose-500 shrink-0" />
                          <span className="text-left min-w-0">
                            <span className="block text-sm font-medium">
                              Status-Bar Push Notifications
                            </span>
                            <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                              {!pushSupported
                                ? 'Not supported on this device'
                                : pushPermission === 'denied'
                                  ? 'Blocked in App/Site Settings — allow Notifications to receive Rimi AI messages'
                                  : pushPermission === 'granted' && pushSubscribed
                                    ? `ON by default — ${companion.personaName} messages appear in your notification bar even when closed`
                                    : `Turn ON so ${companion.personaName} alerts appear in your status bar when closed`}
                            </span>
                          </span>
                        </span>
                        <button
                          type="button"
                          role="switch"
                          disabled={!pushSupported || pushBusy}
                          aria-checked={pushPermission === 'granted' && pushSubscribed}
                          data-testid="settings-push-toggle"
                          onClick={() => void onTogglePushNotifications()}
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer disabled:opacity-50 ${
                            pushPermission === 'granted' && pushSubscribed
                              ? 'bg-rose-600 justify-end'
                              : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                          }`}
                        >
                          <span className="w-5 h-5 rounded-full bg-white shadow-xs transition-transform" />
                        </button>
                      </div>
                      {pushSupported && (onSendTestNotification || (pushPermission === 'denied' && onOpenNotificationSettings)) && (
                        <div className="pl-7.5 flex flex-wrap items-center gap-2">
                          {pushPermission === 'denied' && onOpenNotificationSettings && isNativeApk && (
                            <button
                              type="button"
                              disabled={pushBusy}
                              data-testid="settings-open-notif-settings-btn"
                              onClick={() => void onOpenNotificationSettings()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Settings className="w-3.5 h-3.5" />
                              <span>Allow in Android Settings</span>
                            </button>
                          )}
                          {onSendTestNotification && (
                            <button
                              type="button"
                              disabled={pushBusy}
                              data-testid="settings-test-push-btn"
                              onClick={() => void onSendTestNotification()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <BellRing className="w-3.5 h-3.5" />
                              <span>Send Test Notification</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              {/* Install PWA Home Screen App (Web/Browser only — hidden inside native Android APK) */}
              {!isNativeApk && (
                <section className="space-y-2">
                  <h2 className="text-xs font-medium text-zinc-500 dark:text-zinc-400 px-1">
                    Mobile App &amp; Background Alerts
                  </h2>
                  <PWAInstallButton />
                </section>
              )}

              {/* 4. Privacy Policy, Terms & Safety */}
              <section className="space-y-2">
                <h2 className="text-xs font-medium text-zinc-500 dark:text-zinc-400 px-1">
                  Privacy, Legal &amp; Safety
                </h2>
                <div className="rounded-2xl bg-white dark:bg-[#242427] border border-zinc-200/80 dark:border-zinc-800 divide-y divide-zinc-200/80 dark:divide-zinc-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setSection('privacy')}
                    className="w-full min-h-[54px] px-4 py-3.5 flex items-center justify-between text-sm font-medium hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3.5">
                      <Shield className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                      Privacy Policy
                    </span>
                    <ChevronRight className="w-4 h-4 text-zinc-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSection('terms')}
                    className="w-full min-h-[54px] px-4 py-3.5 flex items-center justify-between text-sm font-medium hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3.5">
                      <FileText className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                      Terms &amp; Conditions
                    </span>
                    <ChevronRight className="w-4 h-4 text-zinc-400" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenSafetyGuide}
                    className="w-full min-h-[54px] px-4 py-3.5 flex items-center justify-between text-sm font-medium hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-3.5">
                      <ShieldAlert className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                      Safety &amp; Report Controls
                    </span>
                    <ChevronRight className="w-4 h-4 text-zinc-400" />
                  </button>
                </div>
              </section>
            </div>
          )}

          {section === 'privacy' && (
            <article className="rounded-2xl bg-white dark:bg-[#242427] border border-zinc-200/80 dark:border-zinc-800 p-5 sm:p-6 space-y-5 text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Last updated: December 2026 · Rimi AI Companion
              </p>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">1. What We Store</h2>
                <p>
                  Rimi AI stores your profile preferences (display name, age verification status,
                  language preference), your conversation history, virtual gift milestones, and core
                  memories solely to personalize your companion experience.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  2. Voice &amp; Audio Handling
                </h2>
                <p>
                  Voice call audio and voice notes are processed securely on our server for
                  speech-to-text transcription and natural voice replies. Raw microphone streams are
                  never recorded in the background when a call or voice note is inactive.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  3. Strict Private Ownership
                </h2>
                <p>
                  Cloud-synced accounts are protected by Firebase Authentication and owner-only
                  Firestore security rules. No other user can view, list, or edit your chats,
                  memories, or transaction records.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">4. Your Controls</h2>
                <p>
                  You can delete individual items anytime inside the Memories Vault, switch 18+
                  Romantic Mode off at any time, or sign out to clear local session data.
                </p>
              </div>
            </article>
          )}

          {section === 'terms' && (
            <article className="rounded-2xl bg-white dark:bg-[#242427] border border-zinc-200/80 dark:border-zinc-800 p-5 sm:p-6 space-y-5 text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Effective: December 2026 · Rimi AI Companion
              </p>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  1. Eligibility (18+ Only)
                </h2>
                <p>
                  You must be at least 18 years old to use Rimi AI. By continuing, you confirm that
                  your date of birth is accurate and you understand Rimi AI is an AI companion, not a
                  human or medical/legal advisor.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  2. Safety &amp; Acceptable Use
                </h2>
                <p>
                  All conversations — including 18+ Romantic Mode — enforce strict zero-tolerance
                  guardrails prohibiting content involving minors, self-harm encouragement, or
                  illegal violence. You may flag any response using the in-chat Report button.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  3. Subscriptions, Coins &amp; Virtual Gifts
                </h2>
                <p>
                  Paid plans (Trial, Weekly, Plus, VIP) and virtual gifts unlock expanded chat
                  quotas, voice minutes, and interactive keepsakes. Coins and virtual gifts are
                  digital items with no cash redemption value.
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                  4. Fair Use &amp; Service Availability
                </h2>
                <p>
                  Unlimited plans are subject to reasonable anti-abuse fair use limits. We
                  continuously maintain multi-provider model failover so your chats and calls remain
                  responsive.
                </p>
              </div>
            </article>
          )}
        </div>
      </div>
    </div>
  );
};
