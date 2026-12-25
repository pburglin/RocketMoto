import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assessTrackAlignment } from '../src/lib/trackAlignment.ts';
import { decodePolyline5 } from '../src/lib/polyline.ts';
import { haversineKm, polylineDistanceKm } from '../src/lib/geo.ts';
import type { LatLng } from '../src/types.ts';

type Route = { waypoints: LatLng[]; polyline: string; distanceKm: number; durationMinutes: number };
const data: Record<'forward' | 'reverse', Route> = JSON.parse(readFileSync('src/data/tamiami.json', 'utf8'));

for (const direction of ['forward', 'reverse'] as const) {
  test(`RM-003 US 41 ${direction} follows the reviewed corridor without skipping Big Cypress`, () => {
    const route = data[direction];
    const track = decodePolyline5(route.polyline);
    const forward = direction === 'forward';
    assert.equal(track.length, forward ? 6756 : 6918);
    assert.equal(route.waypoints.length, forward ? 18 : 19);
    assert.equal(assessTrackAlignment(route.waypoints, track).aligned, true);
    assert.ok(Math.abs(polylineDistanceKm(track) - route.distanceKm) < 2);
    assert.equal(route.durationMinutes, forward ? 414 : 415);
    const corridor = [
      { lat: 25.7741728, lng: -80.19362 },
      { lat: 25.86429, lng: -81.10657 },
      { lat: 26.142, lng: -81.79405 },
      { lat: 27.32855, lng: -82.54059 },
      { lat: 27.9477595, lng: -82.458444 },
    ];
    assert.ok(assessTrackAlignment(forward ? corridor : corridor.reverse(), track).aligned);
    assert.ok(track.every((p, i) => !i || haversineKm(p, track[i - 1]) <= 5));
  });
}
