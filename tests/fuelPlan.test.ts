import test from 'node:test';
import assert from 'node:assert/strict';
import { milesToKm } from '../src/lib/geo.ts';
import { formatFuelPlanDistance, planFuel } from '../src/lib/fuelPlan.ts';
import type { RouteStop } from '../src/lib/stopsWeather.ts';

function fuelStop(
  id: string,
  distanceAlongKm: number,
  offsetFromRouteKm: number,
  overrides: Partial<RouteStop> = {},
): RouteStop {
  return {
    id,
    layer: 'fuel',
    name: overrides.name ?? id,
    lat: overrides.lat ?? 34.0,
    lng: overrides.lng ?? -112.0,
    distanceAlongKm,
    offsetFromRouteKm,
    etaMinutes: overrides.etaMinutes ?? 30,
    source: 'openstreetmap',
    fetchedAt: '2026-12-25T00:00:00.000Z',
    ...overrides,
  };
}

function approxEqual(actual: number | null, expected: number, eps = 1e-9, message?: string): void {
  assert.notEqual(actual, null, message ?? `Expected ${expected}, got null`);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    message ?? `Expected ${actual} to be within ${eps} of ${expected}`,
  );
}

test('RM-203: invalid range or route distance returns no_range without crashing', () => {
  for (const badRange of [null, 0, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const plan = planFuel(100, badRange, [], true);
    assert.equal(plan.status, 'no_range');
    assert.equal(plan.usableKm, 0);
    assert.equal(plan.arrivalMarginKm, null);
    assert.deepEqual(plan.legs, []);
    assert.equal(plan.lastReachableKm, 0);
    assert.equal(plan.nextGapKm, null);
  }

  for (const badDist of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const plan = planFuel(badDist, 200, [], true);
    assert.equal(plan.status, 'no_range');
    assert.equal(plan.usableKm, 0);
    assert.equal(plan.arrivalMarginKm, null);
    assert.deepEqual(plan.legs, []);
    assert.equal(plan.lastReachableKm, 0);
    assert.equal(plan.nextGapKm, null);
  }
});

test('RM-203: Rim Road 180 mi with unnecessary fuel 9.2 mi in goes direct without stopping', () => {
  const distanceKm = milesToKm(180);
  const rangeKm = milesToKm(250); // 200 mi usable (20% reserve)
  const earlyPump = fuelStop('rim-early', milesToKm(9.2), milesToKm(0.3), { name: 'Early Station' });

  const planLoaded = planFuel(distanceKm, rangeKm, [earlyPump], true);
  assert.equal(planLoaded.status, 'direct');
  assert.equal(planLoaded.legs.length, 0);
  approxEqual(planLoaded.usableKm, milesToKm(200));
  approxEqual(planLoaded.arrivalMarginKm, milesToKm(20));
  approxEqual(planLoaded.lastReachableKm, distanceKm);
  assert.equal(planLoaded.nextGapKm, null);
  assert.equal(formatFuelPlanDistance(planLoaded.arrivalMarginKm as number, 'mi', 1), '20.0 mi');

  // Even when fuel data is not loaded, a route inside usable range is direct.
  const planUnloaded = planFuel(distanceKm, rangeKm, [], false);
  assert.equal(planUnloaded.status, 'direct');
  assert.equal(planUnloaded.legs.length, 0);
  approxEqual(planUnloaded.arrivalMarginKm, milesToKm(20));
});

test('RM-203: needs stops with absent fuel data returns need_data honestly', () => {
  const plan = planFuel(300, 200, [], false);
  assert.equal(plan.status, 'need_data');
  assert.equal(plan.usableKm, 160);
  assert.equal(plan.arrivalMarginKm, null);
  assert.deepEqual(plan.legs, []);
  assert.equal(plan.lastReachableKm, 160);
  assert.equal(plan.nextGapKm, 140);

  // Even if stale/partial stops are passed while loaded=false, stay need_data.
  const withStale = planFuel(300, 200, [fuelStop('s1', 150, 0)], false);
  assert.equal(withStale.status, 'need_data');
  assert.deepEqual(withStale.legs, []);
});

test('RM-203: exact reserve boundaries use unrounded km without phantom refuels at start or finish', () => {
  // Exact direct boundary: 160 km usable on 160 km route.
  const directExact = planFuel(160, 200, [
    fuelStop('start-pump', 0, 0),
    fuelStop('mid-pump', 80, 0),
    fuelStop('end-pump', 160, 0),
  ], true);
  assert.equal(directExact.status, 'direct');
  assert.equal(directExact.legs.length, 0);
  assert.equal(directExact.arrivalMarginKm, 0);

  // Just past direct boundary with only start/finish phantom stations -> unreachable.
  const pastBoundary = planFuel(160.001, 200, [
    fuelStop('start-pump', 0, 0),
    fuelStop('end-pump', 160.001, 0),
  ], true);
  assert.equal(pastBoundary.status, 'unreachable');
  assert.equal(pastBoundary.legs.length, 0);
  approxEqual(pastBoundary.lastReachableKm, 160);
  approxEqual(pastBoundary.nextGapKm, 0.001);

  // Exact refuel boundary: 158 + 2 = 160 in, (316 - 158) + 2 = 160 out.
  const refuelExact = planFuel(316, 200, [
    fuelStop('start-pump', 0, 0),
    fuelStop('mid', 158, 2),
    fuelStop('end-pump', 316, 0),
  ], true);
  assert.equal(refuelExact.status, 'refuel');
  assert.equal(refuelExact.legs.length, 1);
  assert.equal(refuelExact.legs[0].stop.id, 'mid');
  assert.equal(refuelExact.legs[0].travelKm, 160);
  assert.equal(refuelExact.legs[0].marginKm, 0);
  assert.equal(refuelExact.arrivalMarginKm, 0);

  // Just beyond refuel boundary by 0.001 km -> unreachable.
  const refuelOver = planFuel(316, 200, [fuelStop('mid', 158, 2.001)], true);
  assert.equal(refuelOver.status, 'unreachable');
  assert.equal(refuelOver.legs.length, 0);
  approxEqual(refuelOver.lastReachableKm, 160);
  approxEqual(refuelOver.nextGapKm, 0.001);

  // Unrounded range check: 200.04 * 0.8 = 160.032.
  const unroundedOk = planFuel(320, 200.04, [fuelStop('s1', 160, 0.032)], true);
  assert.equal(unroundedOk.status, 'refuel');
  approxEqual(unroundedOk.legs[0].marginKm, 0);
  approxEqual(unroundedOk.arrivalMarginKm, 0);

  const unroundedFail = planFuel(320, 200.04, [fuelStop('s1', 160, 0.033)], true);
  assert.equal(unroundedFail.status, 'unreachable');
});

test('RM-203: offset traps pick earlier on-route station and minimize refuels then detours', () => {
  // Range 200 km -> usable 160 km. Route 280 km.
  // Station 'far-offset' at 140 km is 12 km off-route (reachable: 152 <= 160,
  // exit to finish: 140 + 12 = 152 <= 160, detour = 24 km).
  // Station 'near-route' at 130 km is 0.5 km off-route (reachable: 130.5 <= 160,
  // exit to finish: 150 + 0.5 = 150.5 <= 160, detour = 1 km).
  // Greedy-furthest would pick 'far-offset'; optimal picks 'near-route'.
  const detourOpt = planFuel(280, 200, [
    fuelStop('far-offset', 140, 12),
    fuelStop('near-route', 130, 0.5),
  ], true);
  assert.equal(detourOpt.status, 'refuel');
  assert.equal(detourOpt.legs.length, 1);
  assert.equal(detourOpt.legs[0].stop.id, 'near-route');
  approxEqual(detourOpt.legs[0].travelKm, 130.5);
  approxEqual(detourOpt.legs[0].marginKm, 29.5);
  approxEqual(detourOpt.arrivalMarginKm, 9.5);

  // Offset trap where a closer-to-finish station with huge offset cannot reach the finish,
  // while an earlier station with 0 offset can!
  const trap = planFuel(290, 200, [
    fuelStop('good', 135, 0),
    fuelStop('trap', 140, 15), // return + remaining = 15 + 150 = 165 > 160!
  ], true);
  assert.equal(trap.status, 'refuel');
  assert.equal(trap.legs.length, 1);
  assert.equal(trap.legs[0].stop.id, 'good');
  approxEqual(trap.arrivalMarginKm, 5);

  // Fewer refuels beats smaller total detour.
  // Route 280, usable 160:
  // Option A (1 stop): 'one-stop' at 140 km, offset 8 km (detour 16 km).
  // Option B (2 stops): 'a' at 95 km (offset 0), 'b' at 185 km (offset 0) (detour 0 km).
  const minStops = planFuel(280, 200, [
    fuelStop('a', 95, 0),
    fuelStop('one-stop', 140, 8),
    fuelStop('b', 185, 0),
  ], true);
  assert.equal(minStops.status, 'refuel');
  assert.equal(minStops.legs.length, 1);
  assert.equal(minStops.legs[0].stop.id, 'one-stop');
});

test('RM-203: multi-stop chain includes previous offset back and next offset out', () => {
  // Route 420 km, range 200 km -> usable 160 km.
  // Optimal 2-stop chain:
  //   0 -> s1 (140, offset 5): travel = 145, margin = 15
  //   s1 -> s2 (280, offset 4): travel = (280 - 140) + 5 + 4 = 149, margin = 11
  //   s2 -> 420 (finish): travel = (420 - 280) + 4 = 144, arrivalMargin = 16
  // Unsorted input stops + non-fuel stop mixed in.
  const stops: RouteStop[] = [
    fuelStop('s2', 280, 4),
    fuelStop('rest-1', 200, 0, { layer: 'rest' }),
    fuelStop('s1-worse', 140, 9),
    fuelStop('s1', 140, 5),
    fuelStop('skip-early', 60, 1),
  ];

  const plan = planFuel(420, 200, stops, true);
  assert.equal(plan.status, 'refuel');
  assert.deepEqual(plan.legs.map((l) => l.stop.id), ['s1', 's2']);
  approxEqual(plan.legs[0].travelKm, 145);
  approxEqual(plan.legs[0].marginKm, 15);
  approxEqual(plan.legs[1].travelKm, 149);
  approxEqual(plan.legs[1].marginKm, 11);
  approxEqual(plan.arrivalMarginKm, 16);
  approxEqual(plan.lastReachableKm, 420);
  assert.equal(plan.nextGapKm, null);
});

test('RM-203: unreachable route returns partial best chain, lastReachableKm and nextGapKm', () => {
  // Route 350 km, range 200 km -> usable 160 km.
  // s1 at 100 km (offset 2): reachable (102 <= 160). Reach from s1 = 100 - 2 + 160 = 258.
  // s2 at 280 km (offset 3): unreachable from s1 (travel = 180 + 2 + 3 = 185 > 160).
  // Extra km needed from s1 to s2: 185 - 160 = 25 km (vs finish: 350 - 258 = 92 km).
  const plan = planFuel(350, 200, [
    fuelStop('s1', 100, 2),
    fuelStop('s2', 280, 3),
  ], true);
  assert.equal(plan.status, 'unreachable');
  assert.equal(plan.arrivalMarginKm, null);
  assert.deepEqual(plan.legs.map((l) => l.stop.id), ['s1']);
  approxEqual(plan.legs[0].travelKm, 102);
  approxEqual(plan.legs[0].marginKm, 58);
  approxEqual(plan.lastReachableKm, 258);
  approxEqual(plan.nextGapKm, 25);

  // When no station is reachable at all, return empty chain and gap to next station/finish.
  const noReach = planFuel(300, 200, [fuelStop('too-far', 170, 2)], true);
  assert.equal(noReach.status, 'unreachable');
  assert.deepEqual(noReach.legs, []);
  approxEqual(noReach.lastReachableKm, 160);
  approxEqual(noReach.nextGapKm, 12);
});

test('RM-203: invalid stations are ignored and cannot bridge a real fuel gap', () => {
  const plan = planFuel(300, 200, [
    fuelStop('bad-layer', 150, 0, { layer: 'services' }),
    fuelStop('bad-lat', 150, 0, { lat: 99 }),
    fuelStop('bad-lng', 150, 0, { lng: Number.NaN }),
    fuelStop('bad-name', 150, 0, { name: '   ' }),
    fuelStop('neg-offset', 150, -1),
    fuelStop('nan-offset', 150, Number.NaN),
    fuelStop('inf-offset', 150, Number.POSITIVE_INFINITY),
    fuelStop('neg-dist', -5, 0),
    fuelStop('over-dist', 305, 0),
    fuelStop('too-far-offset', 150, 161),
  ], true);
  assert.equal(plan.status, 'unreachable');
  assert.deepEqual(plan.legs, []);
  approxEqual(plan.lastReachableKm, 160);
  approxEqual(plan.nextGapKm, 140);
});

test('RM-203: large corridor stays fast and finds optimal bounded plan', () => {
  const count = 2000;
  const distanceKm = 1000;
  const stops: RouteStop[] = [];
  for (let i = 1; i <= count; i += 1) {
    const along = (i / (count + 1)) * distanceKm;
    const offset = (i % 7) * 0.8;
    stops.push(fuelStop(`st-${i}`, along, offset));
  }

  const startMs = Date.now();
  const plan = planFuel(distanceKm, 200, stops, true); // 160 km usable -> 7 stops minimum (1000/160 = 6.25 -> 7 legs)
  const elapsedMs = Date.now() - startMs;

  assert.equal(plan.status, 'refuel');
  assert.equal(plan.legs.length, 6);
  assert.ok(plan.arrivalMarginKm !== null && plan.arrivalMarginKm >= 0);
  assert.ok(plan.legs.every((l) => l.marginKm >= 0 && l.travelKm <= 160));
  assert.ok(elapsedMs < 2000, `Expected planFuel over ${count} stops to finish under 2000ms, got ${elapsedMs}ms`);
});
