import crypto from 'node:crypto';
import type express from 'express';

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0452304372';
const DEFAULT_SUPER_ADMIN_EMAIL = 'santonusafi171@gmail.com';

const ALLOWED_PUSH_HOST_EXACT = new Set<string>([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'notify.windows.com',
  'web.push.apple.com',
]);

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.apple.com',
  '.push.samsung.com',
  '.samsungosp.com',
];

export interface AllowedOriginConfig {
  allowedOrigins: Set<string>;
  isProd: boolean;
}

export function buildAllowedOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const allowed = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
    'https://ishita-app.onrender.com',
  ]);
  const appUrl = (env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) {
    allowed.add(appUrl);
  }
  const extraRaw = (env.ALLOWED_ORIGINS || '').trim();
  if (extraRaw) {
    for (const part of extraRaw.split(',')) {
      const cleaned = part.trim().replace(/\/+$/, '');
      if (cleaned) allowed.add(cleaned);
    }
  }
  return allowed;
}

/**
 * Checks whether an HTTP/WebSocket Origin header belongs to an approved client.
 * Keeps Capacitor Android WebView origins (`https://localhost`, `capacitor://localhost`)
 * working in production while blocking arbitrary external origins and dev-only ports.
 */
export function isAllowedOrigin(
  origin: string | undefined,
  config: AllowedOriginConfig,
): boolean {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === 'null') return false;

  if (config.allowedOrigins.has(trimmed)) {
    return true;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  // Never allow credentials/paths/queries in origin matching
  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return false;
  }

  const host = parsed.hostname.toLowerCase();

  // Only allow arbitrary localhost / 127.0.0.1 dev ports and AI Studio dev/preview subdomains outside production
  if (!config.isProd) {
    if (host === 'localhost' || host === '127.0.0.1') {
      return true;
    }
    if (
      parsed.protocol === 'https:' &&
      (host.startsWith('ais-dev-') || host.startsWith('ais-pre-')) &&
      host.endsWith('.run.app')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Prevents SSRF via /api/push/subscribe by allowing only HTTPS endpoints on official Web Push relays.
 */
export function isValidPushEndpointUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local')) return false;
  // Block raw IPv4 and IPv6 literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return false;

  if (ALLOWED_PUSH_HOST_EXACT.has(host)) return true;
  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/**
 * Resolves a safe public base URL for webhook display without reflecting arbitrary Host headers in production.
 */
export function resolveSafeWebhookBaseUrl(params: {
  configuredAppUrl?: string;
  isProd: boolean;
  reqProtocol?: string;
  reqHost?: string;
}): string {
  const configured = (params.configuredAppUrl || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // fall through
    }
  }

  if (params.isProd) {
    return 'https://ishita-app.onrender.com';
  }

  const host = (params.reqHost || '').trim().toLowerCase();
  if (/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) {
    const proto = params.reqProtocol === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

/**
 * Applies baseline HTTP security headers while preserving iframe compatibility for preview environments.
 */
export function applySecurityHeaders(
  req: express.Request,
  res: express.Response,
  isProd: boolean,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()',
  );

  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (isProd || req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

export interface RateLimiterOptions {
  max: number;
  windowMs: number;
  maxTrackedKeys?: number;
  nowFn?: () => number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Bounded-memory sliding-window rate limiter keyed by client IP (or IP + route bucket).
 */
export function createSlidingWindowRateLimiter(options: RateLimiterOptions) {
  const max = Math.max(1, Math.floor(options.max));
  const windowMs = Math.max(1000, Math.floor(options.windowMs));
  const maxTrackedKeys = Math.max(256, Math.floor(options.maxTrackedKeys ?? 5000));
  const nowFn = options.nowFn ?? Date.now;
  const buckets = new Map<string, number[]>();
  let lastSweepAt = nowFn();

  const sweep = (now: number) => {
    const cutoff = now - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const kept = timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, kept);
      }
    }
    // Bound memory strictly if flooded from many spoofed keys
    if (buckets.size > maxTrackedKeys) {
      const overflow = buckets.size - maxTrackedKeys;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
    lastSweepAt = now;
  };

  const check = (key: string): RateLimitCheckResult => {
    const now = nowFn();
    if (now - lastSweepAt >= windowMs || buckets.size > maxTrackedKeys) {
      sweep(now);
    }
    const safeKey = key.slice(0, 128) || 'unknown';
    const cutoff = now - windowMs;
    const prev = (buckets.get(safeKey) || []).filter((t) => t > cutoff);

    if (prev.length >= max) {
      buckets.set(safeKey, prev);
      const oldest = prev[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    prev.push(now);
    buckets.set(safeKey, prev);
    return { allowed: true, remaining: Math.max(0, max - prev.length), retryAfterSec: 0 };
  };

  const middleware =
    (bucketName: string): express.RequestHandler =>
    (req, res, next) => {
      const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
      const result = check(`${bucketName}:${ip}`);
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        res.status(429).json({
          ok: false,
          error: 'Too many requests. Please slow down and try again shortly.',
          retryAfterSec: result.retryAfterSec,
        });
        return;
      }
      next();
    };

  return { check, middleware };
}

export function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const match = /^Bearer\s+([A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+)$/i.exec(
    headerValue.trim(),
  );
  return match ? match[1] : null;
}

interface CertCacheEntry {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let cachedGoogleCerts: CertCacheEntry | null = null;

function decodeBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function fetchGoogleSigningCerts(
  fetchImpl: typeof fetch,
  forceRefresh = false,
): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && cachedGoogleCerts.expiresAtMs > now) {
    return cachedGoogleCerts.certs;
  }
  try {
    const res = await fetchImpl(GOOGLE_SECURETOKEN_CERTS_URL, {
      method: 'GET',
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const certs = (await res.json()) as Record<string, string>;
    if (!certs || typeof certs !== 'object') return null;

    const cc = res.headers.get('cache-control') || '';
    const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
    const maxAgeSec = maxAgeMatch ? Math.min(21600, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
    cachedGoogleCerts = {
      certs,
      expiresAtMs: now + maxAgeSec * 1000,
    };
    return certs;
  } catch {
    return null;
  }
}

export interface VerifiedFirebaseTokenResult {
  valid: boolean;
  isSuperAdmin: boolean;
  uid?: string;
  email?: string;
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) against Google's official public x509 certs.
 * Fails closed whenever a token is absent, malformed, expired, for the wrong project, or unverified.
 */
export async function verifyFirebaseSuperAdminToken(params: {
  tokenOrAuthHeader: string | undefined;
  projectId?: string;
  adminEmail?: string;
  certsOverride?: Record<string, string>;
  fetchImpl?: typeof fetch;
  nowEpochSec?: number;
}): Promise<VerifiedFirebaseTokenResult> {
  const raw = (params.tokenOrAuthHeader || '').trim();
  if (!raw) return { valid: false, isSuperAdmin: false };

  const token = raw.toLowerCase().startsWith('bearer ')
    ? extractBearerToken(raw)
    : /^[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+$/.test(raw)
      ? raw
      : null;
  if (!token) return { valid: false, isSuperAdmin: false };

  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, isSuperAdmin: false };

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };
  try {
    header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8'));
  } catch {
    return { valid: false, isSuperAdmin: false };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { valid: false, isSuperAdmin: false };
  }

  const projectId = (params.projectId || process.env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
  const adminEmail = (
    params.adminEmail ||
    process.env.SUPER_ADMIN_EMAIL ||
    DEFAULT_SUPER_ADMIN_EMAIL
  )
    .trim()
    .toLowerCase();
  const nowSec = params.nowEpochSec ?? Math.floor(Date.now() / 1000);

  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    return { valid: false, isSuperAdmin: false };
  }

  const fetchImpl = params.fetchImpl ?? fetch;
  let certs = params.certsOverride ?? (await fetchGoogleSigningCerts(fetchImpl));
  let certPem = certs?.[header.kid];
  if (!certPem && !params.certsOverride) {
    certs = await fetchGoogleSigningCerts(fetchImpl, true);
    certPem = certs?.[header.kid];
  }
  if (!certPem) {
    return { valid: false, isSuperAdmin: false };
  }

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signatureOk = verifier.verify(certPem, decodeBase64Url(parts[2]));
    if (!signatureOk) {
      return { valid: false, isSuperAdmin: false };
    }
  } catch {
    return { valid: false, isSuperAdmin: false };
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const isSuperAdmin = Boolean(payload.email_verified && email && email === adminEmail);

  return {
    valid: true,
    isSuperAdmin,
    uid: payload.sub,
    email: email || undefined,
  };
}
