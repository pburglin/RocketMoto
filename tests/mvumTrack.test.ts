import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewMvumTrack } from '../scripts/mvum-track.mjs';
import { decodePolyline5 } from '../src/lib/polyline.ts';
import { haversineKm } from '../src/lib/geo.ts';

const identity = { id: '2508', adminorg: '081005', rte_cn: '5056.006571' };
const path = [[-81.5, 34], [-81.5, 34.001], [-81.5, 34.003]];

function fixture(attributes = {}, paths = [path]) {
  return {
    geometryType: 'esriGeometryPolyline',
    spatialReference: { wkid: 4326 },
    features: [{
      attributes: {
        ...identity,
        trailstatus: 'EX - EXISTING',
        trailsystem: 'NFST - NATIONAL FOREST SYSTEM TRAIL',
        jurisdiction: 'FS - FOREST SERVICE',
        seasonal: 'yearlong',
        motorcycle: 'open',
        motorcycle_datesopen: '01/01-12/31',
        ...attributes,
      },
      geometry: { paths },
    }],
  };
}

test('preserves source order and measures an open track without closing it', () => {
  const response = fixture();
  const copy = structuredClone(response);
  const result = reviewMvumTrack(response, identity);
  const points = path.map(([lng, lat]) => ({ lat, lng }));
  assert.deepEqual(result.points, points);
  assert.deepEqual(decodePolyline5(result.polyline), points);
  assert.equal(result.distanceKm, 0.33);
  assert.equal(result.maxGapM, haversineKm(points[1], points[2]) * 1000);
  assert.equal(result.endpointGapM, haversineKm(points[0], points[2]) * 1000);
  assert.deepEqual(response, copy);
});

test('requires every identity field as an exact, nonempty string', () => {
  for (const key of Object.keys(identity)) {
    for (const value of [undefined, '', ' ', 2508, 'wrong']) {
      const changed = { ...identity, [key]: value };
      assert.throws(() => reviewMvumTrack(fixture(), changed), /identity/);
      assert.throws(() => reviewMvumTrack(fixture(changed), identity), /identity/);
    }
  }
});

test('rejects same-number Colorado seasonal trail even with its own identity', () => {
  const colorado = { ...identity, adminorg: '020101', rte_cn: '999.00001' };
  const response = fixture({ ...colorado, seasonal: 'seasonal', motorcycle_datesopen: '06/01-09/30' },
    [[[-106, 39], [-106, 39.001]]]);
  assert.throws(() => reviewMvumTrack(response, identity), /identity/);
  assert.throws(() => reviewMvumTrack(response, colorado), /seasonal/);
});

test('requires explicit existing NFST jurisdiction and full-year motorcycle designation', () => {
  for (const key of ['trailstatus', 'trailsystem', 'jurisdiction', 'seasonal', 'motorcycle', 'motorcycle_datesopen']) {
    for (const value of [undefined, 'closed']) {
      assert.throws(() => reviewMvumTrack(fixture({ [key]: value }), identity), new RegExp(key));
    }
  }
});

test('rejects incomplete, ambiguous and wrongly projected ArcGIS results', () => {
  const response = fixture();
  for (const override of [
    { error: { code: 400 } }, { exceededTransferLimit: true }, { features: [] },
    { features: [...response.features, ...response.features] }, { spatialReference: undefined },
    { spatialReference: { wkid: 3857 } }, { spatialReference: { wkid: 4326, latestWkid: 3857 } },
    { geometryType: 'esriGeometryPolygon' }, { transform: {} },
  ]) assert.throws(() => reviewMvumTrack({ ...response, ...override }, identity));
});

test('rejects multipart, degenerate, malformed, distant and out-of-bounds points', () => {
  for (const paths of [[], [path, path], [[]], [[path[0]]], [[path[0], path[0]]],
    [[path[0], path[2]]], [[[-1, 51], [-1, 51.001]]], [[[-181, 61], [-181, 61.001]]]]) {
    assert.throws(() => reviewMvumTrack(fixture({}, paths), identity));
  }
  for (const bad of [null, [], [34], [NaN, 34], [-81, Infinity], ['-81.5', 34], [34, -81.5]]) {
    assert.throws(() => reviewMvumTrack(fixture({}, [[path[0], bad, path[1]]]), identity));
  }
});

import { compareMvumCandidate, mvumQuery, reviewTrails } from '../scripts/catalog-mvum.mjs';

test('pins all three Forest Service keys and rejects malformed or duplicate batches before contact', async () => {
  const url = mvumQuery(identity);
  assert.equal(url.hostname, 'apps.fs.usda.gov');
  assert.equal(url.searchParams.get('where'), "id='2508' AND adminorg='081005' AND rte_cn='5056.006571'");
  const noContact = () => assert.fail('unexpected request');
  await assert.rejects(reviewTrails([identity, identity], noContact), /Duplicate/);
  for (const key of Object.keys(identity)) {
    await assert.rejects(reviewTrails([identity, { ...identity, [key]: "1' OR '1" }], noContact), /Invalid/);
  }
});

test('a matching trail remains review-only and changed draft evidence fails', async () => {
  const request = async () => Response.json(fixture());
  const [report] = await reviewTrails([identity], request);
  assert.equal(report.status, 'needs_review');
  const row = { ...report, roadCache: { polyline: report.polyline }, sources: [report.source] };
  assert.equal((await compareMvumCandidate(row, request)).pointCount, path.length);
  for (const change of [{ start: row.end }, { end: row.start }, { sources: [] },
    { distanceKm: 3 }, { roadCache: { polyline: 'other' } }]) {
    await assert.rejects(compareMvumCandidate({ ...row, ...change }, request), /endpoints|source|geometry/);
  }
  await assert.rejects(reviewTrails([identity], async () => new Response(null, { status: 503 })), /HTTP 503/);
});
