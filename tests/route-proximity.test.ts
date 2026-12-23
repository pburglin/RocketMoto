import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NEARBY_ROUTE_COLORS,
  POPULAR_NEARBY_LIMIT,
  POPULAR_NEARBY_RADIUS_KM,
  bindDisposableListeners,
  getRoutePoints,
  nearestWaypointPairKm,
  pickMarkerPoint,
  selectPopularNearbyRoutes,
} from '../src/lib/routeProximity.ts';
import type { ComputedRouteStats, LatLng, RouteItem } from '../src/types.ts';

const BASE = { lat: 33.4484, lng: -112.074 };

function makeRoute(id: string, waypoints: LatLng[]): RouteItem {
  return {
    id,
    stageNumber: '01',
    title: `Route ${id}`,
    shortTitle: `Route ${id}`,
    subtitle: '',
    region: '',
    description: '',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 0,
    peakElevationFt: 0,
    distanceKm: 20,
    durationMinutes: 30,
    waypoints,
    startPoint: waypoints[0] ?? BASE,
    endPoint: waypoints[waypoints.length - 1] ?? BASE,
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: ['scenic'],
    createdBy: 'u1',
    createdAt: '2025-01-01T00:00:00Z',
    baseUpvotes: 0,
    baseDownvotes: 0,
  };
}

function makeStats(
  score: number,
  bookmarkCount = 0,
  completionCount = 0,
): ComputedRouteStats {
  return {
    upvotes: Math.max(0, score),
    downvotes: Math.max(0, -score),
    score,
    userVote: 0,
    bookmarkCount,
    isBookmarked: false,
    completionCount,
    isCompleted: false,
    distanceFromUserKm: null,
  };
}

test('nearestWaypointPairKm measures closest pair across all waypoints, not just start/end', () => {
  const viewed = [
    { lat: 33.0, lng: -112.0 },
    { lat: 33.5, lng: -112.0 }, // middle point close to candidate
    { lat: 34.0, lng: -112.0 },
  ];
  const candidate = [
    { lat: 35.0, lng: -111.0 },
    { lat: 33.52, lng: -112.0 }, // ~2.2 km from viewed[1]
    { lat: 36.0, lng: -110.0 },
  ];

  const dist = nearestWaypointPairKm(viewed, candidate);
  assert.ok(dist < 3, `Expected nearest pair < 3 km, got ${dist}`);
  assert.equal(nearestWaypointPairKm([], candidate), Number.POSITIVE_INFINITY);
});

test('selectPopularNearbyRoutes filters self, >50km, duplicates, and returns empty when none qualify', () => {
  assert.equal(POPULAR_NEARBY_RADIUS_KM, 50);
  assert.equal(POPULAR_NEARBY_LIMIT, 5);

  const viewed = makeRoute('viewed', [BASE]);
  const near = makeRoute('near', [{ lat: BASE.lat + 0.1, lng: BASE.lng }]); // ~11 km
  const duplicateNear = makeRoute('near', [{ lat: BASE.lat + 0.1, lng: BASE.lng }]);
  const far = makeRoute('far', [{ lat: BASE.lat + 0.6, lng: BASE.lng }]); // ~66.7 km > 50 km

  const result = selectPopularNearbyRoutes(
    viewed,
    [viewed, near, duplicateNear, far],
    () => makeStats(5),
  );
  assert.deepEqual(result.map((r) => r.route.id), ['near']);

  const empty = selectPopularNearbyRoutes(viewed, [viewed, far], () => makeStats(5));
  assert.deepEqual(empty, []);
});

test('selectPopularNearbyRoutes ranks by score, saves/completions, proximity, then stable ID and caps at 5', () => {
  const viewed = makeRoute('viewed', [BASE]);
  const routes = [
    makeRoute('r-id-b', [{ lat: BASE.lat + 0.05, lng: BASE.lng }]),
    makeRoute('r-id-a', [{ lat: BASE.lat + 0.05, lng: BASE.lng }]),
    makeRoute('r-close', [{ lat: BASE.lat + 0.01, lng: BASE.lng }]),
    makeRoute('r-engaged', [{ lat: BASE.lat + 0.08, lng: BASE.lng }]),
    makeRoute('r-top', [{ lat: BASE.lat + 0.2, lng: BASE.lng }]),
    makeRoute('r-sixth', [{ lat: BASE.lat + 0.02, lng: BASE.lng }]),
    makeRoute('r-seventh', [{ lat: BASE.lat + 0.02, lng: BASE.lng }]),
  ];

  const stats: Record<string, ComputedRouteStats> = {
    'r-top': makeStats(10, 0, 0),
    'r-engaged': makeStats(5, 3, 2), // engagement 5
    'r-close': makeStats(5, 1, 1), // engagement 2, closer than r-id-*
    'r-id-a': makeStats(5, 1, 1), // engagement 2, same dist as r-id-b, ID a < b
    'r-id-b': makeStats(5, 1, 1),
    'r-sixth': makeStats(2, 0, 0),
    'r-seventh': makeStats(1, 0, 0),
  };

  const result = selectPopularNearbyRoutes(viewed, routes, (r) => stats[r.id]);
  assert.equal(result.length, 5);
  assert.deepEqual(
    result.map((r) => r.route.id),
    ['r-top', 'r-engaged', 'r-close', 'r-id-a', 'r-id-b'],
  );
  assert.deepEqual(result.map((r) => r.rank), [1, 2, 3, 4, 5]);
  assert.deepEqual(result.map((r) => r.color), [...NEARBY_ROUTE_COLORS]);
  assert.equal(result.every((r) => r.isApproximate), true);
});

test('getRoutePoints uses stored roadGeometry when available and falls back to approximate waypoints', () => {
  const withWaypoints = makeRoute('wp', [BASE, { lat: BASE.lat + 0.1, lng: BASE.lng }]);
  const wpRes = getRoutePoints(withWaypoints);
  assert.equal(wpRes.isApproximate, true);
  assert.equal(wpRes.points.length, 2);

  const withRoad = {
    ...withWaypoints,
    roadGeometry: [BASE, { lat: BASE.lat + 0.05, lng: BASE.lng + 0.01 }, { lat: BASE.lat + 0.1, lng: BASE.lng }],
  };
  const roadRes = getRoutePoints(withRoad);
  assert.equal(roadRes.isApproximate, false);
  assert.equal(roadRes.points.length, 3);

  const midPt = pickMarkerPoint(roadRes.points);
  assert.ok(midPt);
  assert.ok(Math.abs(midPt.lat - roadRes.points[1].lat) < 1e-5);
  assert.ok(Math.abs(midPt.lng - roadRes.points[1].lng) < 1e-5);
  assert.equal(pickMarkerPoint([]), null);
});

test('bindDisposableListeners detaches all map listeners cleanly and is idempotent', () => {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  let calls = 0;

  const target = {
    on: (event: string, fn: (...args: unknown[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    off: (event: string, fn: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(fn);
    },
  };

  const handle = bindDisposableListeners([
    { ...target, event: 'click', handler: () => { calls += 1; } },
    { ...target, event: 'mouseover', handler: () => { calls += 10; } },
  ]);

  assert.equal(listeners.get('click')?.size, 1);
  assert.equal(listeners.get('mouseover')?.size, 1);

  for (const fn of listeners.get('click') ?? []) fn();
  assert.equal(calls, 1);

  handle.dispose();
  assert.equal(listeners.get('click')?.size, 0);
  assert.equal(listeners.get('mouseover')?.size, 0);

  // Idempotent on repeat dispose
  handle.dispose();
  for (const fn of listeners.get('click') ?? []) fn();
  assert.equal(calls, 1);
});

test('pickMarkerPoint places 2-point markers at midpoint and avoids shared primary S/E points', () => {
  const start = { lat: 33.0, lng: -112.0 };
  const end = { lat: 33.2, lng: -112.0 };
  const mid = pickMarkerPoint([start, end]);
  assert.ok(mid);
  assert.ok(Math.abs(mid.lat - 33.1) < 1e-4, `Expected midpoint lat ~33.1, got ${mid.lat}`);
  assert.ok(Math.abs(mid.lng - -112.0) < 1e-4);

  // Shared start with primary route: marker must NOT sit on the shared start point
  const avoided = pickMarkerPoint([start, end], [start, { lat: 33.1, lng: -112.0 }]);
  assert.ok(avoided);
  assert.notDeepEqual(avoided, start);
  assert.ok(Math.abs(avoided.lat - 33.1) > 0.01, `Expected marker to dodge primary end at 33.1, got ${avoided.lat}`);
});

test('RouteDetails places Popular nearby routes after Rider notes, before Photos, resets drafts, and keys map by route ID', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/RouteDetails.tsx'),
    'utf8',
  );
  const notesIdx = source.indexOf('Rider notes');
  const nearbyIdx = source.indexOf('Popular nearby routes');
  const photosIdx = source.indexOf('Photos ({photos.length})');

  assert.ok(notesIdx > 0 && nearbyIdx > notesIdx && photosIdx > nearbyIdx);
  assert.ok(source.includes('popularNearbyRoutes.length > 0'));
  assert.ok(source.includes('key={route.id}'));
  assert.ok(source.includes('onSelectNearbyRoute={handleSelectNearbyRoute}'));
  assert.ok(source.includes('window.scrollTo?.({ top: 0'));
  assert.ok(source.includes('cancelPendingRoute()'));
  assert.ok(source.includes("setCommentText('')"));
  assert.ok(source.includes("setPhotoUrl('')"));
  assert.ok(source.includes("setPhotoCaption('')"));
  assert.ok(source.includes("setReportReason('surface')"));
  assert.ok(source.includes("setReportDetails('')"));
  assert.ok(source.includes('Routes with a waypoint within'));
  assert.ok(source.includes('away'));

  const mapSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/RouteMap.tsx'),
    'utf8',
  );
  assert.ok(mapSource.includes('EMPTY_NEARBY_ROUTES'));
  assert.ok(mapSource.includes('Show nearby routes'));
});
