import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRoadCachePayload,
  decodePolyline5,
  encodePolyline5,
  parseRoadCacheRow,
  waypointsMatchExact,
} from '../src/lib/polyline.ts';

test('polyline5 matches Google reference vector including negative coordinates', () => {
  const referencePoints = [
    { lat: 38.5, lng: -120.2 },
    { lat: 40.7, lng: -120.95 },
    { lat: 43.252, lng: -126.453 },
  ];
  const expectedEncoded = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
  assert.equal(encodePolyline5(referencePoints), expectedEncoded);

  const decoded = decodePolyline5(expectedEncoded);
  assert.equal(decoded.length, 3);
  for (let i = 0; i < 3; i += 1) {
    assert.ok(Math.abs(decoded[i].lat - referencePoints[i].lat) < 1e-5);
    assert.ok(Math.abs(decoded[i].lng - referencePoints[i].lng) < 1e-5);
  }

  // Arizona negative longitudes round-trip cleanly
  const az = [
    { lat: 33.4484, lng: -112.074 },
    { lat: 34.2226, lng: -112.7478 },
  ];
  const azDec = decodePolyline5(encodePolyline5(az));
  assert.equal(azDec.length, 2);
  assert.ok(Math.abs(azDec[0].lng - -112.074) < 1e-5);
  assert.ok(Math.abs(azDec[1].lat - 34.2226) < 1e-5);

  // Malformed / truncated / empty / oversized continuation inputs return []
  assert.deepEqual(decodePolyline5(''), []);
  assert.deepEqual(decodePolyline5('_p~iF'), []);
  assert.deepEqual(decodePolyline5('!!!bad!!!'), []);
  assert.deepEqual(decodePolyline5('~'.repeat(100)), []);
  assert.deepEqual(decodePolyline5('a'.repeat(500_001)), []);
});

test('parseRoadCacheRow validates exact ordered waypoints and invalidates stale/malformed rows', () => {
  const wps = [
    { lat: 33.4484, lng: -112.074 },
    { lat: 34.2226, lng: -112.7478 },
  ];
  const road = {
    geometry: [
      { lat: 33.4484, lng: -112.074 },
      { lat: 33.8, lng: -112.4 },
      { lat: 34.2226, lng: -112.7478 },
    ],
    distanceKm: 112.5,
    durationMinutes: 98,
  };
  const payload = buildRoadCachePayload(wps, road);
  assert.ok(payload);

  // Full precision (> 6 decimal places) must be preserved for exact SQL jsonb equality
  const highPrecision = [
    { lat: 33.4484123456789, lng: -112.0740987654321 },
    { lat: 34.2226111111111, lng: -112.7478999999999 },
  ];
  const hpPayload = buildRoadCachePayload(highPrecision, road);
  assert.ok(hpPayload);
  assert.deepEqual(hpPayload.waypoints, highPrecision);

  const valid = parseRoadCacheRow(
    {
      waypoints: payload.waypoints,
      polyline: payload.polyline,
      distance_km: payload.distanceKm,
      duration_minutes: payload.durationMinutes,
    },
    wps,
  );
  assert.ok(valid);
  assert.equal(valid.distanceKm, 112.5);
  assert.equal(valid.durationMinutes, 98);
  assert.equal(valid.geometry.length, 3);

  // Reordered waypoints invalidate cache
  assert.equal(waypointsMatchExact([wps[1], wps[0]], wps), false);
  assert.equal(
    parseRoadCacheRow(
      { waypoints: [wps[1], wps[0]], polyline: payload.polyline, distance_km: 112.5, duration_minutes: 98 },
      wps,
    ),
    null,
  );

  // Moved waypoint invalidates cache
  assert.equal(
    parseRoadCacheRow(
      { waypoints: [wps[0], { lat: 34.5, lng: -112.7478 }], polyline: payload.polyline, distance_km: 112.5, duration_minutes: 98 },
      wps,
    ),
    null,
  );

  // Negative distance / malformed polyline invalidate cache
  assert.equal(
    parseRoadCacheRow(
      { waypoints: wps, polyline: payload.polyline, distance_km: -1, duration_minutes: 98 },
      wps,
    ),
    null,
  );
  assert.equal(
    parseRoadCacheRow(
      { waypoints: wps, polyline: '_p~iF', distance_km: 10, duration_minutes: 10 },
      wps,
    ),
    null,
  );
});

test('route_road_cache migration enforces schema, RLS, and backward-compatible save_stage', () => {
  const sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261223000300_route_road_cache.sql'),
    'utf8',
  );
  assert.ok(sql.includes('create table if not exists public.route_road_cache'));
  assert.ok(sql.includes('route_id uuid primary key references public.routes(id) on delete cascade'));
  assert.ok(sql.includes('waypoints jsonb not null'));
  assert.ok(sql.includes('polyline text not null'));
  assert.ok(sql.includes('distance_km numeric not null'));
  assert.ok(sql.includes('duration_minutes integer not null'));
  assert.ok(sql.includes('alter table public.route_road_cache enable row level security'));
  assert.ok(sql.includes('grant select on table public.route_road_cache to anon, authenticated'));
  assert.ok(sql.includes('grant insert, update, delete on table public.route_road_cache to authenticated'));
  assert.ok(sql.includes("has_cache boolean := p_data ? 'roadCache'"));
  assert.ok(sql.includes("cache_obj->'waypoints' is distinct from stops"));
  assert.ok(sql.includes('where route_id = p_id'));
  assert.ok(sql.includes('and waypoints is distinct from stops'));
  assert.equal(sql.includes('old_stops'), false);
  assert.ok(sql.includes("array['title','description','tags','distanceKm','durationMinutes','startPoint','endPoint','roadCache']"));
});

test('RouteDetails, RouteEditor, and Profile implement cache-first routing without OSRM on view', () => {
  const details = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/RouteDetails.tsx'), 'utf8');
  assert.ok(details.includes('loadRouteRoadCache'));
  assert.equal(details.includes('autoRoadRouting'), false);
  assert.equal(details.includes('runRoadRouting'), false);
  assert.equal(details.includes('fetchRoadRoute'), false);
  assert.equal(details.includes('Calculate road route'), false);
  assert.ok(details.includes('Use Edit to calculate and save road geometry.'));

  const editor = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/RouteEditor.tsx'), 'utf8');
  assert.ok(editor.includes('hasMatchingCalculation'));
  assert.ok(editor.includes('hasManualCalculation'));
  assert.ok(editor.includes('cacheLoading'));
  assert.ok(editor.includes('Save as approximate'));
  assert.ok(editor.includes('Retry road route'));
  assert.ok(editor.includes('buildRoadCachePayload'));

  const profile = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Profile.tsx'), 'utf8');
  assert.equal(profile.includes('Automatic road routing'), false);
  assert.ok(profile.includes('Privacy notice: sends ordered route waypoints to the public OSRM server (router.project-osrm.org).'));
});
