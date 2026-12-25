import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import {
  buildPlannedLoopGpx,
  buildReadyPlannedLoopGpx,
  checkPlannedLoopGpxReadiness,
  clearSavedRidePlans,
  deserializeSavedRidePlans,
  loadSavedRidePlans,
  planMyRide,
  planMyRideWithRouting,
  reformatPlannedLoopForUnit,
  removeSavedRidePlan,
  resolvePathStatus,
  saveRidePlan,
  type StorageLike,
} from '../src/lib/ridePlanner.ts';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import { ONE_WAY_ROUTE_WARNING } from '../src/lib/trailFidelity.ts';
import { readRoute } from '../src/lib/legacy.ts';
import { readStageCardDetails, ROUTE_STAGE_CARD_PROJECTION } from '../src/lib/repository.ts';
import type { LatLng, RouteItem } from '../src/types.ts';

function makeRoadCache(
  waypoints: LatLng[],
  geometry: LatLng[],
  distanceKm: number,
  durationMinutes: number,
): NonNullable<RouteItem['roadCache']> {
  return {
    waypoints: waypoints.map((p) => ({ lat: p.lat, lng: p.lng })),
    polyline: encodePolyline5(geometry),
    distanceKm,
    durationMinutes,
  };
}

function makeMockOsrmResponse(url: string, distanceMeters: number, durationSeconds: number): Response {
  const coordMatch = url.match(/driving\/([^?]+)/);
  assert.ok(coordMatch, `Expected OSRM coordinates in URL: ${url}`);
  const [fromStr, toStr] = coordMatch[1].split(';');
  const [fromLng, fromLat] = fromStr.split(',').map(Number);
  const [toLng, toLat] = toStr.split(',').map(Number);
  const midLng = Number(((fromLng + toLng) / 2).toFixed(5));
  const midLat = Number(((fromLat + toLat) / 2).toFixed(5));
  return new Response(
    JSON.stringify({
      code: 'Ok',
      routes: [
        {
          distance: distanceMeters,
          duration: durationSeconds,
          geometry: {
            type: 'LineString',
            coordinates: [
              [fromLng, fromLat],
              [midLng, midLat],
              [toLng, toLat],
            ],
          },
        },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function makeRoute(overrides: Partial<RouteItem> & Pick<RouteItem, 'id' | 'title' | 'startPoint' | 'endPoint'>): RouteItem {
  return {
    stageNumber: '01',
    shortTitle: overrides.title,
    subtitle: '',
    region: 'Arizona',
    description: 'Test route',
    roadNotes: 'Verify conditions before riding.',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 1000,
    peakElevationFt: 3000,
    distanceKm: 45,
    durationMinutes: 50,
    waypoints: [overrides.startPoint, overrides.endPoint],
    heroImage: '/yarnell.webp',
    heroObjectPosition: '50% 50%',
    tags: ['scenic', 'curves'],
    createdBy: 'test-user',
    createdAt: '2026-01-01T00:00:00Z',
    baseUpvotes: 10,
    baseDownvotes: 0,
    ...overrides,
  };
}

const PEORIA_ORIGIN = { lat: 33.5806, lng: -112.2374 };

const CATALOG: RouteItem[] = [
  makeRoute({
    id: 'lake-pleasant-loop',
    title: 'Lake Pleasant Loop',
    region: 'Maricopa County',
    surface: 'paved',
    difficulty: 'Moderate',
    distanceKm: 58,
    durationMinutes: 65,
    startPoint: { lat: 33.8548, lng: -112.2735 },
    endPoint: { lat: 33.861, lng: -112.268 },
    waypoints: [
      { lat: 33.8548, lng: -112.2735 },
      { lat: 33.912, lng: -112.295 },
      { lat: 33.861, lng: -112.268 },
    ],
    tags: ['scenic', 'water', 'curves'],
    roadCache: makeRoadCache(
      [
        { lat: 33.8548, lng: -112.2735 },
        { lat: 33.912, lng: -112.295 },
        { lat: 33.861, lng: -112.268 },
      ],
      [
        { lat: 33.8548, lng: -112.2735 },
        { lat: 33.884, lng: -112.289 },
        { lat: 33.912, lng: -112.295 },
        { lat: 33.889, lng: -112.274 },
        { lat: 33.861, lng: -112.268 },
      ],
      58,
      65,
    ),
  }),
  makeRoute({
    id: 'yarnell-hill',
    title: 'Yarnell Hill (AZ-89)',
    region: 'Yavapai County',
    surface: 'paved',
    difficulty: 'Technical',
    distanceKm: 44.2,
    durationMinutes: 48,
    startPoint: { lat: 33.9686, lng: -112.7296 },
    endPoint: { lat: 34.2742, lng: -112.7105 },
    waypoints: [
      { lat: 33.9686, lng: -112.7296 },
      { lat: 34.1625, lng: -112.8513 },
      { lat: 34.2226, lng: -112.7478 },
      { lat: 34.2742, lng: -112.7105 },
    ],
    tags: ['curves', 'mountain', 'scenic'],
    roadCache: makeRoadCache(
      [
        { lat: 33.9686, lng: -112.7296 },
        { lat: 34.1625, lng: -112.8513 },
        { lat: 34.2226, lng: -112.7478 },
        { lat: 34.2742, lng: -112.7105 },
      ],
      [
        { lat: 33.9686, lng: -112.7296 },
        { lat: 34.07, lng: -112.79 },
        { lat: 34.1625, lng: -112.8513 },
        { lat: 34.2226, lng: -112.7478 },
        { lat: 34.2742, lng: -112.7105 },
      ],
      44.2,
      48,
    ),
  }),
  makeRoute({
    id: 'bartlett-lake',
    title: 'Bartlett Lake Road',
    region: 'Tonto National Forest',
    surface: 'paved',
    difficulty: 'Moderate',
    distanceKm: 48,
    durationMinutes: 55,
    startPoint: { lat: 33.8334, lng: -111.9507 },
    endPoint: { lat: 33.8168, lng: -111.6301 },
    tags: ['scenic', 'water', 'curves'],
  }),
  makeRoute({
    id: 'castle-hot-springs',
    title: 'Castle Hot Springs Backcountry',
    region: 'Bradshaw Foothills',
    surface: 'gravel',
    difficulty: 'Backcountry',
    distanceKm: 62,
    durationMinutes: 95,
    startPoint: { lat: 33.892, lng: -112.398 },
    endPoint: { lat: 33.982, lng: -112.362 },
    waypoints: [
      { lat: 33.892, lng: -112.398 },
      { lat: 33.94, lng: -112.385 },
      { lat: 33.982, lng: -112.362 },
    ],
    tags: ['dirt', 'desert', 'scenic'],
    trailVerified: true,
    verifiedAt: '2026-12-01T00:00:00.000Z',
    roadCache: makeRoadCache(
      [
        { lat: 33.892, lng: -112.398 },
        { lat: 33.94, lng: -112.385 },
        { lat: 33.982, lng: -112.362 },
      ],
      [
        { lat: 33.892, lng: -112.398 },
        { lat: 33.918, lng: -112.392 },
        { lat: 33.94, lng: -112.385 },
        { lat: 33.961, lng: -112.371 },
        { lat: 33.982, lng: -112.362 },
      ],
      62,
      95,
    ),
  }),
  makeRoute({
    id: 'unverified-fr300',
    title: 'Unverified Rim Trail',
    region: 'Mogollon Rim',
    surface: 'gravel',
    difficulty: 'Backcountry',
    distanceKm: 70,
    durationMinutes: 120,
    startPoint: { lat: 34.4, lng: -111.1 },
    endPoint: { lat: 34.3, lng: -110.7 },
    waypoints: [
      { lat: 34.4, lng: -111.1 },
      { lat: 34.3, lng: -110.7 },
    ],
    tags: ['dirt', 'forest'],
    trailVerified: false,
    roadCache: makeRoadCache(
      [
        { lat: 34.4, lng: -111.1 },
        { lat: 34.3, lng: -110.7 },
      ],
      [
        { lat: 34.4, lng: -111.1 },
        { lat: 34.35, lng: -110.9 },
        { lat: 34.3, lng: -110.7 },
      ],
      70,
      120,
    ),
  }),
  makeRoute({
    id: 'far-tucson-skyline',
    title: 'Mt. Lemmon Highway',
    region: 'Pima County',
    surface: 'paved',
    difficulty: 'Technical',
    distanceKm: 88,
    durationMinutes: 110,
    startPoint: { lat: 32.2226, lng: -110.9747 },
    endPoint: { lat: 32.443, lng: -110.788 },
    tags: ['mountain', 'curves', 'scenic'],
  }),
];

test('RM-202: four-hour Peoria ride returns up to 3 distinct loops including outbound and return travel', () => {
  const result = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: { name: 'Yamaha Ténéré 700', rangeKm: 320, terrain: ['paved', 'mixed', 'gravel'], skill: 'Intermediate' },
    terrainPreference: 'any',
    roadPreference: 'scenic',
    existingRoutes: CATALOG,
    maxResults: 3,
  });

  assert.equal(result.noMatchReason, null);
  assert.ok(result.plans.length >= 2 && result.plans.length <= 3, `Expected 2-3 plans, got ${result.plans.length}`);

  const ids = new Set(result.plans.map((p) => p.routeId));
  assert.equal(ids.size, result.plans.length, 'Loop suggestions must be distinct');

  for (const plan of result.plans) {
    assert.ok(plan.outboundKm > 0, `${plan.title} should include outbound travel`);
    assert.ok(plan.returnKm > 0, `${plan.title} should include return travel`);
    assert.equal(plan.totalMinutes, plan.outboundMinutes + plan.routeDurationMinutes + plan.returnMinutes);
    assert.ok(plan.totalMinutes <= 240, `${plan.title} exceeded 4-hour budget (${plan.totalMinutes}m)`);
  }

  // Far Tucson route should not fit inside 4 hours with outbound + return connectors.
  assert.equal(ids.has('far-tucson-skyline'), false);
});

test('RM-202: honest no-match state when time budget cannot cover outbound and return travel', () => {
  const result = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 30,
    activeBike: null,
    terrainPreference: 'any',
    roadPreference: 'any',
    existingRoutes: CATALOG,
  });

  assert.equal(result.plans.length, 0);
  assert.ok(result.noMatchReason && result.noMatchReason.includes('30 min'));
  assert.ok(result.closestOption !== null);
  assert.ok(result.closestOption.totalMinutes > 30);
});

test('RM-202: never infers trail verification from a cached path alone', () => {
  const unverified = CATALOG.find((r) => r.id === 'unverified-fr300')!;
  const verified = CATALOG.find((r) => r.id === 'castle-hot-springs')!;
  const savedPaved = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;

  assert.equal(resolvePathStatus(unverified), 'approximate_corridor');
  assert.equal(resolvePathStatus(verified), 'verified_track');
  assert.equal(resolvePathStatus(savedPaved), 'saved_road');
});

test('RM-202: bike terrain and range compatibility filter and flag refuel warnings', () => {
  const streetBikeResult = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: { name: 'Short-Range Naked', rangeKm: 110, terrain: ['paved', 'street'], skill: 'Beginner' },
    terrainPreference: 'any',
    roadPreference: 'any',
    existingRoutes: CATALOG,
  });

  // Gravel routes must be excluded for a paved-only bike.
  for (const plan of streetBikeResult.plans) {
    assert.equal(plan.surface, 'paved');
  }
  const refuelWarned = streetBikeResult.plans.filter((p) => p.rangeStatus === 'refuel_needed');
  assert.ok(refuelWarned.length > 0, 'Short-range bike should trigger refuel warning on long loops');
});

test('RM-202: regeneration cycles distinct options and reports exhaustion honestly', () => {
  const first = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: null,
    terrainPreference: 'paved',
    roadPreference: 'any',
    existingRoutes: CATALOG,
    maxResults: 2,
  });
  assert.equal(first.plans.length, 2);

  const second = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: null,
    terrainPreference: 'paved',
    roadPreference: 'any',
    existingRoutes: CATALOG,
    excludeRouteIds: first.plans.map((p) => p.routeId),
    variantOffset: 1,
    maxResults: 2,
  });
  assert.ok(second.plans.length >= 1);
  assert.ok(second.plans.some((p) => !first.plans.some((f) => f.routeId === p.routeId)));

  const exhausted = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: null,
    terrainPreference: 'paved',
    roadPreference: 'any',
    existingRoutes: CATALOG,
    excludeRouteIds: ['lake-pleasant-loop', 'yarnell-hill', 'bartlett-lake'],
    variantOffset: 2,
    maxResults: 2,
  });
  assert.equal(exhausted.exhaustedVariations, true);
  assert.ok(exhausted.plans.length > 0);
});

test('RM-202: saving, deleting, clearing plans and GPX export work cleanly', () => {
  const storage = makeMemoryStorage();
  const res = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: null,
    terrainPreference: 'paved',
    roadPreference: 'any',
    existingRoutes: CATALOG,
  });
  const firstPlan = res.plans[0];
  assert.ok(firstPlan);

  const afterSave = saveRidePlan(firstPlan, 'rider-1', storage);
  assert.equal(afterSave.length, 1);
  assert.equal(loadSavedRidePlans('rider-1', storage).length, 1);
  // Account isolation check: different scope sees empty saved list
  assert.equal(loadSavedRidePlans('rider-2', storage).length, 0);

  const gpx = buildPlannedLoopGpx(firstPlan);
  assert.ok(gpx.includes('<gpx version="1.1"'));
  assert.ok(gpx.includes('<trkpt'));
  assert.ok(gpx.includes('Connectors are straight-line estimates'));

  removeSavedRidePlan(afterSave[0].id, 'rider-1', storage);
  assert.equal(loadSavedRidePlans('rider-1', storage).length, 0);

  saveRidePlan(firstPlan, 'rider-1', storage);
  clearSavedRidePlans('rider-1', storage);
  assert.equal(loadSavedRidePlans('rider-1', storage).length, 0);
});

test('RM-202: straight-line connectors are never marked verified or ready GPX', () => {
  const res = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: { name: 'Yamaha Ténéré 700', rangeKm: 320, terrain: ['paved', 'mixed', 'gravel'], skill: 'Intermediate' },
    terrainPreference: 'any',
    roadPreference: 'any',
    existingRoutes: CATALOG,
  });

  assert.equal(res.routingStatus, 'not_run');
  assert.ok(res.routingMessage && res.routingMessage.toLowerCase().includes('straight-line'));
  assert.ok(res.plans.length > 0);

  for (const plan of res.plans) {
    assert.equal(plan.connectorsVerified, false);
    assert.equal(plan.outboundConnectorStatus, 'estimated');
    assert.equal(plan.returnConnectorStatus, 'estimated');
    assert.equal(plan.connectorProvider, 'straight_line_estimate');
    assert.equal(plan.gpxReady, false);
    assert.ok(plan.gpxBlockedReasons.length > 0);

    const ready = buildReadyPlannedLoopGpx(plan);
    assert.equal(ready.ok, false);
    if (!ready.ok) {
      assert.ok(ready.reasons.some((r) => r.toLowerCase().includes('straight-line')));
    }

    const draftGpx = buildPlannedLoopGpx(plan);
    assert.ok(draftGpx.includes('[Estimated trail corridor — unverified path]'));
    assert.ok(draftGpx.includes('Connectors are straight-line estimates'));
  }

  const storage = makeMemoryStorage();
  const saved = saveRidePlan(res.plans[0], 'rider-audit', storage);
  assert.equal(saved[0].connectorsVerified, false);
  assert.equal(saved[0].gpxReady, false);
  assert.equal(saved[0].outboundConnectorStatus, 'estimated');
});

test('RM-202: resolvePathStatus rejects malformed roadCache polylines', () => {
  const badPaved = makeRoute({
    id: 'bad-paved',
    title: 'Bad Cache Paved',
    surface: 'paved',
    startPoint: { lat: 33.8, lng: -112.2 },
    endPoint: { lat: 33.9, lng: -112.2 },
    roadCache: {
      waypoints: [
        { lat: 33.8, lng: -112.2 },
        { lat: 33.9, lng: -112.2 },
      ],
      polyline: '!!!invalid!!!',
      distanceKm: 12,
      durationMinutes: 15,
    },
  });
  const badTrail = makeRoute({
    id: 'bad-trail',
    title: 'Bad Cache Trail',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: true,
    verifiedAt: '2026-12-01T00:00:00.000Z',
    startPoint: { lat: 33.8, lng: -112.2 },
    endPoint: { lat: 33.9, lng: -112.2 },
    roadCache: {
      waypoints: [
        { lat: 33.8, lng: -112.2 },
        { lat: 33.9, lng: -112.2 },
      ],
      polyline: '!!!invalid!!!',
      distanceKm: 12,
      durationMinutes: 15,
    },
  });

  assert.equal(resolvePathStatus(badPaved), 'approximate_corridor');
  assert.equal(resolvePathStatus(badTrail), 'approximate_corridor');
});

test('RM-202: planMyRideWithRouting routes real connectors, updates budget, and gates ready GPX strictly', async () => {
  const unverifiedLocalTrail = makeRoute({
    id: 'unverified-local-trail',
    title: 'Unverified Local Dirt',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: false,
    distanceKm: 40,
    durationMinutes: 60,
    startPoint: { lat: 33.85, lng: -112.28 },
    endPoint: { lat: 33.86, lng: -112.27 },
    waypoints: [
      { lat: 33.85, lng: -112.28 },
      { lat: 33.86, lng: -112.27 },
    ],
    roadCache: makeRoadCache(
      [
        { lat: 33.85, lng: -112.28 },
        { lat: 33.86, lng: -112.27 },
      ],
      [
        { lat: 33.85, lng: -112.28 },
        { lat: 33.855, lng: -112.275 },
        { lat: 33.86, lng: -112.27 },
      ],
      40,
      60,
    ),
  });

  const savedPaved = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;
  const approxPaved = CATALOG.find((r) => r.id === 'bartlett-lake')!;
  let callCount = 0;

  const mockOsrmFetch = async (url: string) => {
    callCount += 1;
    assert.ok(url.includes('router.project-osrm.org/route/v1/driving/'));
    return makeMockOsrmResponse(url, 42_000, 2_100);
  };

  const result = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 240,
      activeBike: { name: 'ADV 700', rangeKm: 160, terrain: ['paved', 'mixed', 'gravel'], skill: 'Advanced' },
      terrainPreference: 'any',
      roadPreference: 'any',
      existingRoutes: [savedPaved, unverifiedLocalTrail, approxPaved],
      maxResults: 3,
    },
    { fetchImpl: mockOsrmFetch as typeof fetch, nowIso: '2026-12-24T17:00:00.000Z' },
  );

  assert.equal(callCount, 6);
  assert.equal(result.routingStatus, 'routed');
  assert.equal(result.routedAt, '2026-12-24T17:00:00.000Z');
  assert.equal(result.plans.length, 3);

  const savedPlan = result.plans.find((p) => p.routeId === 'lake-pleasant-loop')!;
  assert.equal(savedPlan.pathStatus, 'saved_road');
  assert.equal(savedPlan.reusesVerifiedPath, false);
  assert.equal(savedPlan.connectorsVerified, true);
  assert.equal(savedPlan.connectorProvider, 'OSRM');
  assert.equal(savedPlan.outboundKm, 42);
  assert.equal(savedPlan.returnKm, 42);
  assert.equal(savedPlan.outboundMinutes, 35);
  assert.equal(savedPlan.returnMinutes, 35);
  assert.equal(savedPlan.totalMinutes, 35 + 65 + 35);
  assert.equal(savedPlan.totalDistanceKm, 42 + 58 + 42); // 142 km > 85% of 160 km (136 km)
  assert.equal(savedPlan.rangeStatus, 'refuel_needed');
  assert.equal(savedPlan.gpxReady, true);

  const readyGpx = buildReadyPlannedLoopGpx(savedPlan);
  assert.equal(readyGpx.ok, true);
  if (readyGpx.ok) {
    assert.ok(readyGpx.gpxXml.includes('lat="33.71770" lon="-112.25545"') || readyGpx.gpxXml.includes('lat="33.717700" lon="-112.255450"'));
    assert.ok(readyGpx.gpxXml.includes('lat="33.580600" lon="-112.237400"'));
    assert.ok(readyGpx.gpxXml.includes('routed via OSRM'));
    assert.equal(readyGpx.gpxXml.includes('[Estimated trail corridor — unverified path]'), false);
  }

  // Unverified trail MUST remain blocked from ready GPX even with OSRM-routed connectors.
  const trailPlan = result.plans.find((p) => p.routeId === 'unverified-local-trail')!;
  assert.equal(trailPlan.connectorsVerified, true);
  assert.equal(trailPlan.pathStatus, 'approximate_corridor');
  assert.equal(trailPlan.reusesVerifiedPath, false);
  assert.equal(trailPlan.gpxReady, false);
  assert.equal(buildReadyPlannedLoopGpx(trailPlan).ok, false);
  assert.equal(checkPlannedLoopGpxReadiness(trailPlan).ready, false);

  // Approximate paved corridor MUST remain blocked from ready GPX too.
  const approxPlan = result.plans.find((p) => p.routeId === 'bartlett-lake')!;
  assert.equal(approxPlan.gpxReady, false);
  assert.equal(buildReadyPlannedLoopGpx(approxPlan).ok, false);
});

test('RM-202: planMyRideWithRouting rejects loops pushed over budget by real road routing', async () => {
  const savedPaved = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;
  const detourFetch = async (url: string) => makeMockOsrmResponse(url, 95_000, 5_400);

  const result = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 180,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [savedPaved],
    },
    { fetchImpl: detourFetch as typeof fetch },
  );

  assert.equal(result.routingStatus, 'routed');
  assert.equal(result.plans.length, 0);
  assert.ok(result.noMatchReason && result.noMatchReason.includes('180 min'));
  assert.ok(result.closestOption !== null);
  assert.equal(result.closestOption.totalMinutes, 90 + 65 + 90);
});

test('RM-202: planMyRideWithRouting stays honest when OSRM is unavailable, partial, or aborted', async () => {
  const savedPaved = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;

  const offlineRes = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 240,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [savedPaved],
    },
    { fetchImpl: (async () => new Response('down', { status: 503 })) as typeof fetch },
  );
  assert.equal(offlineRes.routingStatus, 'unavailable');
  assert.ok(offlineRes.routingMessage && offlineRes.routingMessage.toLowerCase().includes('unavailable'));
  assert.equal(offlineRes.plans[0].connectorsVerified, false);
  assert.equal(offlineRes.plans[0].gpxReady, false);
  assert.equal(buildReadyPlannedLoopGpx(offlineRes.plans[0]).ok, false);

  let idx = 0;
  const partialFetch = async (url: string) => {
    idx += 1;
    if (idx === 1) {
      return makeMockOsrmResponse(url, 36_000, 1_800);
    }
    return new Response('err', { status: 500 });
  };

  const partialRes = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 240,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [savedPaved],
    },
    { fetchImpl: partialFetch as typeof fetch },
  );
  assert.equal(partialRes.routingStatus, 'partial');
  assert.equal(partialRes.plans[0].connectorsVerified, false);
  assert.equal(partialRes.plans[0].connectorProvider, 'mixed');
  assert.equal(partialRes.plans[0].outboundConnectorStatus, 'routed');
  assert.equal(partialRes.plans[0].returnConnectorStatus, 'estimated');
  assert.equal(partialRes.plans[0].gpxReady, false);
  assert.equal(buildReadyPlannedLoopGpx(partialRes.plans[0]).ok, false);

  const controller = new AbortController();
  controller.abort();
  const abortedRes = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 240,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [savedPaved],
    },
    { signal: controller.signal },
  );
  assert.equal(abortedRes.aborted, true);
  assert.equal(abortedRes.plans.length, 0);
});

test('RM-101/202: saved calculated road is usable but never marked reusesVerifiedPath', () => {
  const baseRoute = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;
  const savedPaved: RouteItem = {
    ...baseRoute,
    id: 'saved-paved-fixture',
    title: 'Saved Paved Fixture',
    surface: 'paved',
    difficulty: 'Moderate',
    trailVerified: false,
  };
  const verifiedTrail: RouteItem = {
    ...baseRoute,
    id: 'verified-trail-fixture',
    title: 'Verified Trail Fixture',
    surface: 'gravel',
    difficulty: 'Moderate',
    trailVerified: true,
    verifiedAt: '2026-12-01T00:00:00.000Z',
  };
  const approxPaved: RouteItem = {
    ...baseRoute,
    id: 'approx-paved-fixture',
    title: 'Approximate Paved Fixture',
    surface: 'paved',
    difficulty: 'Moderate',
    trailVerified: false,
    roadCache: undefined,
  };

  const res = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: { name: 'ADV 700', rangeKm: 320, terrain: ['paved', 'mixed', 'gravel'], skill: 'Advanced' },
    terrainPreference: 'any',
    roadPreference: 'any',
    existingRoutes: [savedPaved, verifiedTrail, approxPaved],
    maxResults: 3,
  });

  const savedPlan = res.plans.find((p) => p.routeId === 'saved-paved-fixture')!;
  const trailPlan = res.plans.find((p) => p.routeId === 'verified-trail-fixture')!;
  const approxPlan = res.plans.find((p) => p.routeId === 'approx-paved-fixture')!;

  assert.equal(savedPlan.pathStatus, 'saved_road');
  assert.equal(savedPlan.reusesVerifiedPath, false);
  assert.ok(savedPlan.compatibilityNotes.some((n) => n.toLowerCase().includes('not trail-verified')));
  assert.ok(savedPlan.score > approxPlan.score);

  assert.equal(trailPlan.pathStatus, 'verified_track');
  assert.equal(trailPlan.reusesVerifiedPath, true);
  assert.ok(trailPlan.score > savedPlan.score);
  assert.equal(trailPlan.score - savedPlan.score, 11);
  assert.equal(savedPlan.score - approxPlan.score, 24);
  assert.deepEqual(
    res.plans.map((p) => p.routeId),
    ['verified-trail-fixture', 'saved-paved-fixture', 'approx-paved-fixture'],
  );

  assert.equal(approxPlan.pathStatus, 'approximate_corridor');
  assert.equal(approxPlan.reusesVerifiedPath, false);
});

test('RM-101/202: stale road caches and mismatched track endpoints are rejected', () => {
  const base = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;
  assert.equal(resolvePathStatus(base), 'saved_road');

  // Moved waypoint beyond 1e-5 tolerance -> stale cache rejected
  const movedWaypoint = {
    ...base,
    waypoints: [
      { lat: base.waypoints[0].lat + 0.002, lng: base.waypoints[0].lng },
      base.waypoints[1],
      base.waypoints[2],
    ],
  };
  assert.equal(resolvePathStatus(movedWaypoint), 'approximate_corridor');

  // Extra shaping waypoint added -> stale cache rejected
  const addedWaypoint = {
    ...base,
    waypoints: [
      base.waypoints[0],
      { lat: 33.89, lng: -112.28 },
      base.waypoints[1],
      base.waypoints[2],
    ],
  };
  assert.equal(resolvePathStatus(addedWaypoint), 'approximate_corridor');

  // Reordered waypoints -> stale cache rejected
  const reorderedWaypoints = {
    ...base,
    waypoints: [...base.waypoints].reverse(),
  };
  assert.equal(resolvePathStatus(reorderedWaypoints), 'approximate_corridor');

  // Negative/NaN cache metrics -> rejected by parseRoadCacheRow
  const badMetrics = {
    ...base,
    roadCache: { ...base.roadCache!, distanceKm: -1 },
  };
  assert.equal(resolvePathStatus(badMetrics), 'approximate_corridor');

  // Matching waypoints signature, but decoded polyline belongs to California -> rejected
  const mismatchedPolyline = {
    ...base,
    roadCache: {
      ...base.roadCache!,
      polyline: '_p~iF~ps|U_ulLnnqC',
    },
  };
  assert.equal(resolvePathStatus(mismatchedPolyline), 'approximate_corridor');

  // Verified trail with stale cache must downgrade to approximate_corridor
  const verifiedTrail = CATALOG.find((r) => r.id === 'castle-hot-springs')!;
  assert.equal(resolvePathStatus(verifiedTrail), 'verified_track');
  assert.equal(
    resolvePathStatus({
      ...verifiedTrail,
      waypoints: [...verifiedTrail.waypoints].reverse(),
    }),
    'approximate_corridor',
  );
});

test('RM-101/202: GPX readiness rejects discontinuous legs, trail bypasses, and false not_needed loops', async () => {
  const savedPaved = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;
  const routedRes = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 240,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [savedPaved],
    },
    { fetchImpl: (async (url: string) => makeMockOsrmResponse(url, 42_000, 2_100)) as typeof fetch },
  );
  const validPlan = routedRes.plans[0];
  assert.equal(validPlan.gpxReady, true);
  assert.equal(buildReadyPlannedLoopGpx(validPlan).ok, true);

  // Outbound leg starts far from origin
  const badOutStart = {
    ...validPlan,
    outboundGeometry: [{ lat: 33.4, lng: -112.0 }, validPlan.startPoint],
  };
  assert.equal(checkPlannedLoopGpxReadiness(badOutStart).ready, false);
  assert.equal(buildReadyPlannedLoopGpx(badOutStart).ok, false);

  // Outbound leg ends far from route start
  const badOutEnd = {
    ...validPlan,
    outboundGeometry: [PEORIA_ORIGIN, { lat: 33.99, lng: -112.5 }],
  };
  assert.equal(checkPlannedLoopGpxReadiness(badOutEnd).ready, false);

  // Return leg starts far from route end (e.g., outbound reused for return)
  const reusedOutboundForReturn = {
    ...validPlan,
    returnGeometry: [...validPlan.outboundGeometry],
  };
  assert.equal(checkPlannedLoopGpxReadiness(reusedOutboundForReturn).ready, false);

  // Return leg does not return to origin
  const badRetEnd = {
    ...validPlan,
    returnGeometry: [validPlan.endPoint, { lat: 33.4, lng: -112.0 }],
  };
  assert.equal(checkPlannedLoopGpxReadiness(badRetEnd).ready, false);

  // Route track does not match start/end points
  const disconnectedTrack = {
    ...validPlan,
    routeTrack: [
      { lat: 34.0, lng: -112.5 },
      { lat: 34.1, lng: -112.6 },
    ],
  };
  assert.equal(checkPlannedLoopGpxReadiness(disconnectedTrack).ready, false);

  // False not_needed connector when origin is distant from route start/end
  const bypassedConnectors = {
    ...validPlan,
    outboundConnectorStatus: 'not_needed' as const,
    returnConnectorStatus: 'not_needed' as const,
  };
  assert.equal(checkPlannedLoopGpxReadiness(bypassedConnectors).ready, false);

  // Trail route attempting to bypass verification via saved_road status
  const trailBypass = {
    ...validPlan,
    surface: 'gravel' as const,
    difficulty: 'Backcountry' as const,
    tags: ['dirt' as const],
    pathStatus: 'saved_road' as const,
  };
  assert.equal(checkPlannedLoopGpxReadiness(trailBypass).ready, false);

  // Missing loop endpoints rejected
  const { origin: _origin, ...missingOrigin } = validPlan;
  void _origin;
  assert.equal(checkPlannedLoopGpxReadiness(missingOrigin).ready, false);

  // planMyRideWithRouting rejects ready GPX when OSRM returns a discontinuous return leg
  const discontinuousFetch = async () =>
    new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [
          {
            distance: 42_000,
            duration: 2_100,
            geometry: {
              type: 'LineString',
              coordinates: [
                [PEORIA_ORIGIN.lng, PEORIA_ORIGIN.lat],
                [-112.25545, 33.7177],
                [savedPaved.startPoint.lng, savedPaved.startPoint.lat],
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  const discRes = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 240,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [savedPaved],
    },
    { fetchImpl: discontinuousFetch as typeof fetch },
  );
  assert.equal(discRes.plans.length, 1);
  assert.equal(discRes.plans[0].gpxReady, false);
  assert.equal(buildReadyPlannedLoopGpx(discRes.plans[0]).ok, false);

  // Closed verified trail loop starting/ending at origin needs no connectors and is GPX-ready
  const loopOrigin = { lat: 33.892, lng: -112.398 };
  const closedTrail = makeRoute({
    id: 'closed-verified-trail',
    title: 'Closed Verified Trail Loop',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: true,
    verifiedAt: '2026-12-01T00:00:00.000Z',
    distanceKm: 30,
    durationMinutes: 60,
    startPoint: loopOrigin,
    endPoint: { lat: 33.8921, lng: -112.3981 },
    waypoints: [
      loopOrigin,
      { lat: 33.94, lng: -112.38 },
      { lat: 33.8921, lng: -112.3981 },
    ],
    roadCache: makeRoadCache(
      [
        loopOrigin,
        { lat: 33.94, lng: -112.38 },
        { lat: 33.8921, lng: -112.3981 },
      ],
      [
        loopOrigin,
        { lat: 33.92, lng: -112.39 },
        { lat: 33.94, lng: -112.38 },
        { lat: 33.91, lng: -112.388 },
        { lat: 33.8921, lng: -112.3981 },
      ],
      30,
      60,
    ),
  });
  const closedRes = planMyRide({
    origin: loopOrigin,
    originLabel: 'Trailhead',
    timeBudgetMinutes: 120,
    activeBike: null,
    terrainPreference: 'gravel',
    roadPreference: 'any',
    existingRoutes: [closedTrail],
  });
  assert.equal(closedRes.plans.length, 1);
  assert.equal(closedRes.plans[0].pathStatus, 'verified_track');
  assert.equal(closedRes.plans[0].reusesVerifiedPath, true);
  assert.equal(closedRes.plans[0].outboundConnectorStatus, 'not_needed');
  assert.equal(closedRes.plans[0].returnConnectorStatus, 'not_needed');
  assert.equal(closedRes.plans[0].gpxReady, true);
  assert.equal(buildReadyPlannedLoopGpx(closedRes.plans[0]).ok, true);
});

test('RM-003/101/202: matched metadata and endpoints cannot mask a bypass in a road or verified trail', async () => {
  const base = CATALOG[0];
  const shortcut = [base.startPoint, base.endPoint];
  for (const surface of ['paved', 'gravel'] as const) {
    const route = {
      ...base, surface, trailVerified: true,
      roadCache: makeRoadCache(base.waypoints, shortcut, 18, 30),
    };
    assert.equal(resolvePathStatus(route), 'approximate_corridor');
    const result = await planMyRideWithRouting({
      origin: PEORIA_ORIGIN, originLabel: 'Peoria', timeBudgetMinutes: 240,
      activeBike: null, terrainPreference: 'any', roadPreference: 'any', existingRoutes: [route],
    }, { fetchImpl: (async (url: string) => makeMockOsrmResponse(url, 42_000, 2_100)) as typeof fetch });
    const plan = result.plans[0];
    assert.equal(plan.gpxReady, false);
    assert.equal(buildReadyPlannedLoopGpx(plan).ok, false);
    assert.deepEqual(plan.routeTrack, base.waypoints);
    assert.match(buildPlannedLoopGpx(plan), /<trkpt/);
    const altered = {
      ...plan, routeTrack: shortcut, gpxReady: true,
      pathStatus: surface === 'paved' ? 'saved_road' as const : 'verified_track' as const,
    };
    const ready = buildReadyPlannedLoopGpx(altered);
    assert.equal(ready.ok, false);
    if (!ready.ok) assert.ok(ready.reasons.some(reason => reason.includes('shaping waypoint')));
  }
});

test('RM-107/202: planned loops preserve optional direction, warn once in GPX, and survive save/reload', async () => {
  const base = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;
  const oneWayRoute: RouteItem = { ...base, direction: 'one_way' };
  const twoWayRoute: RouteItem = { ...base, id: 'two-way-loop', title: 'Two Way Loop', direction: 'out_and_back' };

  const routed = await planMyRideWithRouting(
    {
      origin: PEORIA_ORIGIN,
      originLabel: 'Peoria, AZ',
      timeBudgetMinutes: 240,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [oneWayRoute, twoWayRoute],
      maxResults: 2,
    },
    { fetchImpl: (async (url: string) => makeMockOsrmResponse(url, 42_000, 2_100)) as typeof fetch },
  );

  const oneWayPlan = routed.plans.find((p) => p.routeId === oneWayRoute.id)!;
  const twoWayPlan = routed.plans.find((p) => p.routeId === twoWayRoute.id)!;
  assert.equal(oneWayPlan.direction, 'one_way');
  assert.equal(twoWayPlan.direction, 'out_and_back');

  const draftGpx = buildPlannedLoopGpx(oneWayPlan);
  assert.equal(draftGpx.split(ONE_WAY_ROUTE_WARNING).length - 1, 1);

  const readyGpx = buildReadyPlannedLoopGpx(oneWayPlan);
  assert.equal(readyGpx.ok, true);
  if (readyGpx.ok) {
    assert.equal(readyGpx.gpxXml.split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
  }

  assert.equal(buildPlannedLoopGpx(twoWayPlan).includes(ONE_WAY_ROUTE_WARNING), false);

  const storage = makeMemoryStorage();
  saveRidePlan(oneWayPlan, 'rider-dir', storage);
  const reloaded = loadSavedRidePlans('rider-dir', storage);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].direction, 'one_way');

  // Invalid direction values are dropped on deserialize without failing reload
  const sanitized = deserializeSavedRidePlans(
    JSON.stringify([{ ...reloaded[0], direction: 'invalid_dir' }]),
  );
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].direction, undefined);
});

test('RM-101/107: trail verification requires valid verifiedAt date and rejects importedFromGpx without preserved track', () => {
  const verified = CATALOG.find((r) => r.id === 'castle-hot-springs')!;
  assert.equal(resolvePathStatus(verified), 'verified_track');

  // Missing verifiedAt date -> downgraded to approximate_corridor
  const missingDate: RouteItem = { ...verified, verifiedAt: undefined };
  assert.equal(resolvePathStatus(missingDate), 'approximate_corridor');

  // Invalid verifiedAt date -> downgraded to approximate_corridor
  const invalidDate: RouteItem = { ...verified, verifiedAt: 'not-a-valid-date' };
  assert.equal(resolvePathStatus(invalidDate), 'approximate_corridor');

  // importedFromGpx without preserved points in planner summary -> conservative downgrade
  const importedGpx: RouteItem = { ...verified, importedFromGpx: true };
  assert.equal(resolvePathStatus(importedGpx), 'approximate_corridor');

  const res = planMyRide({
    origin: PEORIA_ORIGIN,
    originLabel: 'Peoria, AZ',
    timeBudgetMinutes: 240,
    activeBike: { name: 'ADV 700', rangeKm: 320, terrain: ['paved', 'mixed', 'gravel'], skill: 'Advanced' },
    terrainPreference: 'gravel',
    roadPreference: 'any',
    existingRoutes: [
      { ...missingDate, id: 'trail-missing-date' },
      { ...invalidDate, id: 'trail-invalid-date' },
      { ...importedGpx, id: 'trail-imported-gpx' },
    ],
    maxResults: 3,
  });

  assert.equal(res.plans.length, 3);
  for (const plan of res.plans) {
    assert.equal(plan.pathStatus, 'approximate_corridor');
    assert.equal(plan.reusesVerifiedPath, false);
    assert.equal(plan.gpxReady, false);
    assert.equal(buildReadyPlannedLoopGpx(plan).ok, false);
  }
  const gpxPlan = res.plans.find((p) => p.routeId === 'trail-imported-gpx')!;
  assert.ok(gpxPlan.warnings.some((w) => w.toLowerCase().includes('imported gpx')));
});

test('RM-101/107: lightweight stage projections and readRoute carry verifiedAt and importedFromGpx without heavy fields', () => {
  assert.ok(ROUTE_STAGE_CARD_PROJECTION.includes('verified_at:details->verifiedAt'));
  assert.ok(ROUTE_STAGE_CARD_PROJECTION.includes('imported_from_gpx:details->importedFromGpx'));
  assert.equal(ROUTE_STAGE_CARD_PROJECTION.includes('preservedTrack'), false);
  assert.equal(ROUTE_STAGE_CARD_PROJECTION.includes('elevationProfile'), false);
  assert.equal(ROUTE_STAGE_CARD_PROJECTION.includes('roadCache'), false);

  const projected = readStageCardDetails({
    route_id: 'r-1',
    trail_verified: true,
    verified_at: '2026-12-01T00:00:00.000Z',
    imported_from_gpx: true,
  });
  assert.equal(projected.trailVerified, true);
  assert.equal(projected.verifiedAt, '2026-12-01T00:00:00.000Z');
  assert.equal(projected.importedFromGpx, true);

  const start = { lat: 33.892, lng: -112.398 };
  const end = { lat: 33.982, lng: -112.362 };
  const row = {
    id: 'r-1',
    title: 'Projected Trail',
    description: 'Test',
    created_by: 'u-1',
    created_at: '2026-01-01T00:00:00.000Z',
    start_point: JSON.stringify({ type: 'Point', coordinates: [start.lng, start.lat] }),
    end_point: JSON.stringify({ type: 'Point', coordinates: [end.lng, end.lat] }),
    distance: 40,
    duration: '01:00:00',
    upvotes: 5,
    downvotes: 0,
    route_tags: [{ tag: 'dirt' }],
  };

  const aligned = readRoute(row, 0, {
    ...projected,
    waypoints: [start, end],
  });
  assert.equal(aligned.trailVerified, true);
  assert.equal(aligned.verifiedAt, '2026-12-01T00:00:00.000Z');
  assert.equal(aligned.importedFromGpx, true);

  // Misaligned waypoints drop stage provenance fields
  const misaligned = readRoute(row, 0, {
    ...projected,
    waypoints: [{ lat: 34.0, lng: -112.0 }, end],
  });
  assert.equal(misaligned.trailVerified, undefined);
  assert.equal(misaligned.verifiedAt, undefined);
  assert.equal(misaligned.importedFromGpx, undefined);
});

test('RM-003: planned loops carry reviewedRoadGuidance into warnings, GPX description, and reformat without duplicates', async () => {
  const geigerWaypoints: LatLng[] = [
    { lat: 39.40631, lng: -119.7402 },
    { lat: 39.3571, lng: -119.6694 },
    { lat: 39.30971, lng: -119.64992 },
  ];
  const geigerRoute = makeRoute({
    id: '6061844f-82e1-4ad3-b67b-af32f10c3855',
    title: 'Geiger Grade',
    region: 'Nevada',
    surface: 'paved',
    difficulty: 'Moderate',
    distanceKm: 18,
    durationMinutes: 25,
    startPoint: geigerWaypoints[0],
    endPoint: geigerWaypoints[2],
    waypoints: geigerWaypoints,
    roadCache: makeRoadCache(
      geigerWaypoints,
      [
        geigerWaypoints[0],
        { lat: 39.381, lng: -119.705 },
        geigerWaypoints[1],
        { lat: 39.333, lng: -119.66 },
        geigerWaypoints[2],
      ],
      18,
      25,
    ),
  });
  const guidanceText = reviewedRoadGuidance(geigerRoute)?.text;
  assert.ok(guidanceText, 'Expected reviewed road guidance for Geiger Grade');

  const renoOrigin = { lat: 39.40631, lng: -119.7402 };
  const routed = await planMyRideWithRouting(
    {
      origin: renoOrigin,
      originLabel: 'Reno, NV',
      timeBudgetMinutes: 180,
      activeBike: null,
      terrainPreference: 'paved',
      roadPreference: 'any',
      existingRoutes: [geigerRoute],
    },
    { fetchImpl: (async (url: string) => makeMockOsrmResponse(url, 18_000, 1_200)) as typeof fetch },
  );

  assert.equal(routed.plans.length, 1);
  const plan = routed.plans[0];
  assert.equal(plan.warnings.filter((w) => w === guidanceText).length, 1);

  const draftGpx = buildPlannedLoopGpx(plan);
  assert.equal(draftGpx.split(guidanceText).length - 1, 1);

  const readyGpx = buildReadyPlannedLoopGpx(plan);
  assert.equal(readyGpx.ok, true);
  if (readyGpx.ok) {
    assert.equal(readyGpx.gpxXml.split(guidanceText).length - 1, 1);
  }

  // Reformatting keeps guidance once
  const reformatted = reformatPlannedLoopForUnit(plan, 'mi');
  assert.equal(reformatted.warnings.filter((w) => w === guidanceText).length, 1);

  // Reformatting a plan with duplicate guidance deduplicates it
  const duplicated = reformatPlannedLoopForUnit(
    { ...plan, warnings: [guidanceText, ...plan.warnings, guidanceText] },
    'km',
  );
  assert.equal(duplicated.warnings.filter((w) => w === guidanceText).length, 1);

  // Reformatting a saved/legacy plan missing guidance restores it once
  const restored = reformatPlannedLoopForUnit({ ...plan, warnings: [] }, 'mi');
  assert.equal(restored.warnings.filter((w) => w === guidanceText).length, 1);

  // Mismatched waypoints must not receive Geiger Grade guidance
  const alteredWaypoints: LatLng[] = [
    geigerWaypoints[0],
    { lat: 39.36, lng: -119.67 },
    geigerWaypoints[2],
  ];
  const alteredRoute = makeRoute({
    ...geigerRoute,
    waypoints: alteredWaypoints,
    roadCache: undefined,
  });
  const alteredRes = planMyRide({
    origin: renoOrigin,
    originLabel: 'Reno, NV',
    timeBudgetMinutes: 180,
    activeBike: null,
    terrainPreference: 'paved',
    roadPreference: 'any',
    existingRoutes: [alteredRoute],
  });
  assert.equal(alteredRes.plans.length, 1);
  assert.equal(alteredRes.plans[0].warnings.includes(guidanceText), false);
  assert.equal(buildPlannedLoopGpx(alteredRes.plans[0]).includes(guidanceText), false);
});
