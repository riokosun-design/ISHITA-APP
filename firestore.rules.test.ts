import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/**
 * Static & invariant verification suite for the Dirty Dozen security payloads
 * against firestore.rules and firebase-blueprint.json.
 */
const rules = fs.readFileSync(
  fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules',
  'utf8',
);
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('rules start with default-deny safety net and rules_version 2', () => {
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('every blueprint collection has a corresponding match block', () => {
  for (const pathKey of Object.keys(blueprint.firestore)) {
    if (pathKey === '/appConfig/{configId}') {
      assert.match(rules, /match\s+\/appConfig\/companion\s*\{/);
      assert.match(rules, /match\s+\/appConfig\/adminRegistry\s*\{/);
      continue;
    }
    const escaped = pathKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(rules, new RegExp(`match\\s+${escaped}\\s*\\{`), `Missing match for ${pathKey}`);
  }
});

test('Dirty Dozen #1-#5: requires email_verified, strict uid ownership, and hasOnly anti-shadow-field gates', () => {
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rules, /allow list: if isSuperAdmin\(\);/); // users & companions block blanket non-admin reads
});

test('Dirty Dozen #6-#9: enforces isValidId, strict string size limits, immutable createdAt, and request.time', () => {
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rules, /data\.text\.size\(\) <= 500/);
});

test('Dirty Dozen #10-#12: locks terminal transactions, enforces query-side uid checks, and parentUserExists master gate', () => {
  assert.match(rules, /match \/transactions\/\{txId\}[\s\S]*allow update: if false;[\s\S]*allow delete: if false;/);
  assert.match(rules, /allow list: if isSuperAdmin\(\) \|\| \(isVerifiedUser\(\) && resource\.data\.uid == request\.auth\.uid\);/);
  assert.match(rules, /parentUserExists\(uid\)/);
});
