import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { formatDistance } from '../src/lib/geo.ts';
import type { DistanceUnit } from '../src/types.ts';

const DISTANCE_UNIT_KEY = 'rocketmoto.distanceUnit.v1';
const INDEX_KEY = 'rocketmoto-offline-packs-index-v1';
const PACK_PREFIX = 'rocketmoto-offline-pack-v1:';
const OFFLINE_HTML = fs.readFileSync(path.resolve(process.cwd(), 'public/offline.html'), 'utf8');

interface FakeElement {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  value: string;
  hidden: boolean;
  disabled: boolean;
  type: string;
  style: Record<string, string>;
  attrs: Record<string, string>;
  children: FakeElement[];
  readonly firstChild: FakeElement | null;
  listeners: Record<string, Array<(evt?: unknown) => void>>;
  appendChild: (child: FakeElement) => FakeElement;
  removeChild: (child: FakeElement) => FakeElement;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  addEventListener: (type: string, fn: (evt?: unknown) => void) => void;
  dispatch: (type: string, evt?: unknown) => void;
}

function makeElement(tagName: string, id = ''): FakeElement {
  const el: FakeElement = {
    tagName,
    id,
    className: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    type: '',
    style: {},
    attrs: {},
    children: [],
    get firstChild() {
      return el.children[0] ?? null;
    },
    listeners: {},
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      return child;
    },
    setAttribute(k, v) {
      el.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(el.attrs, k) ? el.attrs[k] : null;
    },
    addEventListener(type, fn) {
      if (!el.listeners[type]) el.listeners[type] = [];
      el.listeners[type].push(fn);
    },
    dispatch(type, evt) {
      for (const fn of el.listeners[type] ?? []) {
        fn(evt);
      }
    },
  };
  return el;
}

function collectText(el: FakeElement): string {
  if (el.children.length === 0) return el.textContent;
  return [el.textContent, ...el.children.map(collectText)].filter(Boolean).join(' ');
}

function findButtons(el: FakeElement, text: string): FakeElement[] {
  const found: FakeElement[] = [];
  if (el.tagName === 'button' && el.textContent === text) found.push(el);
  for (const child of el.children) {
    found.push(...findButtons(child, text));
  }
  return found;
}

function extractInlineScript(html: string): string {
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, 'offline.html must include an inline script');
  return match[1];
}

function bootOfflinePage(options: {
  language?: string;
  languages?: string[];
  storedUnit?: string;
  packs?: Array<Record<string, unknown>>;
}) {
  const storage = new Map<string, string>();
  if (options.storedUnit !== undefined) {
    storage.set(DISTANCE_UNIT_KEY, options.storedUnit);
  }
  if (options.packs && options.packs.length > 0) {
    storage.set(
      INDEX_KEY,
      JSON.stringify(options.packs.map((p) => ({ routeId: p.routeId }))),
    );
    for (const pack of options.packs) {
      storage.set(PACK_PREFIX + String(pack.routeId), JSON.stringify(pack));
    }
  }

  const elements = new Map<string, FakeElement>();
  const getEl = (id: string) => {
    let el = elements.get(id);
    if (!el) {
      el = makeElement(id === 'distance-unit-select' ? 'select' : 'div', id);
      elements.set(id, el);
    }
    return el;
  };

  const windowListeners: Record<string, Array<(evt?: unknown) => void>> = {};
  const watches: Array<{
    ok: (pos: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void;
    fail: (err: { code: number }) => void;
  }> = [];

  const localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storage.set(k, String(v));
    },
    removeItem: (k: string) => {
      storage.delete(k);
    },
  };

  const windowObj = {
    localStorage,
    location: { reload() {} },
    addEventListener(type: string, fn: (evt?: unknown) => void) {
      if (!windowListeners[type]) windowListeners[type] = [];
      windowListeners[type].push(fn);
    },
    dispatch(type: string, evt?: unknown) {
      for (const fn of windowListeners[type] ?? []) {
        fn(evt);
      }
    },
  };

  const navigatorObj = {
    language: options.language ?? 'en-US',
    languages: options.languages ?? [options.language ?? 'en-US'],
    geolocation: {
      watchPosition(
        ok: (pos: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void,
        fail: (err: { code: number }) => void,
      ) {
        return watches.push({ ok, fail }) - 1;
      },
      clearWatch() {},
    },
  };

  const documentObj = {
    getElementById: (id: string) => getEl(id),
    createElement: (tag: string) => makeElement(tag),
    createElementNS: (_ns: string, tag: string) => makeElement(tag),
  };

  const timers: unknown[] = [];
  runInNewContext(extractInlineScript(OFFLINE_HTML), {
    window: windowObj,
    document: documentObj,
    navigator: navigatorObj,
    localStorage,
    Intl,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    Boolean,
    URL,
    Blob,
    setInterval: () => timers.push(1),
    clearInterval: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  });

  return {
    storage,
    windowObj,
    getEl,
    watches,
    selectUnit(unit: DistanceUnit) {
      const sel = getEl('distance-unit-select');
      sel.value = unit;
      sel.dispatch('change');
    },
  };
}

const SAMPLE_PACK = {
  schemaVersion: 1,
  routeId: 'unit-test-route',
  title: 'Unit Test Ridge',
  region: 'Test County',
  surface: 'paved',
  difficulty: 'Moderate',
  distanceKm: 16.09344, // exactly 10.0 mi
  durationMinutes: 30,
  elevationGainFt: 3281, // ~1,000 m
  peakElevationFt: 6562, // ~2,000 m
  pathStatus: 'verified',
  alignmentChecked: true,
  trackPoints: [
    { lat: 34.0, lng: -112.8 },
    { lat: 34.05, lng: -112.8 },
    { lat: 34.1, lng: -112.8 },
  ],
  waypoints: [
    { lat: 34.0, lng: -112.8 },
    { lat: 34.05, lng: -112.8 },
    { lat: 34.1, lng: -112.8 },
  ],
  stops: [
    {
      id: 'stop-1',
      layer: 'fuel',
      name: 'Ridge Fuel',
      lat: 34.05,
      lng: -112.8,
      distanceAlongKm: 8.04672, // exactly 5.0 mi
      offsetFromRouteKm: 1.609344, // exactly 1.0 mi
      fetchedAt: '2026-12-25T00:00:00Z',
    },
  ],
  conditions: [],
  conditionsStatus: 'loaded',
  downloadedAt: '2026-12-25T00:00:00Z',
  sizeBytes: 1024,
};

test('offline.html uses exact 1.609344 conversion, shared storage key, accessible select, and preserves thresholds', () => {
  assert.ok(OFFLINE_HTML.includes(DISTANCE_UNIT_KEY));
  assert.ok(OFFLINE_HTML.includes('1.609344'));
  assert.equal(OFFLINE_HTML.includes('0.621371'), false);
  assert.equal(OFFLINE_HTML.includes('formatDistancePair'), false);
  assert.ok(OFFLINE_HTML.includes('var OFF_COURSE_METERS = 120;'));
  assert.ok(OFFLINE_HTML.includes('var GPS_WEAK_ACCURACY_METERS = 150;'));
  assert.ok(OFFLINE_HTML.includes('<label class="unit-control" for="distance-unit-select">'));
  assert.ok(OFFLINE_HTML.includes('<select id="distance-unit-select" aria-label="Distance units">'));
  assert.equal(OFFLINE_HTML.includes('innerHTML'), false);
});

test('offline.html defaults to mi for US browser regions, km otherwise, and respects plain stored unit override', () => {
  const us = bootOfflinePage({ language: 'en-US' });
  assert.equal(us.getEl('distance-unit-select').value, 'mi');

  const esUs = bootOfflinePage({ language: 'es-US' });
  assert.equal(esUs.getEl('distance-unit-select').value, 'mi');

  const gb = bootOfflinePage({ language: 'en-GB' });
  assert.equal(gb.getEl('distance-unit-select').value, 'km');

  const fr = bootOfflinePage({ language: 'fr-FR' });
  assert.equal(fr.getEl('distance-unit-select').value, 'km');

  const noRegion = bootOfflinePage({ language: 'en' });
  assert.equal(noRegion.getEl('distance-unit-select').value, 'km');

  const partialBeforeUs = bootOfflinePage({ language: 'en', languages: ['en', 'en-US'] });
  assert.equal(partialBeforeUs.getEl('distance-unit-select').value, 'km');

  const scriptOnly = bootOfflinePage({ language: 'en-Latn' });
  assert.equal(scriptOnly.getEl('distance-unit-select').value, 'km');

  const privateUseUs = bootOfflinePage({ language: 'en-x-us' });
  assert.equal(privateUseUs.getEl('distance-unit-select').value, 'km');

  const overrideKm = bootOfflinePage({ language: 'en-US', storedUnit: 'km' });
  assert.equal(overrideKm.getEl('distance-unit-select').value, 'km');

  const overrideMi = bootOfflinePage({ language: 'en-GB', storedUnit: 'mi' });
  assert.equal(overrideMi.getEl('distance-unit-select').value, 'mi');

  const invalidStored = bootOfflinePage({ language: 'en-GB', storedUnit: '"mi"' });
  assert.equal(invalidStored.getEl('distance-unit-select').value, 'km');
});

test('offline.html renders single consistent unit across packs, elevation, stops, GPS telemetry and cues and rerenders live on change', () => {
  const page = bootOfflinePage({
    language: 'en-US',
    packs: [SAMPLE_PACK],
  });

  // Match formatted distance/elevation units (require whitespace so duration tokens like "30m" do not match meters)
  const metricRegex = /\b\d+(?:,\d{3})*(?:[.,]\d+)?\s+(?:km|m)\b/;
  const imperialRegex = /\b\d+(?:,\d{3})*(?:[.,]\d+)?\s+(?:mi|ft)\b/;

  // Pack list in mi mode
  const packsMiText = collectText(page.getEl('offline-packs-container'));
  assert.ok(packsMiText.includes(formatDistance(SAMPLE_PACK.distanceKm, 'mi', 1)));
  assert.ok(packsMiText.includes(`Gain ${Math.round(SAMPLE_PACK.elevationGainFt).toLocaleString()} ft`));
  assert.ok(packsMiText.includes(`Peak ${Math.round(SAMPLE_PACK.peakElevationFt).toLocaleString()} ft`));
  assert.equal(metricRegex.test(packsMiText), false, `Unexpected metric unit in pack card: ${packsMiText}`);

  // Open Ride Mode
  const openBtns = findButtons(page.getEl('offline-packs-container'), 'Open Ride Mode');
  assert.equal(openBtns.length, 1);
  openBtns[0].dispatch('click');

  const metaMi = page.getEl('ride-route-meta').textContent;
  assert.ok(metaMi.includes(formatDistance(SAMPLE_PACK.distanceKm, 'mi', 1)));
  assert.ok(metaMi.includes(`Gain ${Math.round(SAMPLE_PACK.elevationGainFt).toLocaleString()} ft`));
  assert.ok(metaMi.includes(`Peak ${Math.round(SAMPLE_PACK.peakElevationFt).toLocaleString()} ft`));
  assert.ok(metaMi.includes('30m'));
  assert.equal(metricRegex.test(metaMi), false);

  const stopsMi = collectText(page.getEl('ride-stops-container'));
  assert.ok(stopsMi.includes(`${formatDistance(8.04672, 'mi', 1)} along route`));
  assert.ok(stopsMi.includes(`${formatDistance(1.609344, 'mi', 1)} off track`));
  assert.equal(metricRegex.test(stopsMi), false);

  // Start GPS
  page.getEl('gps-toggle-btn').dispatch('click');
  assert.equal(page.watches.length, 1);

  // Weak accuracy warning (240 m > 150 m safety threshold)
  page.watches[0].ok({
    coords: { latitude: 34.05, longitude: -112.8, accuracy: 240 },
    timestamp: Date.now(),
  });
  assert.equal(page.getEl('ride-status-title').textContent, 'Weak GPS accuracy');
  assert.ok(page.getEl('ride-status-detail').textContent.includes('±787 ft'));
  assert.equal(page.getEl('metric-accuracy').textContent, '±787 ft');
  assert.equal(metricRegex.test(page.getEl('ride-status-detail').textContent), false);

  // Near off-course (~460 m east of track -> ft)
  page.watches[0].ok({
    coords: { latitude: 34.05, longitude: -112.795, accuracy: 10 },
    timestamp: Date.now(),
  });
  assert.match(page.getEl('ride-status-title').textContent, /^OFF COURSE · \d+ ft from track$/);
  assert.match(page.getEl('metric-cross-track').textContent, /^\d+ ft$/);
  assert.match(page.getEl('metric-next-wp').textContent, /^\d+\.\d mi$/);
  assert.match(page.getEl('metric-accuracy').textContent, /^±\d+ ft$/);

  // Switch live to km -> persists plain 'km' and immediately rerenders everything
  page.selectUnit('km');
  assert.equal(page.storage.get(DISTANCE_UNIT_KEY), 'km');
  assert.equal(page.getEl('distance-unit-select').value, 'km');

  const expectedGainM = Math.round(SAMPLE_PACK.elevationGainFt * 0.3048).toLocaleString();
  const expectedPeakM = Math.round(SAMPLE_PACK.peakElevationFt * 0.3048).toLocaleString();

  const packsKmText = collectText(page.getEl('offline-packs-container'));
  assert.ok(packsKmText.includes(formatDistance(SAMPLE_PACK.distanceKm, 'km', 1)));
  assert.ok(packsKmText.includes(`Gain ${expectedGainM} m`));
  assert.ok(packsKmText.includes(`Peak ${expectedPeakM} m`));
  assert.equal(imperialRegex.test(packsKmText), false, `Unexpected imperial unit in pack card: ${packsKmText}`);

  const metaKm = page.getEl('ride-route-meta').textContent;
  assert.ok(metaKm.includes(formatDistance(SAMPLE_PACK.distanceKm, 'km', 1)));
  assert.ok(metaKm.includes(`Gain ${expectedGainM} m`));
  assert.ok(metaKm.includes(`Peak ${expectedPeakM} m`));
  assert.ok(metaKm.includes('30m'));
  assert.equal(imperialRegex.test(metaKm), false);

  const stopsKm = collectText(page.getEl('ride-stops-container'));
  assert.ok(stopsKm.includes(`${formatDistance(8.04672, 'km', 1)} along route`));
  assert.ok(stopsKm.includes(`${formatDistance(1.609344, 'km', 1)} off track`));
  assert.equal(imperialRegex.test(stopsKm), false);

  assert.match(page.getEl('ride-status-title').textContent, /^OFF COURSE · \d+ m from track$/);
  assert.match(page.getEl('metric-cross-track').textContent, /^\d+ m$/);
  assert.match(page.getEl('metric-next-wp').textContent, /^\d+\.\d km$/);
  assert.equal(page.getEl('metric-accuracy').textContent, '±10 m');

  // Far off-course (>1 mi / >1 km) uses major unit in both modes
  page.watches[0].ok({
    coords: { latitude: 34.05, longitude: -112.75, accuracy: 8 },
    timestamp: Date.now(),
  });
  assert.match(page.getEl('metric-cross-track').textContent, /^\d+\.\d{2} km$/);
  assert.match(page.getEl('ride-status-title').textContent, /^OFF COURSE · \d+\.\d{2} km from track$/);

  // Storage sync event from another tab switches back to mi
  page.storage.set(DISTANCE_UNIT_KEY, 'mi');
  page.windowObj.dispatch('storage', { key: DISTANCE_UNIT_KEY });
  assert.equal(page.getEl('distance-unit-select').value, 'mi');
  assert.match(page.getEl('metric-cross-track').textContent, /^\d+\.\d{2} mi$/);
  assert.match(page.getEl('ride-status-title').textContent, /^OFF COURSE · \d+\.\d{2} mi from track$/);

  // On-course fix uses single mi/ft unit
  page.watches[0].ok({
    coords: { latitude: 34.05, longitude: -112.8, accuracy: 5 },
    timestamp: Date.now(),
  });
  assert.match(page.getEl('ride-status-title').textContent, /^On course · \d+ ft from track$/);
  assert.equal(metricRegex.test(page.getEl('ride-status-title').textContent), false);
});

test('switching units never starts GPS, clears stale state, or hides safety warnings', () => {
  const warningPack = {
    ...SAMPLE_PACK,
    trackWarning: 'Waypoint mismatch. Unverified track for comparison only. Do not navigate.',
  };
  const page = bootOfflinePage({
    language: 'en-US',
    storedUnit: 'km',
    packs: [warningPack],
  });

  // Switching units before opening Ride Mode or starting GPS must never start GPS
  page.selectUnit('mi');
  assert.equal(page.watches.length, 0);

  const openBtns = findButtons(page.getEl('offline-packs-container'), 'Open Ride Mode');
  assert.equal(openBtns.length, 1);
  openBtns[0].dispatch('click');
  assert.equal(page.watches.length, 0);

  // Switching units while Ride Mode is open with GPS off must not start GPS or hide warnings
  page.selectUnit('km');
  assert.equal(page.watches.length, 0);
  assert.equal(page.getEl('ride-status-title').textContent, 'GPS is off (opt-in)');
  assert.ok(collectText(page.getEl('ride-route-badges')).includes(warningPack.trackWarning));

  // Start GPS and produce a weak-accuracy warning
  page.getEl('gps-toggle-btn').dispatch('click');
  assert.equal(page.watches.length, 1);
  page.watches[0].ok({
    coords: { latitude: 34.05, longitude: -112.8, accuracy: 151 },
    timestamp: Date.now(),
  });
  assert.equal(page.getEl('ride-status-title').textContent, 'Weak GPS accuracy');
  assert.equal(page.getEl('metric-accuracy').textContent, '±151 m');

  page.selectUnit('mi');
  assert.equal(page.watches.length, 1);
  assert.equal(page.getEl('ride-status-title').textContent, 'Weak GPS accuracy');
  assert.equal(page.getEl('metric-accuracy').textContent, '±495 ft');
  assert.ok(page.getEl('ride-status-detail').textContent.includes('±495 ft'));
  assert.ok(collectText(page.getEl('ride-route-badges')).includes(warningPack.trackWarning));

  // Stop and restart GPS so the stale fix is delivered to a fresh watch
  // (monotonic protection on the active watch ignores older timestamps)
  page.getEl('gps-toggle-btn').dispatch('click');
  assert.equal(page.getEl('ride-status-title').textContent, 'GPS is off (opt-in)');
  page.getEl('gps-toggle-btn').dispatch('click');
  assert.equal(page.watches.length, 2);

  // Stale fix warning stays active and retains converted accuracy when switching units
  page.watches[1].ok({
    coords: { latitude: 34.05, longitude: -112.795, accuracy: 8 },
    timestamp: Date.now() - 45_000,
  });
  assert.match(page.getEl('ride-status-title').textContent, /stale/);
  assert.equal(page.getEl('metric-accuracy').textContent, '±26 ft');

  page.selectUnit('km');
  assert.equal(page.watches.length, 2);
  assert.match(page.getEl('ride-status-title').textContent, /stale/);
  assert.equal(page.getEl('metric-accuracy').textContent, '±8 m');
  assert.equal(page.getEl('metric-cross-track').textContent, '—');

  // GPS error alert persists when switching units
  const expectedTimeoutError = 'GPS timed out waiting for a fix. Move to clearer sky view and tap Retry GPS.';
  page.watches[1].fail({ code: 3 });
  assert.equal(page.getEl('ride-status-title').textContent, 'GPS signal lost');
  assert.equal(page.getEl('ride-status-detail').textContent, expectedTimeoutError);
  assert.equal(page.getEl('ride-status-banner').getAttribute('role'), 'alert');

  page.selectUnit('mi');
  assert.equal(page.watches.length, 2);
  assert.equal(page.getEl('ride-status-title').textContent, 'GPS signal lost');
  assert.equal(page.getEl('ride-status-detail').textContent, expectedTimeoutError);
  assert.equal(page.getEl('ride-status-banner').getAttribute('role'), 'alert');
  assert.ok(collectText(page.getEl('ride-route-badges')).includes(warningPack.trackWarning));
});

test('RM-301: offline.html renders trusted international terrainSource in pack and Ride Mode metadata, preserves legacy/USGS, bounds length, and renders plain text', () => {
  const worldLabel = 'Mapzen Terrain Tiles · estimate · Produced using Copernicus data and information funded by the European Union - EU-DEM layers';
  const overlongLabel = `Mapzen Terrain Tiles · estimate · ${'E'.repeat(400)}`;
  const htmlLikeLabel = 'Mapzen Terrain Tiles · estimate · <img src=x onerror=alert(1)>';

  const cases = [
    {
      name: 'international terrainSource',
      pack: { ...SAMPLE_PACK, routeId: 't-world', terrainEstimate: true, terrainSource: worldLabel },
      expected: worldLabel,
      forbidden: ['Mapzen / USGS', 'USGS 3DEP'],
    },
    {
      name: 'legacy fallback without terrainSource',
      pack: { ...SAMPLE_PACK, routeId: 't-legacy', terrainEstimate: true },
      expected: 'Terrain estimates (Mapzen / USGS)',
      forbidden: ['USGS 3DEP', 'estimate ·'],
    },
    {
      name: 'direct USGS wins over terrainSource',
      pack: { ...SAMPLE_PACK, routeId: 't-usgs', terrainEstimate: true, directUsgsTerrain: true, terrainSource: worldLabel },
      expected: 'Terrain estimates (USGS 3DEP)',
      forbidden: ['Mapzen / USGS', 'EU-DEM'],
    },
    {
      name: 'untrusted prefix falls back to legacy',
      pack: { ...SAMPLE_PACK, routeId: 't-untrusted', terrainEstimate: true, terrainSource: 'Custom Terrain Label' },
      expected: 'Terrain estimates (Mapzen / USGS)',
      forbidden: ['Custom Terrain Label'],
    },
    {
      name: 'overlong terrainSource bounded to 360 chars',
      pack: { ...SAMPLE_PACK, routeId: 't-overlong', terrainEstimate: true, terrainSource: overlongLabel },
      expected: overlongLabel.slice(0, 360),
      forbidden: ['E'.repeat(328)],
    },
    {
      name: 'HTML-like terrainSource rendered as plain text',
      pack: { ...SAMPLE_PACK, routeId: 't-html', terrainEstimate: true, terrainSource: htmlLikeLabel },
      expected: htmlLikeLabel,
      forbidden: ['Mapzen / USGS'],
    },
  ];

  for (const tc of cases) {
    const page = bootOfflinePage({ language: 'en-US', packs: [tc.pack] });
    const packText = collectText(page.getEl('offline-packs-container'));
    assert.ok(packText.includes(tc.expected), `${tc.name}: missing expected text in pack card`);
    for (const bad of tc.forbidden) {
      assert.equal(packText.includes(bad), false, `${tc.name}: unexpected text "${bad}" in pack card`);
    }

    const openBtns = findButtons(page.getEl('offline-packs-container'), 'Open Ride Mode');
    assert.equal(openBtns.length, 1, `${tc.name}: expected Open Ride Mode button`);
    openBtns[0].dispatch('click');

    const rideMeta = page.getEl('ride-route-meta');
    assert.ok(rideMeta.textContent.includes(tc.expected), `${tc.name}: missing expected text in Ride Mode meta`);
    assert.equal(rideMeta.children.length, 0, `${tc.name}: Ride Mode meta must remain plain text with no HTML children`);
    for (const bad of tc.forbidden) {
      assert.equal(rideMeta.textContent.includes(bad), false, `${tc.name}: unexpected text "${bad}" in Ride Mode meta`);
    }
  }
});
