import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRoute } from '../src/lib/legacy.ts';
import {
  buildGoogleMapsSegments,
  buildGpxTrackXml,
  GOOGLE_MAPS_MAX_INTERMEDIATE,
  isTrailRoute,
  isUnverifiedTrailEstimate,
  isVerifiedTrailTrack,
  sanitizeGpxFilename,
  shouldPreserveVerifiedTrail,
} from '../src/lib/trailFidelity.ts';
import type { LatLng } from '../src/types.ts';

function pts(count: number): LatLng[] {
  return Array.from({ length: count }, (_, i) => ({
    lat: Number((34.0 + i * 0.05).toFixed(6)),
    lng: Number((-112.0 - i * 0.05).toFixed(6)),
  }));
}

function fmt(p: LatLng): string {
  return `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
}

test('readRoute passes trailVerified only when strictly true and waypoints align with endpoints', () => {
  const stops = pts(4);
  const baseRow = {
    id: 'fr300-id',
    title: 'FR300 Rim Road',
    description: 'Mixed surface forest road',
    created_by: 'u1',
    created_at: '2025-05-01T00:00:00Z',
    start_point: { type: 'Point', coordinates: [stops[0].lng, stops[0].lat] },
    end_point: { type: 'Point', coordinates: [stops[3].lng, stops[3].lat] },
    distance: 62,
    duration: '01:45:00',
    upvotes: 10,
    downvotes: 0,
    route_tags: [{ tag: 'dirt' }],
  };

  // Valid aligned verified track
  const verified = readRoute(baseRow, 0, { surface: 'mixed', waypoints: stops, trailVerified: true });
  assert.equal(verified.trailVerified, true);

  // Reject truthy non-boolean values
  const stringTrue = readRoute(baseRow, 0, {
    surface: 'mixed',
    waypoints: stops,
    trailVerified: 'true' as unknown as boolean,
  });
  assert.equal(stringTrue.trailVerified, undefined);

  // Misaligned waypoints invalidate trailVerified
  const misaligned = readRoute(baseRow, 0, {
    surface: 'mixed',
    waypoints: [{ lat: 35.0, lng: -111.0 }, stops[3]],
    trailVerified: true,
  });
  assert.equal(misaligned.trailVerified, undefined);
});

test('isTrailRoute, isVerifiedTrailTrack, isUnverifiedTrailEstimate, and shouldPreserveVerifiedTrail enforce data contract', () => {
  assert.equal(isTrailRoute({ surface: 'gravel', tags: [], difficulty: 'Moderate' }), true);
  assert.equal(isTrailRoute({ surface: 'mixed', tags: [], difficulty: 'Moderate' }), true);
  assert.equal(isTrailRoute({ surface: 'paved', tags: ['dirt'], difficulty: 'Moderate' }), true);
  assert.equal(isTrailRoute({ surface: 'paved', tags: [], difficulty: 'Backcountry' }), true);
  assert.equal(isTrailRoute({ surface: 'paved', tags: ['curves'], difficulty: 'Moderate' }), false);

  // Verified requires BOTH trailVerified === true AND loaded matching roadGeometry
  assert.equal(isVerifiedTrailTrack({ surface: 'mixed', tags: ['dirt'], difficulty: 'Moderate', trailVerified: true }, pts(3)), true);
  assert.equal(isVerifiedTrailTrack({ surface: 'mixed', tags: ['dirt'], difficulty: 'Moderate', trailVerified: true }, null), false);
  assert.equal(isVerifiedTrailTrack({ surface: 'mixed', tags: ['dirt'], difficulty: 'Moderate', trailVerified: false }, pts(3)), false);

  // Trail without trailVerified or without matching cache is always marked estimate
  assert.equal(isUnverifiedTrailEstimate({ surface: 'gravel', tags: [], difficulty: 'Backcountry', trailVerified: false }, pts(4)), true);
  assert.equal(isUnverifiedTrailEstimate({ surface: 'gravel', tags: [], difficulty: 'Backcountry', trailVerified: true }, null), true);
  assert.equal(isUnverifiedTrailEstimate({ surface: 'gravel', tags: [], difficulty: 'Backcountry', trailVerified: true }, pts(4)), false);
  assert.equal(isUnverifiedTrailEstimate({ surface: 'paved', tags: [], difficulty: 'Moderate' }, null), false);

  assert.equal(
    shouldPreserveVerifiedTrail({
      mode: 'edit',
      isTrail: true,
      trailVerified: true,
      hasCachedGeometry: true,
      waypointsUnchanged: false,
      manualRecalc: false,
    }),
    true,
  );
  assert.equal(
    shouldPreserveVerifiedTrail({
      mode: 'edit',
      isTrail: true,
      trailVerified: true,
      hasCachedGeometry: true,
      waypointsUnchanged: false,
      manualRecalc: true,
    }),
    false,
  );
});

test('actual Google Maps URLs preserve every single intermediate pin in exact order with <= 3 per leg', () => {
  assert.equal(GOOGLE_MAPS_MAX_INTERMEDIATE, 3);

  for (const count of [2, 5, 6, 9, 11]) {
    const allPts = pts(count);
    const segments = buildGoogleMapsSegments(allPts, 3);
    const urlPinChain: string[] = [];

    segments.forEach((seg, idx) => {
      const url = new URL(seg.url);
      assert.equal(url.origin, 'https://www.google.com');
      assert.equal(url.pathname, '/maps/dir/');
      assert.equal(url.searchParams.get('api'), '1');
      assert.equal(url.searchParams.get('travelmode'), 'driving');

      const origin = url.searchParams.get('origin') ?? '';
      const dest = url.searchParams.get('destination') ?? '';
      const wpRaw = url.searchParams.get('waypoints');
      const wps = wpRaw ? wpRaw.split('|') : [];
      assert.ok(wps.length <= 3, `Expected <= 3 intermediate pins, got ${wps.length} for count=${count}`);

      if (idx === 0) {
        urlPinChain.push(origin);
      } else {
        // Junction overlap matches previous leg destination
        assert.equal(origin, urlPinChain[urlPinChain.length - 1]);
      }
      urlPinChain.push(...wps, dest);
    });

    assert.deepEqual(urlPinChain, allPts.map(fmt), `URL pins mismatch for count=${count}`);
  }
});

test('buildGpxTrackXml exports GPX 1.1 with escaped metadata, shaping waypoints, and exact track points', () => {
  const shaping = pts(4);
  const track = pts(10);
  const xml = buildGpxTrackXml(
    {
      title: 'Seven Springs & Cave Creek <Trail>',
      description: 'Backcountry "dirt" ride',
      surface: 'gravel',
      tags: ['dirt'],
    },
    track,
    shaping,
    { isEstimate: true },
  );

  assert.match(xml, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<gpx version="1\.1"/);
  assert.match(xml, /Seven Springs &amp; Cave Creek &lt;Trail&gt;/);
  assert.match(xml, /\[Estimated trail corridor — unverified path\]/);
  assert.equal((xml.match(/<wpt /g) ?? []).length, 4);
  assert.equal((xml.match(/<trkpt /g) ?? []).length, 10);
  assert.equal(sanitizeGpxFilename('Seven Springs & Cave Creek!'), 'seven-springs-cave-creek.gpx');
});

test('RouteDetails and RouteEditor wire verified badge, GPX export, and invalidate trailVerified on edits', () => {
  const details = readFileSync('src/pages/RouteDetails.tsx', 'utf8');
  assert.match(details, /isVerifiedTrailTrack/);
  assert.match(details, /Verified trail track/);
  assert.match(details, /buildGoogleMapsSegments/);
  assert.match(details, /Download GPX track/);
  assert.match(details, /Google Maps may reroute onto faster paved roads/);
  assert.match(details, /Estimated trail corridor/);

  const editor = readFileSync('src/pages/RouteEditor.tsx', 'utf8');
  assert.match(editor, /shouldPreserveVerifiedTrail/);
  assert.match(editor, /pathUnchanged: waypointsUnchanged/);
  assert.match(editor, /manualRecalc: hasManualCalculation/);
  assert.match(editor, /trailVerified: provenancePayload.trailVerified/);
});
