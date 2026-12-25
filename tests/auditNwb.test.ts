import test from 'node:test';
import assert from 'node:assert/strict';
import { auditNwb } from '../scripts/audit-nwb.mjs';

const lineFeature = (
  wvk_id: string | number,
  rijrichtng: unknown,
  coords: number[][],
) => ({
  type: 'Feature',
  properties: { wvk_id, rijrichtng },
  geometry: { type: 'LineString', coordinates: coords },
});

const multiLineFeature = (
  wvk_id: string | number,
  rijrichtng: unknown,
  lines: number[][][],
) => ({
  type: 'Feature',
  properties: { wvk_id, rijrichtng },
  geometry: { type: 'MultiLineString', coordinates: lines },
});

test('samples each track segment including both ends every <= 2m', () => {
  // ~11.12 m north-south at 52N -> ceil(11.12 / 2) = 6 intervals -> 7 samples per segment.
  const seg1End = { lat: 52.0001, lng: 5.0 };
  const track = [
    { lat: 52.0, lng: 5.0 },
    seg1End,
    { lat: 52.0001, lng: 5.00015 }, // ~10.27 m east -> 6 intervals -> 7 samples.
  ];
  const features = [
    lineFeature('101', 'H', [[5.0, 52.0], [5.0, 52.0001]]),
    lineFeature('102', 'H', [[5.0, 52.0001], [5.00015, 52.0001]]),
  ];

  const result = auditNwb(track, features);
  assert.equal(result.samples, 14);
  assert.equal(result.unmatched, 0);
  assert.ok(result.maxMeters !== null && result.maxMeters < 0.1);
  assert.deepEqual(result.sectionIds, ['101', '102']);
  assert.ok(result.worstPoint !== null);
});

test('enforces rijrichtng H, T, B and ignores all other values', () => {
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0001, lng: 5.0 },
  ];

  // H in opposite direction must not match.
  const wrongH = auditNwb(track, [lineFeature('1', 'H', [[5.0, 52.0001], [5.0, 52.0]])]);
  assert.equal(wrongH.unmatched, wrongH.samples);
  assert.equal(wrongH.maxMeters, null);
  assert.equal(wrongH.worstPoint, null);
  assert.deepEqual(wrongH.sectionIds, []);

  // T in opposite geometry direction matches northbound travel.
  const okT = auditNwb(track, [lineFeature('2', 'T', [[5.0, 52.0001], [5.0, 52.0]])]);
  assert.equal(okT.unmatched, 0);
  assert.deepEqual(okT.sectionIds, ['2']);

  // B matches in either geometry direction.
  const okB = auditNwb(track, [lineFeature('3', 'B', [[5.0, 52.0001], [5.0, 52.0]])]);
  assert.equal(okB.unmatched, 0);
  assert.deepEqual(okB.sectionIds, ['3']);

  // Unknown/empty/null rijrichtng values are ignored.
  const ignored = auditNwb(track, [
    lineFeature('4', 'O', [[5.0, 52.0], [5.0, 52.0001]]),
    lineFeature('5', '', [[5.0, 52.0], [5.0, 52.0001]]),
    lineFeature('6', null, [[5.0, 52.0], [5.0, 52.0001]]),
  ]);
  assert.equal(ignored.unmatched, ignored.samples);
  assert.deepEqual(ignored.sectionIds, []);
});

test('supports MultiLineString and deduplicates matched wvk_id', () => {
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0002, lng: 5.0 },
  ];
  const features = [
    multiLineFeature(200, 'H', [
      [[5.0, 52.0], [5.0, 52.0001]],
      [[5.0, 52.0001], [5.0, 52.0002]],
    ]),
  ];

  const result = auditNwb(track, features);
  assert.equal(result.unmatched, 0);
  assert.ok(result.maxMeters !== null && result.maxMeters < 0.1);
  assert.deepEqual(result.sectionIds, ['200']);
});

test('applies 60-degree heading filter with cosine longitude correction', () => {
  // Heading north: 0 deg. At 52N, cos(52) = 0.61566.
  // An edge angled ~55 deg east of north is compatible; ~65 deg east of north is not.
  const cos52 = Math.cos((52 * Math.PI) / 180);
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0001, lng: 5.0 },
  ];
  const dLat = 0.0002;
  const edgeAtAngle = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const dLng = (Math.tan(rad) * dLat) / cos52;
    return [
      [5.0 - dLng / 2, 52.0 - dLat / 2],
      [5.0 + dLng / 2, 52.0 + dLat / 2],
    ];
  };

  const compatible = auditNwb(track, [lineFeature('55deg', 'H', edgeAtAngle(55))]);
  assert.equal(compatible.unmatched, 0);
  assert.deepEqual(compatible.sectionIds, ['55deg']);

  const incompatible = auditNwb(track, [lineFeature('65deg', 'H', edgeAtAngle(65))]);
  assert.equal(incompatible.unmatched, incompatible.samples);
  assert.equal(incompatible.maxMeters, null);
  assert.deepEqual(incompatible.sectionIds, []);
});

test('reports exact distance beyond 20m without cap and tracks worstPoint', () => {
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0, lng: 5.002 },
  ];
  // Parallel road ~50 m north of track (0.00045 deg lat ≈ 50 m).
  const road = lineFeature('far', 'H', [[5.0, 52.00045], [5.002, 52.00045]]);
  const result = auditNwb(track, [road]);

  assert.equal(result.unmatched, result.samples);
  assert.deepEqual(result.sectionIds, []);
  assert.ok(result.maxMeters !== null && result.maxMeters > 45 && result.maxMeters < 55);
  assert.ok(result.worstPoint !== null);
  assert.equal(result.worstPoint.lat, 52.0);
});

test('handles 300 prefiltered sections accurately', () => {
  const track = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.001, lng: 5.0 },
  ];
  const features = Array.from({ length: 300 }, (_, i) => {
    const lngOffset = (i - 150) * 0.002;
    return lineFeature(`s-${i}`, 'B', [
      [5.0 + lngOffset, 51.999],
      [5.0 + lngOffset, 52.002],
    ]);
  });

  const result = auditNwb(track, features);
  assert.equal(result.unmatched, 0);
  assert.deepEqual(result.sectionIds, ['s-150']);
  assert.ok(result.maxMeters !== null && result.maxMeters < 0.1);
});

test('validates track and feature inputs', () => {
  const validTrack = [
    { lat: 52.0, lng: 5.0 },
    { lat: 52.0001, lng: 5.0 },
  ];

  assert.throws(() => auditNwb([], []));
  assert.throws(() => auditNwb([{ lat: 52, lng: 5 }], []));
  assert.throws(() => auditNwb([{ lat: 52, lng: 5 }, { lat: 52, lng: 5 }], []));
  assert.throws(() => auditNwb([{ lat: 95, lng: 5 }, { lat: 52, lng: 5 }], []));
  assert.throws(() => auditNwb(validTrack, null));
  assert.throws(() =>
    auditNwb(validTrack, [{ type: 'Feature', properties: { rijrichtng: 'H' }, geometry: { type: 'LineString', coordinates: [[5, 52], [5, 52.001]] } }]),
  );
  assert.throws(() =>
    auditNwb(validTrack, [{ type: 'Feature', properties: { wvk_id: '1', rijrichtng: 'H' }, geometry: { type: 'Point', coordinates: [5, 52] } }]),
  );
});
