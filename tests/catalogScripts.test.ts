import test from 'node:test';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import assert from 'node:assert/strict';
import {
  RM107_COVERAGE_FIELDS,
  RM107_COVERAGE_TARGET_PERCENT,
  buildSafePublicLiveIndex,
  computeRm107CoverageSummary,
  evaluateRm107RouteCoverage,
  findDuplicateGroups,
  hasRiderSource as reconcileHasRiderSource,
  hasValidSurfaceBreakdown,
  hasValidTechnicalSections,
  reconcileEntriesAgainstCatalog,
} from '../scripts/catalog-reconcile.mjs';
import {
  buildExistingIndex,
  evaluateCandidateOffline,
  extractLiveIndexFromData,
  hasRiderSource,
  normalizeCandidateList,
  parseBaselineCsvRows,
  parseSqlDraftRows,
  validateCandidates,
} from '../scripts/catalog-validate-candidates.mjs';
import { normalizeCandidatesInput } from '../scripts/catalog-corridors.mjs';
import {
  BRIEFING_COVERAGE_TARGET_PERCENT,
  buildRideBriefing,
} from '../src/lib/rideBriefing.ts';

const SYNTH_START = { lat: 34.1000, lng: -112.1000 };
const SYNTH_END = { lat: 34.4000, lng: -112.3000 };
const SYNTH_LOOP = [
  { lat: 34.1000, lng: -112.1000 },
  { lat: 34.1150, lng: -112.1000 },
  { lat: 34.1150, lng: -112.0850 },
  { lat: 34.1005, lng: -112.0995 },
];

function makeCandidate(overrides = {}) {
  return {
    state: 'AZ',
    title: 'Synthetic Canyon Loop',
    start: { ...SYNTH_START },
    end: { ...SYNTH_END },
    via: [],
    waypoints: [],
    sources: ['https://motorcycleroads.com/synthetic-canyon'],
    photos: [
      'https://commons.wikimedia.org/wiki/File:Synthetic_1.jpg',
      'https://commons.wikimedia.org/wiki/File:Synthetic_2.jpg',
    ],
    commonsPages: [],
    ...overrides,
  };
}

test('buildSafePublicLiveIndex derives strictly allowlisted public live rows and excludes private/raw fields', () => {
  const index = buildSafePublicLiveIndex(
    [
      {
        id: 'route-b',
        title: 'Synthetic Ridge\nPass',
        state: 'az',
        start: { lat: 34.2, lng: -111.5 },
        end: { lat: 34.5, lng: -111.8 },
        effectiveWaypoints: [
          { lat: 34.2, lng: -111.5 },
          { lat: 34.3, lng: -111.6 },
          { lat: 34.5, lng: -111.8 },
        ],
        surface: 'Paved',
        difficulty: 'moderate',
        distanceKm: 52.346,
        durationMinutes: 64.6,
        hasStageRow: true,
        stageAligned: true,
        hasCache: true,
        cacheAligned: true,
        photoCount: 2,
        sources: ['https://motorcycleroads.com/synthetic-ridge'],
        trailVerified: false,
        tags: ['Curves', 'curves', ' scenic\t '],
        // Poison fields that must never enter the safe public live index:
        created_by: '00000000-0000-0000-0000-000000000001',
        uploaded_by: '00000000-0000-0000-0000-000000000002',
        email: 'rider@example.invalid',
        description: 'Private-ish free text rider@example.invalid',
        roadNotes: 'User note',
        photoUrls: ['https://example.invalid/photo.jpg?token=abc'],
        polyline: 'encoded_polyline_blob',
        comments: ['secret comment'],
        reports: ['report detail'],
      },
      {
        id: 'route-a',
        title: 'Synthetic Desert Run',
        state: 'UT',
        start: { lat: 38.1, lng: -110.2 },
        end: { lat: 38.4, lng: -110.5 },
        waypointCount: 2,
        surface: 'invalid-surface',
        difficulty: 'unknown-diff',
        distanceKm: -5,
        durationMinutes: 0,
        hasStageRow: false,
        stageAligned: false,
        hasCache: false,
        cacheAligned: false,
        photoCount: 0,
        hasRiderSource: false,
        trailVerified: false,
        tags: [],
      },
    ],
    {
      baselineIds: new Set(['route-a']),
      generatedAt: '2026-12-24T00:00:00.000Z',
      complete: true,
    },
  );

  assert.equal(index.schemaVersion, 1);
  assert.equal(index.source, 'public_get_routes');
  assert.equal(index.complete, true);
  assert.equal(index.routeCount, 2);
  assert.equal(index.uniqueIdCount, 2);
  assert.equal(index.duplicateIdCount, 0);
  assert.equal(index.skippedInvalidCount, 0);

  // Deterministically sorted by id.
  assert.equal(index.routes[0].id, 'route-a');
  assert.equal(index.routes[0].isBaseline, true);
  assert.equal(index.routes[0].surface, 'unknown');
  assert.equal(index.routes[0].difficulty, 'Unknown');
  assert.equal(index.routes[0].distanceKm, 0);
  assert.equal(index.routes[0].durationMinutes, null);

  const ridge = index.routes[1];
  assert.equal(ridge.id, 'route-b');
  assert.equal(ridge.title, 'Synthetic Ridge Pass');
  assert.equal(ridge.state, 'AZ');
  assert.equal(ridge.waypointCount, 3);
  assert.equal(ridge.surface, 'paved');
  assert.equal(ridge.difficulty, 'Moderate');
  assert.equal(ridge.distanceKm, 52.35);
  assert.equal(ridge.durationMinutes, 65);
  assert.equal(ridge.hasRiderSource, true);
  assert.equal(ridge.isBaseline, false);
  assert.deepEqual(ridge.tags, ['curves', 'scenic']);

  const serialized = JSON.stringify(index);
  for (const forbidden of [
    'created_by',
    'uploaded_by',
    'rider@example.invalid',
    'description',
    'roadNotes',
    'photoUrls',
    'polyline',
    'sources',
    'comments',
    'reports',
    'token=abc',
  ]) {
    assert.equal(serialized.includes(forbidden), false, `index leaked ${forbidden}`);
  }
});

test('buildSafePublicLiveIndex flags duplicate IDs and invalid rows as incomplete', () => {
  const index = buildSafePublicLiveIndex(
    [
      { id: 'dup-1', title: 'Alpha Road' },
      { id: 'dup-1', title: 'Alpha Road Duplicate' },
      { id: '', title: 'Missing ID Row' },
    ],
    { complete: true },
  );

  assert.equal(index.complete, false);
  assert.equal(index.routeCount, 2);
  assert.equal(index.uniqueIdCount, 1);
  assert.equal(index.duplicateIdCount, 1);
  assert.deepEqual(index.duplicateIds, ['dup-1']);
  assert.equal(index.skippedInvalidCount, 1);
});

test('validator separates historical SQL draft hits from production duplicate IDs', () => {
  const sqlText = `
    DECLARE
      v_payload jsonb := $pkg$
      [
        {
          "title": "SQL Draft Only Route",
          "state": "AZ",
          "start": { "lat": 34.1000, "lng": -112.1000 },
          "end": { "lat": 34.4000, "lng": -112.3000 }
        },
        {
          "title": "In Both SQL And Prod",
          "state": "AZ",
          "start": { "lat": 35.1000, "lng": -111.1000 },
          "end": { "lat": 35.2000, "lng": -111.2000 }
        }
      ]
      $pkg$::jsonb;
  `;
  const sqlRows = parseSqlDraftRows(sqlText, 'package_synth.sql');
  assert.equal(sqlRows.length, 2);
  assert.equal(sqlRows[0].id, null);

  const csvRows = parseBaselineCsvRows(
    [
      'route_id,title,waypoints',
      'base-only-1,Baseline Only Route,"[{""lat"":33.1,""lng"":-110.1},{""lat"":33.2,""lng"":-110.2}]"',
    ].join('\n'),
    'rm151.csv',
  );

  const liveIndex = buildSafePublicLiveIndex(
    [
      {
        id: 'prod-id-1',
        title: 'In Both SQL And Prod',
        state: 'AZ',
        start: { lat: 35.1000, lng: -111.1000 },
        end: { lat: 35.2000, lng: -111.2000 },
      },
      {
        id: 'prod-dup-a',
        title: 'Prod Duplicate Title Route',
        state: 'AZ',
        start: { lat: 36.1000, lng: -112.1000 },
        end: { lat: 36.2000, lng: -112.2000 },
      },
      {
        id: 'prod-dup-b',
        title: 'Prod Duplicate Title Route',
        state: 'AZ',
        start: { lat: 36.1000, lng: -112.1000 },
        end: { lat: 36.2000, lng: -112.2000 },
      },
    ],
    { complete: true },
  );

  const extracted = extractLiveIndexFromData({ liveIndex }, 'reconcile-synth.json');
  assert.equal(extracted.complete, true);
  assert.equal(extracted.rows.length, 3);

  const existing = buildExistingIndex({
    liveRows: extracted.rows,
    baselineRows: csvRows,
    sqlDraftRows: sqlRows,
    hasCompleteLiveIndex: extracted.complete,
    liveIndexMeta: extracted.meta,
  });

  // 1. SQL draft only MUST NOT be classified as duplicate_already_live.
  const sqlOnlyRes = evaluateCandidateOffline(
    makeCandidate({ title: 'SQL Draft Only Route' }),
    existing,
  );
  assert.equal(sqlOnlyRes.status, 'needs_review');
  assert.equal(sqlOnlyRes.matchClassification, 'historical_sql_draft_only');
  assert.deepEqual(sqlOnlyRes.productionDuplicateIds, []);
  assert.equal(sqlOnlyRes.hasHistoricalSqlDraftHit, true);
  assert.equal(sqlOnlyRes.historicalSqlMatches.exact.length, 1);
  assert.equal(sqlOnlyRes.historicalSqlMatches.exact[0].id, null);
  assert.ok(sqlOnlyRes.warnings.some((w) => w.startsWith('historical_sql_draft_exact:package_synth.sql:')));
  assert.equal(sqlOnlyRes.warnings.some((w) => w.startsWith('production_duplicate_exact:')), false);
  assert.equal(sqlOnlyRes.warnings.some((w) => w.startsWith('already_exists_exact:')), false);

  // 2. Both SQL draft AND production ID keeps both pools populated and returns prod ID.
  const bothRes = evaluateCandidateOffline(
    makeCandidate({
      title: 'In Both SQL And Prod',
      start: { lat: 35.1000, lng: -111.1000 },
      end: { lat: 35.2000, lng: -111.2000 },
    }),
    existing,
  );
  assert.equal(bothRes.status, 'duplicate_already_live');
  assert.equal(bothRes.matchClassification, 'production_duplicate');
  assert.deepEqual(bothRes.productionDuplicateIds, ['prod-id-1']);
  assert.equal(bothRes.hasHistoricalSqlDraftHit, true);
  assert.equal(bothRes.historicalSqlMatches.exact.length, 1);

  // 3. Multiple duplicate IDs in production are all reported.
  const multiDupRes = evaluateCandidateOffline(
    makeCandidate({
      title: 'Prod Duplicate Title Route',
      start: { lat: 36.1000, lng: -112.1000 },
      end: { lat: 36.2000, lng: -112.2000 },
    }),
    existing,
  );
  assert.equal(multiDupRes.status, 'duplicate_already_live');
  assert.deepEqual(multiDupRes.productionDuplicateIds, ['prod-dup-a', 'prod-dup-b']);

  // 4. Baseline-only route is separated from live production IDs.
  const baseOnlyRes = evaluateCandidateOffline(
    makeCandidate({
      title: 'Baseline Only Route',
      start: { lat: 33.1, lng: -110.1 },
      end: { lat: 33.2, lng: -110.2 },
    }),
    existing,
  );
  assert.equal(baseOnlyRes.status, 'needs_review');
  assert.equal(baseOnlyRes.matchClassification, 'historical_baseline_only');
  assert.deepEqual(baseOnlyRes.productionDuplicateIds, []);
  assert.equal(baseOnlyRes.hasHistoricalBaselineHit, true);

  // 5. Truly new route with complete live index is ready.
  const freshRes = evaluateCandidateOffline(
    makeCandidate({
      title: 'Brand New Synthetic Twisties',
      start: { lat: 37.1, lng: -113.1 },
      end: { lat: 37.4, lng: -113.4 },
    }),
    existing,
  );
  assert.equal(freshRes.status, 'ready');
  assert.equal(freshRes.matchClassification, 'no_existing_match');
  assert.deepEqual(freshRes.warnings, []);
});

test('legacy partial reconcile fallback dedupes repeated IDs across pools and marks index incomplete', () => {
  const extracted = extractLiveIndexFromData(
    {
      liveSummary: {
        staleCache: [{ id: 'r-1', title: 'Repeated Route', state: 'AZ' }],
        watchRoutes: [
          {
            id: 'r-1',
            title: 'Repeated Route',
            state: 'AZ',
            waypoints: [SYNTH_START, SYNTH_END],
          },
        ],
      },
    },
    'legacy-report.json',
  );

  assert.equal(extracted.complete, false);
  assert.equal(extracted.rows.length, 1);
  assert.deepEqual(extracted.rows[0].start, SYNTH_START);
  assert.deepEqual(extracted.rows[0].end, SYNTH_END);

  const existing = buildExistingIndex({
    liveRows: extracted.rows,
    hasCompleteLiveIndex: extracted.complete,
    liveIndexMeta: extracted.meta,
  });
  assert.equal(existing.production.duplicateIds.size, 0);

  const freshRes = evaluateCandidateOffline(
    makeCandidate({
      title: 'Unmatched While Index Incomplete',
      start: { lat: 39.1, lng: -114.1 },
      end: { lat: 39.4, lng: -114.4 },
    }),
    existing,
  );
  assert.equal(freshRes.status, 'needs_review');
  assert.ok(freshRes.warnings.includes('live_index_incomplete'));
});

test('reconciler duplicate group and SQL reconciliation surface duplicate production IDs', () => {
  const catalog = [
    { id: 'id-1', title: 'Same Title', state: 'AZ', start: SYNTH_START, end: SYNTH_END },
    { id: 'id-2', title: 'Same Title', state: 'AZ', start: SYNTH_START, end: SYNTH_END },
    { id: 'id-1', title: 'Same Title', state: 'AZ', start: SYNTH_START, end: SYNTH_END },
  ];
  const groups = findDuplicateGroups(catalog);
  assert.equal(groups.idDupes.length, 1);
  assert.equal(groups.idDupes[0].id, 'id-1');
  assert.equal(groups.titleDupes.length, 1);

  const rec = reconcileEntriesAgainstCatalog(
    [{ source: 'pkg.sql', title: 'Same Title', state: 'AZ', start: SYNTH_START, end: SYNTH_END }],
    catalog.slice(0, 2),
  );
  assert.equal(rec.matchedByTitleCount, 0);
  assert.equal(rec.ambiguousCount, 1);
  assert.deepEqual(rec.rows[0].candidateLiveIds, ['id-1', 'id-2']);
  assert.equal(rec.rows[0].clearedForImport, false);
});

test('RM-107 coverage summary matches src/lib/rideBriefing.ts contract and target', () => {
  assert.equal(RM107_COVERAGE_TARGET_PERCENT, BRIEFING_COVERAGE_TARGET_PERCENT);

  const sampleBriefing = buildRideBriefing({
    distanceKm: 50,
    durationMinutes: 60,
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 1200,
    peakElevationFt: 5400,
    waypoints: [SYNTH_START, SYNTH_END],
  });
  const briefingKeys = sampleBriefing.coverage.items.map((item) => item.key);
  const scriptKeys = RM107_COVERAGE_FIELDS.map((field) => field.key);
  assert.deepEqual(scriptKeys, briefingKeys);

  assert.equal(
    evaluateRm107RouteCoverage({ cacheAligned: true, decodedGeometry: SYNTH_LOOP }).fields.direction,
    true,
  );
  assert.equal(
    evaluateRm107RouteCoverage({ cacheAligned: true, decodedGeometry: [SYNTH_START, SYNTH_END] }).fields.direction,
    false,
  );
  assert.equal(
    evaluateRm107RouteCoverage({
      cacheAligned: true,
      decodedGeometry: [SYNTH_START, SYNTH_END, SYNTH_START],
    }).fields.direction,
    false,
  );
  assert.equal(
    evaluateRm107RouteCoverage({
      cacheAligned: true,
      decodedGeometry: [SYNTH_START, SYNTH_END, SYNTH_START],
      direction: 'out_and_back',
    }).fields.direction,
    true,
  );
  assert.equal(
    evaluateRm107RouteCoverage({
      cacheAligned: true,
      decodedGeometry: [SYNTH_START, SYNTH_END, SYNTH_START],
      direction: 'invalid',
    }).fields.direction,
    false,
  );
  assert.equal(hasValidSurfaceBreakdown({ paved: 70, gravel: 30 }), true);
  assert.equal(hasValidSurfaceBreakdown({ paved: 60, gravel: 20 }), false);
  assert.equal(hasValidSurfaceBreakdown({ paved: 100, dirt: -5 }), false);
  assert.equal(hasValidTechnicalSections([{ id: 't1', label: 'Switchbacks' }]), true);
  assert.equal(hasValidTechnicalSections([{ id: 't1', label: '   ' }]), false);

  const completeRoute = {
    id: 'full-1',
    distanceKm: 45,
    durationMinutes: 60,
    surface: 'mixed',
    difficulty: 'Technical',
    elevationGainFt: 0,
    peakElevationFt: 0,
    elevationProfile: [
      { distanceKm: 0, elevationFt: 3000 },
      { distanceKm: 20, elevationFt: 4500 },
      { distanceKm: 45, elevationFt: 3200 },
    ],
    surfaceBreakdown: { paved: 60, gravel: 40 },
    direction: null, // derived as 'loop' from SYNTH_LOOP
    effectiveWaypoints: SYNTH_LOOP,
    technicalSections: [{ id: 's1', label: 'Loose wash' }],
  };

  const fullEval = evaluateRm107RouteCoverage(completeRoute);
  assert.equal(fullEval.presentCount, 10);
  assert.equal(fullEval.totalCount, 10);
  assert.equal(fullEval.percent, 100);
  assert.equal(fullEval.meetsTarget, true);

  const sparseRoute = {
    id: 'sparse-1',
    distanceKm: 0,
    durationMinutes: 0,
    surface: 'unknown',
    difficulty: 'Unknown',
    elevationGainFt: 0,
    peakElevationFt: 0,
    elevationProfile: [{ distanceKm: 0, elevationFt: 1000 }, { distanceKm: 0, elevationFt: 1000 }],
    surfaceBreakdown: { paved: 80 },
    direction: null,
    effectiveWaypoints: [SYNTH_START, SYNTH_END],
    technicalSections: [],
  };
  const sparseEval = evaluateRm107RouteCoverage(sparseRoute);
  assert.equal(sparseEval.presentCount, 0);
  assert.equal(sparseEval.meetsTarget, false);

  const summary = computeRm107CoverageSummary([completeRoute, sparseRoute], {
    baselineIds: new Set(['sparse-1']),
  });
  assert.equal(summary.totalRoutes, 2);
  assert.equal(summary.targetPercent, 95);
  assert.equal(summary.allFieldsMeetTarget, false);
  assert.equal(summary.fieldsMeetingTargetCount, 0);
  assert.equal(summary.fieldsBelowTarget.length, 10);
  assert.equal(summary.routesMeetingTargetCount, 1);
  assert.equal(summary.routesMeetingTargetPercent, 50);
  assert.equal(summary.fields.distance.percent, 50);
  assert.equal(summary.fields.direction.presentCount, 1);
  assert.equal(summary.byCohort.baseline.routesMeetingTargetCount, 0);
  assert.equal(summary.byCohort.additions.routesMeetingTargetCount, 1);
});

test('RM-107 flat elevation profile satisfies elevationProfile and peakElevation without fabricating gain', () => {
  const flat = evaluateRm107RouteCoverage({
    distanceKm: 10,
    durationMinutes: 15,
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 0,
    peakElevationFt: 0,
    elevationProfile: [
      { distanceKm: 0, elevationFt: 1200 },
      { distanceKm: 10, elevationFt: 1200 },
    ],
    effectiveWaypoints: [SYNTH_START, SYNTH_END],
  });
  assert.equal(flat.fields.elevationProfile, true);
  assert.equal(flat.fields.peakElevation, true);
  assert.equal(flat.fields.elevationGain, false);
  assert.equal(flat.fields.direction, false);
});

test('RM-107 and live index preserve mixed-case Easy difficulty while suppressing invalid values', () => {
  const index = buildSafePublicLiveIndex(
    [
      { id: 'easy-1', title: 'Synthetic Easy Road', difficulty: ' EaSy ' },
      { id: 'invalid-1', title: 'Synthetic Invalid Road', difficulty: 'extreme' },
    ],
    { complete: true },
  );

  assert.equal(index.routes[0].difficulty, 'Easy');
  assert.equal(index.routes[1].difficulty, 'Unknown');

  const easyEval = evaluateRm107RouteCoverage({
    distanceKm: 10,
    durationMinutes: 15,
    surface: 'paved',
    difficulty: ' eAsY ',
    effectiveWaypoints: [SYNTH_START, SYNTH_END],
  });
  assert.equal(easyEval.fields.difficulty, true);

  const invalidEval = evaluateRm107RouteCoverage({
    distanceKm: 10,
    durationMinutes: 15,
    surface: 'paved',
    difficulty: 'extreme',
    effectiveWaypoints: [SYNTH_START, SYNTH_END],
  });
  assert.equal(invalidEval.fields.difficulty, false);
});

test('CN motorcycle access checks distinguish the restricted Hangzhou draft from uncertain Hunan routing', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const check = (title: string, state = 'CN') => evaluateCandidateOffline(makeCandidate({ title, state }), existing);
  const hangzhou = 'West Lake & Longjing Tea Hills (Hangzhou)';
  const hunan = 'Wulingyuan to Fenghuang Ancient Town';
  assert.equal(check(hangzhou).status, 'rejected');
  assert.deepEqual(check(hangzhou).blockers, ['banned_access:cn_hangzhou_west_lake_longjing']);
  assert.equal(check(hunan).status, 'needs_review');
  assert.deepEqual(check(hunan).warnings, ['motorcycle_access_review:cn_hunan_expressways']);
  assert.equal(check('Fenghuang–Wulingyuan').status, 'needs_review');
  for (const title of ['West Lake', 'Longjing Tea Hills', 'Hangzhou Foothills', 'Fenghuang', 'Wulingyuan']) {
    assert.equal(check(title).status, 'ready');
  }
  assert.equal(check(hangzhou, 'AZ').status, 'ready');
  assert.equal(check(hunan, 'GB').status, 'ready');
});

test('CLI normalization retains cache geometry and flags either endpoint beyond 250 m', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const start = { lat: 38.5, lng: -120.2 };
  const end = { lat: 38.58, lng: -120.2 };
  const roadCache = { polyline: osrmGeometry };
  const check = (changes: object) => {
    const [candidate] = normalizeCandidateList({
      verifiedCandidatesNeedingScriptAssetAndOsrmCheck: {
        CN: [makeCandidate({ state: undefined, start, end, roadCache, ...changes })],
      },
    });
    return evaluateCandidateOffline(candidate, existing);
  };
  assert.equal(check({ start: { ...start, lat: 38.50224 } }).status, 'ready');
  const shifted = check({ start: { ...start, lat: 38.50226 }, end: { ...end, lat: 38.583 } });
  assert.equal(shifted.status, 'needs_review');
  assert.deepEqual(shifted.warnings, ['road_cache_start_offset_m:251', 'road_cache_end_offset_m:334']);
  const waypointOnly = check({ start: null, end: null, waypoints: [start, { ...end, lat: 38.583 }] });
  assert.deepEqual(waypointOnly.warnings, ['road_cache_end_offset_m:334']);
  assert.deepEqual(check({ roadCache: { polyline: 'bad' } }).warnings, ['invalid_road_cache_polyline']);
});

const osrmStart = { lat: 38.5, lng: -120.2 };
const osrmEnd = { lat: 38.58, lng: -120.2 };
const osrmGeometry = encodePolyline5([osrmStart, { lat: 38.54, lng: -120.2 }, osrmEnd]);
const osrmSnaps = [
  { location: [-120.2, 38.5], distance: 0 },
  { location: [-120.2, 38.58], distance: 0 },
];
const osrmRoute = {
  geometry: osrmGeometry,
  distance: 8896,
  duration: 640,
  legs: [{ steps: [{ distance: 8896, maneuver: { type: 'depart' } }] }],
};

async function simulateOsrm(response: object, state = 'AZ', highway?: string) {
  const candidate = makeCandidate({
    state, highway,
    start: { lat: 38.5, lng: -120.2 },
    end: { lat: 38.58, lng: -120.2 },
  });
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const { results } = await validateCandidates([candidate], existing, { liveOsrm: true }, async (url: URL) => {
    assert.equal(url.searchParams.get('overview'), 'full');
    assert.equal(url.searchParams.get('steps'), 'true');
    // Preserve non-finite test values that JSON.stringify would turn into null.
    return { ok: true, json: async () => ({ code: 'Ok', routes: [osrmRoute], waypoints: osrmSnaps, ...response }) };
  });
  return results[0];
}

test('live OSRM requires full nondegenerate geometry and valid ordered snaps within 250 m', async () => {
  for (const geometry of [undefined, '', 'bad', '????', '_p~iF~ps|U', '_p~iF~ps|U_ulLnnqC']) {
    const result = await simulateOsrm({ routes: [{ ...osrmRoute, geometry }] });
    assert.equal(result.status, 'rejected', geometry);
    assert.equal(result.osrmCheck.ok, false);
  }
  for (const waypoints of [
    undefined, [], [osrmSnaps[0]], [...osrmSnaps, osrmSnaps[1]], [null, osrmSnaps[1]],
    ...[undefined, null, '0', -1, 250.01].map(distance => [{ ...osrmSnaps[0], distance }, osrmSnaps[1]]),
    ...[undefined, [0], [181, 38.5], [-120.2, 38.51], [-120.2, 38.501]].map(location =>
      [{ distance: 0, location }, osrmSnaps[1]]),
  ]) {
    const result = await simulateOsrm({ waypoints });
    assert.equal(result.status, 'rejected', JSON.stringify(waypoints));
    assert.equal(result.osrmCheck.ok, false);
  }
  const valid = await simulateOsrm({ waypoints: [{ ...osrmSnaps[0], distance: 250 }, osrmSnaps[1]] });
  assert.equal(valid.status, 'ready');
  assert.equal(valid.polyline, osrmGeometry);
  const [profile] = normalizeCandidatesInput(JSON.parse(JSON.stringify([valid])));
  assert.equal(profile.hasFullGeometry, true);
  assert.equal(profile.points.length, 3);
});

test('live OSRM flags U-turns for review and refuses missing steps', async () => {
  const legs = [{ steps: [{ maneuver: { type: 'continue', modifier: 'uturn' }, distance: 400 }] }];
  const result = await simulateOsrm({ routes: [{ ...osrmRoute, legs }] });
  assert.equal(result.status, 'needs_review');
  assert.deepEqual(result.warnings, ['osrm_issue:uturns:1']);
  assert.equal(result.osrmCheck.uTurns, 1);
  assert.equal(result.polyline, osrmGeometry);
  assert.equal((await simulateOsrm({ routes: [{ ...osrmRoute, legs: [] }] })).status, 'rejected');
});

test('live Commons requires verified photos even when all supplied URLs are unrecognized', async () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const candidate = makeCandidate({ photos: ['https://example.org/a.jpg', 'https://example.org/b.jpg'] });
  const { results, commonsRequests } = await validateCandidates([candidate], existing, { liveCommons: true }, async () => {
    throw new Error('Unexpected request');
  });
  assert.equal(commonsRequests, 0);
  assert.equal(results[0].status, 'needs_review');
  assert.deepEqual(results[0].warnings, ['commons_verified_below_min:0/2']);
});

test('only the exact Nevada motorcycle guide qualifies from the state library', () => {
  const guide = 'https://epubs.nsla.nv.gov/statepubs/epubs/31428003094758-2015.pdf';
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  for (const url of [guide, guide + '#page=19', guide + '#page=1']) {
    assert.equal(hasRiderSource([url]), true);
    const candidate = makeCandidate({ state: 'NV', sources: [url] });
    assert.equal(evaluateCandidateOffline(candidate, existing).status, 'ready');
  }
  for (const url of [
    'https://epubs.nsla.nv.gov/', guide.replace('https:', 'http:'), guide.replace('2015', '2016'),
    guide.replace('.gov/', '.gov.example/'), guide.replace('.gov/', '.gov:443/'),
    guide.replace('epubs.', 'user@epubs.'), guide.replace('statepubs', 'other/../statepubs'),
    guide + '?query=1', guide + '#page=0', guide + '#page=19&foo=1', guide + '#section',
  ]) {
    assert.equal(hasRiderSource([url]), false, url);
  }
});

test('OSRM distance and duration must stay finite and positive after conversion', async () => {
  for (const field of ['distance', 'duration']) {
    for (const value of [undefined, null, '500', NaN, Infinity, -Infinity, -1, 0, 0.01]) {
      const result = await simulateOsrm({ routes: [{ ...osrmRoute, [field]: value }] });
      assert.equal(result.status, 'rejected', field + ' ' + String(value));
      assert.equal(result.osrmCheck.ok, false);
      assert.deepEqual(result.blockers, ['osrm_issue:invalid_route_metrics']);
    }
  }
});

test('cached and live geometry share the import audit’s 5 km segment limit', async () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  // Keep both endpoints and total length fixed. Only the intermediate vertex moves.
  for (const [lat, excessive] of [[38.54496, false], [38.54497, true], [38.53503, true]] as const) {
    const geometry = encodePolyline5([osrmStart, { lat, lng: -120.2 }, osrmEnd]);
    const candidate = makeCandidate({ start: osrmStart, end: osrmEnd, roadCache: { polyline: geometry } });
    const cached = evaluateCandidateOffline(normalizeCandidateList([candidate])[0], existing);
    const live = await simulateOsrm({ routes: [{ ...osrmRoute, geometry }] });
    assert.equal(cached.status, excessive ? 'needs_review' : 'ready');
    assert.equal(cached.warnings.includes('road_cache_excessive_path_gap'), excessive);
    assert.equal(live.status, excessive ? 'rejected' : 'ready');
    assert.equal(live.blockers.includes('osrm_issue:excessive_path_gap'), excessive);
    assert.equal(live.polyline, geometry);
  }
});

test('live Commons uses the credit parser for required authors, safe links and public domain exceptions', async () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const candidate = makeCandidate({ state: 'FR', photos: ['File:Mesa_raymine.jpg'] });
  const check = async (extmetadata: object) => {
    const image = { mime: 'image/jpeg', width: 1600, height: 900, extmetadata };
    const { results } = await validateCandidates([candidate], existing, { liveCommons: true }, async () =>
      Response.json({ query: { pages: { '1': { title: 'File:Mesa raymine.jpg', imageinfo: [image] } } } }));
    return results[0];
  };
  const by = {
    LicenseShortName: { value: 'CC BY 2.0' },
    LicenseUrl: { value: 'https://creativecommons.org/licenses/by/2.0/' },
  };
  for (const meta of [by, { ...by, Artist: { value: 'Own work' } }]) {
    const missing = await check(meta);
    assert.equal(missing.status, 'needs_review');
    assert.equal(missing.commonsChecks[0].ok, false);
    assert.deepEqual(missing.commonsChecks[0].issues, ['missing_author']);
    assert.ok(missing.warnings.includes('commons_verified_below_min:0/1'));
  }
  const credited = await check({ ...by, Attribution: { value: '<b>Jane &amp; Co</b>' } });
  assert.equal(credited.status, 'ready');
  assert.equal(credited.commonsChecks[0].artist, 'Jane & Co');
  const unsafe = await check({ ...by, Artist: { value: 'Jane' }, LicenseUrl: { value: 'https://example.org/' } });
  assert.equal(unsafe.status, 'needs_review');
  assert.ok(unsafe.commonsChecks[0].issues.includes('missing_license_url'));
  const pd = await check({ LicenseShortName: { value: 'Public domain' } });
  assert.equal(pd.status, 'ready');
  assert.equal(pd.commonsChecks[0].artist, null);
});

test('French motorcycle evidence is limited to the reviewed Estérel itinerary and first page', () => {
  const guide = 'https://circuits.esterel-cotedazur.com/itineraire/moto-frejus-nice-par-le-bord-de-mer-retour-grasse/pdf/';
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  for (const url of [guide, guide + '#page=1']) {
    const route = makeCandidate({ state: 'FR', sources: [url], photos: ['File:Coast.jpg'] });
    assert.equal(evaluateCandidateOffline(route, existing).status, 'ready');
    const missing = evaluateCandidateOffline({ ...route, photos: [] }, existing);
    assert.equal(missing.status, 'needs_review');
    assert.ok(missing.warnings.includes('needs_more_photos:0/1'));
  }
  for (const other of [
    'https://circuits.esterel-cotedazur.com/', guide + '#page=2', guide + '?query=1',
    guide.replace('https:', 'http:'), guide.replace('moto-frejus', 'other-frejus'),
    guide.replace('.com/', '.com.example/'), guide.replace('circuits.', 'user@circuits.'),
    guide.replace('itineraire', 'another/../itineraire'), guide + '#page=1&other',
  ]) assert.equal(hasRiderSource([other]), false, other);
});

test('Commons geotag checks measure the nearest route segment and warn only beyond 5 km', async () => {
  const candidate = makeCandidate({ state: 'MA', start: osrmStart, end: osrmEnd, photos: ['File:Road.jpg'] });
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  async function check(lat: unknown, lng: unknown, coordinates?: object[], liveOsrm = true) {
    const { results } = await validateCandidates([candidate], existing, { liveCommons: true, liveOsrm }, async (url: URL) => {
      if (url.hostname === 'router.project-osrm.org') {
        return Response.json({ code: 'Ok', routes: [osrmRoute], waypoints: osrmSnaps });
      }
      assert.equal(url.searchParams.get('prop'), 'imageinfo|coordinates');
      const extmetadata = {
        LicenseShortName: { value: 'Public domain' },
        GPSLatitude: { value: lat }, GPSLongitude: { value: lng },
      };
      const imageinfo = [{ mime: 'image/jpeg', width: 1200, height: 900, extmetadata }];
      return Response.json({ query: { pages: { '1': { title: 'File:Road.jpg', imageinfo, coordinates } } } });
    });
    return results[0];
  }

  // Midpoint of the final segment, more than 2 km from any vertex.
  const onRoute = await check('38.56', '-120.2');
  assert.equal(onRoute.commonsChecks[0].routeDistanceMeters, 0);
  assert.equal(onRoute.status, 'ready');
  const close = await check(38.62496, -120.2);
  assert.equal(close.status, 'ready');
  assert.equal(close.commonsChecks[0].routeDistanceMeters, 5000);
  const far = await check(38.62497, -120.2);
  assert.equal(far.status, 'needs_review');
  assert.equal(far.commonsChecks[0].ok, true);
  assert.deepEqual(far.blockers, []);
  assert.equal(far.commonsChecks[0].routeDistanceMeters, 5001);
  assert.equal(far.warnings[0], 'commons_photo_over_5km:File:Road.jpg:5001m');
  const fallback = await check(undefined, undefined, [{ lat: 38.56, lon: -120.2 }]);
  assert.equal(fallback.commonsChecks[0].routeDistanceMeters, 0);
  for (const missing of [await check(null, ''), await check(undefined, -120.2), await check('bad', -120.2),
    await check(91, -120.2), await check(0, 0, undefined, false)]) {
    assert.equal(missing.status, 'ready');
    assert.equal(missing.commonsChecks[0].routeDistanceMeters, null);
  }
  assert.equal((await check(0, 0)).status, 'needs_review');
});

test('Indonesian ride descriptions and Turkish destination reports require exact reviewed YouTube URLs', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  for (const [state, id] of [
    ['ID', 'lvaixhDUWmI'], ['ID', 'DPuugT1_N_Y'],
    ['TR', '6UsEPorCp3s'], ['TR', 'Y5DZ36WzeOA'],
  ]) {
    const url = `https://www.youtube.com/watch?v=${id}`;
    const route = makeCandidate({ state, sources: [url], photos: ['File:Ride.jpg'] });
    assert.equal(evaluateCandidateOffline(route, existing).status, 'ready');
    for (const other of [
      url + '&t=1', url + '#part', url + ' ', ' ' + url, url.toLowerCase(),
      url.replace('https:', 'http:'), url.replace('www.', ''), url.replace('.com/', '.com:443/'),
      url.replace('www.', 'user@www.'), url.replace('youtube.com', 'youtube.com.example'),
      `https://youtu.be/${id}`, `https://www.youtube.com/embed/${id}`,
      'https://www.youtube.com/watch?v=01234567890',
    ]) {
      assert.equal(hasRiderSource([other]), false, other);
    }
  }
});

test('OSRM ferry mode and ferry class each independently trigger motorcycle access review', async () => {
  for (const metadata of [{ mode: 'ferry' }, { intersections: [{ classes: ['ferry'] }] }]) {
    const legs = [{ steps: [{ maneuver: { type: 'depart' }, ...metadata }] }];
    const result = await simulateOsrm({ routes: [{ ...osrmRoute, legs }] });
    assert.equal(result.status, 'needs_review');
    assert.deepEqual(result.blockers, []);
    assert.deepEqual(result.osrmCheck.issues, ['motorcycle_access_review:ferry']);
    assert.deepEqual(result.warnings, ['osrm_issue:motorcycle_access_review:ferry']);
  }
});

test('OSRM deduplicates access warnings across steps and keeps independent geometry blockers', async () => {
  const legs = [{ steps: [
    { maneuver: { type: 'depart' }, mode: 'ferry', intersections: [
      { classes: ['toll', 'motorway', 'toll'] }, { classes: ['restricted', 'ferry'] },
    ] },
    { maneuver: { type: 'continue' }, intersections: [{ classes: ['motorway', 'tunnel', 'restricted'] }] },
  ] }];
  const routes = [{ ...osrmRoute, legs }];
  const expected = ['ferry', 'motorway', 'restricted', 'toll'].map(flag => 'motorcycle_access_review:' + flag);
  const result = await simulateOsrm({ routes });
  assert.equal(result.status, 'needs_review');
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(result.osrmCheck.issues, expected);
  assert.deepEqual(result.warnings, expected.map(issue => 'osrm_issue:' + issue));
  const distant = await simulateOsrm({ routes, waypoints: [{ ...osrmSnaps[0], distance: 300 }, osrmSnaps[1]] });
  assert.equal(distant.status, 'rejected');
  assert.deepEqual(distant.warnings, result.warnings);
  assert.deepEqual(distant.blockers, ['osrm_issue:snap_exceeds_250m:300m']);
});

test('missing OSRM mode or classes and unrelated classes create no access warnings', async () => {
  const legs = [{ steps: [
    { maneuver: { type: 'depart' } },
    { maneuver: { type: 'continue' }, mode: 'driving', intersections: [{}, { classes: [] }, { classes: ['tunnel'] }] },
  ] }];
  const result = await simulateOsrm({ routes: [{ ...osrmRoute, legs }] });
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.osrmCheck.issues, []);
});

test('Turkish OSRM motorway references and names require review even when intersection classes are absent', async () => {
  const check = (state: string, ...metadata: object[]) => {
    const steps = metadata.map(fields => ({ maneuver: { type: 'continue' }, ...fields }));
    return simulateOsrm({ routes: [{ ...osrmRoute, legs: [{ steps }] }] }, state);
  };
  for (const step of [
    { ref: 'O-32; E881' }, { ref: 'E881; O-32 ; D300' }, { ref: 'O-5' },
    { name: 'İzmir–Çeşme Otoyolu' }, { ref: 'E881', name: 'İZMİR OTOYOLU (Batı)' },
  ]) {
    const result = await check('TR', step);
    assert.equal(result.status, 'needs_review');
    assert.deepEqual(result.warnings, ['osrm_issue:motorcycle_access_review:motorway']);
    assert.deepEqual(result.blockers, []);
    assert.equal((await check('FR', step)).status, 'ready');
  }
  const repeated = await check('TR', { ref: 'O-32; E881' },
    { name: 'Çeşme Otoyolu', intersections: [{ classes: ['motorway'] }] });
  assert.deepEqual(repeated.osrmCheck.issues, ['motorcycle_access_review:motorway']);
  assert.deepEqual(repeated.warnings, ['osrm_issue:motorcycle_access_review:motorway']);
  const ordinary = await check('TR', { ref: 'D300; E881' }, { ref: 'CO-32; O-32A' },
    { name: 'Otoyoluna' }, { name: 'ÖOtoyolu' });
  assert.equal(ordinary.status, 'ready');
});

test('Dutch OSRM motorway review requires a complete A-road reference token in NL', async () => {
  const check = (state: string, ref: string) => {
    const legs = [{ steps: [{ maneuver: { type: 'depart' }, ref }] }];
    return simulateOsrm({ routes: [{ ...osrmRoute, legs }] }, state);
  };
  for (const ref of ['A2', 'A12; E30', 'E232; A28', 'N59; A29 ; E19', 'A58;A73', 'A325']) {
    const result = await check('NL', ref);
    assert.equal(result.status, 'needs_review', ref);
    assert.deepEqual(result.warnings, ['osrm_issue:motorcycle_access_review:motorway']);
    assert.deepEqual(result.blockers, []);
    assert.equal((await check('GB', ref)).status, 'ready', ref);
  }
  for (const ref of ['N2', 'N12; N28', 'E19; N59', 'BA12', 'A12a', 'N A12', 'A2 west', 'A12/E30']) {
    assert.equal((await check('NL', ref)).status, 'ready', ref);
  }
});

test('Dutch regional motorcycle sources qualify only at the reviewed article URLs', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  for (const url of [
    'https://admin.prd.suzuki.nl/motoren/nieuws/de-mooiste-motorroutes-van-nederland/',
    'https://www.motoplus.nl/artikel/motoplus-weekendtour-twente/',
    'https://www.motoplus.nl/toeren/roadbook-tour-lauwersmeer/',
  ]) {
    const route = makeCandidate({ state: 'NL', sources: [url] });
    assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, true);
    for (const other of [
      new URL('/', url).href, new URL('../other/', url).href, url.slice(0, -1),
      url + '?page=1', url + '#twente', url.replace('https:', 'http:'),
      url.replace('.nl/', '.nl.example/'), url.replace('https://', 'https://user@'),
    ]) assert.equal(hasRiderSource([other]), false, other);
  }
});

test('Chinese expressway names without intersection classes prompt one review, never a ban', async () => {
  const check = (state: string, ...roads: object[]) => {
    const steps = roads.map(road => ({ maneuver: { type: 'continue' }, ...road }));
    return simulateOsrm({ routes: [{ ...osrmRoute, legs: [{ steps }] }] }, state);
  };
  const hunan = [{ ref: 'S10', name: '张花高速' }, { ref: 'S99', name: '龙吉高速' }];
  for (const roads of [hunan, [{ name: 'Zhanghua Expressway' }], [{ name: 'LONGJI EXPRESSWAY' }]]) {
    const result = await check('CN', ...roads);
    assert.equal(result.status, 'needs_review');
    assert.deepEqual(result.osrmCheck.issues, ['motorcycle_access_review:motorway']);
    assert.deepEqual(result.warnings, ['osrm_issue:motorcycle_access_review:motorway']);
    assert.deepEqual(result.blockers, []);
    assert.equal((await check('ID', ...roads)).status, 'ready');
  }
  const ordinary = await check('CN', { ref: 'S345' }, { ref: 'G209' }, { ref: 'S10', name: '' });
  assert.equal(ordinary.status, 'ready');
  assert.deepEqual(ordinary.warnings, []);
});

test('domestic numbered highways require exact refs covering at least 75% of OSRM step distance', async () => {
  const check = (state: string, highway: string | undefined, ...parts: [number, string?][]) => {
    const steps = parts.map(([distance, ref]) => ({ distance, ref, name: highway, maneuver: { type: 'continue' } }));
    return simulateOsrm({ routes: [{ ...osrmRoute, legs: [{ steps }] }] }, state, highway);
  };
  for (const postal of ['ID', 'MA', 'OR', 'WA', 'AR', 'TX', 'PA']) {
    const state = 'US-' + postal;
    const good = await check(state, postal + '-12', [100, 'SR 12']);
    assert.equal(good.osrmCheck.highwayCoverage.ref, postal + '-12');
    assert.equal(good.osrmCheck.highwayCoverage.share, 1);
    assert.equal((await check(state, 'SR 12', [100, 'US 12'])).status, 'needs_review');
  }
  for (const country of ['MA', 'ID']) {
    assert.equal((await check(country, 'SR 12', [100, 'US 12'])).osrmCheck.highwayCoverage, null);
  }
  const bagdad = await check('AZ', 'AZ-97', [17525, 'AZ 97'], [17970, 'AZ 96']);
  assert.equal(bagdad.status, 'needs_review');
  assert.deepEqual(bagdad.blockers, []);
  assert.deepEqual(bagdad.warnings, ['osrm_issue:highway_coverage_review:AZ-97']);
  assert.deepEqual(bagdad.osrmCheck.highwayCoverage, {
    ref: 'AZ-97', matchedMeters: 17525, totalStepMeters: 35495, share: 17525 / 35495,
  });
  const edge = await check('AZ', 'US 93', [25, 'AZ 97; US-93; US 93'], [50, ' us - 93 '], [25]);
  assert.equal(edge.status, 'ready');
  assert.equal(edge.osrmCheck.highwayCoverage.share, 0.75);
  assert.equal((await check('AZ', 'US 93', [74, 'US-93'], [26])).status, 'needs_review');
  for (const state of ['AZ', 'CA', 'CO', 'NV', 'UT']) {
    assert.equal((await check(state, state + '-278', [100, 'SR 278'])).status, 'ready');
    for (const ref of [undefined, 'US 930', 'US 193', 'US 93A', 'SR 93', 'BUS 93', 'US 93 North']) {
      const miss = await check(state, 'US 93', [100, ref]);
      assert.equal(miss.status, 'needs_review', ref);
      assert.equal(miss.osrmCheck.highwayCoverage.share, 0);
    }
  }
  const pair = await check('AZ', 'AZ-261 / AZ-273', [75, 'SR 261; AZ 273; AZ-261'], [25]);
  assert.equal(pair.status, 'ready');
  assert.deepEqual(pair.osrmCheck.highwayCoverage, {
    ref: 'AZ-261 / AZ-273', matchedMeters: 75, totalStepMeters: 100, share: 0.75, missingRefs: [],
  });
  const below = await check('AZ', 'AZ-261/AZ-273', [74, 'SR 261; SR 273'], [26]);
  assert.equal(below.status, 'needs_review');
  assert.equal(below.osrmCheck.highwayCoverage.share, 0.74);
  const itinerary = 'AZ-177 / AZ-77 / US-60';
  assert.equal((await check('AZ', itinerary, [25, 'SR 177'], [25, 'AZ 77'], [25, 'US 60'], [25])).status, 'ready');
  const missing = await check('AZ', itinerary, [100, 'US 60'], [0, 'SR 177'], [1, 'AZ 77A']);
  assert.equal(missing.status, 'needs_review');
  assert.deepEqual(missing.blockers, []);
  assert.deepEqual(missing.warnings, ['osrm_issue:highway_coverage_review:' + itinerary]);
  assert.deepEqual(missing.osrmCheck.highwayCoverage.missingRefs, ['AZ-177', 'AZ-77']);
  assert.equal((await check('FR', itinerary, [100])).osrmCheck.highwayCoverage, null);
  for (const highway of [undefined, 'AZ-177 / Historic Highway', 'AZ-77/', 'US 93; AZ 97', 'Historic Highway']) {
    const multi = await check('AZ', highway, [100, 'US 60']);
    assert.equal(multi.status, 'ready');
    assert.equal(multi.osrmCheck.highwayCoverage, null);
  }
  assert.equal((await check('FR', 'US 93', [100])).status, 'ready');
  assert.equal(normalizeCandidateList([{ details: { highway: 'AZ-97' } }])[0].highway, 'AZ-97');
});

test('OSRM reviews an unmarked out-and-back at a via point only with two long reversed steps', async () => {
  const via = { lat: 38.54, lng: -120.2 };
  const junction = { lat: 38.531, lng: -120.2 };
  const candidate = makeCandidate({ state: 'CA', start: osrmStart, end: osrmEnd, via: [via] });
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const step = (distance: number, point?: typeof via) => ({
    distance, maneuver: { type: 'continue', location: point && [point.lng, point.lat] },
  });
  const check = async (out = 1083, back = 1083, start = via, end: typeof via | null = junction, short = false) => {
    const legs = [
      { steps: [step(3500, osrmStart), step(out, junction), step(0, via)] },
      { steps: [step(0, via), ...(short ? [step(10, via)] : []), step(back, start), step(4000, end ?? undefined), step(0, osrmEnd)] },
    ];
    const waypoints = [osrmSnaps[0], { location: [via.lng, via.lat], distance: 0 }, osrmSnaps[1]];
    const geometry = encodePolyline5([osrmStart, junction, via, junction, via, osrmEnd]);
    const { results } = await validateCandidates([candidate], existing, { liveOsrm: true }, async () =>
      Response.json({ code: 'Ok', routes: [{ ...osrmRoute, geometry, legs }], waypoints }));
    return results[0];
  };
  const result = await check();
  assert.equal(result.status, 'needs_review');
  assert.equal(result.osrmCheck.uTurns, 0);
  assert.deepEqual(result.warnings, ['osrm_issue:via_backtrack_review:1']);
  assert.deepEqual(result.blockers, []);
  assert.equal((await check(500, 500, via, { ...junction, lat: 38.53126 })).status, 'needs_review');
  for (const ordinary of [
    await check(499, 1083), await check(1083, 499),
    await check(1083, 1083, { ...via, lat: 38.54028 }),
    await check(1083, 1083, via, { ...junction, lat: 38.53128 }),
    await check(1083, 1083, via, null), await check(1083, 1083, via, junction, true),
  ]) assert.equal(ordinary.status, 'ready');
});

test('US 89 rider evidence accepts only the reviewed Arizona itinerary on Riders Share', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const url = 'https://www.riders-share.com/blog/article/top-10-motorcycle-rides-in-arizona';
  for (const source of [url, new URL(url).origin, url + '?other', url + '-other']) {
    const route = makeCandidate({ state: 'AZ', sources: [source] });
    assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, source === url);
  }
});

test('a publication hold survives normalization and passing Commons and OSRM checks', async () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const publicationHold = 'Awaiting road access confirmation';
  const [candidate] = normalizeCandidateList([makeCandidate({
    state: 'MA', start: osrmStart, end: osrmEnd, photos: ['File:Road.jpg'], publicationHold,
  })]);
  assert.equal(candidate.publicationHold, publicationHold);
  assert.equal(evaluateCandidateOffline({ ...candidate, publicationHold: null }, existing).status, 'ready');
  assert.equal(evaluateCandidateOffline(candidate, existing).status, 'needs_review');
  const { results } = await validateCandidates([candidate], existing, { liveCommons: true, liveOsrm: true },
    async (url: URL) => {
      if (url.hostname === 'router.project-osrm.org') {
        return Response.json({ code: 'Ok', routes: [osrmRoute], waypoints: osrmSnaps });
      }
      const extmetadata = { LicenseShortName: { value: 'Public domain' } };
      const imageinfo = [{ mime: 'image/jpeg', width: 1200, height: 900, extmetadata }];
      return Response.json({ query: { pages: { '1': { title: 'File:Road.jpg', imageinfo } } } });
    });
  assert.equal(results[0].osrmCheck.ok, true);
  assert.equal(results[0].commonsChecks[0].ok, true);
  assert.deepEqual(results[0].warnings, ['publication_hold']);
  assert.deepEqual(results[0].blockers, []);
  assert.equal(results[0].status, 'needs_review');
});

test('Turkish coastal motorcycle sources qualify only at the four exact reviewed URLs', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const urls = [
    'https://tornanty.com/motorcycle-routes/cilician-coast/alanya-gazipasa-anamur-silifke-motorcycle-ride',
    'https://motorider.tr/rotalar/amasra-sinop-sahil-yolu/',
    'https://turkeyroads.com/routes/black-sea/sinop-gerze-samsun/',
    'https://dayimotor.com.tr/bolgeler/fethiye-motosiklet-servisi',
  ];
  for (const url of urls) {
    const route = makeCandidate({ state: 'TR', sources: [url], photos: ['File:Coast.jpg'] });
    assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, true, url);
    assert.equal(evaluateCandidateOffline(route, existing).status, 'ready', url);
    const toggledSlash = url.endsWith('/') ? url.slice(0, -1) : url + '/';
    const parsed = new URL(url);
    const spoofedHost = url.replace(parsed.hostname, parsed.hostname + '.example');
    const otherPort = url.replace(parsed.origin, `${parsed.protocol}//${parsed.hostname}:443`);
    for (const lookalike of [
      parsed.origin + '/',
      toggledSlash,
      url + '?ref=1',
      url + '#coast',
      url + '/extra',
      url + ' ',
      ' ' + url,
      url.toUpperCase(),
      url.replace('https:', 'http:'),
      spoofedHost,
      otherPort,
      url.replace('https://', 'https://user@'),
      url.replace(parsed.pathname, '/other/path'),
    ]) {
      assert.equal(hasRiderSource([lookalike]), false, lookalike);
    }
  }
});

test('Turkish Aegean motorcycle sources qualify only at the two exact reviewed URLs', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const wikilocUrl =
    'https://tr.wikiloc.com/motorsikletcilik-rotalari/kusadasi-davutlar-kursunlu-manastiri-guzelcamli-milli-parki-213741567';
  const youtubeUrl = 'https://www.youtube.com/watch?v=S7a1p-U_Y78';

  for (const url of [wikilocUrl, youtubeUrl]) {
    const route = makeCandidate({ state: 'TR', sources: [url], photos: ['File:Aegean.jpg'] });
    const result = evaluateCandidateOffline(route, existing);
    assert.equal(result.hasRiderSource, true, url);
    assert.equal(result.status, 'ready', url);
  }

  for (const lookalike of [
    'https://tr.wikiloc.com/',
    wikilocUrl + '/',
    wikilocUrl + '?ref=1',
    wikilocUrl + '#route',
    wikilocUrl + '/extra',
    wikilocUrl + ' ',
    ' ' + wikilocUrl,
    wikilocUrl.toUpperCase(),
    wikilocUrl.replace('https:', 'http:'),
    wikilocUrl.replace('tr.wikiloc.com', 'www.wikiloc.com'),
    wikilocUrl.replace('tr.wikiloc.com', 'wikiloc.com'),
    wikilocUrl.replace('tr.wikiloc.com', 'tr.wikiloc.com.example'),
    wikilocUrl.replace('tr.wikiloc.com', 'tr.wikiloc.com:443'),
    wikilocUrl.replace('https://', 'https://user@'),
    wikilocUrl.replace('213741567', '213741568'),
    wikilocUrl.replace('/motorsikletcilik-rotalari/', '/other/'),
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }

  for (const lookalike of [
    youtubeUrl + '&t=1',
    youtubeUrl + '#part',
    youtubeUrl + ' ',
    ' ' + youtubeUrl,
    youtubeUrl.toLowerCase(),
    youtubeUrl.replace('https:', 'http:'),
    youtubeUrl.replace('www.', ''),
    youtubeUrl.replace('.com/', '.com:443/'),
    youtubeUrl.replace('www.', 'user@www.'),
    youtubeUrl.replace('youtube.com', 'youtube.com.example'),
    'https://youtu.be/S7a1p-U_Y78',
    'https://www.youtube.com/embed/S7a1p-U_Y78',
    'https://www.youtube.com/watch?v=01234567890',
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }
});

test('Dutch Veluwe and national rider context sources qualify only at the three exact reviewed URLs', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const urls = [
    'https://app-ms-portal-prd.azurewebsites.net/nl-nl/blog/routes/motorrijden-op-de-veluwe/',
    'https://stradamotoren.nl/blog/dwars-over-de-veluwe-motorroute/',
    'https://www.motorcamping.eu/motorroutes/nederland',
  ];
  for (const url of urls) {
    const route = makeCandidate({ state: 'NL', sources: [url], photos: ['File:Veluwe.jpg'] });
    assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, true, url);
    assert.equal(evaluateCandidateOffline(route, existing).status, 'ready', url);
    const toggledSlash = url.endsWith('/') ? url.slice(0, -1) : url + '/';
    const parsed = new URL(url);
    const spoofedHost = url.replace(parsed.hostname, parsed.hostname + '.example');
    const otherPort = url.replace(parsed.origin, `${parsed.protocol}//${parsed.hostname}:443`);
    for (const lookalike of [
      parsed.origin + '/',
      toggledSlash,
      url + '?ref=1',
      url + '#veluwe',
      url + '/extra',
      url + ' ',
      ' ' + url,
      url.toUpperCase(),
      url.replace('https:', 'http:'),
      spoofedHost,
      otherPort,
      url.replace('https://', 'https://user@'),
      url.replace(parsed.pathname, '/other/path'),
    ]) {
      assert.equal(hasRiderSource([lookalike]), false, lookalike);
    }
  }
});

test('Visit Noord-Limburg motorcycle source qualifies only at the exact reviewed URL', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const url =
    'https://www.visitnoordlimburg.nl/nl/noord-limburg-op-de-motor-mooie-routes-en-verrassende-tussenstops';
  const route = makeCandidate({ state: 'NL', sources: [url], photos: ['File:Limburg.jpg'] });
  const result = evaluateCandidateOffline(route, existing);
  assert.equal(result.hasRiderSource, true, url);
  assert.equal(result.status, 'ready', url);
  for (const lookalike of [
    'https://www.visitnoordlimburg.nl/',
    url + '/',
    url + '/extra',
    url + '?ref=1',
    url + '#arcen',
    url + ' ',
    ' ' + url,
    url.toUpperCase(),
    url.replace('https:', 'http:'),
    url.replace('www.', ''),
    url.replace('visitnoordlimburg.nl', 'visitnoordlimburg.nl.example'),
    url.replace('visitnoordlimburg.nl', 'visitnoordlimburg.nl:443'),
    url.replace('https://', 'https://user@'),
    url.replace('/nl/', '/en/'),
    url.replace('tussenstops', 'tussenstop'),
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }
});

test('Motorrijders.nl Hummelo regional source qualifies only at the exact reviewed URL', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const url = 'https://motorrijders.nl/stories/pitstop/landgezant-3-achterhoek/';
  const route = makeCandidate({ state: 'NL', sources: [url], photos: ['File:Achterhoek.jpg'] });
  const result = evaluateCandidateOffline(route, existing);
  assert.equal(result.hasRiderSource, true, url);
  assert.equal(result.status, 'ready', url);
  for (const lookalike of [
    'https://motorrijders.nl/',
    url.slice(0, -1),
    url + 'extra',
    url + '?ref=1',
    url + '#hummelo',
    url + ' ',
    ' ' + url,
    url.toUpperCase(),
    url.replace('https:', 'http:'),
    url.replace('motorrijders.nl', 'www.motorrijders.nl'),
    url.replace('motorrijders.nl', 'motorrijders.nl.example'),
    url.replace('motorrijders.nl', 'motorrijders.nl:443'),
    url.replace('https://', 'https://user@'),
    url.replace('/stories/pitstop/', '/stories/other/'),
    url.replace('landgezant-3-achterhoek', 'landgezant-4-achterhoek'),
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }
});

test('Dutch Middelbeers and Baarle/Chaam regional motorcycle sources qualify only at the two exact reviewed URLs', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const kempenUrl = 'https://www.motor.nl/motorroutes/40-kempen-route/';
  const baarleUrl = 'https://motorroutes.nl/routes/dongen-baarle-nassau-f3ff008c';

  for (const url of [kempenUrl, baarleUrl]) {
    const route = makeCandidate({ state: 'NL', sources: [url], photos: ['File:Brabant.jpg'] });
    const result = evaluateCandidateOffline(route, existing);
    assert.equal(result.hasRiderSource, true, url);
    assert.equal(result.status, 'ready', url);
  }

  for (const lookalike of [
    'https://www.motor.nl/',
    kempenUrl.slice(0, -1),
    kempenUrl + 'extra',
    kempenUrl + '?ref=1',
    kempenUrl + '#kempen',
    kempenUrl + ' ',
    ' ' + kempenUrl,
    kempenUrl.toUpperCase(),
    kempenUrl.replace('https:', 'http:'),
    kempenUrl.replace('www.', ''),
    kempenUrl.replace('motor.nl', 'motor.nl.example'),
    kempenUrl.replace('motor.nl', 'motor.nl:443'),
    kempenUrl.replace('https://', 'https://user@'),
    kempenUrl.replace('/motorroutes/', '/other/'),
    kempenUrl.replace('40-kempen-route', '41-kempen-route'),
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }

  for (const lookalike of [
    'https://motorroutes.nl/',
    baarleUrl + '/',
    baarleUrl + '/extra',
    baarleUrl + '?ref=1',
    baarleUrl + '#baarle',
    baarleUrl + ' ',
    ' ' + baarleUrl,
    baarleUrl.toUpperCase(),
    baarleUrl.replace('https:', 'http:'),
    baarleUrl.replace('motorroutes.nl', 'www.motorroutes.nl'),
    baarleUrl.replace('motorroutes.nl', 'motorroutes.nl.example'),
    baarleUrl.replace('motorroutes.nl', 'motorroutes.nl:443'),
    baarleUrl.replace('https://', 'https://user@'),
    baarleUrl.replace('/routes/', '/other/'),
    baarleUrl.replace('f3ff008c', 'f3ff008d'),
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }
});

test('CanyonChasers motorcycle guides qualify only at the exact reviewed URLs', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const urls = [
    'https://www.canyonchasers.net/maps/?id=36',
    'https://www.canyonchasers.net/maps/?id=44',
    'https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/',
  ];
  for (const url of urls) {
    const route = makeCandidate({ state: 'UT', sources: [url] });
    assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, true, url);
    assert.equal(evaluateCandidateOffline(route, existing).status, 'ready', url);
  }
  for (const lookalike of [
    'https://www.canyonchasers.net/maps/?id=37',
    'https://www.canyonchasers.net/maps/?id=360',
    'https://www.canyonchasers.net/maps/?id=45',
    'https://www.canyonchasers.net/maps/?id=440',
    'https://canyonchasers.net/maps/?id=36',
    'https://canyonchasers.net/maps/?id=44',
    'https://www.canyonchasers.net.example/maps/?id=36',
    'https://www.canyonchasers.net.example/maps/?id=44',
    'https://www.canyonchasers.net/maps/?id=36&other=1',
    'https://www.canyonchasers.net/maps/?id=44&other=1',
    'https://www.canyonchasers.net/maps/?id=36#top',
    'https://www.canyonchasers.net/maps/?id=44#top',
    'https://www.canyonchasers.net/maps/?id=36/',
    'https://www.canyonchasers.net/maps/?id=44/',
    'http://www.canyonchasers.net/maps/?id=36',
    'http://www.canyonchasers.net/maps/?id=44',
    'https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road',
    'https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/?ref=1',
    'https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/#top',
    'https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/extra',
    'https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/ ',
    ' https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/',
    'https://canyonchasers.com/maps/ut-25-fishlake-loop-road/',
    'https://www.canyonchasers.com.example/maps/ut-25-fishlake-loop-road/',
    'https://www.canyonchasers.com:443/maps/ut-25-fishlake-loop-road/',
    'https://user@www.canyonchasers.com/maps/ut-25-fishlake-loop-road/',
    'https://www.canyonchasers.com/maps/ut-24-other/',
    'http://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/',
    'HTTPS://WWW.CANYONCHASERS.COM/MAPS/UT-25-FISHLAKE-LOOP-ROAD/',
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }
});

test('bestbikingroads.de Huntington Canyon source qualifies only at the exact reviewed URL', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const url = 'https://bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington';
  const route = makeCandidate({ state: 'UT', sources: [url] });
  assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, true, url);
  assert.equal(evaluateCandidateOffline(route, existing).status, 'ready', url);
  for (const lookalike of [
    url + '/extra',
    url + '/',
    url + '?ref=1',
    url + '#top',
    'https://bestbikingroads.de.example/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington',
    'https://sub.bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington',
    'https://www.bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington',
    'https://bestbikingroads.de:443/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington',
    'https://user@bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington',
    'http://bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington',
    'https://bestbikingroads.de/',
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }
});

test('Law Tigers Saguaro National Park source qualifies only at the exact reviewed URL', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const url = 'https://lawtigers.com/a-motorcycle-tour-of-tucsons-saguaro-national-park/';
  const route = makeCandidate({ state: 'AZ', sources: [url] });
  assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, true, url);
  assert.equal(evaluateCandidateOffline(route, existing).status, 'ready', url);
  for (const lookalike of [
    url.slice(0, -1),
    url + 'extra',
    url + '?ref=1',
    url + '#top',
    url.replace('https:', 'http:'),
    url.replace('lawtigers.com', 'www.lawtigers.com'),
    url.replace('lawtigers.com', 'lawtigers.com.example'),
    url.replace('lawtigers.com', 'lawtigers.com:443'),
    url.replace('https://', 'https://user@'),
    'https://lawtigers.com/',
  ]) {
    assert.equal(hasRiderSource([lookalike]), false, lookalike);
  }
});

test('OSRM reviews extreme detours against the ordered waypoint chain while preserving winding, loop, and short routes', async () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const densify = (points: Array<{ lat: number; lng: number }>, stepsPerLeg = 8) => {
    const out = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      for (let s = 1; s <= stepsPerLeg; s++) {
        const t = s / stepsPerLeg;
        out.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
      }
    }
    return out;
  };
  const chainMeters = (points: Array<{ lat: number; lng: number }>) => {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const toRad = (d: number) => (d * Math.PI) / 180;
      const dLat = toRad(points[i].lat - points[i - 1].lat);
      const dLng = toRad(points[i].lng - points[i - 1].lng);
      const s =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(points[i - 1].lat)) * Math.cos(toRad(points[i].lat)) * Math.sin(dLng / 2) ** 2;
      total += 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(s)));
    }
    return total;
  };
  const run = async (
    pts: Array<{ lat: number; lng: number }>,
    distance: number,
    options: { snapOffset?: number; uTurn?: boolean } = {},
  ) => {
    const candidate = makeCandidate({
      state: 'AZ',
      start: pts[0],
      via: pts.slice(1, -1),
      end: pts[pts.length - 1],
    });
    const geometry = encodePolyline5(densify(pts));
    const legs = pts.slice(1).map((_, idx) => ({
      steps: [{
        distance: distance / (pts.length - 1),
        maneuver: { type: idx === 0 && options.uTurn ? 'uturn' : 'continue' },
      }],
    }));
    const waypoints = pts.map((p, idx) => ({
      location: [p.lng, p.lat],
      distance: idx === 0 ? (options.snapOffset ?? 0) : 0,
    }));
    const { results } = await validateCandidates([candidate], existing, { liveOsrm: true }, async () =>
      Response.json({ code: 'Ok', routes: [{ geometry, distance, duration: 3600, legs }], waypoints }));
    return { result: results[0], geometry };
  };

  // Observed Prescott extreme detour (~44.76 km straight-line chain, 330182.4 m OSRM distance -> ~7.38x -> 7x).
  const prescott = [
    { lat: 34.537173, lng: -112.463293 },
    { lat: 34.414099, lng: -112.433997 },
    { lat: 34.234966, lng: -112.390152 },
    { lat: 34.166383, lng: -112.312055 },
  ];
  const { result: detour, geometry: prescottGeom } = await run(prescott, 330182.4);
  assert.equal(detour.status, 'needs_review');
  assert.deepEqual(detour.blockers, []);
  assert.deepEqual(detour.osrmCheck.issues, ['extreme_detour_review:7x']);
  assert.deepEqual(detour.warnings, ['osrm_issue:extreme_detour_review:7x']);
  assert.equal(detour.polyline, prescottGeom);

  // Other warnings and blockers are preserved alongside extreme_detour_review.
  const { result: combined } = await run(prescott, 330182.4, { snapOffset: 300, uTurn: true });
  assert.equal(combined.status, 'rejected');
  assert.deepEqual(combined.warnings, [
    'osrm_issue:extreme_detour_review:7x',
    'osrm_issue:uturns:1',
  ]);
  assert.deepEqual(combined.blockers, ['osrm_issue:snap_exceeds_250m:300m']);

  // Normal winding route stays ready (including right at 4x).
  const prescottChain = chainMeters(prescott);
  assert.equal((await run(prescott, prescottChain * 2.5)).result.status, 'ready');
  assert.equal((await run(prescott, prescottChain * 4)).result.status, 'ready');
  assert.equal((await run(prescott, prescottChain * 4 + 1)).result.status, 'needs_review');

  // Loop with identical start/end uses ordered via chain, not endpoint distance.
  const loop = [
    { lat: 34.10, lng: -112.10 },
    { lat: 34.16, lng: -112.10 },
    { lat: 34.16, lng: -112.04 },
    { lat: 34.10, lng: -112.04 },
    { lat: 34.10, lng: -112.10 },
  ];
  const loopChain = chainMeters(loop);
  assert.equal((await run(loop, loopChain * 1.4)).result.status, 'ready');
  const { result: loopDetour } = await run(loop, loopChain * 5);
  assert.equal(loopDetour.status, 'needs_review');
  assert.deepEqual(loopDetour.warnings, ['osrm_issue:extreme_detour_review:5x']);

  // Short route whose ratio exceeds 4x but whose excess is <= 10,000 m stays ready.
  const shortRoute = [
    { lat: 34.1000, lng: -112.1000 },
    { lat: 34.1090, lng: -112.1000 },
  ];
  const shortChain = chainMeters(shortRoute); // ~1,001 m
  assert.equal((await run(shortRoute, shortChain * 9)).result.status, 'ready');
  assert.equal((await run(shortRoute, shortChain + 10_000)).result.status, 'ready');
  const { result: shortDetour } = await run(shortRoute, shortChain + 10_001);
  assert.equal(shortDetour.status, 'needs_review');
  assert.equal(shortDetour.warnings.some((w: string) => w.startsWith('osrm_issue:extreme_detour_review:')), true);
});

test('RM-001 accepts only the reviewed Motorcycle Mojo Arizona itinerary', () => {
  const article = 'https://motorcyclemojo.com/2010/03/riding-arizona/';
  assert.ok(hasRiderSource([article]));
  for (const other of ['https://motorcyclemojo.com/', article + 'other', article.replace('2010', '2011')]) {
    assert.equal(hasRiderSource([other]), false);
  }
});

test('Nevada Rider reviewed sources qualify only at the exact reviewed URLs in validator and reconciler', () => {
  const existing = buildExistingIndex({ hasCompleteLiveIndex: true });
  const cases = [
    { id: 'nv-secret-pass', title: 'Secret Pass', url: 'https://nevadarider.com/rides-secret-pass/', hash: '#secret-pass' },
    { id: 'nv-paradise-valley', title: 'Paradise Valley', url: 'https://nevadarider.com/rides-paradise-valley/', hash: '#paradise-valley' },
    { id: 'nv-jiggs', title: 'Jiggs', url: 'https://nevadarider.com/rides-jiggs/', hash: '#jiggs' },
  ];

  // Existing rider domains stay recognized in both scripts.
  const domainUrl = 'https://motorcycleroads.com/synthetic-canyon';
  assert.equal(hasRiderSource([domainUrl]), true, domainUrl);
  assert.equal(reconcileHasRiderSource([domainUrl]), true, domainUrl);

  for (const { id, title, url, hash } of cases) {
    const route = makeCandidate({ state: 'NV', sources: [url] });

    assert.equal(hasRiderSource([url]), true, url);
    assert.equal(reconcileHasRiderSource([url]), true, url);
    assert.equal(evaluateCandidateOffline(route, existing).hasRiderSource, true, url);
    assert.equal(evaluateCandidateOffline(route, existing).status, 'ready', url);

    const index = buildSafePublicLiveIndex([{ id, title, state: 'NV', sources: [url] }], {
      complete: true,
    });
    assert.equal(index.routes[0].hasRiderSource, true, url);

    for (const lookalike of [
      'https://nevadarider.com/',
      url.slice(0, -1),
      url + 'extra',
      url + '?ref=1',
      url + hash,
      url + ' ',
      ' ' + url,
      url.toUpperCase(),
      url.replace('https:', 'http:'),
      url.replace('nevadarider.com', 'www.nevadarider.com'),
      url.replace('nevadarider.com', 'nevadarider.com.example'),
      url.replace('nevadarider.com', 'nevadarider.com:443'),
      url.replace('https://', 'https://user@'),
      url.replace(/\/rides-[^/]+\/$/, '/rides-other/'),
    ]) {
      assert.equal(hasRiderSource([lookalike]), false, `validator: ${lookalike}`);
      assert.equal(reconcileHasRiderSource([lookalike]), false, `reconciler: ${lookalike}`);
    }
  }
});
