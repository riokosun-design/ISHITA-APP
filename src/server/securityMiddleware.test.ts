import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildAllowedOrigins,
  createSlidingWindowRateLimiter,
  isAllowedOrigin,
  isValidPushEndpointUrl,
  resolveSafeWebhookBaseUrl,
  verifyFirebaseSuperAdminToken,
} from './securityMiddleware';

function toBase64Url(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

test('isAllowedOrigin keeps Capacitor APK origins in prod and blocks attacker domains', () => {
  const allowedOrigins = buildAllowedOrigins({ APP_URL: 'https://ishita-app.onrender.com' });
  const prodConfig = { allowedOrigins, isProd: true };
  const devConfig = { allowedOrigins, isProd: false };

  assert.equal(isAllowedOrigin('https://localhost', prodConfig), true);
  assert.equal(isAllowedOrigin('capacitor://localhost', prodConfig), true);
  assert.equal(isAllowedOrigin('https://ishita-app.onrender.com', prodConfig), true);
  assert.equal(isAllowedOrigin('https://localhost.evil.com', prodConfig), false);
  assert.equal(isAllowedOrigin('https://evil.example', prodConfig), false);
  assert.equal(isAllowedOrigin('http://localhost:5173', prodConfig), false);
  assert.equal(isAllowedOrigin('http://localhost:5173', devConfig), true);
  assert.equal(isAllowedOrigin('null', prodConfig), false);
});

test('isValidPushEndpointUrl allows official Web Push relays and blocks SSRF targets', () => {
  assert.equal(isValidPushEndpointUrl('https://fcm.googleapis.com/fcm/send/abc123'), true);
  assert.equal(isValidPushEndpointUrl('https://updates.push.services.mozilla.com/wpush/v2/xyz'), true);
  assert.equal(isValidPushEndpointUrl('https://web.push.apple.com/Q123456'), true);
  assert.equal(isValidPushEndpointUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isValidPushEndpointUrl('https://127.0.0.1/internal'), false);
  assert.equal(isValidPushEndpointUrl('https://localhost:3000/api/health'), false);
  assert.equal(isValidPushEndpointUrl('https://evil.com/fcm/send/abc'), false);
  assert.equal(isValidPushEndpointUrl('http://fcm.googleapis.com/fcm/send/abc'), false);
});

test('resolveSafeWebhookBaseUrl avoids Host header reflection in production', () => {
  assert.equal(
    resolveSafeWebhookBaseUrl({
      isProd: true,
      reqHost: 'attacker.evil.com',
      reqProtocol: 'https',
    }),
    'https://ishita-app.onrender.com',
  );
  assert.equal(
    resolveSafeWebhookBaseUrl({
      configuredAppUrl: 'https://custom.ishita.app/',
      isProd: true,
      reqHost: 'attacker.evil.com',
    }),
    'https://custom.ishita.app',
  );
});

test('createSlidingWindowRateLimiter enforces per-IP limits and resets after window', () => {
  let fakeNow = 10_000;
  const limiter = createSlidingWindowRateLimiter({
    max: 3,
    windowMs: 60_000,
    nowFn: () => fakeNow,
  });

  assert.equal(limiter.check('1.2.3.4').allowed, true);
  assert.equal(limiter.check('1.2.3.4').allowed, true);
  assert.equal(limiter.check('1.2.3.4').allowed, true);
  const blocked = limiter.check('1.2.3.4');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  // Different IP is unaffected
  assert.equal(limiter.check('5.6.7.8').allowed, true);

  fakeNow += 61_000;
  assert.equal(limiter.check('1.2.3.4').allowed, true);
});

test('verifyFirebaseSuperAdminToken validates RS256 signature and rejects spoofing', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const kid = 'test-key-1';
  const nowSec = Math.floor(Date.now() / 1000);

  const signJwt = (payload: Record<string, unknown>, key = privateKey) => {
    const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
    const body = toBase64Url(JSON.stringify(payload));
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${body}`);
    signer.end();
    const sig = toBase64Url(signer.sign(key));
    return `${header}.${body}.${sig}`;
  };

  const validAdminToken = signJwt({
    aud: 'test-proj',
    iss: 'https://securetoken.google.com/test-proj',
    sub: 'admin-uid-1',
    exp: nowSec + 3600,
    iat: nowSec - 10,
    email: 'admin@example.com',
    email_verified: true,
  });

  const okRes = await verifyFirebaseSuperAdminToken({
    tokenOrAuthHeader: `Bearer ${validAdminToken}`,
    projectId: 'test-proj',
    adminEmail: 'admin@example.com',
    certsOverride: { [kid]: pubPem },
    nowEpochSec: nowSec,
  });
  assert.equal(okRes.valid, true);
  assert.equal(okRes.isSuperAdmin, true);
  assert.equal(okRes.uid, 'admin-uid-1');

  // Regular user token cannot claim super admin
  const userToken = signJwt({
    aud: 'test-proj',
    iss: 'https://securetoken.google.com/test-proj',
    sub: 'user-uid-2',
    exp: nowSec + 3600,
    iat: nowSec - 10,
    email: 'attacker@example.com',
    email_verified: true,
  });
  const userRes = await verifyFirebaseSuperAdminToken({
    tokenOrAuthHeader: `Bearer ${userToken}`,
    projectId: 'test-proj',
    adminEmail: 'admin@example.com',
    certsOverride: { [kid]: pubPem },
    nowEpochSec: nowSec,
  });
  assert.equal(userRes.valid, true);
  assert.equal(userRes.isSuperAdmin, false);

  // Unverified email cannot claim super admin
  const unverifiedToken = signJwt({
    aud: 'test-proj',
    iss: 'https://securetoken.google.com/test-proj',
    sub: 'admin-uid-unverified',
    exp: nowSec + 3600,
    iat: nowSec - 10,
    email: 'admin@example.com',
    email_verified: false,
  });
  const unverifiedRes = await verifyFirebaseSuperAdminToken({
    tokenOrAuthHeader: `Bearer ${unverifiedToken}`,
    projectId: 'test-proj',
    adminEmail: 'admin@example.com',
    certsOverride: { [kid]: pubPem },
    nowEpochSec: nowSec,
  });
  assert.equal(unverifiedRes.isSuperAdmin, false);

  // Tampered payload fails signature check
  const forged = validAdminToken.replace(
    validAdminToken.split('.')[1],
    toBase64Url(
      JSON.stringify({
        aud: 'test-proj',
        iss: 'https://securetoken.google.com/test-proj',
        sub: 'evil',
        exp: nowSec + 3600,
        iat: nowSec - 10,
        email: 'admin@example.com',
        email_verified: true,
      }),
    ),
  );
  const forgedRes = await verifyFirebaseSuperAdminToken({
    tokenOrAuthHeader: `Bearer ${forged}`,
    projectId: 'test-proj',
    adminEmail: 'admin@example.com',
    certsOverride: { [kid]: pubPem },
    nowEpochSec: nowSec,
  });
  assert.equal(forgedRes.valid, false);
  assert.equal(forgedRes.isSuperAdmin, false);
});
