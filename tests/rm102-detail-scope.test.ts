import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getRouteDetailId, isRouteDetailRoute } from '../src/lib/explore.ts';
import {
  getExploreScrollKey,
  loadExploreScrollSnapshot,
  saveExploreScrollSnapshot,
} from '../src/lib/exploreScroll.ts';
import type { StorageLike } from '../src/lib/explorePreferences.ts';
import {
  compareRoutesGlobalOrder,
  loadRouteById,
  loadRouteDetailState,
  mergeRouteDetailState,
} from '../src/lib/repository.ts';
import type { AppState } from '../src/types.ts';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

function makeFakeSupabase(options: {
  routeRow: Record<string, unknown> | null;
  stageResult?: { data: Record<string, unknown> | null; error: { message: string; code?: string } | null };
  newerCount?: number;
  tieCount?: number;
  nonNullCount?: number;
  nullTieCount?: number;
  ratings?: Record<string, unknown>[];
  bookmark?: Record<string, unknown> | null;
  completions?: Record<string, unknown>[];
  comments?: Record<string, unknown>[];
  reports?: Record<string, unknown>[];
  users?: Record<string, unknown>[];
}) {
  const calls: Array<{
    table: string;
    select: string;
    selectOpts?: Record<string, unknown>;
    filters: Array<[string, string, unknown]>;
  }> = [];

  const client = {
    from(table: string) {
      const rec: {
        table: string;
        select: string;
        selectOpts?: Record<string, unknown>;
        filters: Array<[string, string, unknown]>;
      } = { table, select: '', filters: [] };
      calls.push(rec);

      const resolveQuery = () => {
        if (table === 'routes') {
          if (rec.selectOpts?.head) {
            const hasGt = rec.filters.some(([op]) => op === 'gt');
            const hasNot = rec.filters.some(([op]) => op === 'not');
            const hasIs = rec.filters.some(([op]) => op === 'is');
            let count = 0;
            if (hasGt) count = options.newerCount ?? 0;
            else if (hasNot) count = options.nonNullCount ?? 0;
            else if (hasIs) count = options.nullTieCount ?? 0;
            else count = options.tieCount ?? 0;
            return Promise.resolve({ data: null, count, error: null });
          }
          return Promise.resolve({ data: options.routeRow, error: null });
        }
        if (table === 'route_stages') {
          return Promise.resolve(options.stageResult ?? { data: null, error: null });
        }
        if (table === 'route_ratings') {
          return Promise.resolve({ data: options.ratings ?? [], error: null });
        }
        if (table === 'route_bookmarks') {
          return Promise.resolve({ data: options.bookmark ?? null, error: null });
        }
        if (table === 'completed_routes') {
          const list = options.completions ?? [];
          return Promise.resolve({ data: list, count: list.length, error: null });
        }
        if (table === 'route_comments') {
          const list = options.comments ?? [];
          return Promise.resolve({ data: list, count: list.length, error: null });
        }
        if (table === 'route_reports') {
          const list = options.reports ?? [];
          return Promise.resolve({ data: list, count: list.length, error: null });
        }
        if (table === 'users') {
          return Promise.resolve({ data: options.users ?? [], error: null });
        }
        return Promise.resolve({ data: [], count: 0, error: null });
      };

      const builder = {
        select(cols: string, opts?: Record<string, unknown>) {
          rec.select = cols;
          rec.selectOpts = opts;
          return builder;
        },
        eq(col: string, val: unknown) {
          rec.filters.push(['eq', col, val]);
          return builder;
        },
        gt(col: string, val: unknown) {
          rec.filters.push(['gt', col, val]);
          return builder;
        },
        lt(col: string, val: unknown) {
          rec.filters.push(['lt', col, val]);
          return builder;
        },
        not(col: string, op: string, val: unknown) {
          rec.filters.push(['not', col, [op, val]]);
          return builder;
        },
        is(col: string, val: unknown) {
          rec.filters.push(['is', col, val]);
          return builder;
        },
        in(col: string, vals: unknown) {
          rec.filters.push(['in', col, vals]);
          return builder;
        },
        order() {
          return builder;
        },
        range() {
          return resolveQuery();
        },
        maybeSingle() {
          return resolveQuery();
        },
        then(onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) {
          return resolveQuery().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  };

  return { client, calls };
}

test('exploreScroll omits selectedRouteId when absent, null, or blank for old snapshot equality', () => {
  const storage = createMemoryStorage();
  const key = getExploreScrollKey('rider-1');

  // Legacy snapshot stored without selectedRouteId
  storage.setItem(key, JSON.stringify({ filterKey: 'tucson', scrollY: 420.4, loadedCount: 40 }));
  const legacy = loadExploreScrollSnapshot('rider-1', storage);
  assert.deepEqual(legacy, { filterKey: 'tucson', scrollY: 420, loadedCount: 40 });
  assert.equal('selectedRouteId' in legacy!, false);

  // Saving null or whitespace omits selectedRouteId from storage and loaded object
  saveExploreScrollSnapshot(
    'rider-1',
    { filterKey: 'tucson', scrollY: 300, loadedCount: 20, selectedRouteId: null },
    storage,
  );
  const rawNull = JSON.parse(storage.data.get(key)!) as Record<string, unknown>;
  assert.equal('selectedRouteId' in rawNull, false);
  assert.deepEqual(loadExploreScrollSnapshot('rider-1', storage), {
    filterKey: 'tucson',
    scrollY: 300,
    loadedCount: 20,
  });

  saveExploreScrollSnapshot(
    'rider-1',
    { filterKey: 'tucson', scrollY: 300, loadedCount: 20, selectedRouteId: '   ' },
    storage,
  );
  assert.equal('selectedRouteId' in loadExploreScrollSnapshot('rider-1', storage)!, false);

  // Non-empty selectedRouteId is trimmed and preserved
  saveExploreScrollSnapshot(
    'rider-1',
    { filterKey: 'tucson', scrollY: 512, loadedCount: 60, selectedRouteId: '  route-9  ' },
    storage,
  );
  assert.deepEqual(loadExploreScrollSnapshot('rider-1', storage), {
    filterKey: 'tucson',
    scrollY: 512,
    loadedCount: 60,
    selectedRouteId: 'route-9',
  });
});

test('getRouteDetailId and isRouteDetailRoute match only single route detail paths', () => {
  assert.equal(getRouteDetailId('/'), null);
  assert.equal(getRouteDetailId('/search'), null);
  assert.equal(getRouteDetailId('/routes/new'), null);
  assert.equal(getRouteDetailId('/routes/NEW/'), null);
  assert.equal(getRouteDetailId('/routes/383e8112-80d7-414b-bd85-e99dcec09cb9/edit'), null);
  assert.equal(isRouteDetailRoute('/routes/new'), false);
  assert.equal(isRouteDetailRoute('/routes/383e8112-80d7-414b-bd85-e99dcec09cb9/edit'), false);
  assert.equal(
    getRouteDetailId('/routes/383e8112-80d7-414b-bd85-e99dcec09cb9'),
    '383e8112-80d7-414b-bd85-e99dcec09cb9',
  );
  assert.equal(
    getRouteDetailId('/routes/383e8112-80d7-414b-bd85-e99dcec09cb9/'),
    '383e8112-80d7-414b-bd85-e99dcec09cb9',
  );
  assert.equal(isRouteDetailRoute('/routes/383e8112-80d7-414b-bd85-e99dcec09cb9'), true);
});

test('compareRoutesGlobalOrder matches SQL created_at DESC NULLS LAST, id ASC', () => {
  const rows = [
    { id: 'c', created_at: null },
    { id: 'b', created_at: '2025-02-01T00:00:00Z' },
    { id: 'a', created_at: '2025-02-01T00:00:00Z' },
    { id: 'z', created_at: '2025-03-01T00:00:00Z' },
  ];
  rows.sort(compareRoutesGlobalOrder);
  assert.deepEqual(
    rows.map((r) => r.id),
    ['z', 'a', 'b', 'c'],
  );
});

test('loadRouteDetailState and loadRouteById compute stable numbering and stay strictly scoped', async () => {
  const routeRow = {
    id: 'r-7',
    title: 'Mt. Lemmon Highway',
    description: 'Catalina climb',
    start_point: { type: 'Point', coordinates: [-110.75, 32.3] },
    end_point: { type: 'Point', coordinates: [-110.79, 32.44] },
    distance: 43,
    duration: '01:05:00',
    created_by: 'author-1',
    created_at: '2025-02-01T00:00:00Z',
    upvotes: 8,
    downvotes: 1,
    route_tags: [{ tag: 'mountain' }],
  };

  const { client, calls } = makeFakeSupabase({
    routeRow,
    stageResult: {
      data: { details: { surface: 'paved', region: 'Tucson', roadCache: { polyline: 'strip-me' } } },
      error: null,
    },
    newerCount: 5,
    tieCount: 1,
    ratings: [{ id: 'rat-1', route_id: 'r-7', rating: true, rating_type: 'up' }],
    bookmark: { id: 'bm-1', route_id: 'r-7' },
    completions: [{ id: 'comp-1', route_id: 'r-7', user_id: 'u-1', completed_at: '2025-04-01T00:00:00Z' }],
    comments: [{ id: 'c-1', route_id: 'r-7', user_id: 'commenter-1', content: 'Clean tarmac', created_at: '2025-04-02T00:00:00Z' }],
    reports: [{ id: 'rep-1', route_id: 'r-7', details: '[surface] Gravel at MM 4', created_at: '2025-04-03T00:00:00Z' }],
    users: [
      { id: 'author-1', username: 'elena', created_at: '2024-01-01T00:00:00Z' },
      { id: 'commenter-1', username: 'marcus', created_at: '2024-02-01T00:00:00Z' },
    ],
  });

  const user = { id: 'u-1', created_at: '2025-01-01T00:00:00Z', user_metadata: {} } as never;
  const slice = await loadRouteDetailState(client as never, user, 'r-7');
  assert.ok(slice);
  assert.equal(slice.route.stageNumber, '07');
  assert.equal(slice.route.roadCache, undefined);
  assert.equal(slice.stageSupport, true);
  assert.equal(slice.bookmarked, true);
  assert.deepEqual(slice.ratings, [{ routeId: 'r-7', userId: 'u-1', value: 1 }]);
  assert.equal(slice.completions.length, 1);
  assert.equal(slice.comments.length, 1);
  assert.equal(slice.reports.length, 1);
  assert.deepEqual(
    slice.users.map((u) => u.id).sort(),
    ['author-1', 'commenter-1'],
  );
  // Public author rows never expose private fields
  assert.equal(slice.users[0].homeCoords, null);
  assert.equal(slice.users[0].homeBase, '');

  // Verify route_reports filters by BOTH route_id and user_id
  const reportCall = calls.find((c) => c.table === 'route_reports');
  assert.ok(reportCall);
  assert.deepEqual(reportCall.filters, [
    ['eq', 'route_id', 'r-7'],
    ['eq', 'user_id', 'u-1'],
  ]);

  // Verify global rank used HEAD count queries (zero rows fetched)
  const headCalls = calls.filter((c) => c.table === 'routes' && c.selectOpts?.head === true);
  assert.equal(headCalls.length, 2);

  // Verify users table only queried public columns for author/commenters
  const userCall = calls.find((c) => c.table === 'users');
  assert.ok(userCall);
  assert.equal(userCall.select, 'id,username,created_at');

  // Verify loadRouteById also gets the stable global stageNumber
  const single = await loadRouteById(client as never, 'r-7');
  assert.equal(single?.stageNumber, '07');

  // Missing route returns null with a single primary-key lookup
  const missing = makeFakeSupabase({ routeRow: null });
  assert.equal(await loadRouteDetailState(missing.client as never, user, 'missing'), null);
  assert.equal(missing.calls.length, 1);
});

test('mergeRouteDetailState preserves unrelated routes, active rider profile, and handles unbookmarking', async () => {
  const baseState: AppState = {
    version: 2,
    activeUserId: 'u-1',
    manualLocation: { label: 'Tucson, AZ', coords: { lat: 32.22, lng: -110.97 } },
    users: [
      {
        id: 'u-1',
        username: 'rider1',
        displayName: 'Rider One',
        avatarInitials: 'RI',
        accentColor: '#996127',
        createdAt: '2025-01-01T00:00:00Z',
        homeCoords: { lat: 32.22, lng: -110.97 },
        homeBase: 'Tucson, AZ',
        bike: 'Tenere 700',
        bio: 'Private bio',
        theme: 'dark',
        distanceUnit: 'mi',
        useCurrentLocation: true,
        autoRoadRouting: false,
      },
    ],
    routes: [
      {
        id: 'r-other',
        stageNumber: '02',
        title: 'Other',
        shortTitle: 'Other',
        subtitle: '',
        region: '',
        description: '',
        roadNotes: '',
        surface: 'paved',
        difficulty: 'Moderate',
        elevationGainFt: 0,
        peakElevationFt: 0,
        distanceKm: 20,
        durationMinutes: 25,
        waypoints: [
          { lat: 32.2, lng: -110.9 },
          { lat: 32.3, lng: -111.0 },
        ],
        startPoint: { lat: 32.2, lng: -110.9 },
        endPoint: { lat: 32.3, lng: -111.0 },
        heroImage: '/yarnell.webp',
        heroObjectPosition: '75% 60%',
        tags: [],
        createdBy: 'author-2',
        createdAt: '2025-02-02T00:00:00Z',
        baseUpvotes: 1,
        baseDownvotes: 0,
      },
    ],
    ratings: [{ routeId: 'r-other', userId: 'u-1', value: 1 }],
    bookmarks: { 'u-1': ['r-other', 'r-7'] },
    completions: [],
    comments: [],
    reports: [],
    photos: [],
  };

  const { client } = makeFakeSupabase({
    routeRow: {
      id: 'r-7',
      title: 'Updated Lemmon',
      description: 'Updated',
      start_point: { type: 'Point', coordinates: [-110.75, 32.3] },
      end_point: { type: 'Point', coordinates: [-110.79, 32.44] },
      distance: 43,
      duration: '01:05:00',
      created_by: 'u-1',
      created_at: '2025-02-01T00:00:00Z',
      upvotes: 9,
      downvotes: 1,
      route_tags: [],
    },
    newerCount: 6,
    tieCount: 0,
    bookmark: null,
  });

  const slice = await loadRouteDetailState(
    client as never,
    { id: 'u-1', created_at: '2025-01-01T00:00:00Z', user_metadata: {} } as never,
    'r-7',
  );
  assert.ok(slice);

  const merged = mergeRouteDetailState(baseState, slice, 'u-1');
  assert.equal(merged.routes.length, 2);
  assert.equal(merged.routes.find((r) => r.id === 'r-7')?.stageNumber, '07');
  assert.deepEqual(merged.bookmarks['u-1'], ['r-other']);
  assert.equal(merged.users.find((u) => u.id === 'u-1')?.bio, 'Private bio');
  assert.deepEqual(merged.manualLocation, baseState.manualLocation);
  assert.deepEqual(merged.ratings, [{ routeId: 'r-other', userId: 'u-1', value: 1 }]);
});

test('Account, AppStore, and SearchResults wire scoped cold and transition detail loading', () => {
  const account = readFileSync('src/components/Account.tsx', 'utf8');
  assert.match(account, /loadMinimalState\(db,\s*user\)/);
  assert.match(account, /scope:\s*'minimal'/);
  assert.doesNotMatch(account, /\bloadState\b/);
  assert.doesNotMatch(account, /\bisRouteDetailRoute\b/);

  const store = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.match(store, /loadRouteDetailState/);
  assert.match(store, /mergeRouteDetailState/);
  assert.match(store, /inFlightDetailLoadsRef/);
  assert.match(store, /deletedRouteId/);
  assert.doesNotMatch(store, /\bonScopedRoute\b|\bneedsBlockingHydrate\b|\binFlightFullLoadRef\b/);

  const search = readFileSync('src/pages/SearchResults.tsx', 'utf8');
  assert.match(
    search,
    /const routeId =\s*overrides && 'selectedRouteId' in overrides\s*\?\s*overrides\.selectedRouteId\s*:\s*selectedRouteIdRef\.current;/,
  );
  assert.match(search, /if \(routeId\)\s*\{\s*snapshot\.selectedRouteId = routeId;\s*\}/);
  assert.match(search, /onClickCapture=\{\(e\) => handleCardClickCapture\(route\.id, e\)\}/);
  assert.match(search, /persistCurrentScroll\(\{\s*selectedRouteId: routeId,\s*selectedLinkIndex:/);
});
