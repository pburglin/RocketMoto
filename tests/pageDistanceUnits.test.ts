import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertDistanceFilterValue,
  fromKmLimit,
  KM_PER_MILE,
  toKmLimit,
} from '../src/lib/explore.ts';
import {
  defaultExplorePrefs,
  resolveInitialExplorePrefs,
  validateExplorePrefs,
} from '../src/lib/explorePreferences.ts';
import { computePassportAchievements } from '../src/lib/passport.ts';
import {
  assessRouteConfidence,
  detectNavigationDeviations,
  formatCorrectionReportDetails,
  formatNavigationDeviationSummary,
  formatShortOffset,
} from '../src/lib/routeConfidence.ts';

test('explore distance filters use exact 1 mi = 1.609344 km', () => {
  assert.equal(KM_PER_MILE, 1.609344);
  assert.equal(toKmLimit('1', 'mi'), 1.609344);
  assert.equal(toKmLimit('100', 'mi'), 160.9344);
  assert.equal(toKmLimit('50', 'km'), 50);
  assert.equal(toKmLimit('', 'mi'), null);
  assert.equal(toKmLimit('0', 'km'), null);
  assert.equal(toKmLimit('-10', 'mi'), null);

  assert.equal(fromKmLimit(160.9344, 'mi', 2), '100');
  assert.equal(fromKmLimit(100, 'km', 2), '100');
  assert.equal(fromKmLimit(null, 'mi'), '');

  assert.equal(convertDistanceFilterValue('50', 'mi', 'km', 2), '80.47');
  assert.equal(convertDistanceFilterValue('100', 'km', 'mi', 2), '62.14');
  assert.equal(convertDistanceFilterValue('50', 'mi', 'mi'), '50');
  assert.equal(convertDistanceFilterValue('', 'mi', 'km'), '');
});

test('validateExplorePrefs preserves optional distanceUnit and legacy prefs safely', () => {
  const withUnit = validateExplorePrefs({
    ...defaultExplorePrefs(),
    maxFromUser: '50',
    maxRouteLength: '100',
    distanceUnit: 'mi',
  });
  assert.equal(withUnit?.distanceUnit, 'mi');
  assert.equal(withUnit?.maxFromUser, '50');

  const legacy = validateExplorePrefs({
    ...defaultExplorePrefs(),
    maxFromUser: '50',
    maxRouteLength: '100',
  });
  assert.equal(legacy?.distanceUnit, undefined);
  assert.equal(legacy?.maxFromUser, '50');

  const invalidUnit = validateExplorePrefs({
    ...defaultExplorePrefs(),
    maxFromUser: '25',
    distanceUnit: 'furlongs',
  });
  assert.equal(invalidUnit?.distanceUnit, undefined);
  assert.equal(invalidUnit?.maxFromUser, '25');
});

test('resolveInitialExplorePrefs preserves physical distance across unit changes and legacy inputs', () => {
  // Saved in mi, opened in km -> converts physical distance
  const miSaved = validateExplorePrefs({
    ...defaultExplorePrefs(),
    maxFromUser: '50',
    maxRouteLength: '100',
    distanceUnit: 'mi',
  });
  const convertedFromSaved = resolveInitialExplorePrefs(new URLSearchParams(), miSaved, {
    distanceUnit: 'km',
  });
  assert.equal(convertedFromSaved.distanceUnit, 'km');
  assert.equal(convertedFromSaved.maxFromUser, '80.47');
  assert.equal(convertedFromSaved.maxRouteLength, '160.93');

  // Saved in km, opened in mi -> converts physical distance
  const kmSaved = validateExplorePrefs({
    ...defaultExplorePrefs(),
    maxFromUser: '100',
    maxRouteLength: '80',
    distanceUnit: 'km',
  });
  const convertedToMi = resolveInitialExplorePrefs(new URLSearchParams(), kmSaved, {
    distanceUnit: 'mi',
  });
  assert.equal(convertedToMi.distanceUnit, 'mi');
  assert.equal(convertedToMi.maxFromUser, '62.14');
  assert.equal(convertedToMi.maxRouteLength, '49.71');

  // Legacy saved pref without unit -> preserved safely in active unit
  const legacySaved = validateExplorePrefs({
    ...defaultExplorePrefs(),
    maxFromUser: '50',
  });
  const fromLegacySaved = resolveInitialExplorePrefs(new URLSearchParams(), legacySaved, {
    distanceUnit: 'km',
  });
  assert.equal(fromLegacySaved.distanceUnit, 'km');
  assert.equal(fromLegacySaved.maxFromUser, '50');

  // Incoming URL with explicit unit=mi, active unit is km -> converts physical distance
  const fromMiUrl = resolveInitialExplorePrefs(
    new URLSearchParams('radius=50&maxLen=40&unit=mi'),
    null,
    { distanceUnit: 'km' },
  );
  assert.equal(fromMiUrl.distanceUnit, 'km');
  assert.equal(fromMiUrl.maxFromUser, '80.47');
  assert.equal(fromMiUrl.maxRouteLength, '64.37');

  // Legacy incoming URL without unit param -> preserved safely in active unit
  const fromLegacyUrl = resolveInitialExplorePrefs(
    new URLSearchParams('radius=50'),
    null,
    { distanceUnit: 'km' },
  );
  assert.equal(fromLegacyUrl.distanceUnit, 'km');
  assert.equal(fromLegacyUrl.maxFromUser, '50');

  // Synced history state ignores obsolete URL params
  const synced = resolveInitialExplorePrefs(
    new URLSearchParams('radius=500&unit=mi'),
    kmSaved,
    { historyState: { exploreSynced: true, userId: null }, distanceUnit: 'mi' },
  );
  assert.equal(synced.distanceUnit, 'mi');
  assert.equal(synced.maxFromUser, '62.14');
});

test('computePassportAchievements converts labels and targets while preserving thresholds', () => {
  const baseMetrics = {
    totalRides: 3,
    totalDistanceKm: 100 * KM_PER_MILE, // exact 100 mi = 160.9344 km
    totalElevationGainFt: 5000, // exact 1,524 m
    uniqueRegionCount: 2,
    surfaceBreakdown: { unknown: 0, paved: 2, mixed: 0, gravel: 1 },
    checkinCount: 1,
  };

  const miAwards = computePassportAchievements(baseMetrics, 'mi');
  const mi100 = miAwards.find((a) => a.id === 'hundred-club')!;
  const mi500 = miAwards.find((a) => a.id === 'five-hundred-miles')!;
  const miClimb = miAwards.find((a) => a.id === 'high-country')!;
  assert.equal(mi100.earned, true);
  assert.equal(mi100.title, '100-Mile Club');
  assert.equal(mi100.target, 100);
  assert.equal(mi100.unitLabel, 'mi');
  assert.equal(mi500.earned, false);
  assert.equal(mi500.target, 500);
  assert.equal(mi500.unitLabel, 'mi');
  assert.equal(miClimb.earned, true);
  assert.equal(miClimb.target, 5000);
  assert.equal(miClimb.unitLabel, 'ft');

  const kmAwards = computePassportAchievements(baseMetrics, 'km');
  const km100 = kmAwards.find((a) => a.id === 'hundred-club')!;
  const km500 = kmAwards.find((a) => a.id === 'five-hundred-miles')!;
  const kmClimb = kmAwards.find((a) => a.id === 'high-country')!;
  assert.equal(km100.earned, true);
  assert.match(km100.title, /km/);
  assert.match(km100.description, /km/);
  assert.equal(km100.target, 161);
  assert.equal(km100.unitLabel, 'km');
  assert.equal(km500.earned, false);
  assert.match(km500.description, /km/);
  assert.equal(km500.target, 805);
  assert.equal(km500.unitLabel, 'km');
  assert.equal(kmClimb.earned, true);
  assert.match(kmClimb.description, /meters/);
  assert.equal(kmClimb.target, 1524);
  assert.equal(kmClimb.unitLabel, 'm');

  // Just below 100 mi threshold remains unearned in both units
  const below = { ...baseMetrics, totalDistanceKm: 159.0, totalElevationGainFt: 4999 };
  assert.equal(computePassportAchievements(below, 'mi').find((a) => a.id === 'hundred-club')!.earned, false);
  assert.equal(computePassportAchievements(below, 'km').find((a) => a.id === 'hundred-club')!.earned, false);
  assert.equal(computePassportAchievements(below, 'mi').find((a) => a.id === 'high-country')!.earned, false);
  assert.equal(computePassportAchievements(below, 'km').find((a) => a.id === 'high-country')!.earned, false);
});

test('navigation deviation summaries preserve canonical km and format per DistanceUnit', () => {
  const reference = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0, lng: -111.98 },
    { lat: 34.0, lng: -111.96 },
  ];
  const deviated = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.01, lng: -111.98 }, // ~1.11 km north
    { lat: 34.0, lng: -111.96 },
  ];

  const reportKm = detectNavigationDeviations(reference, deviated, { unit: 'km' });
  const reportMi = detectNavigationDeviations(reference, deviated, { unit: 'mi' });
  assert.equal(reportKm.hasDeviation, true);
  assert.equal(reportKm.bypassDetected, true);
  assert.equal(reportKm.maxDeviationKm, reportMi.maxDeviationKm);
  assert.match(reportKm.summary, /km/);
  assert.match(reportMi.summary, /mi/);
  assert.doesNotMatch(reportMi.summary, /\bkm\b/);

  const reformattedMi = formatNavigationDeviationSummary(reportKm, 'mi');
  assert.equal(reformattedMi, reportMi.summary);

  const correctionMi = formatCorrectionReportDetails({
    note: 'Bypass check',
    proposedPoints: deviated,
    deviation: reportKm,
    unit: 'mi',
  });
  assert.match(correctionMi, /Deviation check:.*mi/);
  assert.doesNotMatch(correctionMi, /\bkm\b/);
});

test('formatShortOffset and assessRouteConfidence mismatch warnings respect DistanceUnit', () => {
  assert.equal(formatShortOffset(50, 'km'), '50 m');
  assert.equal(formatShortOffset(50, 'mi'), '164 ft');
  assert.match(formatShortOffset(1609.344, 'mi'), /1\.00 mi/);
  assert.match(formatShortOffset(1609.344, 'km'), /1\.61 km/);

  const route = {
    surface: 'paved' as const,
    tags: ['scenic'] as Array<'scenic'>,
    difficulty: 'Moderate' as const,
    trailVerified: false,
    waypoints: [
      { lat: 34.0, lng: -112.0 },
      { lat: 34.0, lng: -111.9 },
    ],
    createdAt: '2026-01-01T00:00:00Z',
  };
  const mismatchedRoad = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -111.9 }, // > 2 km off endpoint
  ];

  const assessKm = assessRouteConfidence(route, mismatchedRoad, {}, 'km');
  const assessMi = assessRouteConfidence(route, mismatchedRoad, {}, 'mi');
  assert.match(assessKm.trackWarning ?? '', /Largest offset about .*km\./);
  assert.match(assessMi.trackWarning ?? '', /Largest offset about .*mi\./);
});
