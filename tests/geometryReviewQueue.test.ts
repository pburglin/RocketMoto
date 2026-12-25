import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BASE_URL,
  buildGeometryReviewQueue,
  buildPublicRouteUrl,
  formatReviewQueueMarkdown,
  parseArgs,
} from '../scripts/geometry-review-queue.mjs';

function makeRoute(overrides: Record<string, unknown> = {}) {
  return {
    id: 'route-1',
    title: 'Sample Route',
    state: 'AZ',
    start: { lat: 34.0, lng: -111.0 },
    end: { lat: 34.5, lng: -111.0 },
    waypointCount: 3,
    surface: 'paved',
    difficulty: 'Moderate',
    distanceKm: 60,
    durationMinutes: 60,
    hasStageRow: true,
    stageAligned: true,
    hasCache: true,
    cacheAligned: true,
    photoCount: 2,
    hasRiderSource: true,
    trailVerified: false,
    isBaseline: false,
    tags: [],
    ...overrides,
  };
}

function makeFlagged(overrides: Record<string, unknown> = {}) {
  return {
    id: 'route-1',
    title: 'Sample Route',
    state: 'AZ',
    surface: 'paved',
    difficulty: 'Moderate',
    isTrail: false,
    trailVerified: false,
    hasStageRow: true,
    distanceKm: 60,
    cacheDistanceKm: 60,
    decodedKm: 60,
    decodedPoints: 120,
    detourRatio: null,
    straightLineChainKm: null,
    orderedChainDetourRatio: null,
    flags: ['waypoint_miss_gt_250m'],
    ...overrides,
  };
}

function makeSnapshot(routes: Record<string, unknown>[], flagged: Record<string, unknown>[]) {
  return {
    generatedAt: '2026-12-25T00:00:00.000Z',
    mode: 'live_public_anon',
    liveIndex: {
      schemaVersion: 1,
      source: 'public_get_routes',
      complete: true,
      routeCount: routes.length,
      routes,
    },
    liveSummary: {
      geometryAudit: {
        flaggedCount: flagged.length,
        flagged,
      },
    },
  };
}

test('ranks dirt and loops before other findings, then sorts by severity', () => {
  const routes = [
    makeRoute({
      id: 'paved-missing',
      title: 'Paved Missing Polyline',
      surface: 'paved',
      difficulty: 'Moderate',
    }),
    makeRoute({
      id: 'loop-low',
      title: 'Paved Loop Low',
      surface: 'paved',
      tags: ['loop'],
    }),
    makeRoute({
      id: 'loop-high',
      title: 'Closed Endpoint Loop',
      surface: 'paved',
      start: { lat: 34.2, lng: -111.5 },
      end: { lat: 34.201, lng: -111.501 },
    }),
    makeRoute({
      id: 'dirt-low',
      title: 'Unverified Gravel Trail',
      surface: 'gravel',
      difficulty: 'Moderate',
    }),
    makeRoute({
      id: 'dirt-critical',
      title: 'Backcountry Extreme Detour',
      surface: 'mixed',
      difficulty: 'Backcountry',
      tags: ['dirt'],
    }),
    makeRoute({
      id: 'dirt-loop-high',
      title: 'Collapsed Dirt Loop',
      surface: 'gravel',
      tags: ['dirt', 'loop'],
    }),
    makeRoute({
      id: 'dirt-loop-critical',
      title: 'FR 300 Dirt Loop',
      surface: 'mixed',
      start: { lat: 34.3, lng: -110.9 },
      end: { lat: 34.3005, lng: -110.9005 },
    }),
  ];

  const flagged = [
    makeFlagged({
      id: 'paved-missing',
      title: 'Paved Missing Polyline',
      flags: ['missing_polyline'],
    }),
    makeFlagged({
      id: 'loop-low',
      title: 'Paved Loop Low',
      flags: ['custom_loop_check'],
    }),
    makeFlagged({
      id: 'loop-high',
      title: 'Closed Endpoint Loop',
      flags: ['google_maps_collapsed_loop'],
    }),
    makeFlagged({
      id: 'dirt-low',
      title: 'Unverified Gravel Trail',
      surface: 'gravel',
      isTrail: true,
      flags: ['trail_unverified'],
    }),
    makeFlagged({
      id: 'dirt-critical',
      title: 'Backcountry Extreme Detour',
      surface: 'mixed',
      difficulty: 'Backcountry',
      isTrail: true,
      flags: ['extreme_detour_review:7x', 'waypoint_miss_gt_250m'],
    }),
    makeFlagged({
      id: 'dirt-loop-high',
      title: 'Collapsed Dirt Loop',
      surface: 'gravel',
      isTrail: true,
      flags: ['google_maps_collapsed_loop'],
    }),
    makeFlagged({
      id: 'dirt-loop-critical',
      title: 'FR 300 Dirt Loop',
      surface: 'mixed',
      isTrail: true,
      flags: ['rim_road_fr300_excessive_length'],
    }),
  ];

  const report = buildGeometryReviewQueue(makeSnapshot(routes, flagged));

  assert.equal(report.totalRoutesInIndex, 7);
  assert.equal(report.totalFlagged, 7);
  assert.deepEqual(report.countsByPriority, {
    dirtAndLoop: 2,
    dirt: 2,
    loop: 2,
    other: 1,
  });
  assert.deepEqual(report.countsBySeverity, {
    critical: 3,
    high: 2,
    medium: 0,
    low: 2,
  });

  assert.deepEqual(
    report.queue.map((item) => item.id),
    [
      'dirt-loop-critical',
      'dirt-loop-high',
      'dirt-critical',
      'dirt-low',
      'loop-high',
      'loop-low',
      'paved-missing',
    ],
  );
  assert.deepEqual(
    report.queue.map((item) => item.rank),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.equal(report.queue[0].priorityGroup, 'dirt_and_loop');
  assert.equal(report.queue[0].isDirt, true);
  assert.equal(report.queue[0].isLoop, true);
  assert.equal(report.queue[0].severity, 'critical');
  assert.equal(report.queue[6].priorityGroup, 'other');
  assert.equal(report.queue[6].severity, 'critical');
});

test('emits encoded public route links and human-readable issue reasons', () => {
  const routes = [
    makeRoute({
      id: 'az/route 123',
      title: 'Canyon & Ridge',
      state: 'AZ',
      surface: 'paved',
    }),
  ];
  const flagged = [
    makeFlagged({
      id: 'az/route 123',
      title: 'Canyon & Ridge',
      flags: [
        'decoded_vs_declared_mismatch:28.3%',
        'high_detour_ratio:2.45x',
        'extreme_detour_review:7x',
        'future_flag_xyz',
      ],
    }),
  ];

  const report = buildGeometryReviewQueue(makeSnapshot(routes, flagged));
  const item = report.queue[0];

  assert.equal(report.baseUrl, DEFAULT_BASE_URL);
  assert.equal(item.publicUrl, 'https://rocketmoto.us/routes/az%2Froute%20123');
  assert.equal(item.severity, 'critical');
  assert.deepEqual(item.flags, [
    'extreme_detour_review:7x',
    'high_detour_ratio:2.45x',
    'decoded_vs_declared_mismatch:28.3%',
    'future_flag_xyz',
  ]);
  assert.equal(
    item.reasons[0],
    'Extreme detour relative to ordered waypoint chain (7x straight-line chain distance).',
  );
  assert.equal(
    item.reasons[1],
    'High detour ratio relative to straight-line endpoints (2.45x).',
  );
  assert.equal(
    item.reasons[2],
    'Decoded track length differs from declared route distance by 28.3%.',
  );
  assert.equal(item.reasons[3], 'Unclassified geometry flag: future_flag_xyz.');
  assert.equal(
    buildPublicRouteUrl('abc 123', 'https://preview.rocketmoto.us'),
    'https://preview.rocketmoto.us/routes/abc%20123',
  );
});

test('never leaks private fields, descriptions, notes, coordinates, or polylines', () => {
  const routes = [
    makeRoute({
      id: 'privacy-test',
      title: 'Privacy Route',
      created_by: '00000000-0000-0000-0000-000000000099',
      email: 'rider@example.invalid',
      description: 'Private rider description',
      notes: 'secret-note',
      polyline: 'encoded_secret_polyline',
    }),
  ];
  const flagged = [
    makeFlagged({
      id: 'privacy-test',
      title: 'Privacy Route',
      created_by: '00000000-0000-0000-0000-000000000099',
      notes: 'flagged-secret-note',
      flags: ['waypoint_miss_gt_250m'],
    }),
  ];

  const report = buildGeometryReviewQueue(makeSnapshot(routes, flagged));
  const serialized = JSON.stringify(report);

  for (const forbidden of [
    'created_by',
    'rider@example.invalid',
    'Private rider description',
    'secret-note',
    'flagged-secret-note',
    'encoded_secret_polyline',
    '"start":',
    '"end":',
  ]) {
    assert.equal(serialized.includes(forbidden), false, `output leaked ${forbidden}`);
  }
});

test('supports empty flagged list and markdown formatting', () => {
  const emptyReport = buildGeometryReviewQueue(makeSnapshot([makeRoute()], []));
  assert.equal(emptyReport.totalRoutesInIndex, 1);
  assert.equal(emptyReport.totalFlagged, 0);
  assert.deepEqual(emptyReport.queue, []);
  assert.match(formatReviewQueueMarkdown(emptyReport), /No flagged routes\./);

  const populated = buildGeometryReviewQueue(
    makeSnapshot(
      [makeRoute({ id: 'r1', title: 'Rim | Road', surface: 'gravel', tags: ['loop'] })],
      [makeFlagged({ id: 'r1', title: 'Rim | Road', surface: 'gravel', flags: ['waypoint_out_of_order'] })],
    ),
  );
  const md = formatReviewQueueMarkdown(populated);
  assert.match(md, /\[Rim \\\| Road\]\(https:\/\/rocketmoto\.us\/routes\/r1\)/);
  assert.match(md, /Dirt \+ Loop/);
  assert.match(md, /One or more waypoints cannot be matched in route order\./);
});

test('rejects malformed snapshots, mismatched IDs, invalid flags, and bad URLs', () => {
  assert.throws(() => buildGeometryReviewQueue(null), /snapshot must be a JSON object/);
  assert.throws(() => buildGeometryReviewQueue([]), /snapshot must be a JSON object/);
  assert.throws(() => buildGeometryReviewQueue({}), /liveSummary/);
  assert.throws(() => buildGeometryReviewQueue({ liveSummary: {} }), /geometryAudit/);
  assert.throws(
    () => buildGeometryReviewQueue({ liveSummary: { geometryAudit: { flagged: 'bad' } } }),
    /flagged/,
  );
  assert.throws(
    () => buildGeometryReviewQueue({ liveSummary: { geometryAudit: { flagged: [] } } }),
    /liveIndex/,
  );
  assert.throws(
    () =>
      buildGeometryReviewQueue({
        liveSummary: { geometryAudit: { flagged: [] } },
        liveIndex: { routes: {} },
      }),
    /liveIndex\.routes/,
  );

  // Flagged ID missing from liveIndex.routes
  assert.throws(
    () => buildGeometryReviewQueue(makeSnapshot([makeRoute({ id: 'a' })], [makeFlagged({ id: 'b' })])),
    /missing from liveIndex\.routes/,
  );

  // Duplicate IDs in liveIndex.routes and flagged
  assert.throws(
    () =>
      buildGeometryReviewQueue(
        makeSnapshot([makeRoute({ id: 'dup' }), makeRoute({ id: 'dup' })], []),
      ),
    /duplicate route id "dup" in liveIndex\.routes/,
  );
  assert.throws(
    () =>
      buildGeometryReviewQueue(
        makeSnapshot([makeRoute({ id: 'dup' })], [makeFlagged({ id: 'dup' }), makeFlagged({ id: 'dup' })]),
      ),
    /duplicate route id "dup" in liveSummary\.geometryAudit\.flagged/,
  );

  // Invalid coordinates and tags in liveIndex.routes
  assert.throws(
    () =>
      buildGeometryReviewQueue(
        makeSnapshot([makeRoute({ id: 'bad-coord', start: { lat: 99, lng: 0 } })], []),
      ),
    /start must be a valid/,
  );
  assert.throws(
    () =>
      buildGeometryReviewQueue(
        makeSnapshot([makeRoute({ id: 'bad-tags', tags: ['loop', 42] })], []),
      ),
    /tags must be an array of strings/,
  );

  // Invalid flags array and negative numbers
  assert.throws(
    () => buildGeometryReviewQueue(makeSnapshot([makeRoute()], [makeFlagged({ flags: [] })])),
    /non-empty array of strings/,
  );
  assert.throws(
    () => buildGeometryReviewQueue(makeSnapshot([makeRoute()], [makeFlagged({ flags: ['  '] })])),
    /non-empty string/,
  );
  assert.throws(
    () => buildGeometryReviewQueue(makeSnapshot([makeRoute()], [makeFlagged({ detourRatio: -1 })])),
    /finite number >= 0/,
  );
  assert.throws(
    () =>
      buildGeometryReviewQueue(
        makeSnapshot([makeRoute({ title: '' })], [makeFlagged({ title: '' })]),
      ),
    /must have a non-empty title/,
  );

  // Bad baseUrl
  assert.throws(
    () => buildGeometryReviewQueue(makeSnapshot([], []), { baseUrl: 'ftp://rocketmoto.us' }),
    /Malformed baseUrl/,
  );
  assert.throws(
    () => buildGeometryReviewQueue(makeSnapshot([], []), { baseUrl: 'https://user:pass@rocketmoto.us' }),
    /Malformed baseUrl/,
  );
  assert.throws(
    () => buildGeometryReviewQueue(makeSnapshot([], []), { baseUrl: 'https://rocketmoto.us/path' }),
    /Malformed baseUrl/,
  );
});

test('parseArgs validates required and optional CLI flags', () => {
  assert.deepEqual(parseArgs(['--input', 'snap.json', '--format', 'markdown', '--out', 'q.md']), {
    input: 'snap.json',
    out: 'q.md',
    format: 'markdown',
    baseUrl: DEFAULT_BASE_URL,
  });
  assert.throws(() => parseArgs([]), /Missing required input/);
  assert.throws(() => parseArgs(['--input', 'snap.json', '--format', 'csv']), /json" or "markdown"/);
  assert.throws(() => parseArgs(['--unknown']), /Unsupported argument/);
});

test('merges path-only issues and loop evidence without double counting shared findings', () => {
  const snapshot = makeSnapshot([makeRoute(), makeRoute({ id: 'second', title: 'Second' })], [makeFlagged()]);
  const pathAudit = { routes: [
    { id: 'route-1', isLoop: true, flags: ['waypoint_miss_gt_250m', 'endpoint_offset_gt_250m'] },
    { id: 'second', title: 'Second', flags: ['excessive_path_gap'] },
  ] };
  const result = buildGeometryReviewQueue({
    ...snapshot, liveSummary: { ...snapshot.liveSummary, pathAudit },
  });
  assert.equal(result.totalFlagged, 2);
  assert.equal(result.queue[0].isLoop, true);
  assert.deepEqual(result.queue[0].flags, ['endpoint_offset_gt_250m', 'waypoint_miss_gt_250m']);
  assert.equal(result.queue[1].id, 'second');
});
