import test from 'node:test';
import assert from 'node:assert/strict';
import { checkNevadaAlignment } from '../scripts/check-nevada-alignment.mjs';

const pt = (lng: number, lat = 39) => ({ lat, lng });

function makeFeature(
  objectid: number,
  RouteNameFull: string,
  RouteID: string | number | undefined,
  ...paths: number[][][]
) {
  const attributes: Record<string, unknown> = { OBJECTID: objectid, RouteNameFull };
  if (RouteID !== undefined) attributes.RouteID = RouteID;
  return { attributes, geometry: { paths } };
}

test('exact RouteNameFull filtering collects unique NDOT RouteIDs and never auto-approves', () => {
  const features = [
    makeFeature(101, 'SR341', '0341N', [[ -119.50, 39.00 ], [ -119.49, 39.00 ]]),
    makeFeature(102, 'SR341', '0341S', [[ -119.49, 39.00 ], [ -119.48, 39.00 ]]),
    makeFeature(103, 'SR341', '0341N', [[ -119.48, 39.00 ], [ -119.47, 39.00 ]]),
    makeFeature(201, 'SR341A', '0341A', [[ -119.50, 39.05 ], [ -119.47, 39.05 ]]),
    makeFeature(202, 'sr341', 'LOWER', [[ -119.50, 39.06 ], [ -119.47, 39.06 ]]),
  ];

  const track = [pt(-119.50), pt(-119.47)];
  const stops = [pt(-119.50), pt(-119.485, 39.001), pt(-119.47)];

  const reports = checkNevadaAlignment({
    features,
    rides: [{ title: 'Synthetic SR341 Test', highway: 'SR341', track, stops }],
  });

  assert.equal(reports.length, 1);
  const report = reports[0];
  assert.equal(report.title, 'Synthetic SR341 Test');
  assert.equal(report.highway, 'SR341');
  assert.deepEqual(report.routeIds, ['0341N', '0341S']);
  assert.equal(report.matchedFeatureCount, 3);
  assert.equal(report.autoApproved, false);
  assert.equal(report.requiresManualReview, true);
  assert.equal(report.candidate, null);

  assert.ok(report.saved.lengthMeters > 2500 && report.saved.lengthMeters < 2700);
  assert.ok(Math.abs(report.saved.lengthKm - report.saved.lengthMeters / 1000) < 1e-9);
  assert.equal(report.saved.coverage.trackToAgency.within100m, report.saved.coverage.trackToAgency.samples);
  assert.equal(report.saved.coverage.agencyToTrack.within100m, report.saved.coverage.agencyToTrack.samples);

  assert.equal(report.saved.stopOffsets.length, 3);
  assert.ok(report.saved.stopOffsets[0].trackOffsetMeters < 0.01);
  assert.ok(report.saved.stopOffsets[0].agencyOffsetMeters < 0.01);
  assert.ok(report.saved.stopOffsets[1].trackOffsetMeters > 100 && report.saved.stopOffsets[1].trackOffsetMeters < 120);
  assert.ok(report.saved.stopOffsets[1].agencyOffsetMeters > 100 && report.saved.stopOffsets[1].agencyOffsetMeters < 120);
});

test('candidate track and stops report two-way coverage, length delta, endpoint movement, and stop offsets', () => {
  const features = [
    makeFeature(1, 'SR999', '0999A', [[-119.00, 39.00], [-118.98, 39.00]]),
  ];
  const savedTrack = [pt(-119.00, 39.00), pt(-118.99, 39.003), pt(-118.98, 39.00)];
  const savedStops = [pt(-119.00, 39.00), pt(-118.99, 39.005)];
  const candidateTrack = [pt(-119.001, 39.00), pt(-118.98, 39.001)];
  const candidateStops = [pt(-119.001, 39.00), pt(-118.99, 39.00)];

  const [report] = checkNevadaAlignment({
    features,
    rides: [{
      title: 'Synthetic Candidate Compare',
      highway: 'SR999',
      track: savedTrack,
      stops: savedStops,
      candidateTrack,
      candidateStops,
    }],
  });

  assert.equal(report.autoApproved, false);
  assert.equal(report.requiresManualReview, true);
  assert.ok(report.candidate);
  assert.ok(report.saved.coverage.trackToAgency.maxMeters > 300);
  assert.ok(report.candidate.coverage.trackToAgency.maxMeters < 120);
  assert.ok(report.candidate.endpointMovement.startMeters > 80 && report.candidate.endpointMovement.startMeters < 95);
  assert.ok(report.candidate.endpointMovement.endMeters > 105 && report.candidate.endpointMovement.endMeters < 120);
  assert.ok(
    Math.abs(
      report.candidate.lengthDeltaMeters -
        (report.candidate.lengthMeters - report.saved.lengthMeters),
    ) < 1e-6,
  );
  assert.equal(report.candidate.stopOffsets.length, 2);
  assert.ok(report.candidate.stopOffsets[0].trackOffsetMeters < 0.01);
  assert.ok(report.candidate.stopOffsets[0].agencyOffsetMeters > 80);
  assert.ok(report.candidate.stopOffsets[1].agencyOffsetMeters < 0.01);
});

test('supports candidateStops without candidateTrack by measuring stops against saved track and agency', () => {
  const features = [makeFeature(10, 'US50', 50, [[-119.0, 39.0], [-118.99, 39.0]])];
  const [report] = checkNevadaAlignment({
    features,
    rides: [{
      title: 'Stops Only Candidate',
      highway: 'US50',
      track: [pt(-119.0, 39.0), pt(-118.99, 39.0)],
      stops: [pt(-119.0, 39.001)],
      candidateStops: [pt(-119.0, 39.0)],
    }],
  });

  assert.deepEqual(report.routeIds, ['50']);
  assert.ok(report.candidate);
  assert.equal(report.candidate.coverage, null);
  assert.equal(report.candidate.endpointMovement, null);
  assert.equal(report.candidate.lengthMeters, null);
  assert.equal(report.candidate.stopOffsets.length, 1);
  assert.ok(report.candidate.stopOffsets[0].trackOffsetMeters < 0.01);
  assert.ok(report.candidate.stopOffsets[0].agencyOffsetMeters < 0.01);
});

test('rejects missing, empty, unmatched, and invalid inputs', () => {
  const validFeature = makeFeature(1, 'SR341', '0341N', [[-119.5, 39.0], [-119.49, 39.0]]);
  const validRide = {
    title: 'Valid Ride',
    highway: 'SR341',
    track: [pt(-119.5, 39.0), pt(-119.49, 39.0)],
    stops: [pt(-119.5, 39.0)],
  };

  assert.throws(() => checkNevadaAlignment(null), /JSON object/);
  assert.throws(() => checkNevadaAlignment({ features: [], rides: [validRide] }), /features/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [] }), /rides/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [validRide], spacingMeters: 0 }), /spacingMeters/);

  // Exact highway match fails for lowercase or suffix variants.
  assert.throws(
    () => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, highway: 'sr341' }] }),
    /RouteNameFull/,
  );
  assert.throws(
    () => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, highway: 'SR341 ' }] }),
    /RouteNameFull/,
  );

  // Missing/empty ride fields.
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, title: ' ' }] }), /title/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, highway: '' }] }), /highway/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, track: [] }] }), /track/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, track: [pt(-119.5), pt(-119.5)] }] }), /length/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, stops: [] }] }), /stops/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, stops: [pt(200, 39)] }] }), /stops/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, candidateTrack: [] }] }), /candidateTrack/);
  assert.throws(() => checkNevadaAlignment({ features: [validFeature], rides: [{ ...validRide, candidateStops: [] }] }), /candidateStops/);

  // Invalid Esri geometry / coordinates.
  assert.throws(
    () => checkNevadaAlignment({ features: [makeFeature(2, 'SR341', 'X')], rides: [validRide] }),
    /paths/,
  );
  assert.throws(
    () => checkNevadaAlignment({ features: [makeFeature(3, 'SR341', 'X', [[-181, 39], [-119, 39]])], rides: [validRide] }),
    /coordinate/,
  );
});
