import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildGoogleMapsSegments,
  buildGpxTrackXml,
  GOOGLE_MAPS_MAX_INTERMEDIATE,
  isTrailRoute,
  isUnverifiedTrailEstimate,
  sanitizeGpxFilename,
  shouldPreserveVerifiedTrail,
} from '../src/lib/trailFidelity.ts';
import type { LatLng } from '../src/types.ts';

function pts(count: number): LatLng[] {
  return Array.from({ length: count }, (_, i) => ({
    lat: 34.0 + i * 0.05,
    lng: -112.0 - i * 0.05,
  }));
}

test('isTrailRoute, isUnverifiedTrailEstimate, and shouldPreserveVerifiedTrail enforce trail fidelity', () => {
  assert.equal(isTrailRoute({ surface: 'gravel', tags: [], difficulty: 'Moderate' }), true);
  assert.equal(isTrailRoute({ surface: 'mixed', tags: [], difficulty: 'Moderate' }), true);
  assert.equal(isTrailRoute({ surface: 'paved', tags: ['dirt'], difficulty: 'Moderate' }), true);
  assert.equal(isTrailRoute({ surface: 'paved', tags: [], difficulty: 'Backcountry' }), true);
  assert.equal(isTrailRoute({ surface: 'paved', tags: ['curves'], difficulty: 'Moderate' }), false);

  assert.equal(isUnverifiedTrailEstimate({ surface: 'gravel', tags: [], difficulty: 'Backcountry' }, null), true);
  assert.equal(isUnverifiedTrailEstimate({ surface: 'gravel', tags: [], difficulty: 'Backcountry' }, pts(2)), false);
  assert.equal(isUnverifiedTrailEstimate({ surface: 'paved', tags: [], difficulty: 'Moderate' }, null), false);

  assert.equal(
    shouldPreserveVerifiedTrail({
      mode: 'edit',
      isTrail: true,
      hasCachedGeometry: true,
      waypointsUnchanged: true,
      manualRecalc: false,
    }),
    true,
  );
  assert.equal(
    shouldPreserveVerifiedTrail({
      mode: 'edit',
      isTrail: true,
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
      hasCachedGeometry: true,
      waypointsUnchanged: false,
      manualRecalc: true,
    }),
    false,
  );
});

test('buildGoogleMapsSegments preserves all ordered shaping points with <= 3 intermediate stops per leg', () => {
  assert.equal(GOOGLE_MAPS_MAX_INTERMEDIATE, 3);

  // 5 waypoints -> 1 leg (origin + 3 intermediate + destination)
  const seg5 = buildGoogleMapsSegments(pts(5));
  assert.equal(seg5.length, 1);
  assert.equal(seg5[0].intermediate.length, 3);
  assert.equal(seg5[0].label, 'Open route in Google Maps');

  // 9 waypoints -> 2 continuous overlapping legs, every stop preserved
  const p9 = pts(9);
  const seg9 = buildGoogleMapsSegments(p9);
  assert.equal(seg9.length, 2);
  assert.equal(seg9[0].intermediate.length, 3);
  assert.equal(seg9[1].intermediate.length, 3);
  assert.deepEqual(seg9[0].destination, seg9[1].origin);
  assert.equal(seg9[0].label, 'Google Maps: Leg 1 of 2');
  assert.equal(seg9[1].label, 'Google Maps: Leg 2 of 2');

  // Reconstructed sequence must equal original 9 points identically
  const reconstructed = [
    seg9[0].origin,
    ...seg9[0].intermediate,
    seg9[0].destination,
    ...seg9[1].intermediate,
    seg9[1].destination,
  ];
  assert.deepEqual(reconstructed, p9);

  // Each URL honors <= 3 intermediate stops
  for (const s of seg9) {
    const parsed = new URL(s.url);
    const wp = parsed.searchParams.get('waypoints');
    const count = wp ? wp.split('|').length : 0;
    assert.ok(count <= 3);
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

test('RouteDetails and RouteEditor wire trail fidelity warnings, GPX export, and auto-recalc guard', () => {
  const details = readFileSync('src/pages/RouteDetails.tsx', 'utf8');
  assert.match(details, /buildGoogleMapsSegments/);
  assert.match(details, /Download GPX track/);
  assert.match(details, /Google Maps may reroute onto faster paved roads/);
  assert.match(details, /Estimated trail corridor/);

  const editor = readFileSync('src/pages/RouteEditor.tsx', 'utf8');
  assert.match(editor, /shouldPreserveVerifiedTrail/);
  assert.match(editor, /isTrailRoute/);
});
