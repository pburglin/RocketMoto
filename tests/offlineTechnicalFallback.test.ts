import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { buildOfflineRoutePackage, OFFLINE_PACK_KEY_PREFIX, OFFLINE_PACKS_INDEX_KEY } from '../src/lib/offlinePacks.ts';
import { TECHNICAL_SOURCE_URL } from '../src/lib/technicalFallback.ts';
import type { RouteProvenanceMeta } from '../src/lib/routeConfidence.ts';
import type { RouteItem } from '../src/types.ts';

function makeRoute(overrides: Partial<RouteItem> = {}): RouteItem {
  return {
    id: 'af7a1540-5980-4676-a2be-c293038b7706',
    stageNumber: 1,
    title: 'SR 88 Apache Trail',
    shortTitle: 'SR 88',
    region: 'Arizona',
    subtitle: 'Mountain highway',
    description: 'Scenic highway east of Phoenix.',
    surface: 'paved',
    difficulty: 'Moderate',
    distanceKm: 27.374,
    durationMinutes: 45,
    elevationGainFt: 1200,
    peakElevationFt: 3200,
    heroImage: 'https://example.com/sr88.jpg',
    heroObjectPosition: 'center',
    tags: ['scenic'],
    startPoint: { lat: 33.4484, lng: -111.5001 },
    endPoint: { lat: 33.5484, lng: -111.3001 },
    waypoints: [
      { lat: 33.4484, lng: -111.5001 },
      { lat: 33.4984, lng: -111.4001 },
      { lat: 33.5484, lng: -111.3001 },
    ],
    roadNotes: 'Watch for gravel near pullouts.',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    baseUpvotes: 1,
    baseDownvotes: 0,
    ...overrides,
  };
}

function makeFakeElement(tag = 'div', id = '') {
  const listeners = new Map<string, Array<(evt?: unknown) => void>>();
  const attrs = new Map<string, string>();
  const children: FakeElement[] = [];
  let text = '';
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: '',
    hidden: false,
    disabled: false,
    value: '',
    style: {} as Record<string, string>,
    children,
    get firstChild(): FakeElement | null {
      return children.length > 0 ? children[0] : null;
    },
    get textContent(): string {
      if (children.length === 0) return text;
      return text + children.map((c) => c.textContent).join('');
    },
    set textContent(next: string) {
      children.length = 0;
      text = String(next);
    },
    appendChild(child: FakeElement) {
      children.push(child);
      return child;
    },
    removeChild(child: FakeElement) {
      const idx = children.indexOf(child);
      if (idx >= 0) children.splice(idx, 1);
      return child;
    },
    setAttribute(name: string, val: string) {
      attrs.set(name, String(val));
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    addEventListener(type: string, fn: (evt?: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    dispatch(type: string, evt?: unknown) {
      for (const fn of listeners.get(type) ?? []) {
        fn(evt);
      }
    },
    click() {
      this.dispatch('click');
    },
    scrollIntoView() {},
  };
  return el;
}
type FakeElement = ReturnType<typeof makeFakeElement>;

function findAll(root: FakeElement, predicate: (el: FakeElement) => boolean): FakeElement[] {
  const out: FakeElement[] = [];
  if (predicate(root)) out.push(root);
  for (const child of root.children) {
    out.push(...findAll(child, predicate));
  }
  return out;
}

function loadOfflineHtmlHarness(storageEntries: Record<string, string>, language = 'en-US') {
  const html = readFileSync(resolve(process.cwd(), 'public/offline.html'), 'utf8');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'public/offline.html must contain an inline script');

  const elements = new Map<string, FakeElement>();
  const getEl = (id: string) => {
    let el = elements.get(id);
    if (!el) {
      el = makeFakeElement('div', id);
      elements.set(id, el);
    }
    return el;
  };

  const store = new Map<string, string>(Object.entries(storageEntries));
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      store.set(key, String(val));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };

  const windowListeners = new Map<string, Array<(evt?: unknown) => void>>();
  const context = {
    Date,
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    Boolean,
    RegExp,
    Intl,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    Blob: class {},
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    navigator: { language, languages: [language] },
    document: {
      body: makeFakeElement('body'),
      getElementById: (id: string) => getEl(id),
      createElement: (tag: string) => makeFakeElement(tag),
      createElementNS: (_ns: string, tag: string) => makeFakeElement(tag),
    },
    window: {
      localStorage,
      location: { reload: () => {} },
      addEventListener: (type: string, fn: (evt?: unknown) => void) => {
        const list = windowListeners.get(type) ?? [];
        list.push(fn);
        windowListeners.set(type, list);
      },
    },
  };
  (context as unknown as Record<string, unknown>).globalThis = context;

  vm.runInNewContext(scriptMatch[1], context);
  return { getEl, store, windowListeners };
}

test('buildOfflineRoutePackage stores structured bounds without formatted distance prose or GPX geometry changes', () => {
  const route = makeRoute();
  const basePack = buildOfflineRoutePackage({
    route,
    provenance: {},
    downloadedAt: '2026-12-25T12:00:00.000Z',
  });

  const provenance: RouteProvenanceMeta = {
    sources: [TECHNICAL_SOURCE_URL],
    technicalSourceUrl: TECHNICAL_SOURCE_URL,
    technicalSections: [
      {
        id: 'sr88-linked-tight-curves',
        label: 'SR 88 linked tight curves',
        description: 'Six tight bends follow in quick succession.',
        startKm: 13.4,
        endKm: 14.6,
      } as RouteProvenanceMeta['technicalSections'] extends Array<infer T> | null | undefined ? T : never,
      {
        id: 'sr88-bend-series',
        label: 'SR 88 bend series',
        description: 'Three distinct bends include a turn of roughly 90 degrees.',
        startKm: 16.2,
        endKm: 17.2,
      } as RouteProvenanceMeta['technicalSections'] extends Array<infer T> | null | undefined ? T : never,
    ],
  };

  const pack = buildOfflineRoutePackage({
    route,
    provenance,
    downloadedAt: '2026-12-25T12:00:00.000Z',
  });

  // Existing route note is preserved.
  const routeNote = pack.conditions.find((c) => c.id === `note-${route.id}`);
  assert.ok(routeNote);
  assert.equal(routeNote.details, 'Watch for gravel near pullouts.');
  assert.equal('startKm' in routeNote, false);
  assert.equal('endKm' in routeNote, false);

  const techNotes = pack.conditions.filter((c) => c.id.startsWith(`tech-${route.id}-`));
  assert.equal(techNotes.length, 2);
  assert.equal(techNotes[0].source, 'route_note');
  assert.equal(techNotes[0].startKm, 13.4);
  assert.equal(techNotes[0].endKm, 14.6);
  assert.equal(
    techNotes[0].details,
    'Six tight bends follow in quick succession. · Source: services6.arcgis.com',
  );
  assert.doesNotMatch(techNotes[0].details, /\bEst\.|\bmi\b|\bkm\b/);
  assert.equal(techNotes[1].startKm, 16.2);
  assert.equal(techNotes[1].endKm, 17.2);

  // Only the GPX description gains warnings. Keep structured distances out of the text.
  assert.equal(pack.distanceKm, basePack.distanceKm);
  assert.match(pack.gpxXml, /SR 88 linked tight curves.*SR 88 bend series/);
  assert.doesNotMatch(pack.gpxXml, /13\.4|14\.6|16\.2|17\.2/);
  const withoutDescription = (xml: string) => xml.replace(/<desc>[^<]*<\/desc>/, '');
  assert.equal(withoutDescription(pack.gpxXml), withoutDescription(basePack.gpxXml));
});

test('buildOfflineRoutePackage preserves reversed order and remapped bounds from current start', () => {
  const route = makeRoute();
  const distanceKm = route.distanceKm;
  const reversedSections = [
    {
      id: 'sr88-bend-series',
      label: 'SR 88 bend series',
      description: 'Three distinct bends.',
      startKm: distanceKm - 17.2,
      endKm: distanceKm - 16.2,
    },
    {
      id: 'sr88-linked-tight-curves',
      label: 'SR 88 linked tight curves',
      description: 'Six tight bends.',
      startKm: distanceKm - 14.6,
      endKm: distanceKm - 13.4,
    },
  ];

  const pack = buildOfflineRoutePackage({
    route,
    provenance: {
      sources: [TECHNICAL_SOURCE_URL],
      technicalSourceUrl: TECHNICAL_SOURCE_URL,
      technicalSections: reversedSections as NonNullable<RouteProvenanceMeta['technicalSections']>,
    },
    downloadedAt: '2026-12-25T12:00:00.000Z',
  });

  const techNotes = pack.conditions.filter((c) => c.id.startsWith(`tech-${route.id}-`));
  assert.equal(techNotes.length, 2);
  assert.equal(techNotes[0].label, 'SR 88 bend series');
  assert.ok(Math.abs((techNotes[0].startKm ?? 0) - 10.174) < 1e-6);
  assert.ok(Math.abs((techNotes[0].endKm ?? 0) - 11.174) < 1e-6);
  assert.equal(techNotes[1].label, 'SR 88 linked tight curves');
  assert.ok(Math.abs((techNotes[1].startKm ?? 0) - 12.774) < 1e-6);
  assert.ok(Math.abs((techNotes[1].endKm ?? 0) - 13.974) < 1e-6);
});

test('buildOfflineRoutePackage drops invalid or out-of-range bounds and ignores bounds on external conditions', () => {
  const route = makeRoute({ distanceKm: 20 });
  const badSections = [
    { id: 'nan', label: 'NaN bounds', description: 'Desc.', startKm: Number.NaN, endKm: 2 },
    { id: 'inf', label: 'Inf bounds', description: 'Desc.', startKm: 1, endKm: Number.POSITIVE_INFINITY },
    { id: 'neg', label: 'Negative', description: 'Desc.', startKm: -1, endKm: 2 },
    { id: 'ord', label: 'Inverted', description: 'Desc.', startKm: 5, endKm: 5 },
    { id: 'over', label: 'Too far', description: 'Desc.', startKm: 10, endKm: 20.1 },
    { id: 'half', label: 'Partial', description: 'Desc.', startKm: 2 },
    { id: 'str', label: 'String', description: 'Desc.', startKm: '2', endKm: '4' },
  ];

  const pack = buildOfflineRoutePackage({
    route,
    provenance: {
      sources: [TECHNICAL_SOURCE_URL],
      technicalSourceUrl: TECHNICAL_SOURCE_URL,
      technicalSections: badSections as unknown as NonNullable<RouteProvenanceMeta['technicalSections']>,
    },
    conditions: [
      {
        id: 'ext-1',
        label: 'External report',
        details: 'Debris near turnout.',
        source: 'community',
        reportedAt: '2026-12-25T10:00:00.000Z',
        startKm: 1,
        endKm: 2,
      },
    ],
    downloadedAt: '2026-12-25T12:00:00.000Z',
  });

  const techNotes = pack.conditions.filter((c) => c.id.startsWith(`tech-${route.id}-`));
  assert.equal(techNotes.length, 7);
  for (const note of techNotes) {
    assert.equal('startKm' in note, false, `${note.label} should not retain invalid startKm`);
    assert.equal('endKm' in note, false, `${note.label} should not retain invalid endKm`);
  }

  const ext = pack.conditions.find((c) => c.id === 'ext-1');
  assert.ok(ext);
  assert.equal('startKm' in ext, false);
  assert.equal('endKm' in ext, false);
});

test('public/offline.html validates technical bounds, keeps older packs working, and updates units live via textContent', () => {
  const route = makeRoute({ roadNotes: '' });
  const pack = buildOfflineRoutePackage({
    route,
    provenance: {
      sources: [TECHNICAL_SOURCE_URL],
      technicalSourceUrl: TECHNICAL_SOURCE_URL,
      technicalSections: [
        {
          id: 'sr88-curves',
          label: 'SR 88 linked tight curves',
          description: 'Six tight bends.',
          startKm: 13.4,
          endKm: 14.6,
        } as NonNullable<RouteProvenanceMeta['technicalSections']>[number],
      ],
    },
    conditions: [
      {
        id: 'older-tech',
        label: 'Legacy note',
        details: 'No bounds here.',
        source: 'route_note',
        reportedAt: '2026-12-24T00:00:00.000Z',
      },
      {
        id: `tech-other-route-1`,
        label: 'Wrong route prefix',
        details: 'Should strip bounds.',
        source: 'route_note',
        reportedAt: '2026-12-24T00:00:00.000Z',
        startKm: 1,
        endKm: 2,
      },
      {
        id: `tech-${route.id}-99`,
        label: 'Out of bounds',
        details: 'Should strip bounds.',
        source: 'route_note',
        reportedAt: '2026-12-24T00:00:00.000Z',
        startKm: 1,
        endKm: route.distanceKm + 5,
      },
      {
        id: 'official-1',
        label: 'Official closure',
        details: 'Should strip bounds.',
        source: 'official',
        reportedAt: '2026-12-24T00:00:00.000Z',
        startKm: 1,
        endKm: 2,
      },
    ],
    downloadedAt: '2026-12-25T12:00:00.000Z',
  });

  // Inject bounds onto non-technical items to ensure offline.html sanitizes independently.
  const rawStored = JSON.parse(JSON.stringify(pack));
  const spoofedWrongRoute = rawStored.conditions.find((c: { id: string }) => c.id === 'tech-other-route-1');
  spoofedWrongRoute.startKm = 1;
  spoofedWrongRoute.endKm = 2;
  const spoofedOfficial = rawStored.conditions.find((c: { id: string }) => c.id === 'official-1');
  spoofedOfficial.startKm = 1;
  spoofedOfficial.endKm = 2;
  const spoofedOutOfRange = rawStored.conditions.find((c: { id: string }) => c.id === `tech-${route.id}-99`);
  spoofedOutOfRange.startKm = 1;
  spoofedOutOfRange.endKm = route.distanceKm + 5;

  const indexEntry = [
    {
      routeId: pack.routeId,
      title: pack.title,
      region: pack.region,
      distanceKm: pack.distanceKm,
      durationMinutes: pack.durationMinutes,
      pathStatus: pack.pathStatus,
      downloadedAt: pack.downloadedAt,
      sizeBytes: pack.sizeBytes,
    },
  ];

  const { getEl } = loadOfflineHtmlHarness({
    [OFFLINE_PACKS_INDEX_KEY]: JSON.stringify(indexEntry),
    [`${OFFLINE_PACK_KEY_PREFIX}${pack.routeId}`]: JSON.stringify(rawStored),
    'rocketmoto.distanceUnit.v1': 'mi',
  });

  // Pack card renders first notice in miles.
  const packsContainer = getEl('offline-packs-container');
  assert.match(packsContainer.textContent, /Est\. 8\.3 mi–9\.1 mi from current start\. Six tight bends\./);

  // Open Ride Mode and inspect all rendered condition items.
  const openBtn = findAll(packsContainer, (el) => el.tagName === 'BUTTON' && el.textContent === 'Open Ride Mode')[0];
  assert.ok(openBtn);
  openBtn.click();

  const rideConditions = getEl('ride-conditions-container');
  assert.match(rideConditions.textContent, /Est\. 8\.3 mi–9\.1 mi from current start\. Six tight bends\./);
  assert.match(rideConditions.textContent, /No bounds here\./);
  assert.match(rideConditions.textContent, /Wrong route prefix/);
  assert.match(rideConditions.textContent, /Should strip bounds/);

  const detailItems = findAll(rideConditions, (el) => el.className === 'pack-meta').map((el) => el.textContent);
  assert.equal(detailItems.filter((t) => t.startsWith('Est. ')).length, 1);

  // Switch active distance unit to km and verify live update in both Ride Mode and pack card.
  const unitSelect = getEl('distance-unit-select');
  unitSelect.value = 'km';
  unitSelect.dispatch('change');

  assert.match(rideConditions.textContent, /Est\. 13\.4 km–14\.6 km from current start\. Six tight bends\./);
  assert.match(packsContainer.textContent, /Est\. 13\.4 km–14\.6 km from current start\. Six tight bends\./);
  assert.doesNotMatch(rideConditions.textContent, /8\.3 mi–9\.1 mi/);
});
