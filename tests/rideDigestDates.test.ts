import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadSavedRideDigestSources,
  sanitizePublicTrackEvidenceRow,
  type DigestQueryClient,
} from '../src/lib/rideDigestBackend.ts';
import { buildSavedRideDigest } from '../src/lib/rideDigest.ts';
import type { RouteItem } from '../src/types.ts';

const FIXED_NOW_MS = Date.parse('2026-12-25T12:00:00Z');

function makeRoute(overrides: Partial<RouteItem> & { id: string }): RouteItem {
  return {
    stageNumber: '01',
    title: `Route ${overrides.id}`,
    shortTitle: `Short ${overrides.id}`,
    subtitle: 'Test route',
    region: 'Arizona',
    description: 'Description',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 1000,
    peakElevationFt: 3000,
    distanceKm: 40,
    durationMinutes: 50,
    waypoints: [
      { lat: 33.5, lng: -112.1 },
      { lat: 33.8, lng: -112.3 },
    ],
    startPoint: { lat: 33.5, lng: -112.1 },
    endPoint: { lat: 33.8, lng: -112.3 },
    heroImage: '/yarnell.webp',
    heroObjectPosition: '50% 50%',
    tags: ['scenic'],
    createdBy: 'rider-1',
    createdAt: '2024-01-01T00:00:00Z',
    baseUpvotes: 1,
    baseDownvotes: 0,
    ...overrides,
  };
}

function makeFakeStageClient(rows: unknown[]): DigestQueryClient {
  return {
    auth: {
      async getSession() {
        return { data: { session: { user: { id: 'rider-a' } } } };
      },
    },
    from(table: string) {
      const builder = {
        select() {
          return builder;
        },
        in() {
          return builder;
        },
        eq() {
          return builder;
        },
        gt() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?: ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          const data = table === 'route_stages' ? rows : [];
          return Promise.resolve({ data, error: null }).then(onfulfilled, onrejected);
        },
      };
      return builder;
    },
  };
}

const INVALID_DATES = [
  '2026-12-25T12:00:01Z', // 1s in the future
  '2027-01-15T00:00:00Z', // far future
  '2026-12-25T06:00:00-07:00', // timezone offset resolves to 13:00Z (future)
  '2025-02-29T10:00:00Z', // non-leap-year rollover
  '2026-02-29T00:00:00Z', // non-leap-year rollover
  '2025-04-31T10:00:00Z', // 30-day month rollover
  '2025-06-31', // date-only rollover
  '2026-12-20T25:00:00Z', // invalid hour
  '2026-12-20T12:60:00Z', // invalid minute
  'not-a-date', // malformed
];

test('RM-108/204 backend: accepts valid past verification/import dates including leap day and rejects future/rollover dates', () => {
  const tracked = new Set(['r1']);

  const valid = sanitizePublicTrackEvidenceRow(
    {
      route_id: 'r1',
      trail_verified: 'true',
      verified_at: '2026-12-21T10:00:00Z',
      imported_from_gpx: 'true',
      imported_at: '2026-12-22T10:00:00Z',
    },
    tracked,
    FIXED_NOW_MS,
  );
  assert.deepEqual(valid, [
    { routeId: 'r1', kind: 'verified_track', occurredAt: '2026-12-21T10:00:00.000Z' },
    { routeId: 'r1', kind: 'gpx_import', occurredAt: '2026-12-22T10:00:00.000Z' },
  ]);

  const leapAndOffset = sanitizePublicTrackEvidenceRow(
    {
      route_id: 'r1',
      trail_verified: true,
      verified_at: '2024-02-29T10:00:00Z',
      imported_from_gpx: true,
      imported_at: '2026-12-24T10:00:00-07:00',
    },
    tracked,
    FIXED_NOW_MS,
  );
  assert.deepEqual(leapAndOffset, [
    { routeId: 'r1', kind: 'verified_track', occurredAt: '2024-02-29T10:00:00.000Z' },
    { routeId: 'r1', kind: 'gpx_import', occurredAt: '2026-12-24T17:00:00.000Z' },
  ]);

  const atNow = sanitizePublicTrackEvidenceRow(
    {
      route_id: 'r1',
      trail_verified: 'true',
      verified_at: '2026-12-25T12:00:00Z',
      imported_from_gpx: 'true',
      imported_at: '2026-12-25T12:00:00Z',
    },
    tracked,
    FIXED_NOW_MS,
  );
  assert.equal(atNow.length, 2);

  for (const badDate of INVALID_DATES) {
    assert.deepEqual(
      sanitizePublicTrackEvidenceRow(
        {
          route_id: 'r1',
          trail_verified: 'true',
          verified_at: badDate,
          imported_from_gpx: 'true',
          imported_at: badDate,
        },
        tracked,
        FIXED_NOW_MS,
      ),
      [],
      `Expected backend sanitizer to reject ${badDate}`,
    );
  }

  // Bad verified_at does not suppress a valid sibling imported_at
  const mixed = sanitizePublicTrackEvidenceRow(
    {
      route_id: 'r1',
      trail_verified: 'true',
      verified_at: '2027-03-01T00:00:00Z',
      imported_from_gpx: 'true',
      imported_at: '2026-12-22T10:00:00Z',
    },
    tracked,
    FIXED_NOW_MS,
  );
  assert.deepEqual(mixed, [
    { routeId: 'r1', kind: 'gpx_import', occurredAt: '2026-12-22T10:00:00.000Z' },
  ]);
});

test('RM-108/204 backend loader: applies nowMs when loading track evidence from route_stages', async () => {
  const client = makeFakeStageClient([
    {
      route_id: 'r1',
      trail_verified: 'true',
      verified_at: '2026-12-26T00:00:00Z', // future relative to FIXED_NOW_MS
      imported_from_gpx: 'true',
      imported_at: '2025-02-29T12:00:00Z', // rolled calendar date
    },
    {
      route_id: 'r2',
      trail_verified: 'true',
      verified_at: '2026-12-21T10:00:00Z',
      imported_from_gpx: 'true',
      imported_at: '2026-12-22T10:00:00Z',
    },
  ]);

  const res = await loadSavedRideDigestSources(client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1', 'r2'],
    nowMs: FIXED_NOW_MS,
  });

  assert.equal(res.trackStatus, 'ok');
  assert.deepEqual(res.trackEvidence, [
    { routeId: 'r2', kind: 'verified_track', occurredAt: '2026-12-21T10:00:00.000Z' },
    { routeId: 'r2', kind: 'gpx_import', occurredAt: '2026-12-22T10:00:00.000Z' },
  ]);
});

test('RM-108/204 direct digest: rejects future/rollover dates, retains valid dates, and uses geometry-neutral verification wording', () => {
  const route = makeRoute({ id: 'r1' });
  const digestPrefs = {
    enabled: true,
    mutedRouteIds: [],
    readEventIds: [],
    lastCheckedAt: null,
  };

  const invalidEvents = INVALID_DATES.flatMap((badDate) => [
    { routeId: 'r1', kind: 'verified_track' as const, occurredAt: badDate },
    { routeId: 'r1', kind: 'gpx_import' as const, occurredAt: badDate },
  ]);

  const rejected = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['r1'],
    queueRouteIds: [],
    conditions: [],
    trackEvidence: invalidEvents,
    activityMap: {},
    digestPrefs,
    nowMs: FIXED_NOW_MS,
  });
  assert.equal(rejected.events.length, 0);

  const accepted = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['r1'],
    queueRouteIds: [],
    conditions: [],
    trackEvidence: [
      { routeId: 'r1', kind: 'verified_track', occurredAt: '2026-12-21T10:00:00Z' },
      { routeId: 'r1', kind: 'gpx_import', occurredAt: '2026-12-24T10:00:00-07:00' },
      { routeId: 'r1', kind: 'verified_track', occurredAt: '2026-12-25T12:00:00Z' },
    ],
    activityMap: {},
    digestPrefs,
    nowMs: FIXED_NOW_MS,
  });

  assert.equal(accepted.events.length, 3);
  const verifiedEvt = accepted.events.find((e) => e.id === 'track:r1:verified_track:2026-12-21T10:00:00.000Z');
  assert.ok(verifiedEvt);
  assert.equal(verifiedEvt.href, '/routes/r1#confidence');
  assert.match(verifiedEvt.title, /Verification timestamp updated/i);
  assert.match(verifiedEvt.summary, /verification timestamp was recorded/i);
  assert.match(verifiedEvt.summary, /confirm track geometry/i);
  assert.doesNotMatch(verifiedEvt.title, /verified track/i);
  assert.doesNotMatch(verifiedEvt.summary, /verified track/i);

  const gpxEvt = accepted.events.find((e) => e.id === 'track:r1:gpx_import:2026-12-24T17:00:00.000Z');
  assert.ok(gpxEvt);
  assert.equal(gpxEvt.href, '/routes/r1#map');
});
