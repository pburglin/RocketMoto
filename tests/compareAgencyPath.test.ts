import test from 'node:test';
import assert from 'node:assert/strict';
import { compareAgencyPath } from '../scripts/compare-agency-path.mjs';
import { haversineMeters } from '../scripts/catalog-corridors.mjs';

const point = (lng: number, lat = 0) => ({ lat, lng });
const feature = (objectid: number, ...paths: number[][][]) => ({ attributes: { objectid }, geometry: { paths } });
const track = [point(0), point(0.01)];

test('agency comparison samples actual endpoints and carries distance through short edges', () => {
  const road = feature(1, [[0.01, 0], [0.0001, 0], [0, 0]]);
  const result = compareAgencyPath(track, [road]);
  assert.equal(result.spacingMeters, 100);
  for (const coverage of [result.trackToAgency, result.agencyToTrack]) {
    assert.equal(coverage.samples, 13);
    assert.equal(coverage.within100m, 13);
    assert.equal(coverage.within250m, 13);
    assert.ok(coverage.maxMeters < 0.001);
  }
  const exactStep = haversineMeters(track[0], track[1]);
  assert.equal(compareAgencyPath(track, [road], { spacingMeters: exactStep }).trackToAgency.samples, 2);
});

test('multipart paths restart independently and never bridge a gap in either direction', () => {
  const split = feature(3, [[0, 0], [0.0005, 0]], [[0.0095, 0], [0.01, 0]]);
  const result = compareAgencyPath(track, [split]);
  assert.equal(result.agencyToTrack.samples, 4);
  assert.equal(result.agencyToTrack.within100m, 4);
  assert.ok(result.trackToAgency.maxMeters > 450);
  assert.ok(result.trackToAgency.within100m < result.trackToAgency.within250m);
  assert.ok(result.trackToAgency.within250m < result.trackToAgency.samples);
});

test('per-feature counts use the entire track and aggregate in input order', () => {
  const result = compareAgencyPath(track, [
    feature(20, [[0, 0], [0.01, 0]]),
    feature(10, [[0.003, 0.0015], [0.003, 0.003]]),
  ], { spacingMeters: 2000 });
  assert.deepEqual(result.perFeature.map(({ objectid, samples, within100m, within250m }) =>
    [objectid, samples, within100m, within250m]), [[20, 2, 2, 2], [10, 2, 0, 1]]);
  assert.equal(result.agencyToTrack.samples, 4);
  assert.equal(result.agencyToTrack.within100m, 2);
  assert.equal(result.agencyToTrack.within250m, 3);
  assert.ok(result.agencyToTrack.maxMeters > 333 && result.agencyToTrack.maxMeters < 334);
  assert.equal(result.agencyToTrack.maxMeters, result.perFeature[1].maxMeters);
  assert.equal(result.trackToAgency.within100m, 2);
});

test('invalid points, empty parts and zero-length lines fail instead of bridging or disappearing', () => {
  const road = feature(1, [[0, 0], [0.01, 0]]);
  for (const spacingMeters of [0, -1, NaN, Infinity]) {
    assert.throws(() => compareAgencyPath(track, [road], { spacingMeters }), /spacingMeters/);
  }
  for (const bad of [[], [point(0)], [point(0), point(0)], [track[0], point(NaN), track[1]]]) {
    assert.throws(() => compareAgencyPath(bad, [road]), /track/);
  }
  for (const bad of [[], [feature(2)], [road, feature(2, [])], [feature(3, [[0, 0], [181, 1]])],
    [feature(4, [[0, 0], [0, 95], [1, 1]])], [feature(5, [[0, 0], [0, 0]])]]) {
    assert.throws(() => compareAgencyPath(track, bad), /Esri/);
  }
});

test('accepts the uppercase object IDs provided by ADOT and Coconino County', () => {
  const road = { attributes: { OBJECTID: 25681 }, geometry: { paths: [[[0, 0], [0.01, 0]]] } };
  const result = compareAgencyPath(track, [road]);
  assert.equal(result.perFeature[0].objectid, 25681);
  assert.equal(result.trackToAgency.within100m, result.trackToAgency.samples);
});

test('synthetic NPS FID zero is preserved and never overrides object IDs', () => {
  const geometry = { paths: [[[0, 0], [0.01, 0]]] };
  const result = compareAgencyPath(track, [
    { attributes: { FID: 0 }, geometry },
    { attributes: { OBJECTID: 2, FID: 5 }, geometry },
    { attributes: { objectid: 3, FID: 6 }, geometry },
  ]);
  assert.deepEqual(result.perFeature.map(f => f.objectid), [0, 2, 3]);
});
