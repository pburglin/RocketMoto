import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRIEFING_COVERAGE_TARGET_PERCENT,
  buildElevationStats,
  buildRideBriefing,
  formatSurfaceBreakdownList,
  reconcileBriefingMetrics,
  resolveRouteDirection,
} from '../src/lib/rideBriefing.ts';

test('reconcileBriefingMetrics separates travel-to-start and flags stored vs cached discrepancies', () => {
  const reconciled = reconcileBriefingMetrics(
    {
      distanceKm: 40,
      durationMinutes: 45,
      surface: 'paved',
      waypoints: [
        { lat: 34.0, lng: -112.0 },
        { lat: 34.3, lng: -112.0 },
      ],
    },
    {
      geometry: [
        { lat: 34.0, lng: -112.0 },
        { lat: 34.3, lng: -112.0 },
      ],
      distanceKm: 56.4,
      durationMinutes: 68,
    },
    120,
  );

  // Ride distance stays strictly separate from 120 km travel-to-start
  assert.equal(reconciled.rideDistanceKm, 40);
  assert.equal(reconciled.travelToStartKm, 120);
  assert.ok(reconciled.travelToStartEstMinutes && reconciled.travelToStartEstMinutes > 0);
  assert.equal(reconciled.hasDistanceDiscrepancy, true);
  assert.equal(reconciled.hasDurationDiscrepancy, true);
});

test('buildRideBriefing suppresses unsupported fields and computes accurate coverage against 95% target', () => {
  assert.equal(BRIEFING_COVERAGE_TARGET_PERCENT, 95);

  const sparse = buildRideBriefing({
    distanceKm: 32,
    durationMinutes: 40,
    surface: 'unknown',
    difficulty: 'Unknown',
    elevationGainFt: 0,
    peakElevationFt: 0,
    waypoints: [
      { lat: 34.0, lng: -112.0 },
      { lat: 34.2, lng: -112.0 },
    ],
  });

  // Unsupported fields MUST be null (suppressed, never fabricated)
  assert.equal(sparse.surfaceLabel, null);
  assert.equal(sparse.difficultyLabel, null);
  assert.equal(sparse.surfaceBreakdown, null);
  assert.equal(sparse.elevationGainFt, null);
  assert.equal(sparse.peakElevationFt, null);
  assert.equal(sparse.elevationProfile, null);
  assert.equal(sparse.direction, null);
  assert.equal(sparse.technicalSections, null);
  assert.equal(sparse.coverage.presentCount, 2);
  assert.equal(sparse.coverage.totalCount, 10);
  assert.equal(sparse.coverage.percent, 20);
  assert.equal(sparse.coverage.meetsTarget, false);

  const complete = buildRideBriefing(
    {
      distanceKm: 45,
      durationMinutes: 60,
      surface: 'mixed',
      difficulty: 'Technical',
      elevationGainFt: 2400,
      peakElevationFt: 6200,
      waypoints: [
        { lat: 34.0, lng: -112.0 },
        { lat: 34.05, lng: -112.0 },
        { lat: 34.05, lng: -111.95 },
        { lat: 34.0, lng: -112.0 },
      ],
    },
    {
      provenance: {
        surfaceBreakdown: { paved: 40, gravel: 60 },
        elevationProfile: [
          { distanceKm: 0, elevationFt: 3800 },
          { distanceKm: 20, elevationFt: 6200 },
          { distanceKm: 45, elevationFt: 3800 },
        ],
        direction: 'loop',
        technicalSections: [{ id: 't1', label: 'Loose switchbacks', milepost: 'MP 8' }],
      },
    },
  );

  assert.equal(complete.coverage.presentCount, 10);
  assert.equal(complete.coverage.percent, 100);
  assert.equal(complete.coverage.meetsTarget, true);
  assert.equal(complete.elevationProfile?.gainFt, 2400);
  assert.equal(complete.elevationProfile?.lossFt, 2400);
});

test('surface breakdown and elevation stats reject malformed inputs', () => {
  assert.equal(formatSurfaceBreakdownList({ paved: 30, gravel: 20 }), null);
  assert.equal(formatSurfaceBreakdownList({ paved: -10, gravel: 110 }), null);
  assert.deepEqual(formatSurfaceBreakdownList({ paved: 65, dirt: 35 }), [
    { key: 'paved', label: 'Paved', percent: 65 },
    { key: 'dirt', label: 'Dirt', percent: 35 },
  ]);

  assert.equal(buildElevationStats([{ distanceKm: 0, elevationFt: 1000 }]), null);
  assert.equal(buildElevationStats([{ distanceKm: 0, elevationFt: 1000 }, { distanceKm: 0, elevationFt: 1200 }]), null);
});

test('resolveRouteDirection only derives loop from closed geometry without guessing one-way vs out-and-back', () => {
  const openLine = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.1, lng: -112.0 },
  ];
  assert.equal(resolveRouteDirection(openLine, null), null);
  assert.equal(resolveRouteDirection(openLine, 'out_and_back'), 'out_and_back');

  const loop = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.03, lng: -112.0 },
    { lat: 34.03, lng: -111.97 },
    { lat: 34.0, lng: -112.0 },
  ];
  assert.equal(resolveRouteDirection(loop, null), 'loop');
});
