import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIGEST_CONDITIONS_CHUNK_LIMIT,
  DIGEST_QUERY_CHUNK_SIZE,
  DIGEST_SAFE_CONDITION_COLUMNS,
  DIGEST_SAFE_TRACK_COLUMNS,
  MAX_TRACKED_DIGEST_ROUTES,
  PUBLIC_SUPERSESSION_STATUSES,
  filterUnsupersededDigestConditions,
  loadSavedRideDigestSources,
  normalizeTrackedRouteIds,
  sanitizePublicDigestConditionRow,
  sanitizePublicDigestSupersessionRow,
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
  inFilters: Array<{ column: string; values: string[] }>;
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
        inFilters: [],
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
          rec.inFilters.push({ column, values });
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

  // Superseding removes older condition when correction is strictly newer
  const deduped = filterUnsupersededDigestConditions(
    [
      valid!,
      {
        ...valid!,
        id: 'c-correction',
        severity: 'clear',
        category: 'clear',
        reportedAt: '2026-12-24T11:00:00Z',
        supersedesId: 'c-ok',
      },
    ],
    { nowMs },
  );
  assert.deepEqual(deduped.map((c) => c.id), ['c-correction']);

  // Reject future reportedAt in sanitizer
  assert.equal(
    sanitizePublicDigestConditionRow(
      {
        id: 'c-future',
        route_id: 'r1',
        source_type: 'official_restriction',
        category: 'closure',
        severity: 'closure',
        reported_at: '2026-12-24T12:00:01Z',
        expires_at: '2026-12-30T10:00:00Z',
        status: 'active',
      },
      tracked,
      nowMs,
    ),
    null,
  );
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
    ['activity:r1:photo:2026-12-25T06:30:00.000Z', 'track:r1:gpx_import:2026-12-24T17:00:00.000Z'],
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

test('RM-204 backend: secondary supersession query suppresses older active closure when correction is resolved or expired', async () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const activeClosure = {
    id: 'c-old-closure',
    route_id: 'r1',
    source_type: 'official_restriction',
    category: 'closure',
    severity: 'closure',
    reported_at: '2026-12-24T10:00:00Z',
    expires_at: '2026-12-30T10:00:00Z',
    status: 'active',
    supersedes_id: null,
  };
  const activeCommunity = {
    id: 'c-old-comm',
    route_id: 'r2',
    source_type: 'community_observation',
    category: 'obstacle',
    severity: 'hazard',
    reported_at: '2026-12-24T10:00:00Z',
    expires_at: '2026-12-30T10:00:00Z',
    status: 'active',
    supersedes_id: null,
  };

  const { client, queries } = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) => {
      if (q.table === 'route_stages') return { data: [], error: null };
      const isSecondary = q.inFilters.some((f) => f.column === 'supersedes_id');
      if (!isSecondary) {
        return { data: [activeClosure, activeCommunity], error: null };
      }
      return {
        data: [
          {
            id: 'c-fix-official',
            route_id: 'r1',
            source_type: 'official_restriction',
            category: 'clear',
            severity: 'clear',
            reported_at: '2026-12-24T12:00:00Z',
            expires_at: '2026-12-24T18:00:00Z',
            status: 'resolved',
            supersedes_id: 'c-old-closure',
          },
          {
            id: 'c-fix-comm-expired',
            route_id: 'r2',
            source_type: 'community_observation',
            category: 'clear',
            severity: 'clear',
            reported_at: '2026-12-24T13:00:00Z',
            expires_at: '2026-12-24T20:00:00Z',
            status: 'expired',
            supersedes_id: 'c-old-comm',
          },
        ],
        error: null,
      };
    },
  });

  const res = await loadSavedRideDigestSources(client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1', 'r2'],
    nowMs,
  });

  assert.equal(res.conditionsStatus, 'ok');
  assert.deepEqual(res.conditions, []);

  const secondaryQueries = queries.filter(
    (q) => q.table === 'route_conditions' && q.inFilters.some((f) => f.column === 'supersedes_id'),
  );
  assert.equal(secondaryQueries.length, 1);
  assert.equal(secondaryQueries[0].selectCols, DIGEST_SAFE_CONDITION_COLUMNS);
  assert.deepEqual(secondaryQueries[0].inFilters, [
    { column: 'supersedes_id', values: ['c-old-closure', 'c-old-comm'] },
    { column: 'status', values: [...PUBLIC_SUPERSESSION_STATUSES] },
  ]);
  assert.equal(secondaryQueries[0].limit, DIGEST_CONDITIONS_CHUNK_LIMIT);
});

test('RM-204 backend: secondary supersession respects same route, newer timestamp, no future reportedAt, official authority, and ignores pending/rejected', async () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const activeOfficial = {
    id: 'c-official',
    route_id: 'r1',
    source_type: 'official_restriction',
    category: 'closure',
    severity: 'closure',
    reported_at: '2026-12-24T10:00:00Z',
    expires_at: '2026-12-30T10:00:00Z',
    status: 'active',
    supersedes_id: null,
  };

  const { client } = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) => {
      if (q.table === 'route_stages') return { data: [], error: null };
      const isSecondary = q.inFilters.some((f) => f.column === 'supersedes_id');
      if (!isSecondary) {
        return { data: [activeOfficial], error: null };
      }
      return {
        data: [
          // Cross-route must NOT suppress
          {
            ...activeOfficial,
            id: 'c-cross-route',
            route_id: 'r2',
            reported_at: '2026-12-24T12:00:00Z',
            status: 'resolved',
            supersedes_id: 'c-official',
          },
          // Older timestamp must NOT suppress
          {
            ...activeOfficial,
            id: 'c-older',
            reported_at: '2026-12-24T09:00:00Z',
            status: 'resolved',
            supersedes_id: 'c-official',
          },
          // Same timestamp must NOT suppress
          {
            ...activeOfficial,
            id: 'c-same-time',
            reported_at: '2026-12-24T10:00:00Z',
            status: 'resolved',
            supersedes_id: 'c-official',
          },
          // Future reportedAt must NOT suppress
          {
            ...activeOfficial,
            id: 'c-future',
            reported_at: '2026-12-26T10:00:00Z',
            status: 'resolved',
            supersedes_id: 'c-official',
          },
          // Community must NOT suppress official
          {
            ...activeOfficial,
            id: 'c-community',
            source_type: 'community_observation',
            reported_at: '2026-12-24T12:00:00Z',
            status: 'resolved',
            supersedes_id: 'c-official',
          },
          // Pending/rejected must NOT suppress
          {
            ...activeOfficial,
            id: 'c-pending',
            reported_at: '2026-12-24T12:00:00Z',
            status: 'pending_review',
            supersedes_id: 'c-official',
          },
          {
            ...activeOfficial,
            id: 'c-rejected',
            reported_at: '2026-12-24T12:00:00Z',
            status: 'rejected',
            supersedes_id: 'c-official',
          },
        ],
        error: null,
      };
    },
  });

  const res = await loadSavedRideDigestSources(client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1', 'r2'],
    nowMs,
  });

  assert.equal(res.conditionsStatus, 'ok');
  assert.deepEqual(res.conditions.map((c) => c.id), ['c-official']);

  // Direct sanitizer checks
  assert.equal(
    sanitizePublicDigestSupersessionRow(
      {
        id: 'c-self',
        route_id: 'r1',
        source_type: 'official_restriction',
        reported_at: '2026-12-24T12:00:00Z',
        expires_at: '2026-12-25T10:00:00Z',
        status: 'resolved',
        supersedes_id: 'c-self',
      },
      new Set(['r1']),
      new Set(['c-self']),
      nowMs,
    ),
    null,
  );
});

test('RM-204 backend: secondary supersession query fails closed when truncated, errored, or session changes', async () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const activeClosure = {
    id: 'c-old-closure',
    route_id: 'r1',
    source_type: 'official_restriction',
    category: 'closure',
    severity: 'closure',
    reported_at: '2026-12-24T10:00:00Z',
    expires_at: '2026-12-30T10:00:00Z',
    status: 'active',
    supersedes_id: null,
  };

  // Truncated secondary result fails closed
  const truncated = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) => {
      if (q.table === 'route_stages') return { data: [], error: null };
      if (!q.inFilters.some((f) => f.column === 'supersedes_id')) {
        return { data: [activeClosure], error: null };
      }
      return {
        data: Array.from({ length: DIGEST_CONDITIONS_CHUNK_LIMIT }, (_, i) => ({
          id: `c-sup-${i}`,
          route_id: 'r1',
          source_type: 'community_observation',
          reported_at: '2026-12-24T11:00:00Z',
          expires_at: '2026-12-24T15:00:00Z',
          status: 'resolved',
          supersedes_id: 'c-old-closure',
        })),
        error: null,
      };
    },
  });
  const truncRes = await loadSavedRideDigestSources(truncated.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
    nowMs,
  });
  assert.equal(truncRes.conditionsStatus, 'error');
  assert.deepEqual(truncRes.conditions, []);

  // Failed secondary result fails closed
  const failed = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) => {
      if (q.table === 'route_stages') return { data: [], error: null };
      if (!q.inFilters.some((f) => f.column === 'supersedes_id')) {
        return { data: [activeClosure], error: null };
      }
      return { data: null, error: { code: '500', message: 'secret secondary failure' } };
    },
  });
  const failRes = await loadSavedRideDigestSources(failed.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
    nowMs,
  });
  assert.equal(failRes.conditionsStatus, 'error');
  assert.deepEqual(failRes.conditions, []);
  assert.ok(!JSON.stringify(failRes).includes('secret secondary failure'));

  // Session switch before post-check discards everything
  const switched = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-b'],
    respond: (q) => {
      if (q.table === 'route_stages') return { data: [], error: null };
      if (!q.inFilters.some((f) => f.column === 'supersedes_id')) {
        return { data: [activeClosure], error: null };
      }
      return { data: [], error: null };
    },
  });
  const switchRes = await loadSavedRideDigestSources(switched.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
    nowMs,
  });
  assert.equal(switchRes.conditionsStatus, 'auth_mismatch');
  assert.deepEqual(switchRes.conditions, []);

  // Primary truncation also fails closed and skips secondary query
  const primTrunc = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) => {
      if (q.table === 'route_stages') return { data: [], error: null };
      return {
        data: Array.from({ length: DIGEST_CONDITIONS_CHUNK_LIMIT }, (_, i) => ({
          ...activeClosure,
          id: `c-prim-${i}`,
        })),
        error: null,
      };
    },
  });
  const primTruncRes = await loadSavedRideDigestSources(primTrunc.client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: ['r1'],
    nowMs,
  });
  assert.equal(primTruncRes.conditionsStatus, 'error');
  assert.deepEqual(primTruncRes.conditions, []);
  assert.equal(
    primTrunc.queries.filter((q) => q.inFilters.some((f) => f.column === 'supersedes_id')).length,
    0,
  );
});

test('RM-204 backend: secondary supersession query chunks active ids in groups of 50', async () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const activeBatch = Array.from({ length: 65 }, (_, i) => ({
    id: `c-${i}`,
    route_id: `r-${Math.floor(i / 2)}`,
    source_type: 'official_restriction',
    category: 'closure',
    severity: 'closure',
    reported_at: '2026-12-24T10:00:00Z',
    expires_at: '2026-12-30T10:00:00Z',
    status: 'active',
    supersedes_id: null,
  }));

  const { client, queries } = makeFakeDigestClient({
    sessionIds: ['rider-a', 'rider-a'],
    respond: (q) => {
      if (q.table === 'route_stages') return { data: [], error: null };
      if (!q.inFilters.some((f) => f.column === 'supersedes_id')) {
        return { data: activeBatch, error: null };
      }
      return { data: [], error: null };
    },
  });

  const res = await loadSavedRideDigestSources(client, {
    expectedUserId: 'rider-a',
    trackedRouteIds: activeBatch.map((c) => c.route_id),
    nowMs,
  });

  assert.equal(res.conditionsStatus, 'ok');
  assert.equal(res.conditions.length, 65);
  const secondary = queries.filter((q) =>
    q.inFilters.some((f) => f.column === 'supersedes_id'),
  );
  assert.equal(secondary.length, 2);
  assert.equal(secondary[0].inFilters[0].values.length, DIGEST_QUERY_CHUNK_SIZE);
  assert.equal(secondary[1].inFilters[0].values.length, 15);
});

test('RM-204 direct digest & filter: suppresses older active closure via resolved/expired correction and drops future conditions', () => {
  const nowMs = Date.parse('2026-12-25T12:00:00Z');
  const route = makeRoute({ id: 'r1', createdAt: '2026-01-01T00:00:00Z' });
  const route2 = makeRoute({ id: 'r2', createdAt: '2026-01-01T00:00:00Z' });

  const conditions = [
    {
      id: 'c-old-closure',
      routeId: 'r1',
      sourceType: 'official_restriction' as const,
      category: 'closure' as const,
      severity: 'closure' as const,
      reportedAt: '2026-12-24T10:00:00Z',
      expiresAt: '2026-12-30T10:00:00Z',
      supersedesId: null,
      status: 'active',
    },
    {
      id: 'c-resolved-fix',
      routeId: 'r1',
      sourceType: 'official_restriction' as const,
      category: 'clear' as const,
      severity: 'clear' as const,
      reportedAt: '2026-12-24T14:00:00Z',
      expiresAt: '2026-12-24T20:00:00Z',
      supersedesId: 'c-old-closure',
      status: 'resolved',
    },
    {
      id: 'c-future-active',
      routeId: 'r2',
      sourceType: 'official_restriction' as const,
      category: 'closure' as const,
      severity: 'closure' as const,
      reportedAt: '2026-12-26T10:00:00Z',
      expiresAt: '2026-12-30T10:00:00Z',
      supersedesId: null,
      status: 'active',
    },
    {
      id: 'c-old-comm',
      routeId: 'r2',
      sourceType: 'community_observation' as const,
      category: 'obstacle' as const,
      severity: 'hazard' as const,
      reportedAt: '2026-12-24T08:00:00Z',
      expiresAt: '2026-12-30T10:00:00Z',
      supersedesId: null,
      status: 'active',
    },
    {
      id: 'c-expired-comm-fix',
      routeId: 'r2',
      sourceType: 'community_observation' as const,
      category: 'clear' as const,
      severity: 'clear' as const,
      reportedAt: '2026-12-24T09:00:00Z',
      expiresAt: '2026-12-24T18:00:00Z',
      supersedesId: 'c-old-comm',
      status: 'expired',
    },
  ] as unknown as PublicDigestCondition[];

  const filtered = filterUnsupersededDigestConditions(conditions, { nowMs });
  assert.deepEqual(filtered, []);

  const digest = buildSavedRideDigest({
    routes: [route, route2],
    favoriteIds: ['r1', 'r2'],
    queueRouteIds: [],
    conditions,
    activityMap: {},
    digestPrefs: { enabled: true, mutedRouteIds: [], readEventIds: [], lastCheckedAt: null },
    nowMs,
  });
  assert.deepEqual(digest.events, []);
  assert.equal(digest.unreadCount, 0);
});

test('RM-204: a later same-day photo remains unread after the first is read', () => {
  const digest = (time: string, readEventIds: string[]) => buildSavedRideDigest({
    routes: [makeRoute({ id: 'r1' })], favoriteIds: ['r1'], queueRouteIds: ['r1'],
    activityMap: { r1: { lastActivityAt: time, kind: 'photo' } },
    digestPrefs: { enabled: true, mutedRouteIds: [], readEventIds, lastCheckedAt: '2026-12-24T10:30:00Z' },
    nowMs: Date.parse('2026-12-24T18:00:00Z'),
  });
  const first = '2026-12-24T10:00:00Z';
  const later = '2026-12-24T11:00:00Z';
  const read = [digest(first, []).events[0].id];
  for (const ids of [read, ['activity:r1:photo:2026-12-24']]) {
    assert.equal(digest(first, ids).unreadCount, 0);
    assert.equal(digest(later, ids).unreadCount, 1);
  }
});
