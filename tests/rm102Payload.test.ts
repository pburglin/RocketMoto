import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  buildOriginBoundingBox,
  hydrateRouteRoadCaches,
  loadLocalAlternativeRoutes,
  loadRouteDetailState,
  loadRoutesByIds,
  loadState,
  MAX_HYDRATED_ROAD_CACHE_CANDIDATES,
  readStageCardDetails,
  ROUTE_STAGE_CARD_PROJECTION,
} from '../src/lib/repository.ts';
import type { RouteItem } from '../src/types.ts';

function makeRoute(overrides: Partial<RouteItem> & Pick<RouteItem, 'id' | 'title'>): RouteItem {
  const startPoint = overrides.startPoint ?? { lat: 33.8548, lng: -112.2735 };
  const endPoint = overrides.endPoint ?? { lat: 33.861, lng: -112.268 };
  return {
    stageNumber: '01',
    shortTitle: overrides.title,
    subtitle: 'Scenic route',
    region: 'Maricopa County',
    description: 'Test route',
    roadNotes: 'Verify conditions before riding.',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 1200,
    peakElevationFt: 3200,
    distanceKm: 42,
    durationMinutes: 50,
    waypoints: [startPoint, endPoint],
    startPoint,
    endPoint,
    heroImage: '/yarnell.webp',
    heroObjectPosition: '50% 50%',
    tags: ['scenic', 'curves'],
    createdBy: 'u-author',
    createdAt: '2026-01-01T00:00:00Z',
    baseUpvotes: 10,
    baseDownvotes: 1,
    ...overrides,
  };
}

function makeRpcRouteRow(
  id: string,
  overrides: Partial<{
    lat: number;
    lng: number;
    distanceFromUserKm: number;
    surface: string;
    trailVerified: boolean;
    roadCache: unknown;
    isBookmarked: boolean;
    isCompleted: boolean;
    userVote: number;
  }> = {},
) {
  const lat = overrides.lat ?? 33.8548;
  const lng = overrides.lng ?? -112.2735;
  return {
    id,
    stage_number: 1,
    title: `Route ${id}`,
    description: 'Local ride',
    start_point: { type: 'Point', coordinates: [lng, lat] },
    end_point: { type: 'Point', coordinates: [lng + 0.05, lat + 0.05] },
    distance: 40,
    duration: '00:45:00',
    created_by: 'u-other',
    created_at: '2026-02-01T00:00:00Z',
    upvotes: 12,
    downvotes: 2,
    route_tags: [{ tag: 'scenic' }],
    details: {
      surface: overrides.surface ?? 'paved',
      region: 'Maricopa County',
      waypoints: [
        { lat, lng },
        { lat: lat + 0.05, lng: lng + 0.05 },
      ],
      ...(overrides.trailVerified !== undefined ? { trailVerified: overrides.trailVerified } : {}),
      ...(overrides.roadCache !== undefined ? { roadCache: overrides.roadCache } : {}),
    },
    distance_from_user_km: overrides.distanceFromUserKm ?? 25,
    is_bookmarked: overrides.isBookmarked ?? true,
    is_completed: overrides.isCompleted ?? true,
    user_vote: overrides.userVote ?? 1,
  };
}

test('ROUTE_STAGE_CARD_PROJECTION projects card keys and excludes heavy GPX/elevation/road blobs', () => {
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /\broute_id\b/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /short_title:details->shortTitle/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /waypoints:details->waypoints/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /trail_verified:details->trailVerified/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /direction:details->direction/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /surface:details->surface/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /difficulty:details->difficulty/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /elevation_gain_ft:details->elevationGainFt/);
  assert.match(ROUTE_STAGE_CARD_PROJECTION, /peak_elevation_ft:details->peakElevationFt/);

  assert.doesNotMatch(ROUTE_STAGE_CARD_PROJECTION, /preservedTrack/);
  assert.doesNotMatch(ROUTE_STAGE_CARD_PROJECTION, /elevationProfile/);
  assert.doesNotMatch(ROUTE_STAGE_CARD_PROJECTION, /roadCache/);
  assert.doesNotMatch(ROUTE_STAGE_CARD_PROJECTION, /roadGeometry/);
  assert.doesNotMatch(ROUTE_STAGE_CARD_PROJECTION, /(^|,)details(,|$)/);
});

test('readStageCardDetails maps projected snake_case fields, keeps falsy booleans/zeros, and strips heavy raw details', () => {
  const projected = readStageCardDetails({
    route_id: 'r1',
    short_title: 'Yarnell',
    subtitle: null,
    region: 'Yavapai',
    surface: 'gravel',
    difficulty: 'Backcountry',
    elevation_gain_ft: 0,
    peak_elevation_ft: 4800,
    has_custom_artwork: false,
    trail_verified: false,
    direction: 'one_way',
    waypoints: [
      { lat: 34.0, lng: -112.7 },
      { lat: 34.2, lng: -112.7 },
    ],
  });

  assert.equal(projected.shortTitle, 'Yarnell');
  assert.equal('subtitle' in projected, false);
  assert.equal(projected.region, 'Yavapai');
  assert.equal(projected.surface, 'gravel');
  assert.equal(projected.elevationGainFt, 0);
  assert.equal(projected.peakElevationFt, 4800);
  assert.equal(projected.hasCustomArtwork, false);
  assert.equal(projected.trailVerified, false);
  assert.equal(projected.direction, 'one_way');
  assert.equal(projected.waypoints?.length, 2);

  const legacy = readStageCardDetails({
    route_id: 'r2',
    details: {
      region: 'Coconino',
      surface: 'mixed',
      preservedTrack: [{ lat: 35, lng: -111 }],
      elevationProfile: [{ distanceKm: 0, elevationFt: 7000 }],
      roadCache: { polyline: '_p~iF~ps|U_ulLnnqC' },
      roadGeometry: [{ lat: 35, lng: -111 }],
    },
  }) as Record<string, unknown>;

  assert.equal(legacy.region, 'Coconino');
  assert.equal(legacy.surface, 'mixed');
  assert.equal('preservedTrack' in legacy, false);
  assert.equal('elevationProfile' in legacy, false);
  assert.equal('roadCache' in legacy, false);
  assert.equal('roadGeometry' in legacy, false);
});

test('loadState and loadRoutesByIds use projected route_stages reads while loadRouteDetailState keeps single-route details', async () => {
  const selectsByTable: Array<{ table: string; fields: string }> = [];
  const routeRow = {
    id: 'r-1',
    title: 'Prescott Loop',
    description: 'Forest ride',
    start_point: { type: 'Point', coordinates: [-112.46, 34.54] },
    end_point: { type: 'Point', coordinates: [-112.31, 34.61] },
    distance: 48,
    duration: '00:55:00',
    created_by: 'u-author',
    created_at: '2026-01-10T00:00:00Z',
    upvotes: 8,
    downvotes: 1,
    route_tags: [{ tag: 'mountain' }],
  };

  const mockClient = {
    from(table: string) {
      let currentFields = '';
      const chain = {
        select(fields: string) {
          currentFields = fields;
          selectsByTable.push({ table, fields });
          return chain;
        },
        order() { return chain; },
        eq() { return chain; },
        not() { return chain; },
        is() { return chain; },
        lt() { return chain; },
        gt() { return chain; },
        in() {
          if (table === 'routes') {
            return Promise.resolve({ data: [routeRow], error: null });
          }
          if (table === 'route_stages') {
            return Promise.resolve({
              data: [
                {
                  route_id: 'r-1',
                  region: 'Yavapai',
                  surface: 'paved',
                  difficulty: 'Technical',
                  trail_verified: true,
                  waypoints: [
                    { lat: 34.54, lng: -112.46 },
                    { lat: 34.61, lng: -112.31 },
                  ],
                },
              ],
              error: null,
            });
          }
          return Promise.resolve({ data: [], error: null });
        },
        maybeSingle: async () => {
          if (table === 'routes') return { data: routeRow, error: null };
          if (table === 'route_stages') {
            return {
              data: {
                details: {
                  region: 'Yavapai',
                  surface: 'paved',
                  preservedTrack: [
                    { lat: 34.54, lng: -112.46 },
                    { lat: 34.61, lng: -112.31 },
                  ],
                  elevationProfile: [
                    { distanceKm: 0, elevationFt: 5000 },
                    { distanceKm: 48, elevationFt: 6200 },
                  ],
                  waypoints: [
                    { lat: 34.54, lng: -112.46 },
                    { lat: 34.61, lng: -112.31 },
                  ],
                },
              },
              error: null,
            };
          }
          if (table === 'users') {
            return {
              data: { location: null, theme: 'dark', distance_unit: 'mi' },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        range: async () => {
          if (table === 'routes') return { data: [routeRow], count: 1, error: null };
          if (table === 'route_stages') {
            assert.equal(currentFields, ROUTE_STAGE_CARD_PROJECTION);
            return {
              data: [
                {
                  route_id: 'r-1',
                  region: 'Yavapai',
                  surface: 'paved',
                  difficulty: 'Technical',
                  trail_verified: true,
                  waypoints: [
                    { lat: 34.54, lng: -112.46 },
                    { lat: 34.61, lng: -112.31 },
                  ],
                },
              ],
              count: 1,
              error: null,
            };
          }
          if (table === 'users') {
            return { data: [{ id: 'u1', username: 'rider', created_at: '2026-01-01T00:00:00Z' }], count: 1, error: null };
          }
          return { data: [], count: 0, error: null };
        },
      };
      return chain;
    },
    rpc: async () => ({ data: null, error: { message: 'Missing', code: 'PGRST202' } }),
  } as unknown as SupabaseClient;

  const user = { id: 'u1', user_metadata: {} } as unknown as User;
  const fullState = await loadState(mockClient, user);
  assert.equal(fullState.routes[0].region, 'Yavapai');
  assert.equal(fullState.routes[0].trailVerified, true);
  assert.equal('preservedTrack' in fullState.routes[0], false);
  assert.equal('elevationProfile' in fullState.routes[0], false);

  const loadStateStageSelect = selectsByTable.find((entry) => entry.table === 'route_stages');
  assert.equal(loadStateStageSelect?.fields, ROUTE_STAGE_CARD_PROJECTION);

  selectsByTable.length = 0;
  const batch = await loadRoutesByIds(mockClient, ['r-1']);
  assert.equal(batch[0].region, 'Yavapai');
  assert.equal(selectsByTable.find((entry) => entry.table === 'route_stages')?.fields, ROUTE_STAGE_CARD_PROJECTION);

  selectsByTable.length = 0;
  const detail = await loadRouteDetailState(mockClient, user, 'r-1');
  assert.ok(detail);
  assert.equal(selectsByTable.find((entry) => entry.table === 'route_stages')?.fields, 'details');
  assert.equal(detail.route.region, 'Yavapai');
  assert.equal('preservedTrack' in detail.route, false);
});

test('buildOriginBoundingBox clamps valid coordinates and rejects invalid inputs', () => {
  const box = buildOriginBoundingBox({ lat: 33.5806, lng: -112.2374 }, 150);
  assert.ok(box);
  assert.ok(box.south < 33.5806 && box.north > 33.5806);
  assert.ok(box.west < -112.2374 && box.east > -112.2374);

  const clamped = buildOriginBoundingBox({ lat: 89.5, lng: 179.5 }, 5000);
  assert.ok(clamped);
  assert.ok(clamped.north <= 90 && clamped.east <= 180);

  assert.equal(buildOriginBoundingBox({ lat: Number.NaN, lng: -112 }, 100), null);
  assert.equal(buildOriginBoundingBox({ lat: 33.5, lng: -112 }, 0), null);
});

test('loadLocalAlternativeRoutes uses bounded Explore RPC, strips private stats, caps limit/radius, and avoids global reads', async () => {
  const touchedTables: string[] = [];
  let capturedRpc = '';
  let capturedArgs: Record<string, unknown> = {};

  const mockClient = {
    from(table: string) {
      touchedTables.push(table);
      throw new Error(`Unexpected direct table query: ${table}`);
    },
    rpc(name: string, args: Record<string, unknown>) {
      capturedRpc = name;
      capturedArgs = args;
      return Promise.resolve({
        data: {
          items: [
            makeRpcRouteRow('r-near', { distanceFromUserKm: 32, roadCache: { polyline: 'strip-me' } }),
            makeRpcRouteRow('r-skip', { distanceFromUserKm: 10 }),
            makeRpcRouteRow('r-far', { distanceFromUserKm: 400 }),
          ],
          total: 88,
          limit: 50,
          offset: 0,
          hasMore: true,
        },
        error: null,
      });
    },
  } as unknown as SupabaseClient;

  const res = await loadLocalAlternativeRoutes(mockClient, {
    origin: { lat: 33.5806, lng: -112.2374 },
    radiusKm: 999,
    surface: 'paved',
    limit: 999,
    excludeIds: ['r-skip'],
  });

  assert.deepEqual(touchedTables, []);
  assert.equal(capturedRpc, 'explore_routes_in_bounds');
  assert.equal(capturedArgs.p_limit, 50);
  assert.equal(capturedArgs.p_max_from_km, 250);
  assert.equal(capturedArgs.p_surface, 'paved');
  assert.equal(capturedArgs.p_hide_completed, false);
  assert.equal(capturedArgs.p_include_map_pins, false);
  assert.equal(res.source, 'rpc_bounds');
  assert.equal(res.total, 88);
  assert.equal(res.truncated, true);
  assert.deepEqual(res.routes.map((r) => r.id), ['r-near']);
  assert.equal(res.routes[0].roadCache, undefined);
  assert.equal('isBookmarked' in (res.routes[0] as unknown as Record<string, unknown>), false);
  assert.equal('isCompleted' in (res.routes[0] as unknown as Record<string, unknown>), false);
  assert.equal('userVote' in (res.routes[0] as unknown as Record<string, unknown>), false);
});

test('loadLocalAlternativeRoutes falls back only to explore_routes_page and handles missing RPCs without table scans', async () => {
  const calls: string[] = [];
  const legacyRpcClient = {
    from(table: string) {
      throw new Error(`Must never scan table ${table}`);
    },
    rpc(name: string) {
      calls.push(name);
      if (name === 'explore_routes_in_bounds') {
        return Promise.resolve({ data: null, error: { message: 'function not found', code: 'PGRST202' } });
      }
      return Promise.resolve({
        data: {
          items: [makeRpcRouteRow('r-legacy', { distanceFromUserKm: 20 })],
          total: 1,
          limit: 30,
          offset: 0,
          hasMore: false,
        },
        error: null,
      });
    },
  } as unknown as SupabaseClient;

  const fallbackRes = await loadLocalAlternativeRoutes(legacyRpcClient, {
    origin: { lat: 33.5806, lng: -112.2374 },
    radiusKm: 100,
  });
  assert.deepEqual(calls, ['explore_routes_in_bounds', 'explore_routes_page']);
  assert.equal(fallbackRes.source, 'rpc_page');
  assert.deepEqual(fallbackRes.routes.map((r) => r.id), ['r-legacy']);

  const noRpcClient = {
    from(table: string) {
      throw new Error(`Must never scan table ${table}`);
    },
    rpc() {
      return Promise.resolve({ data: null, error: { message: 'missing', code: '42883' } });
    },
  } as unknown as SupabaseClient;

  const missingRes = await loadLocalAlternativeRoutes(noRpcClient, {
    origin: { lat: 33.5806, lng: -112.2374 },
  });
  assert.equal(missingRes.source, 'unavailable');
  assert.deepEqual(missingRes.routes, []);

  const aborted = new AbortController();
  aborted.abort();
  const abortedRes = await loadLocalAlternativeRoutes(legacyRpcClient, {
    origin: { lat: 33.5806, lng: -112.2374 },
    signal: aborted.signal,
  });
  assert.equal(abortedRes.source, 'unavailable');
  assert.deepEqual(abortedRes.routes, []);
});

test('hydrateRouteRoadCaches batches a capped candidate set, validates waypoints/polyline, and never sets trailVerified', async () => {
  const manyRoutes = Array.from({ length: 20 }, (_, i) =>
    makeRoute({
      id: `r-${i + 1}`,
      title: `Candidate ${i + 1}`,
      surface: i === 1 ? 'gravel' : 'paved',
      trailVerified: undefined,
      waypoints: [
        { lat: 33.85 + i * 0.001, lng: -112.27 },
        { lat: 33.86 + i * 0.001, lng: -112.26 },
      ],
    }),
  );
  // Pre-seed r-1 with valid cache so it should be skipped from the query.
  manyRoutes[0] = {
    ...manyRoutes[0],
    roadCache: {
      waypoints: manyRoutes[0].waypoints,
      polyline: '_p~iF~ps|U_ulLnnqC',
      distanceKm: 42,
      durationMinutes: 50,
    },
  };

  let requestedIds: string[] = [];
  let queryCount = 0;
  const mockClient = {
    from(table: string) {
      assert.equal(table, 'route_road_cache');
      return {
        select(fields: string) {
          assert.equal(fields, 'route_id,waypoints,polyline,distance_km,duration_minutes');
          return {
            in(col: string, ids: string[]) {
              assert.equal(col, 'route_id');
              queryCount += 1;
              requestedIds = ids;
              return Promise.resolve({
                data: [
                  {
                    route_id: 'r-2',
                    waypoints: manyRoutes[1].waypoints,
                    polyline: '_p~iF~ps|U_ulLnnqC',
                    distance_km: 41.5,
                    duration_minutes: 49,
                  },
                  {
                    // Stale/mismatched waypoints must be rejected
                    route_id: 'r-3',
                    waypoints: [
                      { lat: 30.0, lng: -110.0 },
                      { lat: 30.1, lng: -110.1 },
                    ],
                    polyline: '_p~iF~ps|U_ulLnnqC',
                    distance_km: 40,
                    duration_minutes: 45,
                  },
                ],
                error: null,
              });
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;

  const hydrated = await hydrateRouteRoadCaches(mockClient, manyRoutes, { maxCandidates: 99 });
  assert.equal(queryCount, 1);
  assert.equal(requestedIds.length, MAX_HYDRATED_ROAD_CACHE_CANDIDATES);
  assert.equal(requestedIds.includes('r-1'), false, 'already cached route must be skipped');
  assert.equal(requestedIds.includes('r-2'), true);

  assert.equal(hydrated[1].roadCache?.distanceKm, 41.5);
  assert.equal(hydrated[1].trailVerified, undefined, 'must never infer trailVerified from road cache');
  assert.equal(hydrated[2].roadCache, undefined, 'mismatched waypoint cache must be rejected');

  // Errors degrade cleanly without throwing
  const failingClient = {
    from() {
      return {
        select() {
          return {
            in() {
              return Promise.resolve({ data: null, error: { message: 'timeout', code: '57014' } });
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;

  const unchanged = await hydrateRouteRoadCaches(failingClient, [manyRoutes[1]]);
  assert.equal(unchanged[0].roadCache, undefined);
});

test('RideExtras wires on-demand Explore alternatives and capped road cache hydration before road connectors', () => {
  const source = readFileSync('src/components/RideExtras.tsx', 'utf8');
  assert.match(source, /loadLocalAlternativeRoutes/);
  assert.match(source, /hydrateRouteRoadCaches/);
  assert.match(source, /MAX_HYDRATED_ROAD_CACHE_CANDIDATES/);
  assert.match(source, /alternativesCacheRef\.current\.clear\(\)/);
  assert.match(source, /existingRoutes:\s*candidatePool/);
  assert.doesNotMatch(source, /existingRoutes:\s*state\.routes/);

  const loadIdx = source.indexOf('loadLocalAlternativeRoutes(');
  const hydrateIdx = source.indexOf('hydrateRouteRoadCaches(');
  const routeIdx = source.indexOf('planMyRideWithRouting(');
  assert.ok(loadIdx > 0 && hydrateIdx > loadIdx && routeIdx > hydrateIdx);
});
