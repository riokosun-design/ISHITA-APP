import crypto from 'node:crypto';
import type { OfflineLicenseClaims } from '../engine/offlineLocalAi.ts';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

/**
 * Cryptographic ECDSA P-256 (ES256) Offline License JWT Signer & Verifier.
 * - Keeps the private key strictly server-side (supports OFFLINE_JWT_PRIVATE_KEY_PEM env var or ephemeral P-256 keypair).
 * - Exports the public key PEM so Android / client apps can verify offline JWTs with ZERO internet for 7 days.
 */
export class OfflineLicenseJwtService {
  private privateKey: crypto.KeyObject;
  private publicKey: crypto.KeyObject;
  public readonly publicKeyPem: string;

  constructor(privateKeyPem?: string) {
    const envPem = (privateKeyPem || process.env.OFFLINE_JWT_PRIVATE_KEY_PEM || '').trim();
    if (envPem) {
      this.privateKey = crypto.createPrivateKey(envPem);
      this.publicKey = crypto.createPublicKey(this.privateKey);
    } else {
      const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      this.privateKey = pair.privateKey;
      this.publicKey = pair.publicKey;
    }
    this.publicKeyPem = this.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  }

  issueLicenseJwt(params: {
    userId: string;
    deviceAndroidId: string;
    planSku: 'offline_saver_2m' | 'offline_monthly' | 'offline_voice_pro';
    planExpiryUtcMs: number;
    nowUtcMs?: number;
    graceDays?: number;
  }): { jwt: string; claims: OfflineLicenseClaims } {
    const now = params.nowUtcMs ?? Date.now();
    const graceMs = (params.graceDays ?? 7) * 24 * 60 * 60 * 1000;
    const offlineGraceUntil = Math.min(params.planExpiryUtcMs, now + Math.max(SEVEN_DAYS_MS, graceMs));

    const claims: OfflineLicenseClaims = {
      jti: `ofl_${now}_${crypto.randomBytes(8).toString('hex')}`,
      user_id: params.userId,
      device_android_id: params.deviceAndroidId,
      plan_sku: params.planSku,
      plan_expiry_utc: params.planExpiryUtcMs,
      offline_grace_until: offlineGraceUntil,
      issued_at_utc: now,
    };

    const header = { alg: 'ES256', typ: 'JWT' };
    const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claims))}`;
    const signature = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
      key: this.privateKey,
      dsaEncoding: 'ieee-p1363',
    });

    return {
      jwt: `${signingInput}.${base64UrlEncode(signature)}`,
      claims,
    };
  }

  verifyLicenseJwt(token: string): { valid: boolean; claims?: OfflineLicenseClaims; error?: string } {
    try {
      const parts = String(token || '').trim().split('.');
      if (parts.length !== 3) return { valid: false, error: 'Malformed JWT' };
      const [headerB64, payloadB64, sigB64] = parts;
      const signingInput = `${headerB64}.${payloadB64}`;
      const sigBuf = base64UrlDecode(sigB64);

      const verified = crypto.verify(
        'sha256',
        Buffer.from(signingInput, 'utf8'),
        { key: this.publicKey, dsaEncoding: 'ieee-p1363' },
        sigBuf,
      );
      if (!verified) return { valid: false, error: 'Invalid ECDSA signature' };

      const claims = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as OfflineLicenseClaims;
      if (!claims.user_id || !claims.device_android_id || !claims.plan_expiry_utc) {
        return { valid: false, error: 'Incomplete JWT claims' };
      }
      return { valid: true, claims };
    } catch {
      return { valid: false, error: 'JWT verification error' };
    }
  }
}
