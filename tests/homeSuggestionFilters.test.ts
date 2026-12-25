import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPLORE_ALLOWED_TAGS } from '../src/lib/explorePreferences.ts';
import { fromKmLimit, KM_PER_MILE, toKmLimit } from '../src/lib/explore.ts';
import { buildRecommendations, type RecommendationFilters } from '../src/lib/recommendations.ts';
import { createDefaultRiderPrefs } from '../src/lib/riderPrefs.ts';
import type { RouteItem } from '../src/types.ts';

const PHOENIX = { lat: 33.4484, lng: -112.074 };

function makeRoute(overrides: Partial<RouteItem> & { id: string }): RouteItem {
  const start = overrides.startPoint ?? { lat: PHOENIX.lat + 0.05, lng: PHOENIX.lng + 0.02 };
  const end = overrides.endPoint ?? { lat: start.lat + 0.04, lng: start.lng + 0.04 };
  return {
    stageNumber: '01',
    title: `Route ${overrides.id}`,
    shortTitle: `Short ${overrides.id}`,
    subtitle: 'Test route subtitle',
    region: 'Phoenix',
    description: 'Test route description',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 1000,
    peakElevationFt: 3000,
    distanceKm: 60,
    durationMinutes: 60,
    waypoints: [start, end],
    startPoint: start,
    endPoint: end,
    heroImage: '/yarnell.webp',
    heroObjectPosition: '50% 50%',
    tags: ['scenic', 'curves'],
    createdBy: 'rider-1',
    createdAt: '2025-01-01T10:00:00Z',
    baseUpvotes: 10,
    baseDownvotes: 0,
    ...overrides,
  };
}

test('Home suggestion filters: surface, difficulty, tag, and maxRouteKm filter before ranking', () => {
  const routes = [
    makeRoute({ id: 'paved-easy', surface: 'paved', difficulty: 'Easy', tags: ['scenic'], distanceKm: 40 }),
    makeRoute({ id: 'mixed-mod', surface: 'mixed', difficulty: 'Moderate', tags: ['desert', 'curves'], distanceKm: 90 }),
    makeRoute({ id: 'gravel-back', surface: 'gravel', difficulty: 'Backcountry', tags: ['dirt', 'mountain'], distanceKm: 120 }),
    makeRoute({ id: 'gravel-tech', surface: 'gravel', difficulty: 'Technical', tags: ['dirt', 'mountain'], distanceKm: 180 }),
    makeRoute({ id: 'unknown-meta', surface: 'unknown', difficulty: 'Unknown', tags: ['scenic'], distanceKm: 30 }),
  ];

  const prefs = createDefaultRiderPrefs();

  const surfaceFiltered = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
    filters: { surface: 'gravel' },
  });
  assert.deepEqual(
    surfaceFiltered.items.map((i) => i.route.id).sort(),
    ['gravel-back', 'gravel-tech'],
  );

  const difficultyFiltered = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
    filters: { difficulty: 'Easy' },
  });
  assert.deepEqual(
    difficultyFiltered.items.map((i) => i.route.id),
    ['paved-easy'],
  );

  const tagFiltered = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
    filters: { requiredTags: ['desert'] },
  });
  assert.deepEqual(
    tagFiltered.items.map((i) => i.route.id),
    ['mixed-mod'],
  );

  const combinedFilters: RecommendationFilters = {
    surface: 'gravel',
    difficulty: 'Backcountry',
    requiredTags: ['dirt'],
    maxRouteKm: toKmLimit('80', 'mi'),
  };
  const combined = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
    distanceUnit: 'mi',
    filters: combinedFilters,
  });
  assert.deepEqual(
    combined.items.map((i) => i.route.id),
    ['gravel-back'],
  );

  // Too tight max distance returns honest empty result
  const empty = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
    filters: { maxRouteKm: 10 },
  });
  assert.equal(empty.items.length, 0);
  assert.equal(empty.eligibleCount, 0);
});

test('Home suggestion filters: canonical km conversion is stable across mi/km switches', () => {
  const canonicalKm = toKmLimit('100', 'mi');
  assert.ok(canonicalKm !== null);
  assert.ok(Math.abs(canonicalKm - 100 * KM_PER_MILE) < 1e-9);

  // Displaying canonical km in km and back in mi preserves the original canonical km value
  const kmDisplay = fromKmLimit(canonicalKm, 'km', 2);
  assert.equal(kmDisplay, '160.93');
  const miDisplay = fromKmLimit(canonicalKm, 'mi', 2);
  assert.equal(miDisplay, '100');

  // Boundary check: route at 160.9 km passes a 100 mi (160.9344 km) cap; 161.0 km is excluded
  const prefs = createDefaultRiderPrefs();
  const routes = [
    makeRoute({ id: 'under-100-mi', distanceKm: 160.9 }),
    makeRoute({ id: 'over-100-mi', distanceKm: 161.0 }),
  ];

  const inMiles = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
    distanceUnit: 'mi',
    filters: { maxRouteKm: canonicalKm },
  });
  const inKm = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
    distanceUnit: 'km',
    filters: { maxRouteKm: canonicalKm },
  });

  assert.deepEqual(inMiles.items.map((i) => i.route.id), ['under-100-mi']);
  assert.deepEqual(inKm.items.map((i) => i.route.id), ['under-100-mi']);

  // Empty, zero, negative, and invalid inputs clear the canonical cap
  assert.equal(toKmLimit('', 'mi'), null);
  assert.equal(toKmLimit('0', 'km'), null);
  assert.equal(toKmLimit('-25', 'mi'), null);
  assert.equal(toKmLimit('abc', 'km'), null);
});

test('Home suggestion filters: includeCompleted is opt-in and queued rides stay excluded', () => {
  const routes = [
    makeRoute({ id: 'unseen-r', surface: 'paved' }),
    makeRoute({ id: 'completed-r', surface: 'paved' }),
    makeRoute({ id: 'queued-r', surface: 'paved' }),
    makeRoute({ id: 'queued-and-completed-r', surface: 'paved' }),
  ];
  const prefs = createDefaultRiderPrefs();

  const defaultResult = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: ['queued-r', 'queued-and-completed-r'],
    completedIds: ['completed-r', 'queued-and-completed-r'],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  assert.deepEqual(
    defaultResult.items.map((i) => i.route.id),
    ['unseen-r'],
  );

  const withCompleted = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: ['queued-r', 'queued-and-completed-r'],
    completedIds: ['completed-r', 'queued-and-completed-r'],
    activityMap: {},
    prefs,
    activeBike: null,
    filters: { includeCompleted: true },
  });
  assert.deepEqual(
    withCompleted.items.map((i) => i.route.id).sort(),
    ['completed-r', 'unseen-r'],
  );
  assert.ok(!withCompleted.items.some((i) => i.route.id === 'queued-r'));
  assert.ok(!withCompleted.items.some((i) => i.route.id === 'queued-and-completed-r'));
});

test('HomePersonalization wires native details filters, valid choices, and clear control', () => {
  const source = readFileSync(
    new URL('../src/components/HomePersonalization.tsx', import.meta.url),
    'utf8',
  );
  const css = readFileSync(
    new URL('../src/components/RiderExperience.css', import.meta.url),
    'utf8',
  );

  // Native disclosure under signed-in inner component keyed by rider ID
  assert.match(source, /<HomePersonalizationInner key=\{activeUser\.id\} userId=\{activeUser\.id\}/);
  assert.match(source, /<details className="rec-filters">/);
  assert.match(source, /<summary className="rec-filters-summary">/);
  assert.match(source, /filters: recommendationFilters/);
  assert.match(source, /Clear all filters/);
  assert.match(source, /Include completed rides/);
  assert.match(source, /useState\(false\)/);

  // Valid choices only (no 'unknown' surface or 'Unknown' difficulty option)
  assert.doesNotMatch(source, /value: 'unknown'/);
  assert.doesNotMatch(source, /value: 'Unknown'/);
  assert.ok(EXPLORE_ALLOWED_TAGS.length > 0);
  assert.match(source, /EXPLORE_ALLOWED_TAGS/);

  // Canonical km preserved with toKmLimit / fromKmLimit
  assert.match(source, /toKmLimit\(raw, distanceUnit\)/);
  assert.match(source, /fromKmLimit\(maxRouteKm, distanceUnit, 2\)/);

  // Mobile-safe single-column base grid
  assert.match(css, /\.rec-filters-grid[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});
