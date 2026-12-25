import test from 'node:test';
import assert from 'node:assert/strict';
import { auditBgt } from '../scripts/audit-bgt.mjs';

const rect = (minLng: number, minLat: number, maxLng: number, maxLat: number) => [
  [minLng, minLat],
  [maxLng, minLat],
  [maxLng, maxLat],
  [minLng, maxLat],
  [minLng, minLat],
];

const featureCollection = (features: unknown[]) => ({
  type: 'FeatureCollection',
  features,
});

const polygonFeature = (
  functie: string,
  rings: number[][][],
  extra: Record<string, unknown> = {},
) => ({
  type: 'Feature',
  properties: { status: 'bestaand', functie, ...extra },
  geometry: { type: 'Polygon', coordinates: rings },
});

test('densifies track to <=1m steps including endpoints and classifies single function', () => {
  // ~11.12 m north-south at 52N, 5E -> at least 12 intervals -> >= 13 samples.
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0001, lng: 5.0 },
  ];
  const fc = featureCollection([
    polygonFeature('rijbaan regionale weg', [rect(4.9999, 51.9999, 5.0001, 52.0002)]),
  ]);

  const result = auditBgt(track, fc);
  assert.ok(result.samples >= 13, `expected >= 13 samples, got ${result.samples}`);
  assert.deepEqual(result.counts, { 'rijbaan regionale weg': result.samples });
  assert.equal(result.uncovered, 0);
  assert.equal(result.ambiguous, 0);
});

test('filters out ended records (eind_registratie, termination_date) and non-bestaand status', () => {
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.00005, lng: 5.0 },
  ];
  const cover = [rect(4.9999, 51.9999, 5.0001, 52.0001)];
  const fc = featureCollection([
    polygonFeature('fietspad', cover, { eind_registratie: '2024-01-01T00:00:00Z' }),
    polygonFeature('voetpad', cover, { termination_date: '2024-06-01T00:00:00Z' }),
    polygonFeature('parkeervlak', cover, { status: 'plan' }),
    polygonFeature('rijbaan lokale weg', cover, { eind_registratie: null, termination_date: null }),
  ]);

  const result = auditBgt(track, fc);
  assert.deepEqual(result.counts, { 'rijbaan lokale weg': result.samples });
  assert.equal(result.uncovered, 0);
  assert.equal(result.ambiguous, 0);
});

test('respects polygon holes as uncovered when no other active feature covers them', () => {
  // Track runs west -> east across outer box and through its central hole.
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0, lng: 5.0003 },
  ];
  const outer = rect(4.99995, 51.9999, 5.00035, 52.0001);
  const hole = rect(5.0001, 51.99995, 5.0002, 52.00005);
  const fc = featureCollection([polygonFeature('rijbaan regionale weg', [outer, hole])]);

  const result = auditBgt(track, fc);
  assert.ok(result.counts['rijbaan regionale weg'] > 0);
  assert.ok(result.uncovered > 0);
  assert.equal(result.ambiguous, 0);
  assert.equal(result.counts['rijbaan regionale weg'] + result.uncovered, result.samples);
});

test('supports MultiPolygon geometries across disconnected parts', () => {
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0, lng: 5.0003 },
  ];
  const fc = featureCollection([
    {
      type: 'Feature',
      properties: { status: 'bestaand', functie: 'fietspad' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [rect(4.99995, 51.9999, 5.0001, 52.0001)],
          [rect(5.0002, 51.9999, 5.00035, 52.0001)],
        ],
      },
    },
  ]);

  const result = auditBgt(track, fc);
  assert.ok(result.counts.fietspad > 0);
  assert.ok(result.uncovered > 0);
  assert.equal(result.ambiguous, 0);
  assert.equal(result.counts.fietspad + result.uncovered, result.samples);
});

test('counts distinct multi-function overlaps as ambiguous without double-counting same function', () => {
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0, lng: 5.0001 },
  ];
  const cover = [rect(4.9999, 51.9999, 5.0002, 52.0001)];

  // Two overlapping polygons with the SAME function must count once, not ambiguous.
  const sameFn = auditBgt(
    track,
    featureCollection([
      polygonFeature('rijbaan lokale weg', cover),
      polygonFeature('rijbaan lokale weg', cover),
    ]),
  );
  assert.deepEqual(sameFn.counts, { 'rijbaan lokale weg': sameFn.samples });
  assert.equal(sameFn.ambiguous, 0);
  assert.equal(sameFn.uncovered, 0);

  // Two overlapping polygons with DIFFERENT functions must count separately as ambiguous.
  const diffFn = auditBgt(
    track,
    featureCollection([
      polygonFeature('rijbaan lokale weg', cover),
      polygonFeature('fietspad', cover),
    ]),
  );
  assert.deepEqual(diffFn.counts, {});
  assert.equal(diffFn.ambiguous, diffFn.samples);
  assert.equal(diffFn.uncovered, 0);
});

test('empty FeatureCollection marks every densified sample uncovered', () => {
  const result = auditBgt(
    [
      { lat: 52.0, lng: 5.0 },
      { lat: 52.0, lng: 5.00001 },
    ],
    featureCollection([]),
  );
  assert.ok(result.samples >= 2);
  assert.deepEqual(result.counts, {});
  assert.equal(result.uncovered, result.samples);
  assert.equal(result.ambiguous, 0);
});

test('rejects invalid tracks, FeatureCollections, and malformed geometries', () => {
  const validTrack = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0001, lng: 5.0 },
  ];
  const validFc = featureCollection([]);

  assert.throws(() => auditBgt([], validFc));
  assert.throws(() => auditBgt([{ lat: 52, lng: 5 }], validFc));
  assert.throws(() => auditBgt([{ lat: 52, lng: 5 }, { lat: 52, lng: 5 }], validFc));
  assert.throws(() => auditBgt([{ lat: 95, lng: 5 }, { lat: 52, lng: 5 }], validFc));
  assert.throws(() => auditBgt([{ lat: 52, lng: Number.NaN }, { lat: 52, lng: 5 }], validFc));

  assert.throws(() => auditBgt(validTrack, null));
  assert.throws(() => auditBgt(validTrack, { type: 'Feature', features: [] }));
  assert.throws(() =>
    auditBgt(
      validTrack,
      featureCollection([
        {
          type: 'Feature',
          properties: { status: 'bestaand', functie: 'fietspad' },
          geometry: { type: 'LineString', coordinates: [[5, 52], [5.001, 52]] },
        },
      ]),
    ),
  );
  assert.throws(() =>
    auditBgt(
      validTrack,
      featureCollection([
        polygonFeature('fietspad', [
          [
            [5, 52],
            [5.001, 52],
            [5.001, 52.001],
            [5, 52.001],
          ],
        ]),
      ]),
    ),
  );
});
