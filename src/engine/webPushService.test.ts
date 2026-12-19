import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  encryptWebPushPayload,
  fromBase64Url,
  generateVapidKeyPair,
  signVapidJwt,
  toBase64Url,
  WebPushService,
} from '../server/webPushService.ts';

test('WebPushService generates valid P-256 VAPID keys and signs ES256 JWTs', () => {
  const keys = generateVapidKeyPair('mailto:test@ishita.app');
  const pubBytes = fromBase64Url(keys.publicKey);
  assert.equal(pubBytes.length, 65);
  assert.equal(pubBytes[0], 0x04);

  const jwt = signVapidJwt({
    audience: 'https://fcm.googleapis.com',
    subject: keys.subject,
    privateJwk: keys.privateJwk,
    nowSec: 1_700_000_000,
    expiresInSec: 3600,
  });

  const parts = jwt.split('.');
  assert.equal(parts.length, 3);
  const decodedHeader = JSON.parse(fromBase64Url(parts[0]).toString('utf8'));
  const decodedPayload = JSON.parse(fromBase64Url(parts[1]).toString('utf8'));
  assert.equal(decodedHeader.alg, 'ES256');
  assert.equal(decodedPayload.aud, 'https://fcm.googleapis.com');
  assert.equal(decodedPayload.exp, 1_700_003_600);
  assert.equal(fromBase64Url(parts[2]).length, 64); // IEEE P1363 raw R||S
});

test('encryptWebPushPayload produces valid RFC 8291 aes128gcm ciphertext header', () => {
  const clientEcdh = crypto.createECDH('prime256v1');
  const clientPub = clientEcdh.generateKeys();
  const authSecret = crypto.randomBytes(16);

  const result = encryptWebPushPayload({
    payload: JSON.stringify({ title: 'Ishita', body: 'Hey, missing you!' }),
    p256dhBase64Url: toBase64Url(clientPub),
    authBase64Url: toBase64Url(authSecret),
  });

  assert.equal(result.salt.length, 16);
  assert.equal(result.serverPublicKey.length, 65);
  assert.equal(result.body.readUInt32BE(16), 4096);
  assert.equal(result.body.readUInt8(20), 65);
  assert.ok(result.body.length > 86 + 16);
});

test('WebPushService stores, tracks activity, and removes subscriptions cleanly', () => {
  const service = new WebPushService({ persistToDisk: false });
  assert.ok(service.getPublicKey().length > 40);

  const rec = service.upsertSubscription({
    endpoint: 'https://fcm.googleapis.com/fcm/send/sample-sub-1',
    keys: {
      p256dh: toBase64Url(Buffer.concat([Buffer.from([0x04]), crypto.randomBytes(64)])),
      auth: toBase64Url(crypto.randomBytes(16)),
    },
    userId: 'user_abc',
    userName: 'Arjun',
    personaName: 'Ishita',
    language: 'bengali',
  });

  assert.equal(service.getSubscriptionCount(), 1);
  assert.equal(rec.personaName, 'Ishita');

  service.recordProactiveSent({
    endpoint: rec.endpoint,
    dayKey: '2026-12-16',
    kind: 'burst',
    sentAt: 1_700_000_000_000,
  });
  const [updated] = service.listSubscriptions();
  assert.equal(updated.proactiveSentToday, 1);
  assert.equal(updated.proactiveBurstCountToday, 1);

  assert.equal(service.removeSubscription(rec.endpoint), true);
  assert.equal(service.getSubscriptionCount(), 0);
});
