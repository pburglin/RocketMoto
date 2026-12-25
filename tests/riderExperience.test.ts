import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RIDER_PREFS_METADATA_KEY,
  createDefaultRiderPrefs,
  createRiderPrefsController,
  getActiveGarageBike,
  loadRiderPrivatePrefsFromAuth,
  resetSuggestionPrefs,
  sanitizeRiderPrivatePrefs,
  saveRiderPrivatePrefsToAuth,
  type GarageBike,
  type RiderPrefsAuthClient,
} from '../src/lib/riderPrefs.ts';
import {
  buildLastExploreLink,
  buildRecommendations,
  buildResumeSummary,
  evaluateBikeCompatibility,
} from '../src/lib/recommendations.ts';
import { buildSavedRideDigest } from '../src/lib/rideDigest.ts';
import { defaultExplorePrefs, resolveInitialExplorePrefs } from '../src/lib/explorePreferences.ts';
import type { RouteActivityInfo, RouteItem } from '../src/types.ts';
import type { PublicDigestCondition, PublicTrackEvidence } from '../src/lib/rideDigestBackend.ts';

const PHOENIX = { lat: 33.4484, lng: -112.074 };
const TUCSON = { lat: 32.2226, lng: -110.9747 };

function makeRoute(overrides: Partial<RouteItem> & { id: string }): RouteItem {
  const start = overrides.startPoint ?? { lat: PHOENIX.lat + 0.08, lng: PHOENIX.lng + 0.02 };
  const end = overrides.endPoint ?? { lat: start.lat + 0.05, lng: start.lng + 0.05 };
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
    elevationGainFt: 1200,
    peakElevationFt: 3500,
    distanceKm: 50,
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

function makeFakeAuthClient(options: {
  sessionUserId: string | null;
  metadata?: Record<string, unknown>;
  updateUserId?: string | null;
}): {
  client: RiderPrefsAuthClient;
  calls: { getSession: number; updatePayloads: Array<Record<string, unknown>> };
} {
  const calls = { getSession: 0, updatePayloads: [] as Array<Record<string, unknown>> };
  let meta: Record<string, unknown> = options.metadata ? { ...options.metadata } : {};

  const client: RiderPrefsAuthClient = {
    async getSession() {
      calls.getSession += 1;
      if (!options.sessionUserId) return { data: { session: null } };
      return {
        data: {
          session: {
            user: {
              id: options.sessionUserId,
              user_metadata: { ...meta },
            },
          },
        },
      };
    },
    async updateUser(attrs) {
      calls.updatePayloads.push(attrs.data);
      meta = { ...meta, ...attrs.data };
      const returnedId =
        options.updateUserId !== undefined ? options.updateUserId : options.sessionUserId;
      return {
        data: {
          user: returnedId
            ? {
                id: returnedId,
                user_metadata: { ...meta },
              }
            : null,
        },
        error: null,
      };
    },
  };

  return { client, calls };
}

test('RM-104: Favorites and My List independently influence ranking and explain real signals', () => {
  const pavedFav = makeRoute({
    id: 'fav-paved',
    surface: 'paved',
    difficulty: 'Moderate',
    tags: ['curves', 'street'],
    distanceKm: 45,
  });
  const gravelQueue = makeRoute({
    id: 'queue-gravel',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt', 'desert'],
    distanceKm: 80,
  });
  const candidatePaved = makeRoute({
    id: 'cand-paved',
    surface: 'paved',
    difficulty: 'Moderate',
    tags: ['curves', 'street'],
    distanceKm: 48,
    baseUpvotes: 10,
  });
  const candidateGravel = makeRoute({
    id: 'cand-gravel',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt', 'desert'],
    distanceKm: 78,
    baseUpvotes: 10,
  });

  const routes = [pavedFav, gravelQueue, candidatePaved, candidateGravel];
  const prefs = createDefaultRiderPrefs();

  // Favorites-only: paved candidate ranks #1 with Favorites explanation
  const favOnly = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: ['fav-paved'],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  assert.equal(favOnly.mode, 'personalized');
  assert.equal(favOnly.items[0]?.route.id, 'cand-paved');
  assert.ok(favOnly.items[0].reasons.some((r) => r.includes('Favorites')));
  assert.ok(!favOnly.items.some((item) => item.route.id === 'fav-paved'));

  // My List-only: gravel candidate ranks #1 with My list explanation, queued route excluded
  const queueOnly = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: ['queue-gravel'],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  assert.equal(queueOnly.mode, 'personalized');
  assert.equal(queueOnly.items[0]?.route.id, 'cand-gravel');
  assert.ok(queueOnly.items[0].reasons.some((r) => r.includes('My list')));
  assert.ok(!queueOnly.items.some((item) => item.route.id === 'queue-gravel'));

  // Difficulty explanation names the actual collection (Favorites, My list, or both)
  const diffOnlyFav = makeRoute({
    id: 'diff-fav',
    surface: 'unknown',
    difficulty: 'Technical',
    tags: [],
    distanceKm: 100,
  });
  const diffOnlyQueue = makeRoute({
    id: 'diff-queue',
    surface: 'unknown',
    difficulty: 'Backcountry',
    tags: [],
    distanceKm: 100,
  });
  const diffCandFav = makeRoute({
    id: 'diff-cand-fav',
    surface: 'unknown',
    difficulty: 'Technical',
    tags: [],
    distanceKm: 30,
  });
  const diffCandQueue = makeRoute({
    id: 'diff-cand-queue',
    surface: 'unknown',
    difficulty: 'Backcountry',
    tags: [],
    distanceKm: 30,
  });

  const diffFavRes = buildRecommendations({
    routes: [diffOnlyFav, diffCandFav, diffCandQueue],
    origin: PHOENIX,
    favoriteIds: ['diff-fav'],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  assert.equal(diffFavRes.items[0]?.route.id, 'diff-cand-fav');
  assert.ok(
    diffFavRes.items[0].reasons.some((r) => r === 'Technical difficulty aligns with Favorites'),
  );

  const diffQueueRes = buildRecommendations({
    routes: [diffOnlyQueue, diffCandFav, diffCandQueue],
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: ['diff-queue'],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  assert.equal(diffQueueRes.items[0]?.route.id, 'diff-cand-queue');
  assert.ok(
    diffQueueRes.items[0].reasons.some((r) => r === 'Backcountry difficulty aligns with My list'),
  );

  const diffBothRes = buildRecommendations({
    routes: [diffOnlyFav, diffOnlyQueue, diffCandFav, diffCandQueue],
    origin: PHOENIX,
    favoriteIds: ['diff-fav'],
    queueRouteIds: ['diff-queue'],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  const diffCandFavBoth = diffBothRes.items.find((i) => i.route.id === 'diff-cand-fav');
  const diffCandQueueBoth = diffBothRes.items.find((i) => i.route.id === 'diff-cand-queue');
  assert.ok(diffCandFavBoth?.reasons.includes('Technical difficulty aligns with Favorites'));
  assert.ok(diffCandQueueBoth?.reasons.includes('Backcountry difficulty aligns with My list'));

  // Shared difficulty across both collections explains Favorites & My list
  const diffQueueTech = makeRoute({
    id: 'diff-queue-tech',
    surface: 'unknown',
    difficulty: 'Technical',
    tags: [],
    distanceKm: 100,
  });
  const diffSharedRes = buildRecommendations({
    routes: [diffOnlyFav, diffQueueTech, diffCandFav],
    origin: PHOENIX,
    favoriteIds: ['diff-fav'],
    queueRouteIds: ['diff-queue-tech'],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  assert.ok(
    diffSharedRes.items[0]?.reasons.includes('Technical difficulty aligns with Favorites & My list'),
  );

  // Changing Favorites while keeping My List fixed shifts ranking independently
  const favAndQueueBefore = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: ['fav-paved'],
    queueRouteIds: ['queue-gravel'],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  const gravelFav = makeRoute({
    id: 'fav-gravel-2',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt', 'desert'],
    distanceKm: 82,
  });
  const favAndQueueAfterFavChange = buildRecommendations({
    routes: [...routes, gravelFav],
    origin: PHOENIX,
    favoriteIds: ['fav-gravel-2'],
    queueRouteIds: ['queue-gravel'],
    completedIds: [],
    activityMap: {},
    prefs,
    activeBike: null,
  });
  assert.equal(favAndQueueAfterFavChange.items[0]?.route.id, 'cand-gravel');
  assert.notDeepEqual(
    favAndQueueBefore.items[0]?.reasons,
    favAndQueueAfterFavChange.items[0]?.reasons,
  );
  assert.ok(
    favAndQueueAfterFavChange.items[0].reasons.some((r) => r.includes('Favorites & My list')),
  );
});

test('RM-104: hides completed, queued, favorited, out-of-radius, duplicate, and filtered-out routes', () => {
  const routes = [
    makeRoute({ id: 'keep-me', surface: 'mixed', distanceKm: 40 }),
    makeRoute({ id: 'keep-me', surface: 'mixed', distanceKm: 40 }), // duplicate ID
    makeRoute({ id: 'completed-r', surface: 'mixed', distanceKm: 40 }),
    makeRoute({ id: 'queued-r', surface: 'mixed', distanceKm: 40 }),
    makeRoute({ id: 'fav-r', surface: 'mixed', distanceKm: 40 }),
    makeRoute({ id: 'far-r', startPoint: TUCSON, surface: 'mixed', distanceKm: 40 }),
    makeRoute({ id: 'too-long', surface: 'mixed', distanceKm: 200 }),
    makeRoute({ id: 'wrong-surface', surface: 'paved', distanceKm: 40 }),
  ];

  const result = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: ['fav-r'],
    queueRouteIds: ['queued-r'],
    completedIds: ['completed-r'],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: null,
    filters: { surface: 'mixed', maxRouteKm: 100 },
  });

  assert.deepEqual(
    result.items.map((i) => i.route.id),
    ['keep-me'],
  );

  // includeCompleted: true allows completed routes back while still hiding queued/favorited/filtered
  const withCompleted = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: ['fav-r'],
    queueRouteIds: ['queued-r'],
    completedIds: ['completed-r'],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: null,
    filters: { surface: 'mixed', maxRouteKm: 100, includeCompleted: true },
  });
  assert.deepEqual(
    withCompleted.items.map((i) => i.route.id).sort(),
    ['completed-r', 'keep-me'],
  );
});

test('RM-104: requiredTags filters require all requested tags before ranking', () => {
  const routes = [
    makeRoute({ id: 'both-tags', tags: ['scenic', 'curves', 'mountain'], baseUpvotes: 1 }),
    makeRoute({ id: 'only-scenic', tags: ['scenic'], baseUpvotes: 50 }),
    makeRoute({ id: 'only-mountain', tags: ['mountain'], baseUpvotes: 50 }),
    makeRoute({ id: 'no-match', tags: ['desert'], baseUpvotes: 100 }),
  ];

  const result = buildRecommendations({
    routes,
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: null,
    filters: { requiredTags: ['scenic', 'mountain'] },
  });

  assert.deepEqual(
    result.items.map((i) => i.route.id),
    ['both-tags'],
  );
  assert.equal(result.eligibleCount, 1);
});

test('RM-106: dismissal, undo, personalization toggle, empty account fallback, and reset never wipe collections', () => {
  const r1 = makeRoute({ id: 'r1', surface: 'paved', tags: ['curves'] });
  const r2 = makeRoute({ id: 'r2', surface: 'gravel', tags: ['dirt'] });
  const favId = 'fav-keep';
  const favRoute = makeRoute({ id: favId, surface: 'paved', tags: ['curves'] });

  // Empty account returns honest local-picks mode
  const emptyAccount = buildRecommendations({
    routes: [r1, r2],
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: null,
  });
  assert.equal(emptyAccount.mode, 'local-picks');
  assert.equal(emptyAccount.items.length, 2);

  // Dismiss r1 hides it
  const dismissedPrefs = {
    ...createDefaultRiderPrefs(),
    dismissedRouteIds: ['r1'],
    dismissedSignals: [{ routeId: 'r1', surface: 'paved' as const, tags: ['curves' as const], dismissedAt: '2026-01-01T00:00:00Z' }],
  };
  const afterDismiss = buildRecommendations({
    routes: [favRoute, r1, r2],
    origin: PHOENIX,
    favoriteIds: [favId],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: dismissedPrefs,
    activeBike: null,
  });
  assert.equal(afterDismiss.hiddenDismissedCount, 1);
  assert.deepEqual(afterDismiss.items.map((i) => i.route.id), ['r2']);

  // Personalization toggle off switches to neutral mode
  const paused = buildRecommendations({
    routes: [favRoute, r1, r2],
    origin: PHOENIX,
    favoriteIds: [favId],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: { ...createDefaultRiderPrefs(), personalizationEnabled: false },
    activeBike: null,
  });
  assert.equal(paused.mode, 'personalization-off');

  // Reset suggestions clears dismissed list and re-enables personalization while leaving garage/digest intact
  const reset = resetSuggestionPrefs({
    ...dismissedPrefs,
    personalizationEnabled: false,
    garage: {
      bikes: [{ id: 'b1', name: 'Tenere 700', rangeKm: 320, terrain: ['gravel', 'dirt'], skill: 'Intermediate' }],
      activeBikeId: 'b1',
    },
    digest: { enabled: true, mutedRouteIds: ['r2'], readEventIds: ['e1'], lastCheckedAt: null },
  });
  assert.equal(reset.personalizationEnabled, true);
  assert.deepEqual(reset.dismissedRouteIds, []);
  assert.equal(reset.garage.bikes.length, 1);
  assert.equal(reset.digest.enabled, true);

  // Missing origin never dumps global routes
  const noOrigin = buildRecommendations({
    routes: [r1, r2],
    origin: null,
    favoriteIds: [favId],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: null,
  });
  assert.equal(noOrigin.mode, 'needs-origin');
  assert.equal(noOrigin.items.length, 0);
});

test('RM-201: switching active bike updates compatibility and RM-104 ranking', () => {
  const streetBike: GarageBike = {
    id: 'street',
    name: 'Street Triple 765',
    rangeKm: 210,
    terrain: ['paved', 'curves', 'street'],
    skill: 'Intermediate',
  };
  const advBike: GarageBike = {
    id: 'adv',
    name: 'Tenere 700',
    rangeKm: 350,
    terrain: ['gravel', 'dirt', 'mixed'],
    skill: 'Advanced',
  };

  const pavedRoute = makeRoute({
    id: 'paved-loop',
    surface: 'paved',
    difficulty: 'Moderate',
    tags: ['curves', 'street'],
    distanceKm: 70,
  });
  const backcountryRoute = makeRoute({
    id: 'dirt-loop',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt', 'desert'],
    distanceKm: 260, // exceeds streetBike 210km range, fits advBike 350km
  });

  const streetCheck = evaluateBikeCompatibility(backcountryRoute, streetBike, 'km');
  assert.equal(streetCheck.status, 'mismatch');
  assert.equal(streetCheck.rangeStatus, 'exceeds');
  assert.equal(streetCheck.terrainStatus, 'mismatch');

  const advCheck = evaluateBikeCompatibility(backcountryRoute, advBike, 'km');
  assert.equal(advCheck.status, 'great');
  assert.equal(advCheck.rangeStatus, 'ok');

  const withStreet = buildRecommendations({
    routes: [pavedRoute, backcountryRoute],
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: streetBike,
  });
  assert.equal(withStreet.items[0]?.route.id, 'paved-loop');

  const withAdv = buildRecommendations({
    routes: [pavedRoute, backcountryRoute],
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: advBike,
  });
  assert.equal(withAdv.items[0]?.route.id, 'dirt-loop');

  const easy = makeRoute({ id: 'easy-loop', surface: 'paved', difficulty: 'Easy' });
  const beginner = { ...streetBike, skill: 'Beginner' as const };
  assert.equal(evaluateBikeCompatibility(easy, beginner, 'km').skillStatus, 'match');
  const filtered = buildRecommendations({
    routes: [pavedRoute, easy, backcountryRoute],
    origin: PHOENIX,
    favoriteIds: [],
    queueRouteIds: [],
    completedIds: [],
    activityMap: {},
    prefs: createDefaultRiderPrefs(),
    activeBike: beginner,
    filters: { difficulty: 'Easy' },
  });
  assert.deepEqual(filtered.items.map(item => item.route.id), [easy.id]);

  // Unknown surface/difficulty are never guessed as mismatch
  const unknownRoute = makeRoute({ id: 'unk', surface: 'unknown', difficulty: 'Unknown' });
  const unkCheck = evaluateBikeCompatibility(unknownRoute, streetBike, 'mi');
  assert.equal(unkCheck.terrainStatus, 'unknown');
  assert.equal(unkCheck.skillStatus, 'unknown');
});

test('RM-105: resume summary picks first available queued route and strictly excludes private notes', () => {
  const secretNote = 'PRIVATE_GARAGE_PIN_8842';
  const r2 = makeRoute({ id: 'r2', title: 'Mingus Mountain' });
  const explore = {
    ...defaultExplorePrefs(),
    query: 'Tucson',
    surface: 'gravel' as const,
    tags: ['curves' as const],
  };

  const summary = buildResumeSummary({
    queueItems: [
      { routeId: 'missing-route', note: secretNote },
      { routeId: 'r2', note: secretNote },
    ],
    routes: [r2],
    favoriteIds: ['r2'],
    origin: PHOENIX,
    explorePrefs: explore,
  });

  assert.equal(summary.nextRoute?.id, 'r2');
  assert.equal(summary.nextPosition, 2);
  assert.equal(summary.completedCount, 0);
  assert.equal(summary.unavailableCount, 1);
  assert.ok(summary.nextDistanceFromUserKm !== null);
  assert.equal(summary.favoritesCount, 1);
  assert.ok(summary.lastExploreLink?.href.includes('q=Tucson'));
  assert.ok(summary.lastExploreLink?.href.includes('surface=gravel'));
  assert.ok(!JSON.stringify(summary).includes(secretNote));

  assert.equal(buildLastExploreLink(defaultExplorePrefs()), null);
});

test('RM-105: resume skips completed and unavailable routes while preserving queue order and positions', () => {
  const r1 = makeRoute({ id: 'r1', title: 'First Ride' });
  const r2 = makeRoute({ id: 'r2', title: 'Second Ride' });
  const r3 = makeRoute({ id: 'r3', title: 'Third Ride' });
  const queueItems = [
    { routeId: 'r1' },
    { routeId: 'missing-route' },
    { routeId: 'r2' },
    { routeId: 'r3' },
  ];

  // Mixed completion + unavailable: r1 completed, missing unavailable -> next is r2 at #3 of 4
  const mixed = buildResumeSummary({
    queueItems,
    routes: [r1, r2, r3],
    favoriteIds: [],
    completedIds: ['r1'],
    origin: PHOENIX,
    explorePrefs: null,
  });
  assert.equal(mixed.nextRoute?.id, 'r2');
  assert.equal(mixed.nextPosition, 3);
  assert.equal(mixed.queueTotalCount, 4);
  assert.equal(mixed.completedCount, 1);
  assert.equal(mixed.unavailableCount, 1);
  assert.deepEqual(
    queueItems.map((item) => item.routeId),
    ['r1', 'missing-route', 'r2', 'r3'],
  );

  // All completed
  const allCompleted = buildResumeSummary({
    queueItems: [{ routeId: 'r1' }, { routeId: 'r2' }],
    routes: [r1, r2],
    favoriteIds: [],
    completedIds: ['r1', 'r2'],
    origin: PHOENIX,
    explorePrefs: null,
  });
  assert.equal(allCompleted.nextRoute, null);
  assert.equal(allCompleted.nextPosition, 0);
  assert.equal(allCompleted.queueTotalCount, 2);
  assert.equal(allCompleted.completedCount, 2);
  assert.equal(allCompleted.unavailableCount, 0);

  // All unavailable
  const allUnavailable = buildResumeSummary({
    queueItems: [{ routeId: 'gone-1' }, { routeId: 'gone-2' }],
    routes: [r1, r2],
    favoriteIds: [],
    completedIds: [],
    origin: PHOENIX,
    explorePrefs: null,
  });
  assert.equal(allUnavailable.nextRoute, null);
  assert.equal(allUnavailable.nextPosition, 0);
  assert.equal(allUnavailable.queueTotalCount, 2);
  assert.equal(allUnavailable.completedCount, 0);
  assert.equal(allUnavailable.unavailableCount, 2);

  // Mixed all completed or unavailable (none remaining)
  const noneRemainingMixed = buildResumeSummary({
    queueItems: [{ routeId: 'r1' }, { routeId: 'gone-1' }],
    routes: [r1],
    favoriteIds: [],
    completedIds: ['r1'],
    origin: PHOENIX,
    explorePrefs: null,
  });
  assert.equal(noneRemainingMixed.nextRoute, null);
  assert.equal(noneRemainingMixed.nextPosition, 0);
  assert.equal(noneRemainingMixed.queueTotalCount, 2);
  assert.equal(noneRemainingMixed.completedCount, 1);
  assert.equal(noneRemainingMixed.unavailableCount, 1);
});

test('RM-204: digest is opt-in, uses active public conditions and real track evidence, never leaks private notes, and ignores generic saves', () => {
  const secretQueueNote = 'SECRET_QUEUE_NOTE_1234';
  const secretReportDetail = 'SECRET_PHONE_555_0199';
  const route = makeRoute({
    id: 'yarnell',
    title: 'Yarnell Hill',
    createdAt: '2025-01-01T10:00:00Z',
    updatedAt: '2025-02-10T12:00:00Z', // generic save bump must NOT produce track_update
  });
  const conditions: PublicDigestCondition[] = [
    {
      id: 'cond-1',
      routeId: 'yarnell',
      sourceType: 'official_restriction',
      category: 'closure',
      severity: 'closure',
      reportedAt: '2025-02-11T09:00:00Z',
      expiresAt: '2025-02-25T09:00:00Z',
      supersedesId: null,
    },
    {
      id: 'cond-1', // duplicate row -> deduped
      routeId: 'yarnell',
      sourceType: 'official_restriction',
      category: 'closure',
      severity: 'closure',
      reportedAt: '2025-02-11T09:00:00Z',
      expiresAt: '2025-02-25T09:00:00Z',
      supersedesId: null,
    },
  ];
  const trackEvidence: PublicTrackEvidence[] = [
    {
      routeId: 'yarnell',
      kind: 'gpx_import',
      occurredAt: '2025-02-10T15:00:00Z',
    },
  ];
  const activityMap: Record<string, RouteActivityInfo> = {
    yarnell: { lastActivityAt: '2025-02-12T08:00:00Z', kind: 'comment' },
  };
  const nowMs = Date.parse('2025-02-12T12:00:00Z');

  // Off by default -> zero events
  const off = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['yarnell'],
    queueRouteIds: ['yarnell'],
    conditions,
    trackEvidence,
    activityMap,
    digestPrefs: { enabled: false, mutedRouteIds: [], readEventIds: [], lastCheckedAt: null },
    nowMs,
  });
  assert.equal(off.enabled, false);
  assert.equal(off.events.length, 0);

  // Enabled -> closure (deduped, #conditions), GPX track update (#map), public note (#notes); NO secret text leaked
  const on = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['yarnell'],
    queueRouteIds: ['yarnell'],
    conditions,
    trackEvidence,
    activityMap,
    digestPrefs: { enabled: true, mutedRouteIds: [], readEventIds: [], lastCheckedAt: null },
    nowMs,
  });
  assert.equal(on.enabled, true);
  assert.equal(on.events.length, 3);
  assert.equal(on.events[0].kind, 'closure');
  assert.equal(on.events[0].href, '/routes/yarnell#conditions');
  assert.equal(on.events[1].kind, 'track_update');
  assert.equal(on.events[1].href, '/routes/yarnell#map');
  assert.equal(on.events[2].href, '/routes/yarnell#notes');
  assert.ok(!JSON.stringify(on).includes(secretQueueNote));
  assert.ok(!JSON.stringify(on).includes(secretReportDetail));

  // Mark read reduces unread count
  const read = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['yarnell'],
    queueRouteIds: ['yarnell'],
    conditions,
    trackEvidence,
    activityMap,
    digestPrefs: {
      enabled: true,
      mutedRouteIds: [],
      readEventIds: [on.events[0].id],
      lastCheckedAt: null,
    },
    nowMs,
  });
  assert.equal(read.unreadCount, 2);

  // Muting route hides its events
  const muted = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['yarnell'],
    queueRouteIds: ['yarnell'],
    conditions,
    trackEvidence,
    activityMap,
    digestPrefs: { enabled: true, mutedRouteIds: ['yarnell'], readEventIds: [], lastCheckedAt: null },
    nowMs,
  });
  assert.equal(muted.events.length, 0);
  assert.equal(muted.mutedCount, 1);
});

test('Supabase auth metadata persistence guards user identity and strips tokens/notes', async () => {
  const dirtyRaw = {
    version: 1,
    access_token: 'SUPER_SECRET_TOKEN',
    refresh_token: 'SUPER_SECRET_REFRESH',
    email: 'rider@example.com',
    note: 'PRIVATE_NOTE_DO_NOT_COPY',
    personalizationEnabled: true,
    garage: {
      activeBikeId: 'b1',
      bikes: [
        {
          id: 'b1',
          name: 'BMW R 1250 GS',
          rangeKm: 380,
          terrain: ['paved', 'mixed', 'gravel', 'INVALID_TERRAIN'],
          skill: 'Advanced',
          notes: 'PRIVATE_BIKE_NOTE',
        },
      ],
    },
    digest: { enabled: true, mutedRouteIds: ['r1'], readEventIds: ['e1'] },
  };

  const clean = sanitizeRiderPrivatePrefs(dirtyRaw);
  const serialized = JSON.stringify(clean);
  assert.ok(!serialized.includes('SUPER_SECRET_TOKEN'));
  assert.ok(!serialized.includes('SUPER_SECRET_REFRESH'));
  assert.ok(!serialized.includes('rider@example.com'));
  assert.ok(!serialized.includes('PRIVATE_NOTE_DO_NOT_COPY'));
  assert.ok(!serialized.includes('PRIVATE_BIKE_NOTE'));
  assert.ok(!serialized.includes('invalid_terrain'));
  assert.equal(getActiveGarageBike(clean)?.name, 'BMW R 1250 GS');

  // Mismatched session rejects load and aborts save before calling updateUser
  const mismatched = makeFakeAuthClient({
    sessionUserId: 'rider-b',
    metadata: { [RIDER_PREFS_METADATA_KEY]: clean },
  });
  const loadBad = await loadRiderPrivatePrefsFromAuth(mismatched.client, 'rider-a');
  assert.equal(loadBad.ok, false);
  if (!loadBad.ok) assert.equal(loadBad.reason, 'auth_mismatch');

  const saveBad = await saveRiderPrivatePrefsToAuth(mismatched.client, 'rider-a', clean);
  assert.equal(saveBad.ok, false);
  if (!saveBad.ok) assert.equal(saveBad.reason, 'auth_mismatch');
  assert.equal(mismatched.calls.updatePayloads.length, 0);

  // Matching session saves only under rmPrivatePrefs without copying unrelated metadata keys
  const matching = makeFakeAuthClient({
    sessionUserId: 'rider-a',
    metadata: { username: 'rider_a', secret_unrelated: 'ignore' },
  });
  const saveOk = await saveRiderPrivatePrefsToAuth(matching.client, 'rider-a', clean);
  assert.equal(saveOk.ok, true);
  assert.equal(matching.calls.updatePayloads.length, 1);
  assert.deepEqual(Object.keys(matching.calls.updatePayloads[0]), [RIDER_PREFS_METADATA_KEY]);

  // Mid-save account switch fails closed
  const midSwitch = makeFakeAuthClient({
    sessionUserId: 'rider-a',
    updateUserId: 'rider-b',
  });
  const saveSwitched = await saveRiderPrivatePrefsToAuth(midSwitch.client, 'rider-a', clean);
  assert.equal(saveSwitched.ok, false);
  if (!saveSwitched.ok) assert.equal(saveSwitched.reason, 'auth_mismatch');
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

test('riderPrefs auth: detects post-write session switch/sign-out and getSession errors', async () => {
  const prefs = createDefaultRiderPrefs();

  // updateUser echoes rider-a, but active session switched to rider-b during write
  let sessionCall = 0;
  const postSwitchClient: RiderPrefsAuthClient = {
    async getSession() {
      sessionCall += 1;
      const id = sessionCall === 1 ? 'rider-a' : 'rider-b';
      return { data: { session: { user: { id, user_metadata: {} } } } };
    },
    async updateUser(attrs) {
      return { data: { user: { id: 'rider-a', user_metadata: attrs.data } }, error: null };
    },
  };
  const postSwitched = await saveRiderPrivatePrefsToAuth(postSwitchClient, 'rider-a', prefs);
  assert.equal(postSwitched.ok, false);
  if (!postSwitched.ok) assert.equal(postSwitched.reason, 'auth_mismatch');

  // updateUser echoes rider-a, but active session ended during write
  let signOutCall = 0;
  const postSignOutClient: RiderPrefsAuthClient = {
    async getSession() {
      signOutCall += 1;
      return {
        data: {
          session: signOutCall === 1 ? { user: { id: 'rider-a', user_metadata: {} } } : null,
        },
      };
    },
    async updateUser(attrs) {
      return { data: { user: { id: 'rider-a', user_metadata: attrs.data } }, error: null };
    },
  };
  const signedOut = await saveRiderPrivatePrefsToAuth(postSignOutClient, 'rider-a', prefs);
  assert.equal(signedOut.ok, false);
  if (!signedOut.ok) assert.equal(signedOut.reason, 'signed_out');

  // getSession returning error reports reason='error' instead of signed_out
  const sessionErrClient: RiderPrefsAuthClient = {
    async getSession() {
      return { data: { session: null }, error: { message: 'Auth service unavailable' } };
    },
    async updateUser() {
      throw new Error('should not be called');
    },
  };
  const loadErr = await loadRiderPrivatePrefsFromAuth(sessionErrClient, 'rider-a');
  assert.equal(loadErr.ok, false);
  if (!loadErr.ok) assert.equal(loadErr.reason, 'error');
});

test('riderPrefs controller: live switch A -> B -> null drops stale load and avoids no-op emits', async () => {
  const loadA = createDeferred<{ data: { session: { user: { id: string; user_metadata: Record<string, unknown> } } | null } }>();
  const loadB = createDeferred<{ data: { session: { user: { id: string; user_metadata: Record<string, unknown> } } | null } }>();
  let callIndex = 0;

  const client: RiderPrefsAuthClient = {
    getSession() {
      callIndex += 1;
      return callIndex === 1 ? loadA.promise : loadB.promise;
    },
    async updateUser() {
      throw new Error('unexpected write');
    },
  };

  const controller = createRiderPrefsController({
    isLive: () => true,
    getAuthClient: () => client,
  });

  let emits = 0;
  controller.subscribe(() => {
    emits += 1;
  });

  // Already signed out -> no redundant emit
  controller.syncUser(null);
  assert.equal(emits, 0);

  // Start loading rider-a, then switch to rider-b before rider-a resolves
  const pA = controller.loadFor('rider-a');
  controller.syncUser('rider-b');

  // While rider-b is loading, view is empty and loading=true
  const duringSwitch = controller.getViewFor('rider-b');
  assert.equal(duringSwitch.loading, true);
  assert.equal(duringSwitch.loaded, false);
  assert.deepEqual(duringSwitch.prefs.garage.bikes, []);

  // Resolve stale rider-a load with private bike & digest enabled
  loadA.resolve({
    data: {
      session: {
        user: {
          id: 'rider-a',
          user_metadata: {
            [RIDER_PREFS_METADATA_KEY]: {
              version: 1,
              garage: {
                activeBikeId: 'bike-a',
                bikes: [{ id: 'bike-a', name: 'Ducati Multistrada', rangeKm: 320, terrain: ['paved'], skill: 'Advanced' }],
              },
              digest: { enabled: true, mutedRouteIds: ['r1'], readEventIds: [] },
            },
          },
        },
      },
    },
  });
  await pA;

  // Stale rider-a payload must NOT leak into rider-b
  assert.deepEqual(controller.getViewFor('rider-b').prefs.garage.bikes, []);
  assert.equal(controller.getViewFor('rider-b').prefs.digest.enabled, false);
  assert.equal(controller.getViewFor('rider-b').loading, true);

  // Resolve rider-b load
  loadB.resolve({
    data: {
      session: {
        user: {
          id: 'rider-b',
          user_metadata: {
            [RIDER_PREFS_METADATA_KEY]: {
              version: 1,
              garage: {
                activeBikeId: 'bike-b',
                bikes: [{ id: 'bike-b', name: 'CRF300L', rangeKm: 200, terrain: ['dirt'], skill: 'Intermediate' }],
              },
              digest: { enabled: false, mutedRouteIds: [], readEventIds: [] },
            },
          },
        },
      },
    },
  });
  await new Promise((r) => setTimeout(r, 0));

  const bView = controller.getViewFor('rider-b');
  assert.equal(bView.loading, false);
  assert.equal(bView.loaded, true);
  assert.equal(bView.prefs.garage.bikes[0]?.id, 'bike-b');

  // Sign out clears everything immediately
  controller.syncUser(null);
  const guestView = controller.getViewFor(null);
  assert.equal(guestView.loaded, true);
  assert.equal(guestView.loading, false);
  assert.deepEqual(guestView.prefs.garage.bikes, []);
  assert.equal(guestView.error, null);
});

test('riderPrefs controller: blocks live mutations before load and serializes concurrent writes', async () => {
  const initialLoad = createDeferred<{ data: { session: { user: { id: string; user_metadata: Record<string, unknown> } } | null } }>();
  const writeGates: Array<Deferred<{ data: { user: { id: string; user_metadata: Record<string, unknown> } | null }; error: null }>> = [];
  let meta: Record<string, unknown> = {};
  let updateCalls = 0;
  let loadedOnce = false;

  const client: RiderPrefsAuthClient = {
    getSession() {
      if (!loadedOnce) {
        loadedOnce = true;
        return initialLoad.promise;
      }
      return Promise.resolve({
        data: { session: { user: { id: 'rider-a', user_metadata: { ...meta } } } },
      });
    },
    updateUser(attrs) {
      updateCalls += 1;
      meta = { ...meta, ...attrs.data };
      const gate = createDeferred<{ data: { user: { id: string; user_metadata: Record<string, unknown> } | null }; error: null }>();
      writeGates.push(gate);
      return gate.promise;
    },
  };

  const controller = createRiderPrefsController({
    isLive: () => true,
    getAuthClient: () => client,
    nowIso: () => '2026-12-24T12:00:00.000Z',
  });

  // Load is still in flight -> mutations MUST fail closed with zero updateUser calls
  const loadPromise = controller.loadFor('rider-a');
  const premature = await controller.commitPrefs('rider-a', (prev) => ({
    ...prev,
    digest: { ...prev.digest, enabled: true },
  }));
  assert.equal(premature.ok, false);
  assert.equal(updateCalls, 0);

  // Wrong user ID mutation also fails closed
  const wrongUser = await controller.commitPrefs('rider-b', (prev) => ({
    ...prev,
    personalizationEnabled: false,
  }));
  assert.equal(wrongUser.ok, false);
  assert.equal(updateCalls, 0);

  // Complete initial load
  initialLoad.resolve({
    data: { session: { user: { id: 'rider-a', user_metadata: {} } } },
  });
  await loadPromise;

  // Fire two concurrent updates: add bike + enable digest
  const bike1: GarageBike = {
    id: 'b1',
    name: 'Tenere 700',
    rangeKm: 330,
    terrain: ['gravel', 'dirt'],
    skill: 'Intermediate',
  };
  const save1 = controller.commitPrefs('rider-a', (prev) => ({
    ...prev,
    garage: { bikes: [...prev.garage.bikes, bike1], activeBikeId: bike1.id },
  }));
  const save2 = controller.commitPrefs('rider-a', (prev) => ({
    ...prev,
    digest: { ...prev.digest, enabled: true },
  }));

  assert.equal(controller.getViewFor('rider-a').saving, true);

  // Wait for first write to hit updateUser, then resolve it
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(updateCalls, 1);
  writeGates[0].resolve({
    data: { user: { id: 'rider-a', user_metadata: { ...meta } } },
    error: null,
  });
  assert.equal((await save1).ok, true);

  // Wait for second queued write to hit updateUser; it MUST include bike1
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(updateCalls, 2);
  const savedAfterSecond = sanitizeRiderPrivatePrefs(meta[RIDER_PREFS_METADATA_KEY]);
  assert.equal(savedAfterSecond.garage.bikes[0]?.id, 'b1');
  assert.equal(savedAfterSecond.digest.enabled, true);

  writeGates[1].resolve({
    data: { user: { id: 'rider-a', user_metadata: { ...meta } } },
    error: null,
  });
  assert.equal((await save2).ok, true);

  const finalView = controller.getViewFor('rider-a');
  assert.equal(finalView.saving, false);
  assert.equal(finalView.prefs.garage.bikes.length, 1);
  assert.equal(finalView.prefs.digest.enabled, true);
});

test('riderPrefs controller: save supersedes stale reload and auth_mismatch wipes scope and queued writes', async () => {
  const updateGate = createDeferred<{ data: { user: { id: string; user_metadata: Record<string, unknown> } | null }; error: null }>();
  const staleReloadGate = createDeferred<{ data: { session: { user: { id: string; user_metadata: Record<string, unknown> } } | null } }>();
  let mode: 'normal' | 'reload_deferred' | 'switch_on_save' = 'normal';
  let updateCalls = 0;

  const client: RiderPrefsAuthClient = {
    getSession() {
      if (mode === 'reload_deferred') {
        mode = 'normal';
        return staleReloadGate.promise;
      }
      return Promise.resolve({
        data: { session: { user: { id: 'rider-a', user_metadata: {} } } },
      });
    },
    updateUser(attrs) {
      updateCalls += 1;
      if (mode === 'switch_on_save') {
        return Promise.resolve({
          data: { user: { id: 'rider-b', user_metadata: attrs.data } },
          error: null,
        });
      }
      return updateGate.promise;
    },
  };

  const controller = createRiderPrefsController({
    isLive: () => true,
    getAuthClient: () => client,
  });

  await controller.loadFor('rider-a');

  const bike: GarageBike = {
    id: 'b-keep',
    name: 'GS 1250',
    rangeKm: 400,
    terrain: ['mixed'],
    skill: 'Advanced',
  };
  const saveTask = controller.commitPrefs('rider-a', (prev) => ({
    ...prev,
    garage: { bikes: [bike], activeBikeId: bike.id },
  }));
  await new Promise((r) => setTimeout(r, 0));

  // Trigger a reload while save is in flight
  mode = 'reload_deferred';
  const reloadTask = controller.loadFor('rider-a');

  // Save commits first with bike
  updateGate.resolve({
    data: {
      user: {
        id: 'rider-a',
        user_metadata: {
          [RIDER_PREFS_METADATA_KEY]: {
            version: 1,
            garage: { bikes: [bike], activeBikeId: bike.id },
          },
        },
      },
    },
    error: null,
  });
  assert.equal((await saveTask).ok, true);

  // Stale reload finishes later with empty metadata -> must NOT overwrite committed bike
  staleReloadGate.resolve({
    data: { session: { user: { id: 'rider-a', user_metadata: {} } } },
  });
  await reloadTask;
  assert.equal(controller.getViewFor('rider-a').prefs.garage.bikes[0]?.id, 'b-keep');
  assert.equal(controller.getViewFor('rider-a').loading, false);

  // Mid-save auth_mismatch wipes prefs and aborts queued mutation behind it
  mode = 'switch_on_save';
  const callsBefore = updateCalls;
  const badSave1 = controller.commitPrefs('rider-a', (prev) => ({
    ...prev,
    digest: { ...prev.digest, enabled: true },
  }));
  const badSave2 = controller.commitPrefs('rider-a', (prev) => ({
    ...prev,
    personalizationEnabled: false,
  }));
  assert.equal((await badSave1).ok, false);
  assert.equal((await badSave2).ok, false);
  assert.equal(updateCalls - callsBefore, 1);
  const afterMismatch = controller.getViewFor('rider-a');
  assert.equal(afterMismatch.loaded, false);
  assert.deepEqual(afterMismatch.prefs.garage.bikes, []);
  assert.ok(afterMismatch.error);
});

test('riderPrefs controller: unavailable adapter clears prior scope and demo mode isolates accounts with stable defaults', async () => {
  let liveFlag = true;
  let adapter: RiderPrefsAuthClient | null = makeFakeAuthClient({
    sessionUserId: 'rider-a',
    metadata: {
      [RIDER_PREFS_METADATA_KEY]: {
        version: 1,
        garage: {
          activeBikeId: 'b1',
          bikes: [{ id: 'b1', name: 'KLR 650', rangeKm: 350, terrain: ['gravel'], skill: 'Beginner' }],
        },
      },
    },
  }).client;

  const controller = createRiderPrefsController({
    isLive: () => liveFlag,
    getAuthClient: () => adapter,
  });

  await controller.loadFor('rider-a');
  assert.equal(controller.getViewFor('rider-a').prefs.garage.bikes.length, 1);

  adapter = null;
  await controller.loadFor('rider-b');
  const unavailableView = controller.getViewFor('rider-b');
  assert.equal(unavailableView.loaded, false);
  assert.equal(unavailableView.loading, false);
  assert.deepEqual(unavailableView.prefs.garage.bikes, []);
  assert.ok(unavailableView.error);

  // Demo mode isolation & stable default reference
  liveFlag = false;
  const guestPrefs1 = controller.getViewFor(null).prefs;
  const guestPrefs2 = controller.getViewFor(null).prefs;
  assert.equal(guestPrefs1, guestPrefs2);

  await controller.commitPrefs('demo-a', (prev) => ({
    ...prev,
    digest: { ...prev.digest, enabled: true },
  }));
  assert.equal(controller.getViewFor('demo-a').prefs.digest.enabled, true);
  assert.equal(controller.getViewFor('demo-b').prefs.digest.enabled, false);
  assert.equal(controller.getViewFor(null).prefs.digest.enabled, false);
});

test('RM-105: return to Explore preserves physical limits after unit changes and keeps bounds private', () => {
  const prefs = { ...defaultExplorePrefs(), bounds: { south: 31, west: -112, north: 33, east: -110 } };
  assert.equal(buildLastExploreLink(prefs)?.href, '/search');
  const saved = { ...prefs, distanceUnit: 'mi' as const, maxRouteLength: '100', maxFromUser: '50' };
  const link = buildLastExploreLink(saved)!;
  const params = new URL(link.href, 'https://example.test').searchParams;
  assert.equal(params.has('bbox'), false);
  const next = resolveInitialExplorePrefs(params, saved, { distanceUnit: 'km' });
  assert.ok(Math.abs(Number(next.maxRouteLength) - 160.9344) < 0.01);
  assert.ok(Math.abs(Number(next.maxFromUser) - 80.4672) < 0.01);
  assert.deepEqual(next.bounds, prefs.bounds);
});
