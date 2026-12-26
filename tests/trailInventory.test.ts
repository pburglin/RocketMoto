import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectJunctions, reviewTrailInventory } from '../scripts/catalog-trail-inventory.mjs';

const line = [[-87, 34], [-87, 34.001], [-87.001, 34.001], [-87.001, 34]];
const feature = (path = line, attributes = {}) => ({
  attributes: { trail_no: 'A', trail_cn: '123', terra_motorized: 'Y', ...attributes },
  geometry: { paths: [path] },
});
const data = (attributes = {}) => ({
  features: [feature(line, attributes)], spatialReference: { wkid: 4326 }, geometryType: 'esriGeometryPolyline',
});
const ids = { A: '123' };

test('motorcycle restrictions take precedence over management or ATV dates', () => {
  const dates = '01/01-12/31';
  const [restricted] = reviewTrailInventory(data({ motorcycle_restricted: dates, motorcycle_managed: dates }), ids);
  assert.equal(restricted.review, 'restriction');
  assert.equal(restricted.restricted, dates);
  assert.equal(reviewTrailInventory(data({ atv_managed: dates }), ids)[0].review, 'unconfirmed');
  const [managed] = reviewTrailInventory(data({ motorcycle_managed: dates }), ids);
  assert.equal(managed.review, 'managed');
  assert.equal(managed.status, 'needs_review');
  assert.ok(managed.gapM > 90 && managed.lengthM > 300);
  assert.doesNotMatch(JSON.stringify(managed), /geometry|polyline|paths/);
});

test('incomplete or ambiguous records and invalid coordinates cannot support a review', () => {
  for (const bad of [{ exceededTransferLimit: true }, { transform: {} }, { spatialReference: { wkid: 3857 } },
    { features: [] }, { features: [feature(), feature()] }, { features: [feature([[0, NaN], [0, 0]])] }]) {
    assert.throws(() => reviewTrailInventory({ ...data(), ...bad }, ids));
  }
  assert.throws(() => reviewTrailInventory(data(), { A: 'wrong' }));
});

test('branch junctions retain source order and follow the main trail around bends', () => {
  const spur = feature([line[3], line[1]]);
  const result = inspectJunctions(feature(), spur);
  assert.deepEqual(result.indices, [3, 1]);
  assert.ok(result.sectionM > 200 && result.sectionM < 210);
  assert.equal(inspectJunctions(feature([...line, line[1]]), spur), null);
  assert.equal(inspectJunctions(feature(), feature([line[3], line[3]])), null);
  assert.equal(inspectJunctions(feature(), feature([line[1], [-87.01, 34]])), null);
});

test('closed trail junctions measure both arcs independently of the first vertex', () => {
  const ring = feature([...line, line[0]]);
  const branch = feature([line[0], [-87.002, 34.001], line[3]]);
  const result = inspectJunctions(ring, branch);
  assert.deepEqual(result.indices, [0, 3]);
  assert.deepEqual(result.junctionOffsetsM, [0, 0]);
  assert.ok(result.arcsM[0] > 90 && result.arcsM[0] < 93);
  assert.equal(result.arcsM[1], result.sectionM);
  const rotated = feature([...line.slice(2), ...line.slice(0, 3)]);
  const other = inspectJunctions(rotated, branch);
  for (const i of [0, 1]) {
    assert.ok(Math.abs(result.branchPlusArcM[i] - other.branchPlusArcM[i]) < 1e-6);
    assert.ok(result.branchPlusArcM[i] > result.arcsM[i] + 300);
  }
  assert.equal(inspectJunctions(feature([...line, line[0], line[0]]), branch), null);
  assert.equal(inspectJunctions(feature(), branch).arcsM, undefined);
});

test('nearby junctions retain their offsets without inventing connecting roads', () => {
  const branch = feature([[-87.000005, 34], line[2]]);
  const result = inspectJunctions(feature([...line, line[0]]), branch);
  assert.ok(result.junctionOffsetsM[0] > 0.4 && result.junctionOffsetsM[0] < 0.5);
  assert.equal(result.junctionOffsetsM[1], 0);
  assert.doesNotMatch(JSON.stringify(result), /geometry|polyline|paths/);
});
