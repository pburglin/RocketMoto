import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatBoundsParam } from '../src/lib/exploreMap.ts';
import { saveExploreScrollSnapshot, loadExploreScrollSnapshot } from '../src/lib/exploreScroll.ts';
import {
  clearExplorePrefs,
  defaultExplorePrefs,
  exploreMapForPersistence,
  exploreScrollFilterKey,
  EXPLORE_ALLOWED_TAGS,
  EXPLORE_PREFS_VERSION,
  getExplorePrefsKey,
  isExploreSyncedHistoryState,
  loadExplorePrefs,
  resolveInitialExplorePrefs,
  saveExplorePrefs,
  validateExplorePrefs,
  type StorageLike,
} from '../src/lib/explorePreferences.ts';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

test('persists all explicit Explore criteria and manual origin coords+label per rider/guest', () => {
  const storage = createMemoryStorage();
  saveExplorePrefs(
    'rider-1',
    {
      query: 'lemmon',
      tags: ['mountain', 'curves', 'forest'],
      surface: 'paved',
      maxFromUser: '60',
      maxRouteLength: '85',
      sortBy: 'popularity',
      hideCompleted: true,
      origin: { mode: 'manual', label: 'Tucson, AZ', coords: { lat: 32.2226, lng: -110.9747 } },
    },
    storage,
  );

  const loaded = loadExplorePrefs('rider-1', storage);
  assert.ok(loaded);
  assert.equal(loaded.version, EXPLORE_PREFS_VERSION);
  assert.equal(loaded.query, 'lemmon');
  assert.deepEqual(loaded.tags, ['curves', 'forest', 'mountain']);
  assert.equal(loaded.surface, 'paved');
  assert.equal(loaded.maxFromUser, '60');
  assert.equal(loaded.maxRouteLength, '85');
  assert.equal(loaded.sortBy, 'popularity');
  assert.equal(loaded.hideCompleted, true);
  assert.deepEqual(loaded.origin, {
    mode: 'manual',
    label: 'Tucson, AZ',
    coords: { lat: 32.2226, lng: -110.9747 },
  });

  // Strict user isolation: rider-2 and guest cannot see rider-1 prefs
  assert.equal(loadExplorePrefs('rider-2', storage), null);
  assert.equal(loadExplorePrefs(null, storage), null);
  assert.notEqual(getExplorePrefsKey('rider-1'), getExplorePrefsKey('rider-2'));
  assert.notEqual(getExplorePrefsKey('rider-1'), getExplorePrefsKey(null));
});

test('Near me mode never persists exact GPS coordinates, and extra route data is stripped', () => {
  const storage = createMemoryStorage();
  const dirty = {
    version: EXPLORE_PREFS_VERSION,
    query: 'desert',
    tags: ['desert', 'invalid-tag'],
    surface: 'mixed',
    maxFromUser: '40',
    maxRouteLength: '90',
    sortBy: 'distance',
    hideCompleted: false,
    origin: { mode: 'near_me', coords: { lat: 33.8334, lng: -111.9507 }, label: 'Current GPS location' },
    routes: [{ id: 'should-not-be-saved' }],
  };

  const validated = validateExplorePrefs(dirty);
  assert.ok(validated);
  assert.deepEqual(validated.origin, { mode: 'near_me' });
  assert.deepEqual(validated.tags, ['desert']);
  assert.equal('routes' in validated, false);

  saveExplorePrefs(null, validated, storage);
  const raw = storage.data.get(getExplorePrefsKey(null)) ?? '';
  assert.doesNotMatch(raw, /33\.8334/);
  assert.doesNotMatch(raw, /should-not-be-saved/);
});

test('guards malformed data, wrong version, invalid coords, and unavailable storage', () => {
  const storage = createMemoryStorage();
  const key = getExplorePrefsKey('u1');

  storage.setItem(key, '{bad json');
  assert.equal(loadExplorePrefs('u1', storage), null);

  storage.setItem(key, JSON.stringify({ version: 99, query: 'old' }));
  assert.equal(loadExplorePrefs('u1', storage), null);

  const badOrigin = validateExplorePrefs({
    version: EXPLORE_PREFS_VERSION,
    origin: { mode: 'manual', label: 'Bad', coords: { lat: 120, lng: -111 } },
  });
  assert.equal(badOrigin?.origin, null);

  const throwingStorage: StorageLike = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('blocked'); },
  };
  assert.equal(loadExplorePrefs('u1', throwingStorage), null);
  assert.doesNotThrow(() => saveExplorePrefs('u1', badOrigin!, throwingStorage));
  assert.doesNotThrow(() => clearExplorePrefs('u1', throwingStorage));
});

test('clearExplorePrefs clears only the targeted user scope', () => {
  const storage = createMemoryStorage();
  saveExplorePrefs('rider-a', {
    query: 'sedona',
    tags: ['scenic'],
    surface: 'paved',
    maxFromUser: '',
    maxRouteLength: '',
    sortBy: 'distance',
    hideCompleted: false,
    origin: { mode: 'manual', label: 'Tucson, AZ', coords: { lat: 32.2226, lng: -110.9747 } },
  }, storage);
  saveExplorePrefs('rider-b', {
    query: 'jerome',
    tags: ['curves'],
    surface: 'all',
    maxFromUser: '',
    maxRouteLength: '',
    sortBy: 'newest',
    hideCompleted: false,
    origin: null,
  }, storage);

  clearExplorePrefs('rider-a', storage);
  assert.equal(loadExplorePrefs('rider-a', storage), null);
  assert.equal(loadExplorePrefs('rider-b', storage)?.query, 'jerome');
});

test('resolveInitialExplorePrefs merges only present URL keys and ignores obsolete exploreSynced history on Back', () => {
  const persisted = {
    version: EXPLORE_PREFS_VERSION as const,
    query: 'old query',
    tags: ['curves', 'mountain'] as ('curves' | 'mountain')[],
    surface: 'paved' as const,
    maxFromUser: '75',
    maxRouteLength: '100',
    sortBy: 'popularity' as const,
    hideCompleted: true,
    origin: { mode: 'manual' as const, label: 'Tucson, AZ', coords: { lat: 32.2226, lng: -110.9747 } },
  };

  // Explicit incoming URL (?q=jerome) merges ONLY query, preserving all other saved fields + origin
  const merged = resolveInitialExplorePrefs(new URLSearchParams('q=jerome'), persisted, {
    historyState: null,
    activeUserId: 'rider-a',
  });
  assert.equal(merged.query, 'jerome');
  assert.deepEqual(merged.tags, ['curves', 'mountain']);
  assert.equal(merged.surface, 'paved');
  assert.equal(merged.maxFromUser, '75');
  assert.equal(merged.maxRouteLength, '100');
  assert.equal(merged.sortBy, 'popularity');
  assert.equal(merged.hideCompleted, true);
  assert.deepEqual(merged.origin, persisted.origin);

  // Explicit Back to an app-generated Explore history entry after clearing filters MUST NOT resurrect obsolete URL
  assert.equal(isExploreSyncedHistoryState({ exploreSynced: true, userId: 'rider-a' }), true);
  const backAfterClear = resolveInitialExplorePrefs(
    new URLSearchParams('q=stale&tag=dirt&surface=gravel'),
    null,
    { historyState: { exploreSynced: true, userId: 'rider-a' }, activeUserId: 'rider-a' },
  );
  assert.equal(backAfterClear.query, '');
  assert.deepEqual(backAfterClear.tags, []);
  assert.equal(backAfterClear.surface, 'all');
  assert.equal(backAfterClear.origin, null);

  // Explicit Back to an older Explore history entry when newer preferences exist keeps newer preferences
  const backWithNewer = resolveInitialExplorePrefs(
    new URLSearchParams('q=stale&tag=dirt'),
    persisted,
    { historyState: { exploreSynced: true, userId: 'rider-a' }, activeUserId: 'rider-a' },
  );
  assert.equal(backWithNewer.query, 'old query');
  assert.deepEqual(backWithNewer.tags, ['curves', 'mountain']);
  assert.deepEqual(backWithNewer.origin, persisted.origin);
});

test('EXPLORE_ALLOWED_TAGS covers every RouteTag in types.ts and SearchResults enforces safe persistence wiring', () => {
  const typesSrc = readFileSync('src/types.ts', 'utf8');
  const tagBlock = typesSrc.match(/export type RouteTag =([\s\S]*?);/)?.[1] ?? '';
  const typeTags = Array.from(tagBlock.matchAll(/'([a-z]+)'/g)).map((m) => m[1]).sort();
  assert.deepEqual([...EXPLORE_ALLOWED_TAGS].sort(), typeTags);

  const searchSrc = readFileSync('src/pages/SearchResults.tsx', 'utf8');
  assert.match(searchSrc, /<SearchResultsInner\s+key=\{riderKey\}/);
  assert.match(searchSrc, /shouldPersistRef\.current/);
  assert.match(searchSrc, /originLookupTokenRef\.current/);
  assert.match(searchSrc, /exploreSynced: true, userId: activeUserId/);
  assert.match(searchSrc, /clearExplorePrefs\(activeUserId\)/);
  assert.match(searchSrc, /mode: 'near_me'/);
  assert.match(searchSrc, /silent: true/);
});

test('Explore keeps GPS-centered zoom and area search in memory only for automatic GPS and manual Near me', () => {
  const coords = { lat: 32.221742, lng: -110.974663 };
  const center = { lat: coords.lat + 0.00076, lng: coords.lng };
  const bounds = { south: 32.2117, west: -110.9847, north: 32.2317, east: -110.9647 };
  const filters = { q: 'mountain', originLat: coords.lat, originLng: coords.lng, bounds: formatBoundsParam(bounds) };
  for (const source of ['gps', 'manual'] as const) {
    const storage = createMemoryStorage();
    const location = { source, coords, label: 'Current GPS location' };
    const persisted = exploreMapForPersistence(location, center, bounds);
    assert.equal(persisted.mapCenter, null);
    assert.equal(persisted.bounds, null);
    saveExplorePrefs('rider', {
      ...defaultExplorePrefs(), mapCenter: persisted.mapCenter, bounds: persisted.bounds, mapZoom: 17,
      origin: source === 'manual' ? { mode: 'manual', label: location.label, coords } : { mode: 'near_me' },
    }, storage);
    const saved = loadExplorePrefs('rider', storage)!;
    assert.deepEqual(saved.origin, { mode: 'near_me' });
    assert.equal(saved.mapZoom, 17);
    assert.equal(saved.mapCenter, null);
    assert.equal(saved.bounds, null);
    const filterKey = exploreScrollFilterKey(filters, persisted);
    saveExploreScrollSnapshot('rider', { filterKey, scrollY: 455, loadedCount: 60 }, storage);
    assert.equal(loadExploreScrollSnapshot('rider', storage)?.filterKey, filterKey);
    assert.notEqual(filterKey, exploreScrollFilterKey({ ...filters, bounds: '' }, persisted));
    assert.doesNotMatch([...storage.data.values()].join(''), /32\.22|110\.97|32\.2117|110\.9847/);
    assert.equal(filters.originLat, 32.221742);
    assert.equal(filters.bounds, '32.2117,-110.9847,32.2317,-110.9647');
  }
});

test('GPS redaction preserves distant pans, shared bounds and explicit city origins independently', () => {
  const coords = { lat: 32, lng: -111 };
  const gps = { source: 'gps' as const, label: 'Current GPS location', coords };
  const distant = { lat: 32.01, lng: -111 };
  const distantArea = { south: 34, west: -113, north: 35, east: -112 };
  const nearArea = { south: 31.99, west: -111.01, north: 32.01, east: -110.99 };
  const pan = exploreMapForPersistence(gps, distant, nearArea);
  assert.equal(pan.mapCenter, distant);
  assert.equal(pan.bounds, null);
  const shared = exploreMapForPersistence(gps, { lat: 32.008, lng: -111 }, distantArea);
  assert.equal(shared.mapCenter, null);
  assert.equal(shared.bounds, distantArea);
  const filters = { originLat: 32, originLng: -111, bounds: formatBoundsParam(distantArea) };
  assert.equal(JSON.parse(exploreScrollFilterKey(filters, shared)).bounds, filters.bounds);
  const city = exploreMapForPersistence({ source: 'manual', label: 'Tucson', coords }, coords, nearArea);
  assert.equal(city.mapCenter, coords);
  assert.equal(city.bounds, nearArea);
  assert.equal(exploreScrollFilterKey(filters, city), JSON.stringify(filters));
  const marked = new WeakSet([coords, nearArea]);
  const cleared = exploreMapForPersistence(null, coords, nearArea, marked);
  assert.equal(cleared.mapCenter, null);
  assert.equal(cleared.bounds, null);
});

test('GPS area matching handles wrapped longitude and Leaflet projected latitude at low zoom', () => {
  const gps = { source: 'gps' as const, label: 'Current GPS location', coords: { lat: 60, lng: 180 } };
  const latAt = (delta: number) => Math.atan(Math.sinh(Math.asinh(Math.tan(Math.PI / 3)) + delta)) * 180 / Math.PI;
  const bounds = { south: latAt(-0.1), west: 175, north: latAt(0.1), east: -175 };
  assert.ok(Math.abs((bounds.north + bounds.south) / 2 - 60) > 0.1);
  const saved = exploreMapForPersistence(gps, { lat: 60, lng: -179.999 }, bounds);
  assert.equal(saved.bounds, null);
  assert.equal(saved.mapCenter, null);
});
