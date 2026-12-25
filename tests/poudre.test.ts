import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import { assessTrackAlignment } from '../src/lib/trackAlignment.ts';
import { decodePolyline5 } from '../src/lib/polyline.ts';
import { polylineDistanceKm } from '../src/lib/geo.ts';

const original = {
  id: '09c58c63-8d4c-41d5-8320-5f1bdec02255',
  title: 'Poudre Canyon',
  waypoints: [{ lat: 40.5871782, lng: -105.0770113 }, { lat: 40.730123, lng: -106.2821135 }],
};

test('CO 14 warning and separate preview follow only the reviewed Wyoming detour', () => {
  for (const waypoints of [original.waypoints, [...original.waypoints].reverse()]) {
    const guidance = reviewedRoadGuidance({ ...original, waypoints });
    assert.equal(guidance?.alternative, 'poudre');
    assert.match(guidance!.text, /Wyoming/);
    assert.match(guidance!.text, /offline downloads/);
  }
  assert.equal(reviewedRoadGuidance({ ...original, title: 'Different ride' }), null);
  assert.equal(reviewedRoadGuidance({ ...original, waypoints: [] }), null);
  assert.equal(reviewedRoadGuidance({ ...original, id: 'other' }), null);
});

test('CO 14 follows the reviewed highway via Rustic and Cameron Pass in both directions', () => {
  const { forward, reverse } = JSON.parse(readFileSync('src/data/poudre.json', 'utf8'));
  const points = decodePolyline5(forward.polyline);
  assert.equal(points.length, 3831);
  assert.ok(points.every(p => p.lat < 40.8 && p.lat > 40.45));
  assert.deepEqual(decodePolyline5(reverse.polyline), [...points].reverse());
  assert.deepEqual(reverse.waypoints, [...forward.waypoints].reverse());
  for (const route of [forward, reverse]) {
    const track = decodePolyline5(route.polyline);
    assert.equal(route.waypoints.length, 10);
    assert.equal(assessTrackAlignment(route.waypoints, track).aligned, true);
    assert.ok(Math.abs(polylineDistanceKm(track) - route.distanceKm) < 0.5);
    assert.equal(route.distanceKm, 141.96);
  }
});
