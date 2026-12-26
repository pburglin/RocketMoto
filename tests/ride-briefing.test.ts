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
import { extractRouteProvenance } from '../src/lib/routeConfidence.ts';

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

test('reconcileBriefingMetrics flags distance discrepancies above 1 km and 5% using unrounded input', () => {
  const geometry = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.3, lng: -112.0 },
  ];

  // 1. Delhi: 279 km listing vs 257.638 km cached road (~7.66% delta, previously unflagged at >10%)
  const delhi = reconcileBriefingMetrics(
    { distanceKm: 279, durationMinutes: 240, surface: 'paved', waypoints: geometry },
    { geometry, distanceKm: 257.638, durationMinutes: 245 },
    50,
  );
  assert.equal(delhi.hasDistanceDiscrepancy, true);
  assert.equal(delhi.roadDistanceKm, 257.638);
  assert.equal(delhi.rideDistanceKm, 279);
  assert.equal(delhi.rideDurationMinutes, 240);
  assert.equal(delhi.storedDistanceKm, 279);
  assert.equal(delhi.storedDurationMinutes, 240);
  assert.equal(delhi.roadDurationMinutes, 245);
  assert.equal(delhi.hasDurationDiscrepancy, false);
  assert.equal(delhi.source, 'route_record');
  assert.equal(delhi.travelToStartKm, 50);
  assert.equal(delhi.travelToStartEstMinutes, 40);

  // 2. East Coast Road: 168 km listing vs 150.365 km cached road (~10.50% delta)
  const eastCoast = reconcileBriefingMetrics(
    { distanceKm: 168, durationMinutes: 180, surface: 'paved', waypoints: geometry },
    { geometry, distanceKm: 150.365, durationMinutes: 185 },
    null,
  );
  assert.equal(eastCoast.hasDistanceDiscrepancy, true);
  assert.equal(eastCoast.roadDistanceKm, 150.365);
  assert.equal(eastCoast.rideDistanceKm, 168);
  assert.equal(eastCoast.source, 'route_record');
  assert.equal(eastCoast.hasDurationDiscrepancy, false);
  assert.equal(eastCoast.travelToStartKm, null);
  assert.equal(eastCoast.travelToStartEstMinutes, null);

  // 3. Exactly 5% (including binary64-sensitive 22 vs 23.1) does not flag
  for (const [listingKm, roadKm] of [
    [100, 105],
    [100, 95],
    [22, 23.1],
  ]) {
    const exactFive = reconcileBriefingMetrics(
      { distanceKm: listingKm, durationMinutes: 60, surface: 'paved', waypoints: geometry },
      { geometry, distanceKm: roadKm, durationMinutes: 60 },
      null,
    );
    assert.equal(exactFive.hasDistanceDiscrepancy, false, `expected no discrepancy for ${listingKm} vs ${roadKm}`);
  }

  // 4. Just above 5% flags using unrounded input even when rounded roadDistanceKm is 105.0
  const justAbove = reconcileBriefingMetrics(
    { distanceKm: 100, durationMinutes: 60, surface: 'paved', waypoints: geometry },
    { geometry, distanceKm: 105.04, durationMinutes: 60 },
    null,
  );
  assert.equal(justAbove.hasDistanceDiscrepancy, true);
  assert.equal(justAbove.roadDistanceKm, 105.04);
  assert.equal(justAbove.rideDistanceKm, 100);

  // 5. Absolute delta of 1 km or smaller does not flag even when relative delta exceeds 5%
  for (const [listingKm, roadKm] of [
    [10, 11],
    [10, 10.9],
  ]) {
    const smallDelta = reconcileBriefingMetrics(
      { distanceKm: listingKm, durationMinutes: 15, surface: 'paved', waypoints: geometry },
      { geometry, distanceKm: roadKm, durationMinutes: 15 },
      null,
    );
    assert.equal(smallDelta.hasDistanceDiscrepancy, false, `expected no discrepancy for ${listingKm} vs ${roadKm}`);
  }

  // 6. No cached road does not flag and preserves primary listing metrics and fallback behavior
  const noCache = reconcileBriefingMetrics(
    { distanceKm: 120, durationMinutes: 95, surface: 'paved', waypoints: geometry },
    null,
    25,
  );
  assert.equal(noCache.hasDistanceDiscrepancy, false);
  assert.equal(noCache.hasDurationDiscrepancy, false);
  assert.equal(noCache.roadDistanceKm, null);
  assert.equal(noCache.roadDurationMinutes, null);
  assert.equal(noCache.rideDistanceKm, 120);
  assert.equal(noCache.rideDurationMinutes, 95);
  assert.equal(noCache.source, 'route_record');
  assert.equal(noCache.travelToStartKm, 25);
  assert.equal(noCache.travelToStartEstMinutes, 20);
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

test('resolveRouteDirection suppresses inferred loop on retraced out-and-back routes while keeping documented directions and genuine loops', () => {
  // Simple closed A-B-A retrace (~22 km round trip)
  const simpleRetrace = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.1, lng: -112.0 },
    { lat: 34.0, lng: -112.0 },
  ];
  assert.equal(resolveRouteDirection(simpleRetrace, null), null);
  // Documented directions remain authoritative even on retraced geometry
  assert.equal(resolveRouteDirection(simpleRetrace, 'loop'), 'loop');
  assert.equal(resolveRouteDirection(simpleRetrace, 'out_and_back'), 'out_and_back');
  assert.equal(resolveRouteDirection(simpleRetrace, 'one_way'), 'one_way');

  // Differently sampled curved retrace (sparse outbound vs dense return along the same arc)
  const arcPoint = (fraction: number) => {
    const theta = fraction * Math.PI;
    return {
      lat: 34.0 + 0.05 * Math.sin(theta),
      lng: -112.0 + 0.06 * (1 - Math.cos(theta)),
    };
  };
  const outboundSparse = Array.from({ length: 8 }, (_, idx) => arcPoint(idx / 7));
  const returnDense = Array.from({ length: 80 }, (_, idx) => arcPoint(1 - idx / 79)).slice(1);
  const curvedRetrace = [...outboundSparse, ...returnDense];
  assert.equal(resolveRouteDirection(curvedRetrace, null), null);

  // Genuine triangle loop
  const triangle = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.05, lng: -112.0 },
    { lat: 34.025, lng: -111.95 },
    { lat: 34.0, lng: -112.0 },
  ];
  assert.equal(resolveRouteDirection(triangle, null), 'loop');

  // Genuine figure-eight loop starting at the crossing point
  const figureEightCenter = { lat: 34.0, lng: -112.0 };
  const figureEight = [
    figureEightCenter,
    { lat: 34.03, lng: -112.02 },
    { lat: 34.03, lng: -112.05 },
    { lat: 34.0, lng: -112.05 },
    figureEightCenter,
    { lat: 33.97, lng: -111.98 },
    { lat: 33.97, lng: -111.95 },
    { lat: 34.0, lng: -111.95 },
    figureEightCenter,
  ];
  assert.equal(resolveRouteDirection(figureEight, null), 'loop');

  // Duplicate consecutive vertices on a retraced track do not break interpolation
  const duplicatePointsRetrace = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0, lng: -112.0 },
    { lat: 34.1, lng: -112.0 },
    { lat: 34.1, lng: -112.0 },
    { lat: 34.0, lng: -112.0 },
  ];
  assert.equal(resolveRouteDirection(duplicatePointsRetrace, null), null);
});

test('surfaceSourceUrl requires valid breakdown and credential-free HTTPS URL listed in sources', () => {
  const baseRoute = {
    distanceKm: 40,
    durationMinutes: 50,
    surface: 'mixed' as const,
    difficulty: 'Moderate' as const,
    elevationGainFt: 0,
    peakElevationFt: 0,
    waypoints: [
      { lat: 34.0, lng: -112.0 },
      { lat: 34.2, lng: -112.0 },
    ],
  };

  const validUrl = 'https://example.com/surface-evidence';
  const valid = extractRouteProvenance({
    surfaceBreakdown: { paved: 70, gravel: 30 },
    surfaceSourceUrl: validUrl,
    sources: [validUrl],
  });
  assert.equal(valid.surfaceSourceUrl, validUrl);
  const validBriefing = buildRideBriefing(baseRoute, { provenance: valid });
  assert.equal(validBriefing.surfaceSourceUrl, validUrl);
  assert.deepEqual(validBriefing.surfaceBreakdown, [
    { key: 'paved', label: 'Paved', percent: 70 },
    { key: 'gravel', label: 'Gravel', percent: 30 },
  ]);

  const legacy = extractRouteProvenance({
    surfaceBreakdown: { paved: 70, gravel: 30 },
  });
  assert.equal(legacy.surfaceSourceUrl, null);
  const legacyBriefing = buildRideBriefing(baseRoute, { provenance: legacy });
  assert.equal(legacyBriefing.surfaceSourceUrl, null);
  assert.deepEqual(legacyBriefing.surfaceBreakdown, [
    { key: 'paved', label: 'Paved', percent: 70 },
    { key: 'gravel', label: 'Gravel', percent: 30 },
  ]);

  const unlisted = extractRouteProvenance({
    surfaceBreakdown: { paved: 70, gravel: 30 },
    surfaceSourceUrl: validUrl,
    sources: ['https://example.com/other'],
  });
  assert.equal(unlisted.surfaceSourceUrl, null);
  assert.deepEqual(buildRideBriefing(baseRoute, { provenance: unlisted }).surfaceBreakdown, [
    { key: 'paved', label: 'Paved', percent: 70 },
    { key: 'gravel', label: 'Gravel', percent: 30 },
  ]);

  const credUrl = 'https://user:pass@example.com/surface-evidence';
  const withCreds = extractRouteProvenance({
    surfaceBreakdown: { paved: 70, gravel: 30 },
    surfaceSourceUrl: credUrl,
    sources: [credUrl],
  });
  assert.equal(withCreds.surfaceSourceUrl, null);

  const httpUrl = 'http://example.com/surface-evidence';
  const withHttp = extractRouteProvenance({
    surfaceBreakdown: { paved: 70, gravel: 30 },
    surfaceSourceUrl: httpUrl,
    sources: [httpUrl],
  });
  assert.equal(withHttp.surfaceSourceUrl, null);

  const absentBreakdown = extractRouteProvenance({
    surfaceSourceUrl: validUrl,
    sources: [validUrl],
  });
  assert.equal(absentBreakdown.surfaceBreakdown, null);
  assert.equal(absentBreakdown.surfaceSourceUrl, null);
  assert.equal(buildRideBriefing(baseRoute, { provenance: absentBreakdown }).surfaceSourceUrl, null);
  assert.equal(
    buildRideBriefing(baseRoute, { provenance: { surfaceSourceUrl: validUrl } }).surfaceSourceUrl,
    null,
  );
});

test('technicalSourceUrl requires valid technicalSections and credential-free HTTPS URL listed in sources', () => {
  const baseRoute = {
    distanceKm: 40,
    durationMinutes: 50,
    surface: 'mixed' as const,
    difficulty: 'Technical' as const,
    elevationGainFt: 0,
    peakElevationFt: 0,
    waypoints: [
      { lat: 34.0, lng: -112.0 },
      { lat: 34.2, lng: -112.0 },
    ],
  };
  const sections = [{ id: 't1', label: 'Loose switchbacks', milepost: 'MP 8' }];
  const expectedSections = [
    {
      id: 't1',
      label: 'Loose switchbacks',
      description: undefined,
      milepost: 'MP 8',
      difficulty: undefined,
      coords: undefined,
    },
  ];
  const validUrl = 'https://example.com/technical-evidence';

  const valid = extractRouteProvenance({
    technicalSections: sections,
    technicalSourceUrl: validUrl,
    sources: [validUrl],
  });
  assert.equal(valid.technicalSourceUrl, validUrl);
  const validBriefing = buildRideBriefing(baseRoute, { provenance: valid });
  assert.equal(validBriefing.technicalSourceUrl, validUrl);
  assert.deepEqual(validBriefing.technicalSections, expectedSections);

  // Legacy author sections without links are preserved
  const legacy = extractRouteProvenance({
    technicalSections: sections,
  });
  assert.equal(legacy.technicalSourceUrl, null);
  const legacyBriefing = buildRideBriefing(baseRoute, { provenance: legacy });
  assert.equal(legacyBriefing.technicalSourceUrl, null);
  assert.deepEqual(legacyBriefing.technicalSections, expectedSections);

  const unlisted = extractRouteProvenance({
    technicalSections: sections,
    technicalSourceUrl: validUrl,
    sources: ['https://example.com/other'],
  });
  assert.equal(unlisted.technicalSourceUrl, null);
  assert.deepEqual(buildRideBriefing(baseRoute, { provenance: unlisted }).technicalSections, expectedSections);

  const credUrl = 'https://user:pass@example.com/technical-evidence';
  const withCreds = extractRouteProvenance({
    technicalSections: sections,
    technicalSourceUrl: credUrl,
    sources: [credUrl],
  });
  assert.equal(withCreds.technicalSourceUrl, null);

  const httpUrl = 'http://example.com/technical-evidence';
  const withHttp = extractRouteProvenance({
    technicalSections: sections,
    technicalSourceUrl: httpUrl,
    sources: [httpUrl],
  });
  assert.equal(withHttp.technicalSourceUrl, null);

  const absentSections = extractRouteProvenance({
    technicalSourceUrl: validUrl,
    sources: [validUrl],
  });
  assert.equal(absentSections.technicalSections, null);
  assert.equal(absentSections.technicalSourceUrl, null);
  assert.equal(buildRideBriefing(baseRoute, { provenance: absentSections }).technicalSourceUrl, null);
  assert.equal(
    buildRideBriefing(baseRoute, { provenance: { technicalSourceUrl: validUrl } }).technicalSourceUrl,
    null,
  );
});
