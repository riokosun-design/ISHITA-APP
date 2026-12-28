import type { LanguagePref } from '../types';

export const GUEST_PREVIEW_UID = 'guest_preview_user';
export const GUEST_PREVIEW_MAX_MESSAGES = 5;
export const GUEST_PREVIEW_COUNT_KEY = 'ishita_guest_preview_msg_count_v1';
export const PENDING_GOOGLE_ONBOARD_KEY = 'ishita_pending_google_onboard_v1';

export interface GuestPreviewQuota {
  used: number;
  limit: number;
  remaining: number;
  reachedLimit: boolean;
}

export interface PendingGoogleOnboardPrefs {
  name: string;
  dob: string;
  language: LanguagePref;
}

export interface MappedFirebaseAuthError {
  code: string;
  message: string;
  isUnauthorizedDomain: boolean;
  shouldFallbackToRedirect: boolean;
}

export function isGuestPreviewSession(params: {
  uid?: string | null;
  hasFirebaseUser: boolean;
}): boolean {
  return !params.hasFirebaseUser && params.uid === GUEST_PREVIEW_UID;
}

export function clampGuestPreviewCount(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

export function getGuestPreviewQuota(
  usedCount: number,
  isGuest: boolean,
  limit: number = GUEST_PREVIEW_MAX_MESSAGES,
): GuestPreviewQuota {
  const safeLimit = Math.max(1, Math.floor(limit));
  const used = clampGuestPreviewCount(usedCount);
  const remaining = Math.max(0, safeLimit - used);
  return {
    used: Math.min(used, safeLimit),
    limit: safeLimit,
    remaining,
    reachedLimit: isGuest && used >= safeLimit,
  };
}

export function readGuestPreviewMsgCount(storage?: Pick<Storage, 'getItem'> | null): number {
  const target = storage !== undefined ? storage : safeLocalStorage();
  if (!target) return 0;
  try {
    const raw = target.getItem(GUEST_PREVIEW_COUNT_KEY);
    if (!raw) return 0;
    return clampGuestPreviewCount(Number(raw));
  } catch {
    return 0;
  }
}

export function writeGuestPreviewMsgCount(
  count: number,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const target = storage !== undefined ? storage : safeLocalStorage();
  if (!target) return;
  try {
    target.setItem(GUEST_PREVIEW_COUNT_KEY, String(clampGuestPreviewCount(count)));
  } catch {
    // ignore storage errors
  }
}

export function clearGuestPreviewMsgCount(storage?: Pick<Storage, 'removeItem'> | null): void {
  const target = storage !== undefined ? storage : safeLocalStorage();
  if (!target) return;
  try {
    target.removeItem(GUEST_PREVIEW_COUNT_KEY);
  } catch {
    // ignore storage errors
  }
}

export function savePendingGoogleOnboard(
  prefs: PendingGoogleOnboardPrefs,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const target = storage !== undefined ? storage : safeSessionStorage() || safeLocalStorage();
  if (!target) return;
  try {
    target.setItem(PENDING_GOOGLE_ONBOARD_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function loadPendingGoogleOnboard(
  storage?: Pick<Storage, 'getItem'> | null,
): PendingGoogleOnboardPrefs | null {
  const target = storage !== undefined ? storage : safeSessionStorage() || safeLocalStorage();
  if (!target) return null;
  try {
    const raw = target.getItem(PENDING_GOOGLE_ONBOARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGoogleOnboardPrefs>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.name !== 'string' || !parsed.name.trim()) return null;
    const lang = parsed.language;
    const validLang: LanguagePref =
      lang === 'english' || lang === 'hindi' || lang === 'bengali' || lang === 'hinglish'
        ? lang
        : 'hinglish';
    return {
      name: parsed.name.trim(),
      dob: typeof parsed.dob === 'string' && parsed.dob ? parsed.dob : '1999-08-15',
      language: validLang,
    };
  } catch {
    return null;
  }
}

export function clearPendingGoogleOnboard(storage?: Pick<Storage, 'removeItem'> | null): void {
  if (storage !== undefined) {
    try {
      storage?.removeItem(PENDING_GOOGLE_ONBOARD_KEY);
    } catch {
      // ignore storage errors
    }
    return;
  }
  try {
    safeSessionStorage()?.removeItem(PENDING_GOOGLE_ONBOARD_KEY);
  } catch {
    // ignore
  }
  try {
    safeLocalStorage()?.removeItem(PENDING_GOOGLE_ONBOARD_KEY);
  } catch {
    // ignore
  }
}

export function isInCrossOriginIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function formatFirebaseAuthError(
  err: unknown,
  currentHost?: string,
): MappedFirebaseAuthError {
  const rawCode =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const rawMessage =
    err instanceof Error ? err.message.replace(/^Firebase:\s*/i, '').trim() : String(err || '').trim();
  const host =
    (currentHost && currentHost.trim()) ||
    (typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '');

  switch (rawCode) {
    case 'auth/unauthorized-domain':
      return {
        code: rawCode,
        message: host
          ? `Domain "${host}" is not authorized for Google Sign-In. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`
          : 'This domain is not authorized for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains.',
        isUnauthorizedDomain: true,
        shouldFallbackToRedirect: false,
      };
    case 'auth/popup-blocked':
      return {
        code: rawCode,
        message: 'Browser blocked the Google sign-in popup. Trying redirect sign-in instead...',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: true,
      };
    case 'auth/operation-not-supported-in-this-environment':
      return {
        code: rawCode,
        message: 'Popup sign-in is not supported in this browser. Trying redirect sign-in instead...',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: true,
      };
    case 'auth/popup-closed-by-user':
      return {
        code: rawCode,
        message: 'Google Sign-In popup was closed before finishing. Please try again.',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: false,
      };
    case 'auth/cancelled-popup-request':
      return {
        code: rawCode,
        message: 'Sign-in was interrupted. Please tap Continue with Google again.',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: false,
      };
    case 'auth/operation-not-allowed':
      return {
        code: rawCode,
        message:
          'Google Sign-In is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: false,
      };
    case 'auth/network-request-failed':
      return {
        code: rawCode,
        message: 'Network error during Google Sign-In. Check your internet connection and retry.',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: false,
      };
    case 'auth/web-storage-unsupported':
      return {
        code: rawCode,
        message: 'Browser storage/cookies are blocked. Enable cookies or open Rimi AI in Chrome.',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: false,
      };
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return {
        code: rawCode,
        message: `Firebase configuration rejected Google Sign-In (${rawCode}). Check OAuth setup in Firebase Console.`,
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: false,
      };
    case 'auth/internal-error':
      return {
        code: rawCode,
        message:
          'Google Sign-In hit a temporary internal error. Check Authorized domains and try again in Chrome.',
        isUnauthorizedDomain: false,
        shouldFallbackToRedirect: true,
      };
    default:
      return {
        code: rawCode || 'auth/unknown',
        message: rawMessage || 'Google Sign-In failed. Please try again.',
        isUnauthorizedDomain: rawMessage.toLowerCase().includes('unauthorized-domain'),
        shouldFallbackToRedirect: false,
      };
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}
