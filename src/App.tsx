import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import { installViewportHeightSync } from './lib/viewportHeight';
import { AnimatePresence, motion } from 'motion/react';
import {
  Ban,
  Crown,
  Gift,
  Images,
  LogOut,
  Megaphone,
  Menu,
  MoreVertical,
  Phone,
  PlayCircle,
  Settings,
  Wrench,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AppLoader } from './components/AppLoader';
import { AuthOnboarding } from './components/AuthOnboarding';
import { ChatComposer } from './components/ChatComposer';
import { ChatMessageList } from './components/ChatMessageList';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GiftSheet } from './components/GiftSheet';
import { GuestSignInModal } from './components/GuestSignInModal';
import { HeaderMoodPicker } from './components/HeaderMoodPicker';
import {
  GUEST_PREVIEW_MAX_MESSAGES,
  clearGuestPreviewMsgCount,
  clearPendingGoogleOnboard,
  formatFirebaseAuthError,
  formatNativeGoogleAuthError,
  getGuestPreviewQuota,
  isGuestPreviewSession,
  isInCrossOriginIframe,
  loadPendingGoogleOnboard,
  readGuestPreviewMsgCount,
  savePendingGoogleOnboard,
  writeGuestPreviewMsgCount,
} from './engine/guestPreviewLimit';
import { getAuthHeaders } from './lib/authHeaders';
import { MemoriesModal } from './components/MemoriesModal';
import { NavigationDrawer } from './components/NavigationDrawer';
import { OfflineAiModal } from './components/OfflineAiModal';
import { PhotoGalleryModal } from './components/PhotoGalleryModal';
import { PhotoViewerModal } from './components/PhotoViewerModal';
import { PayZapiUpiModal } from './components/PayZapiUpiModal';
import { PostCallUpsellSheet } from './components/PostCallUpsellSheet';
import { ReportModal } from './components/ReportModal';
import { RewardedAdsModal } from './components/RewardedAdsModal';
import { SettingsPage } from './components/SettingsPage';
import { SubscriptionSheet } from './components/SubscriptionSheet';
import { VoiceCallOverlay, type CallPhase } from './components/VoiceCallOverlay';
import type { VoicePlaybackTelemetry } from './components/VoiceNotePlayer';
import {
  GIFT_CATALOG,
  ISHITA_PHOTOS,
  LANGUAGE_OPTIONS,
  TARA_AVATAR_URL,
  type CompanionPhoto,
} from './data/catalog';
import {
  evaluateCreepSafetyRisk,
  isSuperAdminUser,
  shouldAutoBlockUser,
} from './engine/adminLogic';
import {
  findLatestAiMessage,
  resolveHeaderMoodReaction,
} from './engine/moodReaction';
import {
  IDLE_AUTO_OFFLINE_MS,
  MAX_USER_BURST_MESSAGES,
  PROACTIVE_WINDOW_END_HOUR,
  PROACTIVE_WINDOW_START_HOUR,
  buildProactiveSetPlan,
  buildUnsendReactionPrompt,
  computeAbsenceMoodProfile,
  computeBondLevel,
  computeHighIqReadingDelayMs,
  computeOfflineArrivalPlan,
  computeProMobileTypingDelayMs,
  evaluateSulkingState,
  formatLastSeen,
  getLocalDayKey,
  getProactiveBurstFallbacks,
  getProactiveSingleFallbacks,
  getSulkyOpeningMessage,
  pickDailySetMessageCount,
  pickNaturalExcuseHint,
  type ProactiveMessageKind,
  type ProactiveSetPlan,
} from './engine/companionLogic';
import { usePushNotifications } from './hooks/usePushAndPwa';
import { apiUrl } from './lib/apiBase';
import {
  hasNativeGoogleAuthPlugin,
  isNativeAndroidApp,
  nativeGoogleSignIn,
  nativeGoogleSignOut,
  nativeHapticLight,
  nativeHapticSuccess,
  registerNativeBackButton,
  showOfflineDownloadCompleteNotification,
  syncNativeStatusBar,
} from './lib/nativeAndroid';
import { OFFLINE_GGUF_CATALOG } from './engine/offlineLocalAi';
import {
  generateOfflineChatReply,
  getOfflineEngineSnapshot,
  subscribeOfflineEngine,
  type OfflineEngineSnapshot,
} from './lib/localWllamaEngine';
import {
  CALL_AD_REWARD_SECONDS,
  CHAT_AD_REWARD_MESSAGES,
  buildEmotionalCallEndedChatNote,
  buildEmotionalChatLimitMessage,
  buildGiftHintInstruction,
  createFreshQuotaWindow,
  formatTimeUntilReset,
  getQuotaSnapshot,
  normalizeQuotaWindow,
  recordWatchedRewardedAd,
  shouldWeaveGiftHint,
  type QuotaWindowState,
} from './engine/quotaRewards';
import {
  buildPost31sCutoffChatMessage,
  mapFinOpsSkuToLegacyPlanTier,
  type FinOpsPlanSku,
  type RegionCode,
  type VirtualGiftSku,
  type VoicePackSku,
} from './engine/finopsConfig';
import {
  claimReferralOnServer,
  createPayZapiUpiOrder,
  fetchMonetizationState,
  fetchPaidPhotoCatalog,
  fetchUnlockedPhotoUrl,
  generateVipLoveDiary,
  loadSavedRegionCode,
  saveRegionCode,
  verifyPlayPurchaseOnServer,
  type MonetizationStateSnapshot,
  type PayZapiCheckoutOrder,
  type PayZapiProductType,
} from './engine/monetizationClient';
import {
  buildLockedPhotoReply,
  buildPhotoUnlockedReply,
  detectPhotoRequestIntent,
  pickNextPaidPhoto,
} from './engine/paidPhotos';
import { auth, googleProvider } from './lib/firebase';
import {
  createDefaultCompanionState,
  createDefaultUserProfile,
  createSeedMemories,
  createSeedMessages,
  deleteMemoryInFirestore,
  deleteMessageInFirestore,
  ensureFirestoreUserAndCompanion,
  fetchGlobalCompanionConfig,
  loadCachedGlobalConfig,
  loadHiddenMessageIds,
  loadLocalChatVault,
  loadLocalUnlockedPhotoIds,
  safeId,
  saveHiddenMessageIds,
  saveLocalChatVault,
  saveLocalUnlockedPhotoId,
  subscribeFirestoreMemories,
  subscribeFirestoreMessages,
  updateCompanionFieldsInFirestore,
  updateMessageInFirestore,
  updateUserFieldsInFirestore,
  writeMemoryToFirestore,
  writeMessageToFirestore,
  writeReportToFirestore,
  writeSafetyFlagToFirestore,
  writeTransactionToFirestore,
} from './lib/storage';
import type {
  AppGlobalConfig,
  ChatMessage,
  CompanionState,
  GiftItem,
  LanguagePref,
  MemoryItem,
  SafetyFlagRecord,
  StructuredChatResponse,
  TransactionRecord,
  UserProfile,
} from './types';

const GUEST_STORAGE_KEY = 'tara_companion_preview_v1';

interface LocalSnapshot {
  user: UserProfile;
  companion: CompanionState;
  messages: ChatMessage[];
  memories: MemoryItem[];
  transactions?: TransactionRecord[];
}

function loadGuestSnapshot(): LocalSnapshot | null {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalSnapshot;
    if (parsed?.user?.uid && parsed?.companion?.uid) return parsed;
    return null;
  } catch {
    return null;
  }
}

function saveGuestSnapshot(snap: LocalSnapshot) {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // ignore quota errors
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

function quotaStorageKey(uid: string): string {
  return `ishita_quota_window_v1_${uid}`;
}

function loadQuotaWindow(uid: string): QuotaWindowState {
  try {
    const raw = localStorage.getItem(quotaStorageKey(uid));
    if (!raw) return createFreshQuotaWindow(Date.now());
    const parsed = JSON.parse(raw) as QuotaWindowState;
    return normalizeQuotaWindow(parsed, Date.now());
  } catch {
    return createFreshQuotaWindow(Date.now());
  }
}

function saveQuotaWindow(uid: string, state: QuotaWindowState) {
  try {
    localStorage.setItem(quotaStorageKey(uid), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function buildWarmChatFallback(language: LanguagePref, userName: string): StructuredChatResponse {
  const replies =
    language === 'bengali'
      ? [`হ্যাঁ ${userName}, শুনছি তোমাকে... নেটওয়ার্কটা এক সেকেন্ড অদ্ভুত করছিল, আরেকবার বলো না 💋`]
      : language === 'hindi'
        ? [`हाँ ${userName}, सुन रही हूँ तुम्हें... एक सेकंड नेटवर्क अटक गया था, फिर से बोलो ना 💋`]
        : language === 'english'
          ? [`I'm right here ${userName}... my connection blipped for a second, tell me again 💋`]
          : [`Haan ${userName}, sun rahi hoon tumhe... ek second network atak gaya tha, phir se bolo na 💋`];
  return {
    replies,
    mood_delta: 0,
    reaction_to_user: '❤️',
    memory_fact: null,
    trigger_call: false,
  };
}

function CompanionApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorIsUnauthorizedDomain, setAuthErrorIsUnauthorizedDomain] = useState(false);
  const [authErrorCopyText, setAuthErrorCopyText] = useState<string | null>(null);
  const [authErrorCopyLabel, setAuthErrorCopyLabel] = useState<string | null>(null);
  const [guestSignInModalOpen, setGuestSignInModalOpen] = useState(false);
  const [guestPreviewMsgCount, setGuestPreviewMsgCount] = useState<number>(() =>
    readGuestPreviewMsgCount(),
  );

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [companion, setCompanion] = useState<CompanionState | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hiddenMessageIds, setHiddenMessageIds] = useState<string[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [localTransactions, setLocalTransactions] = useState<TransactionRecord[]>([]);
  const [globalConfig, setGlobalConfig] = useState<AppGlobalConfig>(() => loadCachedGlobalConfig());
  const [quotaWindow, setQuotaWindow] = useState<QuotaWindowState>(() => createFreshQuotaWindow());

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [rewardedAdsOpen, setRewardedAdsOpen] = useState(false);
  const [activePage, setActivePage] = useState<'chat' | 'settings' | 'admin'>('chat');
  const [photoGalleryOpen, setPhotoGalleryOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [customPhotos, setCustomPhotos] = useState<CompanionPhoto[]>([]);
  const [splashTimerDone, setSplashTimerDone] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('previewLoader') === '1') return false;
      return window.sessionStorage.getItem('ishita_boot_done_v1') === '1';
    } catch {
      return false;
    }
  });
  const [bootFinished, setBootFinished] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('previewLoader') === '1') return false;
      return window.sessionStorage.getItem('ishita_boot_done_v1') === '1';
    } catch {
      return false;
    }
  });
  const [giftsOpen, setGiftsOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [offlineAiOpen, setOfflineAiOpen] = useState(false);
  const [offlineEngine, setOfflineEngine] = useState<OfflineEngineSnapshot>(() =>
    getOfflineEngineSnapshot(),
  );
  useEffect(() => subscribeOfflineEngine(setOfflineEngine), []);
  const [postCallUpsellOpen, setPostCallUpsellOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [autonomousMessagesEnabled, setAutonomousMessagesEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ishita_autonomous_msgs_v1') !== 'false';
    } catch {
      return true;
    }
  });
  const handleToggleAutonomousMessages = useCallback(() => {
    setAutonomousMessagesEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ishita_autonomous_msgs_v1', next ? 'true' : 'false');
      } catch {
        // ignore storage failures
      }
      return next;
    });
  }, []);
  const [regionCode, setRegionCode] = useState<RegionCode>(() => loadSavedRegionCode());
  const [monetizationState, setMonetizationState] = useState<MonetizationStateSnapshot | null>(null);
  const monetizationRef = useRef<MonetizationStateSnapshot | null>(null);
  const [payzapiModalOpen, setPayzapiModalOpen] = useState(false);
  const [payzapiLoading, setPayzapiLoading] = useState(false);
  const [payzapiOrder, setPayzapiOrder] = useState<PayZapiCheckoutOrder | null>(null);
  const [payzapiError, setPayzapiError] = useState<string | null>(null);
  const [payzapiErrorCode, setPayzapiErrorCode] = useState<string | null>(null);
  const pendingPayzapiReqRef = useRef<{
    productType: PayZapiProductType;
    sku: string;
    giftItem?: GiftItem;
  } | null>(null);

  useEffect(() => {
    monetizationRef.current = monetizationState;
  }, [monetizationState]);

  const effectiveAvatarUrl = globalConfig.avatarUrl || TARA_AVATAR_URL;
  const effectivePersonaName =
    globalConfig.personaName &&
    globalConfig.personaName !== 'Tara' &&
    globalConfig.personaName !== 'Ishita' &&
    globalConfig.personaName !== 'Remi'
      ? globalConfig.personaName
      : companion?.personaName &&
          companion.personaName !== 'Tara' &&
          companion.personaName !== 'Ishita' &&
          companion.personaName !== 'Remi'
        ? companion.personaName
        : 'Rimi';

  // Combine Ishita's dynamic profile photo + curated portraits, gifted keepsake photos, and device photos
  const galleryPhotos = useMemo<CompanionPhoto[]>(() => {
    const giftPhotos: CompanionPhoto[] = [];
    const seenGiftIds = new Set<string>();
    for (const msg of messages) {
      if (msg.giftId && !seenGiftIds.has(msg.giftId)) {
        const gift = GIFT_CATALOG.find((g) => g.id === msg.giftId);
        if (gift) {
          seenGiftIds.add(msg.giftId);
          giftPhotos.push({
            id: `gift_photo_${gift.id}`,
            url: gift.imageUrl,
            title: gift.name,
            subtitle: `Gift Keepsake · ₹${gift.priceInr}`,
            category: 'gift',
          });
        }
      }
    }
    const basePortraits = ISHITA_PHOTOS.map((p, idx) =>
      idx === 0 ? { ...p, url: effectiveAvatarUrl, title: effectivePersonaName } : p,
    );
    return [...basePortraits, ...giftPhotos, ...customPhotos];
  }, [messages, customPhotos, effectiveAvatarUrl, effectivePersonaName]);

  const openPhotoInViewer = useCallback(
    (url: string, title: string, subtitle = 'Photo') => {
      const existingIdx = galleryPhotos.findIndex((p) => p.url === url);
      if (existingIdx >= 0) {
        setViewerIndex(existingIdx);
        setViewerOpen(true);
        return;
      }
      const nextPhoto: CompanionPhoto = {
        id: `view_${Date.now()}`,
        url,
        title,
        subtitle,
        category: 'device',
      };
      setCustomPhotos((prev) => [...prev, nextPhoto]);
      setViewerIndex(galleryPhotos.length);
      setViewerOpen(true);
    },
    [galleryPhotos],
  );

  // One-time smooth splash timer (never restarts once dismissed in this session)
  useEffect(() => {
    if (bootFinished) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('previewLoader') === '1') {
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setSplashTimerDone(true), reduced ? 100 : 550);
    // Hard ceiling so slow network auth on Android APK never traps or replays splash
    const hardCapTimer = window.setTimeout(() => {
      setBootFinished(true);
      try {
        window.sessionStorage.setItem('ishita_boot_done_v1', '1');
      } catch {
        // ignore storage errors
      }
    }, 1800);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(hardCapTimer);
    };
  }, [bootFinished]);

  // Latch bootFinished strictly one-way (memory + sessionStorage) so the app can NEVER show a 2nd loading screen
  useEffect(() => {
    if (authReady && splashTimerDone && !bootFinished) {
      setBootFinished(true);
      try {
        window.sessionStorage.setItem('ishita_boot_done_v1', '1');
      } catch {
        // ignore storage errors
      }
    }
  }, [authReady, splashTimerDone, bootFinished]);

  const [isTyping, setIsTyping] = useState(false);
  const [giftBusy, setGiftBusy] = useState(false);
  const [awayBurstBusy, setAwayBurstBusy] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const [callPhase, setCallPhase] = useState<CallPhase>('idle');
  const [incomingCallReason, setIncomingCallReason] = useState('Rimi is calling you...');
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [loadingVoiceMessageId, setLoadingVoiceMessageId] = useState<string | null>(null);

  // Direct DOM ref for top scroll ribbon (0 React re-renders during scroll)
  const ribbonRef = useRef<HTMLDivElement>(null);

  // Refs for multi-message burst batching, voice note Web Audio analyser & offline queue
  const activeVoiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceAnalyserRef = useRef<AnalyserNode | null>(null);
  const voiceFreqBinsRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const voicePlaybackMetaRef = useRef<{
    startedAtMs: number;
    durationSec: number;
    mode: 'audio' | 'speech';
  } | null>(null);
  const voiceFallbackTimerRef = useRef<number | null>(null);
  const voicePlaybackTokenRef = useRef(0);
  const voiceAudioCacheRef = useRef<Map<string, string>>(new Map());
  const pendingOnboardRef = useRef<{ name: string; dob: string; language: LanguagePref } | null>(
    null,
  );
  const guestPreviewMsgCountRef = useRef<number>(guestPreviewMsgCount);
  const openGuestModalAfterBatchRef = useRef(false);
  const guestModalTimerRef = useRef<number | null>(null);
  const pendingBatchRef = useRef<ChatMessage[]>([]);
  const batchTimerRef = useRef<number | null>(null);
  const autoOfflineTimerRef = useRef<number | null>(null);
  const processingBatchRef = useRef(false);
  const manualOfflineHoldRef = useRef(false);
  const wasOfflineBeforeBatchRef = useRef(false);
  const turnCounterRef = useRef(0);
  const pendingQuotaReminderRef = useRef<string | null>(null);
  const unsendReactingRef = useRef(false);

  const userProfileRef = useRef<UserProfile | null>(null);
  const companionRef = useRef<CompanionState | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const memoriesRef = useRef<MemoryItem[]>([]);
  const globalConfigRef = useRef<AppGlobalConfig>(globalConfig);
  const quotaWindowRef = useRef<QuotaWindowState>(quotaWindow);
  const flushPendingUserBatchRef = useRef<() => Promise<void>>(async () => {});
  const headerMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    guestPreviewMsgCountRef.current = guestPreviewMsgCount;
  }, [guestPreviewMsgCount]);

  useEffect(() => {
    userProfileRef.current = userProfile;
    setHiddenMessageIds(userProfile?.uid ? loadHiddenMessageIds(userProfile.uid) : []);
    if (userProfile?.uid) {
      const loaded = loadQuotaWindow(userProfile.uid);
      quotaWindowRef.current = loaded;
      setQuotaWindow(loaded);
    } else {
      const fresh = createFreshQuotaWindow();
      quotaWindowRef.current = fresh;
      setQuotaWindow(fresh);
    }
  }, [userProfile?.uid]);

  useEffect(() => {
    quotaWindowRef.current = quotaWindow;
  }, [quotaWindow]);

  // Auto-roll 6-hour quota window while the app stays open
  useEffect(() => {
    const uid = userProfile?.uid;
    if (!uid) return;
    const interval = window.setInterval(() => {
      const normalized = normalizeQuotaWindow(quotaWindowRef.current, Date.now());
      if (normalized.windowStartMs !== quotaWindowRef.current.windowStartMs) {
        quotaWindowRef.current = normalized;
        setQuotaWindow(normalized);
        saveQuotaWindow(uid, normalized);
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [userProfile?.uid]);

  // Dismiss top header 3-dot dropdown on outside click or Escape
  useEffect(() => {
    if (!headerMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(ev.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setHeaderMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [headerMenuOpen]);

  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);
  useEffect(() => {
    companionRef.current = companion;
  }, [companion]);
  useEffect(() => {
    messagesRef.current = messages;
    if (userProfileRef.current?.uid && messages.length > 0) {
      saveLocalChatVault(userProfileRef.current.uid, messages);
    }
  }, [messages]);
  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);
  useEffect(() => {
    globalConfigRef.current = globalConfig;
  }, [globalConfig]);

  // Fetch Global AI Companion Config once after auth initializes (avoids unauthenticated persistent Listen streams)
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    void fetchGlobalCompanionConfig().then((cfg) => {
      if (cancelled || !cfg) return;
      setGlobalConfig(cfg);
      setCompanion((prev) =>
        prev && cfg.personaName && prev.personaName !== cfg.personaName
          ? { ...prev, personaName: cfg.personaName }
          : prev,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  const isFirebaseSynced = Boolean(firebaseUser && userProfile && userProfile.uid === firebaseUser.uid);
  const isGuestPreview = isGuestPreviewSession({
    uid: userProfile?.uid,
    hasFirebaseUser: Boolean(firebaseUser),
  });
  const guestPreviewQuota = getGuestPreviewQuota(guestPreviewMsgCount, isGuestPreview);

  const isSuperAdmin = useMemo(
    () =>
      isSuperAdminUser({
        email: firebaseUser?.email || userProfile?.email,
        role: userProfile?.role,
      }),
    [firebaseUser?.email, userProfile?.email, userProfile?.role],
  );

  const showNotice = useCallback((msg: string) => {
    setBannerNotice(msg);
    window.setTimeout(() => {
      setBannerNotice((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  const pushNotifications = usePushNotifications({
    userId: userProfile?.uid,
    userName: userProfile?.name,
    personaName: effectivePersonaName,
    language: userProfile?.languagePref,
    lastUserMsgAt: companion?.lastUserMsgAt ?? null,
    enabled: autonomousMessagesEnabled,
  });

  const handleTogglePushNotifications = useCallback(async () => {
    if (pushNotifications.permission === 'granted' && pushNotifications.isSubscribed) {
      await pushNotifications.disablePushNotifications();
      showNotice('Status-bar push notifications paused.');
      return;
    }
    const res = await pushNotifications.enablePushNotifications();
    if (res.granted) {
      showNotice(
        res.subscribed
          ? `Status-bar push alerts enabled for ${effectivePersonaName}!`
          : `Notifications allowed — ${effectivePersonaName} will alert you when messages arrive.`,
      );
    } else if (res.reason) {
      showNotice(res.reason);
    }
  }, [effectivePersonaName, pushNotifications, showNotice]);

  const handleSendTestNotification = useCallback(async () => {
    const res = await pushNotifications.sendTestNotification();
    showNotice(res.message);
  }, [pushNotifications, showNotice]);

  // Sync Tailwind v4 dark class, Android native status bar icons & persist themePref ONLY once loaded
  useEffect(() => {
    if (!userProfile?.themePref) return;
    const isDark = userProfile.themePref === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    void syncNativeStatusBar(isDark);
    try {
      localStorage.setItem('ishita_theme_pref', userProfile.themePref);
    } catch {
      // ignore storage quota errors
    }
  }, [userProfile?.themePref]);

  // Keep root layout locked strictly above soft keyboard on mobile web & OEM Android ROMs
  useEffect(() => {
    return installViewportHeightSync();
  }, []);

  // Native Android hardware/gesture Back Button: closes open modals/drawer/pages cleanly before minimizing app
  const backStateRef = useRef({
    guestSignInModalOpen: false,
    viewerOpen: false,
    photoGalleryOpen: false,
    reportOpen: false,
    memoriesOpen: false,
    payzapiModalOpen: false,
    postCallUpsellOpen: false,
    rewardedAdsOpen: false,
    offlineAiOpen: false,
    plansOpen: false,
    giftsOpen: false,
    drawerOpen: false,
    headerMenuOpen: false,
    activePage: 'chat' as string,
  });
  backStateRef.current = {
    guestSignInModalOpen,
    viewerOpen,
    photoGalleryOpen,
    reportOpen,
    memoriesOpen,
    payzapiModalOpen,
    postCallUpsellOpen,
    rewardedAdsOpen,
    offlineAiOpen,
    plansOpen,
    giftsOpen,
    drawerOpen,
    headerMenuOpen,
    activePage,
  };
  useEffect(() => {
    if (!isNativeAndroidApp()) return;
    return registerNativeBackButton(() => {
      const s = backStateRef.current;
      if (s.guestSignInModalOpen) {
        setGuestSignInModalOpen(false);
        return true;
      }
      if (s.viewerOpen) {
        setViewerOpen(false);
        return true;
      }
      if (s.photoGalleryOpen) {
        setPhotoGalleryOpen(false);
        return true;
      }
      if (s.reportOpen) {
        setReportOpen(false);
        return true;
      }
      if (s.memoriesOpen) {
        setMemoriesOpen(false);
        return true;
      }
      if (s.payzapiModalOpen) {
        setPayzapiModalOpen(false);
        return true;
      }
      if (s.postCallUpsellOpen) {
        setPostCallUpsellOpen(false);
        return true;
      }
      if (s.rewardedAdsOpen) {
        setRewardedAdsOpen(false);
        return true;
      }
      if (s.offlineAiOpen) {
        setOfflineAiOpen(false);
        return true;
      }
      if (s.plansOpen) {
        setPlansOpen(false);
        return true;
      }
      if (s.giftsOpen) {
        setGiftsOpen(false);
        return true;
      }
      if (s.headerMenuOpen) {
        setHeaderMenuOpen(false);
        return true;
      }
      if (s.drawerOpen) {
        setDrawerOpen(false);
        return true;
      }
      if (s.activePage !== 'chat') {
        setActivePage('chat');
        return true;
      }
      return false;
    });
  }, []);

  // Persist Guest Preview state locally when not signed in with Firebase
  useEffect(() => {
    if (!isFirebaseSynced && userProfile && companion) {
      saveGuestSnapshot({
        user: userProfile,
        companion,
        messages,
        memories,
        transactions: localTransactions,
      });
    }
  }, [isFirebaseSynced, userProfile, companion, messages, memories, localTransactions]);

  // Boot: Check ?autostart=1 or saved guest session, handle Google redirect return, and subscribe to Firebase Auth
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    // Restore any onboarding prefs saved right before a mobile redirect sign-in
    const storedPendingPrefs = loadPendingGoogleOnboard();
    if (storedPendingPrefs && !pendingOnboardRef.current) {
      pendingOnboardRef.current = storedPendingPrefs;
    }

    // Complete Google Sign-In redirect flow on normal mobile/desktop web browsers if returning from Google
    if (!isNativeAndroidApp()) {
      void getRedirectResult(auth)
        .then((result) => {
          if (result?.user) {
            setAuthError(null);
            setAuthErrorIsUnauthorizedDomain(false);
            setAuthErrorCopyText(null);
            setAuthErrorCopyLabel(null);
            setGuestSignInModalOpen(false);
            clearGuestPreviewMsgCount();
            setGuestPreviewMsgCount(0);
            guestPreviewMsgCountRef.current = 0;
          }
        })
        .catch((err) => {
          const mapped = formatFirebaseAuthError(err);
          setAuthError(mapped.message);
          setAuthErrorIsUnauthorizedDomain(mapped.isUnauthorizedDomain);
          setAuthErrorCopyText(mapped.copyText ?? null);
          setAuthErrorCopyLabel(mapped.copyLabel ?? null);
        });
    }

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        try {
          const prefs = pendingOnboardRef.current || loadPendingGoogleOnboard();
          const { user, companion: comp } = await ensureFirestoreUserAndCompanion({
            uid: fbUser.uid,
            name: prefs?.name || fbUser.displayName?.split(' ')[0] || 'Friend',
            email: fbUser.email,
            dob: prefs?.dob || '1999-08-15',
            languagePref: prefs?.language || 'hinglish',
            defaultPersonaName: globalConfigRef.current.personaName || 'Rimi',
          });
          pendingOnboardRef.current = null;
          clearPendingGoogleOnboard();
          clearGuestPreviewMsgCount();
          setGuestPreviewMsgCount(0);
          guestPreviewMsgCountRef.current = 0;
          setGuestSignInModalOpen(false);
          setAuthError(null);
          setAuthErrorIsUnauthorizedDomain(false);
          setAuthErrorCopyText(null);
          setAuthErrorCopyLabel(null);
          // Seamless rename migration + never restore stale 'typing' status on reload
          const isLegacyName =
            comp.personaName === 'Tara' ||
            comp.personaName === 'Ishita' ||
            comp.personaName === 'Remi';
          const migratedComp: CompanionState = {
            ...comp,
            personaName:
              globalConfigRef.current.personaName &&
              globalConfigRef.current.personaName !== 'Tara' &&
              globalConfigRef.current.personaName !== 'Ishita' &&
              globalConfigRef.current.personaName !== 'Remi'
                ? globalConfigRef.current.personaName
                : isLegacyName
                  ? 'Rimi'
                  : comp.personaName,
            aiStatus: comp.aiStatus === 'typing' ? 'online' : comp.aiStatus,
          };
          if (isLegacyName) {
            void updateCompanionFieldsInFirestore(fbUser.uid, {
              personaName: migratedComp.personaName,
            }).catch(() => {});
          }
          if (comp.aiStatus === 'typing') {
            void updateCompanionFieldsInFirestore(fbUser.uid, {
              aiStatus: migratedComp.aiStatus,
            }).catch(() => {});
          }
          setUserProfile(user);
          setCompanion(migratedComp);

          // Local-first phone chat vault: hydrate immediately from device storage
          const localVault = loadLocalChatVault(fbUser.uid);
          if (localVault.length > 0) {
            setMessages(localVault);
          } else {
            const seeds = createSeedMessages(fbUser.uid, user.languagePref, user.name);
            saveLocalChatVault(fbUser.uid, seeds);
            setMessages(seeds);
          }
        } catch (err) {
          console.error('Firestore bootstrap error:', err);
          setAuthError('Could not sync profile from Firestore.');
          setAuthErrorIsUnauthorizedDomain(false);
        }
      } else {
        const savedGuest = loadGuestSnapshot();
        if (savedGuest) {
          const migratedGuestUser: UserProfile = {
            ...savedGuest.user,
            role:
              savedGuest.user.uid === 'guest_preview_user'
                ? 'super_admin'
                : savedGuest.user.role || 'user',
            accountStatus: savedGuest.user.accountStatus || 'active',
            riskScore: Number(savedGuest.user.riskScore || 0),
            flagCount: Number(savedGuest.user.flagCount || 0),
            totalSpentInr: Number(savedGuest.user.totalSpentInr || 0),
            lastActiveAt: savedGuest.user.lastActiveAt || Date.now(),
            chatCloudSyncEnabled: Boolean(savedGuest.user.chatCloudSyncEnabled),
          };
          const migratedGuestComp: CompanionState = {
            ...savedGuest.companion,
            personaName:
              globalConfigRef.current.personaName &&
              globalConfigRef.current.personaName !== 'Tara' &&
              globalConfigRef.current.personaName !== 'Ishita' &&
              globalConfigRef.current.personaName !== 'Remi'
                ? globalConfigRef.current.personaName
                : savedGuest.companion.personaName === 'Tara' ||
                    savedGuest.companion.personaName === 'Ishita' ||
                    savedGuest.companion.personaName === 'Remi'
                  ? 'Rimi'
                  : savedGuest.companion.personaName,
            aiStatus:
              savedGuest.companion.aiStatus === 'typing'
                ? 'online'
                : savedGuest.companion.aiStatus,
          };
          const existingUserMsgCount = savedGuest.messages.filter((m) => m.sender === 'user').length;
          const syncedCount = Math.max(readGuestPreviewMsgCount(), existingUserMsgCount);
          writeGuestPreviewMsgCount(syncedCount);
          setGuestPreviewMsgCount(syncedCount);
          guestPreviewMsgCountRef.current = syncedCount;
          setUserProfile(migratedGuestUser);
          setCompanion(migratedGuestComp);
          setMessages(savedGuest.messages);
          setMemories(savedGuest.memories);
          setLocalTransactions(savedGuest.transactions || []);
          saveLocalChatVault(migratedGuestUser.uid, savedGuest.messages);
        } else if (autostart) {
          const uid = 'guest_preview_user';
          const guestUser = createDefaultUserProfile(
            uid,
            'Aarav',
            '1999-08-15',
            'hinglish',
            'founder@ishita.app',
            'super_admin',
          );
          const guestComp = createDefaultCompanionState(uid, globalConfigRef.current.personaName);
          const seedMsgs = createSeedMessages(uid, 'hinglish', guestUser.name);
          const syncedCount = readGuestPreviewMsgCount();
          setGuestPreviewMsgCount(syncedCount);
          guestPreviewMsgCountRef.current = syncedCount;
          setUserProfile(guestUser);
          setCompanion(guestComp);
          setMessages(seedMsgs);
          setMemories(createSeedMemories(uid));
          saveLocalChatVault(uid, seedMsgs);
        }
      }
      setAuthReady(true);
    });

    return unsub;
  }, []);

  // Subscribe to Firestore live memories + optional cloud-synced messages once auth + user profile doc are ready
  const firebaseUid = firebaseUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !isFirebaseSynced || !firebaseUid) return;
    const unsubMsgs = subscribeFirestoreMessages(firebaseUid, (remoteList) => {
      if (remoteList.length === 0) return;
      setMessages((prev) => {
        const merged = new Map<string, ChatMessage>();
        for (const m of prev) merged.set(m.id, m);
        for (const m of remoteList) merged.set(m.id, m);
        const sorted = Array.from(merged.values()).sort((a, b) => a.createdAt - b.createdAt);
        saveLocalChatVault(firebaseUid, sorted);
        return sorted;
      });
    });
    const unsubMems = subscribeFirestoreMemories(firebaseUid, (list) => {
      setMemories(list);
    });
    return () => {
      unsubMsgs();
      unsubMems();
    };
  }, [authReady, isFirebaseSynced, firebaseUid]);

  // Cleanup debounce & modal timers on unmount
  useEffect(() => {
    return () => {
      if (batchTimerRef.current) window.clearTimeout(batchTimerRef.current);
      if (guestModalTimerRef.current) window.clearTimeout(guestModalTimerRef.current);
    };
  }, []);

  const handleGoogleSignIn = async (opts: {
    name: string;
    dob: string;
    language: LanguagePref;
  }) => {
    const clearAuthErrorState = () => {
      setAuthError(null);
      setAuthErrorIsUnauthorizedDomain(false);
      setAuthErrorCopyText(null);
      setAuthErrorCopyLabel(null);
    };
    const applyMappedError = (mapped: ReturnType<typeof formatFirebaseAuthError>) => {
      setAuthError(mapped.message);
      setAuthErrorIsUnauthorizedDomain(mapped.isUnauthorizedDomain);
      setAuthErrorCopyText(mapped.copyText ?? null);
      setAuthErrorCopyLabel(mapped.copyLabel ?? null);
      if (userProfileRef.current?.uid === 'guest_preview_user') {
        setGuestSignInModalOpen(true);
      }
    };

    setAuthLoading(true);
    clearAuthErrorState();
    pendingOnboardRef.current = opts;
    savePendingGoogleOnboard(opts);
    const nativeApk = isNativeAndroidApp();

    try {
      // 1) Inside the Android APK: ALWAYS use true in-app Google Sign-In (native account picker dialog).
      //    Zero browser redirect, zero "localhost" unauthorized-domain error!
      if (nativeApk && hasNativeGoogleAuthPlugin()) {
        const nativeRes = await nativeGoogleSignIn(firebaseConfig.oAuthClientId);
        const credential = GoogleAuthProvider.credential(nativeRes.idToken);
        await signInWithCredential(auth, credential);
        setGuestSignInModalOpen(false);
        clearAuthErrorState();
        return;
      }

      // 2) Web browsers / AI Studio preview iframe: use popup first
      await signInWithPopup(auth, googleProvider);
      setGuestSignInModalOpen(false);
      clearAuthErrorState();
    } catch (err) {
      if (nativeApk && hasNativeGoogleAuthPlugin()) {
        const errCode =
          err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
            ? (err as { code: string }).code
            : '';
        if (errCode.startsWith('auth/')) {
          applyMappedError(formatFirebaseAuthError(err, undefined, { isNativeApk: true }));
        } else {
          applyMappedError(formatNativeGoogleAuthError(err));
        }
        return;
      }

      const mapped = formatFirebaseAuthError(err, undefined, { isNativeApk: nativeApk });
      // NEVER redirect out to external browser inside Android APK WebView
      if (!nativeApk && mapped.shouldFallbackToRedirect && !isInCrossOriginIframe()) {
        try {
          setAuthError(mapped.message);
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          const redirectMapped = formatFirebaseAuthError(redirectErr);
          applyMappedError(redirectMapped);
          showNotice(redirectMapped.message);
        }
      } else {
        applyMappedError(mapped);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGuestContinue = (opts: {
    name: string;
    dob: string;
    language: LanguagePref;
  }) => {
    const uid = 'guest_preview_user';
    const guestUser = createDefaultUserProfile(
      uid,
      opts.name,
      opts.dob,
      opts.language,
      'founder@ishita.app',
      'super_admin',
    );
    const guestComp = createDefaultCompanionState(uid, globalConfigRef.current.personaName);
    const seedMsgs = createSeedMessages(uid, opts.language, guestUser.name);
    const seedMems = createSeedMemories(uid);
    const existingCount = readGuestPreviewMsgCount();
    setGuestPreviewMsgCount(existingCount);
    guestPreviewMsgCountRef.current = existingCount;
    setAuthError(null);
    setAuthErrorIsUnauthorizedDomain(false);
    setAuthErrorCopyText(null);
    setAuthErrorCopyLabel(null);
    setUserProfile(guestUser);
    setCompanion(guestComp);
    setMessages(seedMsgs);
    setMemories(seedMems);
    saveLocalChatVault(uid, seedMsgs);
  };

  const handleSignOut = async () => {
    if (firebaseUser) {
      await signOut(auth);
    }
    if (isNativeAndroidApp()) {
      await nativeGoogleSignOut();
    }
    localStorage.removeItem(GUEST_STORAGE_KEY);
    clearPendingGoogleOnboard();
    setGuestSignInModalOpen(false);
    setAuthError(null);
    setAuthErrorIsUnauthorizedDomain(false);
    setAuthErrorCopyText(null);
    setAuthErrorCopyLabel(null);
    setActivePage('chat');
    setUserProfile(null);
    setCompanion(null);
    setMessages([]);
    setMemories([]);
    setLocalTransactions([]);
  };

  // Helper: persist message locally-first on user's phone; mirror to Firestore only if cloud sync enabled or safety-flagged
  const appendMessage = useCallback(
    async (msg: ChatMessage, forceCloudMirror = false) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        const next = [...prev, msg];
        saveLocalChatVault(msg.uid, next);
        return next;
      });
      const shouldMirrorToCloud =
        forceCloudMirror ||
        Boolean(userProfileRef.current?.chatCloudSyncEnabled) ||
        !globalConfigRef.current.localFirstChatDefault;
      if (isFirebaseSynced && firebaseUser && shouldMirrorToCloud) {
        await writeMessageToFirestore(firebaseUser.uid, msg).catch(() => {});
      }
    },
    [firebaseUser, isFirebaseSynced],
  );

  const patchMessage = useCallback(
    async (
      msgId: string,
      fields: {
        status?: 'sent' | 'delivered' | 'seen';
        reactionUser?: string | null;
        reactionAi?: string | null;
      },
    ) => {
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === msgId ? { ...m, ...fields } : m));
        if (userProfileRef.current?.uid) {
          saveLocalChatVault(userProfileRef.current.uid, next);
        }
        return next;
      });
      const shouldMirrorToCloud =
        Boolean(userProfileRef.current?.chatCloudSyncEnabled) ||
        !globalConfigRef.current.localFirstChatDefault;
      if (isFirebaseSynced && firebaseUser && shouldMirrorToCloud) {
        await updateMessageInFirestore(firebaseUser.uid, msgId, fields).catch(() => {});
      }
    },
    [firebaseUser, isFirebaseSynced],
  );

  // Natural idle-offline drift: Ishita isn't permanently glued to Online — after ~55s quiet she shows Last Seen
  const scheduleIdleOfflineDrift = useCallback(() => {
    if (autoOfflineTimerRef.current) {
      window.clearTimeout(autoOfflineTimerRef.current);
      autoOfflineTimerRef.current = null;
    }
    autoOfflineTimerRef.current = window.setTimeout(() => {
      autoOfflineTimerRef.current = null;
      const cur = companionRef.current;
      if (
        !cur ||
        cur.aiStatus !== 'online' ||
        processingBatchRef.current ||
        pendingBatchRef.current.length > 0
      ) {
        return;
      }
      const awayAt = Date.now();
      setCompanion((c) => (c && c.aiStatus === 'online' ? { ...c, aiStatus: 'offline', lastSeenAt: awayAt } : c));
      if (isFirebaseSynced && firebaseUser) {
        void updateCompanionFieldsInFirestore(firebaseUser.uid, {
          aiStatus: 'offline',
          lastSeenAt: new Date(awayAt),
        }).catch(() => {});
      }
    }, IDLE_AUTO_OFFLINE_MS);
  }, [firebaseUser, isFirebaseSynced]);

  useEffect(() => {
    return () => {
      if (autoOfflineTimerRef.current) {
        window.clearTimeout(autoOfflineTimerRef.current);
      }
    };
  }, []);

  // Flush queued burst of 1–5 consecutive user messages to Ishita with realistic Online -> Blue Tick -> Typing -> Excuse flow
  const flushPendingUserBatch = useCallback(async () => {
    if (processingBatchRef.current) return;
    if (pendingBatchRef.current.length === 0) return;

    const currentUser = userProfileRef.current;
    const currentCompanion = companionRef.current;
    if (!currentUser || !currentCompanion) return;

    // If manually held offline by the user's Offline Test toggle, keep messages Delivered (grey ✓✓) until brought back online!
    if (manualOfflineHoldRef.current) {
      return;
    }

    if (autoOfflineTimerRef.current) {
      window.clearTimeout(autoOfflineTimerRef.current);
      autoOfflineTimerRef.current = null;
    }

    processingBatchRef.current = true;
    const batch = pendingBatchRef.current.splice(0, MAX_USER_BURST_MESSAGES);
    const batchTexts = batch.map((m) => m.text);
    const lastUserMsg = batch[batch.length - 1];
    const now = Date.now();
    const cameFromOffline =
      wasOfflineBeforeBatchRef.current || currentCompanion.aiStatus === 'offline';
    wasOfflineBeforeBatchRef.current = false;

    try {
      // Evaluate Man-Abhiman & realistic offline -> online -> blue tick arrival plan (<= 7-8s total)
      const sulkEval = evaluateSulkingState({
        lastGiftAt: currentCompanion.lastGiftAt,
        createdAt: currentCompanion.createdAt,
        now,
        aiMood: currentCompanion.aiMood,
        userMessage: batchTexts.join(' '),
        sulkingApologyCount: currentCompanion.sulkingApologyCount,
      });

      const arrivalPlan = computeOfflineArrivalPlan({
        aiStatus: cameFromOffline ? 'offline' : currentCompanion.aiStatus,
        totalMessages: currentCompanion.totalMessages,
        seedNumber: now,
      });

      if (arrivalPlan.shouldShowDeliveredWait && arrivalPlan.deliveredToOnlineMs > 0) {
        // Ensure messages display grey double tick (delivered) while header still shows Last Seen / away
        await Promise.all(batch.map((m) => patchMessage(m.id, { status: 'delivered' })));
        await sleep(arrivalPlan.deliveredToOnlineMs);
        if (manualOfflineHoldRef.current) {
          // User manually locked offline mid-wait — put batch back and stop cleanly
          pendingBatchRef.current.unshift(...batch);
          return;
        }
      }

      // Step 1: Ishita comes Online FIRST (header flips Last seen -> Online)
      setCompanion((c) => (c ? { ...c, aiStatus: 'online', lastSeenAt: Date.now() } : c));

      // Step 2: Brief glance -> double ticks turn blue (Seen ✓✓) while Ishita stays Online to READ
      await sleep(arrivalPlan.onlineToSeenMs);
      await Promise.all(batch.map((m) => patchMessage(m.id, { status: 'seen' })));

      // Step 2.2: Paid Photo Request Detection (uses admin-added hosted URLs, locked until PayZapi UPI unlock)
      if (detectPhotoRequestIntent(batchTexts.join(' '))) {
        const photoCatalog = await fetchPaidPhotoCatalog(currentUser.uid);
        if (photoCatalog.length > 0) {
          const alreadySentIds = messagesRef.current
            .map((m) => m.paidPhotoId)
            .filter((v): v is string => typeof v === 'string' && v.length > 0);
          const picked = pickNextPaidPhoto(photoCatalog, alreadySentIds, now);
          if (picked) {
            const localUnlocked = new Set(loadLocalUnlockedPhotoIds(currentUser.uid));
            const alreadyUnlocked = picked.unlocked || localUnlocked.has(picked.id);
            const resolvedUrl = alreadyUnlocked
              ? picked.imageUrl || (await fetchUnlockedPhotoUrl(picked.id, currentUser.uid))
              : null;

            setIsTyping(true);
            await sleep(750);
            const aiPhotoMsg: ChatMessage = {
              id: safeId('msg'),
              uid: currentUser.uid,
              sender: 'ai',
              text: resolvedUrl
                ? buildPhotoUnlockedReply({
                    language: currentUser.languagePref,
                    photoTitle: picked.title,
                  })
                : buildLockedPhotoReply({
                    language: currentUser.languagePref,
                    photoTitle: picked.title,
                    priceInr: picked.priceInr,
                  }),
              paidPhotoId: picked.id,
              paidPhotoTitle: picked.title,
              paidPhotoPriceInr: picked.priceInr,
              paidPhotoCaption: picked.caption || null,
              paidPhotoUrl: resolvedUrl,
              status: 'seen',
              createdAt: Date.now(),
            };
            await appendMessage(aiPhotoMsg);
            setIsTyping(false);
            return;
          }
        }
      }

      // Step 2.5: High-IQ Mathematical Reading Phase (runs /api/chat in parallel while she silently reads!)
      // User sees Online + blue ✓✓ ticks (NOT Typing) until reading time completes.
      const readingDelayMs = computeHighIqReadingDelayMs(batchTexts);
      const readStartMs = Date.now();

      const recentReactions = messagesRef.current
        .filter((m) => m.sender === 'ai' && m.reactionUser)
        .slice(-4)
        .map((m) => `[User reacted ${m.reactionUser} to your message: "${m.text}"]`);

      const replyCtx = batch.find((m) => m.replyToText)?.replyToText || null;
      const offlineExcuseHint =
        cameFromOffline || arrivalPlan.includeExcuseHint ? pickNaturalExcuseHint(now) : null;
      turnCounterRef.current += 1;

      // Exclude current batch messages from prior history so the latest user message is never duplicated
      const batchIds = new Set(batch.map((m) => m.id));
      const cleanHistory = messagesRef.current
        .filter((m) => !batchIds.has(m.id))
        .slice(-36)
        .map((m) => ({
          sender: m.sender,
          text: m.text,
        }));

      const giftHint = shouldWeaveGiftHint({
        turnIndex: turnCounterRef.current,
        lastGiftAt: currentCompanion.lastGiftAt,
        now,
      })
        ? buildGiftHintInstruction(currentUser.languagePref)
        : null;

      const currentIsSuperAdmin = isSuperAdminUser({
        email: firebaseUser?.email || currentUser.email,
        role: currentUser.role,
      });

      const payloadJson = JSON.stringify({
        userId: currentUser.uid,
        isSuperAdmin: currentIsSuperAdmin,
        message: batchTexts[batchTexts.length - 1],
        messages: batchTexts,
        replyContext: replyCtx,
        personaName: currentCompanion.personaName,
        userName: currentUser.name,
        language: currentUser.languagePref,
        bondLevel: currentCompanion.bondLevel,
        aiMood: sulkEval.nextMood,
        memories: memoriesRef.current.slice(0, 40).map((m) => m.summary),
        recentReactions,
        spicyModeEnabled: currentCompanion.spicyModeEnabled,
        sulkyHint: sulkEval.sulkyPromptHint,
        offlineExcuseHint,
        giftHint,
        turnIndex: turnCounterRef.current,
        localHour: new Date().getHours(),
        history: cleanHistory,
      });

      // Native In-App Offline AI routing (when user activates Offline Chat or loses internet with a saved model)
      const activeOfflineSnap = getOfflineEngineSnapshot();
      const cachedOfflineModel = activeOfflineSnap.activeModelId
        ? OFFLINE_GGUF_CATALOG.find(
            (m) =>
              m.id === activeOfflineSnap.activeModelId &&
              activeOfflineSnap.cachedUrls.includes(m.downloadUrl),
          ) || null
        : OFFLINE_GGUF_CATALOG.find((m) =>
            activeOfflineSnap.cachedUrls.includes(m.downloadUrl),
          ) || null;
      const shouldUseOfflineFirst = Boolean(
        cachedOfflineModel &&
          (activeOfflineSnap.offlineModeEnabled ||
            (typeof navigator !== 'undefined' && navigator.onLine === false)),
      );

      let data: StructuredChatResponse | null = null;
      let hitDailyLimit429 = false;
      let usedLocalOfflineAi = false;

      if (shouldUseOfflineFirst && cachedOfflineModel) {
        setIsTyping(true);
        setCompanion((c) => (c ? { ...c, aiStatus: 'typing' } : c));
        const localReplies = await generateOfflineChatReply({
          model: cachedOfflineModel,
          personaName: currentCompanion.personaName,
          userName: currentUser.name,
          language: currentUser.languagePref,
          history: cleanHistory,
          latestUserMessages: batchTexts,
        });
        setIsTyping(false);
        if (localReplies && localReplies.length > 0) {
          usedLocalOfflineAi = true;
          data = {
            replies: localReplies,
            reaction_to_user: null,
            trigger_call: false,
            mood_delta: 0,
            active_provider: 'local-offline',
            active_model: cachedOfflineModel.id,
          };
        }
      }

      if (!data) {
        // Reliable 2-attempt delivery (17s timeout per attempt + 650ms retry) so messages never go silently unanswered
        for (let attempt = 0; attempt < 2; attempt++) {
          const chatController = new AbortController();
          const chatTimeout = window.setTimeout(() => chatController.abort(), 17_000);
          try {
            const authHeaders = await getAuthHeaders();
            const response = await fetch(apiUrl('/api/chat'), {
              method: 'POST',
              signal: chatController.signal,
              headers: { 'Content-Type': 'application/json', ...authHeaders },
              body: payloadJson,
            });
            if (response.status === 429) {
              hitDailyLimit429 = true;
              try {
                const limitBody = (await response.json()) as {
                  monetization?: MonetizationStateSnapshot;
                };
                if (limitBody.monetization) {
                  setMonetizationState(limitBody.monetization);
                }
              } catch {
                // ignore parse error
              }
              break;
            }
            if (response.ok) {
              const parsed = (await response.json()) as StructuredChatResponse & {
                monetization?: MonetizationStateSnapshot;
              };
              if (parsed?.monetization) {
                setMonetizationState(parsed.monetization);
              }
              if (Array.isArray(parsed?.replies) && parsed.replies.length > 0) {
                data = parsed;
                break;
              }
            }
          } catch {
            // retry once on transient abort/network hiccup
          } finally {
            window.clearTimeout(chatTimeout);
          }
          if (attempt === 0) {
            await sleep(650);
          }
        }
      }

      // Automatic offline fallback if cloud API failed and user already has a model saved on device
      if (!data && !hitDailyLimit429 && !usedLocalOfflineAi && cachedOfflineModel) {
        setIsTyping(true);
        setCompanion((c) => (c ? { ...c, aiStatus: 'typing' } : c));
        const fallbackLocal = await generateOfflineChatReply({
          model: cachedOfflineModel,
          personaName: currentCompanion.personaName,
          userName: currentUser.name,
          language: currentUser.languagePref,
          history: cleanHistory,
          latestUserMessages: batchTexts,
        });
        setIsTyping(false);
        if (fallbackLocal && fallbackLocal.length > 0) {
          usedLocalOfflineAi = true;
          data = {
            replies: fallbackLocal,
            reaction_to_user: null,
            trigger_call: false,
            mood_delta: 0,
            active_provider: 'local-offline',
            active_model: cachedOfflineModel.id,
          };
        }
      }

      if (hitDailyLimit429) {
        showNotice('আজকের ফ্রি চ্যাট লিমিট শেষ! 5টি অ্যাড দেখে +10 মেসেজ আনলক করো বা আপগ্রেড করো।');
        setRewardedAdsOpen(true);
        return;
      }

      if (!data) {
        data = buildWarmChatFallback(currentUser.languagePref, currentUser.name);
      }

      const elapsedSinceReadStart = Date.now() - readStartMs;
      if (elapsedSinceReadStart < readingDelayMs) {
        await sleep(readingDelayMs - elapsedSinceReadStart);
      }
      const excessApiWaitMs = Math.max(0, elapsedSinceReadStart - readingDelayMs);

      // Pop emoji reaction onto the latest user message (if it wasn't unsent while reading)
      if (data.reaction_to_user && messagesRef.current.some((m) => m.id === lastUserMsg.id)) {
        await patchMessage(lastUserMsg.id, {
          status: 'seen',
          reactionAi: data.reaction_to_user,
        });
      }

      // Step 3: World-Class Fast Mobile Typing Phase — mathematically paced to each reply bubble's length!
      const replies = data.replies && data.replies.length > 0 ? data.replies : ['Accha suno!'];
      for (let i = 0; i < replies.length; i++) {
        setIsTyping(true);
        setCompanion((c) => (c ? { ...c, aiStatus: 'typing' } : c));
        const waitMs = computeProMobileTypingDelayMs(
          replies[i],
          i,
          i === 0 ? excessApiWaitMs : 0,
        );
        await sleep(waitMs);
        setIsTyping(false);

        const aiMsg: ChatMessage = {
          id: safeId('msg_a'),
          uid: currentUser.uid,
          sender: 'ai',
          text: replies[i],
          status: 'seen',
          reactionUser: null,
          reactionAi: null,
          createdAt: Date.now(),
        };
        await appendMessage(aiMsg);
        if (i < replies.length - 1) {
          await sleep(260);
        }
      }

      // If Free-tier user is nearing their daily message limit (3 left / 1 left), gently remind in-character
      const queuedReminder = pendingQuotaReminderRef.current;
      if (queuedReminder) {
        pendingQuotaReminderRef.current = null;
        await sleep(420);
        await appendMessage({
          id: safeId('msg_q'),
          uid: currentUser.uid,
          sender: 'ai',
          text: queuedReminder,
          isQuotaReminder: true,
          status: 'seen',
          reactionUser: null,
          reactionAi: null,
          createdAt: Date.now(),
        });
      }

      // Update companion mood, bond XP, and save extracted memory fact
      const xpGain = Math.max(2, 5 + (data.mood_delta || 0) * 2);
      const latestComp = companionRef.current || currentCompanion;
      const nextPoints = Math.min(100000, latestComp.bondPoints + xpGain);
      const nextLevel = computeBondLevel(nextPoints);
      const nextTotal = latestComp.totalMessages + batch.length + replies.length;

      setCompanion((c) =>
        c
          ? {
              ...c,
              aiStatus: manualOfflineHoldRef.current ? 'offline' : 'online',
              lastSeenAt: Date.now(),
              aiMood: sulkEval.nextMood,
              bondPoints: nextPoints,
              bondLevel: nextLevel,
              lastUserMsgAt: now,
              sulkingApologyCount: sulkEval.nextApologyCount,
              totalMessages: nextTotal,
            }
          : c,
      );

      if (isFirebaseSynced && firebaseUser) {
        void updateCompanionFieldsInFirestore(firebaseUser.uid, {
          aiStatus: manualOfflineHoldRef.current ? 'offline' : 'online',
          lastSeenAt: new Date(),
          aiMood: sulkEval.nextMood,
          bondPoints: nextPoints,
          bondLevel: nextLevel,
          lastUserMsgAt: new Date(now),
          sulkingApologyCount: sulkEval.nextApologyCount,
          totalMessages: nextTotal,
        }).catch(() => {});
      }

      if (data.memory_fact) {
        const normalizedFact = data.memory_fact.trim().toLowerCase().replace(/\s+/g, ' ');
        const alreadySaved = memoriesRef.current.some(
          (m) => m.summary.trim().toLowerCase().replace(/\s+/g, ' ') === normalizedFact,
        );
        if (!alreadySaved) {
          const mem: MemoryItem = {
            id: safeId('mem'),
            uid: currentUser.uid,
            type: 'fact',
            summary: data.memory_fact.trim(),
            importanceScore: 8,
            giftId: null,
            createdAt: Date.now(),
          };
          setMemories((prev) => [mem, ...prev].slice(0, 120));
          if (isFirebaseSynced && firebaseUser) {
            void writeMemoryToFirestore(firebaseUser.uid, mem).catch(() => {});
          }
        }
      }

      if (sulkEval.resolvedNow) {
        showNotice(`${currentCompanion.personaName}'s sulking melted away!`);
      }

      if (data.trigger_call) {
        await sleep(750);
        setIncomingCallReason(`${currentCompanion.personaName} is calling you right now...`);
        setCallPhase('incoming');
      }
    } catch {
      setIsTyping(false);
      setCompanion((c) => (c && c.aiStatus === 'typing' ? { ...c, aiStatus: 'online' } : c));
      const fallback = buildWarmChatFallback(currentUser.languagePref, currentUser.name);
      await appendMessage({
        id: safeId('msg_a'),
        uid: currentUser.uid,
        sender: 'ai',
        text: fallback.replies[0],
        status: 'seen',
        reactionUser: null,
        reactionAi: null,
        createdAt: Date.now(),
      });
    } finally {
      processingBatchRef.current = false;
      // After the 5th Instant Preview reply arrives, show the Google Sign-In popup smoothly
      if (openGuestModalAfterBatchRef.current) {
        openGuestModalAfterBatchRef.current = false;
        if (guestModalTimerRef.current) {
          window.clearTimeout(guestModalTimerRef.current);
          guestModalTimerRef.current = null;
        }
        window.setTimeout(() => {
          if (
            isGuestPreviewSession({
              uid: userProfileRef.current?.uid,
              hasFirebaseUser: Boolean(auth.currentUser),
            })
          ) {
            setGuestSignInModalOpen(true);
          }
        }, 650);
      }
      // If the user sent more messages while Rimi was replying, process them next!
      if (pendingBatchRef.current.length > 0 && !manualOfflineHoldRef.current) {
        if (batchTimerRef.current) window.clearTimeout(batchTimerRef.current);
        batchTimerRef.current = window.setTimeout(() => {
          batchTimerRef.current = null;
          void flushPendingUserBatchRef.current();
        }, 550);
      } else if (!manualOfflineHoldRef.current) {
        // After chatting goes quiet, naturally drift back to Offline (Last seen ...)
        scheduleIdleOfflineDrift();
      }
    }
  }, [appendMessage, firebaseUser, isFirebaseSynced, patchMessage, scheduleIdleOfflineDrift, showNotice]);

  useEffect(() => {
    flushPendingUserBatchRef.current = flushPendingUserBatch;
  }, [flushPendingUserBatch]);

  // Core Hyper-Realistic Multi-Send Message Handler (supports 4–5 consecutive rapid sends + strict offline Sent hold)
  const handleSendMessage = async (
    rawText: string,
    extra?: { isVoiceNote?: boolean; audioDurationSec?: number },
  ) => {
    const currentUser = userProfileRef.current;
    const currentComp = companionRef.current;
    if (!currentUser || !currentComp) return;

    // Instant Preview strict 5-message limit (applies before super-admin preview shortcut)
    const isCurrentGuest = isGuestPreviewSession({
      uid: currentUser.uid,
      hasFirebaseUser: Boolean(firebaseUser),
    });
    if (isCurrentGuest && guestPreviewMsgCountRef.current >= GUEST_PREVIEW_MAX_MESSAGES) {
      setGuestSignInModalOpen(true);
      return;
    }

    const currentIsSuperAdmin = isSuperAdminUser({
      email: firebaseUser?.email || currentUser.email,
      role: currentUser.role,
    });

    if (currentUser.accountStatus === 'blocked' && !currentIsSuperAdmin) {
      showNotice('Your account is currently restricted by Safety Moderation.');
      return;
    }

    if (globalConfigRef.current.maintenanceMode && !currentIsSuperAdmin) {
      showNotice(`${effectivePersonaName} is taking a short maintenance break. Please check back shortly.`);
      return;
    }

    // 6-hour rolling chat limit check across all plans (Super Admins bypass all caps)
    const checkNow = Date.now();
    const normalizedQuota = normalizeQuotaWindow(quotaWindowRef.current, checkNow);
    if (normalizedQuota.windowStartMs !== quotaWindowRef.current.windowStartMs) {
      quotaWindowRef.current = normalizedQuota;
      setQuotaWindow(normalizedQuota);
      saveQuotaWindow(currentUser.uid, normalizedQuota);
    }

    const preSnap = getQuotaSnapshot({
      state: normalizedQuota,
      planTier: currentUser.planTier,
      isSuperAdmin: currentIsSuperAdmin,
      now: checkNow,
    });
    if (preSnap.msgExhausted) {
      const latestMsg = messagesRef.current[messagesRef.current.length - 1];
      const limitMsg = buildEmotionalChatLimitMessage({
        language: currentUser.languagePref,
        userName: currentUser.name,
        remaining: 0,
        blocked: true,
        msUntilReset: preSnap.msUntilReset,
      });
      if (!latestMsg?.isQuotaReminder) {
        await appendMessage({
          id: safeId('msg_qcap'),
          uid: currentUser.uid,
          sender: 'ai',
          text: limitMsg,
          isQuotaReminder: true,
          status: 'seen',
          reactionUser: null,
          reactionAi: null,
          createdAt: checkNow,
        });
      }
      showNotice(
        `6-hour chat limit reached (${preSnap.msgUsed}/${preSnap.msgLimit}). Watch 5 ads for +${CHAT_AD_REWARD_MESSAGES} messages or upgrade!`,
      );
      setRewardedAdsOpen(true);
      return;
    }

    // Creepy-User & Abuse Safety Radar check
    const creep = evaluateCreepSafetyRisk(rawText);

    const now = Date.now();
    const userMsgId = safeId('msg_u');
    const userMsg: ChatMessage = {
      id: userMsgId,
      uid: currentUser.uid,
      sender: 'user',
      text: rawText.slice(0, 500),
      isVoiceNote: Boolean(extra?.isVoiceNote),
      audioDurationSec: extra?.audioDurationSec || 0,
      giftId: null,
      replyToText: replyTarget ? replyTarget.text.slice(0, 180) : null,
      replyToSender: replyTarget ? replyTarget.sender : null,
      reactionUser: null,
      reactionAi: null,
      status: 'sent', // Always starts as single-tick Sent!
      createdAt: now,
    };

    if (replyTarget) setReplyTarget(null);
    // Normal chats stay local on phone; safety-flagged messages mirror to Firestore for moderation
    await appendMessage(userMsg, creep.flagged);

    // Track Instant Preview message count persistently (survives refresh & message deletion)
    if (isCurrentGuest) {
      const nextGuestCount = guestPreviewMsgCountRef.current + 1;
      guestPreviewMsgCountRef.current = nextGuestCount;
      setGuestPreviewMsgCount(nextGuestCount);
      writeGuestPreviewMsgCount(nextGuestCount);
      if (nextGuestCount >= GUEST_PREVIEW_MAX_MESSAGES) {
        openGuestModalAfterBatchRef.current = true;
        if (guestModalTimerRef.current) window.clearTimeout(guestModalTimerRef.current);
        guestModalTimerRef.current = window.setTimeout(() => {
          guestModalTimerRef.current = null;
          if (
            isGuestPreviewSession({
              uid: userProfileRef.current?.uid,
              hasFirebaseUser: Boolean(auth.currentUser),
            })
          ) {
            openGuestModalAfterBatchRef.current = false;
            setGuestSignInModalOpen(true);
          }
        }, 4500);
      }
    }

    let nextRiskScore = currentUser.riskScore || 0;
    let nextFlagCount = currentUser.flagCount || 0;
    let autoBlockedNow = false;
    let autoBlockReason: string | null = null;

    if (creep.flagged && creep.category) {
      nextRiskScore = Math.min(100, nextRiskScore + creep.riskDelta);
      nextFlagCount += 1;
      const flagRecord: SafetyFlagRecord = {
        id: safeId('flag'),
        uid: currentUser.uid,
        userName: currentUser.name,
        severity: creep.severity,
        category: creep.category,
        riskDelta: creep.riskDelta,
        excerpt: rawText.slice(0, 260),
        resolved: false,
        createdAt: now,
      };
      void writeSafetyFlagToFirestore(flagRecord, isFirebaseSynced);

      if (
        shouldAutoBlockUser({
          nextRiskScore,
          nextFlagCount,
          autoBlockEnabled: globalConfigRef.current.autoBlockHighRisk,
          autoBlockThreshold: globalConfigRef.current.autoBlockThreshold,
          isSuperAdmin: currentIsSuperAdmin,
        })
      ) {
        autoBlockedNow = true;
        autoBlockReason = `Auto-blocked by Safety Radar: ${creep.reason || 'High-risk behavior'}`;
      }
    }

    const nextDailyCount = currentUser.dailyMsgCount + 1;
    setUserProfile((u) =>
      u
        ? {
            ...u,
            dailyMsgCount: nextDailyCount,
            lastActiveAt: now,
            riskScore: nextRiskScore,
            flagCount: nextFlagCount,
            ...(autoBlockedNow
              ? { accountStatus: 'blocked' as const, blockReason: autoBlockReason }
              : {}),
          }
        : u,
    );
    if (isFirebaseSynced && firebaseUser) {
      const userPatch: Record<string, unknown> = {
        dailyMsgCount: nextDailyCount,
      };
      if (creep.flagged) {
        userPatch.riskScore = nextRiskScore;
        userPatch.flagCount = nextFlagCount;
      }
      void updateUserFieldsInFirestore(firebaseUser.uid, userPatch).catch(() => {});
    }

    if (autoBlockedNow) {
      showNotice('Account restricted due to repeated safety violations.');
      return;
    }

    // Update 6-hour rolling quota state & queue emotional plea if only 1-2 messages remain
    const nextQuotaWindow: QuotaWindowState = {
      ...normalizedQuota,
      msgUsed: normalizedQuota.msgUsed + 1,
    };
    quotaWindowRef.current = nextQuotaWindow;
    setQuotaWindow(nextQuotaWindow);
    saveQuotaWindow(currentUser.uid, nextQuotaWindow);

    const postSnap = getQuotaSnapshot({
      state: nextQuotaWindow,
      planTier: currentUser.planTier,
      isSuperAdmin: currentIsSuperAdmin,
      now,
    });
    if (!postSnap.isUnlimited && (postSnap.msgRemaining === 2 || postSnap.msgRemaining === 1)) {
      pendingQuotaReminderRef.current = buildEmotionalChatLimitMessage({
        language: currentUser.languagePref,
        userName: currentUser.name,
        remaining: postSnap.msgRemaining,
        blocked: false,
        msUntilReset: postSnap.msUntilReset,
      });
    }

    // Record latest user message time immediately so proactive single-ping wait unlocks
    setCompanion((c) => (c ? { ...c, lastUserMsgAt: now } : c));

    // Queue this message into the active batch
    pendingBatchRef.current.push(userMsg);

    // Stage 1 -> Stage 2: Sent (single tick ✓) -> Delivered (double grey tick ✓✓, NOT blue yet!)
    window.setTimeout(() => {
      const latest = messagesRef.current.find((m) => m.id === userMsgId);
      if (latest && latest.status === 'sent') {
        void patchMessage(userMsgId, { status: 'delivered' });
      }
    }, 240);

    // Manual Offline Test Hold: stay Delivered (grey ✓✓) until user brings Ishita online
    if (manualOfflineHoldRef.current) {
      wasOfflineBeforeBatchRef.current = true;
      return;
    }

    // Track whether Ishita was naturally offline when this user message arrived
    if (currentComp.aiStatus === 'offline') {
      wasOfflineBeforeBatchRef.current = true;
    }

    // Allow user to fire 4–5 rapid consecutive messages before Ishita wakes/reads & replies to the burst
    if (batchTimerRef.current) {
      window.clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }

    if (pendingBatchRef.current.length >= MAX_USER_BURST_MESSAGES) {
      void flushPendingUserBatchRef.current();
    } else {
      batchTimerRef.current = window.setTimeout(() => {
        batchTimerRef.current = null;
        void flushPendingUserBatchRef.current();
      }, 1350);
    }
  };

  // Toggle Offline Mode (demonstrates strict no-instant-Seen hold + waking up with real-life excuse)
  const handleToggleOfflineMode = async () => {
    const currentComp = companionRef.current;
    if (!currentComp) return;

    if (currentComp.aiStatus !== 'offline') {
      manualOfflineHoldRef.current = true;
      if (batchTimerRef.current) {
        window.clearTimeout(batchTimerRef.current);
        batchTimerRef.current = null;
      }
      if (autoOfflineTimerRef.current) {
        window.clearTimeout(autoOfflineTimerRef.current);
        autoOfflineTimerRef.current = null;
      }
      const lockTime = Date.now();
      setIsTyping(false);
      setCompanion((c) =>
        c ? { ...c, aiStatus: 'offline', lastSeenAt: lockTime } : c,
      );
      if (isFirebaseSynced && firebaseUser) {
        void updateCompanionFieldsInFirestore(firebaseUser.uid, {
          aiStatus: 'offline',
          lastSeenAt: new Date(lockTime),
        }).catch(() => {});
      }
      showNotice(
        `${currentComp.personaName} is offline now — messages will stay Delivered (✓✓) until she returns.`,
      );
    } else {
      manualOfflineHoldRef.current = false;
      wasOfflineBeforeBatchRef.current = true;
      const now = Date.now();
      setCompanion((c) => (c ? { ...c, aiStatus: 'online', lastSeenAt: now } : c));
      if (isFirebaseSynced && firebaseUser) {
        void updateCompanionFieldsInFirestore(firebaseUser.uid, {
          aiStatus: 'online',
          lastSeenAt: new Date(now),
        }).catch(() => {});
      }
      showNotice(`${currentComp.personaName} came back online!`);
      if (pendingBatchRef.current.length > 0) {
        window.setTimeout(() => {
          void flushPendingUserBatchRef.current();
        }, 450);
      } else {
        scheduleIdleOfflineDrift();
      }
    }
  };

  // Voice Note recording -> Server transcription (Groq Whisper / Gemini) -> sends as voice note message
  const handleSendVoiceNote = async (blob: Blob, durationSec: number) => {
    if (
      isGuestPreviewSession({
        uid: userProfileRef.current?.uid,
        hasFirebaseUser: Boolean(firebaseUser),
      }) &&
      guestPreviewMsgCountRef.current >= GUEST_PREVIEW_MAX_MESSAGES
    ) {
      setGuestSignInModalOpen(true);
      return;
    }
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = String(reader.result || '');
          resolve(result.includes(',') ? result.split(',')[1] : result);
        };
        reader.onerror = () => reject(new Error('File read failed'));
        reader.readAsDataURL(blob);
      });

      const curUser = userProfileRef.current;
      const res = await fetch(apiUrl('/api/transcribe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: blob.type || 'audio/webm',
          language: curUser?.languagePref,
        }),
      });

      let transcript = 'Voice note sent';
      if (res.ok) {
        const data = (await res.json()) as { transcript?: string };
        if (data.transcript) transcript = data.transcript;
      }
      await handleSendMessage(transcript, { isVoiceNote: true, audioDurationSec: durationSec });
    } catch {
      showNotice('Could not transcribe voice note. Please try again.');
    }
  };

  const stopActiveVoicePlayback = useCallback(() => {
    voicePlaybackTokenRef.current += 1;
    if (voiceFallbackTimerRef.current) {
      window.clearTimeout(voiceFallbackTimerRef.current);
      voiceFallbackTimerRef.current = null;
    }
    if (activeVoiceAudioRef.current) {
      activeVoiceAudioRef.current.onended = null;
      activeVoiceAudioRef.current.onerror = null;
      activeVoiceAudioRef.current.pause();
      activeVoiceAudioRef.current = null;
    }
    if (voiceAudioCtxRef.current) {
      void voiceAudioCtxRef.current.close().catch(() => {});
      voiceAudioCtxRef.current = null;
    }
    voiceAnalyserRef.current = null;
    voiceFreqBinsRef.current = null;
    voicePlaybackMetaRef.current = null;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setLoadingVoiceMessageId(null);
    setPlayingMessageId(null);
  }, []);

  useEffect(() => {
    return () => {
      if (voiceFallbackTimerRef.current) {
        window.clearTimeout(voiceFallbackTimerRef.current);
      }
      activeVoiceAudioRef.current?.pause();
      if (voiceAudioCtxRef.current) {
        void voiceAudioCtxRef.current.close().catch(() => {});
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const getVoicePlaybackTelemetry = useCallback((): VoicePlaybackTelemetry | null => {
    const meta = voicePlaybackMetaRef.current;
    const audio = activeVoiceAudioRef.current;

    if (audio && meta?.mode === 'audio') {
      const duration =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : meta.durationSec;
      const current = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      const progress = duration > 0 ? Math.max(0, Math.min(1, current / duration)) : 0;

      let frequencyBins: Uint8Array | null = null;
      if (voiceAnalyserRef.current && voiceFreqBinsRef.current) {
        voiceAnalyserRef.current.getByteFrequencyData(voiceFreqBinsRef.current);
        frequencyBins = voiceFreqBinsRef.current;
      }

      return {
        progress,
        currentTimeSec: current,
        durationSec: duration,
        frequencyBins,
        seekTo: (ratio: number) => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = Math.max(0, Math.min(audio.duration - 0.05, ratio * audio.duration));
          }
        },
      };
    }

    if (meta && meta.mode === 'speech') {
      const elapsedSec = Math.max(0, (performance.now() - meta.startedAtMs) / 1000);
      const duration = Math.max(1.5, meta.durationSec);
      return {
        progress: Math.max(0, Math.min(1, elapsedSec / duration)),
        currentTimeSec: Math.min(duration, elapsedSec),
        durationSec: duration,
        frequencyBins: null,
      };
    }

    return null;
  }, []);

  // Play Voice Note bubble using Gemini TTS + Web Audio AnalyserNode (with smooth speech fallback)
  const handlePlayVoiceNote = async (msg: ChatMessage) => {
    if (playingMessageId === msg.id) {
      stopActiveVoicePlayback();
      return;
    }

    stopActiveVoicePlayback();
    const token = voicePlaybackTokenRef.current;
    const fallbackDurationSec = Math.max(
      3,
      Math.round(msg.audioDurationSec || Math.min(20, msg.text.split(/\s+/).length * 0.48)),
    );

    setPlayingMessageId(msg.id);
    setLoadingVoiceMessageId(msg.id);

    try {
      let audioBase64 = voiceAudioCacheRef.current.get(msg.id) ?? null;

      if (!audioBase64) {
        const controller = new AbortController();
        const fetchTimeout = window.setTimeout(() => controller.abort(), 7_500);
        let res: Response | null = null;
        try {
          res = await fetch(apiUrl('/api/tts'), {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: msg.text,
              style: 'Excited, warm young Indian woman sending a personal voice note',
            }),
          });
        } finally {
          window.clearTimeout(fetchTimeout);
        }

        if (voicePlaybackTokenRef.current !== token) return;

        if (res?.ok) {
          const parsed = (await res.json()) as { audioBase64?: string | null };
          if (voicePlaybackTokenRef.current !== token) return;
          if (parsed.audioBase64) {
            audioBase64 = parsed.audioBase64;
            voiceAudioCacheRef.current.set(msg.id, audioBase64);
          }
        }
      }

      if (audioBase64) {
          const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
          activeVoiceAudioRef.current = audio;

          // Attach real-time Web Audio AnalyserNode for genuine frequency-reactive bars
          try {
            const AudioCtx =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (AudioCtx) {
              const ctx = new AudioCtx();
              const source = ctx.createMediaElementSource(audio);
              const analyser = ctx.createAnalyser();
              analyser.fftSize = 64;
              analyser.smoothingTimeConstant = 0.72;
              source.connect(analyser);
              analyser.connect(ctx.destination);
              voiceAudioCtxRef.current = ctx;
              voiceAnalyserRef.current = analyser;
              voiceFreqBinsRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
              if (ctx.state === 'suspended') {
                void ctx.resume().catch(() => {});
              }
            }
          } catch {
            // Audio playback still works cleanly with organic cadence waveform fallback
          }

          voicePlaybackMetaRef.current = {
            startedAtMs: performance.now(),
            durationSec: fallbackDurationSec,
            mode: 'audio',
          };
          setLoadingVoiceMessageId(null);

          audio.onended = () => {
            if (voicePlaybackTokenRef.current === token) {
              stopActiveVoicePlayback();
            }
          };
          audio.onerror = () => {
            if (voicePlaybackTokenRef.current === token) {
              stopActiveVoicePlayback();
            }
          };

          await audio.play();
          return;
        }
    } catch {
      // Fall through cleanly to SpeechSynthesis + synchronized animated waveform
    }

    if (voicePlaybackTokenRef.current !== token) return;
    setLoadingVoiceMessageId(null);
    voicePlaybackMetaRef.current = {
      startedAtMs: performance.now(),
      durationSec: fallbackDurationSec,
      mode: 'speech',
    };

    // Always attach a safety completion timer so playback finishes gracefully even without voices
    voiceFallbackTimerRef.current = window.setTimeout(() => {
      if (voicePlaybackTokenRef.current === token) {
        stopActiveVoicePlayback();
      }
    }, fallbackDurationSec * 1000 + 350);

    if ('speechSynthesis' in window && userProfile) {
      try {
        const utter = new SpeechSynthesisUtterance(msg.text);
        const langCfg = LANGUAGE_OPTIONS.find((l) => l.id === userProfile.languagePref);
        utter.lang = langCfg?.speechLocale || 'en-IN';
        utter.onend = () => {
          if (voicePlaybackTokenRef.current === token) {
            stopActiveVoicePlayback();
          }
        };
        utter.onerror = () => {
          // Keep safety timer running if headless SpeechSynthesis errors immediately
        };
        window.speechSynthesis.speak(utter);
      } catch {
        // Safety timer handles completion
      }
    }
  };

  const visibleMessages = useMemo(() => {
    if (hiddenMessageIds.length === 0) return messages;
    const hiddenSet = new Set(hiddenMessageIds);
    return messages.filter((m) => !hiddenSet.has(m.id));
  }, [messages, hiddenMessageIds]);

  const moodReactionRewardedRef = useRef<Set<string>>(new Set());
  const latestAiMessage = useMemo(() => findLatestAiMessage(visibleMessages), [visibleMessages]);

  // User reacts with WhatsApp-style emoji pill
  const handleReactToMessage = async (msgId: string, emoji: string) => {
    const existing = messagesRef.current.find((m) => m.id === msgId);
    const nextReaction = existing?.reactionUser === emoji ? null : emoji;
    await patchMessage(msgId, { reactionUser: nextReaction });
  };

  // Instagram-style "Delete for you": hides from the user's side ONLY while keeping Ishita's history intact
  const handleDeleteForMe = (msg: ChatMessage) => {
    const uid = userProfileRef.current?.uid;
    setHiddenMessageIds((prev) => {
      if (prev.includes(msg.id)) return prev;
      const next = [...prev, msg.id];
      if (uid) saveHiddenMessageIds(uid, next);
      return next;
    });
    if (replyTarget?.id === msg.id) setReplyTarget(null);
    showNotice('Message deleted for you.');
  };

  // Instagram-style "Unsend": deletes from BOTH sides + Ishita notices & playfully asks why you unsent it!
  const handleUnsendMessage = async (msg: ChatMessage) => {
    if (msg.sender !== 'user') return;
    const currentUser = userProfileRef.current;
    const currentComp = companionRef.current;
    if (!currentUser || !currentComp) return;

    const hadSeen = msg.status === 'seen' || processingBatchRef.current;

    // Remove from pending queue, UI state, local vault, and Firestore
    pendingBatchRef.current = pendingBatchRef.current.filter((m) => m.id !== msg.id);
    if (replyTarget?.id === msg.id) setReplyTarget(null);

    setMessages((prev) => {
      const next = prev.filter((m) => m.id !== msg.id);
      saveLocalChatVault(currentUser.uid, next);
      return next;
    });

    if (isFirebaseSynced && firebaseUser) {
      void deleteMessageInFirestore(firebaseUser.uid, msg.id);
    }

    // Don't stack duplicate reactions if user unsends multiple messages rapidly
    if (unsendReactingRef.current || manualOfflineHoldRef.current) return;
    unsendReactingRef.current = true;

    try {
      const { fallbackReplies } = buildUnsendReactionPrompt({
        language: currentUser.languagePref,
        userName: currentUser.name,
        hadSeen,
      });

      // Kick off curious unsend reaction API in parallel with a short noticing beat
      const reactionPromise = fetch(apiUrl('/api/unsend-reaction'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.uid,
          personaName: currentComp.personaName,
          userName: currentUser.name,
          language: currentUser.languagePref,
          bondLevel: currentComp.bondLevel,
          hadSeen,
        }),
      })
        .then(async (r) => {
          if (!r.ok) return fallbackReplies;
          const json = (await r.json()) as { replies?: string[] };
          return Array.isArray(json.replies) && json.replies.length > 0
            ? json.replies
            : fallbackReplies;
        })
        .catch(() => fallbackReplies);

      // Brief noticing beat while Online
      setCompanion((c) => (c ? { ...c, aiStatus: 'online', lastSeenAt: Date.now() } : c));
      await sleep(650);

      const replies = await reactionPromise;
      for (let i = 0; i < replies.length; i++) {
        setIsTyping(true);
        setCompanion((c) => (c ? { ...c, aiStatus: 'typing' } : c));
        await sleep(computeProMobileTypingDelayMs(replies[i], i, 0));
        setIsTyping(false);

        await appendMessage({
          id: safeId('msg_unsend_ai'),
          uid: currentUser.uid,
          sender: 'ai',
          text: replies[i],
          status: 'seen',
          reactionUser: null,
          reactionAi: null,
          createdAt: Date.now(),
        });
        if (i < replies.length - 1) {
          await sleep(260);
        }
      }

      setCompanion((c) =>
        c ? { ...c, aiStatus: 'online', aiMood: 'curious', lastSeenAt: Date.now() } : c,
      );
    } finally {
      setIsTyping(false);
      unsendReactingRef.current = false;
    }
  };

  // Start Gemini 4 Live Voice Call with authoritative server quota + 31s guard
  const handleRequestVoiceCall = async () => {
    const currentUser = userProfileRef.current;
    if (!currentUser) return;
    const now = Date.now();
    const serverState = monetizationRef.current;

    if (!isSuperAdmin && serverState && serverState.quota.availableCallSeconds <= 0) {
      setPostCallUpsellOpen(true);
      return;
    }

    const normalizedQuota = normalizeQuotaWindow(quotaWindowRef.current, now);
    if (normalizedQuota.windowStartMs !== quotaWindowRef.current.windowStartMs) {
      quotaWindowRef.current = normalizedQuota;
      setQuotaWindow(normalizedQuota);
      saveQuotaWindow(currentUser.uid, normalizedQuota);
    }
    const callSnap = getQuotaSnapshot({
      state: normalizedQuota,
      planTier: currentUser.planTier,
      isSuperAdmin,
      now,
    });
    if (!serverState && callSnap.callExhausted) {
      await appendMessage({
        id: safeId('msg_qcall'),
        uid: currentUser.uid,
        sender: 'ai',
        text: buildEmotionalCallEndedChatNote({
          language: currentUser.languagePref,
          userName: currentUser.name,
          msUntilReset: callSnap.msUntilReset,
        }),
        isQuotaReminder: true,
        status: 'seen',
        reactionUser: null,
        reactionAi: null,
        createdAt: now,
      });
      setPostCallUpsellOpen(true);
      return;
    }
    setCallPhase('active');
  };

  // Quick-access header mood reaction picker for Ishita's latest reply
  const handleHeaderMoodReaction = async (emoji: string) => {
    const latestAi = findLatestAiMessage(messagesRef.current);
    const outcome = resolveHeaderMoodReaction({
      latestAiMessage: latestAi,
      selectedEmoji: emoji,
      alreadyRewardedMessageIds: moodReactionRewardedRef.current,
    });
    if (!outcome) return;

    await patchMessage(outcome.targetMessageId, { reactionUser: outcome.nextEmoji });

    const currentComp = companionRef.current;
    if (!currentComp) return;

    if (outcome.xpDelta > 0) {
      moodReactionRewardedRef.current.add(outcome.targetMessageId);
    }

    const shouldUpdateMood = Boolean(outcome.companionMood && currentComp.aiMood !== 'sulky');
    if (outcome.xpDelta > 0 || shouldUpdateMood) {
      const nextPoints = Math.min(100000, currentComp.bondPoints + outcome.xpDelta);
      const nextLevel = computeBondLevel(nextPoints);
      const nextMood = shouldUpdateMood && outcome.companionMood ? outcome.companionMood : currentComp.aiMood;

      setCompanion((c) =>
        c
          ? {
              ...c,
              bondPoints: nextPoints,
              bondLevel: nextLevel,
              aiMood: nextMood,
            }
          : c,
      );

      if (isFirebaseSynced && firebaseUser) {
        void updateCompanionFieldsInFirestore(firebaseUser.uid, {
          bondPoints: nextPoints,
          bondLevel: nextLevel,
          aiMood: nextMood,
        }).catch(() => {});
      }
    }
  };

  // Deliver virtual gift message, memory, Ishita reaction, voice note, and auto-call
  const deliverGiftInChat = async (
    gift: GiftItem,
    provider: 'revenuecat' | 'cashfree' | 'razorpay',
    options?: {
      useWelcomeRose?: boolean;
      verifiedViaPayZapi?: boolean;
      paidAmountInr?: number;
    },
  ) => {
    if (!userProfile || !companion || giftBusy) return;
    setGiftBusy(true);
    setGiftsOpen(false);
    setActivePage('chat');
    manualOfflineHoldRef.current = false;

    const isFreeWelcomeRose = Boolean(options?.useWelcomeRose && gift.id === 'gift_rose');
    const verifiedViaPayZapi = Boolean(options?.verifiedViaPayZapi);
    const fallbackReaction = {
      replies: [
        userProfile.languagePref === 'bengali'
          ? `আরে ${userProfile.name}, ${gift.name}!! অনেক অনেক থ্যাংক ইউ ❤️`
          : `Aww ${userProfile.name}, ${gift.name}!! Thank you so much ❤️`,
      ],
      voiceNoteScript: gift.unlocksVoiceNote
        ? `Oh my god ${userProfile.name}, I literally love this ${gift.name}!`
        : null,
      triggerCall: gift.triggersAutoCall,
    };

    try {
      // If not already verified via PayZapi UPI webhook/poll, record Welcome Rose / wallet-coin redemption on server
      if (!verifiedViaPayZapi) {
        const verified = await verifyPlayPurchaseOnServer({
          userId: userProfile.uid,
          productType: 'gift',
          sku: gift.id as VirtualGiftSku,
          regionCode,
          useWelcomeRose: isFreeWelcomeRose,
          isSuperAdmin,
        });
        if (verified.ok && verified.snapshot) {
          setMonetizationState(verified.snapshot);
        }
      }

      const usedCoins =
        !verifiedViaPayZapi &&
        !isFreeWelcomeRose &&
        userProfile.coinBalance >= gift.coinCost;
      const effectiveCost = verifiedViaPayZapi
        ? (options?.paidAmountInr ?? gift.priceInr)
        : isFreeWelcomeRose || usedCoins
          ? 0
          : gift.priceInr;
      const nextCoins = usedCoins ? userProfile.coinBalance - gift.coinCost : userProfile.coinBalance;
      const nextSpentInr = (userProfile.totalSpentInr || 0) + effectiveCost;
      const wasSulking = companion.aiMood === 'sulky';
      const giftTx: TransactionRecord = {
        id: safeId('tx'),
        uid: userProfile.uid,
        provider,
        type: 'gift',
        itemId: gift.id,
        amountInr: effectiveCost,
        status: 'completed',
        createdAt: Date.now(),
      };
      setLocalTransactions((prev) => [giftTx, ...prev]);

      setUserProfile((u) =>
        u ? { ...u, coinBalance: nextCoins, totalSpentInr: nextSpentInr } : u,
      );
      if (isFirebaseSynced && firebaseUser) {
        void updateUserFieldsInFirestore(firebaseUser.uid, {
          coinBalance: nextCoins,
          totalSpentInr: nextSpentInr,
        }).catch(() => {});
        void writeTransactionToFirestore(giftTx).catch(() => {});
      }

      const giftMsg: ChatMessage = {
        id: safeId('msg_g'),
        uid: userProfile.uid,
        sender: 'user',
        text: `Sent you a ${gift.name}!`,
        giftId: gift.id,
        status: 'seen',
        reactionUser: null,
        reactionAi: '❤️',
        createdAt: Date.now(),
      };
      await appendMessage(giftMsg).catch(() => {});

      const giftMemory: MemoryItem = {
        id: safeId('mem_g'),
        uid: userProfile.uid,
        type: 'gift',
        summary: `${userProfile.name} gifted ${companion.personaName} a ${gift.name} (₹${gift.priceInr}).`,
        importanceScore: gift.priceInr >= 199 ? 10 : 8,
        giftId: gift.id,
        createdAt: Date.now(),
      };
      setMemories((prev) => [giftMemory, ...prev]);
      if (isFirebaseSynced && firebaseUser) {
        void writeMemoryToFirestore(firebaseUser.uid, giftMemory).catch(() => {});
      }

      const nextPoints = companion.bondPoints + gift.bondXp;
      const nextLevel = computeBondLevel(nextPoints);
      const now = Date.now();
      setCompanion((c) =>
        c
          ? {
              ...c,
              aiStatus: 'typing',
              aiMood: 'affectionate',
              bondPoints: nextPoints,
              bondLevel: nextLevel,
              lastGiftAt: now,
              sulkingApologyCount: 0,
            }
          : c,
      );

      setIsTyping(true);
      const typingStartedAt = Date.now();

      let data: {
        replies: string[];
        voiceNoteScript?: string | null;
        triggerCall?: boolean;
      } = fallbackReaction;

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 9_000);
      try {
        const res = await fetch(apiUrl('/api/gift-reaction'), {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: userProfile.uid,
            giftName: gift.name,
            priceInr: gift.priceInr,
            personaName: companion.personaName,
            userName: userProfile.name,
            language: userProfile.languagePref,
            bondLevel: nextLevel,
            wasSulking,
          }),
        });
        if (res.ok) {
          const parsed = (await res.json()) as {
            replies?: string[];
            voiceNoteScript?: string | null;
            triggerCall?: boolean;
          };
          if (Array.isArray(parsed.replies) && parsed.replies.length > 0) {
            data = {
              replies: parsed.replies,
              voiceNoteScript: parsed.voiceNoteScript ?? fallbackReaction.voiceNoteScript,
              triggerCall: Boolean(parsed.triggerCall),
            };
          }
        }
      } catch {
        // Gracefully use warm fallbackReaction on timeout/network issue — never hang on Typing...
      } finally {
        window.clearTimeout(timeoutId);
      }

      const elapsedTypingMs = Date.now() - typingStartedAt;
      const remainingTypingMs = Math.max(450, 1300 - elapsedTypingMs);
      await sleep(remainingTypingMs);
      setIsTyping(false);

      for (const reply of data.replies) {
        await appendMessage({
          id: safeId('msg_a'),
          uid: userProfile.uid,
          sender: 'ai',
          text: reply,
          status: 'seen',
          reactionUser: null,
          reactionAi: null,
          createdAt: Date.now(),
        }).catch(() => {});
        await sleep(550);
      }

      if (gift.unlocksVoiceNote && data.voiceNoteScript) {
        await appendMessage({
          id: safeId('msg_vn'),
          uid: userProfile.uid,
          sender: 'ai',
          text: data.voiceNoteScript,
          isVoiceNote: true,
          audioDurationSec: 6,
          status: 'seen',
          reactionUser: null,
          reactionAi: null,
          createdAt: Date.now(),
        }).catch(() => {});
      }

      setCompanion((c) => (c ? { ...c, aiStatus: 'online', lastSeenAt: Date.now() } : c));
      if (isFirebaseSynced && firebaseUser) {
        void updateCompanionFieldsInFirestore(firebaseUser.uid, {
          aiStatus: 'online',
          lastSeenAt: new Date(),
          aiMood: 'affectionate',
          bondPoints: nextPoints,
          bondLevel: nextLevel,
          lastGiftAt: new Date(now),
          sulkingApologyCount: 0,
          totalMessages: companion.totalMessages + 2,
        }).catch(() => {});
      }

      if (gift.triggersAutoCall || data.triggerCall) {
        await sleep(800);
        setIncomingCallReason(`${companion.personaName} is calling to thank you for the ${gift.name}!`);
        setCallPhase('incoming');
      }
    } finally {
      setIsTyping(false);
      setGiftBusy(false);
      setCompanion((c) =>
        c && c.aiStatus === 'typing' ? { ...c, aiStatus: 'online', lastSeenAt: Date.now() } : c,
      );
    }
  };

  // Autonomous Proactive Messaging Engine:
  // - 5 sets/day between 8:00 AM and 10:00 PM
  // - Organically varies 1 to 8 messages per set
  // - Escalates to emotionally sad & missing-you check-ins when user stays away for days
  // - Fires real OS status-bar push notifications when app is backgrounded
  const handleTriggerAwayBurst = useCallback(
    async (forcedPlanOrKind?: ProactiveSetPlan | ProactiveMessageKind) => {
      const currentUser = userProfileRef.current;
      const currentComp = companionRef.current;
      if (!currentUser || !currentComp || awayBurstBusy || processingBatchRef.current) return;

      const now = Date.now();
      const todayKey = getLocalDayKey(now);
      const sameDay = currentComp.proactiveDayKey === todayKey;
      const sentToday = sameDay ? currentComp.proactiveSentToday : 0;
      const singlesToday = sameDay ? currentComp.proactiveSingleCountToday || 0 : 0;
      const burstsToday = sameDay ? currentComp.proactiveBurstCountToday || 0 : 0;

      const absence = computeAbsenceMoodProfile(currentComp.lastUserMsgAt, now);
      let kind: ProactiveMessageKind;
      let targetCount: number;
      if (forcedPlanOrKind && typeof forcedPlanOrKind === 'object') {
        kind = forcedPlanOrKind.kind;
        targetCount = forcedPlanOrKind.targetMessageCount;
      } else if (forcedPlanOrKind === 'single') {
        kind = 'single';
        targetCount = 1;
      } else {
        const picked = pickDailySetMessageCount(todayKey, sentToday, absence.daysAbsent);
        targetCount = forcedPlanOrKind === 'burst' && picked === 1 ? 3 : picked;
        kind = targetCount <= 1 ? 'single' : 'burst';
      }

      const hour = new Date(now).getHours();
      const timeOfDay =
        hour >= 5 && hour < 12
          ? 'morning'
          : hour >= 12 && hour < 17
            ? 'afternoon'
            : hour >= 17 && hour < 22
              ? 'evening'
              : 'late_night';

      const recentHistory = messagesRef.current.slice(-12).map((m) => ({
        sender: m.sender,
        text: m.text,
      }));

      setAwayBurstBusy(true);
      try {
        const res = await fetch(apiUrl('/api/proactive-burst'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: currentUser.uid,
            personaName: currentComp.personaName,
            userName: currentUser.name,
            language: currentUser.languagePref,
            bondLevel: currentComp.bondLevel,
            aiMood: absence.emotionalTier === 'emotionally_sad' ? 'sulky' : 'missing_you',
            spicyModeEnabled: currentComp.spicyModeEnabled,
            kind,
            targetCount,
            lastUserMsgAt: currentComp.lastUserMsgAt,
            daysAbsent: absence.daysAbsent,
            singleSlotIndex: singlesToday,
            timeOfDay,
            localHour: hour,
            history: recentHistory,
            memories: memoriesRef.current.slice(0, 16).map((m) => m.summary),
          }),
        });

        const fallbackList = getProactiveBurstFallbacks({
          language: currentUser.languagePref,
          userName: currentUser.name,
          targetCount,
          emotionalTier: absence.emotionalTier,
        });
        const singleFallbacks = getProactiveSingleFallbacks(
          currentUser.languagePref,
          currentUser.name,
        );

        const data = res.ok
          ? ((await res.json()) as { replies: string[]; kind?: ProactiveMessageKind })
          : {
              kind,
              replies:
                targetCount === 1 && absence.emotionalTier !== 'emotionally_sad'
                  ? [singleFallbacks[singlesToday % singleFallbacks.length]]
                  : fallbackList,
            };

        const outReplies = (Array.isArray(data.replies) && data.replies.length > 0
          ? data.replies
          : fallbackList
        ).slice(0, targetCount);

        // Ishita comes Online briefly to type her spontaneous check-in
        setCompanion((c) => (c ? { ...c, aiStatus: 'online', lastSeenAt: Date.now() } : c));
        await sleep(320);

        for (let i = 0; i < outReplies.length; i++) {
          const text = outReplies[i];
          setIsTyping(true);
          setCompanion((c) => (c ? { ...c, aiStatus: 'typing' } : c));
          await sleep(Math.min(1150, 520 + text.length * 14));
          setIsTyping(false);
          await appendMessage({
            id: safeId('msg_p'),
            uid: currentUser.uid,
            sender: 'ai',
            text,
            status: 'seen',
            reactionUser: null,
            reactionAi: null,
            createdAt: Date.now(),
          });
          if (i < outReplies.length - 1) {
            await sleep(480);
          }
        }

        // Fire real OS status-bar notification when app is backgrounded or minimized
        const notifBody =
          outReplies.length > 1
            ? `${outReplies[0]} (${outReplies.length} new messages)`
            : outReplies[0];
        void pushNotifications.showIncomingNotification({
          title: currentComp.personaName,
          body: notifBody,
          tag: `ishita-proactive-${todayKey}-${sentToday}`,
        });

        // Go back to natural Offline / Last Seen after sending proactive messages
        const lockTimestamp = Date.now();
        const nextSentToday = sentToday + 1;
        const nextSinglesToday = singlesToday + (kind === 'single' ? 1 : 0);
        const nextBurstsToday = burstsToday + (kind === 'burst' ? 1 : 0);
        const nextMood =
          absence.emotionalTier === 'emotionally_sad' ? 'sulky' : 'missing_you';

        setCompanion((c) =>
          c
            ? {
                ...c,
                aiStatus: 'offline',
                lastSeenAt: lockTimestamp,
                aiMood: nextMood,
                proactiveDayKey: todayKey,
                proactiveSentToday: nextSentToday,
                proactiveSingleCountToday: nextSinglesToday,
                proactiveBurstCountToday: nextBurstsToday,
                lastProactiveKind: kind,
                lastProactiveAt: lockTimestamp,
                totalMessages: c.totalMessages + outReplies.length,
              }
            : c,
        );

        if (isFirebaseSynced && firebaseUser) {
          void updateCompanionFieldsInFirestore(firebaseUser.uid, {
            aiStatus: 'offline',
            lastSeenAt: new Date(lockTimestamp),
            aiMood: nextMood,
            proactiveSentToday: nextSentToday,
            lastProactiveAt: new Date(lockTimestamp),
            totalMessages: currentComp.totalMessages + outReplies.length,
          }).catch(() => {});
        }
      } finally {
        setIsTyping(false);
        setAwayBurstBusy(false);
      }
    },
    [appendMessage, awayBurstBusy, firebaseUser, isFirebaseSynced, pushNotifications],
  );

  // Autonomous Daily Proactive Scheduler: 5 sets/day between 8:00 AM–10:00 PM + instant check on return after absence
  useEffect(() => {
    if (!userProfile || !companion || !autonomousMessagesEnabled) return;

    const evaluateProactiveTick = () => {
      const curUser = userProfileRef.current;
      const curComp = companionRef.current;
      if (!curUser || !curComp) return;
      if (processingBatchRef.current || manualOfflineHoldRef.current || awayBurstBusy) return;
      if (callPhase !== 'idle') return;

      const now = Date.now();
      const todayKey = getLocalDayKey(now);
      const sameDay = curComp.proactiveDayKey === todayKey;

      const plan = buildProactiveSetPlan({
        sentToday: sameDay ? curComp.proactiveSentToday : 0,
        singlesToday: sameDay ? curComp.proactiveSingleCountToday || 0 : 0,
        burstsToday: sameDay ? curComp.proactiveBurstCountToday || 0 : 0,
        lastProactiveKind: sameDay ? curComp.lastProactiveKind ?? null : null,
        lastProactiveAt: curComp.lastProactiveAt,
        lastUserMsgAt: curComp.lastUserMsgAt,
        now,
        quietStart: PROACTIVE_WINDOW_END_HOUR,
        quietEnd: PROACTIVE_WINDOW_START_HOUR,
        minIdleMs: 90_000,
        minGapBetweenProactivesMs: 90 * 60 * 1000,
      });

      if (plan) {
        void handleTriggerAwayBurst(plan);
      }
    };

    const timer = window.setInterval(evaluateProactiveTick, 25_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        evaluateProactiveTick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    autonomousMessagesEnabled,
    awayBurstBusy,
    callPhase,
    companion,
    handleTriggerAwayBurst,
    userProfile,
  ]);

  // Kick off initial natural idle-offline timer once chat loads
  useEffect(() => {
    if (companion?.aiStatus === 'online') {
      scheduleIdleOfflineDrift();
    }
  }, [companion?.aiStatus, scheduleIdleOfflineDrift]);

  // Trigger Man-Abhiman 30-day sulking demonstration
  const handleTriggerSulkingDemo = async () => {
    if (!userProfile || !companion) return;
    manualOfflineHoldRef.current = false;
    const thirtyOneDaysAgo = Date.now() - 31 * 24 * 60 * 60 * 1000;
    const sulkLine = getSulkyOpeningMessage(userProfile.languagePref);

    setCompanion((c) =>
      c
        ? {
            ...c,
            aiMood: 'sulky',
            lastGiftAt: thirtyOneDaysAgo,
            sulkingApologyCount: 0,
            aiStatus: 'online',
          }
        : c,
    );

    await appendMessage({
      id: safeId('msg_sulk'),
      uid: userProfile.uid,
      sender: 'ai',
      text: sulkLine,
      status: 'seen',
      reactionUser: null,
      reactionAi: null,
      createdAt: Date.now(),
    });

    showNotice(`${companion.personaName} is playfully sulking — send a gift or 2 sweet apologies to win her back!`);
  };

  // Sync authoritative server FinOps state on user login / region switch
  const syncServerMonetization = useCallback(
    async (overrideRegion?: RegionCode) => {
      const curUser = userProfileRef.current;
      if (!curUser) return;
      const res = await fetchMonetizationState({
        userId: curUser.uid,
        region: overrideRegion || regionCode,
        displayName: curUser.name,
        languagePref: curUser.languagePref,
        isSuperAdmin,
      });
      if (res?.state) {
        setMonetizationState(res.state);
      }
    },
    [isSuperAdmin, regionCode],
  );

  useEffect(() => {
    if (!userProfile?.uid) return;
    void syncServerMonetization();
  }, [userProfile?.uid, regionCode, isSuperAdmin, syncServerMonetization]);

  const handleChangeRegion = (nextRegion: RegionCode) => {
    setRegionCode(nextRegion);
    saveRegionCode(nextRegion);
    void syncServerMonetization(nextRegion);
  };

  // PayZapi.in Live UPI QR Checkout Launcher (Subscriptions, Voice Packs, Gifts, Coins)
  const openPayZapiCheckout = useCallback(
    async (req: {
      productType: PayZapiProductType;
      sku: string;
      giftItem?: GiftItem;
    }) => {
      const curUser = userProfileRef.current;
      if (!curUser) return;
      pendingPayzapiReqRef.current = req;
      setGiftsOpen(false);
      setPlansOpen(false);
      setPostCallUpsellOpen(false);
      setRewardedAdsOpen(false);
      setPayzapiOrder(null);
      setPayzapiError(null);
      setPayzapiErrorCode(null);
      setPayzapiLoading(true);
      setPayzapiModalOpen(true);

      const res = await createPayZapiUpiOrder({
        userId: curUser.uid,
        productType: req.productType,
        sku: req.sku,
        region: regionCode,
        customerName: curUser.name,
        customerEmail: curUser.email || undefined,
      });

      setPayzapiLoading(false);
      if (!res.ok || !res.order) {
        setPayzapiError(res.error || 'Could not initialize PayZapi UPI order.');
        setPayzapiErrorCode(res.code || null);
        return;
      }
      setPayzapiOrder(res.order);
    },
    [regionCode],
  );

  const handlePayZapiVerified = (
    order: PayZapiCheckoutOrder,
    snapshot?: MonetizationStateSnapshot,
  ) => {
    if (snapshot) {
      setMonetizationState(snapshot);
    }
    const curUser = userProfileRef.current;
    if (!curUser) return;

    if (order.productType === 'subscription') {
      const legacyTier = mapFinOpsSkuToLegacyPlanTier(order.sku as FinOpsPlanSku);
      const nextSpentInr = (curUser.totalSpentInr || 0) + order.payableAmountInr;
      const subTx: TransactionRecord = {
        id: safeId('tx'),
        uid: curUser.uid,
        provider: 'cashfree',
        type: 'subscription',
        itemId: order.sku,
        amountInr: order.payableAmountInr,
        status: 'completed',
        createdAt: Date.now(),
      };
      setLocalTransactions((prev) => [subTx, ...prev]);
      setUserProfile((u) =>
        u ? { ...u, planTier: legacyTier, totalSpentInr: nextSpentInr } : u,
      );
      if (isFirebaseSynced && firebaseUser) {
        void updateUserFieldsInFirestore(firebaseUser.uid, {
          planTier: legacyTier,
          totalSpentInr: nextSpentInr,
        }).catch(() => {});
        void writeTransactionToFirestore(subTx).catch(() => {});
      }
      showNotice(order.grantedDescription || `${order.itemName} unlocked via UPI!`);
      return;
    }

    if (order.productType === 'voice_pack') {
      const nextSpentInr = (curUser.totalSpentInr || 0) + order.payableAmountInr;
      const packTx: TransactionRecord = {
        id: safeId('tx'),
        uid: curUser.uid,
        provider: 'cashfree',
        type: 'coins',
        itemId: order.sku,
        amountInr: order.payableAmountInr,
        status: 'completed',
        createdAt: Date.now(),
      };
      setLocalTransactions((prev) => [packTx, ...prev]);
      setUserProfile((u) => (u ? { ...u, totalSpentInr: nextSpentInr } : u));
      if (isFirebaseSynced && firebaseUser) {
        void updateUserFieldsInFirestore(firebaseUser.uid, {
          totalSpentInr: nextSpentInr,
        }).catch(() => {});
        void writeTransactionToFirestore(packTx).catch(() => {});
      }
      showNotice(order.grantedDescription || 'Live voice minutes unlocked via UPI!');
      return;
    }

    if (order.productType === 'coins') {
      const addedCoins = order.grantedCoins || 250;
      const nextCoins = curUser.coinBalance + addedCoins;
      const nextSpentInr = (curUser.totalSpentInr || 0) + order.payableAmountInr;
      const coinTx: TransactionRecord = {
        id: safeId('tx'),
        uid: curUser.uid,
        provider: 'cashfree',
        type: 'coins',
        itemId: order.sku,
        amountInr: order.payableAmountInr,
        status: 'completed',
        createdAt: Date.now(),
      };
      setLocalTransactions((prev) => [coinTx, ...prev]);
      setUserProfile((u) =>
        u ? { ...u, coinBalance: nextCoins, totalSpentInr: nextSpentInr } : u,
      );
      if (isFirebaseSynced && firebaseUser) {
        void updateUserFieldsInFirestore(firebaseUser.uid, {
          coinBalance: nextCoins,
          totalSpentInr: nextSpentInr,
        }).catch(() => {});
        void writeTransactionToFirestore(coinTx).catch(() => {});
      }
      showNotice(`Added ${addedCoins} coins to your wallet via UPI!`);
      return;
    }

    if (order.productType === 'gift') {
      const matchedGift =
        pendingPayzapiReqRef.current?.giftItem ||
        GIFT_CATALOG.find((g) => g.id === order.sku);
      if (matchedGift) {
        setPayzapiModalOpen(false);
        void deliverGiftInChat(matchedGift, 'cashfree', {
          verifiedViaPayZapi: true,
          paidAmountInr: order.payableAmountInr,
        });
      }
      return;
    }

    if (order.productType === 'paid_photo') {
      const photoId = order.sku;
      void (async () => {
        const unlockedUrl =
          order.unlockedPhotoUrl || (await fetchUnlockedPhotoUrl(photoId, curUser.uid));
        saveLocalUnlockedPhotoId(curUser.uid, photoId);
        const nextSpentInr = (curUser.totalSpentInr || 0) + order.payableAmountInr;
        const photoTx: TransactionRecord = {
          id: safeId('tx'),
          uid: curUser.uid,
          provider: 'cashfree',
          type: 'gift',
          itemId: `photo_${photoId}`.slice(0, 64),
          amountInr: order.payableAmountInr,
          status: 'completed',
          createdAt: Date.now(),
        };
        setLocalTransactions((prev) => [photoTx, ...prev]);
        setUserProfile((u) => (u ? { ...u, totalSpentInr: nextSpentInr } : u));
        if (isFirebaseSynced && firebaseUser) {
          void updateUserFieldsInFirestore(firebaseUser.uid, {
            totalSpentInr: nextSpentInr,
          }).catch(() => {});
          void writeTransactionToFirestore(photoTx).catch(() => {});
        }
        if (unlockedUrl) {
          setMessages((prev) => {
            const next = prev.map((m) =>
              m.paidPhotoId === photoId ? { ...m, paidPhotoUrl: unlockedUrl } : m,
            );
            saveLocalChatVault(curUser.uid, next);
            return next;
          });
        }
        setPayzapiModalOpen(false);
        await appendMessage({
          id: safeId('msg'),
          uid: curUser.uid,
          sender: 'ai',
          text: buildPhotoUnlockedReply({
            language: curUser.languagePref,
            photoTitle: order.itemName,
          }),
          status: 'seen',
          createdAt: Date.now(),
        });
        showNotice(`Unlocked "${order.itemName}" photo!`);
      })();
    }
  };

  const handleUnlockPaidPhoto = useCallback(
    async (msg: ChatMessage) => {
      if (!msg.paidPhotoId || !userProfileRef.current) return;
      nativeHapticLight();
      const curUser = userProfileRef.current;
      // If already unlocked earlier (cached locally or server-verified), reveal immediately without charging twice
      if (loadLocalUnlockedPhotoIds(curUser.uid).includes(msg.paidPhotoId)) {
        const url = await fetchUnlockedPhotoUrl(msg.paidPhotoId, curUser.uid);
        if (url) {
          setMessages((prev) => {
            const next = prev.map((m) =>
              m.paidPhotoId === msg.paidPhotoId ? { ...m, paidPhotoUrl: url } : m,
            );
            saveLocalChatVault(curUser.uid, next);
            return next;
          });
          showNotice(`Opened "${msg.paidPhotoTitle || 'Special Photo'}"!`);
          return;
        }
      }
      await openPayZapiCheckout({
        productType: 'paid_photo',
        sku: msg.paidPhotoId,
      });
    },
    [openPayZapiCheckout, showNotice],
  );

  // Virtual Gift entry point: ONLY Day-1 Free Welcome Rose delivers free; every paid gift MUST complete PayZapi UPI checkout
  const handleSendGift = async (
    gift: GiftItem,
    provider: 'revenuecat' | 'cashfree' | 'razorpay' = 'cashfree',
    options?: { useWelcomeRose?: boolean },
  ) => {
    if (!userProfile || !companion || giftBusy) return;
    nativeHapticLight();
    const isFreeWelcomeRose = Boolean(options?.useWelcomeRose && gift.id === 'gift_rose');
    if (isFreeWelcomeRose) {
      await deliverGiftInChat(gift, provider, { useWelcomeRose: true });
      return;
    }
    await openPayZapiCheckout({
      productType: 'gift',
      sku: gift.id,
      giftItem: gift,
    });
  };

  const handleSelectFinOpsPlan = async (sku: FinOpsPlanSku) => {
    if (!userProfile) return;
    await openPayZapiCheckout({
      productType: 'subscription',
      sku,
    });
  };

  const handleBuyVoicePack = async (sku: VoicePackSku) => {
    if (!userProfile) return;
    await openPayZapiCheckout({
      productType: 'voice_pack',
      sku,
    });
  };

  const handleClaimReferral = async (code: string): Promise<string | null> => {
    if (!userProfile) return null;
    const res = await claimReferralOnServer({
      referredUserId: userProfile.uid,
      referralCode: code,
    });
    if (!res.ok) {
      return res.error || 'Invalid referral code.';
    }
    if (res.snapshot) {
      setMonetizationState(res.snapshot);
      const legacyTier = mapFinOpsSkuToLegacyPlanTier(res.snapshot.user.planSku);
      setUserProfile((u) => (u ? { ...u, planTier: legacyTier } : u));
    }
    showNotice(`Referral unlocked! ${res.rewardDays || 3} days Free Founding Crush activated.`);
    return `Unlocked ${res.rewardDays || 3} days Free Founding Crush!`;
  };

  const handleGenerateVipDiary = async (): Promise<string | null> => {
    if (!userProfile || !companion) return null;
    const res = await generateVipLoveDiary({
      userId: userProfile.uid,
      personaName: effectivePersonaName,
      userName: userProfile.name,
      language: userProfile.languagePref,
      memories: memories.map((m) => m.summary),
      isSuperAdmin,
    });
    if (!res.ok || !res.diary) {
      showNotice(res.error || 'VIP Love Diary requires Forever VIP or Founding Soulmate.');
      return null;
    }
    return res.diary;
  };

  const handleTopUpCoins = async (
    _amount: number,
    _provider: 'revenuecat' | 'cashfree' | 'razorpay' = 'cashfree',
  ) => {
    if (!userProfile) return;
    await openPayZapiCheckout({
      productType: 'coins',
      sku: 'coins_250',
    });
  };

  const handleImportMemories = async (items: Array<Omit<MemoryItem, 'id' | 'uid'>>) => {
    if (!userProfile || items.length === 0) return;
    const created: MemoryItem[] = items.map((item) => ({
      ...item,
      id: safeId('mem_imp'),
      uid: userProfile.uid,
    }));
    setMemories((prev) => [...created, ...prev]);
    if (isFirebaseSynced && firebaseUser) {
      await Promise.all(created.map((m) => writeMemoryToFirestore(firebaseUser.uid, m).catch(() => {})));
    }
    showNotice(`Imported ${created.length} memories into ${effectivePersonaName}'s vault.`);
  };

  const handleChangeLanguage = async (lang: LanguagePref) => {
    if (!userProfile) return;
    setUserProfile((u) => (u ? { ...u, languagePref: lang } : u));
    if (isFirebaseSynced && firebaseUser) {
      await updateUserFieldsInFirestore(firebaseUser.uid, { languagePref: lang });
    }
  };

  const handleToggleSpicyMode = async () => {
    if (!companion) return;
    const next = !companion.spicyModeEnabled;
    setCompanion((c) => (c ? { ...c, spicyModeEnabled: next } : c));
    if (isFirebaseSynced && firebaseUser) {
      await updateCompanionFieldsInFirestore(firebaseUser.uid, { spicyModeEnabled: next });
    }
  };

  const handleToggleTheme = async () => {
    if (!userProfile) return;
    const next = userProfile.themePref === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('ishita_theme_pref', next);
    } catch {
      // ignore
    }
    setUserProfile((u) => (u ? { ...u, themePref: next } : u));
    if (isFirebaseSynced && firebaseUser) {
      await updateUserFieldsInFirestore(firebaseUser.uid, { themePref: next });
    }
  };

  const handleWatchRewardedAdComplete = useCallback(
    (kind: 'chat' | 'call') => {
      const currentUser = userProfileRef.current;
      if (!currentUser) return;
      const res = recordWatchedRewardedAd({
        state: quotaWindowRef.current,
        planTier: currentUser.planTier,
        isSuperAdmin,
        kind,
        now: Date.now(),
      });
      quotaWindowRef.current = res.nextState;
      setQuotaWindow(res.nextState);
      saveQuotaWindow(currentUser.uid, res.nextState);

      if (res.rewardUnlocked) {
        setRewardedAdsOpen(false);
        showNotice(
          kind === 'chat'
            ? `Unlocked +${CHAT_AD_REWARD_MESSAGES} extra chat messages with ${effectivePersonaName}!`
            : `Unlocked +${Math.round(CALL_AD_REWARD_SECONDS / 60)} extra minute of voice calling!`,
        );
      } else {
        showNotice(`Ad completed (${res.progress}/${res.required}).`);
      }
    },
    [effectivePersonaName, isSuperAdmin, showNotice],
  );

  const handleEndVoiceCall = async (
    durationSec: number,
    summaryLines: Array<{ role: 'user' | 'ai'; text: string }>,
    meta?: { endedByLimit?: boolean },
  ) => {
    setCallPhase('idle');
    const currentUser = userProfileRef.current;
    if (!currentUser) return;

    const now = Date.now();
    const normalizedQuota = normalizeQuotaWindow(quotaWindowRef.current, now);
    const updatedQuota: QuotaWindowState = {
      ...normalizedQuota,
      callSecUsed: normalizedQuota.callSecUsed + Math.max(0, durationSec),
    };
    quotaWindowRef.current = updatedQuota;
    setQuotaWindow(updatedQuota);
    saveQuotaWindow(currentUser.uid, updatedQuota);

    if (durationSec > 0) {
      const nextCallSec = currentUser.dailyCallSeconds + durationSec;
      setUserProfile((u) => (u ? { ...u, dailyCallSeconds: nextCallSec } : u));
      if (isFirebaseSynced && firebaseUser) {
        void updateUserFieldsInFirestore(firebaseUser.uid, { dailyCallSeconds: nextCallSec }).catch(
          () => {},
        );
      }
    }

    // Refresh authoritative server monetization state after call ends
    void syncServerMonetization();

    if (meta?.endedByLimit) {
      // Within 1 second of 31s cutoff: drop Ishita's emotional chat message + open Post-Call Upsell Sheet!
      window.setTimeout(() => {
        void appendMessage({
          id: safeId('msg_call_limit'),
          uid: currentUser.uid,
          sender: 'ai',
          text: buildPost31sCutoffChatMessage(currentUser.languagePref, currentUser.name),
          isQuotaReminder: true,
          status: 'seen',
          reactionUser: null,
          reactionAi: null,
          createdAt: Date.now(),
        });
        setPostCallUpsellOpen(true);
      }, 450);
      return;
    }

    if (durationSec > 0 && summaryLines.length > 0) {
      const lastAi = [...summaryLines].reverse().find((l) => l.role === 'ai');
      const durLabel =
        durationSec < 60 ? `${durationSec}s` : `${Math.max(1, Math.round(durationSec / 60))}m`;
      await appendMessage({
        id: safeId('msg_call'),
        uid: currentUser.uid,
        sender: 'ai',
        text: `Call ended (${durLabel}) — ${
          lastAi ? lastAi.text.slice(0, 95) : 'Loved hearing your voice!'
        }`,
        status: 'seen',
        reactionUser: null,
        reactionAi: null,
        createdAt: now,
      });
    }
  };

  const activeQuotaSnapshot = useMemo(() => {
    if (!userProfile) return null;
    return getQuotaSnapshot({
      state: quotaWindow,
      planTier: userProfile.planTier,
      isSuperAdmin,
    });
  }, [isSuperAdmin, quotaWindow, userProfile]);

  const effectiveTyping = Boolean(isTyping || companion?.aiStatus === 'typing');
  const isOfflineChatActive = Boolean(
    offlineEngine.offlineModeEnabled && offlineEngine.cachedUrls.length > 0,
  );
  const presenceSubtitle = companion
    ? effectiveTyping
      ? 'Typing...'
      : isOfflineChatActive
        ? 'Offline AI Ready'
        : companion.aiStatus === 'online'
          ? 'Online'
          : formatLastSeen(companion.lastSeenAt)
    : '';

  const isBlockedAccount = Boolean(userProfile?.accountStatus === 'blocked' && !isSuperAdmin);

  return (
    <div className="relative h-[var(--app-height,100%)] w-full overflow-hidden bg-white dark:bg-[#212121] text-zinc-900 dark:text-zinc-100">
      {!authReady ? null : !userProfile || !companion ? (
        <AuthOnboarding
          avatarUrl={effectiveAvatarUrl}
          onGoogleSignIn={handleGoogleSignIn}
          onGuestContinue={handleGuestContinue}
          authError={authError}
          authErrorIsUnauthorizedDomain={authErrorIsUnauthorizedDomain}
          authErrorCopyText={authErrorCopyText}
          authErrorCopyLabel={authErrorCopyLabel}
          loading={authLoading}
        />
      ) : isBlockedAccount ? (
        <div
          data-testid="blocked-account-screen"
          className="h-full w-full flex items-center justify-center p-6 bg-zinc-50 dark:bg-[#141416]"
        >
          <div className="max-w-md w-full rounded-3xl bg-white dark:bg-[#1d1d21] border border-zinc-200 dark:border-zinc-800 p-7 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
              <Ban className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-xl font-display font-semibold">Account Restricted</h1>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                {userProfile.blockReason ||
                  'This account has been suspended by our Safety Moderation team for violating community guidelines.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full h-11 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="h-full w-full flex overflow-hidden">
          {/* Streamlined Persistent Desktop Sidebar / Mobile Slide-Out Drawer */}
          <NavigationDrawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            user={userProfile}
            companion={{ ...companion, personaName: effectivePersonaName }}
            avatarUrl={effectiveAvatarUrl}
            isSuperAdmin={isSuperAdmin}
            memoryCount={memories.length}
            isFirebaseSynced={isFirebaseSynced}
            onOpenSettings={() => setActivePage('settings')}
            onOpenMemories={() => setMemoriesOpen(true)}
            onOpenAdmin={() => setActivePage('admin')}
            onOpenPhotos={() => setPhotoGalleryOpen(true)}
            onInspectAvatar={() => {
              setViewerIndex(0);
              setViewerOpen(true);
            }}
            photoCount={galleryPhotos.length}
            onOpenGifts={() => {
              setActivePage('chat');
              setGiftsOpen(true);
            }}
            onOpenPlans={() => {
              setPlansOpen(true);
            }}
            onOpenOfflineAi={() => setOfflineAiOpen(true)}
            onToggleOfflineMode={() => {
              setActivePage('chat');
              void handleToggleOfflineMode();
            }}
            onTriggerAwayBurst={() => {
              setActivePage('chat');
              void handleTriggerAwayBurst();
            }}
            onTriggerSulkingDemo={() => {
              setActivePage('chat');
              void handleTriggerSulkingDemo();
            }}
            onConnectGoogle={() =>
              void handleGoogleSignIn({
                name: userProfile.name,
                dob: userProfile.dob,
                language: userProfile.languagePref,
              })
            }
            onSignOut={() => void handleSignOut()}
            awayBurstBusy={awayBurstBusy}
          />

          {/* Main Active Page: Super Admin Console OR Settings Page OR Chat Canvas */}
          {activePage === 'admin' && isSuperAdmin ? (
            <AdminPanel
              onBack={() => setActivePage('chat')}
              currentUser={userProfile}
              isFirebaseSynced={isFirebaseSynced}
              globalConfig={globalConfig}
              onGlobalConfigChange={(nextCfg) => {
                setGlobalConfig(nextCfg);
                setCompanion((c) =>
                  c ? { ...c, personaName: nextCfg.personaName || c.personaName } : c,
                );
              }}
              localTransactions={localTransactions}
              onLocalUserMutate={(uid, patch) => {
                if (userProfile.uid === uid) {
                  setUserProfile((u) => (u ? { ...u, ...patch } : u));
                }
              }}
              onShowNotice={showNotice}
            />
          ) : activePage === 'settings' ? (
            <SettingsPage
              onBack={() => setActivePage('chat')}
              user={userProfile}
              companion={{ ...companion, personaName: effectivePersonaName }}
              memoryCount={memories.length}
              autonomousMessagesEnabled={autonomousMessagesEnabled}
              onToggleAutonomousMessages={handleToggleAutonomousMessages}
              pushSupported={pushNotifications.supported}
              pushPermission={pushNotifications.permission}
              pushSubscribed={pushNotifications.isSubscribed}
              pushBusy={pushNotifications.busy}
              onTogglePushNotifications={handleTogglePushNotifications}
              onOpenNotificationSettings={pushNotifications.openNotificationSettings}
              onSendTestNotification={handleSendTestNotification}
              onOpenMemories={() => setMemoriesOpen(true)}
              onChangeLanguage={(lang) => void handleChangeLanguage(lang)}
              onToggleSpicyMode={() => void handleToggleSpicyMode()}
              onToggleTheme={() => void handleToggleTheme()}
              onOpenSafetyGuide={() => {
                setReportTarget(null);
                setReportOpen(true);
              }}
            />
          ) : (
            <main className="flex-1 flex flex-col min-w-0 h-full">
              {/* Left-Anchored Messenger Top Header (56px, full persona name always readable) */}
              <header className="relative min-h-[3.5rem] h-[calc(3.5rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] shrink-0 px-2 sm:px-5 flex items-center justify-between gap-1.5 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-[#212121]">
                <div className="flex items-center gap-0.5 sm:gap-2 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    aria-label="Open navigation drawer"
                    className="lg:hidden min-h-[40px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl flex items-center justify-center shrink-0 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-transform cursor-pointer"
                  >
                    <Menu className="w-5 h-5" />
                  </button>

                  {/* Persona Identity (Tap to view photo) — full name never squeezed */}
                  <button
                    type="button"
                    onClick={() => {
                      setViewerIndex(0);
                      setViewerOpen(true);
                    }}
                    aria-label={`View ${effectivePersonaName}'s photos`}
                    className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 px-1 sm:px-2 py-1 rounded-xl hover:bg-zinc-100/70 dark:hover:bg-zinc-800/60 transition-colors cursor-zoom-in"
                  >
                    <img
                      data-testid="chat-header-avatar"
                      src={effectiveAvatarUrl}
                      alt={effectivePersonaName}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
                    />
                    <div className="text-left min-w-0 flex-1">
                      <h1
                        data-testid="chat-header-persona-name"
                        title={effectivePersonaName}
                        className="text-[15px] sm:text-[16px] font-display font-semibold tracking-tight leading-tight whitespace-nowrap"
                      >
                        {effectivePersonaName}
                      </h1>
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.p
                          key={presenceSubtitle}
                          initial={{ opacity: 0, y: 3 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -3 }}
                          transition={{ duration: 0.16 }}
                          data-testid="presence-status"
                          className={`text-[11px] leading-tight mt-0.5 truncate ${
                            presenceSubtitle === 'Typing...'
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : presenceSubtitle === 'Online'
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : 'text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {presenceSubtitle}
                        </motion.p>
                      </AnimatePresence>
                    </div>
                  </button>
                </div>

                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                  <HeaderMoodPicker
                    personaName={effectivePersonaName}
                    latestAiMessage={latestAiMessage}
                    onSelectMoodEmoji={(emoji) => void handleHeaderMoodReaction(emoji)}
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoGalleryOpen(true)}
                    aria-label="Open photo gallery"
                    data-testid="open-photos-btn"
                    className="hidden sm:flex min-h-[44px] min-w-[44px] rounded-xl items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-transform cursor-pointer"
                  >
                    <Images className="w-[19px] h-[19px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRequestVoiceCall()}
                    aria-label="Start voice call"
                    className="min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-transform cursor-pointer"
                  >
                    <Phone className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setGiftsOpen(true)}
                    aria-label="Open gift store"
                    className="min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 active:scale-95 transition-transform cursor-pointer"
                  >
                    <Gift className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]" />
                  </button>

                  {/* 3-Dot More Options Menu (Photo Gallery on mobile, Rewarded Ads, Subscription, Settings) */}
                  <div ref={headerMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setHeaderMenuOpen((open) => !open)}
                      aria-label="More chat options"
                      aria-expanded={headerMenuOpen}
                      data-testid="chat-more-menu-btn"
                      className="min-h-[40px] min-w-[36px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-transform cursor-pointer"
                    >
                      <MoreVertical className="w-[18px] h-[18px] sm:w-[19px] sm:h-[19px]" />
                    </button>

                    <AnimatePresence>
                      {headerMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.95, y: -6 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.95, y: -6 }}
                          transition={{ duration: 0.14 }}
                          data-testid="chat-more-menu"
                          className="absolute right-0 mt-1.5 w-64 rounded-2xl bg-white dark:bg-[#1c1c20] border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden z-40"
                        >
                          {(monetizationState || activeQuotaSnapshot) && (
                            <div className="px-3.5 py-2.5 border-b border-zinc-200/70 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400">
                              <div className="font-medium text-zinc-800 dark:text-zinc-200">
                                {(monetizationState?.quota.isUnlimited ?? activeQuotaSnapshot?.isUnlimited)
                                  ? 'Unlimited Access Active'
                                  : monetizationState
                                    ? `${monetizationState.quota.remainingDailyMsgs}/${monetizationState.quota.totalMsgLimit} msgs · ${monetizationState.quota.availableCallSeconds}s Live left`
                                    : `${activeQuotaSnapshot?.msgRemaining}/${activeQuotaSnapshot?.msgLimit} msgs · ${activeQuotaSnapshot?.callRemainingSec}s call left`}
                              </div>
                              <div className="mt-0.5">
                                {monetizationState
                                  ? `${monetizationState.user.isFoundingUser ? `Founding #${monetizationState.user.userSerialNo}` : 'Scale Mode'} · ${monetizationState.region} PPP`
                                  : `Resets in ${formatTimeUntilReset(activeQuotaSnapshot?.msUntilReset || 0)}`}
                              </div>
                            </div>
                          )}

                          <div className="py-1">
                            <button
                              type="button"
                              onClick={() => {
                                setHeaderMenuOpen(false);
                                setPhotoGalleryOpen(true);
                              }}
                              className="sm:hidden w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Images className="w-4 h-4 text-zinc-500 shrink-0" />
                              <span>Photo Gallery</span>
                            </button>

                            <button
                              type="button"
                              data-testid="open-rewarded-ads-btn"
                              onClick={() => {
                                setHeaderMenuOpen(false);
                                setRewardedAdsOpen(true);
                              }}
                              className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 flex items-center gap-2.5 cursor-pointer"
                            >
                              <PlayCircle className="w-4 h-4 text-rose-500 shrink-0" />
                              <span>Watch Ads to Unlock Limits</span>
                            </button>

                            <button
                              type="button"
                              data-testid="menu-open-plans-btn"
                              onClick={() => {
                                setHeaderMenuOpen(false);
                                setPlansOpen(true);
                              }}
                              className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                              <span>Upgrade Subscription</span>
                            </button>

                            <button
                              type="button"
                              data-testid="menu-open-offline-ai-btn"
                              onClick={() => {
                                setHeaderMenuOpen(false);
                                setOfflineAiOpen(true);
                              }}
                              className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Wrench className="w-4 h-4 text-indigo-500 shrink-0" />
                              <span>Offline Local AI (GGUF)</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setHeaderMenuOpen(false);
                                setActivePage('settings');
                              }}
                              className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 flex items-center gap-2.5 cursor-pointer"
                            >
                              <Settings className="w-4 h-4 text-zinc-400 shrink-0" />
                              <span>Chat Settings</span>
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Zero-Re-Render Scroll Depth Ribbon */}
                <div
                  ref={ribbonRef}
                  data-testid="scroll-kinetic-ribbon"
                  aria-hidden="true"
                  style={{ transform: 'scaleX(1)' }}
                  className="absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-gradient-to-r from-rose-600 via-rose-400 to-amber-400 opacity-85 pointer-events-none transition-transform duration-100"
                />
              </header>

              {/* Global Announcement / Maintenance Strip */}
              {globalConfig.maintenanceMode && (
                <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/25 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-center gap-2">
                  <Wrench className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Maintenance Mode is active
                    {isSuperAdmin ? ' (Super Admin bypass enabled)' : ' — replies paused briefly.'}
                  </span>
                </div>
              )}

              {globalConfig.announcementBanner && (
                <div className="px-4 py-2 bg-rose-500/8 border-b border-rose-500/20 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-center gap-2">
                  <Megaphone className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{globalConfig.announcementBanner}</span>
                </div>
              )}

              {/* Quiet Inline Notice Bar */}
              <AnimatePresence>
                {bannerNotice && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    role="status"
                    className="overflow-hidden bg-zinc-100 dark:bg-[#1a1a1c] border-b border-zinc-200/70 dark:border-zinc-800"
                  >
                    <div className="px-4 py-2 text-xs text-center text-zinc-700 dark:text-zinc-300">
                      {bannerNotice}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* WhatsApp-Style Smooth Message Feed (0 scroll lag + synced in-chat typing bubble) */}
              <ChatMessageList
                messages={visibleMessages}
                personaName={effectivePersonaName}
                userName={userProfile.name}
                avatarUrl={effectiveAvatarUrl}
                isTyping={effectiveTyping}
                onReactToMessage={(id, emoji) => void handleReactToMessage(id, emoji)}
                onReplyToMessage={(msg) => setReplyTarget(msg)}
                onCopyMessage={() => showNotice('Message copied to clipboard.')}
                onUnsendMessage={(msg) => void handleUnsendMessage(msg)}
                onDeleteForMe={(msg) => handleDeleteForMe(msg)}
                onReportMessage={(msg) => {
                  setReportTarget(msg);
                  setReportOpen(true);
                }}
                onOpenNotificationSettings={() => setActivePage('settings')}
                onOpenPlans={() => setPlansOpen(true)}
                onOpenRewardedAds={() => setRewardedAdsOpen(true)}
                onPlayVoiceNote={(msg) => void handlePlayVoiceNote(msg)}
                playingMessageId={playingMessageId}
                loadingVoiceMessageId={loadingVoiceMessageId}
                getVoicePlaybackTelemetry={getVoicePlaybackTelemetry}
                ribbonRef={ribbonRef}
                onOpenPhoto={openPhotoInViewer}
                onUnlockPaidPhoto={(msg) => void handleUnlockPaidPhoto(msg)}
              />

              {/* Compact Instant Preview remaining-messages bar */}
              {isGuestPreview && (
                <div
                  data-testid="guest-preview-bar"
                  className="shrink-0 px-3 sm:px-5 py-1.5 bg-purple-500/8 dark:bg-purple-500/12 border-t border-purple-500/20 flex items-center justify-between gap-2 text-[11px]"
                >
                  <span className="text-zinc-700 dark:text-zinc-300 truncate">
                    {guestPreviewQuota.reachedLimit
                      ? `Preview limit reached (${guestPreviewQuota.used}/${guestPreviewQuota.limit}). Sign in to keep chatting.`
                      : `Instant Preview: ${guestPreviewQuota.remaining}/${guestPreviewQuota.limit} free messages left`}
                  </span>
                  <button
                    type="button"
                    data-testid="guest-preview-signin-cta"
                    onClick={() => setGuestSignInModalOpen(true)}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold text-[11px] hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Sign in
                  </button>
                </div>
              )}

              {/* Unlocked Multi-Send Composer (locks cleanly at 0 remaining daily msgs) */}
              <ChatComposer
                onSendMessage={(text) => void handleSendMessage(text)}
                onSendVoiceNote={handleSendVoiceNote}
                onOpenGifts={() => setGiftsOpen(true)}
                onStartVoiceCall={() => void handleRequestVoiceCall()}
                personaName={effectivePersonaName}
                replyTarget={replyTarget}
                onClearReply={() => setReplyTarget(null)}
                chatLocked={Boolean(!isSuperAdmin && monetizationState?.quota.msgExhausted)}
                onOpenRewardedAds={() => setRewardedAdsOpen(true)}
                onOpenPlans={() => setPlansOpen(true)}
              />
            </main>
          )}

          {/* Modals & Voice Call Pipeline */}
          <GiftSheet
            open={giftsOpen}
            onClose={() => setGiftsOpen(false)}
            coinBalance={userProfile.coinBalance}
            personaName={effectivePersonaName}
            region={regionCode}
            welcomeRoseAvailable={Boolean(monetizationState?.user.welcomeRoseAvailable)}
            showBannerAd={Boolean(!isSuperAdmin && monetizationState?.policy.showBannerAds)}
            onChangeRegion={handleChangeRegion}
            onSendGift={handleSendGift}
            onTopUpCoins={handleTopUpCoins}
            busy={giftBusy}
          />

          <SubscriptionSheet
            open={plansOpen}
            onClose={() => setPlansOpen(false)}
            currentTier={userProfile.planTier}
            trialUsed={userProfile.trialUsed}
            monetizationState={monetizationState}
            region={regionCode}
            onChangeRegion={handleChangeRegion}
            onSelectFinOpsPlan={handleSelectFinOpsPlan}
            onBuyVoicePack={handleBuyVoicePack}
            onClaimReferral={handleClaimReferral}
            onGenerateVipDiary={handleGenerateVipDiary}
            onOpenOfflineAi={() => setOfflineAiOpen(true)}
          />

          <OfflineAiModal
            open={offlineAiOpen}
            onClose={() => setOfflineAiOpen(false)}
            onOfflineReady={(model) => {
              nativeHapticSuccess();
              void showOfflineDownloadCompleteNotification(model.displayName);
              showNotice(`${model.displayName} fitted inside Rimi AI — ready to chat offline!`);
            }}
          />

          <PostCallUpsellSheet
            open={postCallUpsellOpen}
            onClose={() => setPostCallUpsellOpen(false)}
            personaName={effectivePersonaName}
            avatarUrl={effectiveAvatarUrl}
            language={userProfile.languagePref}
            region={regionCode}
            callAdsRequired={monetizationState?.quota.callAdsRequired ?? 20}
            callAdBonusSec={monetizationState?.quota.callAdBonusSec ?? 31}
            globalPoolExhausted={monetizationState?.quota.freeCallReason === 'global_pool_exhausted'}
            onBuyTwoMinPack={() => handleBuyVoicePack('live_pack_2m')}
            onOpenRewardedAds={() => setRewardedAdsOpen(true)}
            onOpenPlans={() => setPlansOpen(true)}
          />

          <PayZapiUpiModal
            open={payzapiModalOpen}
            loading={payzapiLoading}
            order={payzapiOrder}
            errorMessage={payzapiError}
            errorCode={payzapiErrorCode}
            userId={userProfile.uid}
            onClose={() => setPayzapiModalOpen(false)}
            onRetryCreate={() => {
              if (pendingPayzapiReqRef.current) {
                void openPayZapiCheckout(pendingPayzapiReqRef.current);
              }
            }}
            onPaymentVerified={handlePayZapiVerified}
          />

          <GuestSignInModal
            open={guestSignInModalOpen}
            usedMessages={guestPreviewMsgCount}
            maxMessages={GUEST_PREVIEW_MAX_MESSAGES}
            personaName={effectivePersonaName}
            userName={userProfile.name}
            avatarUrl={effectiveAvatarUrl}
            authError={authError}
            authErrorIsUnauthorizedDomain={authErrorIsUnauthorizedDomain}
            authErrorCopyText={authErrorCopyText}
            authErrorCopyLabel={authErrorCopyLabel}
            loading={authLoading}
            onClose={() => setGuestSignInModalOpen(false)}
            onGoogleSignIn={() =>
              handleGoogleSignIn({
                name: userProfile.name,
                dob: userProfile.dob,
                language: userProfile.languagePref,
              })
            }
          />

          <MemoriesModal
            open={memoriesOpen}
            onClose={() => setMemoriesOpen(false)}
            memories={memories}
            personaName={effectivePersonaName}
            onAddMemory={async (summary, type) => {
              const item: MemoryItem = {
                id: safeId('mem'),
                uid: userProfile.uid,
                type,
                summary,
                importanceScore: 8,
                giftId: null,
                createdAt: Date.now(),
              };
              setMemories((prev) => [item, ...prev]);
              if (isFirebaseSynced && firebaseUser) {
                await writeMemoryToFirestore(firebaseUser.uid, item);
              }
            }}
            onDeleteMemory={async (id) => {
              setMemories((prev) => prev.filter((m) => m.id !== id));
              if (isFirebaseSynced && firebaseUser) {
                await deleteMemoryInFirestore(firebaseUser.uid, id);
              }
            }}
            onImportMemories={handleImportMemories}
          />

          <ReportModal
            open={reportOpen}
            targetMessage={reportTarget}
            onClose={() => setReportOpen(false)}
            onSubmitReport={async (report) => {
              if (isFirebaseSynced && firebaseUser) {
                await writeReportToFirestore({
                  id: safeId('rep'),
                  uid: firebaseUser.uid,
                  ...report,
                });
              }
            }}
          />

          <PhotoGalleryModal
            open={photoGalleryOpen}
            onClose={() => setPhotoGalleryOpen(false)}
            personaName={effectivePersonaName}
            photos={galleryPhotos}
            onSelectPhoto={(idx) => {
              setPhotoGalleryOpen(false);
              setViewerIndex(idx);
              setViewerOpen(true);
            }}
            onUploadLocalPhoto={(photo) => {
              setCustomPhotos((prev) => [...prev, photo]);
              setPhotoGalleryOpen(false);
              setViewerIndex(galleryPhotos.length);
              setViewerOpen(true);
            }}
          />

          <PhotoViewerModal
            open={viewerOpen}
            photos={galleryPhotos}
            initialIndex={viewerIndex}
            onClose={() => setViewerOpen(false)}
          />

          <RewardedAdsModal
            open={rewardedAdsOpen}
            onClose={() => setRewardedAdsOpen(false)}
            personaName={effectivePersonaName}
            userId={userProfile.uid}
            planTier={userProfile.planTier}
            isSuperAdmin={isSuperAdmin}
            region={regionCode}
            quotaWindow={quotaWindow}
            monetizationState={monetizationState}
            onAdCompleted={handleWatchRewardedAdComplete}
            onServerSnapshotUpdate={(snap) => setMonetizationState(snap)}
            onBuyTwoMinPack={() => handleBuyVoicePack('live_pack_2m')}
            onOpenPlans={() => setPlansOpen(true)}
          />

          <VoiceCallOverlay
            phase={callPhase}
            incomingReason={incomingCallReason}
            personaName={effectivePersonaName}
            avatarUrl={effectiveAvatarUrl}
            userName={userProfile.name}
            userId={userProfile.uid}
            language={userProfile.languagePref}
            planTier={userProfile.planTier}
            isSuperAdmin={isSuperAdmin}
            dailyCallSeconds={userProfile.dailyCallSeconds}
            callLimitSeconds={
              monetizationState && !monetizationState.quota.isUnlimited
                ? monetizationState.quota.availableCallSeconds
                : activeQuotaSnapshot && Number.isFinite(activeQuotaSnapshot.callLimitSec)
                  ? activeQuotaSnapshot.callLimitSec
                  : undefined
            }
            callUsedSeconds={monetizationState ? 0 : (activeQuotaSnapshot?.callUsedSec ?? 0)}
            bondLevel={companion.bondLevel}
            aiMood={companion.aiMood}
            memories={memories.map((m) => m.summary)}
            spicyModeEnabled={companion.spicyModeEnabled}
            onAcceptIncoming={() => setCallPhase('active')}
            onOpenPlans={() => setPlansOpen(true)}
            onOpenRewardedAds={() => setRewardedAdsOpen(true)}
            onEndCall={handleEndVoiceCall}
          />
        </div>
      )}

      {/* Single One-Way Splash Overlay — NEVER restarts or jumps back once dismissed */}
      <AnimatePresence>
        {!bootFinished && (
          <AppLoader
            key="single-boot-loader"
            personaName={effectivePersonaName.toUpperCase()}
            avatarUrl={effectiveAvatarUrl}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CompanionApp />
    </ErrorBoundary>
  );
}
