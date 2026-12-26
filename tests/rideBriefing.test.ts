import assert from 'node:assert/strict';
import test from 'node:test';
import { extractRouteProvenance } from '../src/lib/routeConfidence.ts';
import { buildElevationStats, buildRideBriefing, formatSurfaceBreakdownList } from '../src/lib/rideBriefing.ts';
import type { RouteItem } from '../src/types.ts';

const baseRoute: Pick<
  RouteItem,
  'distanceKm' | 'durationMinutes' | 'surface' | 'difficulty' | 'elevationGainFt' | 'peakElevationFt' | 'waypoints'
> = {
  distanceKm: 20,
  durationMinutes: 30,
  surface: 'paved',
  difficulty: 'Moderate',
  elevationGainFt: 1200,
  peakElevationFt: 5400,
  waypoints: [
    { lat: 33.4, lng: -111.9 },
    { lat: 33.5, lng: -111.8 },
  ],
};

test('forward briefing keeps stored elevationGainFt, peakElevationFt, and forward profile unchanged', () => {
  const forwardProfile = [
    { distanceKm: 0, elevationFt: 1000 },
    { distanceKm: 5, elevationFt: 1600 },
    { distanceKm: 12, elevationFt: 1300 },
    { distanceKm: 20, elevationFt: 2000 },
  ];
  const snapshot = structuredClone(forwardProfile);

  const briefing = buildRideBriefing(baseRoute, {
    provenance: {
      elevationProfile: forwardProfile,
      elevationSource: 'DEM',
      elevationSourceUrl: 'https://example.com/dem',
    },
  });

  assert.equal(briefing.elevationGainFt, 1200);
  assert.equal(briefing.peakElevationFt, 5400);
  assert.ok(briefing.elevationProfile);
  assert.equal(briefing.elevationProfile.gainFt, 1300);
  assert.equal(briefing.elevationProfile.lossFt, 300);
  assert.equal(briefing.elevationProfile.minFt, 1000);
  assert.equal(briefing.elevationProfile.maxFt, 2000);
  assert.equal(briefing.elevationProfile.totalDistanceKm, 20);
  assert.equal(briefing.elevationProfile.elevationSource, 'DEM');
  assert.equal(briefing.elevationProfile.elevationSourceUrl, 'https://example.com/dem');
  assert.deepEqual(briefing.elevationProfile.points, snapshot);
  assert.deepEqual(forwardProfile, snapshot);
});

test('reversed briefing remaps distances from end in ascending order and uses reverse gain', () => {
  const forwardProfile = [
    { distanceKm: 0, elevationFt: 1000 },
    { distanceKm: 5, elevationFt: 1600 },
    { distanceKm: 12, elevationFt: 1300 },
    { distanceKm: 20, elevationFt: 2000 },
  ];
  const snapshot = structuredClone(forwardProfile);

  const briefing = buildRideBriefing(baseRoute, {
    reversed: true,
    provenance: {
      elevationProfile: forwardProfile,
      elevationSource: 'DEM',
      elevationSourceUrl: 'https://example.com/dem',
    },
  });

  assert.ok(briefing.elevationProfile);
  assert.deepEqual(briefing.elevationProfile.points, [
    { distanceKm: 0, elevationFt: 2000 },
    { distanceKm: 8, elevationFt: 1300 },
    { distanceKm: 15, elevationFt: 1600 },
    { distanceKm: 20, elevationFt: 1000 },
  ]);
  assert.equal(briefing.elevationProfile.gainFt, 300);
  assert.equal(briefing.elevationProfile.lossFt, 1300);
  assert.equal(briefing.elevationProfile.minFt, 1000);
  assert.equal(briefing.elevationProfile.maxFt, 2000);
  assert.equal(briefing.elevationProfile.totalDistanceKm, 20);
  // Ignores forward route.elevationGainFt (1200) and reports reverse gain from profile (300)
  assert.equal(briefing.elevationGainFt, 300);
  // Peak elevation remains available from route record
  assert.equal(briefing.peakElevationFt, 5400);
  assert.deepEqual(forwardProfile, snapshot);
});

test('reversed briefing without elevation profile reports gain unavailable and keeps peak', () => {
  const briefing = buildRideBriefing(baseRoute, {
    reversed: true,
    provenance: {},
  });

  assert.equal(briefing.elevationProfile, null);
  assert.equal(briefing.elevationGainFt, null);
  assert.equal(briefing.peakElevationFt, 5400);

  const gainCoverage = briefing.coverage.items.find((item) => item.key === 'elevationGain');
  const peakCoverage = briefing.coverage.items.find((item) => item.key === 'peakElevation');
  const profileCoverage = briefing.coverage.items.find((item) => item.key === 'elevationProfile');
  assert.equal(gainCoverage?.present, false);
  assert.equal(profileCoverage?.present, false);
  assert.equal(peakCoverage?.present, true);
});

test('reversed briefing handles descending input order without mutating caller data', () => {
  const descendingInput = [
    { distanceKm: 10, elevationFt: 2200 },
    { distanceKm: 4, elevationFt: 1800 },
    { distanceKm: 0, elevationFt: 1000 },
  ];
  const snapshot = structuredClone(descendingInput);

  const forward = buildElevationStats(descendingInput);
  const reversed = buildElevationStats(descendingInput, { reversed: true });

  assert.ok(forward);
  assert.deepEqual(forward.points, [
    { distanceKm: 0, elevationFt: 1000 },
    { distanceKm: 4, elevationFt: 1800 },
    { distanceKm: 10, elevationFt: 2200 },
  ]);
  assert.equal(forward.gainFt, 1200);
  assert.equal(forward.lossFt, 0);

  assert.ok(reversed);
  assert.deepEqual(reversed.points, [
    { distanceKm: 0, elevationFt: 2200 },
    { distanceKm: 6, elevationFt: 1800 },
    { distanceKm: 10, elevationFt: 1000 },
  ]);
  assert.equal(reversed.gainFt, 0);
  assert.equal(reversed.lossFt, 1200);
  assert.deepEqual(descendingInput, snapshot);

  const briefing = buildRideBriefing(baseRoute, {
    reversed: true,
    provenance: { elevationProfile: descendingInput },
  });
  assert.equal(briefing.elevationGainFt, null);
  assert.equal(briefing.peakElevationFt, 5400);
});

test('reversed briefing preserves duplicate distance order in reverse traversal and avoids mutation', () => {
  const withDuplicates = [
    { distanceKm: 0, elevationFt: 1000 },
    { distanceKm: 5, elevationFt: 1200 },
    { distanceKm: 5, elevationFt: 1500 },
    { distanceKm: 10, elevationFt: 1400 },
  ];
  const snapshot = structuredClone(withDuplicates);

  const forward = buildElevationStats(withDuplicates);
  const reversed = buildElevationStats(withDuplicates, { reversed: true });

  assert.ok(forward);
  assert.deepEqual(forward.points, withDuplicates);
  assert.equal(forward.gainFt, 500);
  assert.equal(forward.lossFt, 100);

  assert.ok(reversed);
  assert.deepEqual(reversed.points, [
    { distanceKm: 0, elevationFt: 1400 },
    { distanceKm: 5, elevationFt: 1500 },
    { distanceKm: 5, elevationFt: 1200 },
    { distanceKm: 10, elevationFt: 1000 },
  ]);
  assert.equal(reversed.gainFt, 100);
  assert.equal(reversed.lossFt, 500);
  assert.deepEqual(withDuplicates, snapshot);
});

test('buildElevationStats does not mutate input point objects', () => {
  const input = [
    { distanceKm: 0, elevationFt: 1000 },
    { distanceKm: 6, elevationFt: 1400 },
  ];
  const reversed = buildElevationStats(input, { reversed: true });
  assert.ok(reversed);
  reversed.points[0].elevationFt = 9999;
  reversed.points[0].distanceKm = 42;
  assert.deepEqual(input, [
    { distanceKm: 0, elevationFt: 1000 },
    { distanceKm: 6, elevationFt: 1400 },
  ]);
});

test('unspecified unpaved mileage stays distinct from gravel and dirt', () => {
  const surfaceBreakdown = { paved: 44, unpaved: 56 };
  const meta = extractRouteProvenance({ surfaceBreakdown });
  assert.deepEqual(meta.surfaceBreakdown, surfaceBreakdown);
  assert.deepEqual(formatSurfaceBreakdownList(meta.surfaceBreakdown), [
    { key: 'paved', label: 'Paved', percent: 44 },
    { key: 'unpaved', label: 'Unpaved', percent: 56 },
  ]);
  assert.equal(formatSurfaceBreakdownList({ ...surfaceBreakdown, gravel: 56 }), null);
});
