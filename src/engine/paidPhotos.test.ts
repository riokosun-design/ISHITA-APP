import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLockedPhotoReply,
  detectPhotoRequestIntent,
  isValidHostedPhotoUrl,
  pickNextPaidPhoto,
  sanitizePaidPhotoPrice,
} from './paidPhotos';

test('isValidHostedPhotoUrl accepts public HTTPS image links and rejects unsafe schemes', () => {
  assert.equal(isValidHostedPhotoUrl('https://i.ibb.co/abc123/ishita.jpg'), true);
  assert.equal(isValidHostedPhotoUrl('https://res.cloudinary.com/demo/image/upload/pic.webp'), true);
  assert.equal(isValidHostedPhotoUrl('http://i.ibb.co/abc123/ishita.jpg'), false);
  assert.equal(isValidHostedPhotoUrl('javascript:alert(1)'), false);
  assert.equal(isValidHostedPhotoUrl('data:image/png;base64,AAAA'), false);
  assert.equal(isValidHostedPhotoUrl('https://127.0.0.1/photo.jpg'), false);
  assert.equal(isValidHostedPhotoUrl('https://localhost/photo.jpg'), false);
});

test('sanitizePaidPhotoPrice clamps safely between ₹10 and ₹299', () => {
  assert.equal(sanitizePaidPhotoPrice(25), 25);
  assert.equal(sanitizePaidPhotoPrice(29.6), 30);
  assert.equal(sanitizePaidPhotoPrice(0), 10);
  assert.equal(sanitizePaidPhotoPrice(9999), 299);
  assert.equal(sanitizePaidPhotoPrice('invalid'), 25);
});

test('detectPhotoRequestIntent catches English, Hinglish, Banglish, Bengali, and Hindi requests', () => {
  assert.equal(detectPhotoRequestIntent('Can you send me a photo?'), true);
  assert.equal(detectPhotoRequestIntent('ek photo bhejo na'), true);
  assert.equal(detectPhotoRequestIntent('tumar ekta chobi dao please'), true);
  assert.equal(detectPhotoRequestIntent('তোমার একটা ছবি দাও'), true);
  assert.equal(detectPhotoRequestIntent('apni ek selfie dikhao'), true);
  assert.equal(detectPhotoRequestIntent('एक फोटो भेजो'), true);
  assert.equal(detectPhotoRequestIntent('How are you doing today?'), false);
  assert.equal(detectPhotoRequestIntent('I took a photo of the moon'), false);
  assert.equal(detectPhotoRequestIntent('my photo looks blurry'), false);
});

test('pickNextPaidPhoto skips already-sent active photos and cycles cleanly', () => {
  const photos = [
    { id: 'p1', active: true },
    { id: 'p2', active: true },
    { id: 'p3', active: false },
  ];
  assert.equal(pickNextPaidPhoto(photos, ['p1'], 0)?.id, 'p2');
  assert.ok(['p1', 'p2'].includes(pickNextPaidPhoto(photos, ['p1', 'p2'], 1)?.id || ''));
  assert.equal(pickNextPaidPhoto([{ id: 'hidden', active: false }], []), null);
});

test('buildLockedPhotoReply clearly states paid price without deceptive network excuses', () => {
  const bn = buildLockedPhotoReply({
    language: 'bengali',
    photoTitle: 'Evening Cafe',
    priceInr: 25,
  });
  assert.ok(bn.includes('₹25'));
  assert.ok(bn.includes('পেইড'));
  assert.ok(!/নেটওয়ার্ক|network|blocked|error/i.test(bn));
});
