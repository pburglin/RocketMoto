import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlannedLoopGpx,
  buildReadyPlannedLoopGpx,
  checkPlannedLoopGpxReadiness,
  clearSavedRidePlans,
  loadSavedRidePlans,
  planMyRide,
  planMyRideWithRouting,
  removeSavedRidePlan,
  resolvePathStatus,
  saveRidePlan,
  type StorageLike,
} from '../src/lib/ridePlanner.ts';
import type { RouteItem } from '../src/types.ts';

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
    tags: ['scenic', 'water', 'curves'],
    roadCache: {
      waypoints: [
        { lat: 33.8548, lng: -112.2735 },
        { lat: 33.861, lng: -112.268 },
      ],
      polyline: '_p~iF~ps|U_ulLnnqC',
      distanceKm: 58,
      durationMinutes: 65,
    },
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
    tags: ['curves', 'mountain', 'scenic'],
    roadCache: {
      waypoints: [
        { lat: 33.9686, lng: -112.7296 },
        { lat: 34.2742, lng: -112.7105 },
      ],
      polyline: '_p~iF~ps|U_ulLnnqC',
      distanceKm: 44.2,
      durationMinutes: 48,
    },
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
    tags: ['dirt', 'desert', 'scenic'],
    trailVerified: true,
    roadCache: {
      waypoints: [
        { lat: 33.892, lng: -112.398 },
        { lat: 33.982, lng: -112.362 },
      ],
      polyline: '_p~iF~ps|U_ulLnnqC',
      distanceKm: 62,
      durationMinutes: 95,
    },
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
    tags: ['dirt', 'forest'],
    trailVerified: false,
    roadCache: {
      waypoints: [
        { lat: 34.4, lng: -111.1 },
        { lat: 34.3, lng: -110.7 },
      ],
      polyline: '_p~iF~ps|U_ulLnnqC',
      distanceKm: 70,
      durationMinutes: 120,
    },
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
    roadCache: {
      waypoints: [
        { lat: 33.85, lng: -112.28 },
        { lat: 33.86, lng: -112.27 },
      ],
      polyline: '_p~iF~ps|U_ulLnnqC',
      distanceKm: 40,
      durationMinutes: 60,
    },
  });

  const savedPaved = CATALOG.find((r) => r.id === 'lake-pleasant-loop')!;
  const approxPaved = CATALOG.find((r) => r.id === 'bartlett-lake')!;
  let callCount = 0;

  const mockOsrmFetch = async (url: string) => {
    callCount += 1;
    assert.ok(url.includes('router.project-osrm.org/route/v1/driving/'));
    return new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [
          {
            distance: 42_000, // 42 km each way
            duration: 2_100, // 35 min each way
            geometry: {
              type: 'LineString',
              coordinates: [
                [-112.2374, 33.5806],
                [-112.255, 33.715],
                [-112.2735, 33.8548],
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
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
    assert.ok(readyGpx.gpxXml.includes('lat="33.715000" lon="-112.255000"'));
    assert.ok(readyGpx.gpxXml.includes('routed via OSRM'));
    assert.equal(readyGpx.gpxXml.includes('[Estimated trail corridor — unverified path]'), false);
  }

  // Unverified trail MUST remain blocked from ready GPX even with OSRM-routed connectors.
  const trailPlan = result.plans.find((p) => p.routeId === 'unverified-local-trail')!;
  assert.equal(trailPlan.connectorsVerified, true);
  assert.equal(trailPlan.pathStatus, 'approximate_corridor');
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
  const detourFetch = async () =>
    new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [
          {
            distance: 95_000,
            duration: 5_400, // 90 min each way
            geometry: {
              type: 'LineString',
              coordinates: [
                [-112.2374, 33.5806],
                [-112.2735, 33.8548],
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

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
  const partialFetch = async () => {
    idx += 1;
    if (idx === 1) {
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              distance: 36_000,
              duration: 1_800,
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-112.2374, 33.5806],
                  [-112.2735, 33.8548],
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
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
