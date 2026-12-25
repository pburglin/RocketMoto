import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KM_PER_MILE,
  MAX_RESERVE_BUFFER_KM,
  MAX_TANK_RANGE_KM,
  MIN_TANK_RANGE_KM,
  addRideToDay,
  computeFuelGapsForDay,
  createTrip,
  distanceInputToKm,
  formatFuelGapMessage,
  getTripRangeLimits,
  kmToDistanceInput,
} from '../src/lib/tripPlanner.ts';
import { evaluateBikeCompatibility } from '../src/lib/recommendations.ts';
import type { GarageBike } from '../src/lib/riderPrefs.ts';
import type { RouteItem } from '../src/types.ts';

function makeRoute(overrides: Partial<RouteItem> & { id: string; title: string }): RouteItem {
  const start = { lat: 34.2, lng: -112.7 };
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
    elevationGainFt: 1200,
    peakElevationFt: 5200,
    distanceKm: 60,
    durationMinutes: 60,
    waypoints: [start, end],
    startPoint: start,
    endPoint: end,
    heroImage: '/yarnell.webp',
    heroObjectPosition: '50% 50%',
    tags: ['scenic'],
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    baseUpvotes: 0,
    baseDownvotes: 0,
    ...overrides,
  };
}

test('distanceInputToKm and kmToDistanceInput use exact 1 mi = 1.609344 km', () => {
  assert.equal(KM_PER_MILE, 1.609344);
  assert.equal(distanceInputToKm(1, 'mi'), 1.609344);
  assert.equal(distanceInputToKm(100, 'mi'), 160.9344);
  assert.equal(distanceInputToKm(100, 'km'), 100);

  assert.equal(kmToDistanceInput(1.609344, 'mi', 4), 1);
  assert.equal(kmToDistanceInput(160.9344, 'mi', 1), 100);
  assert.equal(kmToDistanceInput(160.9344, 'km', 4), 160.9344);
});

test('getTripRangeLimits keeps mi and km bounds inside canonical km limits', () => {
  const kmLimits = getTripRangeLimits('km');
  assert.deepEqual(kmLimits, {
    tankMin: MIN_TANK_RANGE_KM,
    tankMax: MAX_TANK_RANGE_KM,
    reserveMin: 0,
    reserveMax: MAX_RESERVE_BUFFER_KM,
  });

  const miLimits = getTripRangeLimits('mi');
  assert.equal(miLimits.tankMin, 13);
  assert.equal(miLimits.tankMax, 1242);
  assert.equal(miLimits.reserveMin, 0);
  assert.equal(miLimits.reserveMax, 310);

  assert.ok(miLimits.tankMin * KM_PER_MILE >= MIN_TANK_RANGE_KM);
  assert.ok((miLimits.tankMin - 1) * KM_PER_MILE < MIN_TANK_RANGE_KM);
  assert.ok(miLimits.tankMax * KM_PER_MILE <= MAX_TANK_RANGE_KM);
  assert.ok((miLimits.tankMax + 1) * KM_PER_MILE > MAX_TANK_RANGE_KM);
  assert.ok(miLimits.reserveMax * KM_PER_MILE <= MAX_RESERVE_BUFFER_KM);
  assert.ok((miLimits.reserveMax + 1) * KM_PER_MILE > MAX_RESERVE_BUFFER_KM);
});

test('computeFuelGapsForDay and formatFuelGapMessage preserve canonical km and convert rendered units', () => {
  const rCritical = makeRoute({ id: 'r1', title: 'Long Desert Leg', distanceKm: 240 });
  const rWarning = makeRoute({ id: 'r2', title: 'Reserve Leg', distanceKm: 180 });
  const routesById = new Map<string, RouteItem>([
    [rCritical.id, rCritical],
    [rWarning.id, rWarning],
  ]);

  let tripCrit = createTrip('Fuel Critical', { tankRangeKm: 200, reserveBufferKm: 40 });
  tripCrit = addRideToDay(tripCrit, tripCrit.days[0].id, rCritical.id, { route: rCritical });

  const critKm = computeFuelGapsForDay(tripCrit.days[0], routesById, 200, 40, 'km');
  const critMi = computeFuelGapsForDay(tripCrit.days[0], routesById, 200, 40, 'mi');
  assert.equal(critKm.length, 1);
  assert.equal(critMi.length, 1);
  assert.equal(critKm[0].severity, 'critical');
  assert.equal(critMi[0].severity, 'critical');
  assert.equal(critMi[0].tankRangeKm, critKm[0].tankRangeKm);
  assert.equal(critMi[0].safeRangeKm, critKm[0].safeRangeKm);
  assert.equal(critMi[0].cumulativeSinceFuelKm, critKm[0].cumulativeSinceFuelKm);
  assert.equal(critMi[0].deficitKm, critKm[0].deficitKm);
  assert.match(critKm[0].message, /200 km/);
  assert.match(critKm[0].message, /40\.0 km/);
  assert.match(critMi[0].message, /124 mi/);
  assert.match(critMi[0].message, /24\.9 mi/);
  assert.ok(!/\bkm\b/.test(critMi[0].message));

  let tripWarn = createTrip('Fuel Reserve', { tankRangeKm: 200, reserveBufferKm: 40 });
  tripWarn = addRideToDay(tripWarn, tripWarn.days[0].id, rWarning.id, { route: rWarning });

  const warnKm = computeFuelGapsForDay(tripWarn.days[0], routesById, 200, 40, 'km');
  const warnMi = computeFuelGapsForDay(tripWarn.days[0], routesById, 200, 40, 'mi');
  assert.equal(warnKm[0].severity, 'warning');
  assert.equal(warnMi[0].severity, 'warning');
  assert.match(warnKm[0].message, /160 km safe range/);
  assert.match(warnMi[0].message, /99 mi safe range/);
  assert.ok(!/\bkm\b/.test(warnMi[0].message));

  assert.equal(
    formatFuelGapMessage(
      {
        severity: 'warning',
        tankRangeKm: 200,
        safeRangeKm: 160,
        cumulativeSinceFuelKm: 180,
        afterLabel: 'Reserve Leg',
      },
      'mi',
    ),
    warnMi[0].message,
  );
});

test('evaluateBikeCompatibility formats range-exceeded messages in requested unit without changing thresholds', () => {
  const route = makeRoute({ id: 'r1', title: 'Rim Loop', distanceKm: 180 });
  const bike: GarageBike = {
    id: 'b1',
    name: 'Test Dual Sport',
    rangeKm: 150,
    terrain: ['paved'],
    skill: 'Intermediate',
  };

  const kmResult = evaluateBikeCompatibility(route, bike, 'km');
  const miResult = evaluateBikeCompatibility(route, bike, 'mi');

  assert.equal(kmResult.rangeStatus, 'exceeds');
  assert.equal(miResult.rangeStatus, 'exceeds');
  assert.equal(kmResult.scoreDelta, miResult.scoreDelta);
  assert.ok(kmResult.details.some((d) => d.includes('180 km vs 150 km')));
  assert.ok(miResult.details.some((d) => d.includes('112 mi vs 93 mi')));
});
