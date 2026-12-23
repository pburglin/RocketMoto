// RocketMoto v2 production service worker.
// Cleans up retired v1 caches, never unregisters itself, and uses a
// network-first navigation strategy with a static offline fallback only.
// No runtime HTML, API, Supabase, auth, map, photo, redirect, or rider data caching.
const OFFLINE_CACHE = 'rocketmoto-offline-v1';
const OFFLINE_URL = '/offline.html';
const LEGACY_CACHE_RE = /^rocketmoto-(static-)?v\d+$/;
const OLD_OFFLINE_CACHE_RE = /^rocketmoto-offline-/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(OFFLINE_CACHE);
    const offlineResponse = await fetch(OFFLINE_URL, { cache: 'reload' });
    if (offlineResponse.ok && !offlineResponse.redirected) {
      await cache.put(OFFLINE_URL, offlineResponse);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter(
          (name) =>
            LEGACY_CACHE_RE.test(name) ||
            (OLD_OFFLINE_CACHE_RE.test(name) && name !== OFFLINE_CACHE),
        )
        .map((name) => caches.delete(name)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!request || request.method !== 'GET' || request.mode !== 'navigate') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch {
      const cache = await caches.open(OFFLINE_CACHE);
      const fallback = await cache.match(OFFLINE_URL);
      if (fallback) {
        return fallback;
      }
      return new Response('You are offline. Check your connection and try again.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
