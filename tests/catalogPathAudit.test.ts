import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import {
  PATH_AUDIT_EXCESSIVE_GAP_KM,
  PATH_AUDIT_MISS_METERS,
  auditDecodedPath,
  projectPointToSegment,
  summarizePathAudit,
} from '../scripts/catalog-reconcile.mjs';

interface LatLng {
  lat: number;
  lng: number;
}

function interpolateLine(a: LatLng, b: LatLng, steps: number): LatLng[] {
  const pts: LatLng[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    pts.push({
      lat: a.lat + t * (b.lat - a.lat),
      lng: a.lng + t * (b.lng - a.lng),
    });
  }
  return pts;
}

function buildPolylinePoints(vertices: LatLng[], stepsPerLeg = 10): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 1; i < vertices.length; i += 1) {
    const seg = interpolateLine(vertices[i - 1], vertices[i], stepsPerLeg);
    if (i > 1) seg.shift();
    out.push(...seg);
  }
  return out;
}

test('projectPointToSegment computes perpendicular geodesic distance and clamps endpoints', () => {
  const a = { lat: 34.0, lng: -112.0 };
  const b = { lat: 34.0, lng: -111.98 };
  // ~111 m north of midpoint.
  const midOff = { lat: 34.001, lng: -111.99 };
  const midProj = projectPointToSegment(midOff, a, b);
  assert.ok(Math.abs(midProj.t - 0.5) < 0.02);
  assert.ok(midProj.distanceMeters > 100 && midProj.distanceMeters < 125);

  // West of start clamps to t = 0.
  const before = projectPointToSegment({ lat: 34.0, lng: -112.01 }, a, b);
  assert.equal(before.t, 0);
  assert.ok(before.distanceMeters > 850 && before.distanceMeters < 1000);

  // Zero-length segment returns t = 0 safely.
  const zero = projectPointToSegment(midOff, a, a);
  assert.equal(zero.t, 0);
  assert.ok(Number.isFinite(zero.distanceMeters));
});

test('auditDecodedPath handles loop ends cleanly and flags scrambled loop waypoints', () => {
  const A = { lat: 34.100, lng: -112.100 };
  const B = { lat: 34.115, lng: -112.085 };
  const C = { lat: 34.130, lng: -112.100 };
  const D = { lat: 34.115, lng: -112.115 };
  // Close slightly closer to start from the end side to stress loop-end clamping.
  const A_END = { lat: 34.1001, lng: -112.1001 };
  const loopTrack = buildPolylinePoints([A, B, C, D, A_END], 12);

  const okLoop = auditDecodedPath({
    id: 'loop-ok',
    title: 'Synthetic Loop OK',
    waypoints: [A_END, B, C, D, A],
    decodedGeometry: loopTrack,
    trailVerified: false,
  });

  assert.equal(okLoop.hasPath, true);
  assert.equal(okLoop.isLoop, true);
  assert.equal(okLoop.status, 'ok');
  assert.equal(okLoop.outOfOrderCount, 0);
  assert.equal(okLoop.missedWaypointCount, 0);
  assert.equal(okLoop.inferredVerification, false);
  assert.equal(okLoop.trailVerified, false);
  assert.deepEqual(okLoop.flags, []);

  // Scrambled interior waypoints on the same loop must flag out of order.
  const badLoop = auditDecodedPath({
    id: 'loop-bad',
    title: 'Synthetic Loop Scrambled',
    waypoints: [A, C, B, D, A],
    decodedGeometry: loopTrack,
    trailVerified: false,
  });

  assert.equal(badLoop.hasPath, true);
  assert.equal(badLoop.isLoop, true);
  assert.equal(badLoop.status, 'flagged');
  assert.ok(badLoop.outOfOrderCount > 0);
  assert.ok(badLoop.flags.includes('waypoint_out_of_order'));
  assert.equal(badLoop.inferredVerification, false);
});

test('auditDecodedPath detects >250 m trail bypasses and does not flag small offsets', () => {
  const start = { lat: 34.200, lng: -112.200 };
  const midShaping = { lat: 34.200, lng: -112.180 };
  const end = { lat: 34.200, lng: -112.160 };

  // Bypass goes ~555 m north (+0.005 deg lat) past midShaping.
  const bypassTrack = buildPolylinePoints(
    [
      start,
      { lat: 34.205, lng: -112.190 },
      { lat: 34.205, lng: -112.170 },
      end,
    ],
    10,
  );

  const bypassResult = auditDecodedPath({
    id: 'bypass-1',
    title: 'Synthetic Bypass Route',
    waypoints: [start, midShaping, end],
    decodedGeometry: bypassTrack,
    trailVerified: false,
  });

  assert.equal(bypassResult.hasPath, true);
  assert.equal(bypassResult.status, 'flagged');
  assert.ok(bypassResult.maxErrorMeters > PATH_AUDIT_MISS_METERS);
  assert.equal(bypassResult.missedWaypointCount, 1);
  assert.ok(bypassResult.flags.includes('waypoint_miss_gt_250m'));
  assert.equal(bypassResult.trailVerified, false);
  assert.equal(bypassResult.inferredVerification, false);

  // Small ~111 m offset stays under the 250 m review threshold.
  const nearTrack = buildPolylinePoints(
    [
      start,
      { lat: 34.201, lng: -112.180 },
      end,
    ],
    10,
  );

  const nearResult = auditDecodedPath({
    id: 'near-1',
    title: 'Synthetic Near Route',
    waypoints: [start, midShaping, end],
    decodedGeometry: nearTrack,
    trailVerified: false,
  });

  assert.equal(nearResult.status, 'ok');
  assert.ok(nearResult.maxErrorMeters < PATH_AUDIT_MISS_METERS);
  assert.equal(nearResult.missedWaypointCount, 0);
  assert.equal(nearResult.flags.includes('waypoint_miss_gt_250m'), false);
  assert.equal(nearResult.inferredVerification, false);
});

test('auditDecodedPath accepts reversed routes without order error flags', () => {
  const w0 = { lat: 34.300, lng: -112.300 };
  const w1 = { lat: 34.310, lng: -112.280 };
  const w2 = { lat: 34.320, lng: -112.260 };
  const w3 = { lat: 34.330, lng: -112.240 };
  const forwardTrack = buildPolylinePoints([w0, w1, w2, w3], 8);
  const reversedTrack = forwardTrack.slice().reverse();

  const result = auditDecodedPath({
    id: 'rev-1',
    title: 'Synthetic Reversed Route',
    waypoints: [w0, w1, w2, w3],
    polyline: encodePolyline5(reversedTrack),
    trailVerified: false,
  });

  assert.equal(result.hasPath, true);
  assert.equal(result.status, 'ok');
  assert.equal(result.matchedDirection, 'reverse');
  assert.equal(result.outOfOrderCount, 0);
  assert.equal(result.missedWaypointCount, 0);
  assert.equal(result.flags.includes('waypoint_out_of_order'), false);
  assert.equal(result.inferredVerification, false);
});

test('auditDecodedPath flags sparse tracks with excessive consecutive point gaps', () => {
  // ~11.1 km north jump in a single segment (> 5 km default threshold).
  const p0 = { lat: 34.400, lng: -112.400 };
  const p1 = { lat: 34.500, lng: -112.400 };
  const sparse = auditDecodedPath({
    id: 'sparse-1',
    title: 'Synthetic Sparse Track',
    waypoints: [p0, p1],
    decodedGeometry: [p0, p1],
  });

  assert.equal(sparse.hasPath, true);
  assert.equal(sparse.status, 'flagged');
  assert.ok(sparse.maxGapMeters > PATH_AUDIT_EXCESSIVE_GAP_KM * 1000);
  assert.equal(sparse.excessiveGapCount, 1);
  assert.ok(sparse.flags.includes('excessive_path_gap'));
  assert.equal(sparse.inferredVerification, false);
});

test('auditDecodedPath handles missing paths, malformed polylines, and invalid coordinates safely', () => {
  const w0 = { lat: 34.500, lng: -112.500 };
  const w1 = { lat: 34.510, lng: -112.510 };

  const missing = auditDecodedPath({
    id: 'miss-1',
    title: 'Synthetic Missing Path',
    hasCache: false,
    waypoints: [w0, w1],
    decodedGeometry: [],
  });
  assert.equal(missing.hasPath, false);
  assert.equal(missing.status, 'missing_path');
  assert.ok(missing.flags.includes('missing_decoded_path'));
  assert.equal(missing.needsReview, true);

  const failedDecode = auditDecodedPath({
    id: 'inv-cache',
    title: 'Synthetic Failed Decode',
    hasCache: true,
    waypoints: [w0, w1],
    decodedGeometry: [],
  });
  assert.equal(failedDecode.hasPath, false);
  assert.equal(failedDecode.status, 'invalid_path');
  assert.ok(failedDecode.flags.includes('invalid_decoded_path'));

  const badPolyline = auditDecodedPath({
    id: 'inv-poly',
    title: 'Synthetic Bad Polyline',
    waypoints: [w0, w1],
    polyline: 'bad\x00polyline',
  });
  assert.equal(badPolyline.hasPath, false);
  assert.equal(badPolyline.status, 'invalid_path');
  assert.ok(badPolyline.flags.includes('invalid_decoded_path'));

  const badCoords = auditDecodedPath({
    id: 'inv-coords',
    title: 'Synthetic NaN Geometry',
    waypoints: [w0, { lat: NaN, lng: -112.5 }],
    decodedGeometry: [w0, { lat: 95, lng: -112.5 }],
  });
  assert.equal(badCoords.hasPath, false);
  assert.equal(badCoords.status, 'invalid_path');
  assert.ok(badCoords.flags.includes('invalid_decoded_path'));
  assert.ok(badCoords.flags.includes('invalid_waypoint'));
  assert.ok(badCoords.flags.includes('insufficient_waypoints'));
});

test('summarizePathAudit emits compact metrics without raw tracks or inferred verification', () => {
  const start = { lat: 34.600, lng: -112.600 };
  const end = { lat: 34.610, lng: -112.600 };
  const goodTrack = buildPolylinePoints([start, end], 10);

  const summary = summarizePathAudit([
    {
      id: 'ok-1',
      title: 'Clean Route',
      state: 'AZ',
      waypoints: [start, end],
      decodedGeometry: goodTrack,
      trailVerified: false,
    },
    {
      id: 'miss-1',
      title: 'Missing Route',
      state: 'UT',
      hasCache: false,
      waypoints: [start, end],
      decodedGeometry: [],
      trailVerified: false,
    },
  ]);

  assert.equal(summary.totalRoutes, 2);
  assert.equal(summary.auditedCount, 1);
  assert.equal(summary.missingPathCount, 1);
  assert.equal(summary.flaggedCount, 1);
  assert.equal(summary.inferredVerificationCount, 0);
  assert.equal(summary.routes.length, 2);

  const serialized = JSON.stringify(summary);
  for (const forbidden of ['"decodedGeometry"', '"polyline"', '"waypoints"', '"effectiveWaypoints"', '"coordinates"']) {
    assert.equal(serialized.includes(forbidden), false, `summary leaked ${forbidden}`);
  }
});
