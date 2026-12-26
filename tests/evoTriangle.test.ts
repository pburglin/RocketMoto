import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assessTrackAlignment } from '../src/lib/trackAlignment.ts';
import { decodePolyline5 } from '../src/lib/polyline.ts';
import { polylineDistanceKm } from '../src/lib/geo.ts';
import { buildGoogleMapsSegments } from '../src/lib/trailFidelity.ts';

test('Evo Triangle closes once and hands off two linked directions without losing the junctions', () => {
  const { forward, reverse } = JSON.parse(readFileSync('src/data/evoTriangle.json', 'utf8'));
  assert.deepEqual(decodePolyline5(reverse.polyline), decodePolyline5(forward.polyline).reverse());
  assert.deepEqual(reverse.waypoints, [...forward.waypoints].reverse());
  for (const route of [forward, reverse]) {
    const track = decodePolyline5(route.polyline);
    assert.equal(track.length, 842);
    assert.deepEqual(track[0], track.at(-1));
    assert.equal(new Set(track.map(p => JSON.stringify(p))).size, track.length - 1);
    assert.equal(assessTrackAlignment(route.waypoints, track).aligned, true);
    assert.equal(route.distanceKm, 33.14);
    assert.ok(Math.abs(polylineDistanceKm(track) - route.distanceKm) < 0.1);
    const segments = buildGoogleMapsSegments(route.waypoints);
    assert.equal(segments.length, 2);
    assert.deepEqual(segments[0].destination, segments[1].origin);
    assert.deepEqual(segments[0].origin, segments[1].destination);
    assert.notDeepEqual(segments[0].origin, segments[0].destination);
  }
});
