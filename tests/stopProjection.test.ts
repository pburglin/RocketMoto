import test from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm } from '../src/lib/geo.ts';
import { computeCheckpoints, projectStopOntoRoute } from '../src/lib/stopsWeather.ts';

const departure = '2026-12-25T10:00:00.000Z';
const point = (lng: number, lat = 0) => ({ lat, lng });
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);
}

test('uneven samples preserve distance fractions and ETAs around a turn', () => {
  const route = [point(0), point(0.001), point(0.02), point(1), point(1, 2)];
  const checkpoints = computeCheckpoints(route, 300, 180, departure);
  near(checkpoints[1].point.lng, 1);
  near(checkpoints[2].point.lat, 1);
  assert.equal(checkpoints[2].etaIso, '2026-12-25T12:00:00.000Z');
  const stop = projectStopOntoRoute(point(1.001, 0.5), route, 300, 180);
  near(stop.distanceAlongKm, 150);
  near(stop.offsetFromRouteKm, haversineKm(point(1, 0.5), point(1.001, 0.5)));
  assert.equal(stop.etaMinutes, 90);
});

test('sparse endpoints interpolate checkpoints and retain sub-tenth station precision', () => {
  const route = [point(0), point(1)];
  const checkpoints = computeCheckpoints(route, 100, 60, departure);
  near(checkpoints[1].point.lng, 1 / 3);
  near(checkpoints[2].point.lng, 2 / 3);
  const station = point(0.5004, 0.0003);
  const stop = projectStopOntoRoute(station, route, 100, 60);
  near(stop.distanceAlongKm, 50.04);
  near(stop.offsetFromRouteKm, haversineKm(station, point(station.lng)));
  near(projectStopOntoRoute(point(2), route, 0, 60).distanceAlongKm, haversineKm(route[0], route[1]));
});

test('duplicate points do not shift stops or create invalid checkpoint coordinates', () => {
  const route = [point(0), point(0), point(1), point(1), point(2), point(2)];
  near(computeCheckpoints(route, 200, 60, departure, 3)[1].point.lng, 1);
  near(projectStopOntoRoute(point(1.5), route, 200, 60).distanceAlongKm, 150);
  for (const stationary of [[point(0)], [point(0), point(0)]]) {
    const stop = projectStopOntoRoute(point(0.0002), stationary, 200, 60);
    near(stop.offsetFromRouteKm, haversineKm(point(0), point(0.0002)));
    assert.equal(stop.distanceAlongKm, 0);
    assert.equal(computeCheckpoints(stationary, 0, 0, departure).length, 1);
  }
});

test('dateline crossings use the short segment in both directions', () => {
  for (const direction of [1, -1]) {
    const route = [point(direction * 179), point(direction * -179)];
    const checkpoints = computeCheckpoints(route, 200, 120, departure);
    near(checkpoints[1].point.lng, direction * (179 + 2 / 3));
    near(checkpoints[2].point.lng, -direction * (179 + 2 / 3));
    const stop = projectStopOntoRoute(point(-direction * 179.5), route, 200, 120);
    near(stop.distanceAlongKm, 150);
    near(stop.offsetFromRouteKm, 0);
    assert.ok(projectStopOntoRoute(point(0), route, 200, 120).offsetFromRouteKm > 19000);
  }
});
