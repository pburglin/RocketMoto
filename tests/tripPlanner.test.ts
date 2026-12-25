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
  extractShareTokenFromSearch,
  generateShareToken,
  getEffectiveRidePoints,
  getLegalReversalGuidance,
  moveRideInDay,
  moveRideToDay,
  removeRideFromDay,
  removeTripDay,
  sanitizeSnapshotForRecipient,
  sanitizeTripFilename,
  toggleRideReversal,
  updateRidePrivateNote,
  updateTripSettings,
  upsertDayConnector,
} from '../src/lib/tripPlanner.ts';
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
