import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEADERBOARD_PAGE_SIZE,
  paginateRows,
  rankContributorRoutes,
  rankTopContributors,
  rankTopRoutes,
} from '../src/lib/leaderboards.ts';
import type { ComputedRouteStats, RiderProfile, RouteItem } from '../src/types.ts';

function makeUser(id: string, displayName: string): RiderProfile {
  return {
    id,
    username: id,
    displayName,
    homeBase: 'Phoenix, AZ',
    homeCoords: null,
    bike: '',
    bio: '',
    avatarInitials: displayName.slice(0, 2).toUpperCase(),
    accentColor: '#df3d1c',
    distanceUnit: 'mi',
    theme: 'dark',
    useCurrentLocation: true,
    autoRoadRouting: false,
    createdAt: '2025-01-01T00:00:00Z',
  };
}

function makeRoute(id: string, title: string, createdBy: string): RouteItem {
  const pt = { lat: 33.4484, lng: -112.074 };
  return {
    id,
    stageNumber: '01',
    title,
    shortTitle: title,
    subtitle: '',
    region: '',
    description: '',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 0,
    peakElevationFt: 0,
    distanceKm: 20,
    durationMinutes: 30,
    waypoints: [pt, pt],
    startPoint: pt,
    endPoint: pt,
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: ['scenic'],
    createdBy,
    createdAt: '2025-01-01T00:00:00Z',
    baseUpvotes: 0,
    baseDownvotes: 0,
  };
}

function makeStats(score: number, upvotes = Math.max(0, score)): ComputedRouteStats {
  return {
    upvotes,
    downvotes: Math.max(0, upvotes - score),
    score,
    userVote: 0,
    bookmarkCount: 0,
    isBookmarked: false,
    completionCount: 0,
    isCompleted: false,
    distanceFromUserKm: null,
  };
}

test('paginateRows starts at 10, reveals next 10 independently, and hides at end', () => {
  assert.equal(LEADERBOARD_PAGE_SIZE, 10);
  const rows = Array.from({ length: 23 }, (_, i) => i + 1);

  const page1 = paginateRows(rows, 10);
  assert.equal(page1.items.length, 10);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.remaining, 13);

  const page2 = paginateRows(rows, 20);
  assert.equal(page2.items.length, 20);
  assert.equal(page2.hasMore, true);
  assert.equal(page2.remaining, 3);

  const page3 = paginateRows(rows, 30);
  assert.equal(page3.items.length, 23);
  assert.equal(page3.hasMore, false);
  assert.equal(page3.remaining, 0);

  const exact = paginateRows(rows.slice(0, 10), 10);
  assert.equal(exact.hasMore, false);
  assert.equal(exact.remaining, 0);
});

test('rankTopRoutes sorts by score desc with deterministic tie-breakers', () => {
  const routes = [
    makeRoute('r-b', 'Beta Loop', 'u1'),
    makeRoute('r-a2', 'Alpha Loop', 'u1'),
    makeRoute('r-a1', 'Alpha Loop', 'u1'),
    makeRoute('r-top', 'Top Run', 'u1'),
    makeRoute('r-up', 'High Upvotes Tie', 'u1'),
  ];
  const statsById: Record<string, ComputedRouteStats> = {
    'r-b': makeStats(5, 5),
    'r-a2': makeStats(5, 5),
    'r-a1': makeStats(5, 5),
    'r-top': makeStats(12, 12),
    'r-up': makeStats(5, 9),
  };

  const ranked = rankTopRoutes(routes, (r) => statsById[r.id]);
  assert.deepEqual(
    ranked.map((r) => r.route.id),
    ['r-top', 'r-up', 'r-a1', 'r-a2', 'r-b'],
  );
});

test('rankContributorRoutes filters strictly by user ID and ranks by votes with deterministic ties', () => {
  const routes = [
    makeRoute('c2', 'Cedar', 'u-1'),
    makeRoute('c1', 'Aspen', 'u-1'),
    makeRoute('c1b', 'Aspen', 'u-1'),
    makeRoute('c-best', 'Summit', 'u-1'),
    makeRoute('other', 'Other User Route', 'u-2'),
  ];
  const statsById: Record<string, ComputedRouteStats> = {
    c2: makeStats(3, 3),
    c1: makeStats(3, 3),
    c1b: makeStats(3, 3),
    'c-best': makeStats(8, 10),
    other: makeStats(99, 99),
  };

  const ranked = rankContributorRoutes(routes, 'u-1', (r) => statsById[r.id]);
  assert.deepEqual(
    ranked.map((r) => r.route.id),
    ['c-best', 'c1', 'c1b', 'c2'],
  );
});

test('rankTopContributors sorts by routes, completions, notes, displayName, and id', () => {
  const users = [
    makeUser('u-2', 'Zed'),
    makeUser('u-1', 'Amy'),
    makeUser('u-3', 'Amy'),
  ];
  const routes = [
    makeRoute('r1', 'One', 'u-2'),
    makeRoute('r2', 'Two', 'u-1'),
    makeRoute('r3', 'Three', 'u-3'),
  ];
  const ranked = rankTopContributors(users, routes, [], []);
  assert.deepEqual(
    ranked.map((r) => r.user.id),
    ['u-1', 'u-3', 'u-2'],
  );
});
