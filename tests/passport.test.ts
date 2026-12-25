import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyUndoCompletion,
  buildPassportSummary,
  canUndoCompletion,
  filterPublicApprovedCheckins,
  formatPublicConditionPayload,
  validatePassportCheckinInput,
  type PassportCheckin,
} from '../src/lib/passport.ts';
import type { RouteCompletion, RouteItem } from '../src/types.ts';

function makeRoute(overrides: Partial<RouteItem> & { id: string; title: string }): RouteItem {
  const pt = { lat: 34.2, lng: -112.7 };
  return {
    stageNumber: '01',
    shortTitle: overrides.title,
    subtitle: '',
    region: 'Yavapai',
    description: '',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 2600,
    peakElevationFt: 6000,
    distanceKm: 100,
    durationMinutes: 90,
    waypoints: [pt, { lat: 34.5, lng: -112.4 }],
    startPoint: pt,
    endPoint: { lat: 34.5, lng: -112.4 },
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: ['scenic'],
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00Z',
    baseUpvotes: 0,
    baseDownvotes: 0,
    ...overrides,
  };
}

function makeCheckin(overrides: Partial<PassportCheckin> & { id: string; userId: string; routeId: string }): PassportCheckin {
  return {
    completionId: null,
    accuracyRating: 5,
    perceivedDifficulty: 'Moderate',
    conditionsSummary: 'Clean pavement',
    conditionsTags: ['dry'],
    photoUrl: null,
    visibility: 'private',
    moderationStatus: 'not_submitted',
    pendingSubmissionId: null,
    createdAt: '2026-06-01T12:00:00Z',
    updatedAt: '2026-06-01T12:00:00Z',
    ...overrides,
  };
}

test('buildPassportSummary enforces strict two-account isolation and computes totals/regions/achievements', () => {
  const r1 = makeRoute({ id: 'r1', title: 'Yarnell', region: 'Yavapai', surface: 'paved', distanceKm: 90, elevationGainFt: 2200 });
  const r2 = makeRoute({ id: 'r2', title: 'Seven Springs', region: 'Maricopa', surface: 'gravel', distanceKm: 80, elevationGainFt: 3000 });
  const r3 = makeRoute({ id: 'r3', title: 'Mt. Lemmon', region: 'Pima', surface: 'paved', distanceKm: 70, elevationGainFt: 5100 });

  const completions: RouteCompletion[] = [
    { id: 'c1', routeId: 'r1', userId: 'rider-a', completedAt: '2026-05-01T00:00:00Z' },
    { id: 'c2', routeId: 'r2', userId: 'rider-a', completedAt: '2026-05-02T00:00:00Z' },
    { id: 'c3', routeId: 'r3', userId: 'rider-a', completedAt: '2026-05-03T00:00:00Z' },
    // Rider B completion MUST NOT leak into Rider A
    { id: 'c4', routeId: 'r3', userId: 'rider-b', completedAt: '2026-05-04T00:00:00Z', note: 'Rider B private' },
  ];

  const checkins: PassportCheckin[] = [
    makeCheckin({ id: 'chk-a', userId: 'rider-a', routeId: 'r2', completionId: 'c2', conditionsSummary: 'Loose gravel' }),
    makeCheckin({ id: 'chk-b', userId: 'rider-b', routeId: 'r3', completionId: 'c4', conditionsSummary: 'SECRET-RIDER-B' }),
  ];

  const summaryA = buildPassportSummary('rider-a', completions, [r1, r2, r3], checkins);
  assert.equal(summaryA.totalRides, 3);
  assert.equal(summaryA.totalDistanceKm, 240);
  assert.equal(summaryA.totalElevationGainFt, 10300);
  assert.equal(summaryA.regions.length, 3);
  assert.equal(summaryA.mapTracks.length, 3);
  assert.equal(summaryA.checkinCount, 1);
  assert.ok(!JSON.stringify(summaryA).includes('SECRET-RIDER-B'));

  const earnedIds = summaryA.achievements.filter((a) => a.earned).map((a) => a.id);
  assert.ok(earnedIds.includes('first-stamp'));
  assert.ok(earnedIds.includes('hundred-club'));
  assert.ok(earnedIds.includes('regional-explorer'));
  assert.ok(earnedIds.includes('mixed-terrain'));
  assert.ok(earnedIds.includes('high-country'));
  assert.ok(earnedIds.includes('trail-scout'));
  assert.ok(!earnedIds.includes('ten-stamps'));

  // Signed-out guest gets empty summary
  const guestSummary = buildPassportSummary(null, completions, [r1, r2, r3], checkins);
  assert.equal(guestSummary.totalRides, 0);
  assert.equal(guestSummary.history.length, 0);
});

test('validatePassportCheckinInput rejects unsafe photo URLs, out-of-range ratings, and empty entries', () => {
  const empty = validatePassportCheckinInput({
    accuracyRating: null,
    perceivedDifficulty: null,
    conditionsSummary: '   ',
    conditionsTags: [],
    photoUrl: null,
    visibility: 'private',
  });
  assert.equal(empty.ok, false);

  const badUrl = validatePassportCheckinInput({
    accuracyRating: 4,
    perceivedDifficulty: null,
    conditionsSummary: '',
    conditionsTags: [],
    photoUrl: 'javascript:alert(1)',
    visibility: 'private',
  });
  assert.equal(badUrl.ok, false);

  const blobUrl = validatePassportCheckinInput({
    accuracyRating: 4,
    perceivedDifficulty: null,
    conditionsSummary: '',
    conditionsTags: [],
    photoUrl: 'blob:https://rocketmoto.us/abc',
    visibility: 'private',
  });
  assert.equal(blobUrl.ok, false);

  const valid = validatePassportCheckinInput({
    accuracyRating: 4,
    perceivedDifficulty: 'Technical',
    conditionsSummary: 'Washout after mile 6',
    conditionsTags: ['washout', 'gravel_loose'],
    photoUrl: 'https://example.com/road.jpg',
    visibility: 'public',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.visibility, 'public');
    assert.deepEqual(valid.value.conditionsTags, ['washout', 'gravel_loose']);
  }
});

test('filterPublicApprovedCheckins never leaks private, pending, or rejected check-ins', () => {
  const list: PassportCheckin[] = [
    makeCheckin({ id: '1', userId: 'u1', routeId: 'r1', visibility: 'private', moderationStatus: 'not_submitted' }),
    makeCheckin({ id: '2', userId: 'u1', routeId: 'r1', visibility: 'public', moderationStatus: 'pending' }),
    makeCheckin({ id: '3', userId: 'u1', routeId: 'r1', visibility: 'public', moderationStatus: 'rejected' }),
    makeCheckin({ id: '4', userId: 'u1', routeId: 'r1', visibility: 'public', moderationStatus: 'approved' }),
  ];
  const visible = filterPublicApprovedCheckins(list);
  assert.deepEqual(visible.map((c) => c.id), ['4']);

  const payload = formatPublicConditionPayload(list[3]);
  assert.ok(payload.content.includes('Track accuracy: 5/5'));
  assert.ok(payload.content.includes('Difficulty: Moderate'));
  assert.ok(payload.content.includes('Dry'));
});

test('applyUndoCompletion enforces ownership and captures removable state cleanly', () => {
  const completions: RouteCompletion[] = [
    { id: 'c1', routeId: 'r1', userId: 'rider-a', completedAt: '2026-05-01T00:00:00Z' },
    { id: 'c2', routeId: 'r2', userId: 'rider-b', completedAt: '2026-05-02T00:00:00Z' },
  ];
  const checkins: PassportCheckin[] = [
    makeCheckin({ id: 'chk1', userId: 'rider-a', routeId: 'r1', completionId: 'c1' }),
    makeCheckin({ id: 'chk2', userId: 'rider-b', routeId: 'r2', completionId: 'c2' }),
  ];

  assert.equal(canUndoCompletion(completions[0], 'rider-a'), true);
  assert.equal(canUndoCompletion(completions[1], 'rider-a'), false);

  // Cross-account undo attempt is rejected
  const blocked = applyUndoCompletion(completions, checkins, 'c2', 'rider-a');
  assert.equal(blocked.removedCompletion, null);
  assert.equal(blocked.nextCompletions.length, 2);

  // Owner undo removes completion + linked check-in
  const ok = applyUndoCompletion(completions, checkins, 'c1', 'rider-a');
  assert.equal(ok.removedCompletion?.id, 'c1');
  assert.deepEqual(ok.nextCompletions.map((c) => c.id), ['c2']);
  assert.deepEqual(ok.nextCheckins.map((c) => c.id), ['chk2']);
  assert.equal(ok.removedCheckins.length, 1);
});
