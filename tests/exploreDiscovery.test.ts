import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  dedupeExploreEntries,
  EXPLORE_MAX_MAP_PINS,
  EXPLORE_PAGE_SIZE,
  fetchExploreBoundedPage,
  isMissingRpcError,
  mapExploreRpcRow,
  paginateExploreMemory,
  type ExploreFilters,
  type ExploreRouteEntry,
} from '../src/lib/explore.ts';
import {
  boundsEqual,
  computeMapClusters,
  formatBoundsParam,
  isPointInBounds,
  isValidBounds,
  parseBoundsParam,
  shouldShowSearchArea,
  type ExploreBounds,
} from '../src/lib/exploreMap.ts';
import {
  defaultExplorePrefs,
  loadExplorePrefs,
  resolveInitialExplorePrefs,
  saveExplorePrefs,
  type StorageLike,
} from '../src/lib/explorePreferences.ts';
import {
  loadExploreScrollSnapshot,
  saveExploreScrollSnapshot,
} from '../src/lib/exploreScroll.ts';
import { loadRouteById, loadRoutesByIds } from '../src/lib/repository.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function makeRouteEntry(
  idx: number,
  lat: number,
  lng: number,
  overrides?: Partial<{
    id: string;
    title: string;
    region: string;
    surface: 'paved' | 'mixed' | 'gravel' | 'unknown';
    tags: string[];
    distanceKm: number;
    score: number;
    isCompleted: boolean;
    distanceFromUserKm: number | null;
  }>,
): ExploreRouteEntry {
  const id = overrides?.id ?? `route-${String(idx).padStart(5, '0')}`;
  const score = overrides?.score ?? (idx % 40);
  return {
    route: {
      id,
      stageNumber: String((idx % 99) + 1).padStart(2, '0'),
      title: overrides?.title ?? `Stage ${idx}`,
      shortTitle: overrides?.title ?? `Stage ${idx}`,
      subtitle: 'Desert canyon ride',
      region: overrides?.region ?? 'Arizona',
      description: 'Bounded discovery test route',
      roadNotes: '',
      surface: overrides?.surface ?? (idx % 3 === 0 ? 'gravel' : idx % 3 === 1 ? 'mixed' : 'paved'),
      difficulty: 'Moderate',
      elevationGainFt: 1200,
      peakElevationFt: 5200,
      distanceKm: overrides?.distanceKm ?? 25 + (idx % 90),
      durationMinutes: 60,
      waypoints: [
        { lat, lng },
        { lat: lat + 0.05, lng: lng + 0.05 },
      ],
      startPoint: { lat, lng },
      endPoint: { lat: lat + 0.05, lng: lng + 0.05 },
      heroImage: '/yarnell.webp',
      heroObjectPosition: '75% 60%',
      tags: (overrides?.tags ?? (idx % 2 === 0 ? ['curves', 'desert'] : ['scenic', 'mountain'])) as ExploreRouteEntry['route']['tags'],
      createdBy: 'rider-1',
      createdAt: new Date(Date.UTC(2025, 0, 1) + idx * 60_000).toISOString(),
      baseUpvotes: Math.max(score, 0),
      baseDownvotes: 0,
    },
    stats: {
      upvotes: Math.max(score, 0),
      downvotes: 0,
      score,
      userVote: 0,
      bookmarkCount: 0,
      isBookmarked: false,
      completionCount: overrides?.isCompleted ? 1 : 0,
      isCompleted: Boolean(overrides?.isCompleted),
      distanceFromUserKm: overrides?.distanceFromUserKm ?? (idx % 200),
    },
  };
}

const baseFilters: ExploreFilters = {
  query: '',
  tags: [],
  surface: 'all',
  maxFromUser: '',
  maxRouteLength: '',
  sortBy: 'distance',
  hideCompleted: false,
  distanceUnit: 'mi',
  signedIn: true,
};

const TUCSON_BOUNDS: ExploreBounds = {
  south: 31.95,
  west: -111.35,
  north: 32.55,
  east: -110.55,
};

test('10,000-route simulation bounds first page payload, pins, duplicates, and cluster counts', () => {
  // Deterministic 10k dataset with 600 routes inside Tucson bounds and 9,400 elsewhere.
  const catalog: ExploreRouteEntry[] = [];
  for (let i = 0; i < 10_000; i += 1) {
    if (i < 600) {
      const lat = 32.0 + ((i % 30) / 30) * 0.45;
      const lng = -111.25 + (Math.floor(i / 30) / 20) * 0.6;
      catalog.push(makeRouteEntry(i, lat, lng, {
        title: `Tucson Ride ${i}`,
        region: 'Tucson',
        surface: i % 2 === 0 ? 'paved' : 'gravel',
      }));
    } else {
      const lat = 33.1 + ((i % 100) / 100) * 3.0;
      const lng = -114.5 + (Math.floor((i - 600) / 100) / 94) * 5.0;
      catalog.push(makeRouteEntry(i, lat, lng, {
        region: 'Northern AZ',
      }));
    }
  }

  // First bounded page inside Tucson (600 matches)
  const page1 = paginateExploreMemory(catalog, baseFilters, 0, EXPLORE_PAGE_SIZE, {
    bounds: TUCSON_BOUNDS,
    includeMapPins: true,
    maxPins: EXPLORE_MAX_MAP_PINS,
  });

  assert.equal(page1.items.length, 20);
  assert.equal(page1.total, 600);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.pins?.length, EXPLORE_MAX_MAP_PINS);
  assert.equal(page1.pinsTruncated, true);
  assert.equal(page1.source, 'memory');

  // Verify dramatic payload reduction compared to full 10k catalog
  const page1Bytes = Buffer.byteLength(JSON.stringify(page1), 'utf8');
  const fullCatalogBytes = Buffer.byteLength(JSON.stringify(catalog), 'utf8');
  assert.ok(page1Bytes < fullCatalogBytes * 0.02, `expected bounded payload (${page1Bytes}) < 2% of 10k catalog (${fullCatalogBytes})`);

  // Subsequent page omits pins and never duplicates IDs
  const page2 = paginateExploreMemory(catalog, baseFilters, 20, EXPLORE_PAGE_SIZE, {
    bounds: TUCSON_BOUNDS,
    includeMapPins: false,
  });
  const page3 = paginateExploreMemory(catalog, baseFilters, 40, EXPLORE_PAGE_SIZE, {
    bounds: TUCSON_BOUNDS,
    includeMapPins: false,
  });
  assert.equal(page2.pins, undefined);
  assert.equal(page3.pins, undefined);

  const merged = dedupeExploreEntries(dedupeExploreEntries(page1.items, page2.items), page3.items);
  assert.equal(merged.length, 60);
  assert.equal(new Set(merged.map((e) => e.route.id)).size, 60);
  for (const entry of merged) {
    assert.equal(isPointInBounds(entry.route.startPoint.lat, entry.route.startPoint.lng, TUCSON_BOUNDS), true);
  }

  // Deterministic clustering performance and zoom separation on all 10k pins
  const allPins = catalog.map((e) => ({
    id: e.route.id,
    title: e.route.title,
    lat: e.route.startPoint.lat,
    lng: e.route.startPoint.lng,
    surface: e.route.surface,
    distanceKm: e.route.distanceKm,
    score: e.stats.score,
    distanceFromUserKm: e.stats.distanceFromUserKm,
    isCompleted: e.stats.isCompleted,
    isBookmarked: e.stats.isBookmarked,
  }));

  const startMs = Date.now();
  const z6 = computeMapClusters(allPins, 6);
  const z10 = computeMapClusters(allPins, 10);
  const z14 = computeMapClusters(allPins, 14);
  const elapsedMs = Date.now() - startMs;

  assert.ok(elapsedMs < 1500, `clustering 10k pins across 3 zoom levels took ${elapsedMs}ms`);
  assert.ok(z6.length < z10.length, 'zoom 6 should merge more pins than zoom 10');
  assert.ok(z10.length < z14.length, 'zoom 10 should merge more pins than zoom 14');
  assert.equal(z6.reduce((sum, c) => sum + c.count, 0), 10_000);
  assert.equal(z10.reduce((sum, c) => sum + c.count, 0), 10_000);
  assert.equal(z14.reduce((sum, c) => sum + c.count, 0), 10_000);
});

test('bounds helpers validate, serialize, detect Search-this-area, and handle antimeridian', () => {
  assert.equal(isValidBounds(TUCSON_BOUNDS), true);
  assert.equal(isValidBounds({ south: 40, west: -112, north: 30, east: -110 }), false);
  assert.equal(isValidBounds({ south: 32, west: -112, north: 33, east: -112 }), false);

  const param = formatBoundsParam(TUCSON_BOUNDS);
  assert.equal(param, '31.9500,-111.3500,32.5500,-110.5500');
  assert.equal(boundsEqual(parseBoundsParam(param), TUCSON_BOUNDS, 1e-4), true);
  assert.equal(parseBoundsParam('bad,input'), null);

  // Antimeridian crossing box (west > east)
  const dateline: ExploreBounds = { south: -20, west: 170, north: 20, east: -170 };
  assert.equal(isValidBounds(dateline), true);
  assert.equal(isPointInBounds(0, 175, dateline), true);
  assert.equal(isPointInBounds(0, -175, dateline), true);
  assert.equal(isPointInBounds(0, 0, dateline), false);

  assert.equal(shouldShowSearchArea(TUCSON_BOUNDS, TUCSON_BOUNDS), false);
  assert.equal(shouldShowSearchArea({ ...TUCSON_BOUNDS, east: -110.2 }, TUCSON_BOUNDS), true);
  assert.equal(shouldShowSearchArea(TUCSON_BOUNDS, null), true);
});

test('fetchExploreBoundedPage supports primary RPC, legacy RPC fallback, bounded table fallback, and propagates auth errors', async () => {
  // Stage 1: primary spatial RPC succeeds
  let rpcName = '';
  let rpcArgs: Record<string, unknown> = {};
  const stage1Client = {
    rpc(name: string, args: Record<string, unknown>) {
      rpcName = name;
      rpcArgs = args;
      return Promise.resolve({
        data: {
          items: [
            {
              id: 'r-tucson-1',
              stage_number: 1,
              title: 'Catalina Highway',
              description: 'Mount Lemmon climb',
              start_point: { type: 'Point', coordinates: [-110.74, 32.30] },
              end_point: { type: 'Point', coordinates: [-110.76, 32.44] },
              distance: 43,
              duration: '01:05:00',
              created_by: 'u1',
              created_at: '2025-01-12T08:00:00Z',
              upvotes: 18,
              downvotes: 1,
              route_tags: [{ tag: 'curves' }],
              details: { surface: 'paved', roadCache: { polyline: 'strip-me' } },
              distance_from_user_km: 14,
              is_completed: false,
              is_bookmarked: true,
              user_vote: 1,
            },
          ],
          total: 1,
          limit: 20,
          offset: 0,
          hasMore: false,
          pins: [
            {
              id: 'r-tucson-1',
              title: 'Catalina Highway',
              lat: 32.30,
              lng: -110.74,
              surface: 'paved',
              distance_km: 43,
              score: 17,
              distance_from_user_km: 14,
              is_completed: false,
              is_bookmarked: true,
            },
          ],
          pinsTruncated: false,
        },
        error: null,
      });
    },
  };

  const s1 = await fetchExploreBoundedPage(stage1Client as never, {
    filters: { ...baseFilters, query: 'Catalina' },
    origin: { lat: 32.2226, lng: -110.9747 },
    bounds: TUCSON_BOUNDS,
    offset: 0,
    limit: 20,
    includeMapPins: true,
  });

  assert.equal(rpcName, 'explore_routes_in_bounds');
  assert.equal(rpcArgs.p_south, TUCSON_BOUNDS.south);
  assert.equal(rpcArgs.p_west, TUCSON_BOUNDS.west);
  assert.equal(rpcArgs.p_north, TUCSON_BOUNDS.north);
  assert.equal(rpcArgs.p_east, TUCSON_BOUNDS.east);
  assert.equal(rpcArgs.p_include_map_pins, true);
  assert.equal(s1.source, 'rpc_bounds');
  assert.equal(s1.pins?.length, 1);
  assert.equal(s1.items[0].route.roadCache, undefined);

  // Stage 2: new RPC missing -> falls back to legacy explore_routes_page
  const calls: string[] = [];
  const stage2Client = {
    rpc(name: string) {
      calls.push(name);
      if (name === 'explore_routes_in_bounds') {
        return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'function not found' } });
      }
      return Promise.resolve({
        data: {
          items: [
            {
              id: 'r-in',
              title: 'Tucson In',
              description: '',
              start_point: { type: 'Point', coordinates: [-110.9, 32.25] },
              end_point: { type: 'Point', coordinates: [-110.8, 32.35] },
              distance: 30,
              duration: '00:45:00',
              created_by: 'u1',
              created_at: '2025-01-02T00:00:00Z',
              upvotes: 5,
              downvotes: 0,
              route_tags: [],
              details: { surface: 'paved' },
            },
            {
              id: 'r-out',
              title: 'Flagstaff Out',
              description: '',
              start_point: { type: 'Point', coordinates: [-111.65, 35.19] },
              end_point: { type: 'Point', coordinates: [-111.75, 35.25] },
              distance: 30,
              duration: '00:45:00',
              created_by: 'u1',
              created_at: '2025-01-01T00:00:00Z',
              upvotes: 5,
              downvotes: 0,
              route_tags: [],
              details: { surface: 'paved' },
            },
          ],
          total: 2,
          limit: 50,
          offset: 0,
          hasMore: false,
        },
        error: null,
      });
    },
  };

  const s2 = await fetchExploreBoundedPage(stage2Client as never, {
    filters: baseFilters,
    origin: null,
    bounds: TUCSON_BOUNDS,
    offset: 0,
    limit: 20,
    includeMapPins: true,
  });

  assert.deepEqual(calls, ['explore_routes_in_bounds', 'explore_routes_page']);
  assert.equal(s2.source, 'rpc_page');
  assert.deepEqual(s2.items.map((x) => x.route.id), ['r-in']);
  assert.ok(s2.notice && s2.notice.length > 0);

  // Stage 3: both RPCs missing -> bounded table query survives missing route_stages
  let rangeEnd = -1;
  const stage3Client = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: '42883', message: 'does not exist' } });
    },
    from(table: string) {
      if (table === 'route_stages') {
        return {
          select() { return this; },
          in() { return Promise.resolve({ data: null, error: { code: '42P01', message: 'missing table' } }); },
        };
      }
      return {
        select() { return this; },
        order() { return this; },
        range(_start: number, end: number) {
          rangeEnd = end;
          return Promise.resolve({
            data: [
              {
                id: 'legacy-1',
                title: 'Legacy Canyon',
                description: 'Old schema route',
                start_point: { type: 'Point', coordinates: [-110.95, 32.22] },
                end_point: { type: 'Point', coordinates: [-110.85, 32.32] },
                distance: 22,
                duration: '00:35:00',
                created_by: 'u1',
                created_at: '2025-01-01T00:00:00Z',
                upvotes: 3,
                downvotes: 0,
                route_tags: [],
              },
            ],
            count: 1,
            error: null,
          });
        },
      };
    },
  };

  const s3 = await fetchExploreBoundedPage(stage3Client as never, {
    filters: baseFilters,
    origin: null,
    bounds: TUCSON_BOUNDS,
    offset: 0,
    limit: 20,
    includeMapPins: true,
  });

  assert.equal(s3.source, 'legacy_table');
  assert.equal(rangeEnd, 249);
  assert.deepEqual(s3.items.map((x) => x.route.id), ['legacy-1']);
  assert.ok(s3.notice?.includes('legacy fallback'));

  // Stage 1 returns stable stage_number independent of sort/page_rank on page 2+
  const page2Row = mapExploreRpcRow(
    {
      id: 'r-stable-7',
      stage_number: 7,
      page_rank: 21,
      title: 'Stable Number Route',
      description: 'Checks global stage_number vs page_rank',
      start_point: { type: 'Point', coordinates: [-110.74, 32.30] },
      end_point: { type: 'Point', coordinates: [-110.76, 32.44] },
      distance: 43,
      duration: '01:05:00',
      created_by: 'u1',
      created_at: '2025-01-12T08:00:00Z',
      upvotes: 18,
      downvotes: 1,
      route_tags: [{ tag: 'curves' }],
      details: { surface: 'paved' },
    },
    20,
  );
  assert.equal(page2Row.route.stageNumber, '07');

  // Non-missing error must propagate
  assert.equal(isMissingRpcError({ code: '42501', message: 'permission denied' }), false);
  const authErrorClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: '42501', message: 'permission denied' } });
    },
  };
  await assert.rejects(
    () => fetchExploreBoundedPage(authErrorClient as never, { filters: baseFilters, origin: null, offset: 0 }),
    /permission denied/,
  );

  // Stage 3 must propagate non-missing route_stages auth errors
  const stage3AuthClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: '42883', message: 'does not exist' } });
    },
    from(table: string) {
      if (table === 'route_stages') {
        return {
          select() { return this; },
          in() { return Promise.resolve({ data: null, error: { code: '42501', message: 'stages denied' } }); },
        };
      }
      return {
        select() { return this; },
        order() { return this; },
        range() {
          return Promise.resolve({
            data: [{ id: 'legacy-1', title: 'Legacy Canyon', description: '', start_point: { type: 'Point', coordinates: [-110.95, 32.22] }, end_point: { type: 'Point', coordinates: [-110.85, 32.32] }, distance: 22, duration: '00:35:00', created_by: 'u1', created_at: '2025-01-01T00:00:00Z', upvotes: 1, downvotes: 0, route_tags: [] }],
            count: 1,
            error: null,
          });
        },
      };
    },
  };
  await assert.rejects(
    () => fetchExploreBoundedPage(stage3AuthClient as never, { filters: baseFilters, origin: null, offset: 0 }),
    /stages denied/,
  );
});

test('repository loadRouteById and loadRoutesByIds stay bounded and handle missing route_stages', async () => {
  const chunkSizes: number[] = [];
  const fakeClient = {
    from(table: string) {
      if (table === 'route_stages') {
        return {
          select() { return this; },
          eq() { return this; },
          in() { return Promise.resolve({ data: null, error: { code: '42P01', message: 'missing' } }); },
          maybeSingle() {
            return Promise.resolve({
              data: { details: { region: 'Tucson', roadCache: { polyline: 'strip-me' } } },
              error: null,
            });
          },
        };
      }
      return {
        select() { return this; },
        eq() { return this; },
        in(_col: string, ids: string[]) {
          chunkSizes.push(ids.length);
          return Promise.resolve({
            data: ids.slice(0, 1).map((id) => ({
              id,
              title: `Route ${id}`,
              description: '',
              start_point: { type: 'Point', coordinates: [-110.9, 32.2] },
              end_point: { type: 'Point', coordinates: [-110.8, 32.3] },
              distance: 20,
              duration: '00:30:00',
              created_by: 'u1',
              created_at: '2025-01-01T00:00:00Z',
              upvotes: 1,
              downvotes: 0,
              route_tags: [],
            })),
            error: null,
          });
        },
        maybeSingle() {
          return Promise.resolve({
            data: {
              id: 'single-1',
              title: 'Mt Lemmon',
              description: '',
              start_point: { type: 'Point', coordinates: [-110.74, 32.3] },
              end_point: { type: 'Point', coordinates: [-110.76, 32.44] },
              distance: 44,
              duration: '01:00:00',
              created_by: 'u1',
              created_at: '2025-01-01T00:00:00Z',
              upvotes: 9,
              downvotes: 0,
              route_tags: [{ tag: 'mountain' }],
            },
            error: null,
          });
        },
      };
    },
  };

  const single = await loadRouteById(fakeClient as never, 'single-1');
  assert.ok(single);
  assert.equal(single.id, 'single-1');
  assert.equal(single.roadCache, undefined);

  const manyIds = Array.from({ length: 240 }, (_, i) => `id-${i}`);
  const batch = await loadRoutesByIds(fakeClient as never, manyIds);
  // Capped at 200 ids split across 4 chunks of 50
  assert.deepEqual(chunkSizes, [50, 50, 50, 50]);
  assert.equal(batch.length, 4);

  // Non-missing route_stages auth errors must propagate instead of being swallowed
  const deniedClient = {
    from(table: string) {
      if (table === 'route_stages') {
        return {
          select() { return this; },
          eq() { return this; },
          in() { return Promise.resolve({ data: null, error: { code: '42501', message: 'stages forbidden' } }); },
          maybeSingle() { return Promise.resolve({ data: null, error: { code: '42501', message: 'stages forbidden' } }); },
        };
      }
      return {
        select() { return this; },
        eq() { return this; },
        in(_col: string, ids: string[]) {
          return Promise.resolve({
            data: ids.map((id) => ({ id, title: id, description: '', start_point: { type: 'Point', coordinates: [-110.9, 32.2] }, end_point: { type: 'Point', coordinates: [-110.8, 32.3] }, distance: 20, duration: '00:30:00', created_by: 'u1', created_at: '2025-01-01T00:00:00Z', upvotes: 1, downvotes: 0, route_tags: [] })),
            error: null,
          });
        },
        maybeSingle() {
          return Promise.resolve({
            data: { id: 'single-1', title: 'Mt Lemmon', description: '', start_point: { type: 'Point', coordinates: [-110.74, 32.3] }, end_point: { type: 'Point', coordinates: [-110.76, 32.44] }, distance: 44, duration: '01:00:00', created_by: 'u1', created_at: '2025-01-01T00:00:00Z', upvotes: 9, downvotes: 0, route_tags: [] },
            error: null,
          });
        },
      };
    },
  };
  await assert.rejects(() => loadRouteById(deniedClient as never, 'single-1'), /stages forbidden/);
  await assert.rejects(() => loadRoutesByIds(deniedClient as never, ['single-1']), /stages forbidden/);
});

test('Back navigation preserves Tucson filters, bounds, map position, and selected route with strict account isolation', () => {
  const local = makeMemoryStorage();
  const session = makeMemoryStorage();

  // User A configures Tucson filters + map area + position + view mode
  saveExplorePrefs('user-a', {
    ...defaultExplorePrefs(),
    query: 'Tucson',
    tags: ['curves', 'mountain'],
    surface: 'paved',
    maxFromUser: '60',
    bounds: TUCSON_BOUNDS,
    mapCenter: { lat: 32.2226, lng: -110.9747 },
    mapZoom: 10,
    viewMode: 'split',
    origin: { mode: 'manual', label: 'Tucson, AZ', coords: { lat: 32.2226, lng: -110.9747 } },
  }, local);

  saveExploreScrollSnapshot('user-a', {
    filterKey: 'tucson-key',
    scrollY: 740,
    loadedCount: 40,
    selectedRouteId: 'tucson-route-7',
  }, session);

  // Returning via Back (exploreSynced: true) preserves Tucson even if URL is empty/stale
  const restoredA = resolveInitialExplorePrefs(
    new URLSearchParams('q=stale'),
    loadExplorePrefs('user-a', local),
    { historyState: { exploreSynced: true, userId: 'user-a' }, activeUserId: 'user-a' },
  );
  assert.equal(restoredA.query, 'Tucson');
  assert.deepEqual(restoredA.tags, ['curves', 'mountain']);
  assert.equal(restoredA.surface, 'paved');
  assert.equal(restoredA.maxFromUser, '60');
  assert.deepEqual(restoredA.bounds, TUCSON_BOUNDS);
  assert.deepEqual(restoredA.mapCenter, { lat: 32.2226, lng: -110.9747 });
  assert.equal(restoredA.mapZoom, 10);
  assert.equal(restoredA.origin?.mode, 'manual');

  const scrollA = loadExploreScrollSnapshot('user-a', session);
  assert.equal(scrollA?.scrollY, 740);
  assert.equal(scrollA?.loadedCount, 40);
  assert.equal(scrollA?.selectedRouteId, 'tucson-route-7');
  assert.equal(scrollA?.listScrollTop, undefined);
  assert.equal(scrollA?.sheetSnap, undefined);
  assert.equal(scrollA?.selectedLinkIndex, undefined);

  // Desktop 1366 and mobile 390 nested list scroll + sheetSnap + exact link index snapshots round-trip cleanly
  saveExploreScrollSnapshot('user-a', {
    filterKey: 'tucson-key',
    scrollY: 1252,
    listScrollTop: 10454,
    sheetSnap: 'half',
    loadedCount: 40,
    selectedRouteId: 'tucson-route-26',
    selectedLinkIndex: 2,
  }, session);
  const mobileScrollA = loadExploreScrollSnapshot('user-a', session);
  assert.deepEqual(mobileScrollA, {
    filterKey: 'tucson-key',
    scrollY: 1252,
    listScrollTop: 10454,
    sheetSnap: 'half',
    loadedCount: 40,
    selectedRouteId: 'tucson-route-26',
    selectedLinkIndex: 2,
  });

  // Invalid optional scroll fields are stripped safely without dropping the snapshot
  saveExploreScrollSnapshot('user-a', {
    filterKey: 'tucson-key',
    scrollY: 4270,
    listScrollTop: -50,
    sheetSnap: 'invalid' as never,
    loadedCount: 40,
    selectedRouteId: 'tucson-route-26',
    selectedLinkIndex: 99,
  }, session);
  const sanitizedDesktopA = loadExploreScrollSnapshot('user-a', session);
  assert.deepEqual(sanitizedDesktopA, {
    filterKey: 'tucson-key',
    scrollY: 4270,
    loadedCount: 40,
    selectedRouteId: 'tucson-route-26',
  });

  // Account switch to User B or Guest never sees User A's Tucson filters or scroll snapshot
  assert.equal(loadExplorePrefs('user-b', local), null);
  assert.equal(loadExplorePrefs(null, local), null);
  assert.equal(loadExploreScrollSnapshot('user-b', session), null);

  // Near me mode never stores exact GPS coords
  saveExplorePrefs('user-b', {
    ...defaultExplorePrefs(),
    origin: { mode: 'near_me', coords: { lat: 33.44, lng: -112.07 } } as never,
  }, local);
  const loadedB = loadExplorePrefs('user-b', local);
  assert.deepEqual(loadedB?.origin, { mode: 'near_me' });

  // Cold direct URL with bbox & view=list works without map tiles
  const fromUrl = resolveInitialExplorePrefs(
    new URLSearchParams(`q=Tucson&surface=paved&bbox=${formatBoundsParam(TUCSON_BOUNDS)}&view=list`),
    null,
  );
  assert.equal(fromUrl.query, 'Tucson');
  assert.equal(fromUrl.surface, 'paved');
  assert.deepEqual(fromUrl.bounds, TUCSON_BOUNDS);
  assert.equal(fromUrl.viewMode, 'list');
});

test('migration, rollback, and Explore map discovery wiring satisfy RM-102/RM-103 invariants', () => {
  const migration = readFileSync('supabase/migrations/20261224000200_explore_bounds_and_clusters.sql', 'utf8');
  assert.match(migration, /create or replace function public\.explore_routes_in_bounds/i);
  assert.match(migration, /security invoker/i);
  assert.doesNotMatch(migration, /security definer/i);
  assert.match(migration, /using gist \(start_point\)/i);
  assert.match(migration, /created_at desc nulls last, id asc/i);
  assert.match(migration, /to_regclass\('public\.routes_start_point_gist_idx'\) is null/i);
  assert.match(migration, /owned_by:20261224000200_explore_bounds_and_clusters/);
  assert.match(migration, /st_makeenvelope/i);
  assert.match(migration, /st_dwithin/i);
  const migrationSql = migration.replace(/--.*$/gm, '');
  const detailsExcludeMatch = migrationSql.match(
    /coalesce\(rs\.details,\s*'\{\}'::jsonb\)\s*-\s*array\[([\s\S]*?)\]\s+as\s+details/i,
  );
  assert.ok(detailsExcludeMatch, 'Expected rs.details exclusion array in explore_routes_in_bounds');
  const excludedEntries = detailsExcludeMatch[1].split(',').map((entry) => entry.trim());
  assert.deepEqual(excludedEntries, [
    "'roadCache'",
    "'roadGeometry'",
    "'preservedTrack'",
    "'elevationProfile'",
    "'trackPoints'",
    "'gpx'",
    "'gpxXml'",
    "'gpxData'",
    "'rawGpx'",
  ]);
  assert.match(migration, /v_crosses_dateline/i);
  assert.match(migration, /'pinsTruncated'/);
  // Prevent double-offset page_rank and preserve stable global route numbers
  assert.doesNotMatch(migration, /v_offset\s*\+\s*row_number\(\)/i);
  assert.match(migration, /global_ranks as \(/i);
  assert.match(migration, /'stage_number',\s*e\.global_rank/i);
  assert.match(migration, /'page_rank',\s*e\.page_rank/i);

  const rollback = readFileSync('supabase/rollbacks/20261224000200_explore_bounds_and_clusters.rollback.sql', 'utf8');
  const rollbackSql = rollback.replace(/--.*$/gm, '');
  assert.match(rollbackSql, /drop function if exists public\.explore_routes_in_bounds/i);
  assert.match(rollbackSql, /obj_description\(to_regclass\('public\.' \|\| v_idx\), 'pg_class'\) = v_owner/i);
  assert.match(rollbackSql, /owned_by:20261224000200_explore_bounds_and_clusters/);
  // Never unconditionally drop preexisting indexes by name
  assert.doesNotMatch(rollbackSql, /^\s*drop index if exists public\./im);
  assert.doesNotMatch(rollbackSql, /explore_routes_page/i);

  const exploreMap = readFileSync('src/components/ExploreMap.tsx', 'utf8');
  assert.match(exploreMap, /computeMapClusters/);
  assert.match(exploreMap, /Search this area/);
  assert.match(exploreMap, /tileerror/);
  assert.match(exploreMap, /Retry tiles/);
  assert.match(exploreMap, /escapeHtml/);
  assert.match(exploreMap, /e\.key === 'Escape'/);

  const searchResults = readFileSync('src/pages/SearchResults.tsx', 'utf8');
  assert.match(searchResults, /fetchExploreBoundedPage/);
  assert.match(searchResults, /ExploreMap/);
  assert.match(searchResults, /includeMapPins: includePins/);
  assert.match(searchResults, /explore-sheet-snap-btn/);
  assert.match(searchResults, /viewMode !== 'list'/);
  // Pre-removal card navigation capture, instant restore for window + nested list, and preventScroll focus
  assert.match(searchResults, /onClickCapture=\{\(e\) => handleCardClickCapture\(route\.id, e\)\}/);
  assert.match(searchResults, /navigationSnapshotLockedRef/);
  assert.match(searchResults, /behavior: 'instant'/);
  assert.match(searchResults, /listPaneRef/);
  assert.match(searchResults, /focus\(\{ preventScroll: true \}\)/);
  // Passive unmount cleanup must never call persistCurrentScroll (which would save clamped height)
  const scrollCleanupBlock = searchResults.match(
    /window\.addEventListener\('scroll', onScroll, \{ passive: true \}\);[\s\S]*?return \(\) => \{([\s\S]*?)\};/,
  )?.[1] ?? '';
  assert.ok(scrollCleanupBlock.length > 0, 'Expected scroll effect cleanup block');
  assert.doesNotMatch(scrollCleanupBlock, /persistCurrentScroll|saveExploreScrollSnapshot/);

  const appStore = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.match(appStore, /const currentRefreshState[\s\S]*isSearchRoute\(pathnameRef\.current\)[\s\S]*loadOwnProfile/);
  assert.doesNotMatch(appStore, /inFlightFullLoadRef|needsBlockingHydrate/);
});
