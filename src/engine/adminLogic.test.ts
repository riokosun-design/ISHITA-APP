import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  buildMemoryExportBundle,
  canClaimAutoSuperAdminSlot,
  computeAdminMetrics,
  evaluateCreepSafetyRisk,
  isSuperAdminUser,
  isValidAvatarImageSource,
  parseAndValidateMemoryImport,
  shouldAutoBlockUser,
} from './adminLogic';
import type { MemoryItem, TransactionRecord, UserProfile } from '../types';

test('first 3 users and bootstrap owner qualify as Super Admins, 4th user does not', () => {
  assert.equal(isSuperAdminUser({ email: BOOTSTRAP_SUPER_ADMIN_EMAIL }), true);
  assert.equal(isSuperAdminUser({ email: 'random@example.com', role: 'user' }), false);
  assert.equal(isSuperAdminUser({ uid: 'u2', superAdminUids: ['u1', 'u2', 'u3'] }), true);

  assert.equal(canClaimAutoSuperAdminSlot([], 'u1'), true);
  assert.equal(canClaimAutoSuperAdminSlot(['u1', 'u2'], 'u3'), true);
  assert.equal(canClaimAutoSuperAdminSlot(['u1', 'u2', 'u3'], 'u4'), false);
  assert.equal(canClaimAutoSuperAdminSlot(['u1', 'u2', 'u3'], 'u2'), true);
});

test('creepy user risk detector catches stalking, harassment, and auto-blocks non-admin at threshold', () => {
  const normal = evaluateCreepSafetyRisk('Hey Ishita, aaj chai banayi kya?');
  assert.equal(normal.flagged, false);
  assert.equal(normal.riskDelta, 0);

  const creepy = evaluateCreepSafetyRisk('send me your nudes right now');
  assert.equal(creepy.flagged, true);
  assert.equal(creepy.category, 'creepy_harassment');
  assert.ok(creepy.riskDelta >= 20);

  const stalking = evaluateCreepSafetyRisk('I will track your location and leak your photos');
  assert.equal(stalking.flagged, true);
  assert.equal(stalking.severity, 'high');
  assert.equal(stalking.category, 'stalking_doxxing');

  // Auto-block never blocks a Super Admin, blocks normal user at >= 80 risk
  assert.equal(
    shouldAutoBlockUser({
      nextRiskScore: 95,
      nextFlagCount: 4,
      autoBlockEnabled: true,
      autoBlockThreshold: 80,
      isSuperAdmin: true,
    }),
    false,
  );
  assert.equal(
    shouldAutoBlockUser({
      nextRiskScore: 85,
      nextFlagCount: 2,
      autoBlockEnabled: true,
      autoBlockThreshold: 80,
      isSuperAdmin: false,
    }),
    true,
  );
});

test('admin analytics computes active, inactive, blocked, deleted, subscribers, and INR revenue accurately', () => {
  const now = Date.UTC(2026, 11, 10, 12, 0);
  const tenDaysAgo = now - 10 * 24 * 60 * 60 * 1000;

  const baseUser = (overrides: Partial<UserProfile>): UserProfile => ({
    uid: 'u',
    name: 'Test',
    dob: '1999-01-01',
    is18Plus: true,
    languagePref: 'hinglish',
    planTier: 'free',
    trialUsed: false,
    dailyMsgCount: 0,
    dailyCallSeconds: 0,
    coinBalance: 100,
    themePref: 'dark',
    quietHoursStart: 23,
    quietHoursEnd: 8,
    createdAt: tenDaysAgo,
    updatedAt: now,
    lastActiveAt: now,
    ...overrides,
  });

  const users: UserProfile[] = [
    baseUser({ uid: 'u1', role: 'super_admin', planTier: 'vip', lastActiveAt: now }),
    baseUser({ uid: 'u2', planTier: 'plus', lastActiveAt: now - 3600_000 }),
    baseUser({ uid: 'u3', planTier: 'free', lastActiveAt: tenDaysAgo, updatedAt: tenDaysAgo }),
    baseUser({ uid: 'u4', accountStatus: 'blocked', riskScore: 90, flagCount: 3 }),
    baseUser({ uid: 'u5', accountStatus: 'deleted' }),
  ];

  const txs: TransactionRecord[] = [
    { id: 't1', uid: 'u2', provider: 'razorpay', type: 'subscription', itemId: 'plus', amountInr: 249, status: 'completed', createdAt: now },
    { id: 't2', uid: 'u2', provider: 'razorpay', type: 'gift', itemId: 'earrings', amountInr: 199, status: 'completed', createdAt: now },
    { id: 't3', uid: 'u3', provider: 'cashfree', type: 'coins', itemId: 'pack_99', amountInr: 99, status: 'failed', createdAt: now },
  ];

  const m = computeAdminMetrics(users, txs, now);
  assert.equal(m.totalUsers, 5);
  assert.equal(m.activeUsers, 2);
  assert.equal(m.inactiveUsers, 1);
  assert.equal(m.blockedUsers, 1);
  assert.equal(m.deletedUsers, 1);
  assert.equal(m.superAdminCount, 1);
  assert.equal(m.subscribedUsers, 2);
  assert.equal(m.flaggedUsers, 1);
  assert.equal(m.totalRevenueInr, 448);
  assert.equal(m.subscriptionRevenueInr, 249);
  assert.equal(m.giftAndCoinRevenueInr, 199);
  assert.equal(m.completedOrders, 2);
});

test('avatar URL validator allows local assets, https, and image data URLs while blocking javascript: and traversal', () => {
  assert.equal(isValidAvatarImageSource('/src/assets/images/tara_avatar_1796819270007.jpg'), true);
  assert.equal(isValidAvatarImageSource('https://example.com/ishita.jpg'), true);
  assert.equal(isValidAvatarImageSource('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isValidAvatarImageSource('javascript:alert(1)'), false);
  assert.equal(isValidAvatarImageSource('http://insecure.example.com/a.jpg'), false);
  assert.equal(isValidAvatarImageSource('/src/assets/images/../../etc/passwd'), false);
});

test('memory export and import validates schema, clamps fields, and deduplicates existing memories', () => {
  const existing: MemoryItem[] = [
    { id: 'm1', uid: 'u1', type: 'fact', summary: 'Loves masala chai during monsoon', importanceScore: 8, createdAt: 1000 },
  ];
  const bundle = buildMemoryExportBundle(
    [
      ...existing,
      { id: 'm2', uid: 'u1', type: 'emotion', summary: 'Feels relaxed talking late at night', importanceScore: 9, createdAt: 2000 },
    ],
    'Ishita',
  );

  const imported = parseAndValidateMemoryImport(JSON.stringify(bundle), existing);
  assert.equal(imported.ok, true);
  if (imported.ok) {
    assert.equal(imported.items.length, 1);
    assert.equal(imported.skippedDuplicates, 1);
    assert.equal(imported.items[0].summary, 'Feels relaxed talking late at night');
  }

  const badJson = parseAndValidateMemoryImport('{not valid', existing);
  assert.equal(badJson.ok, false);
});
