import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  Cpu,
  Crown,
  Gift,
  Images,
  LogIn,
  LogOut,
  Settings,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { MOOD_LABELS, TARA_AVATAR_URL } from '../data/catalog';
import { getBondProgress } from '../engine/companionLogic';
import type { CompanionState, UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface NavigationDrawerProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  companion: CompanionState;
  avatarUrl?: string;
  isSuperAdmin: boolean;
  memoryCount: number;
  isFirebaseSynced: boolean;
  onOpenSettings: () => void;
  onOpenMemories: () => void;
  onOpenAdmin: () => void;
  onOpenPhotos: () => void;
  onInspectAvatar: () => void;
  photoCount: number;
  onOpenGifts: () => void;
  onOpenPlans: () => void;
  onOpenOfflineAi?: () => void;
  onToggleOfflineMode: () => void;
  onTriggerAwayBurst: () => void;
  onTriggerSulkingDemo: () => void;
  onConnectGoogle: () => void;
  onSignOut: () => void;
  awayBurstBusy: boolean;
}

export const NavigationDrawer: React.FC<NavigationDrawerProps> = ({
  open,
  onClose,
  user,
  companion,
  avatarUrl,
  isSuperAdmin,
  memoryCount,
  isFirebaseSynced,
  onOpenSettings,
  onOpenMemories,
  onOpenAdmin,
  onOpenPhotos,
  onInspectAvatar,
  photoCount,
  onOpenGifts,
  onOpenPlans,
  onOpenOfflineAi,
  onToggleOfflineMode,
  onTriggerAwayBurst,
  onTriggerSulkingDemo,
  onConnectGoogle,
  onSignOut,
  awayBurstBusy,
}) => {
  const bond = getBondProgress(companion.bondPoints);
  const isOffline = companion.aiStatus === 'offline';
  const effectiveAvatar = avatarUrl || TARA_AVATAR_URL;

  const drawerContent = (
    <aside
      aria-label="Companion navigation"
      className="h-full w-[290px] max-w-[85vw] flex flex-col pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] bg-zinc-50 dark:bg-[#171717] border-r border-zinc-200 dark:border-zinc-800/80 text-zinc-900 dark:text-zinc-100 select-none"
    >
      {/* Top Identity Row */}
      <div className="px-4 py-3.5 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              onInspectAvatar();
              onClose();
            }}
            aria-label={`View ${companion.personaName}'s photo`}
            className="shrink-0 rounded-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-rose-500"
          >
            <motion.img
              whileHover={{ scale: 1.08, rotate: -3 }}
              transition={{ type: 'spring', stiffness: 420, damping: 20 }}
              src={effectiveAvatar}
              alt={companion.personaName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-zinc-200 dark:border-zinc-700"
            />
          </button>
          <div className="min-w-0 flex-1">
            <div
              data-testid="drawer-persona-name"
              className="text-sm font-display font-semibold leading-snug break-words"
            >
              {companion.personaName}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {isSuperAdmin ? (
                <span className="text-rose-600 dark:text-rose-400 font-medium">
                  {user.name} · SUPER ADMIN ∞
                </span>
              ) : (
                `${user.name} · ${user.planTier.toUpperCase()} · ${user.coinBalance} coins`
              )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close navigation drawer"
          className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Clean Minimal Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Bond Level & Mood */}
        <section aria-label="Bond progression" className="space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Bond level
            </span>
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {bond.level}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
            <motion.div
              initial={false}
              animate={{ width: `${bond.progressPct}%` }}
              transition={{ type: 'spring', stiffness: 260, damping: 28 }}
              className="h-full bg-rose-600 dark:bg-rose-500 rounded-full"
            />
          </div>
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span className="tabular-nums">{companion.bondPoints} XP</span>
            <span>
              {bond.nextLevel ? `${bond.pointsToNext} to ${bond.nextLevel}` : 'Max bond'}
            </span>
          </div>
          <div className="pt-0.5 flex items-center justify-between text-xs">
            <span className="text-zinc-500 dark:text-zinc-400">Current mood</span>
            <span className="font-medium text-zinc-800 dark:text-zinc-200">
              {MOOD_LABELS[companion.aiMood] || companion.aiMood}
            </span>
          </div>
        </section>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Streamlined Main Navigation */}
        <nav className="space-y-1">
          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => {
              onOpenPhotos();
              onClose();
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Images className="w-4 h-4 text-rose-500" />
              Photos
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              {photoCount}
            </span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => {
              onOpenGifts();
              onClose();
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Gift className="w-4 h-4 text-rose-500" />
              Gift Store
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              ₹9+
            </span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => {
              onOpenPlans();
              onClose();
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Crown className="w-4 h-4 text-amber-500" />
              Upgrade Plan
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {user.planTier === 'free' ? '₹19 trial' : user.planTier}
            </span>
          </motion.button>

          {onOpenOfflineAi && (
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              data-testid="nav-offline-ai-btn"
              onClick={() => {
                onOpenOfflineAi();
                onClose();
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <Cpu className="w-4 h-4 text-emerald-500" />
                Offline Chat
              </span>
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Free
              </span>
            </motion.button>
          )}

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            data-testid="nav-memories-btn"
            onClick={() => {
              onOpenMemories();
              onClose();
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Bookmark className="w-4 h-4 text-emerald-500" />
              Memories
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
              {memoryCount} · JSON
            </span>
          </motion.button>

          {isSuperAdmin && (
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              data-testid="nav-admin-btn"
              onClick={() => {
                onOpenAdmin();
                onClose();
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/8 hover:bg-rose-500/15 border border-rose-500/20 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <ShieldCheck className="w-4 h-4 text-rose-500" />
                Admin Panel
              </span>
              <span className="text-[11px] font-mono uppercase tracking-wider text-rose-500">
                Super
              </span>
            </motion.button>
          )}

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => {
              onOpenSettings();
              onClose();
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Settings className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
              Settings
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              All
            </span>
          </motion.button>
        </nav>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Companion Realism Triggers (Offline Hold, Away Burst & Man-Abhiman) */}
        <section className="space-y-1.5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 px-1">
            Presence &amp; Mood Events
          </div>
          <button
            type="button"
            onClick={() => {
              onToggleOfflineMode();
              onClose();
            }}
            className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
              isOffline
                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20'
                : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80'
            }`}
          >
            {isOffline ? <Wifi className="w-3.5 h-3.5 shrink-0" /> : <WifiOff className="w-3.5 h-3.5 shrink-0" />}
            <span>{isOffline ? `Bring ${companion.personaName} Online Now` : 'Test Offline Mode (Hold Seen)'}</span>
          </button>
          <button
            type="button"
            disabled={awayBurstBusy}
            onClick={() => {
              onTriggerAwayBurst();
              onClose();
            }}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {awayBurstBusy ? 'Sending spontaneous texts...' : 'Trigger Spontaneous Check-In (1–8 texts)'}
          </button>
          <button
            type="button"
            onClick={() => {
              onTriggerSulkingDemo();
              onClose();
            }}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            Trigger Man-Abhiman (30-Day Sulking)
          </button>
        </section>
      </div>

      {/* Footer Account Sync + Compact PWA Install */}
      <div className="p-3.5 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-2">
        <PWAInstallButton compact />
        {isFirebaseSynced ? (
          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/80 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out (Cloud Synced)
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnectGoogle}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            Sign in with Google to Sync
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block h-full shrink-0">{drawerContent}</div>

      {/* Mobile slide-out drawer overlay with smooth spring slide */}
      <AnimatePresence>
        {open && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              aria-label="Close drawer backdrop"
              onClick={onClose}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              className="relative z-10 h-full"
            >
              {drawerContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
