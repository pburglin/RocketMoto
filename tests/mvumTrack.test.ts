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

import { reviewMvumRoadLink } from '../scripts/mvum-track.mjs';
import { fetchMvumRoadLink } from '../scripts/catalog-mvum.mjs';

const fisher = { id: '95479B', adminorg: '081005', rte_cn: '6028010318' };
const roadPath = [path[0], [-81.499, 34.0015], [-81.5, 34.003004], [-81.5, 34.004]];

function roadFixture(attributes = {}, points = roadPath) {
  return fixture({
    ...fisher, mvum_symbol_name: 'Special Designation, Yearlong', routestatus: 'EX - EXISTING', system: 'NFSR - NATIONAL FOREST SYSTEM ROAD',
    ...attributes,
  }, [points]);
}

test('road review measures the curved section only and preserves the unrounded mismatch', async () => {
  const layers = [];
  const report = await fetchMvumRoadLink({ trail: identity, road: fisher }, async url => {
    layers.push(url.pathname.split('/').at(-2));
    return Response.json(layers.length === 1 ? fixture() : roadFixture());
  });
  assert.deepEqual(layers, ['2', '1']);
  assert.equal(report.status, 'needs_review');
  assert.equal(report.start.gapM, 0);
  assert.ok(report.end.gapM > 0.4 && report.end.gapM < 0.5);
  assert.equal(report.end.index, 2);
  assert.ok(report.roadSectionM > 375 && report.roadSectionM < 390);
  assert.equal('polyline' in report, false);
  const reversed = reviewMvumRoadLink(fixture(), roadFixture({}, [...roadPath].reverse()), identity, fisher);
  assert.equal(reversed.roadSectionM, report.roadSectionM);
});

test('road review withholds a section for missing, ambiguous or coincident junctions', () => {
  for (const points of [roadPath.slice(1), [path[0], ...roadPath], [...roadPath, path.at(-1)]]) {
    assert.equal(reviewMvumRoadLink(fixture(), roadFixture({}, points), identity, fisher).roadSectionM, null);
  }
  const loop = fixture({}, [[...path, path[1], path[0]]]);
  assert.equal(reviewMvumRoadLink(loop, roadFixture(), identity, fisher).roadSectionM, null);
});

test('road review rejects highway-only, stale, mismatched and incomplete road records', () => {
  for (const attrs of [{ mvum_symbol_name: 'Roads open to highway legal vehicles only, Yearlong' },
    { mvum_symbol_name: null }, { motorcycle: null }, { motorcycle_datesopen: '05/01-09/30' },
    { routestatus: null }, { system: null }, { rte_cn: 'wrong' }, { seasonal: 'seasonal' }]) {
    assert.throws(() => reviewMvumRoadLink(fixture(), roadFixture(attrs), identity, fisher));
  }
  const other = { ...fisher, adminorg: '081003' };
  assert.throws(() => reviewMvumRoadLink(fixture(), roadFixture(other), identity, other));
  assert.throws(() => reviewMvumRoadLink(fixture(), { ...roadFixture(), exceededTransferLimit: true }, identity, fisher));
});

test('road audit flags a possible shared approach in either direction without closing the track', () => {
  const line = [...path, [-81.499, 34.002], [-81.5, 34.001004]];
  for (const reverse of [false, true]) {
    const report = reviewMvumRoadLink(fixture({}, [reverse ? [...line].reverse() : line]), roadFixture(), identity, fisher);
    assert.equal(report.status, 'needs_review');
    assert.equal(report.roadSectionM, null);
    assert.equal(report.interiorReturns.length, 1);
    const hit = report.interiorReturns[0];
    assert.equal(hit.endpoint, reverse ? 'start' : 'end');
    assert.equal(hit.index, reverse ? 3 : 1);
    assert.ok(hit.gapM > 0.4 && hit.gapM < 0.5);
    assert.ok(hit.loopM > 500 && hit.loopM < 520);
    assert.ok(hit.tailM > 111 && hit.tailM < 112);
    assert.equal('polyline' in report, false);
  }
});

test('road audit retains multiple interior matches and ignores nearby consecutive samples', () => {
  const line = [...path, path[1], path[2], path[1], [-81.5, 34.001001]];
  const report = reviewMvumRoadLink(fixture({}, [line]), roadFixture(), identity, fisher);
  assert.deepEqual(report.interiorReturns.map(hit => hit.index), [1, 3]);
  assert.deepEqual(reviewMvumRoadLink(fixture(), roadFixture(), identity, fisher).interiorReturns, []);
});
