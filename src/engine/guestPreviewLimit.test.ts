import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GUEST_PREVIEW_COUNT_KEY,
  GUEST_PREVIEW_MAX_MESSAGES,
  GUEST_PREVIEW_UID,
  clearGuestPreviewMsgCount,
  clearPendingGoogleOnboard,
  formatFirebaseAuthError,
  formatNativeGoogleAuthError,
  getGuestPreviewQuota,
  isGuestPreviewSession,
  loadPendingGoogleOnboard,
  readGuestPreviewMsgCount,
  savePendingGoogleOnboard,
  writeGuestPreviewMsgCount,
} from './guestPreviewLimit';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('GUEST_PREVIEW_MAX_MESSAGES is strictly 5', () => {
  assert.equal(GUEST_PREVIEW_MAX_MESSAGES, 5);
});

test('isGuestPreviewSession detects guest session only when not signed into Firebase', () => {
  assert.equal(isGuestPreviewSession({ uid: GUEST_PREVIEW_UID, hasFirebaseUser: false }), true);
  assert.equal(isGuestPreviewSession({ uid: GUEST_PREVIEW_UID, hasFirebaseUser: true }), false);
  assert.equal(isGuestPreviewSession({ uid: 'real_firebase_uid', hasFirebaseUser: true }), false);
  assert.equal(isGuestPreviewSession({ uid: null, hasFirebaseUser: false }), false);
});

test('getGuestPreviewQuota tracks remaining messages and locks at 5 for guests only', () => {
  assert.deepEqual(getGuestPreviewQuota(0, true), {
    used: 0,
    limit: 5,
    remaining: 5,
    reachedLimit: false,
  });
  assert.deepEqual(getGuestPreviewQuota(4, true), {
    used: 4,
    limit: 5,
    remaining: 1,
    reachedLimit: false,
  });
  assert.deepEqual(getGuestPreviewQuota(5, true), {
    used: 5,
    limit: 5,
    remaining: 0,
    reachedLimit: true,
  });
  assert.deepEqual(getGuestPreviewQuota(9, true), {
    used: 5,
    limit: 5,
    remaining: 0,
    reachedLimit: true,
  });
  assert.equal(getGuestPreviewQuota(5, false).reachedLimit, false);
});

test('storage helpers read, write, clamp, and clear guest count safely', () => {
  const store = makeMemoryStorage();
  assert.equal(readGuestPreviewMsgCount(store), 0);
  writeGuestPreviewMsgCount(3.9, store);
  assert.equal(store.getItem(GUEST_PREVIEW_COUNT_KEY), '3');
  assert.equal(readGuestPreviewMsgCount(store), 3);
  writeGuestPreviewMsgCount(-2, store);
  assert.equal(readGuestPreviewMsgCount(store), 0);
  writeGuestPreviewMsgCount(5, store);
  clearGuestPreviewMsgCount(store);
  assert.equal(readGuestPreviewMsgCount(store), 0);
});

test('pending Google onboarding prefs survive round-trip and reject invalid payloads', () => {
  const store = makeMemoryStorage();
  savePendingGoogleOnboard({ name: 'Aarav', dob: '1998-05-12', language: 'bengali' }, store);
  assert.deepEqual(loadPendingGoogleOnboard(store), {
    name: 'Aarav',
    dob: '1998-05-12',
    language: 'bengali',
  });
  clearPendingGoogleOnboard(store);
  assert.equal(loadPendingGoogleOnboard(store), null);

  store.setItem('ishita_pending_google_onboard_v1', '{bad-json');
  assert.equal(loadPendingGoogleOnboard(store), null);
});

test('formatFirebaseAuthError maps unauthorized-domain with exact host guidance', () => {
  const mapped = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' },
    'ishita-app.onrender.com',
  );
  assert.equal(mapped.isUnauthorizedDomain, true);
  assert.equal(mapped.shouldFallbackToRedirect, false);
  assert.equal(mapped.copyText, 'ishita-app.onrender.com');
  assert.match(mapped.message, /ishita-app\.onrender\.com/);
  assert.match(mapped.message, /Authorized domains/i);
});

test('formatFirebaseAuthError disables browser redirect fallback inside Android APK', () => {
  const blocked = formatFirebaseAuthError({ code: 'auth/popup-blocked' });
  assert.equal(blocked.shouldFallbackToRedirect, true);
  const blockedApk = formatFirebaseAuthError({ code: 'auth/popup-blocked' }, 'localhost', {
    isNativeApk: true,
  });
  assert.equal(blockedApk.shouldFallbackToRedirect, false);
  const unsupported = formatFirebaseAuthError({
    code: 'auth/operation-not-supported-in-this-environment',
  });
  assert.equal(unsupported.shouldFallbackToRedirect, true);
  const unsupportedApk = formatFirebaseAuthError(
    { code: 'auth/operation-not-supported-in-this-environment' },
    'localhost',
    { isNativeApk: true },
  );
  assert.equal(unsupportedApk.shouldFallbackToRedirect, false);
  const closed = formatFirebaseAuthError({ code: 'auth/popup-closed-by-user' });
  assert.equal(closed.shouldFallbackToRedirect, false);
  assert.match(closed.message, /closed/i);
});

test('formatNativeGoogleAuthError extracts SHA-1 and package name on DEVELOPER_ERROR', () => {
  const devErr = formatNativeGoogleAuthError(
    new Error('DEVELOPER_ERROR|com.ishita.companion|AA:BB:CC:DD:EE:FF:11:22:33:44'),
  );
  assert.equal(devErr.code, 'native/developer_error');
  assert.equal(devErr.copyText, 'AA:BB:CC:DD:EE:FF:11:22:33:44');
  assert.match(devErr.copyLabel || '', /Copy SHA-1/);
  assert.match(devErr.message, /com\.ishita\.companion/);
  assert.equal(devErr.shouldFallbackToRedirect, false);

  const cancelled = formatNativeGoogleAuthError(new Error('CANCELLED'));
  assert.equal(cancelled.code, 'native/cancelled');

  const missing = formatNativeGoogleAuthError(new Error('NATIVE_PLUGIN_MISSING'));
  assert.equal(missing.code, 'native/plugin-missing');
});
