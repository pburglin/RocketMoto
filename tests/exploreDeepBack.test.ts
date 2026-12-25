import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alignExplorePageOffset,
  EXPLORE_SCROLL_KEY_PREFIX,
  getExploreScrollKey,
  isDeepExploreSnapshot,
  loadExploreScrollSnapshot,
  MAX_CARD_OFFSET_PX,
  MAX_RESTORED_EXPLORE_ITEMS,
  planDeepExploreWindow,
  prependUniqueExploreItems,
  restoreDeepExploreSlice,
  saveExploreScrollSnapshot,
} from '../src/lib/exploreScroll.ts';
import type { StorageLike } from '../src/lib/explorePreferences.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

interface FakeItem {
  id: string;
  index: number;
}

function makeCatalog(count: number): FakeItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `route-${index + 1}`,
    index,
  }));
}

function makeFakeFetcher(catalog: FakeItem[], pageSize = 20) {
  const calls: Array<{ offset: number; includeMapPins: boolean }> = [];
  const fetchPage = async (offset: number, includeMapPins: boolean) => {
    calls.push({ offset, includeMapPins });
    const items = catalog.slice(offset, offset + pageSize);
    return {
      items,
      total: catalog.length,
      hasMore: offset + items.length < catalog.length,
      includeMapPins,
    };
  };
  return { calls, fetchPage };
}

test('alignExplorePageOffset aligns indices to page boundaries', () => {
  assert.equal(alignExplorePageOffset(-5, 20), 0);
  assert.equal(alignExplorePageOffset(0, 20), 0);
  assert.equal(alignExplorePageOffset(199, 20), 180);
  assert.equal(alignExplorePageOffset(200, 20), 200);
  assert.equal(alignExplorePageOffset(225, 20), 220);
  assert.equal(alignExplorePageOffset(239, 20), 220);
  assert.equal(alignExplorePageOffset(240, 20), 240);
});

test('planDeepExploreWindow returns previous page and bounds maxRequests to 3', () => {
  const deep = planDeepExploreWindow(225, 20);
  assert.deepEqual(deep, {
    anchorOffset: 220,
    prevOffset: 200,
    maxRequests: 3,
  });

  const boundary = planDeepExploreWindow(200, 20);
  assert.deepEqual(boundary, {
    anchorOffset: 200,
    prevOffset: 180,
    maxRequests: 3,
  });

  const shallow = planDeepExploreWindow(0, 20);
  assert.deepEqual(shallow, {
    anchorOffset: 0,
    prevOffset: null,
    maxRequests: 2,
  });
});

test('deep snapshot preserves cap at 200, stores only scoped numeric metadata + route id', () => {
  const storage = createMemoryStorage();

  saveExploreScrollSnapshot(
    'rider-42',
    {
      filterKey: 'filter:default',
      scrollY: 1450.4,
      listScrollTop: 980.6,
      loadedCount: 240,
      selectedRouteId: 'route-226',
      selectedLinkIndex: 0,
      anchorOffset: 225,
      cardViewportY: -18.4,
      cardListOffset: 142.7,
      // Attempt to sneak extra payload fields (stripped by allow-list)
      ...({ gps: { lat: 33.4, lng: -112.1 }, track: [[33.4, -112.1]] } as Record<string, unknown>),
    },
    storage,
  );

  const key = getExploreScrollKey('rider-42');
  assert.equal(key, `${EXPLORE_SCROLL_KEY_PREFIX}user:rider-42`);
  const raw = storage.store.get(key);
  assert.ok(raw);
  const parsedRaw = JSON.parse(raw) as Record<string, unknown>;
  assert.equal('gps' in parsedRaw, false);
  assert.equal('track' in parsedRaw, false);
  assert.equal(parsedRaw.loadedCount, MAX_RESTORED_EXPLORE_ITEMS);
  assert.equal(parsedRaw.anchorOffset, 220);
  assert.equal(parsedRaw.cardViewportY, -18);
  assert.equal(parsedRaw.cardListOffset, 143);

  const loaded = loadExploreScrollSnapshot('rider-42', storage);
  assert.ok(loaded);
  assert.equal(isDeepExploreSnapshot(loaded), true);
  assert.deepEqual(loaded, {
    filterKey: 'filter:default',
    scrollY: 1450,
    listScrollTop: 981,
    loadedCount: MAX_RESTORED_EXPLORE_ITEMS,
    selectedRouteId: 'route-226',
    selectedLinkIndex: 0,
    anchorOffset: 220,
    cardViewportY: -18,
    cardListOffset: 143,
  });

  // Account isolation: guest and another user see nothing.
  assert.equal(loadExploreScrollSnapshot(null, storage), null);
  assert.equal(loadExploreScrollSnapshot('rider-99', storage), null);
});

test('shallow snapshot omits deep fields and keeps existing behavior', () => {
  const storage = createMemoryStorage();
  saveExploreScrollSnapshot(
    null,
    {
      filterKey: 'filter:shallow',
      scrollY: 420,
      listScrollTop: 310,
      loadedCount: 60,
      selectedRouteId: 'route-18',
      selectedLinkIndex: 1,
      anchorOffset: 180,
      cardViewportY: 120,
      cardListOffset: 90,
    },
    storage,
  );

  const loaded = loadExploreScrollSnapshot(null, storage);
  assert.ok(loaded);
  assert.equal(isDeepExploreSnapshot(loaded), false);
  assert.equal('anchorOffset' in loaded, false);
  assert.equal('cardViewportY' in loaded, false);
  assert.equal('cardListOffset' in loaded, false);
  assert.equal(loaded.loadedCount, 60);
});

test('out-of-range viewport offsets and invalid anchorOffset are dropped', () => {
  const storage = createMemoryStorage();
  saveExploreScrollSnapshot(
    'rider-1',
    {
      filterKey: 'filter:a',
      scrollY: 100,
      loadedCount: 200,
      anchorOffset: 220,
      cardViewportY: MAX_CARD_OFFSET_PX + 1,
      cardListOffset: Number.NaN,
    },
    storage,
  );
  const loaded = loadExploreScrollSnapshot('rider-1', storage);
  assert.ok(loaded);
  assert.equal(loaded.anchorOffset, 220);
  assert.equal('cardViewportY' in loaded, false);
  assert.equal('cardListOffset' in loaded, false);
});

test('restoreDeepExploreSlice fetches target, prev, and next (max 3 requests) for card 226', async () => {
  const catalog = makeCatalog(359);
  const { calls, fetchPage } = makeFakeFetcher(catalog, 20);

  const result = await restoreDeepExploreSlice(
    220,
    fetchPage,
    (item) => item.id,
    { pageSize: 20 },
  );

  assert.equal(result.aborted, false);
  assert.equal(result.fellBackToStart, false);
  assert.equal(result.requestCount, 3);
  assert.deepEqual(calls, [
    { offset: 220, includeMapPins: true },
    { offset: 200, includeMapPins: false },
    { offset: 240, includeMapPins: false },
  ]);
  assert.equal(result.baseOffset, 200);
  assert.equal(result.nextOffset, 260);
  assert.equal(result.hasMore, true);
  assert.equal(result.total, 359);
  assert.equal(result.items.length, 60);
  assert.equal(result.items[0].id, 'route-201');
  assert.ok(result.items.some((item) => item.id === 'route-226'));
  assert.equal(result.items[59].id, 'route-260');
  assert.equal(new Set(result.items.map((item) => item.id)).size, 60);
});

test('restoreDeepExploreSlice skips next page when target is the last page (2 requests)', async () => {
  const catalog = makeCatalog(230);
  const { calls, fetchPage } = makeFakeFetcher(catalog, 20);

  const result = await restoreDeepExploreSlice(
    220,
    fetchPage,
    (item) => item.id,
    { pageSize: 20 },
  );

  assert.equal(result.requestCount, 2);
  assert.deepEqual(calls, [
    { offset: 220, includeMapPins: true },
    { offset: 200, includeMapPins: false },
  ]);
  assert.equal(result.baseOffset, 200);
  assert.equal(result.nextOffset, 230);
  assert.equal(result.hasMore, false);
  assert.equal(result.items.length, 30);
  assert.equal(result.items[0].id, 'route-201');
  assert.equal(result.items[29].id, 'route-230');
});

test('restoreDeepExploreSlice falls back to page 0 when catalog shrank past anchor', async () => {
  const catalog = makeCatalog(45);
  const { calls, fetchPage } = makeFakeFetcher(catalog, 20);

  const result = await restoreDeepExploreSlice(
    220,
    fetchPage,
    (item) => item.id,
    { pageSize: 20 },
  );

  assert.equal(result.fellBackToStart, true);
  assert.equal(result.requestCount, 2);
  assert.deepEqual(calls, [
    { offset: 220, includeMapPins: true },
    { offset: 0, includeMapPins: true },
  ]);
  assert.equal(result.baseOffset, 0);
  assert.equal(result.nextOffset, 20);
  assert.equal(result.hasMore, true);
  assert.equal(result.items.length, 20);
});

test('restoreDeepExploreSlice aborts cleanly when shouldContinue turns false', async () => {
  const catalog = makeCatalog(359);
  const { calls, fetchPage } = makeFakeFetcher(catalog, 20);
  let active = true;

  const result = await restoreDeepExploreSlice(
    220,
    async (offset, includePins) => {
      const page = await fetchPage(offset, includePins);
      active = false;
      return page;
    },
    (item) => item.id,
    { pageSize: 20, shouldContinue: () => active },
  );

  assert.equal(result.aborted, true);
  assert.equal(result.requestCount, 1);
  assert.equal(calls.length, 1);
});

test('restoreDeepExploreSlice deduplicates overlapping page results without changing order', async () => {
  const result = await restoreDeepExploreSlice(
    220,
    async (offset) => {
      if (offset === 220) {
        return {
          items: [
            { id: 'route-220', index: 219 },
            { id: 'route-221', index: 220 },
          ],
          total: 260,
          hasMore: true,
        };
      }
      if (offset === 200) {
        return {
          items: [
            { id: 'route-219', index: 218 },
            { id: 'route-220', index: 219 },
          ],
          total: 260,
          hasMore: true,
        };
      }
      return {
        items: [
          { id: 'route-221', index: 220 },
          { id: 'route-222', index: 221 },
        ],
        total: 260,
        hasMore: false,
      };
    },
    (item) => item.id,
    { pageSize: 20 },
  );

  assert.deepEqual(
    result.items.map((item) => item.id),
    ['route-219', 'route-220', 'route-221', 'route-222'],
  );
});

test('prependUniqueExploreItems prepends earlier rows without duplicates', () => {
  const existing: FakeItem[] = [
    { id: 'route-201', index: 200 },
    { id: 'route-202', index: 201 },
  ];
  const incoming: FakeItem[] = [
    { id: 'route-199', index: 198 },
    { id: 'route-200', index: 199 },
    { id: 'route-201', index: 200 },
  ];
  const merged = prependUniqueExploreItems(existing, incoming, (item) => item.id);
  assert.deepEqual(
    merged.map((item) => item.id),
    ['route-199', 'route-200', 'route-201', 'route-202'],
  );
});
