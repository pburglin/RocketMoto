import test from 'node:test';
import assert from 'node:assert/strict';
import { addRideToDay, computeFuelGapsForDay, createTrip, updateTripSettings } from '../src/lib/tripPlanner.ts';
import type { RouteItem } from '../src/types.ts';

function alerts(distanceKm: number, tankRangeKm: number, reserveBufferKm: number) {
  const trip = createTrip('Range test');
  const route = { id: 'leg', title: 'Single ride', distanceKm } as RouteItem;
  const [day] = addRideToDay(trip, trip.days[0].id, route.id).days;
  return computeFuelGapsForDay(day, new Map([[route.id, route]]), tankRangeKm, reserveBufferKm);
}

test('RM-302: a 20 km tank with 15 km reserved leaves exactly 5 km usable', () => {
  assert.deepEqual(alerts(5, 20, 15), []);
  const [warning] = alerts(5.1, 20, 15);
  assert.equal(warning.safeRangeKm, 5);
  assert.equal(warning.deficitKm, 0.1);
  assert.equal(warning.severity, 'warning');
  assert.equal(alerts(20, 20, 15)[0].severity, 'warning');
  assert.equal(alerts(20.1, 20, 15)[0].severity, 'critical');
});

test('RM-302: oversized reserves respect the database cap and retain at least 5 km usable', () => {
  const trip = createTrip('Long range', { tankRangeKm: 2000, reserveBufferKm: 9999 });
  assert.equal(trip.reserveBufferKm, 500);
  assert.equal(updateTripSettings(trip, { reserveBufferKm: 501 }).reserveBufferKm, 500);
  assert.equal(updateTripSettings(trip, { tankRangeKm: 20 }).reserveBufferKm, 15);
  assert.equal(updateTripSettings(trip, { tankRangeKm: 504, reserveBufferKm: 999 }).reserveBufferKm, 499);
  assert.equal(alerts(1501, 2000, 9999)[0].safeRangeKm, 1500);
  assert.equal(alerts(6, 20, 9999)[0].safeRangeKm, 5);
});

test('RM-302: a zero buffer never produces a reserve warning at the nominal limit', () => {
  assert.deepEqual(alerts(199, 200, 0), []);
  assert.deepEqual(alerts(200, 200, 0), []);
  const [critical] = alerts(200.1, 200, 0);
  assert.equal(critical.severity, 'critical');
  assert.equal(critical.safeRangeKm, 200);
  assert.equal(critical.deficitKm, 0.1);
});
