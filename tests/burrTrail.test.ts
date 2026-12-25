import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import { assessTrackAlignment } from '../src/lib/trackAlignment.ts';
import { decodePolyline5 } from '../src/lib/polyline.ts';
import { polylineDistanceKm } from '../src/lib/geo.ts';
import { buildGpxTrackXml } from '../src/lib/trailFidelity.ts';

const original = {
  id: '55dbbe93-8d1d-4efb-9fe9-4d32afd37768',
  title: 'Burr Trail Scenic Backway',
  waypoints: [
    { lat: 37.9094, lng: -111.424278 },
    { lat: 37.843956, lng: -111.116018 },
    { lat: 37.85071, lng: -111.027172 },
    { lat: 37.851141, lng: -111.019631 },
  ],
};

const NPS_SOURCE_URL = 'https://www.nps.gov/thingstodo/driving-the-burr-trail.htm';

test('Burr Trail warning and separate preview follow only the reviewed Wolverine Loop detour', () => {
  for (const waypoints of [original.waypoints, [...original.waypoints].reverse()]) {
    const guidance = reviewedRoadGuidance({ ...original, waypoints });
    assert.equal(guidance?.alternative, 'burrTrail');
    assert.match(guidance!.text, /Wolverine Loop/);
    assert.match(guidance!.text, /mixed surface/i);
    assert.match(guidance!.text, /unpaved/i);
    assert.match(guidance!.text, /switchbacks/i);
    assert.match(guidance!.text, /current road.*conditions/i);
    assert.doesNotMatch(guidance!.text, /\bsafe(ly|ty)?\b/i);
    assert.ok(guidance!.sources.some((s) => s.url === NPS_SOURCE_URL));
  }
  assert.equal(reviewedRoadGuidance({ ...original, title: 'Different ride' }), null);
  assert.equal(reviewedRoadGuidance({ ...original, waypoints: [] }), null);
  assert.equal(
    reviewedRoadGuidance({
      ...original,
      waypoints: [
        original.waypoints[0],
        { lat: 37.865701, lng: -111.104027 },
        original.waypoints[2],
        original.waypoints[3],
      ],
    }),
    null,
  );
  assert.equal(reviewedRoadGuidance({ ...original, id: 'other' }), null);
});

test('Burr Trail preview skips the Wolverine Loop detour and preserves reverse GPX geometry', () => {
  const { forward, reverse } = JSON.parse(readFileSync('src/data/burrTrail.json', 'utf8'));
  const points = decodePolyline5(forward.polyline);
  assert.equal(points.length, 900);
  assert.ok(points.every((p) => p.lat > 37.83));
  assert.deepEqual(decodePolyline5(reverse.polyline), [...points].reverse());
  assert.deepEqual(reverse.waypoints, [...forward.waypoints].reverse());
  assert.deepEqual(forward.waypoints[0], original.waypoints[0]);
  assert.deepEqual(forward.waypoints[3], original.waypoints[3]);
  assert.notDeepEqual(forward.waypoints[1], original.waypoints[1]);

  for (const route of [forward, reverse]) {
    const track = decodePolyline5(route.polyline);
    assert.equal(route.waypoints.length, 4);
    assert.equal(assessTrackAlignment(route.waypoints, track).aligned, true);
    assert.ok(Math.abs(polylineDistanceKm(track) - route.distanceKm) < 0.5);
    assert.equal(route.distanceKm, 57.729);
  }

  const reverseTrack = decodePolyline5(reverse.polyline);
  const gpx = buildGpxTrackXml(
    {
      title: 'Burr Trail without Wolverine Loop (Burr Trail switchbacks → Boulder (SR 12))',
      description: 'Separate planning preview.',
      surface: 'mixed',
      tags: ['scenic', 'touring'],
    },
    reverseTrack,
    reverse.waypoints,
  );
  const gpxPoints = Array.from(
    gpx.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)" \/>/g),
    (m) => `${m[1]},${m[2]}`,
  );
  assert.deepEqual(
    gpxPoints,
    reverseTrack.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`),
  );
});
