import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offlineMapAreaUrl } from '../src/lib/offlineMapArea.ts';
import type { LatLng } from '../src/types.ts';

function parseMapsUrl(url: string): { lat: number; lng: number; zoom: number; parsed: URL } {
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://www.google.com');
  assert.equal(parsed.pathname, '/maps/@');
  assert.equal(parsed.searchParams.get('api'), '1');
  assert.equal(parsed.searchParams.get('map_action'), 'map');

  const center = parsed.searchParams.get('center');
  assert.ok(center, 'center parameter must be present');
  const parts = center.split(',');
  assert.equal(parts.length, 2, 'center must contain lat,lng');

  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  const zoom = Number(parsed.searchParams.get('zoom'));

  assert.ok(Number.isFinite(lat), 'lat must be finite');
  assert.ok(Number.isFinite(lng), 'lng must be finite');
  assert.ok(Number.isInteger(zoom), 'zoom must be an integer');

  return { lat, lng, zoom, parsed };
}

test('rejects fewer than two points and non-arrays', () => {
  assert.equal(offlineMapAreaUrl([]), null);
  assert.equal(offlineMapAreaUrl([{ lat: 33.4484, lng: -112.074 }]), null);
  assert.equal(offlineMapAreaUrl(null as unknown as readonly LatLng[]), null);
  assert.equal(offlineMapAreaUrl(undefined as unknown as readonly LatLng[]), null);
});

test('rejects invalid coordinates anywhere in the route', () => {
  const valid: LatLng = { lat: 34.0, lng: -112.0 };
  const invalids: unknown[] = [
    { lat: NaN, lng: -112 },
    { lat: 34, lng: NaN },
    { lat: Infinity, lng: -112 },
    { lat: -Infinity, lng: -112 },
    { lat: 34, lng: Infinity },
    { lat: 90.0001, lng: 0 },
    { lat: -90.0001, lng: 0 },
    { lat: 0, lng: 180.0001 },
    { lat: 0, lng: -180.0001 },
    { lat: '34', lng: -112 },
    null,
    undefined,
  ];

  for (const bad of invalids) {
    assert.equal(
      offlineMapAreaUrl([valid, bad as LatLng, valid]),
      null,
      `expected null for invalid point ${String(bad)}`,
    );
  }
});

test('centers on entire saved route bounds with conservative phone zoom', () => {
  const route: LatLng[] = [
    { lat: 33.4, lng: -112.1 },
    { lat: 33.9, lng: -111.6 },
    { lat: 33.5, lng: -112.0 },
  ];

  const url = offlineMapAreaUrl(route);
  assert.ok(url);
  const { lat, lng, zoom } = parseMapsUrl(url);

  // Center should lie between min/max bounds and near midpoint.
  assert.ok(lat > 33.64 && lat < 33.66, `unexpected lat ${lat}`);
  assert.ok(Math.abs(lng - -111.85) < 0.0001, `unexpected lng ${lng}`);
  // 0.5 deg span -> conservative phone zoom fitting inside 320x480 px.
  assert.equal(zoom, 9);
});

test('handles antimeridian crossing via shortest enclosing longitude arc', () => {
  const crossing: LatLng[] = [
    { lat: -16.5, lng: 178 },
    { lat: -16.5, lng: -178 },
  ];

  const url = offlineMapAreaUrl(crossing);
  assert.ok(url);
  const { lat, lng, zoom } = parseMapsUrl(url);

  assert.ok(Math.abs(lat - -16.5) < 0.001);
  assert.equal(Math.abs(lng), 180, `expected center near antimeridian, got ${lng}`);
  // 4 deg lng span must zoom in much closer than a 356 deg non-wrapping span (zoom 1).
  assert.ok(zoom >= 6 && zoom <= 8, `unexpected antimeridian zoom ${zoom}`);
});

test('supports asymmetric antimeridian routes', () => {
  const route: LatLng[] = [
    { lat: 10, lng: 175 },
    { lat: 10, lng: -179 },
  ];

  const url = offlineMapAreaUrl(route);
  assert.ok(url);
  const { lng, zoom } = parseMapsUrl(url);

  // Shortest arc is [175, 181] (span 6 deg), midpoint 178 deg.
  assert.ok(Math.abs(lng - 178) < 0.0001, `unexpected lng ${lng}`);
  assert.ok(zoom >= 5 && zoom <= 7, `unexpected zoom ${zoom}`);
});

test('treats -180 and 180 as the same meridian', () => {
  const url = offlineMapAreaUrl([
    { lat: 0, lng: -180 },
    { lat: 0, lng: 180 },
  ]);
  assert.ok(url);
  const { lat, lng, zoom } = parseMapsUrl(url);

  assert.equal(lat, 0);
  assert.equal(Math.abs(lng), 180);
  assert.equal(zoom, 15);
});

test('accepts valid poles without NaN or Infinity', () => {
  const northPole = offlineMapAreaUrl([
    { lat: 90, lng: 0 },
    { lat: 80, lng: 10 },
  ]);
  assert.ok(northPole);
  const north = parseMapsUrl(northPole);
  assert.ok(north.lat > 80 && north.lat <= 90, `unexpected north lat ${north.lat}`);
  assert.ok(north.zoom >= 1 && north.zoom <= 15);

  const southPole = offlineMapAreaUrl([
    { lat: -90, lng: -20 },
    { lat: -85, lng: -10 },
  ]);
  assert.ok(southPole);
  const south = parseMapsUrl(southPole);
  assert.ok(south.lat < -85 && south.lat >= -90, `unexpected south lat ${south.lat}`);
  assert.ok(south.zoom >= 1 && south.zoom <= 15);

  const poleToPole = offlineMapAreaUrl([
    { lat: -90, lng: 0 },
    { lat: 90, lng: 0 },
  ]);
  assert.ok(poleToPole);
  const span = parseMapsUrl(poleToPole);
  assert.equal(span.lat, 0);
  assert.equal(span.zoom, 1);
});

test('clamps zoom limits for identical points and global spans', () => {
  const identical = offlineMapAreaUrl([
    { lat: 34.2, lng: -112.7 },
    { lat: 34.2, lng: -112.7 },
  ]);
  assert.ok(identical);
  assert.equal(parseMapsUrl(identical).zoom, 15);

  const global = offlineMapAreaUrl([
    { lat: 0, lng: -180 },
    { lat: 0, lng: -90 },
    { lat: 0, lng: 0 },
    { lat: 0, lng: 90 },
  ]);
  assert.ok(global);
  assert.equal(parseMapsUrl(global).zoom, 1);
});

test('includes only required Google Maps query parameters with no metadata or live location', () => {
  const pointWithExtras = {
    lat: 34.2226,
    lng: -112.7478,
    routeId: 'private-route-123',
    userId: 'rider-secret',
    title: 'Home Driveway',
  } as unknown as LatLng;

  const url = offlineMapAreaUrl([pointWithExtras, { lat: 34.54, lng: -112.4685 }]);
  assert.ok(url);
  const { parsed } = parseMapsUrl(url);

  const keys = Array.from(parsed.searchParams.keys()).sort();
  assert.deepEqual(keys, ['api', 'center', 'map_action', 'zoom']);
  assert.equal(parsed.hash, '');
  assert.ok(!url.includes('private-route-123'));
  assert.ok(!url.includes('rider-secret'));
  assert.ok(!url.includes('Home'));
});

test('uses Web Mercator midpoint for wide latitude spans', () => {
  // Between 0° and 60°, linear midpoint is 30° while Web Mercator midpoint is ~35.3°.
  const url = offlineMapAreaUrl([
    { lat: 0, lng: 0 },
    { lat: 60, lng: 0 },
  ]);
  assert.ok(url);
  const { lat } = parseMapsUrl(url);
  assert.ok(lat > 35 && lat < 36, `expected Web Mercator midpoint near 35.3, got ${lat}`);
});

test('avoids negative zero in formatted coordinates', () => {
  const url = offlineMapAreaUrl([
    { lat: 0, lng: -0 },
    { lat: -0, lng: 0 },
  ]);
  assert.ok(url);
  assert.equal(url, 'https://www.google.com/maps/@?api=1&map_action=map&center=0,0&zoom=15');
});
