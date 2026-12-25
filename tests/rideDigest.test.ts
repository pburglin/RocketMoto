import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIGEST_CONDITIONS_CHUNK_LIMIT,
  DIGEST_QUERY_CHUNK_SIZE,
  DIGEST_SAFE_CONDITION_COLUMNS,
  DIGEST_SAFE_TRACK_COLUMNS,
  MAX_TRACKED_DIGEST_ROUTES,
  filterUnsupersededDigestConditions,
  loadSavedRideDigestSources,
  normalizeTrackedRouteIds,
  sanitizePublicDigestConditionRow,
  sanitizePublicTrackEvidenceRow,
  type DigestQueryClient,
  type PublicDigestCondition,
} from '../src/lib/rideDigestBackend.ts';
import { buildSavedRideDigest } from '../src/lib/rideDigest.ts';
import type { RouteItem } from '../src/types.ts';

interface RecordedQuery {
  table: string;
  selectCols: string;
  inFilter: { column: string; values: string[] } | null;
  eqFilters: Array<{ column: string; value: string }>;
  gtFilters: Array<{ column: string; value: string }>;
  limit: number | null;
}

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
    createdAt: '2026-01-01T10:00:00Z',
    baseUpvotes: 1,
    baseDownvotes: 0,
    ...overrides,
  };
}

function makeFakeDigestClient(options: {
  sessionIds: Array<string | null>;
  sessionThrows?: boolean;
  respond?: (query: RecordedQuery) => { data: unknown; error: { message?: string; code?: string } | null };
  onQuery?: (query: RecordedQuery) => void;
}): { client: DigestQueryClient; queries: RecordedQuery[] } {
  const queries: RecordedQuery[] = [];
  let sessionIdx = 0;

  const client: DigestQueryClient = {
    auth: {
      async getSession() {
        if (options.sessionThrows) {
          throw new Error('session unavailable');
        }
        const id = options.sessionIds[Math.min(sessionIdx, options.sessionIds.length - 1)];
        sessionIdx += 1;
        return {
          data: {
            session: id ? { user: { id } } : null,
          },
        };
      },
    },
    from(table: string) {
      const rec: RecordedQuery = {
        table,
        selectCols: '',
        inFilter: null,
        eqFilters: [],
        gtFilters: [],
        limit: null,
      };
      const builder = {
        select(cols: string) {
          rec.selectCols = cols;
          return builder;
        },
        in(column: string, values: string[]) {
          rec.inFilter = { column, values };
          return builder;
        },
        eq(column: string, value: string) {
          rec.eqFilters.push({ column, value });
          return builder;
        },
        gt(column: string, value: string) {
          rec.gtFilters.push({ column, value });
          return builder;
        },
        order() {
          return builder;
        },
        limit(count: number) {
          rec.limit = count;
          return builder;
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?: ((value: { data: unknown; error: { message?: string; code?: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          queries.push(rec);
          options.onQuery?.(rec);
          const result = options.respond
            ? options.respond(rec)
            : { data: [], error: null };
          return Promise.resolve(result).then(onfulfilled, onrejected);
        },
      };
      return builder;
    },
  };

  return { client, queries };
}

test('RM-204 backend: uses bounded chunked queries, safe columns only, and active nonexpired filters', async () => {
  const manyIds = Array.from({ length: 235 }, (_, i) => `route-${i + 1}`);
  const norm = normalizeTrackedRouteIds([...manyIds, 'route-1', '  ']);
  assert.equal(norm.totalUnique, 235);
  assert.equal(norm.ids.length, MAX_TRACKED_DIGEST_ROUTES);
  assert.equal(norm.truncated, true);

  const nowMs = Date.parse('2026-12-24T12:00:00Z');
  const { client, queries } = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: () => ({ data: [], error: null }),
  });

  const res = await loadSavedRideDigestSources(client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: manyIds,
    nowMs,
  });

  assert.equal(res.conditionsStatus, 'ok');
  assert.equal(res.trackStatus, 'ok');
  assert.equal(res.trackedCountRequested, 235);
  assert.equal(res.trackedCountQueried, MAX_TRACKED_DIGEST_ROUTES);
  assert.equal(res.truncated, true);

  const condQueries = queries.filter((q) => q.table === 'route_conditions');
  const stageQueries = queries.filter((q) => q.table === 'route_stages');
  assert.equal(condQueries.length, MAX_TRACKED_DIGEST_ROUTES / DIGEST_QUERY_CHUNK_SIZE);
  assert.equal(stageQueries.length, MAX_TRACKED_DIGEST_ROUTES / DIGEST_QUERY_CHUNK_SIZE);

  // Never query private route_reports
  assert.equal(queries.filter((q) => q.table === 'route_reports').length, 0);

  for (const q of condQueries) {
    assert.equal(q.selectCols, DIGEST_SAFE_CONDITION_COLUMNS);
    assert.ok(!q.selectCols.includes('moderation_note'));
    assert.ok(!q.selectCols.includes('reviewed_by'));
    assert.ok(!q.selectCols.includes('reviewed_at'));
    assert.ok(!q.selectCols.includes('created_by'));
    assert.ok(!q.selectCols.includes('details'));
    assert.ok(!q.selectCols.includes('photo_urls'));
    assert.ok(!q.selectCols.includes('summary'));
    assert.equal(q.inFilter?.column, 'route_id');
    assert.ok((q.inFilter?.values.length ?? 999) <= DIGEST_QUERY_CHUNK_SIZE);
    assert.deepEqual(q.eqFilters, [{ column: 'status', value: 'active' }]);
    assert.deepEqual(q.gtFilters, [{ column: 'expires_at', value: new Date(nowMs).toISOString() }]);
    assert.equal(q.limit, DIGEST_CONDITIONS_CHUNK_LIMIT);
  }

  for (const q of stageQueries) {
    assert.equal(q.selectCols, DIGEST_SAFE_TRACK_COLUMNS);
    assert.ok(!q.selectCols.includes('preservedTrack'));
    assert.ok(!q.selectCols.includes('elevationProfile'));
    assert.equal(q.inFilter?.column, 'route_id');
    assert.equal(q.limit, DIGEST_QUERY_CHUNK_SIZE);
  }
});

test('RM-204 backend: drops pending, rejected, expired, resolved, untracked rows and strips sensitive fields', () => {
  const nowMs = Date.parse('2026-12-24T12:00:00Z');
  const tracked = new Set(['r1']);

  const valid = sanitizePublicDigestConditionRow(
    {
      id: 'c-ok',
      route_id: 'r1',
      source_type: 'official_restriction',
      category: 'closure',
      severity: 'closure',
      reported_at: '2026-12-24T10:00:00Z',
      expires_at: '2026-12-30T10:00:00Z',
      status: 'active',
      supersedes_id: null,
      moderation_note: 'INTERNAL_MOD_NOTE',
      details: 'FREE_TEXT_DETAILS',
      summary: 'USER_FREE_TEXT',
      created_by: 'user-secret',
      reviewed_by: 'admin-secret',
    },
    tracked,
    nowMs,
  );
  assert.ok(valid);
  const serialized = JSON.stringify(valid);
  assert.ok(!serialized.includes('INTERNAL_MOD_NOTE'));
  assert.ok(!serialized.includes('FREE_TEXT_DETAILS'));
  assert.ok(!serialized.includes('USER_FREE_TEXT'));
  assert.ok(!serialized.includes('user-secret'));
  assert.ok(!serialized.includes('admin-secret'));

  // Reject non-active statuses
  for (const badStatus of ['pending_review', 'rejected', 'expired', 'resolved', 'unknown']) {
    assert.equal(
      sanitizePublicDigestConditionRow(
        {
          id: `c-${badStatus}`,
          route_id: 'r1',
          source_type: 'community_observation',
          category: 'obstacle',
          severity: 'hazard',
          reported_at: '2026-12-24T10:00:00Z',
          expires_at: '2026-12-30T10:00:00Z',
          status: badStatus,
        },
        tracked,
        nowMs,
      ),
      null,
    );
  }

  // Reject expired row even if status says active
  assert.equal(
    sanitizePublicDigestConditionRow(
      {
        id: 'c-exp',
        route_id: 'r1',
        source_type: 'community_observation',
        category: 'washout',
        severity: 'caution',
        reported_at: '2026-12-10T10:00:00Z',
        expires_at: '2026-12-24T11:59:59Z',
        status: 'active',
      },
      tracked,
      nowMs,
    ),
    null,
  );

  // Reject untracked route
  assert.equal(
    sanitizePublicDigestConditionRow(
      {
        id: 'c-other',
        route_id: 'untracked',
        source_type: 'community_observation',
        category: 'washout',
        severity: 'caution',
        reported_at: '2026-12-24T10:00:00Z',
        expires_at: '2026-12-30T10:00:00Z',
        status: 'active',
      },
      tracked,
      nowMs,
    ),
    null,
  );

  // Superseding removes older condition
  const deduped = filterUnsupersededDigestConditions([
    valid!,
    {
      ...valid!,
      id: 'c-correction',
      severity: 'clear',
      category: 'clear',
      supersedesId: 'c-ok',
    },
  ]);
  assert.deepEqual(deduped.map((c) => c.id), ['c-correction']);
});

test('RM-204 backend: fails closed on account change before and during query', async () => {
  // Pre-query mismatch issues zero queries
  const pre = makeFakeDigestClient({
    sessionIds: ['rider-b'],
  });
  const preRes = await loadSavedRideDigestSources(pre.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
  });
  assert.equal(preRes.conditionsStatus, 'auth_mismatch');
  assert.equal(preRes.trackStatus, 'auth_mismatch');
  assert.equal(preRes.conditions.length, 0);
  assert.equal(preRes.trackEvidence.length, 0);
  assert.equal(pre.queries.length, 0);

  // Post-query account switch discards all returned rows
  const mid = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-b'],
    respond: (q) =>
      q.table === 'route_conditions'
        ? {
            data: [
              {
                id: 'c1',
                route_id: 'r1',
                source_type: 'official_restriction',
                category: 'closure',
                severity: 'closure',
                reported_at: '2026-12-24T10:00:00Z',
                expires_at: '2026-12-30T10:00:00Z',
                status: 'active',
              },
            ],
            error: null,
          }
        : {
            data: [
              {
                route_id: 'r1',
                trail_verified: 'true',
                verified_at: '2026-12-24T10:00:00Z',
              },
            ],
            error: null,
          },
  });
  const midRes = await loadSavedRideDigestSources(mid.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
    nowMs: Date.parse('2026-12-24T12:00:00Z'),
  });
  assert.equal(midRes.conditionsStatus, 'auth_mismatch');
  assert.equal(midRes.trackStatus, 'auth_mismatch');
  assert.equal(midRes.conditions.length, 0);
  assert.equal(midRes.trackEvidence.length, 0);

  // Session error also fails closed
  const errClient = makeFakeDigestClient({
    sessionIds: [],
    sessionThrows: true,
  });
  const errRes = await loadSavedRideDigestSources(errClient.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
  });
  assert.equal(errRes.conditionsStatus, 'auth_mismatch');
  assert.equal(errClient.queries.length, 0);
});

test('RM-204 backend: fails closed when route_conditions table is unavailable or errors', async () => {
  const missing = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) =>
      q.table === 'route_conditions'
        ? { data: null, error: { code: 'PGRST205', message: 'table not found' } }
        : {
            data: [
              {
                route_id: 'r1',
                imported_from_gpx: 'true',
                imported_at: '2026-12-24T11:00:00Z',
              },
            ],
            error: null,
          },
  });

  const missingRes = await loadSavedRideDigestSources(missing.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
  });
  assert.equal(missingRes.conditionsStatus, 'unavailable');
  assert.equal(missingRes.conditions.length, 0);
  assert.equal(missingRes.trackStatus, 'ok');
  assert.equal(missingRes.trackEvidence.length, 1);

  const failed = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) =>
      q.table === 'route_conditions'
        ? { data: null, error: { code: '500', message: 'raw db error detail' } }
        : { data: null, error: { code: '42P01', message: 'missing stage table' } },
  });
  const failedRes = await loadSavedRideDigestSources(failed.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
  });
  assert.equal(failedRes.conditionsStatus, 'error');
  assert.equal(failedRes.conditions.length, 0);
  assert.ok(!JSON.stringify(failedRes).includes('raw db error detail'));
  assert.equal(failedRes.trackStatus, 'unavailable');
  assert.equal(failedRes.trackEvidence.length, 0);
});

test('RM-204 evidence: generic saves and activityMap updated/save entries do not trigger track updates', () => {
  const route = makeRoute({
    id: 'r1',
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-12-20T15:00:00Z', // metadata-only save
  });

  // Only verified/GPX flags produce track evidence rows
  assert.deepEqual(
    sanitizePublicTrackEvidenceRow(
      {
        route_id: 'r1',
        trail_verified: 'false',
        verified_at: '2026-12-20T15:00:00Z',
        imported_from_gpx: 'false',
        imported_at: '2026-12-20T15:00:00Z',
      },
      new Set(['r1']),
    ),
    [],
  );

  // Generic updatedAt + activityMap 'updated' / 'save' emit ZERO events
  const savesOnly = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['r1'],
    queueRouteIds: [],
    conditions: [],
    trackEvidence: [],
    activityMap: {
      r1: { lastActivityAt: '2026-12-20T15:00:00Z', kind: 'updated' },
    },
    digestPrefs: { enabled: true, mutedRouteIds: [], readEventIds: [], lastCheckedAt: null },
  });
  assert.equal(savesOnly.events.length, 0);

  const bookmarkSaveOnly = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['r1'],
    queueRouteIds: [],
    conditions: [],
    trackEvidence: [],
    activityMap: {
      r1: { lastActivityAt: '2026-12-20T15:00:00Z', kind: 'save' },
    },
    digestPrefs: { enabled: true, mutedRouteIds: [], readEventIds: [], lastCheckedAt: null },
  });
  assert.equal(bookmarkSaveOnly.events.length, 0);

  // Verified track and GPX import evidence link to their exact detail sections
  const realEvidence = sanitizePublicTrackEvidenceRow(
    {
      route_id: 'r1',
      trail_verified: 'true',
      verified_at: '2026-12-21T10:00:00Z',
      imported_from_gpx: 'true',
      imported_at: '2026-12-22T10:00:00Z',
    },
    new Set(['r1']),
  );
  const digest = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['r1'],
    queueRouteIds: [],
    conditions: [],
    trackEvidence: realEvidence,
    activityMap: {
      r1: { lastActivityAt: '2026-12-23T10:00:00Z', kind: 'photo' },
    },
    digestPrefs: { enabled: true, mutedRouteIds: [], readEventIds: [], lastCheckedAt: null },
  });

  const hrefs = digest.events.map((e) => e.href).sort();
  assert.deepEqual(hrefs, ['/routes/r1#confidence', '/routes/r1#map', '/routes/r1#photos']);
});

test('RM-204 digest: canonicalizes timezone offsets for dedupe/read state, ignores blank IDs and non-active runtime status', () => {
  const route = makeRoute({
    id: 'r1',
    createdAt: '2026-01-01T00:00:00Z',
  });

  const digest = buildSavedRideDigest({
    routes: [route],
    favoriteIds: ['r1', '   ', ''],
    queueRouteIds: [''],
    conditions: [
      {
        id: 'c-bad',
        routeId: 'r1',
        sourceType: 'official_restriction',
        category: 'closure',
        severity: 'closure',
        reportedAt: '2026-12-24T10:00:00Z',
        expiresAt: '2026-12-30T10:00:00Z',
        supersedesId: null,
        // Runtime defense-in-depth if an unsanitized row slips through
        status: 'pending_review',
      } as unknown as PublicDigestCondition,
    ],
    trackEvidence: [
      { routeId: 'r1', kind: 'gpx_import', occurredAt: '2026-12-24T10:00:00-07:00' },
      { routeId: 'r1', kind: 'gpx_import', occurredAt: '2026-12-24T17:00:00Z' },
    ],
    activityMap: {
      r1: { lastActivityAt: '2026-12-24T23:30:00-07:00', kind: 'photo' },
    },
    digestPrefs: {
      enabled: true,
      mutedRouteIds: ['   '],
      readEventIds: ['track:r1:gpx_import:2026-12-24T17:00'],
      lastCheckedAt: null,
    },
    nowMs: Date.parse('2026-12-25T12:00:00Z'),
  });

  assert.equal(digest.trackedRouteCount, 1);
  assert.equal(digest.mutedCount, 0);
  assert.equal(digest.events.length, 2);
  assert.deepEqual(
    digest.events.map((e) => e.id).sort(),
    ['activity:r1:photo:2026-12-25', 'track:r1:gpx_import:2026-12-24T17:00'],
  );
  assert.equal(digest.unreadCount, 1);
});

test('RM-204 backend: fails closed when getSession returns an error', async () => {
  let queries = 0;
  const errClient: DigestQueryClient = {
    auth: {
      async getSession() {
        return {
          data: { session: { user: { id: 'rider-a' } } },
          error: { message: 'session invalid' },
        };
      },
    },
    from() {
      queries += 1;
      throw new Error('should not query');
    },
  };

  const res = await loadSavedRideDigestSources(errClient, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
  });
  assert.equal(res.conditionsStatus, 'auth_mismatch');
  assert.equal(res.trackStatus, 'auth_mismatch');
  assert.equal(res.conditions.length, 0);
  assert.equal(res.trackEvidence.length, 0);
  assert.equal(queries, 0);
});
