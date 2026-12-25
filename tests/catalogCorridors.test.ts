import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import {
  buildRouteProfile,
  compareCandidatesAgainstLive,
  decodePolyline5,
  extractHighwayRefs,
} from '../scripts/catalog-corridors.mjs';

/**
 * Generates an east-west synthetic track along a constant latitude (1 deg lng
 * at 34 deg N is ~92.28 km; 0.01 deg lng is ~0.923 km).
 */
function eastWestLine(startLat, startLng, endLng, steps = 40, offsetLat = 0) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    pts.push({
      lat: startLat + offsetLat,
      lng: startLng + t * (endLng - startLng),
    });
  }
  return pts;
}

/**
 * Builds a synthetic L-shaped track that travels east for a shared start
 * segment and then diverges north or south.
 */
function divergingTrack(startLat, startLng, sharedEndLng, branchDeltaLat, steps = 20) {
  const pts = [];
  for (let i = 0; i <= 4; i += 1) {
    const t = i / 4;
    pts.push({ lat: startLat, lng: startLng + t * (sharedEndLng - startLng) });
  }
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    pts.push({ lat: startLat + t * branchDeltaLat, lng: sharedEndLng });
  }
  return pts;
}

test('detects near-overlap corridor even when endpoints differ', () => {
  // Live corridor: ~27.7 km east-west.
  const liveTrack = eastWestLine(34.2, -112.3, -112.0, 50);
  // Candidate: ~16.6 km middle slice, offset ~100 m north (~0.0009 deg lat).
  // Neither start nor end is near the live route's endpoints.
  const candTrack = eastWestLine(34.2, -112.24, -112.06, 40, 0.0009);

  const report = compareCandidatesAgainstLive(
    [
      {
        state: 'AZ',
        title: 'Synthetic Middle Slice',
        polyline: encodePolyline5(candTrack),
      },
    ],
    [
      {
        id: 'live-ew-1',
        title: 'Synthetic Full Highway',
        state: 'AZ',
        polyline: encodePolyline5(liveTrack),
      },
    ],
    { generatedAt: '2026-12-24T00:00:00.000Z' },
  );

  assert.equal(report.networkRequests, 0);
  assert.equal(report.flaggedCount, 1);
  assert.equal(report.reverseMatchCount, 0);

  const result = report.results[0];
  assert.equal(result.classification, 'corridor_partial_overlap');
  assert.equal(result.matches.length, 1);

  const match = result.matches[0];
  assert.equal(match.liveId, 'live-ew-1');
  assert.equal(match.endpointsDiffer, true);
  assert.equal(match.endpointDup, false);
  assert.equal(match.direction, 'forward');
  assert.equal(match.isReverse, false);
  assert.ok(match.geometry.candCoverageRatio >= 0.95);
  assert.ok(match.geometry.liveCoverageRatio >= 0.5 && match.geometry.liveCoverageRatio <= 0.7);
  assert.ok(match.geometry.overlapKm >= 14);
});

test('detects reversed corridor and reversed sub-corridor even when endpoints differ', () => {
  const liveTrack = eastWestLine(34.5, -112.4, -112.05, 60);
  // Reverse middle slice (~18.5 km) shifted ~120 m south.
  const revSubTrack = eastWestLine(34.5, -112.32, -112.12, 40, -0.0011).reverse();
  // Full reversed track shifted ~90 m north.
  const revFullTrack = eastWestLine(34.5, -112.4, -112.05, 60, 0.0008).reverse();

  const report = compareCandidatesAgainstLive(
    [
      {
        state: 'AZ',
        title: 'Westbound Core Segment',
        waypoints: revSubTrack,
      },
      {
        state: 'AZ',
        title: 'Reversed Full Run',
        geometry: {
          type: 'LineString',
          coordinates: revFullTrack.map((p) => [p.lng, p.lat]),
        },
      },
    ],
    {
      schemaVersion: 1,
      source: 'public_get_routes',
      complete: true,
      routes: [
        {
          id: 'live-rev-1',
          title: 'Eastbound Full Run',
          state: 'AZ',
          polyline: encodePolyline5(liveTrack),
        },
      ],
    },
  );

  assert.equal(report.flaggedCount, 2);
  assert.equal(report.reverseMatchCount, 2);

  const subRes = report.results[0];
  assert.equal(subRes.classification, 'corridor_reverse_overlap');
  assert.equal(subRes.matches[0].direction, 'reverse');
  assert.equal(subRes.matches[0].isReverse, true);
  assert.equal(subRes.matches[0].endpointsDiffer, true);
  assert.ok(subRes.matches[0].matchTypes.includes('corridor_reverse_partial'));

  const fullRes = report.results[1];
  assert.equal(fullRes.classification, 'corridor_reverse_overlap');
  assert.equal(fullRes.matches[0].direction, 'reverse');
  assert.equal(fullRes.matches[0].isReverse, true);
  assert.ok(fullRes.matches[0].matchTypes.includes('corridor_reverse_high'));
});

test('avoids false positives on shared starts that diverge onto distinct roads', () => {
  // Both routes share a ~1.8 km eastbound start leaving the same town,
  // then diverge: live goes ~18 km north, candidate goes ~18 km south.
  const liveTrack = divergingTrack(34.1, -112.2, -112.18, 0.16, 20);
  const candTrack = divergingTrack(34.1, -112.2, -112.18, -0.16, 20);

  const report = compareCandidatesAgainstLive(
    [
      {
        state: 'AZ',
        title: 'South Ridge Departure',
        polyline: encodePolyline5(candTrack),
      },
    ],
    [
      {
        id: 'live-north-1',
        title: 'North Valley Departure',
        state: 'AZ',
        polyline: encodePolyline5(liveTrack),
      },
    ],
    { includeShared: true },
  );

  assert.equal(report.flaggedCount, 0);
  assert.equal(report.clearCount, 1);
  assert.equal(report.suppressedSharedCount, 1);

  const result = report.results[0];
  assert.equal(result.classification, 'clear');
  assert.deepEqual(result.matches, []);
  assert.equal(result.sharedSegments.length, 1);
  assert.equal(result.sharedSegments[0].sharedReason, 'shared_start');
});

test('matches title aliases and preserves distinct highway prefixes (AZ-89A vs US-89A)', () => {
  assert.deepEqual(extractHighwayRefs('US-89A Vermilion Cliffs'), ['US89A']);
  assert.deepEqual(extractHighwayRefs('AZ-89A Oak Creek Canyon'), ['AZ89A']);

  const report = compareCandidatesAgainstLive(
    [
      {
        state: 'AZ',
        title: 'Historic Rim Alternate',
        aliases: ['Old Rim Road'],
      },
      {
        state: 'AZ',
        title: 'US-89A Vermilion Cliffs & Navajo Bridge',
        highway: 'US-89A',
        polyline: encodePolyline5(eastWestLine(36.7, -112.2, -111.7, 25)),
      },
    ],
    [
      {
        id: 'live-rim-1',
        title: 'Rim Road (FR 300)',
        state: 'AZ',
        highway: 'FR 300',
        aliases: ['Old Rim Road'],
      },
      {
        id: 'live-oak-1',
        title: 'AZ-89A Oak Creek Canyon',
        state: 'AZ',
        highway: 'AZ-89A',
        polyline: encodePolyline5(eastWestLine(34.9, -111.8, -111.6, 25)),
      },
    ],
  );

  assert.equal(report.flaggedCount, 1);
  assert.equal(report.clearCount, 1);

  const aliasHit = report.results[0];
  assert.equal(aliasHit.classification, 'exact_or_alias_duplicate');
  assert.equal(aliasHit.matches[0].liveId, 'live-rim-1');
  assert.ok(aliasHit.matches[0].matchTypes.includes('alias_exact'));

  const vermilion = report.results[1];
  assert.equal(vermilion.classification, 'clear');
  assert.deepEqual(vermilion.matches, []);
});

test('excludes private rider fields and raw polylines from report output and supports research-queue shape', () => {
  const sampleTrack = eastWestLine(52.5, 5.1, 5.4, 20);
  const report = compareCandidatesAgainstLive(
    {
      verifiedCandidatesNeedingScriptAssetAndOsrmCheck: {
        NL: [
          {
            title: 'Markerwaarddijk',
            aliases: ['Houtribdijk'],
            highway: 'N307',
            polyline: encodePolyline5(sampleTrack),
          },
        ],
      },
    },
    {
      liveIndex: {
        schemaVersion: 1,
        source: 'public_get_routes',
        complete: true,
        routes: [
          {
            id: 'nl-live-1',
            title: 'Houtribdijk Crossing (N307)',
            state: 'NL',
            highway: 'N307',
            polyline: encodePolyline5(sampleTrack),
            created_by: '00000000-0000-0000-0000-000000000099',
            email: 'rider@example.invalid',
            description: 'Private rider note',
            notes: 'secret-note',
          },
        ],
      },
    },
  );

  assert.equal(report.flaggedCount, 1);
  assert.equal(report.liveSummary.complete, true);
  assert.equal(report.liveSummary.fullGeometryCount, 1);

  const serialized = JSON.stringify(report);
  for (const forbidden of [
    'created_by',
    'rider@example.invalid',
    'Private rider note',
    'secret-note',
    '"polyline":',
  ]) {
    assert.equal(serialized.includes(forbidden), false, `report leaked ${forbidden}`);
  }
});

test('coarse 2-point endpoints_only routes avoid false crossing matches and still detect endpoint dups', () => {
  const candEndpointsOnly = buildRouteProfile({
    title: 'Route A',
    start: { lat: 34.0, lng: -112.2 },
    end: { lat: 34.2, lng: -112.0 },
  });
  assert.equal(candEndpointsOnly.geometrySource, 'endpoints_only');
  assert.equal(candEndpointsOnly.hasFullGeometry, false);

  const report = compareCandidatesAgainstLive(
    [
      {
        state: 'AZ',
        title: 'Crossing A',
        start: { lat: 34.0, lng: -112.2 },
        end: { lat: 34.2, lng: -112.0 },
      },
      {
        state: 'AZ',
        title: 'Same Ends Opposite',
        start: { lat: 35.2, lng: -111.0 },
        end: { lat: 35.0, lng: -111.2 },
      },
    ],
    [
      {
        id: 'live-cross',
        title: 'Crossing B',
        state: 'AZ',
        start: { lat: 34.2, lng: -112.2 },
        end: { lat: 34.0, lng: -112.0 },
      },
      {
        id: 'live-ends',
        title: 'Original Ends',
        state: 'AZ',
        start: { lat: 35.0, lng: -111.2 },
        end: { lat: 35.2, lng: -111.0 },
      },
    ],
  );

  // Diagonal X crossing of 2-point lines must NOT trigger overlap.
  assert.equal(report.results[0].classification, 'clear');
  // Reversed matching endpoints within 100 m MUST still be flagged.
  assert.equal(report.results[1].classification, 'endpoint_duplicate');
  assert.equal(report.results[1].matches[0].liveId, 'live-ends');
  assert.ok(report.results[1].matches[0].matchTypes.includes('endpoint_100m'));
});

test('decodePolyline5 rejects malformed input safely', () => {
  assert.deepEqual(decodePolyline5(''), []);
  assert.deepEqual(decodePolyline5('invalid\x00bytes'), []);
  const track = eastWestLine(34.1, -112.1, -112.0, 5);
  const decoded = decodePolyline5(encodePolyline5(track));
  assert.equal(decoded.length, track.length);
});
