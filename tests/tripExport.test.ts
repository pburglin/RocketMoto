import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRIP_EXPORT_PROVENANCE_CONCURRENCY,
  TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE,
  collectUniqueActiveTripRouteIds,
  prepareOwnerTripGpxExport,
} from '../src/lib/tripExport.ts';
import {
  addRideToDay,
  buildGpxFromSharedSnapshot,
  buildSharedTripSnapshot,
  buildTripGpxXml,
  createTrip,
  updateRidePrivateNote,
  updateTripSettings,
} from '../src/lib/tripPlanner.ts';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import type { RouteProvenanceMeta } from '../src/lib/routeConfidence.ts';
import type { LatLng, RouteItem } from '../src/types.ts';

function makeRoute(
  id: string,
  title: string,
  options?: {
    waypoints?: LatLng[];
    roadCache?: RouteItem['roadCache'];
    surface?: RouteItem['surface'];
    difficulty?: RouteItem['difficulty'];
    tags?: RouteItem['tags'];
    trailVerified?: boolean;
  },
): RouteItem {
  const start = options?.waypoints?.[0] ?? { lat: 34.2, lng: -112.7 };
  const end = options?.waypoints?.[options.waypoints.length - 1] ?? { lat: 34.54, lng: -112.46 };
  const waypoints = options?.waypoints ?? [start, { lat: 34.4, lng: -112.5 }, end];
  return {
    id,
    stageNumber: '01',
    title,
    shortTitle: title,
    subtitle: '',
    region: 'Arizona',
    description: '',
    roadNotes: '',
    surface: options?.surface ?? 'paved',
    difficulty: options?.difficulty ?? 'Moderate',
    elevationGainFt: 1200,
    peakElevationFt: 5200,
    distanceKm: 55,
    durationMinutes: 60,
    waypoints,
    startPoint: waypoints[0],
    endPoint: waypoints[waypoints.length - 1],
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: options?.tags ?? ['scenic'],
    createdBy: 'owner-1',
    createdAt: '2026-01-01T00:00:00Z',
    baseUpvotes: 0,
    baseDownvotes: 0,
    trailVerified: options?.trailVerified,
    roadCache: options?.roadCache ?? null,
  };
}

function makeRichTrack(start: LatLng, end: LatLng, extraPoints: number): LatLng[] {
  const pts: LatLng[] = [];
  const total = Math.max(2, extraPoints + 2);
  for (let i = 0; i < total; i += 1) {
    const t = i / (total - 1);
    pts.push({
      lat: Number((start.lat + (end.lat - start.lat) * t).toFixed(5)),
      lng: Number((start.lng + (end.lng - start.lng) * t).toFixed(5)),
    });
  }
  return pts;
}

test('collectUniqueActiveTripRouteIds returns deduplicated IDs in appearance order', () => {
  let trip = createTrip('Dedup Check', { dayCount: 2 });
  const d1 = trip.days[0].id;
  const d2 = trip.days[1].id;
  trip = addRideToDay(trip, d1, 'r2');
  trip = addRideToDay(trip, d1, 'r1');
  trip = addRideToDay(trip, d2, 'r2');
  trip = addRideToDay(trip, d2, 'r3');

  assert.deepEqual(collectUniqueActiveTripRouteIds(trip), ['r2', 'r1', 'r3']);
});

test('prepareOwnerTripGpxExport fetches only unique active routes, hydrates road caches in capped batches, and limits provenance concurrency', async () => {
  const routeCount = 15;
  const catalog = new Map<string, RouteItem>();
  for (let i = 0; i < routeCount; i += 1) {
    const latBase = 34.0 + i * 0.1;
    const wps = [
      { lat: latBase, lng: -112.5 },
      { lat: latBase + 0.05, lng: -112.4 },
    ];
    catalog.set(`r-${i}`, makeRoute(`r-${i}`, `Route ${i}`, { waypoints: wps }));
  }
  // Extra route in catalog that is NOT in the trip
  catalog.set('unused-route', makeRoute('unused-route', 'Unused'));

  let trip = createTrip('Batched Export', { dayCount: 2 });
  for (let i = 0; i < routeCount; i += 1) {
    const dayId = i < 8 ? trip.days[0].id : trip.days[1].id;
    trip = addRideToDay(trip, dayId, `r-${i}`);
  }
  // Repeat r-0 on day 2 to ensure deduplication
  trip = addRideToDay(trip, trip.days[1].id, 'r-0');

  const fetchedRouteIdCalls: string[][] = [];
  const cacheBatchSizes: number[] = [];
  let inFlightProvenance = 0;
  let maxInFlightProvenance = 0;
  const provenanceIds: string[] = [];

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: new Map(),
    sources: {
      loadRoutesByIds: async (ids) => {
        fetchedRouteIdCalls.push([...ids]);
        return ids.map((id) => catalog.get(id)!).filter(Boolean);
      },
      loadProvenanceMeta: async (routeId) => {
        provenanceIds.push(routeId);
        inFlightProvenance += 1;
        if (inFlightProvenance > maxInFlightProvenance) {
          maxInFlightProvenance = inFlightProvenance;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlightProvenance -= 1;
        return {};
      },
      hydrateRoadCaches: async (routes) => {
        cacheBatchSizes.push(routes.length);
        return routes.map((r) => {
          const dense = makeRichTrack(r.startPoint, r.endPoint, 4);
          return {
            ...r,
            roadCache: {
              waypoints: r.waypoints.map((p) => ({ ...p })),
              polyline: encodePolyline5(dense),
              distanceKm: r.distanceKm,
              durationMinutes: r.durationMinutes,
            },
          };
        });
      },
    },
  });

  assert.equal(result.status, 'ready');
  assert.deepEqual(fetchedRouteIdCalls.flat(), Array.from({ length: routeCount }, (_, i) => `r-${i}`));
  assert.ok(!fetchedRouteIdCalls.flat().includes('unused-route'));

  // Provenance called once per unique active route, bounded by concurrency cap
  assert.equal(provenanceIds.length, routeCount);
  assert.ok(maxInFlightProvenance <= TRIP_EXPORT_PROVENANCE_CONCURRENCY);
  assert.ok(maxInFlightProvenance >= 2);

  // Road cache hydration chunked at TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE (12 + 3)
  assert.deepEqual(cacheBatchSizes, [TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE, routeCount - TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE]);
  assert.equal(result.summary.uniqueRoutes, routeCount);
  assert.equal(result.summary.totalLegs, routeCount + 1);
  assert.equal(result.summary.cachedRoadCount, routeCount + 1);
  assert.equal(result.summary.waypointEstimateCount, 0);
});

test('prepareOwnerTripGpxExport prefers validated preserved GPX > cached road > labeled estimate, preserves order/reversal, and excludes private notes by default', async () => {
  const startA = { lat: 34.1, lng: -112.7 };
  const endA = { lat: 34.2, lng: -112.6 };
  const preservedA = makeRichTrack(startA, endA, 6);
  const cachedGeomA = makeRichTrack(startA, endA, 2);

  const startB = { lat: 34.3, lng: -112.5 };
  const endB = { lat: 34.4, lng: -112.4 };
  const driftedPreservedB = [
    { lat: 34.35, lng: -112.5 }, // > 500m drift from startB
    { lat: 34.38, lng: -112.45 },
    endB,
  ];
  const cachedGeomB = makeRichTrack(startB, endB, 4);

  const startC = { lat: 34.5, lng: -112.3 };
  const endC = { lat: 34.6, lng: -112.2 };

  const routeA = makeRoute('r-a', 'Preserved GPX Route', {
    waypoints: [startA, endA],
    roadCache: {
      waypoints: [startA, endA],
      polyline: encodePolyline5(cachedGeomA),
      distanceKm: 20,
      durationMinutes: 25,
    },
  });
  const routeB = makeRoute('r-b', 'Fallback Cached Route', {
    waypoints: [startB, endB],
  });
  const routeC = makeRoute('r-c', 'Sparse Estimate Route', {
    waypoints: [startC, endC],
  });

  const existing = new Map<string, RouteItem>([
    [routeA.id, routeA],
    [routeB.id, routeB],
    [routeC.id, routeC],
  ]);

  const preservedBefore = preservedA.map((p) => ({ ...p }));
  const secretTrip = 'OWNER-SECRET-TRIP-111';
  const secretRide = 'OWNER-SECRET-RIDE-222';

  let trip = createTrip('Precedence Trip');
  trip = updateTripSettings(trip, { privateNote: secretTrip });
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, routeA.id, { route: routeA, reversed: true });
  trip = updateRidePrivateNote(trip, d1, trip.days[0].rides[0].id, secretRide);
  trip = addRideToDay(trip, d1, routeB.id, { route: routeB });
  trip = addRideToDay(trip, d1, routeC.id, { route: routeC });

  const hydratedIds: string[] = [];
  const provenanceMap = new Map<string, RouteProvenanceMeta>([
    [routeA.id, { preservedTrack: preservedA, importedFromGpx: true }],
    [routeB.id, { preservedTrack: driftedPreservedB, importedFromGpx: true }],
    [routeC.id, {}],
  ]);

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    sources: {
      loadProvenanceMeta: async (id) => provenanceMap.get(id) ?? {},
      hydrateRoadCaches: async (routes) => {
        for (const r of routes) hydratedIds.push(r.id);
        return routes.map((r) =>
          r.id === routeB.id
            ? {
                ...r,
                roadCache: {
                  waypoints: r.waypoints.map((p) => ({ ...p })),
                  polyline: encodePolyline5(cachedGeomB),
                  distanceKm: 25,
                  durationMinutes: 30,
                },
              }
            : r,
        );
      },
    },
  });

  assert.equal(result.status, 'ready');
  assert.equal(result.includePrivateNotes, false);
  assert.ok(!result.xml.includes(secretTrip));
  assert.ok(!result.xml.includes(secretRide));
  // routeA already had valid preserved GPX, so only routeB and routeC needed road cache hydration
  assert.deepEqual(hydratedIds, [routeB.id, routeC.id]);
  // Original preserved GPX array was not mutated by reversal
  assert.deepEqual(preservedA, preservedBefore);

  assert.equal(result.summary.preservedGpxCount, 1);
  assert.equal(result.summary.cachedRoadCount, 1);
  assert.equal(result.summary.waypointEstimateCount, 1);
  assert.ok(result.warnings.some((w) => /drifted preserved GPX/i.test(w)));

  const trkBlocks = result.xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(trkBlocks.length, 3);

  // Leg 1: preserved GPX reversed (8 pts)
  const trk1Pts = [...trkBlocks[0].matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)" \/>/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
  }));
  assert.equal(trk1Pts.length, preservedA.length);
  assert.deepEqual(trk1Pts[0], endA);
  assert.deepEqual(trk1Pts[trk1Pts.length - 1], startA);
  assert.ok(trkBlocks[0].includes('Preserved original GPX track.'));
  assert.ok(!trkBlocks[0].includes('(Waypoint estimate)'));

  // Leg 2: invalid preserved GPX fell back to hydrated cached road (6 pts)
  const trk2Pts = [...trkBlocks[1].matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)" \/>/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
  }));
  assert.equal(trk2Pts.length, cachedGeomB.length);
  assert.ok(!trkBlocks[1].includes('(Waypoint estimate)'));

  // Leg 3: labeled sparse waypoint estimate (2 pts)
  const trk3Pts = trkBlocks[2].match(/<trkpt /g) ?? [];
  assert.equal(trk3Pts.length, 2);
  assert.ok(trkBlocks[2].includes('(Waypoint estimate)'));
  assert.match(trkBlocks[2], /Estimated sparse waypoint track/);

  // Explicit opt-in includes private notes
  const optIn = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    includePrivateNotes: true,
    sources: {
      loadProvenanceMeta: async (id) => provenanceMap.get(id) ?? {},
    },
  });
  assert.equal(optIn.status, 'ready');
  assert.equal(optIn.includePrivateNotes, true);
  assert.ok(optIn.xml.includes(secretTrip));
  assert.ok(optIn.xml.includes(secretRide));
});

test('prepareOwnerTripGpxExport refuses silent omissions for missing routes or invalid geometry and never connects missing legs', async () => {
  const r1 = makeRoute('r-1', 'Present Start');
  const r3 = makeRoute('r-3', 'Present End', {
    waypoints: [
      { lat: 34.6, lng: -112.1 },
      { lat: 34.7, lng: -112.0 },
    ],
  });
  const routesById = new Map<string, RouteItem>([
    [r1.id, r1],
    [r3.id, r3],
  ]);

  let trip = createTrip('Gap Trip');
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, 'r-1', { route: r1 });
  trip = addRideToDay(trip, d1, 'r-missing');
  trip = addRideToDay(trip, d1, 'r-3', { route: r3 });

  const res = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: routesById,
    sources: {
      loadRoutesByIds: async () => [],
    },
  });
  assert.equal(res.status, 'incomplete');
  assert.equal(res.reason, 'missing_legs');
  assert.deepEqual(res.missingRouteIds, ['r-missing']);
  assert.equal(res.missingLegs.length, 1);
  assert.equal(res.missingLegs[0].rideIndex, 2);

  // Strict buildTripGpxXml also refuses silent omissions
  assert.throws(() => buildTripGpxXml(trip, routesById, { strict: true }), /Missing route/);

  // Non-strict buildTripGpxXml never draws a connector <rte> across the missing middle leg
  const nonStrictXml = buildTripGpxXml(trip, routesById);
  assert.ok(!nonStrictXml.includes('<rte>'));

  // Public share snapshot never hydrates and stays a labeled sparse estimate
  const snap = buildSharedTripSnapshot(trip, routesById);
  const sharedGpx = buildGpxFromSharedSnapshot(snap);
  assert.ok(!sharedGpx.includes('<rte>'));
  assert.ok(sharedGpx.includes('(Waypoint estimate)'));
});

test('prepareOwnerTripGpxExport stops immediately when aborted or stale guard flips', async () => {
  const routes = Array.from({ length: 15 }, (_, i) =>
    makeRoute(`r-${i}`, `Route ${i}`, {
      waypoints: [
        { lat: 34.0 + i * 0.05, lng: -112.5 },
        { lat: 34.02 + i * 0.05, lng: -112.48 },
      ],
    }),
  );
  const existing = new Map(routes.map((r) => [r.id, r]));
  let trip = createTrip('Abort Test');
  for (const r of routes) {
    trip = addRideToDay(trip, trip.days[0].id, r.id, { route: r });
  }

  let current = true;
  let cacheBatchesStarted = 0;

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    isCurrent: () => current,
    sources: {
      hydrateRoadCaches: async (batch) => {
        cacheBatchesStarted += 1;
        // Simulate trip/account/consent change mid-export
        current = false;
        return [...batch];
      },
    },
  });

  assert.equal(result.status, 'cancelled');
  assert.equal(cacheBatchesStarted, 1);

  const controller = new AbortController();
  controller.abort();
  const preAborted = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    signal: controller.signal,
  });
  assert.equal(preAborted.status, 'cancelled');
});

test('RM-003/302: personal export warns on a saved trail bypass, preserves reversed points and keeps shares sparse', async () => {
  const route = makeRoute('trail', 'Trail', { surface: 'gravel', tags: ['dirt'], trailVerified: true });
  const bypass = [route.startPoint, { lat: 34.35, lng: -112.66 }, route.endPoint];
  route.roadCache = { waypoints: route.waypoints, polyline: encodePolyline5(bypass), distanceKm: 45, durationMinutes: 65 };
  const routes = new Map([[route.id, route]]);
  let trip = createTrip('Test');
  trip = addRideToDay(trip, trip.days[0].id, route.id, { route, reversed: true });
  trip = updateRidePrivateNote(trip, trip.days[0].id, trip.days[0].rides[0].id, 'Private ride note');
  const result = await prepareOwnerTripGpxExport({ trip, existingRoutesById: routes });
  assert.equal(result.status, 'ready');
  assert.ok(result.warnings.some(w => /Day 1, ride 1.*Waypoint mismatch/.test(w)));
  assert.match(result.xml, /Waypoint mismatch.*Unverified track/);
  assert.match(result.xml, /<trkpt lat="34.540000"[^]*<trkpt lat="34.350000" lon="-112.660000"[^]*<trkpt lat="34.200000"/);
  assert.doesNotMatch(result.xml, /Private ride note|Waypoint estimate/);
  const shared = buildGpxFromSharedSnapshot(buildSharedTripSnapshot(trip, routes));
  assert.match(shared, /Waypoint estimate/);
  assert.doesNotMatch(shared, /Private ride note|-112.660000|Waypoint mismatch/);
  const original = buildTripGpxXml(trip, routes, {
    provenanceByRouteId: new Map([[route.id, { preservedTrack: route.waypoints }]]),
  });
  assert.match(original, /Preserved original GPX track/);
  assert.doesNotMatch(original, /Waypoint mismatch|-112.660000/);
});
