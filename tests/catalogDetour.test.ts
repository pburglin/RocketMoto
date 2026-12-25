import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTREME_DETOUR_EXCESS_METERS,
  EXTREME_DETOUR_RATIO_THRESHOLD,
  evaluateExtremeDetour,
} from '../scripts/catalog-detour.mjs';
import { haversineMeters } from '../scripts/catalog-corridors.mjs';
import { analyzeRouteGeometry } from '../scripts/catalog-reconcile.mjs';

// Observed Senator Highway (AZ-09) OSRM detour from docs/catalog/research/senator-highway.md
const SENATOR_WAYPOINTS = [
  { lat: 34.537173, lng: -112.463293 },
  { lat: 34.414099, lng: -112.433997 },
  { lat: 34.234966, lng: -112.390152 },
  { lat: 34.166383, lng: -112.312055 },
];
const SENATOR_DETOUR_KM = 330.18;

test('evaluateExtremeDetour flags observed 330.18 km Senator Highway detour as 7x', () => {
  const result = evaluateExtremeDetour(
    SENATOR_WAYPOINTS,
    SENATOR_DETOUR_KM * 1000,
    haversineMeters,
  );
  assert.equal(result.isExtremeDetour, true);
  assert.equal(result.flag, 'extreme_detour_review:7x');
  assert.ok(result.straightLineChainMeters > 40_000 && result.straightLineChainMeters < 50_000);
  assert.ok(result.ratio > 7 && result.ratio < 7.5);
  assert.ok(result.excessMeters > EXTREME_DETOUR_EXCESS_METERS);
});

test('evaluateExtremeDetour enforces both ratio > 4x and excess > 10 km', () => {
  // ~2 km north-south segment: 11 km is 5.5x ratio but only ~9 km excess (below 10 km).
  const shortPair = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.018, lng: -112.0 },
  ];
  const shortDetour = evaluateExtremeDetour(shortPair, 11_000, haversineMeters);
  assert.equal(shortDetour.isExtremeDetour, false);
  assert.equal(shortDetour.flag, null);
  assert.ok(shortDetour.ratio > EXTREME_DETOUR_RATIO_THRESHOLD);

  // ~20 km segment: 60 km is 3x ratio (below 4x) even though excess is ~40 km.
  const longPair = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.18, lng: -112.0 },
  ];
  const moderateDetour = evaluateExtremeDetour(longPair, 60_000, haversineMeters);
  assert.equal(moderateDetour.isExtremeDetour, false);
  assert.equal(moderateDetour.flag, null);
  assert.ok(moderateDetour.excessMeters > EXTREME_DETOUR_EXCESS_METERS);
});

test('evaluateExtremeDetour handles loop waypoints cleanly', () => {
  // 2-point collapsed loop has zero chain length and must not flag or produce Infinity.
  const collapsedLoop = [
    { lat: 34.1, lng: -112.1 },
    { lat: 34.1, lng: -112.1 },
  ];
  const collapsed = evaluateExtremeDetour(collapsedLoop, 50_000, haversineMeters);
  assert.equal(collapsed.straightLineChainMeters, 0);
  assert.equal(collapsed.ratio, null);
  assert.equal(collapsed.isExtremeDetour, false);
  assert.equal(collapsed.flag, null);

  // Multi-point loop (~40 km perimeter): 60 km track is ~1.5x (not extreme); 200 km track is ~5x (extreme).
  const loopWps = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.09, lng: -112.0 },
    { lat: 34.09, lng: -111.89 },
    { lat: 34.0, lng: -111.89 },
    { lat: 34.0, lng: -112.0 },
  ];
  const normalLoop = evaluateExtremeDetour(loopWps, 60_000, haversineMeters);
  assert.equal(normalLoop.isExtremeDetour, false);
  assert.equal(normalLoop.flag, null);
  assert.ok(normalLoop.ratio > 1 && normalLoop.ratio < 2);

  const extremeLoop = evaluateExtremeDetour(loopWps, 200_000, haversineMeters);
  assert.equal(extremeLoop.isExtremeDetour, true);
  assert.equal(extremeLoop.flag, 'extreme_detour_review:5x');
});

test('evaluateExtremeDetour safely handles malformed and degenerate inputs', () => {
  const validPair = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.1, lng: -112.0 },
  ];
  const cases = [
    evaluateExtremeDetour(null, 50_000, haversineMeters),
    evaluateExtremeDetour([], 50_000, haversineMeters),
    evaluateExtremeDetour([validPair[0]], 50_000, haversineMeters),
    evaluateExtremeDetour([validPair[0], { lat: NaN, lng: -112.0 }], 50_000, haversineMeters),
    evaluateExtremeDetour([validPair[0], { lat: 95, lng: -112.0 }], 50_000, haversineMeters),
    evaluateExtremeDetour([validPair[0], null], 50_000, haversineMeters),
    evaluateExtremeDetour(validPair, NaN, haversineMeters),
    evaluateExtremeDetour(validPair, -100, haversineMeters),
    evaluateExtremeDetour(validPair, 0, haversineMeters),
    evaluateExtremeDetour(validPair, 50_000, null),
    evaluateExtremeDetour(validPair, 50_000, () => NaN),
    evaluateExtremeDetour(validPair, 50_000, () => -5),
  ];
  for (const res of cases) {
    assert.equal(res.isExtremeDetour, false);
    assert.equal(res.flag, null);
    assert.equal(res.ratio, null);
  }
});

test('analyzeRouteGeometry includes extreme_detour_review alongside endpoint metric and handles loops', () => {
  const senator = analyzeRouteGeometry({
    title: 'Senator Highway',
    surface: 'paved',
    hasCache: true,
    decodedPoints: 500,
    decodedKm: SENATOR_DETOUR_KM,
    cacheDistanceKm: SENATOR_DETOUR_KM,
    distanceKm: SENATOR_DETOUR_KM,
    effectiveWaypoints: SENATOR_WAYPOINTS,
  });
  assert.ok(senator.flags.some((f) => f.startsWith('high_detour_ratio:')));
  assert.ok(senator.flags.includes('extreme_detour_review:7x'));
  assert.ok(senator.straightLineChainKm > 40 && senator.straightLineChainKm < 50);
  assert.ok(senator.orderedChainDetourRatio > 7 && senator.orderedChainDetourRatio < 7.5);

  // Multi-point loop bypasses endpoint detourRatio but still triggers ordered-chain extreme_detour_review.
  const extremeLoop = analyzeRouteGeometry({
    title: 'Extreme Loop Test',
    surface: 'paved',
    hasCache: true,
    decodedPoints: 200,
    decodedKm: 200,
    cacheDistanceKm: 200,
    distanceKm: 200,
    effectiveWaypoints: [
      { lat: 34.0, lng: -112.0 },
      { lat: 34.09, lng: -112.0 },
      { lat: 34.09, lng: -111.89 },
      { lat: 34.0, lng: -111.89 },
      { lat: 34.0, lng: -112.0 },
    ],
  });
  assert.equal(extremeLoop.isLoop, true);
  assert.equal(extremeLoop.detourRatio, null);
  assert.ok(extremeLoop.flags.includes('extreme_detour_review:5x'));
  assert.ok(extremeLoop.orderedChainDetourRatio > 4);
  assert.ok(extremeLoop.straightLineChainKm > 35 && extremeLoop.straightLineChainKm < 45);
});
