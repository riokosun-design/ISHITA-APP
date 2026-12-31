import assert from 'node:assert/strict';
import test from 'node:test';
import { computeViewportLayout } from './viewportHeight.ts';

test('computeViewportLayout keeps CSS 100% when Android MainActivity already resized contentView', () => {
  const res = computeViewportLayout({
    innerHeight: 492,
    visualViewportHeight: 492,
    visualViewportOffsetTop: 0,
  });
  assert.equal(res.heightPx, null);
  assert.equal(res.shouldResetScroll, false);
});

test('computeViewportLayout shrinks root height strictly above keyboard when visualViewport shrinks', () => {
  const res = computeViewportLayout({
    innerHeight: 844,
    visualViewportHeight: 504.4,
    visualViewportOffsetTop: 0,
  });
  assert.equal(res.heightPx, 504);
  assert.equal(res.shouldResetScroll, false);
});

test('computeViewportLayout requests scroll reset when browser pans visualViewport downward', () => {
  const res = computeViewportLayout({
    innerHeight: 844,
    visualViewportHeight: 510,
    visualViewportOffsetTop: 42,
  });
  assert.equal(res.heightPx, 510);
  assert.equal(res.shouldResetScroll, true);
});

test('computeViewportLayout ignores tiny browser address-bar jitter below threshold', () => {
  const res = computeViewportLayout({
    innerHeight: 844,
    visualViewportHeight: 810,
    visualViewportOffsetTop: 0,
  });
  assert.equal(res.heightPx, null);
  assert.equal(res.shouldResetScroll, false);
});

test('computeViewportLayout clamps minimum usable height safely on tiny windows', () => {
  const res = computeViewportLayout({
    innerHeight: 600,
    visualViewportHeight: 180,
    visualViewportOffsetTop: 0,
  });
  assert.equal(res.heightPx, 240);
});
