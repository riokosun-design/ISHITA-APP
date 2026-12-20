import test from 'node:test';
import assert from 'node:assert/strict';
import { apiUrl, apiWsUrl } from './apiBase.ts';

test('apiUrl returns same-origin relative path on normal web runtime', () => {
  assert.equal(apiUrl('/api/health'), '/api/health');
  assert.equal(apiUrl('api/chat'), '/api/chat');
});

test('apiWsUrl returns wss/ws URL based on current location when no base URL is set', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    location: { protocol: 'https:', hostname: 'ishita-app.onrender.com', host: 'ishita-app.onrender.com', port: '' },
  };
  try {
    assert.equal(apiWsUrl('/api/live-voice'), 'wss://ishita-app.onrender.com/api/live-voice');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

test('apiUrl and apiWsUrl automatically target Render backend inside Capacitor https://localhost WebView', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    location: { protocol: 'https:', hostname: 'localhost', host: 'localhost', port: '' },
  };
  try {
    assert.equal(apiUrl('/api/health'), 'https://ishita-app.onrender.com/api/health');
    assert.equal(
      apiWsUrl('/api/live-voice'),
      'wss://ishita-app.onrender.com/api/live-voice',
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});
