import { useCallback, useEffect, useRef, useState } from 'react';
import type { LanguagePref } from '../types';
import { apiUrl } from '../lib/apiBase';
import {
  cancelProactiveOfflineAlerts,
  checkNativeNotificationPermission,
  ensureAndroidNotificationChannel,
  isNativeAndroidApp,
  openNativeNotificationSettings,
  registerNativeAppStateListener,
  requestNativeNotificationPermission,
  scheduleProactiveOfflineAlerts,
  showNativeAndroidNotification,
} from '../lib/nativeAndroid';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true
    );
  });

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
    }
    return outcome;
  }, [deferredPrompt]);

  return {
    canInstall: Boolean(deferredPrompt) && !isInstalled,
    isInstalled,
    promptInstall,
  };
}

export interface UsePushNotificationsParams {
  userId?: string;
  userName?: string;
  personaName?: string;
  language?: LanguagePref;
  lastUserMsgAt?: number | null;
  enabled?: boolean;
}

export function usePushNotifications(params: UsePushNotificationsParams) {
  const isNativeAndroid = isNativeAndroidApp();
  const webPushSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator;
  const supported = isNativeAndroid || webPushSupported;

  const [permission, setPermission] = useState<NotificationPermission>(() =>
    !isNativeAndroid && webPushSupported ? Notification.permission : 'default',
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const appInForegroundRef = useRef<boolean>(true);

  const syncSubscriptionToServer = useCallback(
    async (reg: ServiceWorkerRegistration) => {
      if (!params.userId || !('pushManager' in reg)) return false;
      try {
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          const keyRes = await fetch(apiUrl('/api/push/vapid-public-key'));
          if (!keyRes.ok) return false;
          const keyJson = (await keyRes.json()) as { publicKey?: string };
          if (!keyJson.publicKey) return false;
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(keyJson.publicKey) as unknown as BufferSource,
          });
        }
        await fetch(apiUrl('/api/push/subscribe'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: sub.toJSON(),
            userId: params.userId,
            userName: params.userName || 'Friend',
            personaName: params.personaName || 'Rimi',
            language: params.language || 'hinglish',
            lastUserMsgAt: params.lastUserMsgAt ?? null,
          }),
        });
        setIsSubscribed(true);
        return true;
      } catch {
        return false;
      }
    },
    [params.language, params.lastUserMsgAt, params.personaName, params.userId, params.userName],
  );

  const NOTIF_OPT_OUT_KEY = 'ishita_notif_user_opt_out_v1';
  const autoPromptAttemptedRef = useRef<boolean>(false);

  const scheduleBackgroundCheckIns = useCallback(() => {
    if (!isNativeAndroid || params.enabled === false) return;
    try {
      if (localStorage.getItem(NOTIF_OPT_OUT_KEY) === '1') return;
    } catch {
      // ignore storage errors
    }
    void scheduleProactiveOfflineAlerts({
      title: params.personaName || 'Rimi',
      userName: params.userName || 'Friend',
      language: params.language || 'hinglish',
    });
  }, [isNativeAndroid, params.enabled, params.language, params.personaName, params.userName]);

  // Initialize Android native notification channel & live status sync (independent of userId so auth changes never cancel prompt)
  useEffect(() => {
    if (isNativeAndroid) {
      let active = true;
      const syncNativeStatus = async (allowPrompt: boolean) => {
        const optedOut = (() => {
          try {
            return localStorage.getItem(NOTIF_OPT_OUT_KEY) === '1';
          } catch {
            return false;
          }
        })();
        await ensureAndroidNotificationChannel();
        if (!active) return;
        let perm = await checkNativeNotificationPermission();
        if (!active) return;

        if (allowPrompt && perm === 'prompt' && !optedOut && !autoPromptAttemptedRef.current) {
          autoPromptAttemptedRef.current = true;
          await new Promise((r) => globalThis.setTimeout(r, 600));
          if (!active) return;
          perm = await requestNativeNotificationPermission();
          if (!active) return;
        }

        const isGranted = perm === 'granted';
        setPermission(isGranted ? 'granted' : perm === 'denied' ? 'denied' : 'default');
        setIsSubscribed(isGranted && !optedOut);
        if (isGranted && !optedOut) {
          void cancelProactiveOfflineAlerts();
        }
      };

      void syncNativeStatus(true);

      const unsubState = registerNativeAppStateListener((isActive) => {
        appInForegroundRef.current = isActive;
        if (isActive) {
          void syncNativeStatus(false);
        } else {
          scheduleBackgroundCheckIns();
        }
      });

      const onVisibility = () => {
        if (document.visibilityState === 'hidden') {
          scheduleBackgroundCheckIns();
        } else if (document.visibilityState === 'visible') {
          void syncNativeStatus(false);
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', scheduleBackgroundCheckIns);

      return () => {
        active = false;
        unsubState();
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', scheduleBackgroundCheckIns);
      };
    }

    if (!webPushSupported) return;
    let active = true;
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(async (reg) => {
        if (!active) return;
        swRegRef.current = reg;
        setPermission(Notification.permission);
        if (Notification.permission === 'granted' && 'pushManager' in reg) {
          const existing = await reg.pushManager.getSubscription();
          if (existing) {
            setIsSubscribed(true);
            if (params.userId) {
              void syncSubscriptionToServer(reg);
            }
          } else if (params.userId && params.enabled !== false) {
            // Permission is already granted: auto-subscribe quietly by default
            void syncSubscriptionToServer(reg);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    isNativeAndroid,
    params.enabled,
    params.userId,
    scheduleBackgroundCheckIns,
    webPushSupported,
    syncSubscriptionToServer,
  ]);

  const enablePushNotifications = useCallback(async (): Promise<{
    granted: boolean;
    subscribed: boolean;
    reason?: string;
  }> => {
    try {
      localStorage.removeItem(NOTIF_OPT_OUT_KEY);
    } catch {
      // ignore storage errors
    }

    if (isNativeAndroid) {
      setBusy(true);
      try {
        const before = await checkNativeNotificationPermission();
        if (before === 'granted') {
          setPermission('granted');
          setIsSubscribed(true);
          scheduleBackgroundCheckIns();
          return { granted: true, subscribed: true };
        }
        const next = await requestNativeNotificationPermission();
        const granted = next === 'granted';
        setPermission(granted ? 'granted' : next === 'denied' ? 'denied' : 'default');
        setIsSubscribed(granted);
        if (granted) {
          scheduleBackgroundCheckIns();
          return { granted: true, subscribed: true };
        }
        // If Android OS suppressed the prompt (previously denied), jump straight to Rimi AI's Notification Settings!
        const opened = await openNativeNotificationSettings();
        return {
          granted: false,
          subscribed: false,
          reason: opened
            ? 'Turn ON "Notifications" in the opened screen, then return to Rimi AI.'
            : 'Allow Notifications in Android App Settings for Rimi AI.',
        };
      } finally {
        setBusy(false);
      }
    }

    if (!webPushSupported) {
      return { granted: false, subscribed: false, reason: 'Notifications are not supported in this browser.' };
    }
    setBusy(true);
    try {
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== 'granted') {
        return {
          granted: false,
          subscribed: false,
          reason: 'Please allow notifications in browser settings to receive background messages.',
        };
      }
      const reg = swRegRef.current || (await navigator.serviceWorker.ready);
      swRegRef.current = reg;
      const subscribed = await syncSubscriptionToServer(reg);
      return { granted: true, subscribed };
    } finally {
      setBusy(false);
    }
  }, [isNativeAndroid, scheduleBackgroundCheckIns, webPushSupported, syncSubscriptionToServer]);

  const disablePushNotifications = useCallback(async () => {
    try {
      localStorage.setItem(NOTIF_OPT_OUT_KEY, '1');
    } catch {
      // ignore storage errors
    }
    if (isNativeAndroid) {
      await cancelProactiveOfflineAlerts();
      setIsSubscribed(false);
      return;
    }
    if (!webPushSupported) return;
    setBusy(true);
    try {
      const reg = swRegRef.current || (await navigator.serviceWorker.getRegistration('/'));
      if (reg && 'pushManager' in reg) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await fetch(apiUrl('/api/push/unsubscribe'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => {});
          await sub.unsubscribe().catch(() => {});
        }
      }
      setIsSubscribed(false);
    } finally {
      setBusy(false);
    }
  }, [isNativeAndroid, webPushSupported]);

  const showIncomingNotification = useCallback(
    async (options: { title: string; body: string; tag?: string; forceWhenVisible?: boolean }) => {
      if (isNativeAndroid) {
        if (params.enabled === false && !options.forceWhenVisible) return false;
        if (!options.forceWhenVisible && appInForegroundRef.current && document.visibilityState === 'visible') {
          return false;
        }
        return showNativeAndroidNotification({
          title: options.title,
          body: options.body,
          url: '/',
        });
      }

      if (!webPushSupported || Notification.permission !== 'granted') return false;
      if (params.enabled === false && !options.forceWhenVisible) return false;
      if (!options.forceWhenVisible && document.visibilityState === 'visible') {
        return false;
      }
      try {
        const reg = swRegRef.current || (await navigator.serviceWorker.ready);
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(options.title, {
            body: options.body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: options.tag || 'ishita-chat-msg',
            renotify: true,
            data: { url: '/' },
          } as NotificationOptions);
          return true;
        }
        new Notification(options.title, {
          body: options.body,
          icon: '/pwa-192x192.png',
          tag: options.tag || 'ishita-chat-msg',
        });
        return true;
      } catch {
        return false;
      }
    },
    [isNativeAndroid, params.enabled, webPushSupported],
  );

  const sendTestNotification = useCallback(async () => {
    const title = params.personaName || 'Rimi';
    const fallbackBody =
      params.language === 'bengali'
        ? `এই ${params.userName || 'Bondhu'}, তোমার কথা খুব মনে পড়ছে... একটু কথা বলো না? ❤️`
        : params.language === 'hindi'
          ? `अरे ${params.userName || 'यार'}, तुम्हारी बहुत याद आ रही है... बात करोगे ना? ❤️`
          : params.language === 'english'
            ? `Hey ${params.userName || 'there'}, I miss you... come chat with me ❤️`
            : `Oye ${params.userName || 'yaar'}, tumhari bahut yaad aa rahi hai... baat karoge na? ❤️`;

    if (isNativeAndroid) {
      const currentPerm = await checkNativeNotificationPermission();
      if (currentPerm !== 'granted') {
        const res = await enablePushNotifications();
        if (!res.granted) {
          return { ok: false, message: res.reason || 'Notification permission denied.' };
        }
      }
      const shown = await showNativeAndroidNotification({
        title,
        body: fallbackBody,
        url: '/',
      });
      return {
        ok: shown,
        message: shown
          ? 'Android status-bar notification sent!'
          : 'Could not display notification — check Android app notification settings.',
      };
    }

    if (!webPushSupported) return { ok: false, message: 'Notifications unsupported in this browser.' };
    if (Notification.permission !== 'granted') {
      const res = await enablePushNotifications();
      if (!res.granted) {
        return { ok: false, message: res.reason || 'Notification permission denied.' };
      }
    }

    // Ask server push endpoint first (works even when offline/backgrounded via VAPID)
    if (params.userId) {
      try {
        const pushRes = await fetch(apiUrl('/api/push/test'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: params.userId,
            personaName: title,
            userName: params.userName || 'Friend',
            language: params.language || 'hinglish',
            body: fallbackBody,
          }),
        });
        if (pushRes.ok) {
          const json = (await pushRes.json()) as { delivered?: number };
          if ((json.delivered || 0) > 0) {
            return { ok: true, message: 'Status-bar push notification delivered!' };
          }
        }
      } catch {
        // Fallback immediately to local Service Worker notification
      }
    }

    const shown = await showIncomingNotification({
      title,
      body: fallbackBody,
      tag: 'ishita-test-local',
      forceWhenVisible: true,
    });
    return {
      ok: shown,
      message: shown
        ? 'Notification sent to your status bar!'
        : 'Could not display notification — check browser permissions.',
    };
  }, [
    enablePushNotifications,
    isNativeAndroid,
    params.language,
    params.personaName,
    params.userId,
    params.userName,
    showIncomingNotification,
    webPushSupported,
  ]);

  const openNotificationSettings = useCallback(async () => {
    if (isNativeAndroid) {
      await openNativeNotificationSettings();
    }
  }, [isNativeAndroid]);

  return {
    supported,
    permission,
    isSubscribed,
    busy,
    enablePushNotifications,
    disablePushNotifications,
    openNotificationSettings,
    showIncomingNotification,
    sendTestNotification,
  };
}
