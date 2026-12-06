/* Tandem service worker.
 * Shell: versioned precache, network first so a deploy shows up on the next load.
 * Never touches /api/ or /auth/ (always straight to the network, never cached).
 * Bump VERSION whenever any shell file changes.
 */
const VERSION = 'tandem-v2';
const SHELL = [
  '/',
  '/app.css',
  '/app.js',
  '/parse.js',
  '/dates.js',
  '/theme.js',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
];
const NAV_TIMEOUT = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // One by one, so a single missing file never blocks the install.
    await Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION && k.startsWith('tandem-')).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function isPrivatePath(p) {
  return p.startsWith('/api/') || p === '/api' || p.startsWith('/auth/') || p === '/auth';
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

async function navigate(request) {
  try {
    const res = await withTimeout(fetch(request), NAV_TIMEOUT);
    // Keep the newest shell for offline starts. Only plain 200 HTML from our own origin.
    const path = new URL(request.url).pathname;
    const isShell = path === '/' || path.startsWith('/t/');
    if (isShell && res.ok && res.type === 'basic' && (res.headers.get('content-type') || '').includes('text/html')) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put('/', copy)).catch(() => {});
    }
    return res;
  } catch (e) {
    const cached = await caches.match('/', { cacheName: VERSION }) || await caches.match('/');
    if (cached) return cached;
    return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tandem</title><p>You are offline. Tandem will load when you are back online.</p>', {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
}

async function shellAsset(request) {
  try {
    const res = await fetch(request);
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(request, copy)).catch(() => {});
    }
    return res;
  } catch (e) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw e;
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (isPrivatePath(url.pathname)) return; // straight to the network, never cached
  if (req.mode === 'navigate') {
    event.respondWith(navigate(req));
    return;
  }
  if (SHELL.includes(url.pathname)) event.respondWith(shellAsset(req));
});

/* ----- Push ----- */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Tandem';
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/';
  const opts = {
    body: typeof data.body === 'string' ? data.body : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url },
  };
  if (typeof data.tag === 'string' && data.tag) { opts.tag = data.tag; opts.renotify = true; }
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || '/';
  const target = new URL(raw, self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = all.filter((c) => { try { return new URL(c.url).origin === self.location.origin; } catch (e) { return false; } });
    if (mine.length) {
      const c = mine.find((x) => x.focused) || mine[0];
      try { await c.focus(); } catch (e) { /* not allowed, fall through */ }
      c.postMessage({ type: 'navigate', url: target.pathname + target.search });
      return;
    }
    await self.clients.openWindow(target.pathname + target.search);
  })());
});

/* Browsers may rotate a subscription. Tell open pages so they can re-register it. */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    all.forEach((c) => c.postMessage({ type: 'pushchange' }));
  })());
});
