import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { checkValhallaTiming } from '../scripts/catalog-timing.mjs';

const points = [0, 1, 2, 3, 4].map(i => ({ lat: 34 + i / 100, lng: -112 }));
const waypoints = [points[0], points[2], points[4]];
const polyline = encodePolyline5(points);
const distanceKm = 4.448;

// Scaling the inputs by ten gives the fixture six decimal places with the existing encoder.
function shape6(vertices: typeof points) {
  return encodePolyline5(vertices.map(({ lat, lng }) => ({ lat: lat * 10, lng: lng * 10 })));
}

function fixture() {
  const summary = {
    length: distanceKm, time: 360,
    has_time_restrictions: false, has_toll: false, has_ferry: false,
  };
  const legs = [0, 2].map(start => ({
    shape: shape6(points.slice(start, start + 3)),
    summary: { ...summary, length: distanceKm / 2, time: 180 },
  }));
  return { status: 0, units: 'kilometers', summary, legs };
}

function check(trip = fixture(), pins = waypoints, geometry = polyline, km = distanceKm) {
  return checkValhallaTiming(trip, pins, geometry, km);
}

test('Valhalla timing joins legs once and reports seconds as minutes on the same OSRM track', () => {
  const result = check();
  assert.equal(result.durationMinutes, 6);
  assert.equal(result.pointCount, 5);
  assert.equal(result.distanceKm, distanceKm);
  assert.equal(result.maxOffsetMeters, 0);
});

test('each polyline6 vertex must be within 10 m of its corresponding polyline5 vertex', () => {
  const trip = fixture();
  const shifted = (delta: number) => shape6([points[2], { ...points[3], lat: points[3].lat + delta }, points[4]]);
  trip.legs[1].shape = shifted(0.000089);
  const { maxOffsetMeters } = check(trip);
  assert.ok(maxOffsetMeters > 9.8 && maxOffsetMeters <= 10);
  trip.legs[1].shape = shifted(0.000091);
  assert.throws(() => check(trip));
  assert.throws(() => check(fixture(), waypoints, encodePolyline5([...points].reverse())));
});

test('timing rejects missing or extra vertices, truncated shapes and missing legs', () => {
  for (const shape of [shape6([points[0], points[2]]), shape6([points[0], ...points.slice(0, 3)]), '_']) {
    const trip = fixture();
    trip.legs[0].shape = shape;
    assert.throws(() => check(trip));
  }
  assert.throws(() => check(fixture(), waypoints, encodePolyline5([...points, points[4]])));
  assert.throws(() => check(fixture(), waypoints, encodePolyline5(points.slice(0, -1))));
  assert.throws(() => check(fixture(), waypoints, '_'));
  assert.throws(() => check({ ...fixture(), legs: [] }));
  assert.throws(() => check(fixture(), [points[0], points[4]]));
});

test('the 15 m waypoint tolerance applies to both ends of each leg including the shared pin', () => {
  for (const index of [0, 1, 2]) {
    const pins = (delta: number) => waypoints.map((p, i) => i === index ? { ...p, lat: p.lat + delta } : p);
    assert.doesNotThrow(() => check(fixture(), pins(0.000134)));
    assert.throws(() => check(fixture(), pins(0.000136)));
  }
  const trip = fixture();
  // The second leg still starts within 15 m of its pin but over 10 m from the OSRM vertex.
  trip.legs[1].shape = shape6([{ ...points[2], lat: points[2].lat + 0.00011 }, points[3], points[4]]);
  assert.throws(() => check(trip));
});

test('Valhalla length must agree with catalog distance within one percent in either direction', () => {
  for (const sign of [-1, 1]) {
    assert.doesNotThrow(() => check(fixture(), waypoints, polyline, distanceKm / (1 + sign * 0.0099)));
    assert.throws(() => check(fixture(), waypoints, polyline, distanceKm / (1 + sign * 0.0101)));
  }
  for (const km of [0, -1, NaN, Infinity]) assert.throws(() => check(fixture(), waypoints, polyline, km));
});

test('failed trips, wrong units and invalid trip or leg summaries cannot supply timing', () => {
  assert.throws(() => check({ ...fixture(), status: 1 }));
  assert.throws(() => check({ ...fixture(), units: 'miles' }));
  for (const level of ['trip', 'leg']) {
    for (const patch of [
      ...[0, -1, NaN, Infinity, undefined, '180'].flatMap(value => [{ time: value }, { length: value }]),
      { has_time_restrictions: undefined }, { has_toll: 0 }, { has_ferry: null },
      { has_time_restrictions: true }, { has_toll: true }, { has_ferry: true },
    ]) {
      const trip = fixture();
      Object.assign(level === 'trip' ? trip.summary : trip.legs[1].summary, patch);
      assert.throws(() => check(trip), level + ' ' + Object.keys(patch)[0] + '=' + String(Object.values(patch)[0]));
    }
  }
});

test('leg totals must support the trip summary before rounding duration to whole minutes', () => {
  const trip = fixture();
  trip.summary.time = 391;
  trip.legs[0].summary.time = 211;
  assert.equal(check(trip).durationMinutes, 7);
  trip.legs[0].summary.time = 180;
  assert.throws(() => check(trip));
  trip.summary.time = 360;
  trip.legs[1].summary.length += 0.1;
  assert.throws(() => check(trip));
});
