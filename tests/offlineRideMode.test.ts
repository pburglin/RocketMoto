import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';

const OFFLINE_HTML_PATH = path.resolve(process.cwd(), 'public/offline.html');
const SW_PATH = path.resolve(process.cwd(), 'public/sw.js');
const HEADERS_PATH = path.resolve(process.cwd(), 'public/_headers');

class FakeElement {
  tagName: string;
  id = '';
  className = '';
  hidden = false;
  disabled = false;
  type = '';
  value = '';
  textContent = '';
  style: Record<string, string> = {};
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  listeners = new Map<string, Array<(e?: unknown) => void>>();
  href = '';
  download = '';

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  get firstChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }

  removeChild(child: FakeElement): FakeElement {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    return child;
  }

  remove(): void {}
  click(): void {
    this.dispatch('click');
  }
  scrollIntoView(): void {}

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'id') this.id = value;
    if (name === 'class') this.className = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, fn: (e?: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event?: unknown): void {
    const list = this.listeners.get(type) ?? [];
    for (const fn of list) fn(event);
  }

  allText(): string {
    return [this.textContent, ...this.children.map((c) => c.allText())].join(' ').trim();
  }

  findButtons(label: string): FakeElement[] {
    const found: FakeElement[] = [];
    if (this.tagName === 'button' && this.textContent === label) {
      found.push(this);
    }
    for (const child of this.children) {
      found.push(...child.findButtons(label));
    }
    return found;
  }
}

function createOfflineHarness(initialStorage: Record<string, string>, initialNowMs: number, hash = '', deniedKey = '') {
  const html = fs.readFileSync(OFFLINE_HTML_PATH, 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch, 'offline.html must contain an inline script block');

  const elementsById = new Map<string, FakeElement>();
  const idRe = /<([a-z0-9]+)\b[^>]*\bid="([^"]+)"[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = idRe.exec(html)) !== null) {
    const el = new FakeElement(m[1]);
    el.id = m[2];
    if (/\bhidden\b/i.test(m[0])) el.hidden = true;
    elementsById.set(el.id, el);
  }

  const body = new FakeElement('body');
  const storageMap = new Map<string, string>(Object.entries(initialStorage));
  if (!storageMap.has('rocketmoto.distanceUnit.v1')) {
    storageMap.set('rocketmoto.distanceUnit.v1', 'km');
  }
  const readKeys: string[] = [];
  const removedKeys: string[] = [];
  const swMessages: unknown[] = [];

  let nowMs = initialNowMs;
  let nextWatchId = 1;
  let activeWatchId: number | null = null;
  let clearedWatches = 0;
  let watchCount = 0;
  let onSuccess: ((pos: unknown) => void) | null = null;
  let onError: ((err: unknown) => void) | null = null;
  let intervalFn: (() => void) | null = null;

  class FakeDate extends Date {
    constructor(value?: string | number | Date) {
      if (arguments.length === 0) {
        super(nowMs);
      } else {
        super(value as string | number | Date);
      }
    }
    static override now(): number {
      return nowMs;
    }
  }

  const windowListeners = new Map<string, Array<() => void>>();

  const ready: Array<() => void> = [];
  const downloads: FakeElement[] = [];
  const context = {
    window: {
      location: { pathname: '/offline.html', hash, href: '/offline.html' + hash, reload: () => {} },
      localStorage: {
        getItem: (key: string) => {
          readKeys.push(key);
          return storageMap.get(key) ?? null;
        },
        setItem: (key: string, val: string) => {
          storageMap.set(key, val);
        },
        removeItem: (key: string) => {
          removedKeys.push(key);
          if (key === deniedKey) throw new Error('Storage denied');
          storageMap.delete(key);
        },
      },
      addEventListener: (type: string, fn: () => void) => {
        const list = windowListeners.get(type) ?? [];
        list.push(fn);
        windowListeners.set(type, list);
      },
    },
    document: {
      body,
      title: '',
      addEventListener: (type: string, listener: () => void) => {
        if (type === 'DOMContentLoaded') ready.push(listener);
      },
      getElementById: (id: string) => elementsById.get(id) ?? null,
      createElement: (tag: string) => {
        const el = new FakeElement(tag);
        if (tag === 'a') el.addEventListener('click', () => downloads.push(el));
        return el;
      },
      createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    },
    navigator: {
      geolocation: {
        watchPosition: (succ: (pos: unknown) => void, err: (e: unknown) => void) => {
          watchCount += 1;
          activeWatchId = nextWatchId++;
          onSuccess = succ;
          onError = err;
          return activeWatchId;
        },
        clearWatch: (id: number) => {
          if (id === activeWatchId) {
            clearedWatches += 1;
            activeWatchId = null;
          }
        },
      },
      serviceWorker: {
        controller: {
          postMessage: (msg: unknown) => {
            swMessages.push(msg);
          },
        },
      },
    },
    Date: FakeDate,
    Blob,
    URL: {
      createObjectURL: () => 'blob:synthetic',
      revokeObjectURL: () => {},
    },
    setTimeout: (_fn: () => void) => 1,
    setInterval: (fn: () => void) => {
      intervalFn = fn;
      return 99;
    },
    clearInterval: () => {
      intervalFn = null;
    },
  };

  runInNewContext(scriptMatch[1], context);
  for (const listener of ready) listener();

  return {
    elementsById,
    downloads,
    location: context.window.location,
    storageMap,
    readKeys,
    removedKeys,
    swMessages,
    getWatchCount: () => watchCount,
    captureWatch: () => ({ success: onSuccess!, error: onError!, timer: intervalFn! }),
    getClearedWatches: () => clearedWatches,
    setNowMs: (v: number) => { nowMs = v; },
    emitFix: (lat: number, lng: number, accuracy: number, timestamp: number) => {
      assert.ok(onSuccess, 'GPS watch must be active before emitting a fix');
      onSuccess({ coords: { latitude: lat, longitude: lng, accuracy }, timestamp });
    },
    selectUnit: (unit: 'km' | 'mi') => {
      const sel = elementsById.get('distance-unit-select');
      assert.ok(sel, 'distance-unit-select must exist');
      sel.value = unit;
      sel.dispatch('change');
    },
    emitGpsError: (code: number) => {
      assert.ok(onError, 'GPS watch must be active before emitting an error');
      onError({ code });
    },
    tickStaleTimer: () => {
      if (intervalFn) intervalFn();
    },
  };
}

const SAMPLE_PACK = {
  schemaVersion: 1,
  routeId: 'yarnell-hill',
  title: 'Yarnell Hill (AZ-89)',
  region: 'Yavapai County',
  surface: 'paved',
  difficulty: 'Technical',
  distanceKm: 44.2,
  durationMinutes: 46,
  pathStatus: 'verified',
  trackPoints: [
    { lat: 34.0, lng: -112.8 },
    { lat: 34.1, lng: -112.8 },
    { lat: 34.2, lng: -112.8 },
  ],
  waypoints: [
    { lat: 34.0, lng: -112.8 },
    { lat: 34.1, lng: -112.8 },
    { lat: 34.2, lng: -112.8 },
  ],
  gpxXml: '<gpx version="1.1"></gpx>',
  stops: [
    {
      id: 'fuel-1',
      layer: 'fuel',
      name: 'Wickenburg Fuel Stop',
      lat: 34.01,
      lng: -112.8,
      distanceAlongKm: 2.1,
      offsetFromRouteKm: 0.2,
      fetchedAt: '2026-12-24T12:00:00Z',
    },
  ],
  conditions: [
    {
      id: 'cond-official',
      label: 'Closure advisory',
      details: 'Expect flaggers near mile 12.',
      source: 'official',
      reportedAt: '2026-12-24T10:00:00Z',
      expiresAt: '2026-12-25T10:00:00Z',
    },
    {
      id: 'cond-expired',
      label: 'Old dust notice',
      details: 'Previous wind warning.',
      source: 'community',
      reportedAt: '2026-12-20T10:00:00Z',
      expiresAt: '2026-12-22T10:00:00Z',
    },
  ],
  licenseNotice: 'OpenStreetMap data © OpenStreetMap contributors (ODbL).',
  downloadedAt: '2026-12-24T16:00:00Z',
  sizeBytes: 2048,
};

test('RM-301: offline.html satisfies CSP and security hygiene without private reads', () => {
  const html = fs.readFileSync(OFFLINE_HTML_PATH, 'utf8');
  const headers = fs.readFileSync(HEADERS_PATH, 'utf8');

  assert.ok(headers.includes("base-uri 'self'; object-src 'none'; frame-ancestors 'self'"));
  assert.ok(headers.includes('geolocation=(self)'));

  // No unsafe HTML sinks or dynamic code evaluation
  for (const forbidden of [
    'innerHTML',
    'outerHTML',
    'insertAdjacentHTML',
    'document.write',
    'eval(',
    'new Function',
    'fetch(',
    'localStorage.clear',
    'localStorage.key(',
    'sb-auth-token',
    'rocketmoto-notes',
  ]) {
    assert.equal(html.includes(forbidden), false, `offline.html must not contain ${forbidden}`);
  }

  // No inline event handler attributes (e.g. onclick="...")
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'offline.html must not use inline event handler attributes');

  // No external resources loaded over network
  assert.equal(/<script[^>]+src=/i.test(html), false);
  assert.equal(/<link[^>]+href=/i.test(html), false);
  assert.equal(/<img[^>]+src=/i.test(html), false);
});

test('RM-301: sw.js upgrades offline cache to v2, evicts v1 and preserves pack caches', async () => {
  const handlers: Record<string, (e: unknown) => void> = {};
  const deletedCaches: string[] = [];
  const postedMessages: unknown[] = [];
  const cached = new Map<string, unknown>();

  runInNewContext(fs.readFileSync(SW_PATH, 'utf8'), {
    self: {
      location: { origin: 'https://rocketmoto.us' },
      addEventListener: (name: string, fn: (e: unknown) => void) => { handlers[name] = fn; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async (name: string) => ({
        put: async (key: string, val: unknown) => { cached.set(`${name}:${key}`, val); },
        match: async (key: string) => cached.get(`${name}:${key}`),
      }),
      keys: async () => [
        'rocketmoto-offline-v1',
        'rocketmoto-offline-v2',
        'rocketmoto-static-v1',
        'rocketmoto-pack-yarnell',
      ],
      delete: async (name: string) => { deletedCaches.push(name); return true; },
    },
    fetch: async () => new Response(fs.readFileSync(OFFLINE_HTML_PATH), {
      headers: { 'Content-Type': 'text/html' },
    }),
    URL,
    Response,
  });

  let pending: Promise<void> | undefined;
  handlers.install({ waitUntil: (p: Promise<void>) => { pending = p; } });
  await pending;
  assert.ok(cached.has('rocketmoto-offline-v2:/offline.html'));

  pending = undefined;
  handlers.activate({ waitUntil: (p: Promise<void>) => { pending = p; } });
  await pending;
  assert.deepEqual(deletedCaches.sort(), ['rocketmoto-offline-v1', 'rocketmoto-static-v1']);

  pending = undefined;
  handlers.message({
    data: { type: 'GET_OFFLINE_STATUS' },
    source: { postMessage: (msg: unknown) => postedMessages.push(structuredClone(msg)) },
    waitUntil: (p: Promise<void>) => { pending = p; },
  });
  await pending;
  assert.deepEqual(postedMessages, [{
    type: 'OFFLINE_STATUS',
    ready: true,
    cacheName: 'rocketmoto-offline-v2',
    packCacheCount: 1,
  }]);
});

test('RM-301: #downloads shows Offline content and lets riders browse routes even with no packs', () => {
  const h = createOfflineHarness({}, Date.now(), '#downloads');
  assert.equal(h.elementsById.get('page-heading')!.textContent, 'Offline content');
  assert.equal(h.elementsById.get('retry-connection-btn')!.hidden, true);
  const browse = h.elementsById.get('preview-back-btn')!;
  assert.equal(browse.hidden, false);
  assert.equal(browse.textContent, 'Browse routes');
  assert.match(h.elementsById.get('offline-packs-container')!.allText(), /No rides saved/);
  assert.equal(h.getWatchCount(), 0);
  browse.click();
  assert.equal(h.location.href, '/');
});

test('RM-301: #downloads preserves GPX export, opt-in Ride Mode and per-pack delete confirmation', () => {
  const second = { ...SAMPLE_PACK, routeId: 'second', title: 'Second ride' };
  const packKey = 'rocketmoto-offline-pack-v1:' + SAMPLE_PACK.routeId;
  const otherKey = 'rocketmoto-offline-pack-v1:' + second.routeId;
  const h = createOfflineHarness({
    'rocketmoto-offline-packs-index-v1': JSON.stringify([{ routeId: SAMPLE_PACK.routeId }, { routeId: second.routeId }]),
    [packKey]: JSON.stringify(SAMPLE_PACK),
    [otherKey]: JSON.stringify(second),
  }, Date.parse(SAMPLE_PACK.downloadedAt), '#downloads');
  const list = h.elementsById.get('offline-packs-container')!;
  const panel = h.elementsById.get('ride-mode-panel')!;
  const card = () => list.children.find(child => child.allText().includes(SAMPLE_PACK.title))!;
  assert.equal(h.elementsById.get('page-heading')!.textContent, 'Offline content');
  assert.equal(panel.hidden, true);
  assert.equal(h.getWatchCount(), 0);
  card().findButtons('Download GPX')[0].click();
  assert.equal(h.downloads.length, 1);
  assert.match(h.downloads[0].download, /^yarnell-hill.*\.gpx$/);
  card().findButtons('Open Ride Mode')[0].click();
  assert.equal(panel.hidden, false);
  assert.equal(h.getWatchCount(), 0);
  h.elementsById.get('ride-close-btn')!.click();

  card().findButtons('Delete')[0].click();
  assert.equal(list.findButtons('Confirm delete').length, 1);
  assert.ok(card().allText().includes('Delete "' + SAMPLE_PACK.title + '"'));
  card().findButtons('Cancel')[0].click();
  assert.equal(list.findButtons('Confirm delete').length, 0);
  assert.equal(h.storageMap.get(packKey), JSON.stringify(SAMPLE_PACK));
  card().findButtons('Delete')[0].click();
  card().findButtons('Confirm delete')[0].click();
  assert.equal(h.storageMap.has(packKey), false);
  assert.equal(h.storageMap.get(otherKey), JSON.stringify(second));
  assert.ok(list.allText().includes(second.title));
  assert.equal(h.getWatchCount(), 0);
});

test('RM-301: offline Ride Mode supports opt-in GPS, deviation, stale/weak handling, stops, conditions and deletion', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  const h = createOfflineHarness(
    {
      'rocketmoto-offline-packs-index-v1': JSON.stringify([{ routeId: 'yarnell-hill' }]),
      'rocketmoto-offline-pack-v1:yarnell-hill': JSON.stringify(SAMPLE_PACK),
      'sb-private-auth-token': 'SECRET-DO-NOT-READ',
    },
    now,
  );

  // GPS must be strictly opt-in (not started on page load)
  assert.equal(h.getWatchCount(), 0);
  // Private keys must never be read
  assert.equal(h.readKeys.includes('sb-private-auth-token'), false);

  const packsContainer = h.elementsById.get('offline-packs-container')!;
  const openBtn = packsContainer.findButtons('Open Ride Mode')[0];
  assert.ok(openBtn, 'Expected Open Ride Mode button');
  openBtn.click();

  assert.equal(h.elementsById.get('ride-mode-panel')!.hidden, false);
  assert.equal(h.getWatchCount(), 0, 'Opening Ride Mode alone must not start GPS');

  // Stops and ALL dated conditions rendered with expiry distinction
  const stopsText = h.elementsById.get('ride-stops-container')!.allText();
  assert.ok(stopsText.includes('Wickenburg Fuel Stop'));
  assert.ok(stopsText.includes('fuel'));

  const condText = h.elementsById.get('ride-conditions-container')!.allText();
  assert.ok(condText.includes('Official notice'));
  assert.ok(condText.includes('Expect flaggers near mile 12.'));
  assert.ok(condText.includes('Community report'));
  assert.ok(condText.includes('Expired'));

  // Start opt-in GPS
  h.elementsById.get('gps-toggle-btn')!.click();
  assert.equal(h.getWatchCount(), 1);
  assert.equal(h.elementsById.get('gps-toggle-btn')!.getAttribute('aria-pressed'), 'true');

  // On-course fix
  h.emitFix(34.05, -112.8, 8, now - 1000);
  assert.ok(h.elementsById.get('ride-status-title')!.textContent.includes('On course'));

  // Off-course fix east of track -> return bearing W (~270°)
  h.emitFix(34.05, -112.795, 10, now - 1000);
  assert.ok(h.elementsById.get('ride-status-title')!.textContent.includes('OFF COURSE'));
  assert.equal(h.elementsById.get('ride-status-banner')!.getAttribute('role'), 'alert');
  assert.ok(h.elementsById.get('metric-bearing')!.textContent.startsWith('W ('));

  // Weak accuracy warning
  h.emitFix(34.05, -112.8, 220, now - 1000);
  assert.ok(h.elementsById.get('ride-status-title')!.textContent.includes('Weak GPS accuracy'));

  // Stale fix (>30 s old) suppresses off-course alert even if coordinates are off track
  h.emitFix(34.05, -112.795, 10, now - 1000);
  assert.ok(h.elementsById.get('ride-status-title')!.textContent.includes('OFF COURSE'));
  h.setNowMs(now + 45_000);
  h.tickStaleTimer();
  assert.ok(h.elementsById.get('ride-status-title')!.textContent.includes('stale'));
  assert.equal(h.elementsById.get('ride-status-title')!.textContent.includes('OFF COURSE'), false);

  // Retry GPS restarts watch cleanly
  h.elementsById.get('gps-retry-btn')!.click();
  assert.equal(h.getWatchCount(), 2);
  assert.equal(h.getClearedWatches(), 1);

  // GPS error surfaces recovery guidance
  h.emitGpsError(1);
  assert.ok(h.elementsById.get('ride-status-detail')!.textContent.includes('Location permission denied'));

  // Two-step delete removes only this package, stops GPS, preserves unrelated keys
  h.elementsById.get('ride-delete-btn')!.click();
  assert.equal(h.elementsById.get('ride-delete-confirm')!.hidden, false);
  h.elementsById.get('ride-delete-yes')!.click();

  assert.equal(h.elementsById.get('ride-mode-panel')!.hidden, true);
  assert.equal(h.storageMap.has('rocketmoto-offline-pack-v1:yarnell-hill'), false);
  assert.equal(h.storageMap.get('sb-private-auth-token'), 'SECRET-DO-NOT-READ');
  assert.deepEqual(JSON.parse(h.storageMap.get('rocketmoto-offline-packs-index-v1')!), []);
});

test('RM-301: Delete all clears only offline pack keys and notifies service worker', () => {
  const h = createOfflineHarness(
    {
      'rocketmoto-offline-packs-index-v1': JSON.stringify([{ routeId: 'yarnell-hill' }]),
      'rocketmoto-offline-pack-v1:yarnell-hill': JSON.stringify(SAMPLE_PACK),
      'unrelated-user-key': 'keep-me',
    },
    Date.parse('2026-12-24T17:00:00Z'),
  );

  h.elementsById.get('clear-all-btn')!.click();
  assert.equal(h.elementsById.get('clear-all-confirm')!.hidden, false);
  h.elementsById.get('clear-all-yes')!.click();

  assert.equal(h.storageMap.has('rocketmoto-offline-packs-index-v1'), false);
  assert.equal(h.storageMap.has('rocketmoto-offline-pack-v1:yarnell-hill'), false);
  assert.equal(h.storageMap.get('unrelated-user-key'), 'keep-me');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.swMessages)), [{ type: 'CLEAR_OFFLINE_PACKS' }]);
});

test('RM-301: offline.html displays saved conditionsStatus and conditionsNote safely across unavailable, loading, legacy v1 and expired packs', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  const unavailablePack = {
    ...SAMPLE_PACK,
    routeId: 'pack-unavailable',
    title: 'Unavailable Pack',
    conditions: [],
    conditionsStatus: 'unavailable',
    conditionsNote: 'Public conditions are unavailable on this backend and were not included.',
  };
  const loadingPack = {
    ...SAMPLE_PACK,
    routeId: 'pack-loading',
    title: 'Loading Pack',
    conditions: [],
    conditionsStatus: 'loading',
    conditionsNote: 'Public conditions were still loading when this package was built.',
  };
  const legacyV1Pack = {
    ...SAMPLE_PACK,
    routeId: 'pack-legacy',
    title: 'Legacy v1 Pack',
    conditions: [],
  };
  const expiredPack = {
    ...SAMPLE_PACK,
    routeId: 'pack-expired',
    title: 'Expired Conditions Pack',
    conditionsStatus: 'loaded',
    conditionsNote: 'Includes only approved, active, dated public conditions.',
    conditions: [
      {
        id: 'cond-old',
        label: 'Old closure',
        details: 'Expired gate warning.',
        source: 'official',
        reportedAt: '2026-12-01T10:00:00Z',
        expiresAt: '2026-12-10T10:00:00Z',
      },
    ],
  };

  const h = createOfflineHarness(
    {
      'rocketmoto-offline-packs-index-v1': JSON.stringify([
        { routeId: 'pack-unavailable' },
        { routeId: 'pack-loading' },
        { routeId: 'pack-legacy' },
        { routeId: 'pack-expired' },
      ]),
      'rocketmoto-offline-pack-v1:pack-unavailable': JSON.stringify(unavailablePack),
      'rocketmoto-offline-pack-v1:pack-loading': JSON.stringify(loadingPack),
      'rocketmoto-offline-pack-v1:pack-legacy': JSON.stringify(legacyV1Pack),
      'rocketmoto-offline-pack-v1:pack-expired': JSON.stringify(expiredPack),
    },
    now,
  );

  const packsContainer = h.elementsById.get('offline-packs-container')!;
  const listText = packsContainer.allText();
  assert.ok(listText.includes('Conditions unavailable'));
  assert.ok(listText.includes('Conditions incomplete'));
  assert.ok(listText.includes('Conditions status unknown'));
  assert.ok(listText.includes('Conditions expired'));
  assert.ok(listText.includes('Public conditions are unavailable on this backend and were not included.'));
  assert.ok(listText.includes('Public conditions were still loading when this package was built.'));
  assert.equal(listText.includes('Includes only approved, active, dated public conditions.'), false);

  const openButtons = packsContainer.findButtons('Open Ride Mode');
  assert.equal(openButtons.length, 4);

  // Unavailable pack
  openButtons[0].click();
  let condText = h.elementsById.get('ride-conditions-container')!.allText();
  assert.ok(condText.includes('Conditions unavailable'));
  assert.ok(condText.includes('Public conditions are unavailable on this backend and were not included.'));

  // Loading pack
  h.elementsById.get('offline-packs-container')!.findButtons('Open Ride Mode')[0].click();
  condText = h.elementsById.get('ride-conditions-container')!.allText();
  assert.ok(condText.includes('Conditions incomplete'));
  assert.ok(condText.includes('Public conditions were still loading when this package was built.'));

  // Legacy v1 pack (missing conditionsStatus / conditionsNote)
  h.elementsById.get('offline-packs-container')!.findButtons('Open Ride Mode')[1].click();
  condText = h.elementsById.get('ride-conditions-container')!.allText();
  assert.ok(condText.includes('Conditions status unknown'));
  assert.ok(condText.includes('older package'));

  // Expired pack must never suggest fresh/active conditions
  h.elementsById.get('offline-packs-container')!.findButtons('Open Ride Mode')[2].click();
  condText = h.elementsById.get('ride-conditions-container')!.allText();
  assert.ok(condText.includes('Conditions expired'));
  assert.ok(condText.includes('not fresh'));
  assert.equal(condText.includes('Includes only approved, active, dated public conditions.'), false);
});

test('RM-003/301: a mismatch supersedes verified badges in the offline list and Ride Mode', () => {
  const trackWarning = 'Waypoint mismatch. Unverified track for comparison only. Do not navigate.';
  const h = createOfflineHarness({
    'rocketmoto-offline-packs-index-v1': JSON.stringify([{ routeId: SAMPLE_PACK.routeId }]),
    'rocketmoto-offline-pack-v1:yarnell-hill': JSON.stringify({ ...SAMPLE_PACK, trackWarning }),
  }, Date.parse('2026-12-24T17:00:00Z'));
  const cards = h.elementsById.get('offline-packs-container')!;
  assert.ok(cards.allText().includes(trackWarning));
  assert.doesNotMatch(cards.allText(), /Verified track/);
  cards.findButtons('Open Ride Mode')[0].click();
  const badges = h.elementsById.get('ride-route-badges')!.allText();
  assert.ok(badges.includes(trackWarning));
  assert.doesNotMatch(badges, /Verified track/);
});

function gpsHarness(now: number) {
  const second = { ...SAMPLE_PACK, routeId: 'second', title: 'Second route' };
  const h = createOfflineHarness({
    'rocketmoto-offline-packs-index-v1': JSON.stringify([SAMPLE_PACK, second].map(({ routeId }) => ({ routeId }))),
    'rocketmoto-offline-pack-v1:yarnell-hill': JSON.stringify(SAMPLE_PACK),
    'rocketmoto-offline-pack-v1:second': JSON.stringify(second),
  }, now);
  const el = (id: string) => h.elementsById.get(id)!;
  const open = () => el('offline-packs-container').findButtons('Open Ride Mode')[0].click();
  const map = () => el('ride-map-container').firstChild;
  const hasRider = () => map()?.children.some(node => node.tagName === 'circle' && node.getAttribute('r') === '7');
  const assertCleared = () => {
    for (const metric of ['cross-track', 'bearing', 'progress', 'next-wp', 'accuracy', 'fix-age']) {
      assert.equal(el('metric-' + metric).textContent, '—', metric);
    }
    assert.ok(!hasRider());
    assert.ok(!map()?.children.some(node => node.getAttribute('stroke-dasharray') === '5,4'));
  };
  open();
  assert.equal(h.getWatchCount(), 0);
  el('gps-toggle-btn').click();
  return { ...h, el, open, hasRider, assertCleared };
}

test('RM-301: loss after a good fix clears position and persists through timers until a fresh fix', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  const h = gpsHarness(now);
  h.emitFix(34.05, -112.795, 8, now - 1000);
  assert.equal(h.hasRider(), true);
  assert.match(h.el('ride-status-title').textContent, /OFF COURSE/);
  h.emitGpsError(3);
  const assertLost = () => {
    h.assertCleared();
    assert.equal(h.el('ride-status-banner').getAttribute('role'), 'alert');
    assert.match(h.el('ride-status-title').textContent, /GPS signal lost/);
    assert.match(h.el('ride-status-detail').textContent, /timed out/);
  };
  assertLost();
  h.setNowMs(now + 5000);
  h.tickStaleTimer();
  assertLost();
  h.emitFix(34.05, -112.8, 8, now - 1000);
  h.emitFix(NaN, -112.8, 8, now + 5000);
  assertLost();
  h.setNowMs(now + 45000);
  h.tickStaleTimer();
  h.emitFix(34.05, -112.8, 8, now + 5000);
  assertLost();
  h.emitFix(34.05, -112.8, 8, now + 45000);
  assert.equal(h.hasRider(), true);
  assert.match(h.el('ride-status-title').textContent, /On course/);
  assert.equal(h.el('ride-status-banner').getAttribute('role'), 'status');
  assert.equal(h.getWatchCount(), 1);
});

test('RM-301: retry, stop, close and route changes invalidate old GPS callbacks', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  for (const action of ['retry', 'stop', 'close', 'switch']) {
    const h = gpsHarness(now);
    const old = h.captureWatch();
    h.emitFix(34.05, -112.8, 8, now);
    assert.equal(h.hasRider(), true);
    if (action === 'retry') h.el('gps-retry-btn').click();
    if (action === 'stop') h.el('gps-toggle-btn').click();
    if (action === 'close') h.el('ride-close-btn').click();
    if (action === 'switch') h.open();
    h.assertCleared();
    assert.equal(h.getClearedWatches(), 1);
    if (action !== 'retry') {
      if (action === 'close') h.open();
      assert.equal(h.getWatchCount(), 1);
      assert.equal(h.el('gps-toggle-btn').getAttribute('aria-pressed'), 'false');
      assert.match(h.el('ride-status-title').textContent, /GPS is off/);
      h.el('gps-toggle-btn').click();
    }
    assert.equal(h.getWatchCount(), 2);
    assert.match(h.el('ride-status-title').textContent, /Waiting for GPS/);
    old.success({ coords: { latitude: 34.05, longitude: -112.795, accuracy: 8 }, timestamp: now });
    old.error({ code: 1 });
    old.timer();
    h.assertCleared();
    assert.match(h.el('ride-status-title').textContent, /Waiting for GPS/);
    h.emitFix(34.05, -112.8, 8, now);
    old.error({ code: 3 });
    assert.match(h.el('ride-status-title').textContent, /On course/);
  }
});

test('RM-301: weak and stale off-track fixes show only accuracy, age and a warning', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  const h = gpsHarness(now);
  const checkWarning = (title: RegExp, accuracy: string, age: string) => {
    assert.match(h.el('ride-status-title').textContent, title);
    assert.doesNotMatch(h.el('ride-status-title').textContent, /OFF COURSE/);
    assert.equal(h.el('metric-accuracy').textContent, accuracy);
    assert.equal(h.el('metric-fix-age').textContent, age);
    for (const name of ['cross-track', 'bearing', 'progress', 'next-wp']) {
      assert.equal(h.el('metric-' + name).textContent, '—');
    }
    assert.equal(h.hasRider(), false);
    assert.ok(!h.el('ride-map-container').firstChild!.children.some(node => node.tagName === 'line'));
  };
  h.emitFix(34.05, -112.795, 8, now - 2000);
  assert.match(h.el('ride-status-title').textContent, /OFF COURSE/);
  h.emitFix(34.05, -112.795, 151, now - 1000);
  checkWarning(/Weak GPS accuracy/, '±151 m', '1s');
  h.emitFix(34.05, -112.795, 8, now);
  assert.match(h.el('ride-status-title').textContent, /OFF COURSE/);
  h.setNowMs(now + 35000);
  h.tickStaleTimer();
  checkWarning(/stale/, '±8 m', '35s');
  h.emitFix(34.05, -112.795, 8, now + 35000);
  assert.match(h.el('ride-status-title').textContent, /OFF COURSE/);
  assert.equal(h.hasRider(), true);
});

test('RM-301: invalid fix accuracy or timestamp clears prior navigation cues', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  const h = gpsHarness(now);
  for (const [accuracy, timestamp] of [[-1, now], [NaN, now], [Infinity, now], [8, 0], [8, NaN], [8, now + 1]]) {
    h.emitFix(34.05, -112.795, 8, now);
    assert.equal(h.hasRider(), true);
    h.emitFix(34.05, -112.795, accuracy, timestamp);
    h.tickStaleTimer();
    h.assertCleared();
    assert.match(h.el('ride-status-detail').textContent, /Invalid GPS reading/);
    assert.equal(h.el('ride-status-banner').getAttribute('role'), 'alert');
  }
});

test('RM-301: Ride Mode verifies both km and mi units without starting GPS or hiding warnings', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  const h = createOfflineHarness({
    'rocketmoto.distanceUnit.v1': 'km',
    'rocketmoto-offline-packs-index-v1': JSON.stringify([{ routeId: SAMPLE_PACK.routeId }]),
    'rocketmoto-offline-pack-v1:yarnell-hill': JSON.stringify(SAMPLE_PACK),
  }, now);
  const el = (id: string) => h.elementsById.get(id)!;

  el('offline-packs-container').findButtons('Open Ride Mode')[0].click();
  assert.equal(h.getWatchCount(), 0);
  assert.ok(el('ride-route-meta').textContent.includes('44.2 km'));

  // Toggling units while GPS is off must never start GPS
  h.selectUnit('mi');
  assert.equal(h.getWatchCount(), 0);
  assert.ok(el('ride-route-meta').textContent.includes('27.5 mi'));
  assert.match(el('ride-status-title').textContent, /GPS is off/);

  // Start GPS and verify weak accuracy in both units
  el('gps-toggle-btn').click();
  assert.equal(h.getWatchCount(), 1);
  h.emitFix(34.05, -112.795, 151, now - 1000);
  assert.match(el('ride-status-title').textContent, /Weak GPS accuracy/);
  assert.equal(el('metric-accuracy').textContent, '±495 ft');
  h.selectUnit('km');
  assert.equal(h.getWatchCount(), 1);
  assert.match(el('ride-status-title').textContent, /Weak GPS accuracy/);
  assert.equal(el('metric-accuracy').textContent, '±151 m');

  // Stale off-track warning persists and converts accuracy in both units
  h.emitFix(34.05, -112.795, 8, now);
  assert.match(el('ride-status-title').textContent, /OFF COURSE/);
  h.setNowMs(now + 35000);
  h.tickStaleTimer();
  assert.match(el('ride-status-title').textContent, /stale/);
  assert.equal(el('metric-accuracy').textContent, '±8 m');
  h.selectUnit('mi');
  assert.equal(h.getWatchCount(), 1);
  assert.match(el('ride-status-title').textContent, /stale/);
  assert.equal(el('metric-accuracy').textContent, '±26 ft');
  assert.equal(el('metric-cross-track').textContent, '—');
});

test('RM-301: saved road guidance preserves >600 chars as safe expandable text, deduplicates legacy fallback, hides empty, clears on close and warns past 12,000 chars', () => {
  const now = Date.parse('2026-12-24T17:00:00Z');
  const collect = (root: FakeElement, pred: (node: FakeElement) => boolean): FakeElement[] => {
    const out: FakeElement[] = [];
    for (const child of root.children) {
      if (pred(child)) out.push(child);
      out.push(...collect(child, pred));
    }
    return out;
  };
  const unsafePayload = '<img src=x onerror=alert(1)>';
  const longRoadNotes = [
    'START-MARKER',
    'Long switchback descent with gravel washouts and limited cell coverage.',
    unsafePayload,
    'A'.repeat(280),
    'MID-MARKER',
    'B'.repeat(420),
    'END-MARKER',
  ].join(' ');
  assert.ok(longRoadNotes.length > 600);

  const overLimitNotes = `${'X'.repeat(11990)}KEPT-EDGE${'Z'.repeat(100)}PAST-LIMIT`;
  assert.ok(overLimitNotes.length > 12000);

  const packs = [
    { ...SAMPLE_PACK, routeId: 'long-notes', title: 'Long Notes Route', roadNotes: longRoadNotes, conditions: [] },
    {
      ...SAMPLE_PACK,
      routeId: 'legacy-fallback',
      title: 'Legacy Fallback Route',
      conditions: [
        { id: 'note-legacy-fallback', source: 'route_note', details: 'Primary route note.' },
        { id: 'guidance-legacy-fallback', source: 'route_note', details: 'Primary route note.' },
        { id: 'guidance-legacy-fallback', source: 'route_note', details: 'Unique guidance line.' },
        { id: 'note-other-route', source: 'route_note', details: 'Foreign note ignored.' },
        { id: 'guidance-other-route', source: 'route_note', details: 'Foreign guidance ignored.' },
        { id: 'note-legacy-fallback', source: 'official', details: 'Official source ignored.' },
        { id: 'cond-public-1', source: 'community', details: 'Community report ignored.' },
        { id: 'tech-legacy-fallback-1', source: 'route_note', details: 'Tech section ignored.' },
      ],
    },
    { ...SAMPLE_PACK, routeId: 'empty-notes', title: 'Empty Notes Route', roadNotes: '   ', conditions: [] },
    { ...SAMPLE_PACK, routeId: 'over-limit', title: 'Over Limit Route', roadNotes: overLimitNotes, conditions: [] },
  ];

  const storage: Record<string, string> = {
    'rocketmoto-offline-packs-index-v1': JSON.stringify(packs.map(({ routeId }) => ({ routeId }))),
  };
  for (const pack of packs) {
    storage[`rocketmoto-offline-pack-v1:${pack.routeId}`] = JSON.stringify(pack);
  }

  const h = createOfflineHarness(storage, now);
  const el = (id: string) => h.elementsById.get(id)!;
  const region = () => el('ride-road-guidance');
  const body = () => el('ride-road-guidance-body');
  const openAt = (index: number) => {
    el('offline-packs-container').findButtons('Open Ride Mode')[index].click();
    assert.equal(h.getWatchCount(), 0, 'Road guidance must not auto-start GPS');
  };

  // 1. Long roadNotes (>600 chars): visible, expandable, full text preserved as safe text, no truncation note
  openAt(0);
  assert.equal(region().hidden, false);
  const longText = body().allText();
  for (const token of ['START-MARKER', 'MID-MARKER', 'END-MARKER', unsafePayload]) {
    assert.ok(longText.includes(token), `Missing token: ${token}`);
  }
  assert.equal(collect(body(), (n) => n.tagName === 'img' || n.tagName === 'script').length, 0);
  const longDetails = collect(body(), (n) => n.tagName === 'details');
  assert.equal(longDetails.length, 1);
  const longSummary = collect(longDetails[0], (n) => n.tagName === 'summary');
  assert.equal(longSummary.length, 1);
  assert.ok(longSummary[0].textContent.trim().length > 0);
  assert.equal(collect(body(), (n) => n.getAttribute('role') === 'note').length, 0);

  // 2. Closing Ride Mode clears and hides road guidance
  el('ride-close-btn').click();
  assert.equal(region().hidden, true);
  assert.equal(body().children.length, 0);

  // 3. Legacy fallback: matches note-/guidance- for this route, deduplicates, ignores public/foreign/other IDs
  openAt(1);
  assert.equal(region().hidden, false);
  const fallbackText = body().allText();
  assert.equal(fallbackText.split('Primary route note.').length - 1, 1);
  assert.equal(fallbackText.split('Unique guidance line.').length - 1, 1);
  for (const ignored of [
    'Foreign note ignored.',
    'Foreign guidance ignored.',
    'Official source ignored.',
    'Community report ignored.',
    'Tech section ignored.',
  ]) {
    assert.equal(fallbackText.includes(ignored), false, `Should ignore: ${ignored}`);
  }

  // 4. Empty/whitespace roadNotes hides guidance and clears previous body
  el('ride-close-btn').click();
  openAt(2);
  assert.equal(region().hidden, true);
  assert.equal(body().children.length, 0);

  // 5. >12,000 chars truncates and renders a warning referencing 12,000
  el('ride-close-btn').click();
  openAt(3);
  assert.equal(region().hidden, false);
  const truncatedText = body().allText();
  assert.ok(truncatedText.includes('KEPT-EDGE'));
  assert.equal(truncatedText.includes('PAST-LIMIT'), false);
  const notes = collect(body(), (n) => n.getAttribute('role') === 'note');
  assert.equal(notes.length, 1);
  assert.ok(notes[0].textContent.includes('12,000'));
  assert.equal(h.getWatchCount(), 0);
});

test('RM-301: Offline content retains packages when the browser refuses deletion', () => {
  const key = 'rocketmoto-offline-pack-v1:' + SAMPLE_PACK.routeId;
  const index = 'rocketmoto-offline-packs-index-v1';
  const h = createOfflineHarness({
    [index]: JSON.stringify([{ routeId: SAMPLE_PACK.routeId }]),
    [key]: JSON.stringify(SAMPLE_PACK),
  }, Date.now(), '#downloads', key);
  const list = h.elementsById.get('offline-packs-container')!;
  list.findButtons('View route')[0].click();
  assert.equal(h.location.href, '/routes/' + SAMPLE_PACK.routeId);
  list.findButtons('Delete')[0].click();
  list.findButtons('Confirm delete')[0].click();
  const error = h.elementsById.get('storage-error')!;
  assert.equal(error.hidden, false);
  assert.match(error.textContent, /Could not complete/);
  h.elementsById.get('clear-all-btn')!.click();
  h.elementsById.get('clear-all-yes')!.click();
  assert.match(error.textContent, /could not be deleted/);
  assert.equal(h.storageMap.has(key), true);
  assert.equal(JSON.parse(h.storageMap.get(index)!)[0].routeId, SAMPLE_PACK.routeId);
  assert.equal(h.swMessages.length, 0);
});

test('RM-301: a known one-way conflict blocks preview and export but still permits deletion', () => {
  for (const hash of ['#downloads', '#ride=' + SAMPLE_PACK.routeId, '']) {
    const key = 'rocketmoto-offline-pack-v1:' + SAMPLE_PACK.routeId;
    const h = createOfflineHarness({
      'rocketmoto-offline-packs-index-v1': JSON.stringify([{ routeId: SAMPLE_PACK.routeId }]),
      [key]: JSON.stringify({ ...SAMPLE_PACK, blockedOneWay: true }),
    }, Date.parse(SAMPLE_PACK.downloadedAt), hash);
    const list = h.elementsById.get('offline-packs-container')!;
    assert.match(list.allText(), /one-way restriction/);
    assert.equal(h.elementsById.get('ride-mode-panel')!.hidden, true);
    assert.equal(list.findButtons('Open Ride Mode').length, 0);
    assert.equal(list.findButtons('Download GPX').length, 0);
    assert.equal(h.getWatchCount(), 0);
    list.findButtons('Delete')[0].click();
    list.findButtons('Confirm delete')[0].click();
    assert.equal(h.storageMap.has(key), false);
  }
});
