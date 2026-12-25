import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import {
  detectInstallPlatform,
  isStandaloneMode,
  shouldRegisterServiceWorker,
} from '../src/lib/pwa.ts';

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG IHDR starts at byte 16 (width uint32be, height uint32be)
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test('manifest.json has valid standalone metadata and exact square icon dimensions', () => {
  const manifestPath = path.resolve(process.cwd(), 'public/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.id, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.short_name, 'RocketMoto');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);

  for (const icon of manifest.icons) {
    assert.equal(icon.purpose, 'any');
    assert.equal(icon.type, 'image/png');
    const assetPath = path.resolve(process.cwd(), 'public', icon.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(assetPath), `Missing icon asset ${icon.src}`);
    const { width, height } = readPngDimensions(assetPath);
    assert.equal(width, height, `Icon ${icon.src} should be square`);
    assert.equal(icon.sizes, `${width}x${height}`);
  }
});

test('index.html and offline.html include required PWA metadata and retry fallback', () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('rel="apple-touch-icon"'));
  assert.ok(indexHtml.includes('rel="manifest" href="/manifest.json"'));
  assert.ok(indexHtml.includes('name="theme-color"'));
  assert.ok(indexHtml.includes('name="apple-mobile-web-app-capable" content="yes"'));
  assert.ok(indexHtml.includes('name="mobile-web-app-capable" content="yes"'));
  assert.ok(indexHtml.includes('name="apple-mobile-web-app-status-bar-style" content="black"'));
  assert.equal(indexHtml.includes('black-translucent'), false);

  const offlineHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/offline.html'), 'utf8');
  assert.ok(offlineHtml.includes('You are offline'));
  assert.ok(offlineHtml.includes('Try again'));
  assert.ok(offlineHtml.includes('window.location.reload()'));
});

test('sw.js uses network-first navigation without caching runtime HTML, API, maps, or cross-origin requests', async () => {
  const handlers: Record<string, (e: unknown) => void> = {};
  const cachePutCalls: string[] = [];
  const cached = new Map<string, unknown>();
  const offlinePage = new Response(fs.readFileSync('public/offline.html'), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });

  let fetchBehavior: (req: unknown) => Promise<unknown> = async () => offlinePage;

  runInNewContext(fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
    self: {
      location: { origin: 'https://rocketmoto.us' },
      addEventListener: (name: string, fn: (e: unknown) => void) => { handlers[name] = fn; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => ({
        put: async (key: string, val: unknown) => {
          cachePutCalls.push(key);
          cached.set(key, val);
        },
        match: async (key: string) => cached.get(key),
      }),
      keys: async () => [],
      delete: async () => true,
    },
    fetch: (req: unknown) => fetchBehavior(req),
    URL,
    Response,
  });

  // Install caches ONLY /offline.html
  let installPending: Promise<void> | undefined;
  handlers.install({ waitUntil: (p: Promise<void>) => { installPending = p; } });
  await installPending;
  assert.deepEqual(cachePutCalls, ['/offline.html']);

  const callFetch = (request: { url: string; method: string; mode: string }) => {
    let responsePromise: Promise<unknown> | null = null;
    handlers.fetch({
      request,
      respondWith: (p: Promise<unknown>) => { responsePromise = p; },
    });
    return responsePromise;
  };

  // Non-navigation, non-GET, and cross-origin requests are NOT intercepted
  assert.equal(callFetch({ url: 'https://rocketmoto.us/rest/v1/routes', method: 'GET', mode: 'cors' }), null);
  assert.equal(callFetch({ url: 'https://rocketmoto.us/routes/1', method: 'POST', mode: 'navigate' }), null);
  assert.equal(callFetch({ url: 'https://tile.openstreetmap.org/1/2/3.png', method: 'GET', mode: 'no-cors' }), null);
  assert.equal(callFetch({ url: 'https://other.example/page', method: 'GET', mode: 'navigate' }), null);

  // Online navigation returns network response and does NOT put runtime HTML into cache
  const liveHtml = { ok: true, status: 200, body: 'LIVE_HTML' };
  fetchBehavior = async () => liveHtml;
  const onlineRes = await callFetch({ url: 'https://rocketmoto.us/routes/bartlett-lake', method: 'GET', mode: 'navigate' });
  assert.equal(onlineRes, liveHtml);
  assert.deepEqual(cachePutCalls, ['/offline.html']);

  // Offline navigation falls back to static /offline.html
  fetchBehavior = async () => { throw new Error('offline'); };
  const offlineRes = await callFetch({ url: 'https://rocketmoto.us/routes/bartlett-lake', method: 'GET', mode: 'navigate' });
  assert.equal(offlineRes, offlinePage);
});

test('pwa helpers detect standalone mode, platforms, and production-only SW registration', () => {
  assert.equal(isStandaloneMode({ navigator: { standalone: true } }), true);
  assert.equal(isStandaloneMode({ matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }) }), true);
  assert.equal(isStandaloneMode({ navigator: { standalone: false }, matchMedia: () => ({ matches: false }) }), false);

  assert.equal(detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5), 'ios');
  assert.equal(detectInstallPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'ios');
  assert.equal(detectInstallPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0', 5), 'android');
  assert.equal(detectInstallPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), 'other');

  assert.equal(shouldRegisterServiceWorker(true, true), true);
  assert.equal(shouldRegisterServiceWorker(false, true), false);
  assert.equal(shouldRegisterServiceWorker(true, false), false);
});

test('Footer and Profile expose Install RocketMoto and main.tsx registers SW only in prod', () => {
  const footer = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Footer.tsx'), 'utf8');
  const profile = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Profile.tsx'), 'utf8');
  const mainTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
  const installUi = fs.readFileSync(path.resolve(process.cwd(), 'src/components/InstallRocketMoto.tsx'), 'utf8');

  assert.ok(footer.includes('InstallRocketMotoButton'));
  assert.ok(profile.includes('InstallRocketMotoButton'));
  assert.ok(mainTsx.includes('initPwaListeners()'));
  assert.ok(mainTsx.includes('registerPwaServiceWorker(import.meta.env.PROD)'));
  assert.ok(installUi.includes('Open as Web App'));
  assert.ok(installUi.includes('Add to Home Screen'));
  assert.ok(installUi.includes('Install app'));
  assert.ok(installUi.includes('Add to Home screen'));
});

function simulateInstall(response: Response, digest?: string, failWrite = false) {
  const source = fs.readFileSync('public/sw.js', 'utf8');
  const worker = digest === undefined ? source : source.replace('__ROCKETMOTO_OFFLINE_SHA256__', digest);
  const handlers: Record<string, (event: unknown) => void> = {};
  const actions: string[] = [];
  const previous = new Response('previous offline fallback');
  const cache = new Map([['/offline.html', previous]]);
  runInNewContext(worker, {
    self: {
      addEventListener: (type: string, fn: (event: unknown) => void) => { handlers[type] = fn; },
      skipWaiting: async () => { actions.push('skipWaiting'); },
    },
    fetch: async () => response,
    crypto: webcrypto,
    caches: {
      open: async () => ({
        put: async (key: string, value: Response) => {
          actions.push('put');
          if (failWrite) throw new Error('Quota exceeded');
          cache.set(key, value);
        },
      }),
    },
  });
  let pending!: Promise<void>;
  handlers.install({ waitUntil: (promise: Promise<void>) => { pending = promise; } });
  return { pending, actions, cache, previous };
}

test('RM-301: invalid fallback responses reject installation before replacing a working offline page', async () => {
  const html = fs.readFileSync('public/offline.html', 'utf8');
  const headers = { 'Content-Type': 'text/html; charset=utf-8' };
  const redirected = new Response(html, { headers });
  Object.defineProperty(redirected, 'redirected', { value: true });
  for (const response of [
    new Response(html, { status: 503, headers }),
    new Response(html, { status: 206, headers }),
    redirected,
    new Response(html, { headers: { 'Content-Type': 'text/html-malformed' } }),
    new Response(html, { headers: { 'Content-Type': 'text/plain' } }),
    new Response(fs.readFileSync('index.html'), { headers }),
    new Response(html.slice(0, -100), { headers }),
    new Response(html.replace('id="ride-mode-panel"', 'id="other"'), { headers }),
    new Response(html.replace('Offline Ride Mode — RocketMoto', 'Sign in'), { headers }),
  ]) {
    const install = simulateInstall(response);
    await assert.rejects(install.pending, /offline page/);
    assert.deepEqual(install.actions, []);
    assert.equal(install.cache.get('/offline.html'), install.previous);
  }
});

test('RM-301: built worker checks exact bytes and promotes only after the cache write succeeds', async () => {
  const html = fs.readFileSync('public/offline.html');
  const digest = createHash('sha256').update(html).digest('hex');
  const headers = { 'Content-Type': 'text/html; charset=UTF-8' };
  const changed = new Response(Buffer.concat([html, Buffer.from('\n')]), { headers });
  for (const [response, expected] of [
    [changed, digest],
    [new Response(html, { headers }), 'bad-digest'],
  ] as const) {
    const install = simulateInstall(response, expected);
    await assert.rejects(install.pending, /digest/);
    assert.deepEqual(install.actions, []);
    assert.equal(install.cache.get('/offline.html'), install.previous);
  }
  const full = simulateInstall(new Response(html, { headers }), digest, true);
  await assert.rejects(full.pending, /Quota exceeded/);
  assert.deepEqual(full.actions, ['put']);
  assert.equal(full.cache.get('/offline.html'), full.previous);

  const valid = simulateInstall(new Response(html, { headers }), digest);
  await valid.pending;
  assert.deepEqual(valid.actions, ['put', 'skipWaiting']);
  assert.deepEqual(Buffer.from(await valid.cache.get('/offline.html')!.arrayBuffer()), html);
});

test('RM-301: offline readiness checks the cached bytes and repairs only on request', async () => {
  const html = fs.readFileSync('public/offline.html');
  const page = (body = html) => new Response(body, { headers: { 'Content-Type': 'text/html' } });
  const worker = fs.readFileSync('public/sw.js', 'utf8')
    .replace('__ROCKETMOTO_OFFLINE_SHA256__', createHash('sha256').update(html).digest('hex'));
  let cached: Response | undefined;
  let requests = 0;
  let broken = true;
  const handlers: Record<string, (event: unknown) => void> = {};
  runInNewContext(worker, {
    self: {
      location: { origin: 'https://rocketmoto.us' },
      addEventListener: (type: string, fn: (event: unknown) => void) => { handlers[type] = fn; },
    },
    crypto: webcrypto, URL, Response,
    fetch: async (url: string) => {
      assert.equal(url, '/offline.html');
      requests++;
      return broken ? page(Buffer.concat([html, Buffer.from(' ')])) : page();
    },
    caches: {
      open: async () => ({
        match: async () => cached?.clone(),
        put: async (key: string, value: Response) => {
          assert.equal(key, '/offline.html');
          cached = value;
        },
      }),
    },
  });
  async function check(ready: boolean, repair = false) {
    let pending!: Promise<void>;
    const replies: unknown[] = [];
    handlers.message({
      data: { type: 'GET_OFFLINE_STATUS', repair },
      ports: [{ postMessage: (msg: unknown) => replies.push(structuredClone(msg)) }],
      source: { postMessage: () => assert.fail('reply leaked to the general client channel') },
      waitUntil: (promise: Promise<void>) => { pending = promise; },
    });
    await pending;
    assert.deepEqual(replies, [{ type: 'OFFLINE_STATUS', ready }]);
  }
  await check(false);
  cached = page(Buffer.concat([html, Buffer.from(' ')]));
  await check(false);
  assert.equal(requests, 0);
  await check(false, true);
  assert.equal(requests, 1);
  broken = false;
  await check(true, true);
  await check(true);
  await check(true, true);
  assert.equal(requests, 2);
  cached = undefined;
  await check(false);
  await check(true, true);
  assert.equal(requests, 3);
});
