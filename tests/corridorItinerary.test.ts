import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCorridorItinerary, buildCorridorKml } from '../src/lib/corridorItinerary.ts';
import type { RouteStop, StopLayer } from '../src/lib/stopsWeather.ts';
import type { LatLng } from '../src/types.ts';

function makeStop(overrides: Partial<RouteStop> & { id: string; lat: number; lng: number }): RouteStop {
  return {
    layer: 'fuel',
    name: `Stop ${overrides.id}`,
    distanceAlongKm: 0,
    offsetFromRouteKm: 0,
    etaMinutes: 0,
    source: 'openstreetmap',
    fetchedAt: '2026-12-25T00:00:00.000Z',
    ...overrides,
  };
}

function flattenSegments(segments: ReturnType<typeof buildCorridorItinerary>['segments']): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (i === 0) out.push(seg.origin);
    out.push(...seg.intermediate, seg.destination);
  }
  return out;
}

function ptKey(p: LatLng): string {
  return `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
}

test('RM-203: canonical km legs, return offsets, finish leg, and total equal route plus both ways', () => {
  const track: LatLng[] = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.5, lng: -112.0 },
    { lat: 35.0, lng: -112.0 },
  ];
  const waypoints = [track[0], track[2]];
  const distanceKm = 100;
  const stops: RouteStop[] = [
    makeStop({ id: 's2', layer: 'viewpoints', lat: 34.7, lng: -112.03, distanceAlongKm: 70, offsetFromRouteKm: 3.5 }),
    makeStop({ id: 's1', layer: 'fuel', lat: 34.25, lng: -112.02, distanceAlongKm: 25, offsetFromRouteKm: 2.0 }),
  ];

  const it = buildCorridorItinerary(track, waypoints, distanceKm, stops);
  assert.equal(it.rows.length, 2);
  assert.equal(it.rows[0].stop.id, 's1');
  assert.equal(it.rows[1].stop.id, 's2');

  // Leg 1: 0 (prev offset) + (25 - 0) + 2 = 27
  assert.equal(it.rows[0].legKm, 27);
  assert.equal(it.rows[0].totalKm, 27);

  // Leg 2: 2 (return) + (70 - 25) + 3.5 = 50.5
  assert.equal(it.rows[1].legKm, 50.5);
  assert.equal(it.rows[1].totalKm, 77.5);

  // Finish leg: 3.5 (return) + (100 - 70) = 33.5
  assert.equal(it.finishLegKm, 33.5);

  // Total = 100 + 2 * (2.0 + 3.5) = 111.0
  assert.equal(it.totalKm, 111);
});

test('RM-203: removing a stop recalculates legs and removes it from itinerary and KML', () => {
  const track: LatLng[] = [
    { lat: 34.0, lng: -112.0 },
    { lat: 35.0, lng: -112.0 },
  ];
  const s1 = makeStop({ id: 'a', name: 'Alpha Fuel', lat: 34.3, lng: -112.01, distanceAlongKm: 30, offsetFromRouteKm: 1.5 });
  const s2 = makeStop({ id: 'b', name: 'Beta Rest', layer: 'rest', lat: 34.6, lng: -112.02, distanceAlongKm: 60, offsetFromRouteKm: 2.5 });

  const full = buildCorridorItinerary(track, track, 100, [s1, s2]);
  assert.equal(full.rows.length, 2);
  assert.equal(full.totalKm, 108);

  const reduced = buildCorridorItinerary(track, track, 100, [s2]);
  assert.equal(reduced.rows.length, 1);
  assert.equal(reduced.rows[0].stop.id, 'b');
  assert.equal(reduced.rows[0].legKm, 62.5);
  assert.equal(reduced.finishLegKm, 42.5);
  assert.equal(reduced.totalKm, 105);

  const kml = buildCorridorKml('Test Route', track, reduced);
  assert.equal(kml.includes('Alpha Fuel'), false);
  assert.ok(kml.includes('Beta Rest'));
});

test('RM-203: deduplicates stop IDs, preserves stable tie order, and guards invalid points', () => {
  const track: LatLng[] = [
    { lat: 34.0, lng: -112.0 },
    { lat: Number.NaN, lng: -112.0 },
    { lat: 34.5, lng: -112.0 },
  ];
  const stops: RouteStop[] = [
    makeStop({ id: 'dup', name: 'First', lat: 34.2, lng: -112.0, distanceAlongKm: 20, offsetFromRouteKm: 1 }),
    makeStop({ id: 'tie-1', name: 'Tie One', lat: 34.2, lng: -112.01, distanceAlongKm: 20, offsetFromRouteKm: 0.5 }),
    makeStop({ id: 'dup', name: 'Duplicate Ignored', lat: 34.3, lng: -112.0, distanceAlongKm: 30, offsetFromRouteKm: 5 }),
    makeStop({ id: 'bad-lat', name: 'Bad Lat', lat: 95, lng: -112.0, distanceAlongKm: 25, offsetFromRouteKm: 0 }),
    makeStop({ id: 'bad-dist', name: 'Bad Dist', lat: 34.25, lng: -112.0, distanceAlongKm: Number.POSITIVE_INFINITY, offsetFromRouteKm: 0 }),
    makeStop({ id: '  ', name: 'Blank Id', lat: 34.25, lng: -112.0, distanceAlongKm: 25, offsetFromRouteKm: 0 }),
    makeStop({ id: 'tie-2', name: 'Tie Two', lat: 34.2, lng: -112.02, distanceAlongKm: 20, offsetFromRouteKm: 0.2 }),
  ];

  const it = buildCorridorItinerary(track, [{ lat: 34.0, lng: -112.0 }, { lat: 34.5, lng: -112.0 }], 50, stops);
  assert.deepEqual(
    it.rows.map((r) => r.stop.id),
    ['dup', 'tie-1', 'tie-2'],
  );
  assert.equal(it.totalKm, 50 + 2 * (1 + 0.5 + 0.2));
});

test('RM-203: continuity of >9 merged waypoints and stops across connected Google Maps segments', () => {
  const track: LatLng[] = [];
  const waypoints: LatLng[] = [];
  for (let i = 0; i <= 6; i += 1) {
    const pt = { lat: 34.0 + i * 0.1, lng: -112.0 };
    track.push(pt);
    waypoints.push(pt);
  }
  const stops: RouteStop[] = [];
  for (let i = 0; i < 6; i += 1) {
    stops.push(
      makeStop({
        id: `fuel-${i}`,
        layer: 'fuel',
        lat: 34.05 + i * 0.1,
        lng: -112.005,
        distanceAlongKm: (i + 0.5) * 10,
        offsetFromRouteKm: 0.5,
      }),
    );
  }

  const it = buildCorridorItinerary(track, waypoints, 60, stops);
  // 7 original waypoints + 6 stops = 13 ordered points -> multiple connected segments.
  assert.ok(it.segments.length >= 3);

  for (let i = 1; i < it.segments.length; i += 1) {
    assert.deepEqual(it.segments[i].origin, it.segments[i - 1].destination);
  }

  const flattened = flattenSegments(it.segments);
  assert.equal(flattened.length, 13);
  assert.equal(ptKey(flattened[0]), ptKey(waypoints[0]));
  assert.equal(ptKey(flattened[flattened.length - 1]), ptKey(waypoints[waypoints.length - 1]));

  // All original waypoints appear in their exact original order.
  let wpIdx = 0;
  for (const pt of flattened) {
    if (wpIdx < waypoints.length && ptKey(pt) === ptKey(waypoints[wpIdx])) {
      wpIdx += 1;
    }
  }
  assert.equal(wpIdx, waypoints.length);

  // Every segment keeps at most 3 intermediate stops for mobile safety.
  for (const seg of it.segments) {
    assert.ok(seg.intermediate.length <= 3);
  }
});

test('RM-203: loop route keeps start, finish, monotonic waypoint order, and repeated stops', () => {
  const track: LatLng[] = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0, lng: -111.8 },
    { lat: 34.2, lng: -111.8 },
    { lat: 34.2, lng: -112.0 },
    { lat: 34.0, lng: -112.0 },
  ];
  const waypoints: LatLng[] = [track[0], track[1], track[2], track[3], track[4]];
  const stops: RouteStop[] = [
    makeStop({ id: 'loop-pass-1', lat: 34.0, lng: -111.9, distanceAlongKm: 10, offsetFromRouteKm: 0.2 }),
    makeStop({ id: 'loop-pass-2', lat: 34.2, lng: -111.9, distanceAlongKm: 50, offsetFromRouteKm: 0.2 }),
    makeStop({ id: 'loop-pass-3', lat: 34.0, lng: -111.9, distanceAlongKm: 75, offsetFromRouteKm: 0.2 }),
  ];

  const it = buildCorridorItinerary(track, waypoints, 80, stops);
  const flattened = flattenSegments(it.segments);

  assert.equal(ptKey(flattened[0]), ptKey(track[0]));
  assert.equal(ptKey(flattened[flattened.length - 1]), ptKey(track[4]));
  assert.equal(flattened.length, waypoints.length + stops.length);

  // Verify the original waypoint sequence remained strictly ordered.
  let wpIdx = 0;
  for (const pt of flattened) {
    if (wpIdx < waypoints.length && ptKey(pt) === ptKey(waypoints[wpIdx])) {
      wpIdx += 1;
    }
  }
  assert.equal(wpIdx, waypoints.length);
});

test('RM-203: KML 2.2 preserves route shape, escapes malicious names/control chars, and formats category styles', () => {
  const track: LatLng[] = [
    { lat: 34.0, lng: -112.5 },
    { lat: 34.1, lng: -112.4 },
    { lat: 34.2, lng: -112.3 },
  ];
  const maliciousName = '<script>alert("xss")</script> & Shell\'s\u0000\u0007 Fuel';
  const stops: RouteStop[] = [
    makeStop({ id: 'm1', layer: 'fuel', name: maliciousName, lat: 34.05, lng: -112.45, distanceAlongKm: 8, offsetFromRouteKm: 0.5 }),
    makeStop({ id: 'm2', layer: 'rest', name: '', brand: 'Wayside & Co', lat: 34.12, lng: -112.38, distanceAlongKm: 18, offsetFromRouteKm: 0.2 }),
    makeStop({ id: 'm3', layer: 'viewpoints', name: '   ', lat: 34.18, lng: -112.32, distanceAlongKm: 25, offsetFromRouteKm: 0 }),
  ];

  const it = buildCorridorItinerary(track, [track[0], track[2]], 30, stops);
  const kml = buildCorridorKml('Bad <Route> & "Test"\u0001', track, it);

  assert.ok(kml.includes('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(kml.includes('<kml xmlns="http://www.opengis.net/kml/2.2">'));
  assert.ok(kml.includes('<LineString>'));
  assert.ok(kml.includes('-112.500000,34.000000,0 -112.400000,34.100000,0 -112.300000,34.200000,0'));

  // Raw malicious tags and control characters must never appear unescaped.
  assert.equal(kml.includes('<script>'), false);
  assert.equal(kml.includes('\u0000'), false);
  assert.equal(kml.includes('\u0007'), false);
  assert.equal(kml.includes('\u0001'), false);
  assert.ok(kml.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; Shell&apos;s Fuel'));
  assert.ok(kml.includes('Bad &lt;Route&gt; &amp; &quot;Test&quot;'));

  // Number + category + name / brand / coords labeling.
  assert.ok(kml.includes('1. Fuel: &lt;script&gt;'));
  assert.ok(kml.includes('2. Rest: Wayside &amp; Co'));
  assert.ok(kml.includes('3. Viewpoint: 34.1800, -112.3200'));

  // Start, Finish, and category color styles.
  assert.ok(kml.includes('<name>Start</name>'));
  assert.ok(kml.includes('<name>Finish</name>'));
  const layers: StopLayer[] = ['fuel', 'rest', 'services', 'viewpoints'];
  for (const layer of layers) {
    assert.ok(kml.includes(`<Style id="stop-${layer}">`));
  }
  assert.ok(kml.includes('<styleUrl>#stop-fuel</styleUrl>'));
  assert.ok(kml.includes('<styleUrl>#stop-rest</styleUrl>'));
  assert.ok(kml.includes('<styleUrl>#stop-viewpoints</styleUrl>'));
});
