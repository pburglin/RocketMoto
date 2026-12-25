import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  getAncillaryScopeKind,
  getRouteEditId,
  isAncillaryScopedRoute,
  isKnownAppRoute,
  isModerationAdminRoute,
  isModerationRoute,
  isRouteCreateRoute,
  isRouteEditRoute,
  isStaticRoute,
  isSubmissionsRoute,
  removeRouteFromAppState,
} from '../src/lib/ancillaryScope.ts';
import {
  buildScopedActivityMap,
  clampHomeCollectionMaxIds,
  clampHomeNearbyLimit,
  collectMissingHomeRouteIds,
  createEmptyHomeRouteBuckets,
  HOME_ACTIVITY_CHUNK_SIZE,
  HOME_ACTIVITY_MAX_ROWS,
  HOME_COLLECTION_MAX_IDS,
  HOME_NEARBY_LIMIT,
  isHomeRoute,
  makeHomeOriginKey,
  mergeHomeCollectionRoutes,
  mergeHomeNearbyState,
  mergeHomeOwnCollections,
} from '../src/lib/homeScope.ts';
import {
  loadHomeNearbyRoutes,
  loadOwnHomeCollections,
  loadScopedRouteActivity,
} from '../src/lib/repository.ts';
import { HOME_RADIUS_KM, selectHomeRoutes } from '../src/lib/nearby.ts';
import type { AppState, RouteItem } from '../src/types.ts';

const PHOENIX = { lat: 33.4484, lng: -112.074 };
const TUCSON = { lat: 32.2226, lng: -110.9747 };

function makeRoute(id: string, lat: number, lng: number, createdAt = '2025-01-01T00:00:00Z'): RouteItem {
  return {
    id,
    stageNumber: '01',
    title: `Route ${id}`,
    shortTitle: `Route ${id}`,
    subtitle: 'Test ride',
    region: 'Arizona',
    description: 'Scoped Home route summary',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 500,
    peakElevationFt: 3000,
    distanceKm: 40,
    durationMinutes: 50,
    waypoints: [
      { lat, lng },
      { lat: lat + 0.05, lng: lng + 0.05 },
    ],
    startPoint: { lat, lng },
    endPoint: { lat: lat + 0.05, lng: lng + 0.05 },
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: ['curves', 'scenic'],
    createdBy: 'u-author',
    createdAt,
    baseUpvotes: 5,
    baseDownvotes: 1,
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
          homeCoords: PHOENIX,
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

test('isHomeRoute, origin key, clamping, and missing-ID collection stay bounded and exact', () => {
  assert.equal(isHomeRoute('/'), true);
  assert.equal(isHomeRoute('/search'), false);
  assert.equal(isHomeRoute('/routes/123'), false);
  assert.equal(isHomeRoute('/favorites'), false);
  assert.equal(isHomeRoute('/my-list'), false);
  assert.equal(isHomeRoute('/profile'), false);
  assert.equal(isHomeRoute('/leaderboards'), false);

  assert.equal(makeHomeOriginKey(null), '');
  assert.equal(makeHomeOriginKey(PHOENIX), '33.4484,-112.0740');

  assert.equal(clampHomeNearbyLimit(0), HOME_NEARBY_LIMIT);
  assert.equal(clampHomeNearbyLimit(999), HOME_NEARBY_LIMIT);
  assert.equal(clampHomeNearbyLimit(12), 12);

  assert.equal(clampHomeCollectionMaxIds(0), HOME_COLLECTION_MAX_IDS);
  assert.equal(clampHomeCollectionMaxIds(999), HOME_COLLECTION_MAX_IDS);
  assert.equal(clampHomeCollectionMaxIds(25), 25);

  const missing = collectMissingHomeRouteIds(
    ['r1', 'r2', 'r2', ' ', 'r3', 'r4'],
    new Set(['r1']),
    2,
  );
  assert.deepEqual(missing, ['r2', 'r3']);
});

test('loadHomeNearbyRoutes uses Explore RPC with strict bounds, strips roadCache, and avoids table scans', async () => {
  let calledRpc = '';
  let calledArgs: Record<string, unknown> = {};
  let calledFrom = false;

  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      calledRpc = name;
      calledArgs = args;
      return Promise.resolve({
        data: {
          items: [
            {
              id: 'phx-in',
              stage_number: 1,
              title: 'Yarnell Hill',
              description: '',
              start_point: { type: 'Point', coordinates: [-112.07, 33.45] },
              end_point: { type: 'Point', coordinates: [-112.15, 33.55] },
              distance: 45,
              duration: '01:00:00',
              created_by: 'u1',
              created_at: '2025-02-01T00:00:00Z',
              upvotes: 12,
              downvotes: 1,
              route_tags: [{ tag: 'curves' }],
              details: { surface: 'paved', roadCache: { polyline: 'heavy' } },
              distance_from_user_km: 1,
            },
            {
              id: 'far-out',
              stage_number: 2,
              title: 'Tucson Far',
              description: '',
              start_point: { type: 'Point', coordinates: [-110.9747, 32.2226] },
              end_point: { type: 'Point', coordinates: [-110.8, 32.3] },
              distance: 35,
              duration: '00:45:00',
              created_by: 'u1',
              created_at: '2025-02-02T00:00:00Z',
              upvotes: 8,
              downvotes: 0,
              route_tags: [],
              details: { surface: 'paved' },
              distance_from_user_km: 185,
            },
          ],
          total: 65,
          limit: 50,
          offset: 0,
          hasMore: true,
        },
        error: null,
      });
    },
    from() {
      calledFrom = true;
      throw new Error('loadHomeNearbyRoutes must never scan tables directly');
    },
  };

  const res = await loadHomeNearbyRoutes(client as never, {
    origin: PHOENIX,
    radiusKm: HOME_RADIUS_KM,
    limit: 999,
  });

  assert.equal(calledFrom, false);
  assert.equal(calledRpc, 'explore_routes_in_bounds');
  assert.equal(calledArgs.p_limit, HOME_NEARBY_LIMIT);
  assert.equal(calledArgs.p_include_map_pins, false);
  assert.equal(calledArgs.p_max_from_km, HOME_RADIUS_KM);
  assert.equal(calledArgs.p_sort, 'distance');
  assert.equal(res.source, 'rpc_bounds');
  assert.equal(res.total, 65);
  assert.equal(res.truncated, true);
  assert.deepEqual(res.routes.map((r) => r.id), ['phx-in']);
  assert.equal(res.routes[0].roadCache, undefined);

  // Missing both RPCs returns unavailable without falling back to global table scans.
  const unavailableClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'not found' } });
    },
    from() {
      throw new Error('Must not scan legacy tables');
    },
  };
  const fallbackRes = await loadHomeNearbyRoutes(unavailableClient as never, { origin: PHOENIX });
  assert.deepEqual(fallbackRes, { routes: [], total: 0, truncated: false, source: 'unavailable' });

  // Non-missing auth/server error propagates honestly.
  const deniedClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: '42501', message: 'permission denied' } });
    },
  };
  await assert.rejects(
    () => loadHomeNearbyRoutes(deniedClient as never, { origin: PHOENIX }),
    /permission denied/,
  );

  // Legacy RPC fallback works when only explore_routes_in_bounds is missing.
  const rpcCalls: string[] = [];
  const legacyRpcClient = {
    rpc(name: string) {
      rpcCalls.push(name);
      if (name === 'explore_routes_in_bounds') {
        return Promise.resolve({ data: null, error: { code: '42883', message: 'does not exist' } });
      }
      return Promise.resolve({
        data: {
          items: [
            {
              id: 'legacy-in',
              title: 'Legacy Nearby',
              description: '',
              start_point: { type: 'Point', coordinates: [-112.08, 33.46] },
              end_point: { type: 'Point', coordinates: [-112.12, 33.50] },
              distance: 20,
              duration: '00:30:00',
              created_by: 'u1',
              created_at: '2025-01-01T00:00:00Z',
              upvotes: 1,
              downvotes: 0,
              route_tags: [],
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
          hasMore: false,
        },
        error: null,
      });
    },
  };
  const legacyRes = await loadHomeNearbyRoutes(legacyRpcClient as never, { origin: PHOENIX });
  assert.deepEqual(rpcCalls, ['explore_routes_in_bounds', 'explore_routes_page']);
  assert.equal(legacyRes.source, 'rpc_page');
  assert.deepEqual(legacyRes.routes.map((r) => r.id), ['legacy-in']);
});

test('loadScopedRouteActivity queries only timestamps for capped IDs and supports Route Board ordering', async () => {
  const queries: Array<{ table: string; fields: string; idsLen: number; limitVal: number }> = [];
  const fakeClient = {
    from(table: string) {
      let fields = '';
      let idsLen = 0;
      return {
        select(f: string) { fields = f; return this; },
        in(_col: string, ids: string[]) { idsLen = ids.length; return this; },
        order() { return this; },
        limit(n: number) {
          queries.push({ table, fields, idsLen, limitVal: n });
          if (table === 'route_comments') {
            return Promise.resolve({
              data: [{ route_id: 'r-comment', created_at: '2025-06-10T10:00:00Z' }],
              error: null,
            });
          }
          return Promise.resolve({
            data: [{ route_id: 'r-done', completed_at: '2025-06-12T10:00:00Z' }],
            error: null,
          });
        },
      };
    },
  };

  const manyIds = Array.from({ length: 80 }, (_, i) => `r-${i}`);
  const activity = await loadScopedRouteActivity(fakeClient as never, ['r-comment', 'r-done', ...manyIds]);

  assert.equal(queries.length, 2);
  for (const q of queries) {
    assert.equal(q.idsLen, HOME_ACTIVITY_CHUNK_SIZE);
    assert.equal(q.limitVal, HOME_ACTIVITY_MAX_ROWS);
    assert.doesNotMatch(q.fields, /content|user_id/i);
  }
  assert.equal(activity['r-comment']?.kind, 'comment');
  assert.equal(activity['r-done']?.kind, 'completed');

  // Verify Route Board ordering places fresher activity ahead of older routes.
  const routes = [
    makeRoute('r-old', PHOENIX.lat, PHOENIX.lng, '2025-01-01T00:00:00Z'),
    makeRoute('r-comment', PHOENIX.lat + 0.05, PHOENIX.lng, '2025-01-02T00:00:00Z'),
    makeRoute('r-done', PHOENIX.lat + 0.1, PHOENIX.lng, '2025-01-03T00:00:00Z'),
  ];
  const board = selectHomeRoutes(routes, PHOENIX, buildScopedActivityMap(
    [{ route_id: 'r-comment', created_at: '2025-06-10T10:00:00Z' }],
    [{ route_id: 'r-done', completed_at: '2025-06-12T10:00:00Z' }],
  )).board;
  assert.deepEqual(board.map((r) => r.id), ['r-done', 'r-comment', 'r-old']);

  // Anon RLS denial (42501) degrades gracefully to empty activity without failing Home.
  const rlsClient = {
    from() {
      return {
        select() { return this; },
        in() { return this; },
        order() { return this; },
        limit() { return Promise.resolve({ data: null, error: { code: '42501', message: 'denied' } }); },
      };
    },
  };
  const emptyActivity = await loadScopedRouteActivity(rlsClient as never, ['r-old']);
  assert.deepEqual(emptyActivity, {});
});

test('loadOwnHomeCollections scopes strictly to user_id in capped batches and tracks truncation', async () => {
  const filters: Array<{ table: string; eqCol: string; eqVal: string; start: number; end: number }> = [];
  const fakeClient = {
    from(table: string) {
      let eqCol = '';
      let eqVal = '';
      return {
        select() { return this; },
        eq(c: string, v: string) { eqCol = c; eqVal = v; return this; },
        order() { return this; },
        range(start: number, end: number) {
          filters.push({ table, eqCol, eqVal, start, end });
          if (table === 'route_bookmarks') {
            return Promise.resolve({
              data: [
                { id: 'b1', route_id: 'fav-1' },
                { id: 'b2', route_id: 'fav-1' },
                { id: 'b3', route_id: 'fav-2' },
              ],
              error: null,
            });
          }
          if (table === 'completed_routes') {
            return Promise.resolve({
              data: [{ id: 'c1', route_id: 'done-1', user_id: 'user-a', completed_at: '2025-05-01T00:00:00Z' }],
              error: null,
            });
          }
          return Promise.resolve({
            data: [{ id: 'rt1', route_id: 'fav-2', rating: false, rating_type: 'down' }],
            error: null,
          });
        },
      };
    },
  };

  const result = await loadOwnHomeCollections(fakeClient as never, 'user-a', { maxIds: 3 });
  assert.equal(filters.length, 3);
  for (const f of filters) {
    assert.equal(f.eqCol, 'user_id');
    assert.equal(f.eqVal, 'user-a');
    assert.equal(f.start, 0);
    assert.equal(f.end, 2);
  }
  assert.deepEqual(result.bookmarkIds, ['fav-1', 'fav-2']);
  assert.equal(result.completions.length, 1);
  assert.equal(result.ratings[0].value, -1);
  assert.equal(result.truncated, true);
});

test('merge helpers preserve collections/details across origin changes and block stale user commits', () => {
  const phxNearby = makeRoute('phx-1', PHOENIX.lat, PHOENIX.lng);
  const favRoute = makeRoute('fav-far', TUCSON.lat, TUCSON.lng);
  const detailRoute = { ...makeRoute('det-1', PHOENIX.lat + 0.01, PHOENIX.lng), description: 'FULL DETAIL' };
  const tucNearby = makeRoute('tuc-1', TUCSON.lat + 0.02, TUCSON.lng);

  let state = makeEmptyState('user-a');
  let buckets = createEmptyHomeRouteBuckets();

  // Load Phoenix nearby
  const step1 = mergeHomeNearbyState(state, buckets, [phxNearby], {
    'phx-1': { lastActivityAt: '2025-06-01T00:00:00Z', kind: 'comment' },
  });
  state = step1.state;
  buckets = step1.buckets;

  // Hydrate far Favorite/My List route + detail route
  const step2 = mergeHomeCollectionRoutes(state, buckets, [favRoute]);
  state = step2.state;
  buckets = step2.buckets;
  state = { ...state, routes: [...state.routes, detailRoute] };
  buckets.detailIds.add('det-1');

  // Switch origin to Tucson: phx-1 is pruned, fav-far & det-1 remain untouched, tuc-1 added.
  const step3 = mergeHomeNearbyState(state, buckets, [tucNearby, { ...detailRoute, description: 'SUMMARY' }], {
    'tuc-1': { lastActivityAt: '2025-06-02T00:00:00Z', kind: 'completed' },
  });
  assert.deepEqual(
    step3.state.routes.map((r) => r.id).sort(),
    ['det-1', 'fav-far', 'tuc-1'],
  );
  assert.equal(step3.state.routes.find((r) => r.id === 'det-1')?.description, 'FULL DETAIL');
  assert.equal(step3.state.serverActivity?.['phx-1'], undefined);
  assert.equal(step3.state.serverActivity?.['tuc-1']?.kind, 'completed');

  // Cross-account stale collection commit must be ignored.
  const staleMerged = mergeHomeOwnCollections(
    step3.state,
    {
      userId: 'user-b',
      bookmarkIds: ['secret-b'],
      completions: [],
      ratings: [],
      truncated: false,
    },
    'user-a',
  );
  assert.equal(staleMerged, step3.state);
  assert.equal(staleMerged.bookmarks['user-b'], undefined);

  // Matching user commits cleanly.
  const ownMerged = mergeHomeOwnCollections(
    step3.state,
    {
      userId: 'user-a',
      bookmarkIds: ['fav-far', 'fav-far'],
      completions: [{ id: 'c1', routeId: 'tuc-1', userId: 'user-a', completedAt: '2025-06-02T00:00:00Z' }],
      ratings: [{ routeId: 'fav-far', userId: 'user-a', value: 1 }],
      truncated: false,
    },
    'user-a',
  );
  assert.deepEqual(ownMerged.bookmarks['user-a'], ['fav-far']);
  assert.equal(ownMerged.completions.length, 1);
  assert.equal(ownMerged.ratings.length, 1);
});

test('Account, AppStore, and Home boot minimally with no global startup path', () => {
  const account = readFileSync('src/components/Account.tsx', 'utf8');
  assert.match(account, /loadMinimalState\(db,\s*user\)/);
  assert.match(account, /scope:\s*'minimal'/);
  assert.doesNotMatch(account, /\bloadState\b/);
  assert.doesNotMatch(account, /useLocation|pathnameRef/);

  const app = readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /<Route path="\*" element=\{<Navigate to="\/" replace \/>\} \/>/);

  const appStore = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.doesNotMatch(appStore, /\bonScopedRoute\b/);
  assert.doesNotMatch(appStore, /\bneedsBlockingHydrate\b/);
  assert.doesNotMatch(appStore, /\binFlightFullLoadRef\b/);
  assert.doesNotMatch(appStore, /Restoring full route catalog/);
  assert.match(appStore, /loadHomeNearbyRoutes/);
  assert.match(appStore, /loadScopedRouteActivity/);
  assert.match(appStore, /loadOwnHomeCollections/);
  assert.match(appStore, /loadRoutesByIds/);
  assert.match(appStore, /if \(isHomeRoute\(pathnameRef\.current\) && !fullLoadedRef\.current\)/);
  assert.match(appStore, /hydratedDetailIdsRef/);
  assert.match(appStore, /invalidateDetailCache/);
  assert.match(appStore, /getRouteEditId\(pathnameRef\.current\)/);
  assert.match(appStore, /removeRouteFromAppState/);
  assert.match(appStore, /editedRouteId: id/);
  assert.match(appStore, /deletedRouteId: id/);
  // Existing RM-102 Explore invariant remains intact.
  assert.match(appStore, /const currentRefreshState[\s\S]*isSearchRoute\(pathnameRef\.current\)[\s\S]*loadOwnProfile/);

  const home = readFileSync('src/pages/Home.tsx', 'utf8');
  assert.match(home, /useRideQueue/);
  assert.match(home, /hydrateHomeRouteIds/);
  assert.match(home, /retryHomeLoad/);
  assert.match(home, /HomePersonalization/);
});

test('ancillaryScope classifies static, moderation, submissions, create/edit, and unknown paths', () => {
  assert.equal(isStaticRoute('/faq'), true);
  assert.equal(isStaticRoute('/faq/'), true);
  assert.equal(isStaticRoute('/terms'), true);
  assert.equal(isStaticRoute('/search'), false);

  assert.equal(isSubmissionsRoute('/submissions'), true);
  assert.equal(isSubmissionsRoute('/submissions/'), true);
  assert.equal(isModerationAdminRoute('/admin/moderation'), true);
  assert.equal(isModerationRoute('/submissions'), true);
  assert.equal(isModerationRoute('/admin/moderation'), true);
  assert.equal(isModerationRoute('/faq'), false);

  assert.equal(isRouteCreateRoute('/routes/new'), true);
  assert.equal(isRouteCreateRoute('/create'), true);
  assert.equal(isRouteCreateRoute('/routes/123/edit'), false);

  assert.equal(getRouteEditId('/routes/abc-123/edit'), 'abc-123');
  assert.equal(getRouteEditId('/routes/route%2042/edit/'), 'route 42');
  assert.equal(getRouteEditId('/routes/new/edit'), null);
  assert.equal(getRouteEditId('/routes/abc-123'), null);
  assert.equal(isRouteEditRoute('/routes/abc-123/edit'), true);
  assert.equal(isRouteEditRoute('/routes/new/edit'), false);

  assert.equal(getAncillaryScopeKind('/faq'), 'static');
  assert.equal(getAncillaryScopeKind('/terms'), 'static');
  assert.equal(getAncillaryScopeKind('/submissions'), 'submissions');
  assert.equal(getAncillaryScopeKind('/admin/moderation'), 'moderation');
  assert.equal(getAncillaryScopeKind('/routes/new'), 'route-create');
  assert.equal(getAncillaryScopeKind('/create'), 'route-create');
  assert.equal(getAncillaryScopeKind('/routes/r1/edit'), 'route-edit');
  assert.equal(getAncillaryScopeKind('/'), null);
  assert.equal(getAncillaryScopeKind('/unknown/path'), null);

  assert.equal(isAncillaryScopedRoute('/faq'), true);
  assert.equal(isAncillaryScopedRoute('/routes/r1/edit'), true);
  assert.equal(isAncillaryScopedRoute('/'), false);

  // Known vs unknown paths.
  for (const known of ['/', '/search', '/routes/r1', '/favorites', '/bookmarks', '/my-list', '/profile', '/leaderboards', '/faq', '/terms', '/submissions', '/admin/moderation', '/routes/new', '/create', '/routes/r1/edit']) {
    assert.equal(isKnownAppRoute(known), true, `expected known: ${known}`);
  }
  assert.equal(isKnownAppRoute('/does-not-exist'), false);
  assert.equal(isKnownAppRoute('/routes/new/edit'), false);
});

test('removeRouteFromAppState purges target route and all linked records without touching others', () => {
  const r1 = makeRoute('r1', PHOENIX.lat, PHOENIX.lng);
  const r2 = makeRoute('r2', TUCSON.lat, TUCSON.lng);
  const state: AppState = {
    ...makeEmptyState('user-a'),
    routes: [r1, r2],
    comments: [
      { id: 'c1', routeId: 'r1', userId: 'user-a', content: 'rm', createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', routeId: 'r2', userId: 'user-a', content: 'keep', createdAt: '2025-01-01T00:00:00Z' },
    ],
    photos: [
      { id: 'p1', routeId: 'r1', url: 'https://example.com/1.jpg', caption: '', uploadedBy: 'user-a', createdAt: '2025-01-01T00:00:00Z' },
      { id: 'p2', routeId: 'r2', url: 'https://example.com/2.jpg', caption: '', uploadedBy: 'user-a', createdAt: '2025-01-01T00:00:00Z' },
    ],
    ratings: [
      { routeId: 'r1', userId: 'user-a', value: 1 },
      { routeId: 'r2', userId: 'user-a', value: -1 },
    ],
    completions: [
      { id: 'comp1', routeId: 'r1', userId: 'user-a', completedAt: '2025-01-01T00:00:00Z' },
      { id: 'comp2', routeId: 'r2', userId: 'user-a', completedAt: '2025-01-01T00:00:00Z' },
    ],
    reports: [
      { id: 'rep1', routeId: 'r1', userId: 'user-a', reason: 'safety', details: 'x', createdAt: '2025-01-01T00:00:00Z' },
      { id: 'rep2', routeId: 'r2', userId: 'user-a', reason: 'safety', details: 'y', createdAt: '2025-01-01T00:00:00Z' },
    ],
    bookmarks: {
      'user-a': ['r1', 'r2'],
      'user-b': ['r1'],
    },
  };

  const next = removeRouteFromAppState(state, 'r1');
  assert.deepEqual(next.routes.map((r) => r.id), ['r2']);
  assert.deepEqual(next.comments.map((c) => c.id), ['c2']);
  assert.deepEqual(next.photos.map((p) => p.id), ['p2']);
  assert.deepEqual(next.ratings.map((r) => r.routeId), ['r2']);
  assert.deepEqual(next.completions.map((c) => c.id), ['comp2']);
  assert.deepEqual(next.reports.map((rep) => rep.id), ['rep2']);
  assert.deepEqual(next.bookmarks, { 'user-a': ['r2'], 'user-b': [] });
});
