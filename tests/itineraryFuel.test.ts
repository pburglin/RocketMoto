import test from 'node:test';
import assert from 'node:assert/strict';
import type { CorridorItinerary } from '../src/lib/corridorItinerary.ts';
import { planFuel } from '../src/lib/fuelPlan.ts';
import { planItineraryFuel } from '../src/lib/itineraryFuel.ts';
import type { RouteStop } from '../src/lib/stopsWeather.ts';

function makeStop(
  id: string,
  layer: RouteStop['layer'],
  distanceAlongKm: number,
  offsetFromRouteKm: number,
  overrides: Partial<RouteStop> = {},
): RouteStop {
  return {
    id,
    layer,
    name: overrides.name ?? id,
    lat: overrides.lat ?? 34.0,
    lng: overrides.lng ?? -112.0,
    distanceAlongKm,
    offsetFromRouteKm,
    etaMinutes: overrides.etaMinutes ?? Math.round(distanceAlongKm),
    source: 'openstreetmap',
    fetchedAt: '2026-12-25T00:00:00.000Z',
    ...overrides,
  };
}

function makeItinerary(
  baseDistanceKm: number,
  selectedStops: readonly RouteStop[],
): CorridorItinerary {
  const ordered = [...selectedStops].sort(
    (a, b) =>
      a.distanceAlongKm - b.distanceAlongKm ||
      a.offsetFromRouteKm - b.offsetFromRouteKm ||
      a.id.localeCompare(b.id),
  );
  const rows: CorridorItinerary['rows'] = [];
  let prevAlong = 0;
  let prevOffset = 0;
  let totalKm = 0;

  for (const stop of ordered) {
    const legKm = (stop.distanceAlongKm - prevAlong) + prevOffset + stop.offsetFromRouteKm;
    totalKm += legKm;
    rows.push({ stop, legKm, totalKm });
    prevAlong = stop.distanceAlongKm;
    prevOffset = stop.offsetFromRouteKm;
  }

  const finishLegKm = (baseDistanceKm - prevAlong) + prevOffset;
  totalKm += finishLegKm;

  return {
    rows,
    finishLegKm,
    totalKm,
    segments: [],
  };
}

function approxEqual(actual: number | null, expected: number, eps = 1e-9, message?: string): void {
  assert.notEqual(actual, null, message ?? `Expected ${expected}, got null`);
  assert.ok(
    Math.abs((actual as number) - expected) <= eps,
    message ?? `Expected ${actual} to be within ${eps} of ${expected}`,
  );
}

test('RM-203: no chosen visits delegates directly to planFuel unchanged', () => {
  const stops: RouteStop[] = [
    makeStop('f1', 'fuel', 140, 2, { name: 'Shell', brand: 'Shell' }),
    makeStop('v1', 'viewpoints', 80, 10),
  ];
  const emptyItinerary: CorridorItinerary = {
    rows: [],
    finishLegKm: 280,
    totalKm: 280,
    segments: [],
  };

  assert.deepEqual(
    planItineraryFuel(280, 200, stops, true, emptyItinerary),
    planFuel(280, 200, stops, true),
  );
  assert.deepEqual(
    planItineraryFuel(280, 200, stops, false, emptyItinerary),
    planFuel(280, 200, stops, false),
  );
  assert.deepEqual(
    planItineraryFuel(280, null, stops, true, emptyItinerary),
    planFuel(280, null, stops, true),
  );
});

test('RM-203: chosen viewpoint detour pushes route over usable range and requires fuel', () => {
  const distanceKm = 150;
  const rangeKm = 200; // 160 km usable range
  const viewpoint = makeStop('vp-1', 'viewpoints', 70, 10, { name: 'Canyon Overlook' });
  const pump = makeStop('f-after', 'fuel', 80, 1, {
    name: 'Ridge Gas',
    brand: 'Chevron',
    openingHours: '24/7',
    etaMinutes: 95,
  });

  // Without detour, 150 km fits in 160 km usable range -> direct.
  const withoutDetour = planItineraryFuel(
    distanceKm,
    rangeKm,
    [viewpoint, pump],
    true,
    makeItinerary(distanceKm, []),
  );
  assert.equal(withoutDetour.status, 'direct');
  assert.equal(withoutDetour.legs.length, 0);

  // With viewpoint detour (+20 km round trip -> 170 km total), fuel is required.
  // Transformed pump distanceAlongKm = 80 + 2 * 10 = 100 km (offset 1 km).
  // Leg 0 -> f-after: 100 + 1 = 101 km, margin = 59 km.
  // Leg f-after -> finish: (170 - 100) + 1 = 71 km, arrivalMargin = 89 km.
  const itinerary = makeItinerary(distanceKm, [viewpoint]);
  approxEqual(itinerary.totalKm, 170);

  const withDetour = planItineraryFuel(distanceKm, rangeKm, [viewpoint, pump], true, itinerary);
  assert.equal(withDetour.status, 'refuel');
  assert.equal(withDetour.legs.length, 1);
  approxEqual(withDetour.legs[0].travelKm, 101);
  approxEqual(withDetour.legs[0].marginKm, 59);
  approxEqual(withDetour.arrivalMarginKm, 89);

  // Original station metadata and physical turnoff/offset are preserved intact.
  assert.equal(withDetour.legs[0].stop.id, 'f-after');
  assert.equal(withDetour.legs[0].stop.distanceAlongKm, 80);
  assert.equal(withDetour.legs[0].stop.offsetFromRouteKm, 1);
  assert.equal(withDetour.legs[0].stop.name, 'Ridge Gas');
  assert.equal(withDetour.legs[0].stop.brand, 'Chevron');
  assert.equal(withDetour.legs[0].stop.openingHours, '24/7');
  assert.equal(withDetour.legs[0].stop.etaMinutes, 95);
});

test('RM-203: dismissed/removed fuel stations are never included even if present in itinerary', () => {
  const distanceKm = 260;
  const rangeKm = 200; // 160 km usable range
  const removedFuel = makeStop('f-removed', 'fuel', 130, 2, { name: 'Closed Pump' });
  const viewpoint = makeStop('vp-1', 'viewpoints', 40, 5, { name: 'Pass' });

  // Case 1: removed fuel not in visibleStops and not in itinerary -> unreachable.
  const itWithViewpoint = makeItinerary(distanceKm, [viewpoint]);
  const missingPlan = planItineraryFuel(distanceKm, rangeKm, [viewpoint], true, itWithViewpoint);
  assert.equal(missingPlan.status, 'unreachable');
  assert.equal(missingPlan.legs.length, 0);

  // Case 2: removed fuel still lingers in itinerary.rows but was removed from visibleStops -> still excluded.
  const itWithRemovedFuel = makeItinerary(distanceKm, [viewpoint, removedFuel]);
  const stalePlan = planItineraryFuel(distanceKm, rangeKm, [viewpoint], true, itWithRemovedFuel);
  assert.equal(stalePlan.status, 'unreachable');
  assert.equal(stalePlan.legs.length, 0);
});

test('RM-203: selected fuel visit is not double counted in inbound or outbound legs', () => {
  const distanceKm = 200;
  const rangeKm = 200; // 160 km usable range
  const selectedFuel = makeStop('f-chosen', 'fuel', 100, 8, {
    name: 'Chosen Station',
    brand: 'Sinclair',
  });
  const laterFuel = makeStop('f-later', 'fuel', 150, 1, { name: 'Later Station' });

  // Itinerary:
  //   0 -> f-chosen: 100 + 8 = 108 km (row.totalKm = 108)
  //   f-chosen -> finish: (200 - 100) + 8 = 108 km (totalKm = 216)
  // Transformed f-chosen has distanceAlongKm = 108 and offset = 0:
  //   inbound travel = 108 + 0 = 108 (margin = 52)
  //   outbound travel = (216 - 108) + 0 = 108 (arrivalMargin = 52)
  // If offset were double counted, inbound or outbound would be 116 instead of 108.
  const itinerary = makeItinerary(distanceKm, [selectedFuel]);
  approxEqual(itinerary.rows[0].totalKm, 108);
  approxEqual(itinerary.totalKm, 216);

  const plan = planItineraryFuel(distanceKm, rangeKm, [selectedFuel, laterFuel], true, itinerary);
  assert.equal(plan.status, 'refuel');
  assert.equal(plan.legs.length, 1);
  assert.equal(plan.legs[0].stop.id, 'f-chosen');
  approxEqual(plan.legs[0].travelKm, 108);
  approxEqual(plan.legs[0].marginKm, 52);
  approxEqual(plan.arrivalMarginKm, 52);

  // Original distanceAlongKm and offsetFromRouteKm are preserved on the leg stop.
  assert.equal(plan.legs[0].stop.distanceAlongKm, 100);
  assert.equal(plan.legs[0].stop.offsetFromRouteKm, 8);
  assert.equal(plan.legs[0].stop.name, 'Chosen Station');
  assert.equal(plan.legs[0].stop.brand, 'Sinclair');

  // Verify outbound distance from a selected fuel stop to a subsequent unselected fuel stop:
  // f-later transformed distance = 150 + 2 * 8 = 166 km, offset = 1 km.
  // Leg f-chosen -> f-later = (166 - 108) + 0 + 1 = 59 km (physically: 8 return + 50 along + 1 in).
  // Leg f-later -> finish = (316 - 166) + 1 = 151 km (physically: 1 return + 150 along).
  const longDistance = 300;
  const longItinerary = makeItinerary(longDistance, [selectedFuel]);
  approxEqual(longItinerary.totalKm, 316);
  const twoStopPlan = planItineraryFuel(
    longDistance,
    rangeKm, // 160 usable; 108 -> finish is 208 > 160 so f-later is needed too
    [selectedFuel, laterFuel],
    true,
    longItinerary,
  );
  assert.equal(twoStopPlan.status, 'refuel');
  assert.deepEqual(twoStopPlan.legs.map((l) => l.stop.id), ['f-chosen', 'f-later']);
  approxEqual(twoStopPlan.legs[0].travelKm, 108);
  approxEqual(twoStopPlan.legs[1].travelKm, 59);
  approxEqual(twoStopPlan.arrivalMarginKm, 160 - 151);
  assert.equal(twoStopPlan.legs[1].stop.distanceAlongKm, 150);
  assert.equal(twoStopPlan.legs[1].stop.offsetFromRouteKm, 1);
});

test('RM-203: tie visits at the same distanceAlongKm apply prior detour deterministically', () => {
  const distanceKm = 150;
  const rangeKm = 200; // 160 km usable range

  // Tie 1: selected viewpoint (along 80, offset 1) is ordered before candidate fuel (along 80, offset 5).
  // Candidate fuel gets +2 km detour -> transformed along 82, offset 5.
  // Itinerary total = 150 + 2*1 = 152 (direct is possible on 152, so use 200 km route -> 202 total).
  const routeKm = 200;
  const nearViewpoint = makeStop('vp-near', 'viewpoints', 80, 1);
  const farFuel = makeStop('f-far', 'fuel', 80, 5, { name: 'Side Road Pump' });
  const itNearFirst = makeItinerary(routeKm, [nearViewpoint]);
  approxEqual(itNearFirst.totalKm, 202);

  const planNearFirst = planItineraryFuel(routeKm, rangeKm, [nearViewpoint, farFuel], true, itNearFirst);
  assert.equal(planNearFirst.status, 'refuel');
  assert.equal(planNearFirst.legs.length, 1);
  // Inbound: 82 + 5 = 87 km; Outbound: (202 - 82) + 5 = 125 km.
  approxEqual(planNearFirst.legs[0].travelKm, 87);
  approxEqual(planNearFirst.legs[0].marginKm, 73);
  approxEqual(planNearFirst.arrivalMarginKm, 35);
  assert.equal(planNearFirst.legs[0].stop.distanceAlongKm, 80);
  assert.equal(planNearFirst.legs[0].stop.offsetFromRouteKm, 5);

  // Tie 2: selected viewpoint (along 80, offset 10) is ordered AFTER candidate fuel (along 80, offset 2).
  // Candidate fuel does NOT get the viewpoint's +20 km detour before reaching the pump.
  // Itinerary total = 200 + 2*10 = 220 km.
  // Inbound: 80 + 2 = 82 km; Outbound: (220 - 80) + 2 = 142 km.
  const farViewpoint = makeStop('vp-far', 'viewpoints', 80, 10);
  const nearFuel = makeStop('f-near', 'fuel', 80, 2, { name: 'Highway Pump' });
  const itFuelFirst = makeItinerary(routeKm, [farViewpoint]);
  approxEqual(itFuelFirst.totalKm, 220);

  const planFuelFirst = planItineraryFuel(routeKm, rangeKm, [farViewpoint, nearFuel], true, itFuelFirst);
  assert.equal(planFuelFirst.status, 'refuel');
  assert.equal(planFuelFirst.legs.length, 1);
  approxEqual(planFuelFirst.legs[0].travelKm, 82);
  approxEqual(planFuelFirst.legs[0].marginKm, 78);
  approxEqual(planFuelFirst.arrivalMarginKm, 18);
  assert.equal(planFuelFirst.legs[0].stop.distanceAlongKm, 80);
  assert.equal(planFuelFirst.legs[0].stop.offsetFromRouteKm, 2);

  // Ensure distanceKm passed to helper is not mutated or ignored weirdly when itinerary is present.
  assert.equal(distanceKm, 150);
});

test('RM-203: original station data is preserved across multi-stop itinerary fuel plan', () => {
  const distanceKm = 300;
  const rangeKm = 200; // 160 km usable range
  const vp = makeStop('vp-1', 'viewpoints', 50, 6, { name: 'Summit' });
  const f1 = makeStop('f-1', 'fuel', 110, 3, {
    name: 'Pine Gas',
    brand: 'Shell',
    openingHours: 'Mo-Su 06:00-22:00',
    etaMinutes: 120,
    lat: 34.5,
    lng: -112.5,
  });
  const f2 = makeStop('f-2', 'fuel', 220, 4, {
    name: 'Valley Fuel',
    brand: '76',
    etaMinutes: 240,
    lat: 35.1,
    lng: -111.9,
  });

  // Total itinerary = 300 + 2*6 = 312 km.
  // Transformed f1 = 110 + 12 = 122 (offset 3), f2 = 220 + 12 = 232 (offset 4).
  // 0 -> f1: 122 + 3 = 125 (margin 35)
  // f1 -> f2: (232 - 122) + 3 + 4 = 117 (margin 43)
  // f2 -> finish: (312 - 232) + 4 = 84 (arrivalMargin 76)
  const itinerary = makeItinerary(distanceKm, [vp]);
  const plan = planItineraryFuel(distanceKm, rangeKm, [vp, f1, f2], true, itinerary);

  assert.equal(plan.status, 'refuel');
  assert.deepEqual(plan.legs.map((l) => l.stop.id), ['f-1', 'f-2']);
  approxEqual(plan.legs[0].travelKm, 125);
  approxEqual(plan.legs[0].marginKm, 35);
  approxEqual(plan.legs[1].travelKm, 117);
  approxEqual(plan.legs[1].marginKm, 43);
  approxEqual(plan.arrivalMarginKm, 76);

  assert.deepEqual(plan.legs[0].stop, f1);
  assert.deepEqual(plan.legs[1].stop, f2);
});
