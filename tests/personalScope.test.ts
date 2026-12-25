import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clampPersonalBatchSize,
  clampPersonalMaxBatches,
  collectMissingPersonalRouteIds,
  extractTripRouteIds,
  getPersonalScopeKind,
  isFavoritesRoute,
  isMyListRoute,
  isPersonalScopedRoute,
  isProfileRoute,
  mergeOwnPersonalCollections,
  mergePersonalRoutes,
  PERSONAL_BATCH_SIZE,
  PERSONAL_MAX_BATCHES,
  PERSONAL_ROUTE_CHUNK_SIZE,
} from '../src/lib/personalScope.ts';
import {
  loadOwnPersonalCollections,
  loadOwnRoutes,
  loadOwnTripRouteIds,
  loadRoutesByIdsBatched,
  ROUTE_STAGE_CARD_PROJECTION,
} from '../src/lib/repository.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppState, RouteItem } from '../src/types.ts';

function makeRoute(id: string, createdBy = 'u-owner', createdAt = '2025-01-01T00:00:00Z'): RouteItem {
  return {
    id,
    stageNumber: '01',
    title: `Route ${id}`,
    shortTitle: `Route ${id}`,
    subtitle: 'Test ride',
    region: 'Arizona',
    description: 'Scoped personal route summary',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 400,
    peakElevationFt: 3200,
    distanceKm: 35,
    durationMinutes: 45,
    waypoints: [
      { lat: 33.4484, lng: -112.074 },
      { lat: 33.5, lng: -112.0 },
    ],
    startPoint: { lat: 33.4484, lng: -112.074 },
    endPoint: { lat: 33.5, lng: -112.0 },
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: ['scenic'],
    createdBy,
    createdAt,
    baseUpvotes: 3,
    baseDownvotes: 0,
  };
}

function makeEmptyState(activeUserId: string | null): AppState {
  return {
    version: 2,
    activeUserId,
    manualLocation: null,
    routes: [],
    users: activeUserId
      ? [{
          id: activeUserId,
          username: 'rider',
          displayName: 'Rider',
          homeBase: 'Phoenix, AZ',
          homeCoords: { lat: 33.4484, lng: -112.074 },
          bike: 'Tenere 700',
          bio: '',
          avatarInitials: 'RI',
          accentColor: '#996127',
          distanceUnit: 'mi',
          theme: 'dark',
          useCurrentLocation: true,
          autoRoadRouting: false,
          createdAt: '2025-01-01T00:00:00Z',
        }]
      : [],
    photos: [],
    comments: [],
    reports: [],
    ratings: [],
    bookmarks: {},
    completions: [],
  };
}

type QueryRecord = {
  table: string;
  fields: string;
  filters: Array<[string, string]>;
  inFilter: { col: string; values: string[] } | null;
  orders: Array<{ col: string; ascending: boolean }>;
  range: [number, number] | null;
};

function createMockClient(
  datasets: Record<string, Array<Record<string, unknown>>>,
  options?: { missingTables?: Set<string> },
) {
  const queries: QueryRecord[] = [];
  const missingTables = options?.missingTables ?? new Set<string>();

  const client = {
    from(table: string) {
      const rec: QueryRecord = {
        table,
        fields: '',
        filters: [],
        inFilter: null,
        orders: [],
        range: null,
      };
      const exec = () => {
        queries.push(rec);
        if (missingTables.has(table)) {
          return Promise.resolve({
            data: null,
            error: { message: `Could not find the table ${table}`, code: 'PGRST205' },
          });
        }
        let rows = [...(datasets[table] ?? [])];
        for (const [col, val] of rec.filters) {
          rows = rows.filter((r) => String(r[col]) === val);
        }
        if (rec.inFilter) {
          const allowed = new Set(rec.inFilter.values);
          rows = rows.filter((r) => allowed.has(String(r[rec.inFilter!.col])));
        }
        for (let i = rec.orders.length - 1; i >= 0; i -= 1) {
          const { col, ascending } = rec.orders[i];
          rows.sort((a, b) => {
            const av = String(a[col] ?? '');
            const bv = String(b[col] ?? '');
            const cmp = av < bv ? -1 : av > bv ? 1 : 0;
            return ascending ? cmp : -cmp;
          });
        }
        if (rec.range) {
          rows = rows.slice(rec.range[0], rec.range[1] + 1);
        }
        return Promise.resolve({ data: rows, error: null });
      };

      const builder = {
        select(fields: string) {
          rec.fields = fields;
          return builder;
        },
        eq(col: string, val: string) {
          rec.filters.push([col, val]);
          return builder;
        },
        in(col: string, values: string[]) {
          rec.inFilter = { col, values };
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          rec.orders.push({ col, ascending: opts?.ascending ?? true });
          return builder;
        },
        range(from: number, to: number) {
          rec.range = [from, to];
          return exec();
        },
        then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return exec().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  };

  return { client: client as unknown as SupabaseClient, queries };
}

test('personal route predicates match Favorites, Bookmarks, My List, and Profile only', () => {
  assert.equal(isFavoritesRoute('/favorites'), true);
  assert.equal(isFavoritesRoute('/favorites/'), true);
  assert.equal(isFavoritesRoute('/bookmarks'), true);
  assert.equal(isFavoritesRoute('/my-list'), false);

  assert.equal(isMyListRoute('/my-list'), true);
  assert.equal(isMyListRoute('/my-list/'), true);
  assert.equal(isMyListRoute('/profile'), false);

  assert.equal(isProfileRoute('/profile'), true);
  assert.equal(isProfileRoute('/profile/'), true);
  assert.equal(isProfileRoute('/favorites'), false);

  assert.equal(getPersonalScopeKind('/favorites'), 'favorites');
  assert.equal(getPersonalScopeKind('/bookmarks'), 'favorites');
  assert.equal(getPersonalScopeKind('/my-list'), 'my-list');
  assert.equal(getPersonalScopeKind('/profile'), 'profile');
  assert.equal(getPersonalScopeKind('/'), null);
  assert.equal(getPersonalScopeKind('/search'), null);
  assert.equal(getPersonalScopeKind('/routes/abc'), null);
  assert.equal(getPersonalScopeKind('/leaderboards'), null);

  assert.equal(isPersonalScopedRoute('/favorites'), true);
  assert.equal(isPersonalScopedRoute('/my-list'), true);
  assert.equal(isPersonalScopedRoute('/profile'), true);
  assert.equal(isPersonalScopedRoute('/leaderboards'), false);
});

test('batch clamping, missing ID collection, and trip route ID extraction stay bounded', () => {
  assert.equal(clampPersonalBatchSize(0), PERSONAL_BATCH_SIZE);
  assert.equal(clampPersonalBatchSize(999), PERSONAL_BATCH_SIZE);
  assert.equal(clampPersonalBatchSize(25), 25);

  assert.equal(clampPersonalMaxBatches(0), PERSONAL_MAX_BATCHES);
  assert.equal(clampPersonalMaxBatches(999), PERSONAL_MAX_BATCHES);
  assert.equal(clampPersonalMaxBatches(5), 5);

  const missing = collectMissingPersonalRouteIds(
    ['r1', ' r2 ', 'r2', '', 'r3', 'r4'],
    new Set(['r1']),
    2,
  );
  assert.deepEqual(missing, ['r2', 'r3']);

  const tripIds = extractTripRouteIds([
    {
      days: [
        { rides: [{ routeId: 'r-a' }, { routeId: ' r-b ' }, { routeId: 'r-a' }] },
        { rides: [{ routeId: '' }, null, { other: 'ignored' }] },
      ],
    },
    { days: 'invalid' },
    { days: [{ rides: [{ routeId: 'r-c' }] }] },
  ]);
  assert.deepEqual(tripIds, ['r-a', 'r-b', 'r-c']);
});

test('mergePersonalRoutes and mergeOwnPersonalCollections protect detail state and isolate accounts', () => {
  const detailRoute = { ...makeRoute('r1'), description: 'FULL DETAIL' };
  const summaryRoute = { ...makeRoute('r1'), description: 'CARD SUMMARY' };
  const newRoute = makeRoute('r2');

  const initial: AppState = {
    ...makeEmptyState('u1'),
    routes: [detailRoute],
    bookmarks: { u2: ['secret-route'] },
    completions: [{ id: 'c-other', routeId: 'r9', userId: 'u2', completedAt: '2025-01-02T00:00:00Z' }],
    ratings: [{ routeId: 'r9', userId: 'u2', value: 1 }],
  };

  // Never overwrite a route already hydrated in detailIds.
  const mergedRoutes = mergePersonalRoutes(initial, [summaryRoute, newRoute], new Set(['r1']));
  assert.equal(mergedRoutes.routes.find((r) => r.id === 'r1')?.description, 'FULL DETAIL');
  assert.equal(mergedRoutes.routes.some((r) => r.id === 'r2'), true);

  // Reject stale collection from another rider.
  const rejected = mergeOwnPersonalCollections(
    initial,
    {
      userId: 'u2',
      bookmarkIds: ['b-wrong'],
      completions: [],
      ratings: [],
      ownRoutes: [makeRoute('r-wrong', 'u2')],
      truncated: false,
    },
    'u1',
    new Set(['r1']),
    { includeOwnRoutes: true },
  );
  assert.equal(rejected, initial);

  // Commit matching owner collections while replacing only u1 bookmarks.
  const committed = mergeOwnPersonalCollections(
    initial,
    {
      userId: 'u1',
      bookmarkIds: ['r2', 'r2', 'r3'],
      completions: [{ id: 'c-u1', routeId: 'r2', userId: 'u1', completedAt: '2025-02-01T00:00:00Z' }],
      ratings: [{ routeId: 'r2', userId: 'u1', value: -1 }],
      ownRoutes: [summaryRoute, makeRoute('r3', 'u1')],
      truncated: false,
    },
    'u1',
    new Set(['r1']),
    { includeOwnRoutes: true },
  );
  assert.deepEqual(committed.bookmarks, { u1: ['r2', 'r3'] });
  assert.equal(committed.routes.find((r) => r.id === 'r1')?.description, 'FULL DETAIL');
  assert.equal(committed.routes.some((r) => r.id === 'r3'), true);
  assert.equal(committed.completions.some((c) => c.id === 'c-u1'), true);
  assert.equal(committed.ratings.some((r) => r.userId === 'u1' && r.value === -1), true);
});

test('loadOwnPersonalCollections pages through bounded batches so older rides and saves are not lost', async () => {
  const bookmarks = [
    ...Array.from({ length: 130 }, (_, i) => ({
      id: `bm-${String(i).padStart(4, '0')}`,
      user_id: 'u1',
      route_id: `r-bm-${i}`,
    })),
    { id: 'bm-other', user_id: 'u2', route_id: 'r-secret' },
  ];
  const completions = [
    ...Array.from({ length: 240 }, (_, i) => ({
      id: `comp-${String(i).padStart(4, '0')}`,
      user_id: 'u1',
      route_id: `r-comp-${i}`,
      completed_at: `2025-01-${String((i % 28) + 1).padStart(2, '0')}T12:00:00Z`,
    })),
    { id: 'comp-other', user_id: 'u2', route_id: 'r-secret-comp', completed_at: '2025-02-01T12:00:00Z' },
  ];
  const ratings = [
    ...Array.from({ length: 105 }, (_, i) => ({
      id: `rat-${String(i).padStart(4, '0')}`,
      user_id: 'u1',
      route_id: `r-rat-${i}`,
      rating: true,
      rating_type: i % 2 === 0 ? 'up' : 'down',
    })),
    { id: 'rat-other', user_id: 'u2', route_id: 'r-secret-rat', rating: true, rating_type: 'up' },
  ];
  const routes = [
    ...Array.from({ length: 120 }, (_, i) => ({
      id: `own-${String(i).padStart(4, '0')}`,
      title: `Own ${i}`,
      description: 'desc',
      start_point: { type: 'Point', coordinates: [-112.074, 33.4484] },
      end_point: { type: 'Point', coordinates: [-112.0, 33.5] },
      distance: 20,
      duration: '00:30:00',
      created_by: 'u1',
      created_at: `2025-01-01T00:${String(i % 60).padStart(2, '0')}:00Z`,
      upvotes: 1,
      downvotes: 0,
      route_tags: [],
    })),
    {
      id: 'other-route',
      title: 'Other Rider Route',
      description: 'desc',
      start_point: { type: 'Point', coordinates: [-112.074, 33.4484] },
      end_point: { type: 'Point', coordinates: [-112.0, 33.5] },
      distance: 20,
      duration: '00:30:00',
      created_by: 'u2',
      created_at: '2025-01-02T00:00:00Z',
      upvotes: 1,
      downvotes: 0,
      route_tags: [],
    },
  ];

  const { client, queries } = createMockClient({
    route_bookmarks: bookmarks,
    completed_routes: completions,
    route_ratings: ratings,
    routes,
    route_stages: [],
  });

  const res = await loadOwnPersonalCollections(client, 'u1', {
    includeOwnRoutes: true,
    batchSize: 100,
    maxBatches: 10,
  });

  assert.equal(res.bookmarkIds.length, 130);
  assert.equal(res.bookmarkIds.includes('r-secret'), false);
  assert.equal(res.completions.length, 240);
  assert.equal(res.completions.some((c) => c.routeId === 'r-secret-comp'), false);
  assert.equal(res.ratings.length, 105);
  assert.equal(res.ratings.some((r) => r.routeId === 'r-secret-rat'), false);
  assert.equal(res.ownRoutes.length, 120);
  assert.equal(res.ownRoutes.some((r) => r.id === 'other-route'), false);
  assert.equal(res.truncated, false);

  // Every query to owner tables must filter by u1.
  for (const q of queries) {
    if (q.table === 'route_bookmarks' || q.table === 'completed_routes' || q.table === 'route_ratings') {
      assert.deepEqual(q.filters, [['user_id', 'u1']]);
    }
    if (q.table === 'routes') {
      assert.deepEqual(q.filters, [['created_by', 'u1']]);
    }
    if (q.table === 'route_stages') {
      assert.equal(q.fields, ROUTE_STAGE_CARD_PROJECTION);
    }
  }
});

test('loadOwnPersonalCollections reports truncated when maxBatches cap is hit', async () => {
  const completions = Array.from({ length: 6 }, (_, i) => ({
    id: `c-${i}`,
    user_id: 'u1',
    route_id: `r-${i}`,
    completed_at: `2025-01-0${i + 1}T00:00:00Z`,
  }));
  const { client } = createMockClient({
    route_bookmarks: [],
    completed_routes: completions,
    route_ratings: [],
  });

  const res = await loadOwnPersonalCollections(client, 'u1', {
    batchSize: 2,
    maxBatches: 2,
  });

  assert.equal(res.completions.length, 4);
  assert.equal(res.truncated, true);
});

test('loadRoutesByIdsBatched chunks requests and tolerates missing route_stages', async () => {
  const totalIds = 125;
  const routes = Array.from({ length: totalIds }, (_, i) => ({
    id: `r-${i}`,
    title: `Route ${i}`,
    description: 'desc',
    start_point: { type: 'Point', coordinates: [-112.074, 33.4484] },
    end_point: { type: 'Point', coordinates: [-112.0, 33.5] },
    distance: 10 + i,
    duration: '00:25:00',
    created_by: 'u-author',
    created_at: '2025-01-01T00:00:00Z',
    upvotes: 2,
    downvotes: 0,
    route_tags: [],
  }));
  const ids = routes.map((r) => r.id);

  const { client, queries } = createMockClient(
    { routes },
    { missingTables: new Set(['route_stages']) },
  );

  const res = await loadRoutesByIdsBatched(client, ids);
  assert.equal(res.routes.length, totalIds);
  assert.equal(res.truncated, false);

  const routeQueries = queries.filter((q) => q.table === 'routes');
  assert.equal(routeQueries.length, 3);
  for (const q of routeQueries) {
    assert.ok((q.inFilter?.values.length ?? 0) <= PERSONAL_ROUTE_CHUNK_SIZE);
  }
});

test('loadOwnTripRouteIds scopes by owner_id and handles missing rider_trips', async () => {
  const { client: presentClient, queries } = createMockClient({
    rider_trips: [
      { id: 't1', owner_id: 'u1', updated_at: '2025-02-01T00:00:00Z', days: [{ rides: [{ routeId: 'r-trip-1' }] }] },
      { id: 't2', owner_id: 'u2', updated_at: '2025-02-02T00:00:00Z', days: [{ rides: [{ routeId: 'r-other' }] }] },
    ],
  });
  const present = await loadOwnTripRouteIds(presentClient, 'u1');
  assert.deepEqual(present.routeIds, ['r-trip-1']);
  assert.equal(present.truncated, false);
  assert.deepEqual(queries[0]?.filters, [['owner_id', 'u1']]);

  const { client: missingClient } = createMockClient({}, { missingTables: new Set(['rider_trips']) });
  const missing = await loadOwnTripRouteIds(missingClient, 'u1');
  assert.deepEqual(missing, { routeIds: [], truncated: false });
});

test('loadOwnRoutes returns empty when aborted before starting', async () => {
  const controller = new AbortController();
  controller.abort();
  const { client, queries } = createMockClient({ routes: [] });
  const res = await loadOwnRoutes(client, 'u1', { signal: controller.signal });
  assert.deepEqual(res, { routes: [], truncated: false });
  assert.equal(queries.length, 0);
});

test('Account.tsx and AppStore.tsx boot minimally with no global startup path', () => {
  const accountSrc = readFileSync(new URL('../src/components/Account.tsx', import.meta.url), 'utf8');
  assert.match(accountSrc, /loadMinimalState\(db,\s*user\)/);
  assert.match(accountSrc, /scope:\s*'minimal'/);
  assert.doesNotMatch(accountSrc, /\bloadState\b/);
  assert.doesNotMatch(accountSrc, /\bisPersonalScopedRoute\b/);

  const storeSrc = readFileSync(new URL('../src/context/AppStore.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(storeSrc, /\bonScopedRoute\b|\bneedsBlockingHydrate\b|\binFlightFullLoadRef\b/);
  assert.match(storeSrc, /loadOwnPersonalCollections\(/);
  assert.match(storeSrc, /loadOwnTripRouteIds\(/);
  assert.match(storeSrc, /loadRoutesByIdsBatched\(/);
  assert.match(storeSrc, /mergeOwnPersonalCollections\(/);
  // Personal loaded flags must only be committed after route-summary batch hydration completes.
  assert.match(
    storeSrc,
    /loadRoutesByIdsBatched\(client, missing[\s\S]*personalLoadedFlagsRef\.current = \{\s*collections: true,/,
  );
  // Unmount cleanup invalidates refreshTokenRef alongside scoped hydration tokens.
  assert.match(
    storeSrc,
    /refreshTokenRef\.current \+= 1;[\s\S]*personalHydrationTokenRef\.current \+= 1;[\s\S]*personalCollectionsGuardRef\.current \+= 1;/,
  );
  // Full-load transitions in refresh/write clear personalScopeStatus as well as homeScopeStatus.
  const clearMatches = storeSrc.match(/setPersonalScopeStatus\(INITIAL_PERSONAL_SCOPE_STATUS\);/g) ?? [];
  assert.ok(clearMatches.length >= 2, `expected >= 2 INITIAL_PERSONAL_SCOPE_STATUS resets, got ${clearMatches.length}`);
  // Non-profile writes/refreshes across scoped views invalidate both home and personal caches.
  const personalFlagResets = storeSrc.match(
    /personalLoadedFlagsRef\.current = \{ collections: false, ownRoutes: false, tripRouteIds: false \};/g,
  ) ?? [];
  assert.ok(personalFlagResets.length >= 10, `expected >= 10 personalLoadedFlagsRef resets, got ${personalFlagResets.length}`);
});
