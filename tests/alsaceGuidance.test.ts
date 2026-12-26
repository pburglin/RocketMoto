import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import type { LatLng } from '../src/types.ts';

const ALSACE_ID = 'cbb48fd3-dbab-4e0e-ada6-4814eb264da4';
const ALSACE_TITLE = "Route des Vins d'Alsace";
const ALSACE_PINS: readonly LatLng[] = [
  { lat: 48.8087476, lng: 2.124404 },
  { lat: 48.0771075, lng: 7.3576262 },
];

test("RM-003/107: Route des Vins d'Alsace guidance matches exact pins in both directions", () => {
  const forward = reviewedRoadGuidance({
    id: ALSACE_ID,
    title: ALSACE_TITLE,
    waypoints: ALSACE_PINS,
  });
  assert.ok(forward);
  assert.equal(forward.reviewedAt, '2026-12-26T01:43:00Z');
  assert.deepEqual(forward.sources, []);
  assert.match(forward.text, /long approach between Versailles and Colmar/i);
  assert.match(forward.text, /Do not assume it follows the Alsace Wine Route/i);
  assert.match(forward.text, /Compare the track with planned stops and check fuel before departure/i);

  const reversed = reviewedRoadGuidance({
    id: ALSACE_ID,
    title: ALSACE_TITLE,
    waypoints: [...ALSACE_PINS].reverse(),
  });
  assert.deepEqual(reversed, forward);
});

test("RM-003/107: Route des Vins d'Alsace guidance fails closed on changed id, title, or pins", () => {
  assert.equal(reviewedRoadGuidance({ id: ALSACE_ID, title: ALSACE_TITLE }), null);
  assert.equal(
    reviewedRoadGuidance({ id: 'different-id', title: ALSACE_TITLE, waypoints: ALSACE_PINS }),
    null,
  );
  assert.equal(
    reviewedRoadGuidance({
      id: ALSACE_ID,
      title: "Route des Vins d'Alsace (copy)",
      waypoints: ALSACE_PINS,
    }),
    null,
  );
  assert.equal(
    reviewedRoadGuidance({
      id: ALSACE_ID,
      title: ALSACE_TITLE,
      waypoints: [{ lat: ALSACE_PINS[0].lat + 0.01, lng: ALSACE_PINS[0].lng }, ALSACE_PINS[1]],
    }),
    null,
  );
  assert.equal(
    reviewedRoadGuidance({
      id: ALSACE_ID,
      title: ALSACE_TITLE,
      waypoints: [ALSACE_PINS[0], { lat: ALSACE_PINS[1].lat, lng: ALSACE_PINS[1].lng + 0.01 }],
    }),
    null,
  );
  assert.equal(
    reviewedRoadGuidance({
      id: ALSACE_ID,
      title: ALSACE_TITLE,
      waypoints: [ALSACE_PINS[0], { lat: 48.5, lng: 4.5 }, ALSACE_PINS[1]],
    }),
    null,
  );
  assert.equal(
    reviewedRoadGuidance({
      id: ALSACE_ID,
      title: ALSACE_TITLE,
      waypoints: [ALSACE_PINS[0]],
    }),
    null,
  );
});
