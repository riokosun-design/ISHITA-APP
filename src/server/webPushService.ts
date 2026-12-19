import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LanguagePref } from '../types.ts';

export interface PushSubscriptionRecord {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  userId: string;
  userName: string;
  personaName: string;
  language: LanguagePref;
  lastUserMsgAt: number | null;
  lastPushSentAt: number | null;
  proactiveDayKey: string;
  proactiveSentToday: number;
  proactiveSingleCountToday: number;
  proactiveBurstCountToday: number;
  lastProactiveKind: 'single' | 'burst' | null;
  createdAt: number;
  updatedAt: number;
}

export interface VapidKeyPair {
  publicKey: string; // base64url uncompressed 65-byte EC P-256 point
  privateJwk: crypto.JsonWebKey;
  subject: string;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  badge?: string;
  icon?: string;
  data?: Record<string, unknown>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const VAPID_FILE = path.join(DATA_DIR, 'vapid-keys.json');
const SUBS_FILE = path.join(DATA_DIR, 'push-subscriptions.json');

export function toBase64Url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function fromBase64Url(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function ensureDataDir(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    // ignore read-only fs errors; memory state still works
  }
}

export function generateVapidKeyPair(subject = 'mailto:hello@ishita.companion.app'): VapidKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const pubJwk = publicKey.export({ format: 'jwk' });
  const privJwk = privateKey.export({ format: 'jwk' });
  const xBuf = fromBase64Url(String(pubJwk.x));
  const yBuf = fromBase64Url(String(pubJwk.y));
  const uncompressed = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);
  return {
    publicKey: toBase64Url(uncompressed),
    privateJwk: privJwk,
    subject,
  };
}

/**
 * Signs a VAPID JWT (ES256 raw IEEE P1363 64-byte signature) for the target push service origin.
 */
export function signVapidJwt(params: {
  audience: string;
  subject: string;
  privateJwk: crypto.JsonWebKey;
  expiresInSec?: number;
  nowSec?: number;
}): string {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = nowSec + (params.expiresInSec ?? 12 * 3600);

  const header = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = toBase64Url(
    Buffer.from(
      JSON.stringify({
        aud: params.audience,
        exp,
        sub: params.subject,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const keyObj = crypto.createPrivateKey({ key: params.privateJwk, format: 'jwk' });
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: keyObj,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${toBase64Url(signature)}`;
}

function hkdfExtractAndExpand(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  const blocks: Buffer[] = [];
  let prev = Buffer.alloc(0);
  let counter = 1;
  while (Buffer.concat(blocks).length < length) {
    const hmac = crypto.createHmac('sha256', prk);
    hmac.update(prev);
    hmac.update(info);
    hmac.update(Buffer.from([counter]));
    prev = hmac.digest();
    blocks.push(prev);
    counter += 1;
  }
  return Buffer.concat(blocks).subarray(0, length);
}

/**
 * Encrypts a JSON/UTF-8 Web Push payload strictly following RFC 8291 + RFC 8188 (`aes128gcm`).
 */
export function encryptWebPushPayload(params: {
  payload: string | Buffer;
  p256dhBase64Url: string;
  authBase64Url: string;
  salt?: Buffer;
}): { body: Buffer; salt: Buffer; serverPublicKey: Buffer } {
  const uaPublicBytes = fromBase64Url(params.p256dhBase64Url);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Invalid client p256dh public key');
  }
  const authSecret = fromBase64Url(params.authBase64Url);
  if (authSecret.length < 16) {
    throw new Error('Invalid client auth secret');
  }

  const ecdh = crypto.createECDH('prime256v1');
  const asPublicBytes = ecdh.generateKeys();
  const sharedSecret = ecdh.computeSecret(uaPublicBytes);

  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\x00', 'utf8'),
    uaPublicBytes,
    asPublicBytes,
  ]);
  const ikm = hkdfExtractAndExpand(authSecret, sharedSecret, keyInfo, 32);

  const salt = params.salt && params.salt.length === 16 ? params.salt : crypto.randomBytes(16);
  const cek = hkdfExtractAndExpand(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\x00', 'utf8'), 16);
  const nonce = hkdfExtractAndExpand(salt, ikm, Buffer.from('Content-Encoding: nonce\x00', 'utf8'), 12);

  const plainBuf = Buffer.isBuffer(params.payload)
    ? params.payload
    : Buffer.from(params.payload, 'utf8');
  const paddedRecord = Buffer.concat([plainBuf, Buffer.from([0x02])]);

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(paddedRecord), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // RFC 8188 aes128gcm header: salt(16) || rs(4 uint32be) || idlen(1=65) || keyid(65)
  const header = Buffer.alloc(16 + 4 + 1 + asPublicBytes.length);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublicBytes.length, 20);
  asPublicBytes.copy(header, 21);

  return {
    body: Buffer.concat([header, encrypted, authTag]),
    salt,
    serverPublicKey: asPublicBytes,
  };
}

export class WebPushService {
  private vapid: VapidKeyPair;
  private subscriptions = new Map<string, PushSubscriptionRecord>();
  private persistToDisk: boolean;

  constructor(options?: { persistToDisk?: boolean }) {
    this.persistToDisk = options?.persistToDisk ?? process.env.NODE_ENV !== 'test';
    this.vapid = this.loadOrCreateVapid();
    if (this.persistToDisk) {
      this.loadSubscriptionsFromDisk();
    }
  }

  private loadOrCreateVapid(): VapidKeyPair {
    const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
    const envPrivJwk = (process.env.VAPID_PRIVATE_JWK || '').trim();
    const subject = (process.env.VAPID_SUBJECT || 'mailto:hello@ishita.companion.app').trim();

    if (envPub && envPrivJwk) {
      try {
        return {
          publicKey: envPub,
          privateJwk: JSON.parse(envPrivJwk) as crypto.JsonWebKey,
          subject,
        };
      } catch {
        // fallback to disk/generated
      }
    }

    if (this.persistToDisk) {
      try {
        if (fs.existsSync(VAPID_FILE)) {
          const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')) as VapidKeyPair;
          if (parsed?.publicKey && parsed?.privateJwk) {
            return parsed;
          }
        }
      } catch {
        // regenerate cleanly
      }
    }

    const generated = generateVapidKeyPair(subject);
    if (this.persistToDisk) {
      ensureDataDir();
      try {
        fs.writeFileSync(VAPID_FILE, JSON.stringify(generated, null, 2), 'utf8');
      } catch {
        // ignore write issues
      }
    }
    return generated;
  }

  private loadSubscriptionsFromDisk(): void {
    try {
      if (!fs.existsSync(SUBS_FILE)) return;
      const list = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8')) as PushSubscriptionRecord[];
      if (Array.isArray(list)) {
        for (const sub of list) {
          if (sub?.endpoint && sub?.keys?.p256dh && sub?.keys?.auth) {
            this.subscriptions.set(sub.endpoint, sub);
          }
        }
      }
    } catch {
      // ignore corrupted file
    }
  }

  private saveSubscriptionsToDisk(): void {
    if (!this.persistToDisk) return;
    ensureDataDir();
    try {
      fs.writeFileSync(
        SUBS_FILE,
        JSON.stringify(Array.from(this.subscriptions.values()), null, 2),
        'utf8',
      );
    } catch {
      // ignore write error
    }
  }

  public getPublicKey(): string {
    return this.vapid.publicKey;
  }

  public getSubscriptionCount(): number {
    return this.subscriptions.size;
  }

  public listSubscriptions(): PushSubscriptionRecord[] {
    return Array.from(this.subscriptions.values());
  }

  public upsertSubscription(input: {
    endpoint: string;
    expirationTime?: number | null;
    keys: { p256dh: string; auth: string };
    userId: string;
    userName: string;
    personaName?: string;
    language?: LanguagePref;
    lastUserMsgAt?: number | null;
  }): PushSubscriptionRecord {
    const existing = this.subscriptions.get(input.endpoint);
    const now = Date.now();
    const record: PushSubscriptionRecord = {
      endpoint: input.endpoint,
      expirationTime: input.expirationTime ?? null,
      keys: {
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
      },
      userId: input.userId || existing?.userId || 'anon',
      userName: input.userName || existing?.userName || 'Friend',
      personaName: input.personaName || existing?.personaName || 'Ishita',
      language: input.language || existing?.language || 'hinglish',
      lastUserMsgAt: input.lastUserMsgAt ?? existing?.lastUserMsgAt ?? now,
      lastPushSentAt: existing?.lastPushSentAt ?? null,
      proactiveDayKey: existing?.proactiveDayKey ?? '',
      proactiveSentToday: existing?.proactiveSentToday ?? 0,
      proactiveSingleCountToday: existing?.proactiveSingleCountToday ?? 0,
      proactiveBurstCountToday: existing?.proactiveBurstCountToday ?? 0,
      lastProactiveKind: existing?.lastProactiveKind ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.subscriptions.set(input.endpoint, record);
    this.saveSubscriptionsToDisk();
    return record;
  }

  public touchUserActivity(userId: string, lastUserMsgAt: number = Date.now()): void {
    let changed = false;
    for (const [ep, sub] of this.subscriptions.entries()) {
      if (sub.userId === userId) {
        this.subscriptions.set(ep, {
          ...sub,
          lastUserMsgAt,
          updatedAt: Date.now(),
        });
        changed = true;
      }
    }
    if (changed) this.saveSubscriptionsToDisk();
  }

  public removeSubscription(endpoint: string): boolean {
    const deleted = this.subscriptions.delete(endpoint);
    if (deleted) this.saveSubscriptionsToDisk();
    return deleted;
  }

  public recordProactiveSent(params: {
    endpoint: string;
    dayKey: string;
    kind: 'single' | 'burst';
    sentAt: number;
  }): void {
    const sub = this.subscriptions.get(params.endpoint);
    if (!sub) return;
    const sameDay = sub.proactiveDayKey === params.dayKey;
    this.subscriptions.set(params.endpoint, {
      ...sub,
      proactiveDayKey: params.dayKey,
      proactiveSentToday: (sameDay ? sub.proactiveSentToday : 0) + 1,
      proactiveSingleCountToday:
        (sameDay ? sub.proactiveSingleCountToday : 0) + (params.kind === 'single' ? 1 : 0),
      proactiveBurstCountToday:
        (sameDay ? sub.proactiveBurstCountToday : 0) + (params.kind === 'burst' ? 1 : 0),
      lastProactiveKind: params.kind,
      lastPushSentAt: params.sentAt,
      updatedAt: params.sentAt,
    });
    this.saveSubscriptionsToDisk();
  }

  public async sendNotification(
    subscription: Pick<PushSubscriptionRecord, 'endpoint' | 'keys'>,
    payload: PushNotificationPayload,
  ): Promise<{ ok: boolean; status: number; gone?: boolean; error?: string }> {
    try {
      const targetUrl = new URL(subscription.endpoint);
      const audience = `${targetUrl.protocol}//${targetUrl.host}`;
      const jwt = signVapidJwt({
        audience,
        subject: this.vapid.subject,
        privateJwk: this.vapid.privateJwk,
      });

      const jsonPayload = JSON.stringify({
        title: payload.title,
        body: payload.body,
        tag: payload.tag || 'ishita-chat-msg',
        url: payload.url || '/',
        icon: payload.icon || '/pwa-192x192.png',
        badge: payload.badge || '/pwa-192x192.png',
        data: payload.data || {},
      });

      const encrypted = encryptWebPushPayload({
        payload: jsonPayload,
        p256dhBase64Url: subscription.keys.p256dh,
        authBase64Url: subscription.keys.auth,
      });

      const response = await fetch(subscription.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `vapid t=${jwt}, k=${this.vapid.publicKey}`,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: '86400',
          Urgency: 'high',
        },
        body: new Uint8Array(encrypted.body),
      });

      if (response.status === 404 || response.status === 410) {
        this.removeSubscription(subscription.endpoint);
        return { ok: false, status: response.status, gone: true };
      }

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        return { ok: false, status: response.status, error: text || response.statusText };
      }

      return { ok: true, status: response.status };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : 'Push delivery failed',
      };
    }
  }

  public async sendNotificationToUser(
    userId: string,
    payload: PushNotificationPayload,
  ): Promise<{ delivered: number; attempted: number }> {
    const targets = Array.from(this.subscriptions.values()).filter((s) => s.userId === userId);
    let delivered = 0;
    for (const sub of targets) {
      const res = await this.sendNotification(sub, payload);
      if (res.ok) delivered += 1;
    }
    return { delivered, attempted: targets.length };
  }
}
