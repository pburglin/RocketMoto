import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addRideToDay,
  addTripDay,
  addTripStop,
  buildGpxFromSharedSnapshot,
  buildSharedTripSnapshot,
  buildTripGpxXml,
  buildTripShareUrl,
  computeConnectorEstimate,
  computeDayTotals,
  computeFuelGapsForDay,
  computeTripTotals,
  createTrip,
  reconcileSavedTrip,
  extractShareTokenFromSearch,
  generateShareToken,
  getEffectiveRidePoints,
  getLegalReversalGuidance,
  moveRideInDay,
  moveRideToDay,
  removeRideFromDay,
  removeTripDay,
  resolveEffectiveTripTrack,
  sanitizeSnapshotForRecipient,
  sanitizeTripFilename,
  sharedTripClimb,
  toggleRideReversal,
  updateRidePrivateNote,
  updateTripSettings,
  upsertDayConnector,
} from '../src/lib/tripPlanner.ts';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import { ONE_WAY_ROUTE_WARNING } from '../src/lib/trailFidelity.ts';
import type { RouteItem } from '../src/types.ts';

function makeRoute(overrides: Partial<RouteItem> & { id: string; title: string }): RouteItem {
  const start = { lat: 34.2, lng: -112.7 };
  const mid = { lat: 34.4, lng: -112.5 };
  const end = { lat: 34.54, lng: -112.46 };
  return {
    stageNumber: '01',
    shortTitle: overrides.title,
    subtitle: '',
    region: 'Prescott',
    description: '',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 1800,
    peakElevationFt: 5400,
    distanceKm: 60,
    durationMinutes: 65,
    waypoints: [start, mid, end],
    startPoint: start,
    endPoint: end,
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: ['scenic'],
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    baseUpvotes: 0,
    baseDownvotes: 0,
    ...overrides,
  };
}

test('createTrip initializes named multi-day itinerary and clamps tank/reserve ranges', () => {
  const trip = createTrip('  Verde Weekend  ', { dayCount: 2, tankRangeKm: 200, reserveBufferKm: 40 });
  assert.equal(trip.name, 'Verde Weekend');
  assert.equal(trip.days.length, 2);
  assert.equal(trip.days[0].dayNumber, 1);
  assert.equal(trip.days[1].dayNumber, 2);
  assert.equal(trip.tankRangeKm, 200);
  assert.equal(trip.reserveBufferKm, 40);

  const updated = updateTripSettings(trip, { tankRangeKm: 100, reserveBufferKm: 250 });
  assert.ok(updated.reserveBufferKm < updated.tankRangeKm);
});

test('add, reorder, move across days, and remove rides with stale connector pruning', () => {
  const r1 = makeRoute({ id: 'r1', title: 'Yarnell Hill' });
  const r2 = makeRoute({ id: 'r2', title: 'Mingus Pass' });
  const r3 = makeRoute({ id: 'r3', title: 'Oak Creek' });

  let trip = createTrip('Northbound Loop', { dayCount: 2 });
  const d1 = trip.days[0].id;
  const d2 = trip.days[1].id;

  trip = addRideToDay(trip, d1, 'r1', { route: r1 });
  trip = addRideToDay(trip, d1, 'r2', { route: r2 });
  trip = addRideToDay(trip, d1, 'r3', { route: r3 });

  const e1 = trip.days[0].rides[0].id;
  const e2 = trip.days[0].rides[1].id;
  const e3 = trip.days[0].rides[2].id;

  trip = upsertDayConnector(trip, d1, {
    fromRideEntryId: e1,
    toRideEntryId: e2,
    label: 'AZ-89 North',
    distanceKm: 22,
    durationMinutes: 20,
    surfaceNote: 'Paved',
    isEstimate: false,
  });
  assert.equal(trip.days[0].connectors.length, 1);

  // Move e3 to top — e1->e2 is still adjacent!
  trip = moveRideInDay(trip, d1, e3, 'top');
  assert.deepEqual(trip.days[0].rides.map((r) => r.routeId), ['r3', 'r1', 'r2']);
  assert.equal(trip.days[0].connectors.length, 1);

  // Move e1 down — breaks e1->e2 pair, connector must prune cleanly
  trip = moveRideInDay(trip, d1, e1, 'down');
  assert.deepEqual(trip.days[0].rides.map((r) => r.routeId), ['r3', 'r2', 'r1']);
  assert.equal(trip.days[0].connectors.length, 0);

  // Move ride to day 2
  trip = moveRideToDay(trip, d1, d2, e2);
  assert.deepEqual(trip.days[0].rides.map((r) => r.routeId), ['r3', 'r1']);
  assert.deepEqual(trip.days[1].rides.map((r) => r.routeId), ['r2']);

  // Remove ride
  trip = removeRideFromDay(trip, d1, e3);
  assert.deepEqual(trip.days[0].rides.map((r) => r.routeId), ['r1']);

  // Add/remove day renumbers remaining days
  trip = addTripDay(trip, 'Return');
  assert.equal(trip.days.length, 3);
  trip = removeTripDay(trip, d2);
  assert.equal(trip.days.length, 2);
  assert.deepEqual(trip.days.map((d) => d.dayNumber), [1, 2]);
});

test('legal reversal warns appropriately and reverses track waypoints', () => {
  const oneWay = makeRoute({
    id: 'r-ow',
    title: 'One-way Scenic Rim',
    description: 'Posted one-way northbound only.',
  });
  const gravel = makeRoute({
    id: 'r-gravel',
    title: 'Forest Road 300',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
  });
  const paved = makeRoute({ id: 'r-paved', title: 'Beeline Highway', surface: 'paved', difficulty: 'Moderate' });

  assert.match(getLegalReversalGuidance(oneWay), /one-way/i);
  assert.match(getLegalReversalGuidance(gravel), /OHV\/USFS|unpaved/i);
  assert.match(getLegalReversalGuidance(paved), /Verify local/i);
  assert.match(getLegalReversalGuidance(undefined), /unverified/i);

  let trip = createTrip('Reverse Check');
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, gravel.id, { route: gravel });
  const entryId = trip.days[0].rides[0].id;
  trip = toggleRideReversal(trip, d1, entryId, gravel);

  assert.equal(trip.days[0].rides[0].reversed, true);
  assert.ok(trip.days[0].rides[0].legalReversalWarning.length > 0);

  const forwardPts = getEffectiveRidePoints(gravel, false);
  const reversePts = getEffectiveRidePoints(gravel, true);
  assert.deepEqual(reversePts[0], forwardPts[forwardPts.length - 1]);
  assert.deepEqual(reversePts[reversePts.length - 1], forwardPts[0]);
});

test('connector estimates, fuel gap alerts, and daily/trip totals compute accurately', () => {
  const r1 = makeRoute({
    id: 'r1',
    title: 'Leg 1',
    distanceKm: 130,
    durationMinutes: 120,
    elevationGainFt: 2500,
    waypoints: [{ lat: 33.5, lng: -112.1 }, { lat: 34.0, lng: -112.1 }],
    startPoint: { lat: 33.5, lng: -112.1 },
    endPoint: { lat: 34.0, lng: -112.1 },
  });
  const r2 = makeRoute({
    id: 'r2',
    title: 'Leg 2',
    distanceKm: 110,
    durationMinutes: 90,
    elevationGainFt: 1500,
    waypoints: [{ lat: 34.2, lng: -112.1 }, { lat: 34.8, lng: -112.1 }],
    startPoint: { lat: 34.2, lng: -112.1 },
    endPoint: { lat: 34.8, lng: -112.1 },
  });
  const routesById = new Map<string, RouteItem>([[r1.id, r1], [r2.id, r2]]);

  const est = computeConnectorEstimate(r1, false, r2, false);
  assert.equal(est.isEstimate, true);
  assert.ok(est.distanceKm > 20);
  assert.ok(est.durationMinutes >= 5);

  let trip = createTrip('Range Test', { tankRangeKm: 200, reserveBufferKm: 40 });
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, r1.id, { route: r1 });
  trip = addRideToDay(trip, d1, r2.id, { route: r2 });

  const gapsNoFuel = computeFuelGapsForDay(trip.days[0], routesById, 200, 40);
  assert.ok(gapsNoFuel.length >= 1);
  assert.ok(gapsNoFuel.some((g) => g.severity === 'critical'));

  // Add a planned fuel stop between Leg 1 & Leg 2 -> drops cumulative reset
  trip = addTripStop(trip, d1, {
    kind: 'fuel',
    beforeRideEntryId: trip.days[0].rides[1].id,
    label: 'Chevron Black Canyon',
    locationLabel: 'I-17 Exit',
    coords: { lat: 34.07, lng: -112.14 },
    timeLabel: '11:00',
    privateNote: 'PIN 1234',
  });
  const gapsWithFuel = computeFuelGapsForDay(trip.days[0], routesById, 200, 40);
  assert.equal(gapsWithFuel.length, 0);

  const dayTotals = computeDayTotals(trip.days[0], routesById, 200, 40);
  assert.equal(dayTotals.rideDistanceKm, 240);
  assert.equal(dayTotals.elevationGainFt, 4000);
  assert.equal(dayTotals.climbIncomplete, true);
  assert.equal(computeTripTotals(trip, routesById).climbIncomplete, true);
  assert.deepEqual(sharedTripClimb(buildSharedTripSnapshot(trip, routesById)), {
    elevationGainFt: 4000, climbIncomplete: true,
  });
  assert.ok(dayTotals.connectorDistanceKm > 0);
  assert.equal(dayTotals.fuelGapCount, 0);

  const tripTotals = computeTripTotals(trip, routesById);
  assert.equal(tripTotals.dayCount, 1);
  assert.equal(tripTotals.rideCount, 2);
  assert.equal(tripTotals.totalDistanceKm, dayTotals.totalDistanceKm);
});

test('share snapshot and GPX export strictly exclude private notes by default', () => {
  const secretTrip = 'SECRET-TRIP-CODE-991';
  const secretRide = 'SECRET-GATE-442';
  const secretStop = 'SECRET-DOOR-773';

  const r1 = makeRoute({ id: 'r1', title: 'Apache & Salt <River>' });
  const routesById = new Map<string, RouteItem>([[r1.id, r1]]);

  let trip = createTrip('Spring Camp');
  trip = updateTripSettings(trip, { privateNote: secretTrip });
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, r1.id, { route: r1, reversed: true });
  trip = updateRidePrivateNote(trip, d1, trip.days[0].rides[0].id, secretRide);
  trip = addTripStop(trip, d1, {
    kind: 'lodging',
    label: 'Canyon Lodge',
    locationLabel: 'Globe, AZ',
    coords: { lat: 33.3942, lng: -110.7865 },
    timeLabel: '18:00',
    privateNote: secretStop,
  });

  // Default share snapshot excludes all private notes
  const defaultSnap = buildSharedTripSnapshot(trip, routesById);
  const serializedDefault = JSON.stringify(defaultSnap);
  assert.equal(defaultSnap.includePrivateNotes, false);
  assert.ok(!serializedDefault.includes(secretTrip));
  assert.ok(!serializedDefault.includes(secretRide));
  assert.ok(!serializedDefault.includes(secretStop));

  // Explicit opt-in includes them
  const optInSnap = buildSharedTripSnapshot(trip, routesById, { includePrivateNotes: true });
  const serializedOptIn = JSON.stringify(optInSnap);
  assert.equal(optInSnap.includePrivateNotes, true);
  assert.ok(serializedOptIn.includes(secretTrip));
  assert.ok(serializedOptIn.includes(secretRide));
  assert.ok(serializedOptIn.includes(secretStop));

  // Recipient scrubber defensively strips notes if includePrivateNotes is false
  const poisoned = { ...optInSnap, includePrivateNotes: false };
  const scrubbed = sanitizeSnapshotForRecipient(poisoned);
  assert.ok(!JSON.stringify(scrubbed).includes(secretTrip));
  assert.ok(!JSON.stringify(scrubbed).includes(secretRide));
  assert.ok(!JSON.stringify(scrubbed).includes(secretStop));

  // GPX default excludes private notes and escapes XML entities
  const gpxDefault = buildTripGpxXml(trip, routesById);
  assert.ok(gpxDefault.includes('Apache &amp; Salt &lt;River&gt; (Reversed)'));
  assert.ok(gpxDefault.includes('<wpt lat="33.394200" lon="-110.786500">'));
  assert.ok(!gpxDefault.includes(secretTrip));
  assert.ok(!gpxDefault.includes(secretRide));
  assert.ok(!gpxDefault.includes(secretStop));

  // GPX from shared snapshot respects scrubbing
  const sharedGpx = buildGpxFromSharedSnapshot(defaultSnap);
  assert.ok(!sharedGpx.includes(secretTrip));
  assert.ok(sanitizeTripFilename('Spring Camp / 2026!').endsWith('.gpx'));
});

test('share token generation and URL parsing preserve entropy and bounds', () => {
  const tokenA = generateShareToken();
  const tokenB = generateShareToken();
  assert.notEqual(tokenA, tokenB);
  assert.ok(tokenA.length >= 24 && tokenA.length <= 128);
  assert.match(tokenA, /^[A-Za-z0-9_-]+$/);

  const url = buildTripShareUrl('https://rocketmoto.us/', tokenA);
  assert.ok(url.startsWith('https://rocketmoto.us/my-list?trip='));
  const search = new URL(url).search;
  assert.equal(extractShareTokenFromSearch(search), tokenA);
  assert.equal(extractShareTokenFromSearch('?trip=short'), null);
});

test('GPX export preserves validated roadCache geometry, reverses without mutation, and labels sparse fallbacks as estimates', () => {
  const start = { lat: 34.2, lng: -112.7 };
  const mid = { lat: 34.4, lng: -112.5 };
  const end = { lat: 34.54, lng: -112.46 };
  const sparseWaypoints = [start, mid, end];
  const fullGeometry = [
    start,
    { lat: 34.25, lng: -112.66 },
    { lat: 34.33, lng: -112.58 },
    mid,
    { lat: 34.47, lng: -112.48 },
    end,
  ];
  const validPolyline = encodePolyline5(fullGeometry);

  const cachedRoute = makeRoute({
    id: 'r-cached',
    title: 'Cached Full Track',
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: sparseWaypoints.map((p) => ({ ...p })),
      polyline: validPolyline,
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  const staleRoute = makeRoute({
    id: 'r-stale',
    title: 'Stale Cache Route',
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: [start, { lat: 34.41, lng: -112.5 }, end],
      polyline: validPolyline,
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  const missingRoute = makeRoute({
    id: 'r-missing',
    title: 'Missing Cache Route',
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: null,
  });

  const routesById = new Map<string, RouteItem>([
    [cachedRoute.id, cachedRoute],
    [staleRoute.id, staleRoute],
    [missingRoute.id, missingRoute],
  ]);

  const secretTrip = 'PRIVATE-TRIP-NOTE-551';
  const secretRide = 'PRIVATE-RIDE-NOTE-662';
  let trip = createTrip('Geometry GPX Check');
  trip = updateTripSettings(trip, { privateNote: secretTrip });
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, cachedRoute.id, { route: cachedRoute, reversed: true });
  trip = updateRidePrivateNote(trip, d1, trip.days[0].rides[0].id, secretRide);
  trip = addRideToDay(trip, d1, staleRoute.id, { route: staleRoute });
  trip = addRideToDay(trip, d1, missingRoute.id, { route: missingRoute });

  const waypointsBefore = cachedRoute.waypoints.map((p) => ({ ...p }));
  const cacheWaypointsBefore = cachedRoute.roadCache!.waypoints.map((p) => ({ ...p }));

  const gpx = buildTripGpxXml(trip, routesById);

  // Full geometry preserved in reverse order without mutating originals
  assert.deepEqual(cachedRoute.waypoints, waypointsBefore);
  assert.deepEqual(cachedRoute.roadCache!.waypoints, cacheWaypointsBefore);
  assert.ok(!gpx.includes(secretTrip));
  assert.ok(!gpx.includes(secretRide));

  const trkBlocks = gpx.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(trkBlocks.length, 3);

  // Validated reversed track uses full geometry and is not labeled as a sparse estimate
  const cachedTrk = trkBlocks[0];
  assert.ok(cachedTrk.includes('<name>Day 1: Cached Full Track (Reversed)</name>'));
  assert.ok(!cachedTrk.includes('Waypoint estimate'));
  const cachedPts = [...cachedTrk.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)" \/>/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
  }));
  assert.equal(cachedPts.length, fullGeometry.length);
  assert.deepEqual(cachedPts[0], end);
  assert.deepEqual(cachedPts[cachedPts.length - 1], start);

  // Stale cache falls back to sparse waypoints and is explicitly labeled as an estimate
  const staleTrk = trkBlocks[1];
  assert.ok(staleTrk.includes('<name>Day 1: Stale Cache Route (Waypoint estimate)</name>'));
  assert.match(staleTrk, /<desc>[^<]*Estimated sparse waypoint track[^<]*<\/desc>/);
  const stalePts = staleTrk.match(/<trkpt /g) ?? [];
  assert.equal(stalePts.length, sparseWaypoints.length);

  // Missing cache falls back to sparse waypoints and is explicitly labeled as an estimate
  const missingTrk = trkBlocks[2];
  assert.ok(missingTrk.includes('<name>Day 1: Missing Cache Route (Waypoint estimate)</name>'));
  assert.match(missingTrk, /<desc>[^<]*Estimated sparse waypoint track[^<]*<\/desc>/);
  const missingPts = missingTrk.match(/<trkpt /g) ?? [];
  assert.equal(missingPts.length, sparseWaypoints.length);

  // Shared snapshot does not include dense roadCache geometry, preserves privacy, and labels sparse exports
  const snapshot = buildSharedTripSnapshot(trip, routesById);
  assert.equal(snapshot.days[0].rides[0].waypoints.length, sparseWaypoints.length);
  assert.ok(!('roadCache' in snapshot.days[0].rides[0]));
  assert.ok(!JSON.stringify(snapshot).includes(validPolyline));
  assert.ok(!JSON.stringify(snapshot).includes(secretTrip));
  assert.ok(!JSON.stringify(snapshot).includes(secretRide));

  const sharedGpx = buildGpxFromSharedSnapshot(snapshot);
  assert.ok(!sharedGpx.includes(secretTrip));
  assert.ok(!sharedGpx.includes(secretRide));
  const sharedTrkBlocks = sharedGpx.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(sharedTrkBlocks.length, 3);
  for (const trk of sharedTrkBlocks) {
    assert.ok(trk.includes('(Waypoint estimate)'));
    assert.match(trk, /<desc>[^<]*Estimated sparse waypoint track[^<]*<\/desc>/);
  }
});

test('GPX export rejects decoded tracks with invalid coordinates or >500m endpoint drift and marks unverified trail caches', () => {
  const start = { lat: 34.2, lng: -112.7 };
  const mid = { lat: 34.4, lng: -112.5 };
  const end = { lat: 34.54, lng: -112.46 };
  const sparseWaypoints = [start, mid, end];
  const validGeometry = [
    start,
    { lat: 34.3, lng: -112.6 },
    mid,
    { lat: 34.47, lng: -112.48 },
    end,
  ];

  // Shift start by ~1.1 km (> 500 m) while keeping roadCache.waypoints identical
  const driftedStartRoute = makeRoute({
    id: 'r-drift-start',
    title: 'Drifted Start Cache',
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: sparseWaypoints.map((p) => ({ ...p })),
      polyline: encodePolyline5([
        { lat: 34.21, lng: -112.7 },
        { lat: 34.3, lng: -112.6 },
        mid,
        end,
      ]),
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  // Shift end by ~1.1 km (> 500 m) while keeping roadCache.waypoints identical
  const driftedEndRoute = makeRoute({
    id: 'r-drift-end',
    title: 'Drifted End Cache',
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: sparseWaypoints.map((p) => ({ ...p })),
      polyline: encodePolyline5([
        start,
        mid,
        { lat: 34.47, lng: -112.48 },
        { lat: 34.55, lng: -112.46 },
      ]),
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  // Out-of-range coordinates (lat > 90) with matching waypoint metadata
  const invalidCoordRoute = makeRoute({
    id: 'r-invalid-coord',
    title: 'Invalid Coord Cache',
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: sparseWaypoints.map((p) => ({ ...p })),
      polyline: encodePolyline5([
        { lat: 95.0, lng: -112.7 },
        mid,
        end,
      ]),
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  // Unverified trail route with valid matching roadCache geometry
  const unverifiedTrailRoute = makeRoute({
    id: 'r-unverified-trail',
    title: 'Unverified Dirt Track',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: false,
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: sparseWaypoints.map((p) => ({ ...p })),
      polyline: encodePolyline5(validGeometry),
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  // Verified trail route with valid matching roadCache geometry and verification date
  const verifiedTrailRoute = makeRoute({
    id: 'r-verified-trail',
    title: 'Verified Dirt Track',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: true,
    verifiedAt: '2026-12-20T00:00:00Z',
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: sparseWaypoints.map((p) => ({ ...p })),
      polyline: encodePolyline5(validGeometry),
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  const routesById = new Map<string, RouteItem>([
    [driftedStartRoute.id, driftedStartRoute],
    [driftedEndRoute.id, driftedEndRoute],
    [invalidCoordRoute.id, invalidCoordRoute],
    [unverifiedTrailRoute.id, unverifiedTrailRoute],
    [verifiedTrailRoute.id, verifiedTrailRoute],
  ]);

  let trip = createTrip('RM-302 Validation Check');
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, driftedStartRoute.id, { route: driftedStartRoute });
  trip = addRideToDay(trip, d1, driftedEndRoute.id, { route: driftedEndRoute });
  trip = addRideToDay(trip, d1, invalidCoordRoute.id, { route: invalidCoordRoute });
  trip = addRideToDay(trip, d1, unverifiedTrailRoute.id, { route: unverifiedTrailRoute });
  trip = addRideToDay(trip, d1, verifiedTrailRoute.id, { route: verifiedTrailRoute });

  const gpx = buildTripGpxXml(trip, routesById);
  const trkBlocks = gpx.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(trkBlocks.length, 5);

  // Drifted start, drifted end, and invalid coord caches all fall back to sparse estimate
  for (let i = 0; i < 3; i += 1) {
    assert.ok(trkBlocks[i].includes('(Waypoint estimate)'));
    assert.match(trkBlocks[i], /<desc>[^<]*Estimated sparse waypoint track[^<]*<\/desc>/);
    assert.equal((trkBlocks[i].match(/<trkpt /g) ?? []).length, sparseWaypoints.length);
  }

  // Unverified trail keeps valid cached geometry but is marked unverified in description
  const unverifiedTrk = trkBlocks[3];
  assert.ok(!unverifiedTrk.includes('(Waypoint estimate)'));
  assert.match(unverifiedTrk, /<desc>[^<]*Unverified trail path[^<]*<\/desc>/);
  assert.equal((unverifiedTrk.match(/<trkpt /g) ?? []).length, validGeometry.length);

  // Verified trail keeps valid cached geometry and is NOT marked unverified
  const verifiedTrk = trkBlocks[4];
  assert.ok(!verifiedTrk.includes('(Waypoint estimate)'));
  assert.ok(!/unverified/i.test(verifiedTrk));
  assert.equal((verifiedTrk.match(/<trkpt /g) ?? []).length, validGeometry.length);
});

test('two-day climb distinguishes unknown, partial, missing and complete data for owners and recipients', () => {
  const route = makeRoute({ id: 'a', title: 'Ascent', elevationGainFt: 0 });
  const other = makeRoute({ id: 'b', title: 'Return', elevationGainFt: NaN });
  const routes = new Map([[route.id, route], [other.id, other]]);
  let trip = addTripDay(createTrip('Weekend'), 'Sunday');
  trip = addRideToDay(trip, trip.days[0].id, route.id, { route });
  trip = addRideToDay(trip, trip.days[1].id, other.id, { route: other });
  function check(elevationGainFt: number | null, climbIncomplete: boolean) {
    const totals = computeTripTotals(trip, routes);
    assert.equal(totals.elevationGainFt, elevationGainFt);
    assert.equal(totals.climbIncomplete, climbIncomplete);
    assert.deepEqual(sharedTripClimb(buildSharedTripSnapshot(trip, routes)), { elevationGainFt, climbIncomplete });
  }
  check(null, true);
  assert.equal(computeDayTotals(trip.days[0], routes, 200, 40).elevationGainFt, null);
  route.elevationGainFt = 800;
  check(800, true);
  routes.delete(other.id);
  check(800, true);
  routes.set(other.id, { ...other, elevationGainFt: 500 });
  check(1300, false);
  const day = trip.days[1];
  trip = toggleRideReversal(trip, day.id, day.rides[0].id, other);
  check(800, true);
  const legacy = buildSharedTripSnapshot(trip, routes, { includePrivateNotes: true });
  assert.equal(legacy.version, 1);
  assert.equal(legacy.days[1].rides[0].elevationGainFt, 0);
  legacy.days[1].rides[0].elevationGainFt = 500;
  assert.deepEqual(sharedTripClimb(legacy), { elevationGainFt: 800, climbIncomplete: true });
  assert.match(buildGpxFromSharedSnapshot(legacy), /<trkpt/);
});

function fuelTrip() {
  const route = makeRoute({ id: 'repeated', title: 'Circuit', distanceKm: 60 });
  const routes = new Map([[route.id, route]]);
  let trip = createTrip('Fuel check', { dayCount: 2 });
  const [day, other] = trip.days;
  for (let i = 0; i < 4; i++) trip = addRideToDay(trip, day.id, route.id);
  trip = addRideToDay(trip, other.id, route.id);
  const entries = trip.days[0].rides.map(entry => entry.id);
  for (let i = 1; i < entries.length; i++) {
    trip = upsertDayConnector(trip, day.id, {
      fromRideEntryId: entries[i - 1], toRideEntryId: entries[i],
      label: 'Connection', distanceKm: 10, durationMinutes: 15, surfaceNote: '', isEstimate: false,
    });
  }
  const fuel = {
    kind: 'fuel' as const, label: 'Town pumps', locationLabel: 'Main Street',
    coords: null, timeLabel: '10:30', privateNote: 'Private stop note',
  };
  return { trip, dayId: day.id, otherId: other.id, entries, routes, fuel };
}

test('RM-302: only an explicit same-day fuel placement resets the chosen ride entry', () => {
  const { trip, dayId, entries, routes, fuel } = fuelTrip();
  const gaps = (plan: typeof trip) => computeFuelGapsForDay(plan.days[0], routes, 200, 40);
  const legacy = addTripStop(trip, dayId, fuel);
  assert.deepEqual(gaps(legacy).map(g => g.cumulativeSinceFuelKm), [210, 270]);
  for (const placement of [
    { beforeRideEntryId: trip.days[1].rides[0].id },
    { beforeRideEntryId: 'repeated' },
    { beforeRideEntryId: entries[2], kind: 'meetup' as const },
  ]) {
    const unplaced = addTripStop(trip, dayId, { ...fuel, ...placement });
    assert.ok(!('beforeRideEntryId' in unplaced.days[0].stops[0]));
    assert.deepEqual(gaps(unplaced), gaps(legacy));
  }
  const planned = addTripStop(trip, dayId, { ...fuel, beforeRideEntryId: entries[2] });
  assert.deepEqual(gaps(planned), []);
  const late = addTripStop(trip, dayId, { ...fuel, beforeRideEntryId: entries[3] });
  const alerts = gaps(late);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].afterRideEntryId, entries[2]);
  assert.equal(alerts[0].cumulativeSinceFuelKm, 210);
  assert.equal(alerts[0].severity, 'critical');
});

test('RM-302: removing, moving or reversing a ride clears its fuel placement and both adjacent connectors', () => {
  const { trip, dayId, otherId, entries, fuel } = fuelTrip();
  const placed = addTripStop(trip, dayId, { ...fuel, beforeRideEntryId: entries[1] });
  const plan = addTripStop(placed, dayId, { ...fuel, beforeRideEntryId: entries[3] });
  const original = plan.days[0];
  for (const result of [
    removeRideFromDay(plan, dayId, entries[1]),
    moveRideToDay(plan, dayId, otherId, entries[1]),
    toggleRideReversal(plan, dayId, entries[1]),
  ]) {
    const day = result.days[0];
    const { beforeRideEntryId: _target, ...unplaced } = original.stops[0];
    assert.deepEqual(day.stops, [unplaced, original.stops[1]]);
    assert.deepEqual(day.connectors, [original.connectors[2]]);
    assert.equal(result.days[1].stops.length, 0);
  }
  assert.equal(original.stops[0].beforeRideEntryId, entries[1]);
  assert.equal(original.connectors.length, 3);
  assert.deepEqual(moveRideInDay(plan, dayId, entries[1], 'top').days[0].stops, original.stops);
});

test('RM-302: shares retain valid placement without private notes and strip stale placements', () => {
  const { trip, dayId, entries, routes, fuel } = fuelTrip();
  const planned = addTripStop(trip, dayId, { ...fuel, beforeRideEntryId: entries[1] });
  const snapshot = buildSharedTripSnapshot(planned, routes);
  assert.equal(snapshot.days[0].stops[0].beforeRideEntryId, entries[1]);
  assert.ok(!JSON.stringify(snapshot).includes(fuel.privateNote));
  assert.ok(!buildGpxFromSharedSnapshot(snapshot).includes(fuel.privateNote));
  const other = trip.days[1].rides[0].id;
  planned.days[0].stops[0].beforeRideEntryId = other;
  assert.ok(!('beforeRideEntryId' in buildSharedTripSnapshot(planned, routes).days[0].stops[0]));
  const optIn = buildSharedTripSnapshot(planned, routes, { includePrivateNotes: true });
  optIn.days[0].stops[0].beforeRideEntryId = other;
  const clean = sanitizeSnapshotForRecipient(optIn);
  assert.equal(clean.days[0].stops[0].privateNote, fuel.privateNote);
  assert.ok(!('beforeRideEntryId' in clean.days[0].stops[0]));
  assert.ok(!JSON.stringify(sanitizeSnapshotForRecipient({ ...optIn, includePrivateNotes: false })).includes(fuel.privateNote));
});

test('RM-302: both GPX exports label unconfirmed start refuels on the correct ride without inventing waypoints', () => {
  const { trip, dayId, entries, routes, fuel } = fuelTrip();
  let plan = addTripStop(trip, dayId, { ...fuel, label: 'Unplaced fuel' });
  for (const label of ['Pumps & <Cafe>', 'Backup stop']) {
    plan = addTripStop(plan, dayId, { ...fuel, label, beforeRideEntryId: entries[1] });
  }
  for (const xml of [buildTripGpxXml(plan, routes), buildGpxFromSharedSnapshot(buildSharedTripSnapshot(plan, routes))]) {
    assert.doesNotMatch(xml, /<wpt\b|Private stop note|Unplaced fuel|<Cafe>/);
    const tracks = xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
    assert.equal(tracks.length, 5);
    assert.match(tracks[1], /<desc>[^<]*Planned refuel at ride start \(unconfirmed\): Pumps &amp; &lt;Cafe&gt;, Backup stop\.[^<]*<\/desc>/);
    assert.equal(tracks.filter(track => track.includes('Planned refuel')).length, 1);
  }
});

test('RM-302: a delayed insert adopts the saved ID without discarding later edits or changing the submitted share', () => {
  const submitted = createTrip('Morning');
  const snapshot = buildSharedTripSnapshot(submitted, new Map(), { includePrivateNotes: true });
  const current = addTripDay(updateTripSettings(submitted, { name: 'Night', privateNote: 'Later' }));
  const saved = { ...submitted, id: 'persisted', createdAt: '2026-12-26T12:00:00Z' };
  const merged = reconcileSavedTrip(current, submitted, saved);
  assert.deepEqual(merged, { ...current, id: saved.id, createdAt: saved.createdAt });
  assert.equal(merged.days, current.days);
  assert.equal(snapshot.tripName, 'Morning');
  assert.equal(snapshot.days.length, submitted.days.length);
  assert.equal(reconcileSavedTrip(submitted, submitted, saved), saved);
});

test('RM-302: a delayed update keeps newer edits and advances the next save revision only on the submitted trip', () => {
  const submitted = createTrip('Morning');
  const current = updateTripSettings(submitted, { privateNote: 'New note', now: submitted.updatedAt });
  const saved = { ...submitted, revision: 2, updatedAt: '2026-12-26T12:00:00Z' };
  const other = createTrip('Other');
  assert.deepEqual(reconcileSavedTrip(current, submitted, saved), { ...current, revision: 2 });
  assert.equal(reconcileSavedTrip(other, submitted, saved), other);
  assert.equal(reconcileSavedTrip(submitted, submitted, saved), saved);
});

test('explicit one-way trips preserve forward order and refuse stale reversed exports', () => {
  const route = makeRoute({ id: 'one', title: 'Rim', direction: 'one_way' });
  const routes = new Map([[route.id, route]]);
  const empty = createTrip('One-way');
  const day = empty.days[0].id;
  const added = addRideToDay(empty, day, route.id, { route, reversed: true });
  assert.ok(!added.days[0].rides.some(entry => entry.reversed));
  const trip = addRideToDay(empty, day, route.id, { route });
  const entry = trip.days[0].rides[0];
  const before = structuredClone(trip);
  assert.deepEqual(toggleRideReversal(trip, day, entry.id, route), before);
  assert.deepEqual(trip, before);
  assert.deepEqual(buildSharedTripSnapshot(trip, routes).days[0].rides[0].waypoints, route.waypoints);
  assert.match(buildTripGpxXml(trip, routes), /<trkpt/);

  // An older saved trip may have been reversed before the route was classified.
  const oldRoute = { ...route, direction: undefined };
  const stale = toggleRideReversal(trip, day, entry.id, oldRoute);
  assert.equal(stale.days[0].rides[0].reversed, true);
  assert.throws(() => buildSharedTripSnapshot(stale, routes), /one.way/i);
  assert.throws(() => buildTripGpxXml(stale, routes), /one.way/i);
  assert.throws(() => buildTripGpxXml(stale, new Map([[route.id, oldRoute]]), {
    provenanceByRouteId: new Map([[route.id, { direction: 'one_way' }]]),
  }), /one.way/i);
  const repaired = toggleRideReversal(stale, day, entry.id, route);
  assert.equal(repaired.days[0].rides[0].reversed, false);
  assert.match(buildTripGpxXml(repaired, routes), /<trkpt/);
});

test('RM-107/302: forward one-way multi-day GPX and guest GPX include consistent warning without duplicates or private notes', () => {
  const oneWayRoute = makeRoute({ id: 'ow-route', title: 'Cactus Forest', direction: 'one_way' });
  const provOnlyRoute = makeRoute({ id: 'ow-prov', title: 'Provenance Rim' });
  const twoWayRoute = makeRoute({ id: 'tw-route', title: 'Two Way Pass', direction: 'out_and_back' });
  const routes = new Map<string, RouteItem>([
    [oneWayRoute.id, oneWayRoute],
    [provOnlyRoute.id, provOnlyRoute],
    [twoWayRoute.id, twoWayRoute],
  ]);
  const provenanceByRouteId = new Map([
    [provOnlyRoute.id, { direction: 'one_way' as const }],
  ]);

  let trip = createTrip('One-way Itinerary');
  const dayId = trip.days[0].id;
  trip = addRideToDay(trip, dayId, oneWayRoute.id, { route: oneWayRoute });
  trip = updateRidePrivateNote(trip, dayId, trip.days[0].rides[0].id, 'SECRET_PRIVATE_NOTE');
  trip = addRideToDay(trip, dayId, provOnlyRoute.id, { route: provOnlyRoute });
  trip = addRideToDay(trip, dayId, twoWayRoute.id, { route: twoWayRoute });

  const ownerGpx = buildTripGpxXml(trip, routes, { provenanceByRouteId });
  assert.ok(!ownerGpx.includes('SECRET_PRIVATE_NOTE'));
  const ownerTracks = ownerGpx.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(ownerTracks.length, 3);
  assert.equal(ownerTracks[0].split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
  assert.equal(ownerTracks[1].split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
  assert.equal(ownerTracks[2].includes(ONE_WAY_ROUTE_WARNING), false);

  // Guest/shared snapshot preserves public direction and warns on forward one-way tracks
  const snapshot = buildSharedTripSnapshot(trip, routes, { provenanceByRouteId });
  assert.equal(snapshot.days[0].rides[0].direction, 'one_way');
  assert.equal(snapshot.days[0].rides[1].direction, 'one_way');
  assert.equal(snapshot.days[0].rides[2].direction, 'out_and_back');
  assert.ok(!JSON.stringify(snapshot).includes('SECRET_PRIVATE_NOTE'));

  const guestGpx = buildGpxFromSharedSnapshot(snapshot);
  assert.ok(!guestGpx.includes('SECRET_PRIVATE_NOTE'));
  const guestTracks = guestGpx.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(guestTracks.length, 3);
  assert.equal(guestTracks[0].split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
  assert.equal(guestTracks[1].split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
  assert.equal(guestTracks[2].includes(ONE_WAY_ROUTE_WARNING), false);

  const invalid = structuredClone(snapshot);
  invalid.days[0].rides[0].reversed = true;
  assert.throws(() => buildGpxFromSharedSnapshot(invalid), /reversed one-way/);

  // Older snapshots without direction remain unchanged
  const { direction: _dropped, ...legacyRide } = snapshot.days[0].rides[0];
  void _dropped;
  const legacyGpx = buildGpxFromSharedSnapshot({
    ...snapshot,
    days: [{ ...snapshot.days[0], rides: [legacyRide] }],
  });
  assert.equal(legacyGpx.includes(ONE_WAY_ROUTE_WARNING), false);

  // No duplicate warning when privateNote happens to include the warning text with opt-in
  const optInGpx = buildTripGpxXml(
    updateRidePrivateNote(trip, dayId, trip.days[0].rides[0].id, ONE_WAY_ROUTE_WARNING),
    routes,
    { includePrivateNotes: true, provenanceByRouteId },
  );
  const optInTracks = optInGpx.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(optInTracks[0].split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
});

test('RM-101/107: trip trail verification requires valid date evidence and rejects imported GPX flags', () => {
  const start = { lat: 34.2, lng: -112.7 };
  const mid = { lat: 34.4, lng: -112.5 };
  const end = { lat: 34.54, lng: -112.46 };
  const sparseWaypoints = [start, mid, end];
  const validGeometry = [
    start,
    { lat: 34.3, lng: -112.6 },
    mid,
    { lat: 34.47, lng: -112.48 },
    end,
  ];
  const baseTrail = makeRoute({
    id: 'trail-verify-gate',
    title: 'Date Gate Trail',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: true,
    waypoints: sparseWaypoints,
    startPoint: start,
    endPoint: end,
    roadCache: {
      waypoints: sparseWaypoints.map((p) => ({ ...p })),
      polyline: encodePolyline5(validGeometry),
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  // Missing date -> unverified
  assert.equal(resolveEffectiveTripTrack(baseTrail, false).isUnverifiedTrail, true);

  // A newer stage read can explicitly revoke a stale summary date.
  const staleSummary = { ...baseTrail, verifiedAt: '2024-01-01' };
  assert.equal(resolveEffectiveTripTrack(staleSummary, false, { verifiedAt: null }).isUnverifiedTrail, true);

  // Invalid date on provenance must not fall back to valid route.verifiedAt
  assert.equal(
    resolveEffectiveTripTrack(
      { ...baseTrail, verifiedAt: '2026-12-20T00:00:00Z' },
      false,
      { verifiedAt: 'not-a-date' },
    ).isUnverifiedTrail,
    true,
  );

  // Valid provenance date -> verified
  assert.equal(
    resolveEffectiveTripTrack(baseTrail, false, { verifiedAt: '2026-12-20T12:30:00Z' }).isUnverifiedTrail,
    false,
  );

  // Valid route.verifiedAt fallback when provenance is unavailable
  assert.equal(
    resolveEffectiveTripTrack({ ...baseTrail, verifiedAt: '2026-12-21T08:00:00Z' }, false).isUnverifiedTrail,
    false,
  );

  // Imported GPX flag on provenance or route -> unverified
  assert.equal(
    resolveEffectiveTripTrack(baseTrail, false, {
      verifiedAt: '2026-12-20T12:30:00Z',
      importedFromGpx: true,
    }).isUnverifiedTrail,
    true,
  );
  assert.equal(
    resolveEffectiveTripTrack(
      { ...baseTrail, verifiedAt: '2026-12-20T12:30:00Z', importedFromGpx: true },
      false,
    ).isUnverifiedTrail,
    true,
  );

  // Preserved imported GPX track remains unverified
  const preserved = resolveEffectiveTripTrack(
    { ...baseTrail, verifiedAt: '2026-12-20T12:30:00Z' },
    false,
    { verifiedAt: '2026-12-20T12:30:00Z', importedFromGpx: true, preservedTrack: validGeometry },
  );
  assert.equal(preserved.source, 'preserved_gpx');
  assert.equal(preserved.isUnverifiedTrail, true);

  // GPX output marks unverified trail when verifiedAt is missing
  let trip = createTrip('Date Gate GPX');
  trip = addRideToDay(trip, trip.days[0].id, baseTrail.id, { route: baseTrail });
  const unverifiedGpx = buildTripGpxXml(trip, new Map([[baseTrail.id, baseTrail]]));
  assert.match(unverifiedGpx, /Unverified trail path/);
  const verifiedGpx = buildTripGpxXml(trip, new Map([[baseTrail.id, baseTrail]]), {
    provenanceByRouteId: new Map([[baseTrail.id, { verifiedAt: '2026-12-20T12:30:00Z' }]]),
  });
  assert.doesNotMatch(verifiedGpx, /Unverified trail path/);
});

test('RM-003: Tamiami reviewed road guidance is included forward and reverse in owner and shared GPX without private notes', () => {
  const start = { lat: 25.7741728, lng: -80.19362 };
  const end = { lat: 27.9477595, lng: -82.458444 };
  const tamiami = makeRoute({
    id: 'c1f286df-c67b-4397-9029-55e8361d6580',
    title: 'The Tamiami Trail',
    waypoints: [start, end],
    startPoint: start,
    endPoint: end,
  });
  const altered = makeRoute({
    id: tamiami.id,
    title: tamiami.title,
    waypoints: [start, { lat: 26.5, lng: -81.0 }, end],
    startPoint: start,
    endPoint: end,
  });
  const expectedText = reviewedRoadGuidance(tamiami)?.text;
  assert.ok(expectedText);

  for (const reversed of [false, true]) {
    const routes = new Map<string, RouteItem>([[tamiami.id, tamiami]]);
    let trip = updateTripSettings(createTrip('Everglades Check'), { privateNote: 'SECRET-TRIP-NOTE' });
    const dayId = trip.days[0].id;
    trip = addRideToDay(trip, dayId, tamiami.id, { route: tamiami, reversed });
    trip = updateRidePrivateNote(trip, dayId, trip.days[0].rides[0].id, 'SECRET-RIDE-NOTE');

    const ownerGpx = buildTripGpxXml(trip, routes);
    const snapshot = buildSharedTripSnapshot(trip, routes);
    const sharedGpx = buildGpxFromSharedSnapshot(snapshot);

    for (const xml of [ownerGpx, sharedGpx]) {
      assert.ok(!xml.includes('SECRET-TRIP-NOTE'));
      assert.ok(!xml.includes('SECRET-RIDE-NOTE'));
      const tracks = xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
      assert.equal(tracks.length, 1);
      assert.equal(tracks[0].split(expectedText).length - 1, 1);
    }
  }

  let alteredTrip = createTrip('Altered Tamiami');
  alteredTrip = addRideToDay(alteredTrip, alteredTrip.days[0].id, altered.id, { route: altered });
  const alteredRoutes = new Map<string, RouteItem>([[altered.id, altered]]);
  assert.ok(!buildTripGpxXml(alteredTrip, alteredRoutes).includes(expectedText));
  assert.ok(!buildGpxFromSharedSnapshot(buildSharedTripSnapshot(alteredTrip, alteredRoutes)).includes(expectedText));
});
