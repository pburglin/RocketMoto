// RocketMoto v2 production service worker.
// Offline fallback revision 3: GPS loss and watch recovery.
// Cleans up retired v1 caches, never unregisters itself, and uses a
// network-first navigation strategy with a static offline fallback only.
// No runtime HTML, API, Supabase, auth, OSM raster tile, photo, redirect, or rider data caching.
const OFFLINE_CACHE = 'rocketmoto-offline-v2';
const OFFLINE_URL = '/offline.html';
const OFFLINE_SHA256 = '__ROCKETMOTO_OFFLINE_SHA256__';
const LEGACY_CACHE_RE = /^rocketmoto-(static-)?v\d+$/;
const OLD_OFFLINE_CACHE_RE = /^rocketmoto-offline-/;
const PACK_CACHE_PREFIX = 'rocketmoto-pack-';

async function validateOfflinePage(response) {
  const contentType = response.headers.get('content-type') || '';
  if (response.status !== 200 || response.redirected || contentType.split(';')[0].trim().toLowerCase() !== 'text/html') {
    throw new Error('Invalid offline page response');
  }

  // A 200 can be an SPA rewrite, login screen, or truncated fallback.
  const html = await response.clone().text();
  if (!html.trimStart().startsWith('<!doctype html>') ||
      !html.includes('<title>Offline Ride Mode — RocketMoto</title>') ||
      !html.includes('id="ride-mode-panel"') ||
      !html.includes('id="offline-packs-container"') ||
      !html.includes('function startGpsWatch()') ||
      !/refreshPacks\(\);\s*}\)\(\);\s*<\/script>\s*<\/body>\s*<\/html>\s*$/.test(html)) {
    throw new Error('Incomplete RocketMoto offline page');
  }

  // Only the unbuilt source has no pinned digest. A malformed build must fail closed.
  if (OFFLINE_SHA256 === '__ROCKETMOTO_' + 'OFFLINE_SHA256__') return;
  if (!/^[a-f0-9]{64}$/i.test(OFFLINE_SHA256)) throw new Error('Invalid offline page digest');
  const bytes = await response.clone().arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== OFFLINE_SHA256.toLowerCase()) throw new Error('Offline page digest mismatch');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const offlineResponse = await fetch(OFFLINE_URL, { cache: 'reload', redirect: 'error' });
    await validateOfflinePage(offlineResponse);
    const cache = await caches.open(OFFLINE_CACHE);
    await cache.put(OFFLINE_URL, offlineResponse);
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

self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || typeof data.type !== 'string') {
    return;
  }

  if (data.type === 'CLEAR_OFFLINE_PACKS') {
    const clearPromise = (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(PACK_CACHE_PREFIX))
          .map((name) => caches.delete(name)),
      );
      if (event.source && typeof event.source.postMessage === 'function') {
        event.source.postMessage({ type: 'OFFLINE_PACKS_CLEARED' });
      }
    })();
    if (typeof event.waitUntil === 'function') {
      event.waitUntil(clearPromise);
    }
    return;
  }

  if (data.type === 'GET_OFFLINE_STATUS') {
    const statusPromise = (async () => {
      const cache = await caches.open(OFFLINE_CACHE);
      const fallback = await cache.match(OFFLINE_URL);
      const names = await caches.keys();
      const packCaches = names.filter((name) => name.startsWith(PACK_CACHE_PREFIX));
      if (event.source && typeof event.source.postMessage === 'function') {
        event.source.postMessage({
          type: 'OFFLINE_STATUS',
          ready: Boolean(fallback),
          cacheName: OFFLINE_CACHE,
          packCacheCount: packCaches.length,
        });
      }
    })();
    if (typeof event.waitUntil === 'function') {
      event.waitUntil(statusPromise);
    }
  }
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
