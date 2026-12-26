import test from 'node:test';
import assert from 'node:assert/strict';
import { auditSurface } from '../scripts/audit-surface.mjs';
import { haversineMeters } from '../scripts/catalog-corridors.mjs';
import { sampleTrack } from '../scripts/catalog-terrain.mjs';

const EARTH_RADIUS_M = 6_371_000;
const SPACING_SCALE = 12.5;
const DEG_PER_METER_EQUATOR = 180 / (Math.PI * EARTH_RADIUS_M);
const STEP_M = 19.9; // < 20 m so N intervals stay cleanly at Math.ceil(totalMeters / 20) === N

function degAtEquator(meters: number): number {
  return meters * DEG_PER_METER_EQUATOR;
}

function makeFeature(objectId: number, surface: string, paths: number[][][]) {
  return {
    attributes: {
      OBJECTID: objectId,
      SurfaceType_Value: surface,
    },
    geometry: { paths },
  };
}

function makeStubAt(objectId: number, lng: number, surface = 'Asphalt') {
  return makeFeature(objectId, surface, [
    [
      [lng, 0],
      [lng, degAtEquator(10)],
    ],
  ]);
}

function makeEquatorialTrack(intervals: number, startLng = 0) {
  const endLng = startLng + degAtEquator(intervals * STEP_M);
  const track = [
    { lat: 0, lng: startLng },
    { lat: 0, lng: endLng },
  ];
  const totalMeters = haversineMeters(track[0], track[1]);
  const sampled = sampleTrack(track, (totalMeters / 1000) * SPACING_SCALE);
  assert.equal(sampled.length, intervals + 1);
  const actualKm = sampled.map((point) => haversineMeters(track[0], point) / 1000);
  return { track, sampled, actualKm, totalMeters };
}

test('auditSurface preserves exact return without gaps when options or threshold are omitted', () => {
  const { track, sampled } = makeEquatorialTrack(4);
  const features = [makeStubAt(1, sampled[0].lng), makeStubAt(2, sampled[4].lng)];

  const baseline = auditSurface(track, features);
  assert.deepEqual(Object.keys(baseline).sort(), ['counts', 'maxMeters', 'samples']);
  assert.equal('gaps' in baseline, false);
  assert.equal(baseline.samples, 5);
  assert.ok(baseline.maxMeters > 39 && baseline.maxMeters < 41);

  assert.deepEqual(auditSurface(track, features, undefined), baseline);
  assert.deepEqual(auditSurface(track, features, {}), baseline);
  assert.deepEqual(auditSurface(track, features, { gapThresholdMeters: undefined }), baseline);
});

test('auditSurface uses strict threshold inequality and returns empty gaps when none exceed it', () => {
  const { track, sampled } = makeEquatorialTrack(4);
  const onCenterline = [
    makeFeature(1, 'Asphalt', [
      [
        [sampled[0].lng, 0],
        [sampled[4].lng, 0],
      ],
    ]),
  ];

  const zeroResult = auditSurface(track, onCenterline, { gapThresholdMeters: 0 });
  assert.deepEqual(zeroResult.gaps, []);
  assert.equal(zeroResult.samples, 5);

  const offsetFeatures = [makeStubAt(1, sampled[0].lng), makeStubAt(2, sampled[4].lng)];
  const baseline = auditSurface(track, offsetFeatures);
  const atMax = auditSurface(track, offsetFeatures, { gapThresholdMeters: baseline.maxMeters });
  assert.equal(atMax.samples, baseline.samples);
  assert.equal(atMax.maxMeters, baseline.maxMeters);
  assert.deepEqual(atMax.counts, baseline.counts);
  assert.deepEqual(atMax.gaps, []);
});

test('auditSurface picks the first max sample on an exact tie in equatorial geometry', () => {
  // Two symmetric endpoints < 20 m apart produce no interior samples, so the
  // exact input coordinates are projected to the vertical feature at lng = 0.
  const track = [
    { lat: 0, lng: -0.00006 },
    { lat: 0, lng: 0.00006 },
  ];
  const origin = { lat: 0, lng: 0 };
  const totalMeters = haversineMeters(track[0], track[1]);
  assert.ok(totalMeters < 20, `expected endpoints < 20 m apart, got ${totalMeters}`);

  const expectedMeters = haversineMeters(track[0], origin);
  assert.equal(expectedMeters, haversineMeters(track[1], origin));

  const features = [makeStubAt(1, 0)];
  const result = auditSurface(track, features, { gapThresholdMeters: 1 });
  assert.equal(result.samples, 2);
  assert.equal(result.gaps.length, 1);

  const [gap] = result.gaps;
  assert.deepEqual(
    Object.keys(gap).sort(),
    ['endKm', 'maxMeters', 'peakLat', 'peakLng', 'samples', 'startKm'],
  );
  assert.equal(gap.samples, 2);
  assert.equal(gap.startKm, 0);
  assert.ok(
    Math.abs(gap.endKm - totalMeters / 1000) < 1e-12,
    `endKm=${gap.endKm} vs ${totalMeters / 1000}`,
  );
  assert.equal(gap.maxMeters, expectedMeters);
  assert.equal(gap.peakLat, 0);
  assert.equal(gap.peakLng, track[0].lng);
});

test('auditSurface reports disjoint runs and a final run in actual km', () => {
  const { track, sampled, actualKm } = makeEquatorialTrack(10);
  const features = [
    makeStubAt(1, sampled[0].lng),
    makeStubAt(2, sampled[3].lng),
    makeStubAt(3, sampled[4].lng),
    makeStubAt(4, sampled[5].lng),
    makeStubAt(5, sampled[6].lng),
  ];

  const result = auditSurface(track, features, { gapThresholdMeters: 10 });
  assert.equal(result.samples, 11);
  assert.equal(result.gaps.length, 2);

  const [first, final] = result.gaps;
  assert.equal(first.samples, 2);
  assert.ok(Math.abs(first.startKm - actualKm[1]) < 1e-4);
  assert.ok(Math.abs(first.endKm - actualKm[2]) < 1e-4);
  assert.ok(Math.abs(first.maxMeters - STEP_M) < 0.05);
  assert.equal(first.peakLat, 0);

  assert.equal(final.samples, 4);
  assert.ok(Math.abs(final.startKm - actualKm[7]) < 1e-4);
  assert.ok(Math.abs(final.endKm - actualKm[10]) < 1e-4);
  assert.ok(Math.abs(final.maxMeters - 4 * STEP_M) < 0.1);
  assert.equal(final.peakLat, 0);
  assert.equal(final.peakLng, sampled[10].lng);

  // Confirm km are actual route km, not scaled by SPACING_SCALE (12.5x)
  assert.ok(final.endKm < 0.25, `expected actual km < 0.25, got ${final.endKm}`);
});

test('auditSurface reports a starting run and a single-sample disjoint run', () => {
  const { track, sampled, actualKm } = makeEquatorialTrack(6);
  const features = [
    makeStubAt(1, sampled[2].lng),
    makeStubAt(2, sampled[3].lng),
    makeStubAt(3, sampled[5].lng),
    makeStubAt(4, sampled[6].lng),
  ];

  const result = auditSurface(track, features, { gapThresholdMeters: 10 });
  assert.equal(result.gaps.length, 2);

  const [startGap, singleGap] = result.gaps;
  assert.equal(startGap.samples, 2);
  assert.equal(startGap.startKm, 0);
  assert.ok(Math.abs(startGap.endKm - actualKm[1]) < 1e-4);
  assert.ok(Math.abs(startGap.maxMeters - 2 * STEP_M) < 0.05);
  assert.equal(startGap.peakLat, 0);
  assert.equal(startGap.peakLng, sampled[0].lng);

  assert.equal(singleGap.samples, 1);
  assert.ok(Math.abs(singleGap.startKm - actualKm[4]) < 1e-4);
  assert.ok(Math.abs(singleGap.endKm - actualKm[4]) < 1e-4);
  assert.equal(singleGap.startKm, singleGap.endKm);
  assert.ok(Math.abs(singleGap.maxMeters - STEP_M) < 0.05);
  assert.equal(singleGap.peakLat, 0);
  assert.equal(singleGap.peakLng, sampled[4].lng);
});

test('auditSurface rejects invalid gapThresholdMeters values', () => {
  const { track, sampled } = makeEquatorialTrack(2);
  const features = [makeStubAt(1, sampled[0].lng)];

  const invalidThresholds: unknown[] = [
    -1,
    -0.001,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    '10',
    null,
    true,
    {},
  ];

  for (const gapThresholdMeters of invalidThresholds) {
    assert.throws(() =>
      auditSurface(track, features, { gapThresholdMeters } as { gapThresholdMeters: number }),
    );
  }
});
