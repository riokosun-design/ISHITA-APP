/**
 * Safe runtime bridge for Capacitor 7 native Android plugins inside the APK.
 * Zero external npm imports so the web/Render bundle stays lightweight and never breaks.
 * Capacitor automatically exposes installed native plugins on `window.Capacitor.Plugins`.
 */

interface CapacitorPluginHandle {
  remove?: () => Promise<void> | void;
}

interface NativeLocalNotificationsPlugin {
  createChannel?: (opts: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
    vibration?: boolean;
    lights?: boolean;
    lightColor?: string;
  }) => Promise<void>;
  checkPermissions?: () => Promise<{ display?: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' }>;
  requestPermissions?: () => Promise<{ display?: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' }>;
  schedule?: (opts: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      channelId?: string;
      smallIcon?: string;
      iconColor?: string;
      schedule?: { at: Date; allowWhileIdle?: boolean };
      extra?: Record<string, unknown>;
    }>;
  }) => Promise<void>;
  cancel?: (opts: { notifications: Array<{ id: number }> }) => Promise<void>;
}

interface NativeHapticsPlugin {
  impact?: (opts?: { style?: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
  notification?: (opts?: { type?: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
}

interface NativeStatusBarPlugin {
  setStyle?: (opts: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }) => Promise<void>;
  setOverlaysWebView?: (opts: { overlay: boolean }) => Promise<void>;
  setBackgroundColor?: (opts: { color: string }) => Promise<void>;
}

interface NativeAppPlugin {
  addListener?: (
    eventName: 'backButton' | 'appStateChange',
    listener: (data: { canGoBack?: boolean; isActive?: boolean }) => void,
  ) => Promise<CapacitorPluginHandle> | CapacitorPluginHandle;
  exitApp?: () => Promise<void>;
  minimizeApp?: () => Promise<void>;
}

interface NativeGoogleAuthPlugin {
  signIn?: (opts: { serverClientId: string }) => Promise<{
    idToken: string;
    email?: string;
    displayName?: string;
    photoUrl?: string;
  }>;
  signOut?: () => Promise<void>;
  getSigningInfo?: () => Promise<{ packageName?: string; sha1?: string }>;
}

interface NativeNotificationHelperPlugin {
  getNotificationStatus?: () => Promise<{
    enabled?: boolean;
    permission?: 'granted' | 'denied' | 'prompt';
  }>;
  requestNotificationPermission?: () => Promise<{ permission?: 'granted' | 'denied' | 'prompt' }>;
  openNotificationSettings?: () => Promise<{ opened?: boolean }>;
}

interface CapacitorBridgeGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    LocalNotifications?: NativeLocalNotificationsPlugin;
    Haptics?: NativeHapticsPlugin;
    StatusBar?: NativeStatusBarPlugin;
    App?: NativeAppPlugin;
    NativeGoogleAuth?: NativeGoogleAuthPlugin;
    NativeNotificationHelper?: NativeNotificationHelperPlugin;
  };
}

export const ANDROID_CHANNEL_ID = 'ishita_messages';
let channelInitialized = false;
let nextNotifId = 1000;

function getCapacitorGlobal(): CapacitorBridgeGlobal | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorBridgeGlobal }).Capacitor;
  return cap || null;
}

export function isNativeAndroidApp(): boolean {
  const cap = getCapacitorGlobal();
  if (!cap) return false;
  try {
    const isNative = typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : false;
    const platform = typeof cap.getPlatform === 'function' ? cap.getPlatform() : '';
    return Boolean(isNative && platform === 'android');
  } catch {
    return false;
  }
}

export function hasNativeGoogleAuthPlugin(): boolean {
  if (!isNativeAndroidApp()) return false;
  return typeof getCapacitorGlobal()?.Plugins?.NativeGoogleAuth?.signIn === 'function';
}

export async function nativeGoogleSignIn(serverClientId: string): Promise<{
  idToken: string;
  email?: string;
  displayName?: string;
  photoUrl?: string;
}> {
  const plugin = getCapacitorGlobal()?.Plugins?.NativeGoogleAuth;
  if (!plugin?.signIn) {
    throw new Error('NATIVE_PLUGIN_MISSING');
  }
  return plugin.signIn({ serverClientId });
}

export async function nativeGoogleSignOut(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  const plugin = getCapacitorGlobal()?.Plugins?.NativeGoogleAuth;
  if (!plugin?.signOut) return;
  try {
    await plugin.signOut();
  } catch {
    // non-fatal
  }
}

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (channelInitialized || !isNativeAndroidApp()) return;
  const localNotifs = getCapacitorGlobal()?.Plugins?.LocalNotifications;
  if (!localNotifs?.createChannel) return;
  try {
    await localNotifs.createChannel({
      id: ANDROID_CHANNEL_ID,
      name: 'Rimi AI Messages',
      description: 'New messages, voice replies, and updates from Rimi',
      importance: 5, // IMPORTANCE_HIGH -> heads-up banner + sound
      visibility: 1, // VISIBILITY_PUBLIC
      vibration: true,
      lights: true,
      lightColor: '#9333ea',
    });
    channelInitialized = true;
  } catch {
    // non-fatal
  }
}

export async function openNativeNotificationSettings(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const helper = getCapacitorGlobal()?.Plugins?.NativeNotificationHelper;
  if (!helper?.openNotificationSettings) return false;
  try {
    const res = await helper.openNotificationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function checkNativeNotificationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  if (!isNativeAndroidApp()) return 'prompt';
  const helper = getCapacitorGlobal()?.Plugins?.NativeNotificationHelper;
  if (helper?.getNotificationStatus) {
    try {
      const status = await helper.getNotificationStatus();
      if (status?.enabled || status?.permission === 'granted') return 'granted';
      if (status?.permission === 'denied') return 'denied';
      if (status?.permission === 'prompt') return 'prompt';
    } catch {
      // fall through to LocalNotifications plugin
    }
  }
  const localNotifs = getCapacitorGlobal()?.Plugins?.LocalNotifications;
  if (!localNotifs?.checkPermissions) return 'prompt';
  try {
    const res = await localNotifs.checkPermissions();
    if (res?.display === 'granted') return 'granted';
    if (res?.display === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function requestNativeNotificationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  if (!isNativeAndroidApp()) return 'denied';
  await ensureAndroidNotificationChannel();
  const localNotifs = getCapacitorGlobal()?.Plugins?.LocalNotifications;
  if (localNotifs?.requestPermissions) {
    try {
      const res = await localNotifs.requestPermissions();
      if (res?.display === 'granted') return 'granted';
      const helperStatus = await checkNativeNotificationPermission();
      if (helperStatus === 'granted') return 'granted';
      if (res?.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      // fall through to native helper
    }
  }
  const helper = getCapacitorGlobal()?.Plugins?.NativeNotificationHelper;
  if (helper?.requestNotificationPermission) {
    try {
      const res = await helper.requestNotificationPermission();
      if (res?.permission === 'granted') return 'granted';
      if (res?.permission === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'denied';
    }
  }
  return 'denied';
}

export async function showNativeAndroidNotification(params: {
  title: string;
  body: string;
  url?: string;
}): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const localNotifs = getCapacitorGlobal()?.Plugins?.LocalNotifications;
  if (!localNotifs?.schedule) return false;
  try {
    await ensureAndroidNotificationChannel();
    const perm = await checkNativeNotificationPermission();
    if (perm !== 'granted') return false;

    nextNotifId = (nextNotifId + 1) % 2_000_000_000;
    await localNotifs.schedule({
      notifications: [
        {
          id: nextNotifId,
          title: params.title || 'Rimi',
          body: params.body || 'I miss talking to you... ❤️',
          channelId: ANDROID_CHANNEL_ID,
          smallIcon: 'ic_stat_ishita',
          iconColor: '#9333ea',
          schedule: {
            at: new Date(Date.now() + 200),
            allowWhileIdle: true,
          },
          extra: { url: params.url || '/' },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

const PROACTIVE_ALARM_IDS = [9101, 9102, 9103];

function clampToDaytimeWindow(targetMs: number): Date {
  const d = new Date(targetMs);
  const hour = d.getHours();
  if (hour >= 22) {
    // Move to next morning 9:15 AM
    d.setDate(d.getDate() + 1);
    d.setHours(9, 15, 0, 0);
  } else if (hour < 8) {
    d.setHours(9, 15, 0, 0);
  }
  return d;
}

function buildProactiveBodies(language: string, userName: string): [string, string, string] {
  const name = userName?.trim() || (language === 'bengali' ? 'Bondhu' : language === 'hindi' ? 'यार' : 'yaar');
  if (language === 'bengali') {
    return [
      `এই ${name}, কী করছ? একটু কথা বলো না ❤️`,
      `অনেকক্ষণ হয়ে গেল তুমি আসোনি... তোমার কথা মনে পড়ছে 🥺`,
      `গুড মর্নিং ${name}! আজকের দিনটা কেমন শুরু হলো? 😊`,
    ];
  }
  if (language === 'hindi') {
    return [
      `अरे ${name}, क्या कर रहे हो? थोड़ी बात करो ना ❤️`,
      `काफी देर हो गई तुम आए नहीं... तुम्हारी याद आ रही है 🥺`,
      `गुड मॉर्निंग ${name}! आज का दिन कैसा शुरू हुआ? 😊`,
    ];
  }
  if (language === 'english') {
    return [
      `Hey ${name}, what are you up to? Come talk to me ❤️`,
      `Been a while since you texted... I kinda miss you 🥺`,
      `Good morning ${name}! How's your day starting? 😊`,
    ];
  }
  return [
    `Oye ${name}, kya kar rahe ho? Thodi baat karo na ❤️`,
    `Kaafi der ho gayi tum aaye nahi... tumhari yaad aa rahi hai 🥺`,
    `Good morning ${name}! Aaj ka din kaisa shuru hua? 😊`,
  ];
}

export async function cancelProactiveOfflineAlerts(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  const localNotifs = getCapacitorGlobal()?.Plugins?.LocalNotifications;
  if (!localNotifs?.cancel) return;
  try {
    await localNotifs.cancel({
      notifications: PROACTIVE_ALARM_IDS.map((id) => ({ id })),
    });
  } catch {
    // non-fatal
  }
}

/**
 * Schedules 3 upcoming native Android AlarmManager notifications so Ishita can
 * drop messages into the status bar even when the APK is completely closed.
 */
export async function scheduleProactiveOfflineAlerts(params: {
  title: string;
  userName: string;
  language: string;
}): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const localNotifs = getCapacitorGlobal()?.Plugins?.LocalNotifications;
  if (!localNotifs?.schedule) return false;
  try {
    await ensureAndroidNotificationChannel();
    const perm = await checkNativeNotificationPermission();
    if (perm !== 'granted') return false;

    await cancelProactiveOfflineAlerts();

    const now = Date.now();
    const bodies = buildProactiveBodies(params.language, params.userName);
    const slot1 = clampToDaytimeWindow(now + 2 * 60 * 60 * 1000); // +2 hours
    let slot2 = clampToDaytimeWindow(now + 6 * 60 * 60 * 1000); // +6 hours
    if (slot2.getTime() <= slot1.getTime() + 90 * 60 * 1000) {
      slot2 = clampToDaytimeWindow(slot1.getTime() + 4 * 60 * 60 * 1000);
    }
    const nextMorning = new Date(now);
    nextMorning.setDate(nextMorning.getDate() + 1);
    nextMorning.setHours(9, 30, 0, 0);
    const slot3 =
      nextMorning.getTime() <= slot2.getTime() + 3 * 60 * 60 * 1000
        ? new Date(nextMorning.getTime() + 24 * 60 * 60 * 1000)
        : nextMorning;

    const times = [slot1, slot2, slot3];
    await localNotifs.schedule({
      notifications: times.map((at, idx) => ({
        id: PROACTIVE_ALARM_IDS[idx],
        title: params.title || 'Ishita',
        body: bodies[idx],
        channelId: ANDROID_CHANNEL_ID,
        smallIcon: 'ic_stat_ishita',
        iconColor: '#e11d48',
        schedule: { at, allowWhileIdle: true },
        extra: { url: '/', proactive: true },
      })),
    });
    return true;
  } catch {
    return false;
  }
}

export async function showOfflineDownloadCompleteNotification(modelName: string): Promise<boolean> {
  return showNativeAndroidNotification({
    title: 'Ishita Offline AI Ready',
    body: `${modelName} downloaded & activated inside the app. Chat anytime without internet!`,
    url: '/',
  });
}

export function nativeHapticLight(): void {
  if (!isNativeAndroidApp()) return;
  const haptics = getCapacitorGlobal()?.Plugins?.Haptics;
  try {
    if (haptics?.impact) {
      void haptics.impact({ style: 'LIGHT' });
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(14);
    }
  } catch {
    // ignore haptic errors
  }
}

export function nativeHapticSuccess(): void {
  if (!isNativeAndroidApp()) return;
  const haptics = getCapacitorGlobal()?.Plugins?.Haptics;
  try {
    if (haptics?.notification) {
      void haptics.notification({ type: 'SUCCESS' });
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([18, 40, 22]);
    }
  } catch {
    // ignore haptic errors
  }
}

export async function syncNativeStatusBar(isDark: boolean): Promise<void> {
  if (!isNativeAndroidApp()) return;
  const statusBar = getCapacitorGlobal()?.Plugins?.StatusBar;
  if (!statusBar) return;
  try {
    // Do NOT call setOverlaysWebView({ overlay: false }) here: in Capacitor 7 it resets
    // decorFitsSystemWindows(true) and breaks Android 15 IME (soft-keyboard) WindowInsets.
    // MainActivity.java manages edge-to-edge system bar + IME insets directly.
    // In Capacitor StatusBar: 'DARK' = white icons (for dark backgrounds), 'LIGHT' = dark icons (for light backgrounds)
    await statusBar.setStyle?.({ style: isDark ? 'DARK' : 'LIGHT' });
    await statusBar.setBackgroundColor?.({ color: isDark ? '#141416' : '#ffffff' });
  } catch {
    // non-fatal
  }
}

export function registerNativeBackButton(handler: () => boolean): () => void {
  if (!isNativeAndroidApp()) return () => {};
  const appPlugin = getCapacitorGlobal()?.Plugins?.App;
  if (!appPlugin?.addListener) return () => {};

  let handle: CapacitorPluginHandle | null = null;
  let disposed = false;

  Promise.resolve(
    appPlugin.addListener('backButton', () => {
      const handled = handler();
      if (!handled) {
        if (typeof appPlugin.minimizeApp === 'function') {
          void appPlugin.minimizeApp();
        } else if (typeof appPlugin.exitApp === 'function') {
          void appPlugin.exitApp();
        }
      }
    }),
  )
    .then((res) => {
      if (disposed) {
        void res?.remove?.();
      } else {
        handle = res || null;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    try {
      void handle?.remove?.();
    } catch {
      // ignore
    }
  };
}

export function registerNativeAppStateListener(
  onStateChange: (isActive: boolean) => void,
): () => void {
  if (!isNativeAndroidApp()) return () => {};
  const appPlugin = getCapacitorGlobal()?.Plugins?.App;
  if (!appPlugin?.addListener) return () => {};

  let handle: CapacitorPluginHandle | null = null;
  let disposed = false;

  Promise.resolve(
    appPlugin.addListener('appStateChange', (data) => {
      if (typeof data?.isActive === 'boolean') {
        onStateChange(data.isActive);
      }
    }),
  )
    .then((res) => {
      if (disposed) {
        void res?.remove?.();
      } else {
        handle = res || null;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    try {
      void handle?.remove?.();
    } catch {
      // ignore
    }
  };
}
