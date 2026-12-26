import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DUP_ENDPOINT_METERS,
  classifyEndpointMatch,
  collectLiveDistanceMismatches,
  hasRiderSource,
  isEndpointDup,
  reconcileEntriesAgainstCatalog,
} from '../scripts/catalog-reconcile.mjs';
import { hasRiderSource as hasValidatorRiderSource } from '../scripts/catalog-validate-candidates.mjs';

const A = { lat: 34.1000, lng: -112.1000 };
const B = { lat: 34.2500, lng: -111.9500 };
const C = { lat: 35.4000, lng: -111.6000 };
const D = { lat: 35.5500, lng: -111.4000 };
// ~22 m north of A / B (well within 100 m DUP_ENDPOINT_METERS)
const A_NEAR = { lat: 34.1002, lng: -112.1000 };
const B_NEAR = { lat: 34.2502, lng: -111.9500 };
// ~500 m north of A (outside 100 m)
const A_FAR = { lat: 34.1045, lng: -112.1000 };

test('classifyEndpointMatch distinguishes forward, reverse, both (loop), and non-match', () => {
  const fwd = classifyEndpointMatch(A, B, A_NEAR, B_NEAR, DUP_ENDPOINT_METERS);
  assert.ok(fwd);
  assert.equal(fwd.direction, 'forward');
  assert.ok(fwd.matchedMaxMeters <= DUP_ENDPOINT_METERS);

  const rev = classifyEndpointMatch(A, B, B_NEAR, A_NEAR, DUP_ENDPOINT_METERS);
  assert.ok(rev);
  assert.equal(rev.direction, 'reverse');
  assert.ok(rev.matchedMaxMeters <= DUP_ENDPOINT_METERS);

  const loop = classifyEndpointMatch(A, A_NEAR, A_NEAR, A, DUP_ENDPOINT_METERS);
  assert.ok(loop);
  assert.equal(loop.direction, 'both');

  assert.equal(classifyEndpointMatch(A, B, A_FAR, B_NEAR, DUP_ENDPOINT_METERS), null);
  assert.equal(classifyEndpointMatch(null, B, A, B, DUP_ENDPOINT_METERS), null);
  assert.equal(classifyEndpointMatch({ lat: NaN, lng: -112 }, B, A, B, DUP_ENDPOINT_METERS), null);
  assert.equal(isEndpointDup(A, B, B_NEAR, A_NEAR), true);
  assert.equal(isEndpointDup(A, B, C, D), false);
});

test('reconcileEntriesAgainstCatalog emits row-level results for forward, reverse, loop, and unmatched without false clearance', () => {
  const entries = [
    {
      source: 'batch_a.sql',
      title: 'Synthetic Ridge Run',
      state: 'AZ',
      start: A,
      end: B,
      distanceKm: 22,
      hasRiderSource: true,
    },
    {
      source: 'batch_a.sql',
      title: 'Historical Renamed Westbound',
      state: 'AZ',
      start: B_NEAR,
      end: A_NEAR,
      distanceKm: 22,
      hasRiderSource: false,
    },
    {
      source: 'batch_b.sql',
      title: 'Synthetic Loop Track',
      state: 'UT',
      start: C,
      end: C,
      distanceKm: 30,
      hasRiderSource: true,
    },
    {
      source: 'batch_b.sql',
      title: 'Historical Unmatched With Ends',
      state: 'CO',
      start: C,
      end: D,
      distanceKm: 40,
      hasRiderSource: true,
    },
    {
      source: 'batch_b.sql',
      title: 'Historical Unmatched No Ends',
      state: 'NV',
      start: null,
      end: null,
      distanceKm: 18,
      hasRiderSource: false,
    },
  ];

  const catalog = [
    { id: 'live-1', title: 'Synthetic Ridge Run', state: 'AZ', start: A_NEAR, end: B_NEAR, distanceKm: 22 },
    { id: 'live-2', title: 'Live Loop Name', state: 'UT', start: C, end: C, distanceKm: 30 },
  ];

  const result = reconcileEntriesAgainstCatalog(entries, catalog);

  assert.equal(result.totalEntries, 5);
  assert.equal(result.matchedByTitleCount, 1);
  assert.equal(result.matchedByEndpointOnlyCount, 2);
  assert.equal(result.matchedReverseEndpointCount, 1);
  assert.equal(result.ambiguousCount, 0);
  assert.equal(result.unmatchedCount, 2);
  assert.equal(result.missingCount, 2);
  assert.equal(result.clearedCount, 0);
  assert.equal(result.rows.length, 5);

  // Every row must refuse false import clearance.
  for (const row of result.rows) {
    assert.equal(row.clearedForImport, false);
  }

  // Row 0: clean exact title + forward endpoint match.
  assert.equal(result.rows[0].status, 'matched');
  assert.equal(result.rows[0].matchType, 'title_exact');
  assert.equal(result.rows[0].direction, 'forward');
  assert.equal(result.rows[0].liveId, 'live-1');
  assert.equal(result.rows[0].needsReview, false);

  // Row 1: reverse endpoint-only match (title differs).
  assert.equal(result.rows[1].status, 'matched');
  assert.equal(result.rows[1].matchType, 'endpoint_reverse');
  assert.equal(result.rows[1].direction, 'reverse');
  assert.equal(result.rows[1].liveId, 'live-1');
  assert.equal(result.rows[1].needsReview, true);
  assert.ok(result.rows[1].reviewReasons.includes('reverse_endpoint_match'));
  assert.ok(result.rows[1].reviewReasons.includes('endpoint_match_title_differs'));

  // Row 2: loop endpoint match ('both').
  assert.equal(result.rows[2].status, 'matched');
  assert.equal(result.rows[2].matchType, 'endpoint_both');
  assert.equal(result.rows[2].direction, 'both');
  assert.equal(result.rows[2].liveId, 'live-2');
  assert.equal(result.rows[2].needsReview, true);
  assert.ok(result.rows[2].reviewReasons.includes('loop_endpoint_match'));

  // Row 3: unmatched with valid endpoints.
  assert.equal(result.rows[3].status, 'unmatched');
  assert.equal(result.rows[3].matchType, 'unmatched');
  assert.equal(result.rows[3].needsReview, true);
  assert.ok(result.rows[3].reviewReasons.includes('no_catalog_match_requires_corridor_review'));
  assert.equal(result.rows[3].reviewReasons.includes('missing_endpoints'), false);

  // Row 4: unmatched with missing endpoints.
  assert.equal(result.rows[4].status, 'unmatched');
  assert.equal(result.rows[4].needsReview, true);
  assert.ok(result.rows[4].reviewReasons.includes('missing_endpoints'));

  assert.equal(result.byFile['batch_a.sql'].matchedReverseEndpoint, 1);
  assert.equal(result.summary.matchedCount + result.summary.ambiguousCount + result.summary.unmatchedCount, 5);
});

test('reconcileEntriesAgainstCatalog flags ambiguous title, ambiguous endpoint, and title-endpoint conflict', () => {
  const entries = [
    {
      source: 'hist.sql',
      title: 'Shared Canyon Pass',
      state: 'CO',
      start: C,
      end: D,
      distanceKm: 25,
    },
    {
      source: 'hist.sql',
      title: 'Unlisted Alias Track',
      state: 'AZ',
      start: A,
      end: B,
      distanceKm: 22,
    },
    {
      source: 'hist.sql',
      title: 'Conflicting Title Route',
      state: 'AZ',
      start: A,
      end: B,
      distanceKm: 22,
    },
  ];

  const catalog = [
    { id: 'title-dup-1', title: 'Shared Canyon Pass', state: 'CO', start: C, end: D, distanceKm: 25 },
    { id: 'title-dup-2', title: '  shared   canyon pass ', state: 'UT', start: A_FAR, end: D, distanceKm: 26 },
    { id: 'ep-fwd', title: 'Live Forward Name', state: 'AZ', start: A_NEAR, end: B_NEAR, distanceKm: 22 },
    { id: 'ep-rev', title: 'Live Reverse Name', state: 'AZ', start: B_NEAR, end: A_NEAR, distanceKm: 22 },
    { id: 'conflict-title', title: 'Conflicting Title Route', state: 'AZ', start: C, end: D, distanceKm: 22 },
  ];

  const result = reconcileEntriesAgainstCatalog(entries, catalog);

  assert.equal(result.ambiguousCount, 3);
  assert.equal(result.matchedByTitleCount, 0);
  assert.equal(result.matchedByEndpointOnlyCount, 0);
  assert.equal(result.missingCount, 0);
  assert.equal(result.clearedCount, 0);
  assert.equal(result.matchedCatalogIds.size, 0);

  // Ambiguous title match preserves all candidate IDs without claiming only the first.
  const r0 = result.rows[0];
  assert.equal(r0.status, 'ambiguous');
  assert.equal(r0.matchType, 'title_ambiguous');
  assert.equal(r0.liveId, null);
  assert.deepEqual(r0.candidateLiveIds.sort(), ['conflict-title', 'title-dup-1', 'title-dup-2']);
  assert.ok(r0.reviewReasons.includes('multiple_title_matches'));
  assert.equal(r0.clearedForImport, false);

  // Ambiguous endpoint match preserves forward and reverse directions per candidate.
  const r1 = result.rows[1];
  assert.equal(r1.status, 'ambiguous');
  assert.equal(r1.matchType, 'endpoint_ambiguous');
  assert.equal(r1.liveId, null);
  assert.ok(r1.candidateLiveIds.includes('ep-fwd'));
  assert.ok(r1.candidateLiveIds.includes('ep-rev'));
  assert.ok(r1.reviewReasons.includes('multiple_endpoint_matches'));
  assert.ok(r1.reviewReasons.includes('reverse_endpoint_candidate'));
  assert.equal(r1.candidates.find((c) => c.id === 'ep-fwd')?.direction, 'forward');
  assert.equal(r1.candidates.find((c) => c.id === 'ep-rev')?.direction, 'reverse');

  // Title-vs-endpoint conflict is ambiguous instead of silently trusting title.
  const r2 = result.rows[2];
  assert.equal(r2.status, 'ambiguous');
  assert.equal(r2.matchType, 'title_endpoint_conflict');
  assert.equal(r2.liveId, null);
  assert.ok(r2.candidateLiveIds.includes('conflict-title'));
  assert.ok(r2.candidateLiveIds.includes('ep-fwd'));
  assert.ok(r2.candidateLiveIds.includes('ep-rev'));
  assert.ok(r2.reviewReasons.includes('title_and_endpoint_conflict'));

  // All involved catalog IDs are tracked as ambiguous.
  for (const id of ['title-dup-1', 'title-dup-2', 'ep-fwd', 'ep-rev', 'conflict-title']) {
    assert.equal(result.ambiguousCatalogIds.has(id), true);
  }
  assert.equal(result.byFile['hist.sql'].ambiguous, 3);
});

test('reconcileEntriesAgainstCatalog flags reverse same-title, state mismatch, distance mismatch, and empty titles', () => {
  const entries = [
    {
      source: 'edge.sql',
      title: 'Reversed Same Title',
      state: 'CO',
      start: A,
      end: B,
      distanceKm: 20,
    },
    {
      source: 'edge.sql',
      title: '   ',
      state: 'AZ',
      start: null,
      end: null,
      distanceKm: 10,
    },
  ];

  const catalog = [
    { id: 'rev-same', title: 'Reversed Same Title', state: 'UT', start: B_NEAR, end: A_NEAR, distanceKm: 30 },
    { id: 'blank-title', title: '', state: 'AZ', start: null, end: null, distanceKm: 10 },
  ];

  const result = reconcileEntriesAgainstCatalog(entries, catalog);

  assert.equal(result.matchedByTitleCount, 1);
  assert.equal(result.matchedReverseEndpointCount, 1);
  assert.equal(result.unmatchedCount, 1);
  assert.equal(result.clearedCount, 0);

  const r0 = result.rows[0];
  assert.equal(r0.status, 'matched');
  assert.equal(r0.direction, 'reverse');
  assert.equal(r0.needsReview, true);
  assert.equal(r0.clearedForImport, false);
  assert.ok(r0.reviewReasons.includes('reverse_endpoint_match'));
  assert.ok(r0.reviewReasons.includes('state_mismatch'));
  assert.ok(r0.reviewReasons.includes('distance_mismatch'));

  const r1 = result.rows[1];
  assert.equal(r1.status, 'unmatched');
  assert.equal(r1.liveId, null);
  assert.ok(r1.reviewReasons.includes('missing_endpoints'));
});

test('collectLiveDistanceMismatches uses shared >1 km and >5% ride briefing threshold on unrounded values', () => {
  const routes = [
    {
      id: 'delhi-synthetic',
      title: 'Delhi Synthetic',
      state: 'IN',
      hasCache: true,
      distanceKm: 279,
      cacheDistanceKm: 257.638,
      decodedKm: 257.638,
    },
    {
      id: 'ecr-synthetic',
      title: 'ECR Synthetic',
      state: 'IN',
      hasCache: true,
      distanceKm: 168,
      cacheDistanceKm: 150.365,
      decodedKm: 150.365,
    },
    {
      id: 'exact-5-pct',
      title: 'Exact 5% Delta',
      state: 'AZ',
      hasCache: true,
      distanceKm: 100,
      cacheDistanceKm: 95,
      decodedKm: 95,
    },
    {
      id: 'exactly-1-km',
      title: 'Exactly 1 km Delta',
      state: 'AZ',
      hasCache: true,
      distanceKm: 10,
      cacheDistanceKm: 11,
      decodedKm: 11,
    },
    {
      id: 'under-1-km',
      title: 'Under 1 km Delta',
      state: 'AZ',
      hasCache: true,
      distanceKm: 10,
      cacheDistanceKm: 10.9,
      decodedKm: 10.9,
    },
    {
      id: 'no-cache',
      title: 'Missing Cache',
      state: 'AZ',
      hasCache: false,
      distanceKm: 100,
      cacheDistanceKm: 50,
      decodedKm: 50,
    },
    {
      id: 'invalid-values',
      title: 'Non-finite or Non-positive',
      state: 'AZ',
      hasCache: true,
      distanceKm: 0,
      cacheDistanceKm: NaN,
      decodedKm: 0,
    },
  ];

  const mismatches = collectLiveDistanceMismatches(routes);
  assert.deepEqual(
    mismatches.map((m) => m.id),
    ['delhi-synthetic', 'ecr-synthetic'],
  );
  assert.equal(mismatches[0].routeDistanceKm, 279);
  assert.equal(mismatches[0].cacheDistanceKm, 257.638);
  assert.equal(mismatches[0].ratio, 0.077);
  assert.equal(mismatches[1].routeDistanceKm, 168);
  assert.equal(mismatches[1].cacheDistanceKm, 150.365);
  assert.equal(mismatches[1].ratio, 0.105);
});

test('hasRiderSource allows only the exact reviewed HDForums Quartzsite–Parker rider account', () => {
  const reviewedUrl = 'https://www.hdforums.com/forum/road-trips/1453638-3-20-to-yuma.html';
  const rejectedUrls = [
    'https://www.hdforums.com/forum/road-trips/9999999-unrelated-thread.html',
    'https://www.hdforums.com/forum/road-trips/',
    'https://www.hdforums.com/',
    'https://hdforums.com/forum/road-trips/1453638-3-20-to-yuma.html',
    `${reviewedUrl}?page=2`,
    `${reviewedUrl}#post1`,
    `${reviewedUrl}/`,
    'http://www.hdforums.com/forum/road-trips/1453638-3-20-to-yuma.html',
  ];

  for (const [label, check] of [
    ['catalog-reconcile', hasRiderSource],
    ['catalog-validate-candidates', hasValidatorRiderSource],
  ] as const) {
    assert.equal(check([reviewedUrl]), true, `${label} should accept exact reviewed URL`);
    for (const url of rejectedUrls) {
      assert.equal(check([url]), false, `${label} should reject ${url}`);
    }
  }
});

test('hasRiderSource allows only the exact reviewed PNW Moto Arizona trip report', () => {
  const reviewedUrl = 'https://pnwmoto.com/t/so-i-went-to-arizona-last-summer-2015.179/';
  const rejectedUrls = [
    'https://pnwmoto.com/t/unrelated-thread.99999/',
    'https://pnwmoto.com/t/',
    'https://pnwmoto.com/',
    'https://www.pnwmoto.com/t/so-i-went-to-arizona-last-summer-2015.179/',
    `${reviewedUrl}?page=2`,
    `${reviewedUrl}#post-1`,
    'https://pnwmoto.com/t/so-i-went-to-arizona-last-summer-2015.179',
    'http://pnwmoto.com/t/so-i-went-to-arizona-last-summer-2015.179/',
  ];

  for (const [label, check] of [
    ['catalog-reconcile', hasRiderSource],
    ['catalog-validate-candidates', hasValidatorRiderSource],
  ] as const) {
    assert.equal(check([reviewedUrl]), true, `${label} should accept exact reviewed URL`);
    for (const url of rejectedUrls) {
      assert.equal(check([url]), false, `${label} should reject ${url}`);
    }
  }
});

test('both catalog checks accept reviewed ride articles and exclude unrelated pages', () => {
  for (const check of [hasRiderSource, hasValidatorRiderSource]) {
    assert.equal(check(['https://leonkingfish.wordpress.com/2022/09/21/motorcycle-museum-st-francis/']), true);
    assert.equal(check(['https://leonkingfish.wordpress.com/']), false);
    assert.equal(check(['https://www.rever.co/article/phoenix-motorcycle-rides']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-45-lake-waramaug/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-77/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-197-ct-190-ct-140/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-53-valley-forge-rd/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/chittenden-hill-rd-iron-works-rd-roast-meat-hill-rd/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-169/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-198/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-109/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-4/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-97/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-341/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-146/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/ct-201/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/cape-ann-north-shore-ride/']), true);
    assert.equal(check(['https://www.coyotebroad.com/travel/2026FallMotoTravel/fall2026ii.shtml']), true);
    assert.equal(check(['https://visitlaketahoe.com/road-trips/best-motorcycle-rides-in-lake-tahoe/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/drift-rd-horseneck-beach-dartmouth-loop/']), true);
    assert.equal(check(['https://www.newenglandriders.org/route/barre-rd-utley-rd-browning-pond-rd/']), true);
    assert.equal(check(['https://www.rever.co/common-tread/explore/motorcycle-roads/us-routes/alabama']), true);
    assert.equal(check(['https://www.rever.co/article/unreviewed']), false);
    assert.equal(check(['https://www.youtube.com/watch?v=zIourV0aC80']), false);
  }
});

test('both catalog checks restrict northern Arizona ride reports to reviewed articles', () => {
  for (const url of [
    'https://www.harley-davidson.com/us/en/content/stories/grand-canyon-monument-valley-zion-motorcycle-ride.html',
    'https://pillionpapers.blogspot.com/2018/07/cross-country-bmw-motorcycle-trip-begins.html',
  ]) {
    for (const check of [hasRiderSource, hasValidatorRiderSource]) {
      assert.equal(check([url]), true);
      assert.equal(check([new URL('other.html', url).href]), false);
      assert.equal(check([url + '?other']), false);
    }
  }
});

test('Arkansas Tourism evidence accepts only the reviewed motorcycle maps on Drive', () => {
  const map = 'https://drive.google.com/open?id=1ZiUB4supIbfiA7tlPmO2R9jWonS8zESF&usp=sharing';
  for (const check of [hasRiderSource, hasValidatorRiderSource]) {
    assert.equal(check([map]), true);
    const alaska = 'https://motoquest.com/motorcycle-tours/best-of-alaska-motorcycle-tour/';
    assert.equal(check([alaska]), true);
    assert.equal(check([alaska.replace('best-of-alaska', 'other')]), false);
    const spring = 'https://drive.google.com/open?id=1jdw7GAtGwQlEFMOthXEYozge4Ak&usp=sharing';
    assert.equal(check([spring]), true);
    const river = 'https://drive.google.com/open?id=178BrGsANHP3t-fDCAmqYGAGcg9oVr8VF&usp=sharing';
    assert.equal(check([river]), true);
    assert.equal(check([river.replace('id=1', 'id=2')]), false);
    assert.equal(check([spring.replace('id=1', 'id=2')]), false);
    assert.equal(check([map.replace('id=1', 'id=2')]), false);
    assert.equal(check([map + '&other=1']), false);
    assert.equal(check(['https://drive.google.com/']), false);
  }
});

test('Utah motorcycle evidence stays scoped to the reviewed video and La Sal article', () => {
  for (const check of [hasRiderSource, hasValidatorRiderSource]) {
    assert.equal(check(['https://www.youtube.com/watch?v=-jzlZXDkLpc']), true);
    assert.equal(check(['https://www.youtube.com/watch?v=00000000000']), false);
    assert.equal(check(['https://motorcyclecolorado.com/blog/bending-toward-home/']), true);
    assert.equal(check(['https://motorcyclecolorado.com/blog/']), false);
  }
});

test('North Pass and Willow Creek reports permit only the reviewed articles', () => {
  for (const check of [hasRiderSource, hasValidatorRiderSource]) {
    for (const slug of ['reconsidering-north-cochetopa-pass', 'a-blast-to-home']) {
      const url = 'https://motorcyclecolorado.com/blog/' + slug + '/';
      assert.equal(check([url]), true);
      assert.equal(check([url + 'unrelated/']), false);
    }
  }
});
