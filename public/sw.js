const CACHE_NAME = 'ishita-pwa-v3';
const APP_SHELL_URLS = ['/', '/manifest.json', '/pwa-192x192.png', '/pwa-512x512.png', '/pwa-maskable-512x512.png', '/apple-touch-icon.png'];
const OFFLINE_AI_CACHE = 'ishita-offline-ai-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_URLS).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== OFFLINE_AI_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// Network-first navigation & safe static fallback; cache wllama.wasm for offline AI; never intercept /api/ requests
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (
    url.hostname === 'cdn.jsdelivr.net' &&
    url.pathname.includes('@wllama/wllama') &&
    url.pathname.endsWith('.wasm')
  ) {
    event.respondWith(
      caches.open(OFFLINE_AI_CACHE).then((cache) =>
        cache.match(req).then(
          (cached) =>
            cached ||
            fetch(req).then((resp) => {
              if (resp.ok) cache.put(req, resp.clone());
              return resp;
            }),
        ),
      ),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/') || Response.error()),
    );
    return;
  }

  if (
    url.pathname === '/manifest.json' ||
    url.pathname === '/icon.svg' ||
    url.pathname.endsWith('.png')
  ) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req)),
    );
  }
});

// Real Web Push handler — wakes up OS status-bar notification even when browser/PWA is closed
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Ishita',
    body: 'I miss talking to you... come say hi ❤️',
    tag: 'ishita-chat-msg',
    url: '/',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...(parsed || {}),
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || 'Ishita', {
      body: payload.body,
      icon: payload.icon || '/pwa-192x192.png',
      badge: payload.badge || '/pwa-192x192.png',
      tag: payload.tag || 'ishita-chat-msg',
      renotify: true,
      vibrate: [140, 60, 180],
      data: { url: payload.url || '/', ...(payload.data || {}) },
    }),
  );
});

// Direct notification trigger from active page when tab/PWA is backgrounded
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'SHOW_CHAT_NOTIFICATION') return;
  const title = typeof data.title === 'string' && data.title ? data.title : 'Ishita';
  const body = typeof data.body === 'string' ? data.body : '';
  const tag = typeof data.tag === 'string' ? data.tag : 'ishita-chat-msg';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      renotify: true,
      vibrate: [120, 50, 140],
      data: { url: '/' },
    }),
  );
});

// Tapping the status-bar notification focuses an existing ISHITA window or opens '/'
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client && client.url !== new URL(targetUrl, self.location.origin).href) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
