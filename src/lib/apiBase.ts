/**
 * Resolves backend API & WebSocket URLs across:
 * - Web / Render / AI Studio dev (same-origin relative URLs when VITE_API_BASE_URL is empty)
 * - Capacitor / Android APK builds (absolute URL pointing at the Render backend)
 */

const DEFAULT_NATIVE_API_BASE = 'https://ishita-app.onrender.com';

function stripTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function isCapacitorOrFileRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  const host = window.location.hostname;
  if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') {
    return true;
  }
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (typeof win.Capacitor?.isNativePlatform === 'function' && win.Capacitor.isNativePlatform()) {
    return true;
  }
  // Capacitor Android WebView with androidScheme: 'https' serves assets from https://localhost (no port)
  if (proto === 'https:' && host === 'localhost' && !window.location.port) {
    return true;
  }
  return false;
}

export function getApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL)
      : '';
  const cleaned = stripTrailingSlash(configured);
  if (cleaned) return cleaned;
  if (isCapacitorOrFileRuntime()) return DEFAULT_NATIVE_API_BASE;
  return '';
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function apiWsUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  if (base) {
    if (base.startsWith('https://')) {
      return `wss://${base.slice('https://'.length)}${normalizedPath}`;
    }
    if (base.startsWith('http://')) {
      return `ws://${base.slice('http://'.length)}${normalizedPath}`;
    }
    return `${base}${normalizedPath}`;
  }
  const protocol =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
  return `${protocol}//${host}${normalizedPath}`;
}
