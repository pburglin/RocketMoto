import test from 'node:test';
import assert from 'node:assert/strict';
import {
  patchRoutePreferences,
  readRoutePreferences,
  type RoutePreferences,
} from '../src/lib/routePreferences.ts';

function createMemoryStorage(): { storage: Storage; data: Map<string, string> } {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
  return { storage, data };
}

function makeRideKey(userId: string | null, routeId: string, waypointsKey: string): string {
  return JSON.stringify([userId, `${routeId}::${waypointsKey}`]);
}

const DEFAULT_PREFS: RoutePreferences = {
  reversed: false,
  selectedLayers: ['fuel', 'rest'],
  itineraryOnly: false,
  addedIds: [],
  addedLayers: {},
  dismissedIds: [],
  manualRangeKm: null,
};

test('RM-203: returns defaults with fresh copies when storage is empty', () => {
  const { storage } = createMemoryStorage();
  const rideKey = makeRideKey('rider-1', 'route-42', '33.9686,-112.7296|34.2742,-112.7105');

  const first = readRoutePreferences(rideKey, storage);
  assert.deepEqual(first, DEFAULT_PREFS);

  first.selectedLayers.push('viewpoints');
  first.addedIds.push('node-999');
  first.addedLayers['node-999'] = 'fuel';

  const second = readRoutePreferences(rideKey, storage);
  assert.deepEqual(second, DEFAULT_PREFS);
});

test('RM-203: scopes keys by user, route id, and waypoint checksum without raw coordinates', () => {
  const { storage, data } = createMemoryStorage();
  const wpA = '33.9686,-112.7296|34.1604,-112.8520';
  const wpB = '33.9686,-112.7296|34.9999,-111.1111';

  const keyUser1A = makeRideKey('user-1', 'rim-road', wpA);
  const keyUser2A = makeRideKey('user-2', 'rim-road', wpA);
  const keyUser1B = makeRideKey('user-1', 'rim-road', wpB);
  const keyOtherRoute = makeRideKey('user-1', 'mt-lemmon', wpA);

  assert.equal(patchRoutePreferences(keyUser1A, { reversed: true }, storage), true);
  assert.equal(patchRoutePreferences(keyUser2A, { manualRangeKm: 250 }, storage), true);
  assert.equal(patchRoutePreferences(keyUser1B, { itineraryOnly: true }, storage), true);
  assert.equal(patchRoutePreferences(keyOtherRoute, { selectedLayers: ['viewpoints'] }, storage), true);

  assert.equal(data.size, 4);

  for (const [storageKey, storageValue] of data.entries()) {
    assert.ok(storageKey.startsWith('rocketmoto.routePrefs.v1:'));
    assert.equal(storageKey.includes('33.9686'), false);
    assert.equal(storageKey.includes('-112.7296'), false);
    assert.equal(storageKey.includes('34.9999'), false);
    assert.equal(storageValue.includes('33.9686'), false);
    assert.equal(storageValue.includes('-112.7296'), false);
    assert.equal(storageValue.includes('34.9999'), false);
  }

  assert.equal(readRoutePreferences(keyUser1A, storage).reversed, true);
  assert.equal(readRoutePreferences(keyUser2A, storage).reversed, false);
  assert.equal(readRoutePreferences(keyUser2A, storage).manualRangeKm, 250);
  assert.equal(readRoutePreferences(keyUser1B, storage).itineraryOnly, true);
  assert.deepEqual(readRoutePreferences(keyOtherRoute, storage).selectedLayers, ['viewpoints']);
});

test('RM-203: merges patches without clobbering direction or unrelated fields', () => {
  const { storage } = createMemoryStorage();
  const rideKey = makeRideKey('user-1', 'route-7', 'wp-v1');

  assert.equal(
    patchRoutePreferences(
      rideKey,
      {
        reversed: true,
        selectedLayers: ['fuel', 'services'],
        addedIds: ['node-101', 'way-202'],
        addedLayers: { 'node-101': 'fuel', 'way-202': 'services' },
        manualRangeKm: 320,
      },
      storage,
    ),
    true,
  );

  // Partial patch omitting reversed must preserve direction.
  assert.equal(
    patchRoutePreferences(
      rideKey,
      {
        itineraryOnly: true,
        dismissedIds: ['node-303'],
      },
      storage,
    ),
    true,
  );

  // Undefined or wrong-typed reversed in a patch must not clobber existing direction.
  assert.equal(
    patchRoutePreferences(
      rideKey,
      {
        reversed: undefined,
        selectedLayers: [],
      },
      storage,
    ),
    true,
  );

  assert.deepEqual(readRoutePreferences(rideKey, storage), {
    reversed: true,
    selectedLayers: [],
    itineraryOnly: true,
    addedIds: ['node-101', 'way-202'],
    addedLayers: { 'node-101': 'fuel', 'way-202': 'services' },
    dismissedIds: ['node-303'],
    manualRangeKm: 320,
  });

  // Explicit null clears manualRangeKm without touching reversed.
  assert.equal(patchRoutePreferences(rideKey, { manualRangeKm: null }, storage), true);
  assert.equal(readRoutePreferences(rideKey, storage).manualRangeKm, null);
  assert.equal(readRoutePreferences(rideKey, storage).reversed, true);
});

test('RM-203: sanitizes untrusted data including prototype names, unknown layers, duplicates, and invalid range', () => {
  const { storage, data } = createMemoryStorage();
  const rideKey = makeRideKey('user-1', 'route-sanitize', 'wp-1');

  // Seed storage with a hostile/untrusted payload containing __proto__, constructor, prototype,
  // unknown layers, duplicates, invalid range, and stopsWeather fallback IDs.
  patchRoutePreferences(rideKey, { reversed: false }, storage);
  const storedKey = Array.from(data.keys())[0];
  data.set(
    storedKey,
    '{"reversed":true,"selectedLayers":["fuel","unknown","fuel","rest","viewpoints"],"itineraryOnly":"yes","addedIds":["node-101","__proto__","constructor","prototype","","  ","node-101","node-34.1610--112.8510","way-456"],"addedLayers":{"__proto__":"fuel","constructor":"rest","prototype":"services","node-101":"fuel","node-34.1610--112.8510":"services","bad-layer":"camping"},"dismissedIds":["way-9","way-9","__proto__"],"manualRangeKm":-50}',
  );

  const sanitized = readRoutePreferences(rideKey, storage);
  assert.deepEqual(sanitized, {
    reversed: true,
    selectedLayers: ['fuel', 'rest', 'viewpoints'],
    itineraryOnly: false,
    addedIds: ['node-101', 'node-34.1610--112.8510', 'way-456'],
    addedLayers: {
      'node-101': 'fuel',
      'node-34.1610--112.8510': 'services',
    },
    dismissedIds: ['way-9'],
    manualRangeKm: null,
  });

  // Manual range matches planner bounds: 20..1200 km inclusive.
  for (const validRange of [20, 1200]) {
    assert.equal(patchRoutePreferences(rideKey, { manualRangeKm: validRange }, storage), true);
    assert.equal(readRoutePreferences(rideKey, storage).manualRangeKm, validRange);
  }

  for (const invalidRange of [
    0,
    -10,
    19.9,
    1200.1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    999999,
  ]) {
    assert.equal(patchRoutePreferences(rideKey, { manualRangeKm: invalidRange }, storage), true);
    assert.equal(readRoutePreferences(rideKey, storage).manualRangeKm, null);
  }
});

test('RM-203: handles malformed JSON, empty rideKey, and storage denial gracefully', () => {
  const { storage, data } = createMemoryStorage();
  const rideKey = makeRideKey('user-1', 'route-bad-json', 'wp-1');

  patchRoutePreferences(rideKey, { reversed: false }, storage);
  const storedKey = Array.from(data.keys())[0];
  data.set(storedKey, '{not-valid-json');

  assert.deepEqual(readRoutePreferences(rideKey, storage), DEFAULT_PREFS);
  assert.equal(patchRoutePreferences('', { reversed: true }, storage), false);
  assert.deepEqual(readRoutePreferences('', storage), DEFAULT_PREFS);

  const deniedStorage: Storage = {
    get length() {
      throw new Error('SecurityError');
    },
    clear() {
      throw new Error('SecurityError');
    },
    getItem() {
      throw new Error('SecurityError');
    },
    key() {
      throw new Error('SecurityError');
    },
    removeItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };

  assert.deepEqual(readRoutePreferences(rideKey, deniedStorage), DEFAULT_PREFS);
  assert.equal(patchRoutePreferences(rideKey, { reversed: true }, deniedStorage), false);

  // If getItem throws even when setItem is writable, patch must abort without overwriting.
  let setCalls = 0;
  const writeOnlyStorage: Storage = {
    get length() {
      return 0;
    },
    clear() {},
    getItem() {
      throw new Error('SecurityError');
    },
    key() {
      return null;
    },
    removeItem() {},
    setItem() {
      setCalls += 1;
    },
  };

  assert.equal(patchRoutePreferences(rideKey, { reversed: true }, writeOnlyStorage), false);
  assert.equal(setCalls, 0);
});
