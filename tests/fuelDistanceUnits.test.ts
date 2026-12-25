import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDistance, polylineDistanceKm } from '../src/lib/geo.ts';
import {
  analyzeFuelGaps,
  checkFuelTrackDistanceDiscrepancy,
  type RouteStop,
} from '../src/lib/stopsWeather.ts';
import {
  buildPlannedLoopGpx,
  buildReadyPlannedLoopGpx,
  checkPlannedLoopGpxReadiness,
  planMyRide,
  reformatPlannedLoopForUnit,
} from '../src/lib/ridePlanner.ts';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import type { RouteItem } from '../src/types.ts';

function makeFuelStop(distanceAlongKm: number, offsetFromRouteKm = 0.4, name = 'Midpoint Gas'): RouteStop {
  return {
    id: `fuel-${distanceAlongKm}`,
    layer: 'fuel',
    name,
    lat: 34.1,
    lng: -112.8,
    distanceAlongKm,
    offsetFromRouteKm,
    etaMinutes: 60,
    source: 'openstreetmap',
    fetchedAt: '2026-12-25T00:00:00.000Z',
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
    distanceKm: 50,
    durationMinutes: 55,
    waypoints: [overrides.startPoint, overrides.endPoint],
    heroImage: '/yarnell.webp',
    heroObjectPosition: '50% 50%',
    tags: ['scenic', 'curves'],
    createdBy: 'test-user',
    createdAt: '2026-12-25T00:00:00.000Z',
    baseUpvotes: 10,
    baseDownvotes: 0,
    ...overrides,
  };
}

test('analyzeFuelGaps defaults to km and preserves canonical km fields and thresholds in mi mode', () => {
  const stops = [makeFuelStop(70, 0.4)];
  const kmRes = analyzeFuelGaps({
    routeDistanceKm: 300,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
  });
  const miRes = analyzeFuelGaps({
    routeDistanceKm: 300,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
    distanceUnit: 'mi',
  });

  // Canonical numbers and safety classification stay identical.
  assert.equal(miRes.status, kmRes.status);
  assert.equal(miRes.nominalRangeKm, 200);
  assert.equal(miRes.usableRangeKm, 160);
  assert.equal(miRes.maxGapKm, 230.4);
  assert.deepEqual(
    miRes.segments.map((s) => ({ distanceKm: s.distanceKm, status: s.status })),
    kmRes.segments.map((s) => ({ distanceKm: s.distanceKm, status: s.status })),
  );

  // Rendered km messages stay in km.
  assert.match(kmRes.segments[0].message, /\bkm\b/);
  assert.match(kmRes.segments[1].message, /\b230\.4 km\b/);
  assert.match(kmRes.segments[1].message, /\b200 km\b/);
  assert.match(kmRes.suggestions[0], /\b160 km\b/);
  assert.match(kmRes.suggestions[1], /\b80 km\b/);

  // Rendered mi messages use mi with formatDistance and never leak "km".
  assert.ok(miRes.segments[0].message.includes(formatDistance(70.4, 'mi', 1)));
  assert.ok(miRes.segments[1].message.includes(formatDistance(230.4, 'mi', 1)));
  assert.ok(miRes.segments[1].message.includes(formatDistance(200, 'mi', 0)));
  assert.ok(miRes.suggestions[0].includes(formatDistance(160, 'mi', 0)));
  assert.ok(miRes.suggestions[1].includes(formatDistance(80, 'mi', 0)));
  for (const seg of miRes.segments) {
    assert.equal(/\bkm\b/i.test(seg.message), false, `Unexpected km in segment message: ${seg.message}`);
  }
  for (const suggestion of miRes.suggestions) {
    assert.equal(/\bkm\b/i.test(suggestion), false, `Unexpected km in suggestion: ${suggestion}`);
  }
});

test('analyzeFuelGaps formats warning, unloaded-stops, and ok messages in mi without leaking km', () => {
  const stops = [makeFuelStop(70, 0.4)];

  const warningMi = analyzeFuelGaps({
    routeDistanceKm: 245,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
    distanceUnit: 'mi',
  });
  assert.equal(warningMi.status, 'warning');
  assert.ok(warningMi.segments[1].message.includes(formatDistance(175.4, 'mi', 1)));
  assert.ok(warningMi.segments[1].message.includes(formatDistance(160, 'mi', 0)));
  assert.equal(/\bkm\b/i.test(warningMi.segments[1].message), false);

  const okMi = analyzeFuelGaps({
    routeDistanceKm: 200,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
    distanceUnit: 'mi',
  });
  assert.equal(okMi.status, 'ok');
  assert.ok(okMi.suggestions[0].includes(formatDistance(160, 'mi', 0)));
  assert.equal(/\bkm\b/i.test(okMi.suggestions[0]), false);

  const unloadedOkMi = analyzeFuelGaps({
    routeDistanceKm: 100,
    stops: [],
    fuelStopsLoaded: false,
    bikeRangeKm: 200,
    distanceUnit: 'mi',
  });
  assert.equal(unloadedOkMi.status, 'unknown_stops');
  assert.ok(unloadedOkMi.segments[0].message.includes(formatDistance(160, 'mi', 1)));
  assert.equal(/\bkm\b/i.test(unloadedOkMi.segments[0].message), false);

  const unloadedWarnMi = analyzeFuelGaps({
    routeDistanceKm: 180,
    stops: [],
    fuelStopsLoaded: false,
    bikeRangeKm: 200,
    distanceUnit: 'mi',
  });
  assert.equal(unloadedWarnMi.status, 'warning');
  assert.ok(unloadedWarnMi.segments[0].message.includes(formatDistance(180, 'mi', 1)));
  assert.ok(unloadedWarnMi.segments[0].message.includes(formatDistance(160, 'mi', 1)));
  assert.ok(unloadedWarnMi.suggestions[1].includes(formatDistance(160, 'mi', 0)));
  assert.equal(/\bkm\b/i.test(unloadedWarnMi.segments[0].message), false);
  assert.equal(/\bkm\b/i.test(unloadedWarnMi.suggestions[1]), false);

  const loadedNoStopsOkMi = analyzeFuelGaps({
    routeDistanceKm: 120,
    stops: [],
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    distanceUnit: 'mi',
  });
  assert.equal(loadedNoStopsOkMi.status, 'ok');
  assert.ok(loadedNoStopsOkMi.suggestions[0].includes(formatDistance(120, 'mi', 1)));
  assert.equal(/\bkm\b/i.test(loadedNoStopsOkMi.suggestions[0]), false);
});

test('planMyRide formats range notes, refuel warnings, and GPX descriptions in selected unit while keeping km values', () => {
  const start = { lat: 33.8548, lng: -112.2735 };
  const end = { lat: 33.861, lng: -112.268 };
  const route = makeRoute({
    id: 'test-loop',
    title: 'Test Loop',
    startPoint: start,
    endPoint: end,
    distanceKm: 60,
    durationMinutes: 65,
    waypoints: [start, { lat: 33.912, lng: -112.295 }, end],
    roadCache: {
      waypoints: [start, { lat: 33.912, lng: -112.295 }, end],
      polyline: encodePolyline5([start, { lat: 33.912, lng: -112.295 }, end]),
      distanceKm: 60,
      durationMinutes: 65,
    },
  });

  // Safe range in mi
  const safeMi = planMyRide({
    origin: start,
    originLabel: 'Start',
    timeBudgetMinutes: 180,
    activeBike: { name: 'ADV 700', rangeKm: 200, terrain: ['paved'], skill: 'Intermediate' },
    terrainPreference: 'paved',
    roadPreference: 'any',
    existingRoutes: [route],
    distanceUnit: 'mi',
  });
  assert.equal(safeMi.plans.length, 1);
  assert.equal(safeMi.plans[0].rangeStatus, 'ok');
  assert.equal(safeMi.plans[0].totalDistanceKm, 61);
  const safeNote = safeMi.plans[0].compatibilityNotes.find((n) => n.includes('safe range'));
  assert.ok(safeNote && safeNote.includes(formatDistance(170, 'mi', 0)));
  assert.equal(/\bkm\b/i.test(safeNote), false);

  // Refuel warning in mi
  const warnMi = planMyRide({
    origin: start,
    originLabel: 'Start',
    timeBudgetMinutes: 180,
    activeBike: { name: 'Small Tank', rangeKm: 60, terrain: ['paved'], skill: 'Intermediate' },
    terrainPreference: 'paved',
    roadPreference: 'any',
    existingRoutes: [route],
    distanceUnit: 'mi',
  });
  assert.equal(warnMi.plans.length, 1);
  assert.equal(warnMi.plans[0].rangeStatus, 'refuel_needed');
  const warnMsg = warnMi.plans[0].warnings.find((w) => w.includes('85% reserve range'));
  assert.ok(warnMsg);
  assert.ok(warnMsg.includes(formatDistance(61, 'mi', 1)));
  assert.ok(warnMsg.includes(formatDistance(51, 'mi', 0)));
  assert.equal(/\bkm\b/i.test(warnMsg), false);

  // Switching unit reformats stale plan notes from canonical km values
  const safeKmFromMi = reformatPlannedLoopForUnit(safeMi.plans[0], 'km');
  assert.equal(safeKmFromMi.totalDistanceKm, 61);
  const safeNoteKm = safeKmFromMi.compatibilityNotes.find((n) => n.includes('safe range'));
  assert.ok(safeNoteKm && safeNoteKm.includes(formatDistance(170, 'km', 0)));
  assert.equal(/\bmi\b/i.test(safeNoteKm), false);

  const warnKmFromMi = reformatPlannedLoopForUnit(warnMi.plans[0], 'km');
  assert.equal(warnKmFromMi.totalDistanceKm, 61);
  const warnMsgKm = warnKmFromMi.warnings.find((w) => w.includes('85% reserve range'));
  assert.ok(warnMsgKm);
  assert.ok(warnMsgKm.includes(formatDistance(61, 'km', 1)));
  assert.ok(warnMsgKm.includes(formatDistance(51, 'km', 0)));
  assert.equal(/\bmi\b/i.test(warnMsgKm), false);

  // GPX description respects requested unit while defaulting to km
  const gpxKm = buildPlannedLoopGpx(safeMi.plans[0]);
  assert.ok(gpxKm.includes('route (60.0 km)'));
  const gpxMi = buildPlannedLoopGpx(safeMi.plans[0], 'mi');
  assert.ok(gpxMi.includes(`route (${formatDistance(60, 'mi', 1)})`));
  assert.equal(/\bkm\b/i.test(gpxMi), false);
});

test('checkPlannedLoopGpxReadiness converts alignment distance message in mi mode', () => {
  const start = { lat: 33.8548, lng: -112.2735 };
  const mid = { lat: 33.912, lng: -112.295 };
  const end = { lat: 33.861, lng: -112.268 };
  const misaligned = {
    surface: 'paved' as const,
    tags: [] as RouteItem['tags'],
    difficulty: 'Moderate' as const,
    pathStatus: 'saved_road' as const,
    origin: start,
    startPoint: start,
    endPoint: end,
    outboundConnectorStatus: 'not_needed' as const,
    returnConnectorStatus: 'not_needed' as const,
    outboundGeometry: [start],
    returnGeometry: [end],
    routeTrack: [start, end],
    waypoints: [start, mid, end],
  };

  const kmCheck = checkPlannedLoopGpxReadiness(misaligned, 'km');
  assert.equal(kmCheck.ready, false);
  assert.ok(kmCheck.reasons.some((r) => r.includes('250 m')));

  const miCheck = checkPlannedLoopGpxReadiness(misaligned, 'mi');
  assert.equal(miCheck.ready, false);
  assert.ok(miCheck.reasons.some((r) => r.includes('820 ft')));
  assert.equal(miCheck.reasons.some((r) => r.includes('250 m')), false);

  const readyMi = buildReadyPlannedLoopGpx({
    ...misaligned,
    id: 'test-mi',
    routeId: 'test-mi',
    title: 'Test MI',
    region: 'AZ',
    originLabel: 'Start',
    isClosedLoop: false,
    returnMode: 'connector_loop',
    outboundKm: 0,
    routeDistanceKm: 10,
    returnKm: 0,
    totalDistanceKm: 10,
    outboundMinutes: 0,
    routeDurationMinutes: 15,
    returnMinutes: 0,
    totalMinutes: 15,
    reusesVerifiedPath: false,
    connectorsVerified: true,
    connectorProvider: 'none',
    gpxReady: false,
    gpxBlockedReasons: [],
    compatibilityNotes: [],
    warnings: kmCheck.reasons,
    rangeStatus: 'no_bike',
    score: 0,
    generatedAt: '2026-12-25T00:00:00.000Z',
  }, 'mi');
  assert.equal(readyMi.ok, false);
  if (!readyMi.ok) {
    assert.ok(readyMi.reasons.some((r) => r.includes('820 ft')));
  }

  const reformattedMi = reformatPlannedLoopForUnit({
    ...misaligned,
    id: 'test-reformat',
    routeId: 'test-reformat',
    title: 'Test Reformat',
    region: 'AZ',
    originLabel: 'Start',
    isClosedLoop: false,
    returnMode: 'connector_loop',
    outboundKm: 0,
    routeDistanceKm: 10,
    returnKm: 0,
    totalDistanceKm: 10,
    outboundMinutes: 0,
    routeDurationMinutes: 15,
    returnMinutes: 0,
    totalMinutes: 15,
    reusesVerifiedPath: false,
    connectorsVerified: true,
    connectorProvider: 'none',
    gpxReady: false,
    gpxBlockedReasons: kmCheck.reasons,
    compatibilityNotes: [],
    warnings: kmCheck.reasons,
    rangeStatus: 'no_bike',
    score: 0,
    generatedAt: '2026-12-25T00:00:00.000Z',
  }, 'mi');
  assert.ok(reformattedMi.gpxBlockedReasons.some((r) => r.includes('820 ft')));
  assert.equal(reformattedMi.gpxBlockedReasons.some((r) => r.includes('250 m')), false);
  assert.ok(reformattedMi.warnings.some((r) => r.includes('820 ft')));
  assert.equal(reformattedMi.warnings.some((r) => r.includes('250 m')), false);
});

function trackOfLengthKm(lengthKm: number): Array<{ lat: number; lng: number }> {
  // Using EARTH_RADIUS_KM = 6371 from geo.ts, compute exact north-south arc angle in degrees.
  const deg = (lengthKm / 6371) * (180 / Math.PI);
  return [
    { lat: 0, lng: 0 },
    { lat: deg, lng: 0 },
  ];
}

test('checkFuelTrackDistanceDiscrepancy flags Trail Ridge and Angeles Crest mismatches', () => {
  // Trail Ridge: stored 65 km vs saved track 78.17 km
  const trailRidgeTrack = trackOfLengthKm(78.17);
  assert.ok(Math.abs(polylineDistanceKm(trailRidgeTrack) - 78.17) < 1e-6);

  const trailRidgeSaved = checkFuelTrackDistanceDiscrepancy({
    storedDistanceKm: 65,
    trackPoints: trailRidgeTrack,
    trackSource: 'saved_road',
  });
  assert.ok(trailRidgeSaved);
  assert.equal(trailRidgeSaved.storedDistanceKm, 65);
  assert.ok(Math.abs(trailRidgeSaved.trackDistanceKm - 78.17) < 1e-6);
  assert.ok(Math.abs(trailRidgeSaved.deltaKm - 13.17) < 1e-6);
  assert.ok(trailRidgeSaved.relativeDiff > 0.1);

  const trailRidgeGpx = checkFuelTrackDistanceDiscrepancy({
    storedDistanceKm: 65,
    trackPoints: trailRidgeTrack,
    trackSource: 'preserved_gpx',
  });
  assert.ok(trailRidgeGpx);
  assert.equal(trailRidgeGpx.storedDistanceKm, 65);

  // Angeles Crest: stored 117 km vs saved track 92.89 km
  const angelesCrestTrack = trackOfLengthKm(92.89);
  assert.ok(Math.abs(polylineDistanceKm(angelesCrestTrack) - 92.89) < 1e-6);

  const angelesCrestSaved = checkFuelTrackDistanceDiscrepancy({
    storedDistanceKm: 117,
    trackPoints: angelesCrestTrack,
    trackSource: 'saved_road',
  });
  assert.ok(angelesCrestSaved);
  assert.equal(angelesCrestSaved.storedDistanceKm, 117);
  assert.ok(Math.abs(angelesCrestSaved.trackDistanceKm - 92.89) < 1e-6);
  assert.ok(Math.abs(angelesCrestSaved.deltaKm - 24.11) < 1e-6);
  assert.ok(angelesCrestSaved.relativeDiff > 0.1);
});

test('checkFuelTrackDistanceDiscrepancy enforces 1 km and 10% boundaries and ignores fallbacks', () => {
  // Never flags waypoint fallback even with large discrepancy.
  assert.equal(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: 65,
      trackPoints: trackOfLengthKm(78.17),
      trackSource: 'waypoints_fallback',
    }),
    null,
  );

  // Under/at 1.0 km delta with >10% relative diff must NOT flag (must exceed 1 km).
  assert.equal(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: 5,
      trackPoints: trackOfLengthKm(5.99),
      trackSource: 'saved_road',
    }),
    null,
  );

  // Under/at 10% relative diff with >1 km delta must NOT flag (must exceed 10%).
  assert.equal(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: 50,
      trackPoints: trackOfLengthKm(54.99),
      trackSource: 'saved_road',
    }),
    null,
  );

  // Just over both thresholds flags.
  assert.ok(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: 5,
      trackPoints: trackOfLengthKm(6.01),
      trackSource: 'saved_road',
    }),
  );
  assert.ok(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: 50,
      trackPoints: trackOfLengthKm(55.01),
      trackSource: 'preserved_gpx',
    }),
  );

  // Non-positive or missing stored distance and degenerate tracks return null.
  assert.equal(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: 0,
      trackPoints: trackOfLengthKm(78.17),
      trackSource: 'saved_road',
    }),
    null,
  );
  assert.equal(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: -10,
      trackPoints: trackOfLengthKm(78.17),
      trackSource: 'preserved_gpx',
    }),
    null,
  );
  assert.equal(
    checkFuelTrackDistanceDiscrepancy({
      storedDistanceKm: 65,
      trackPoints: [{ lat: 0, lng: 0 }],
      trackSource: 'saved_road',
    }),
    null,
  );
});
