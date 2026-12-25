import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { reviewRoutePins, reviewStagedDirection } from '../scripts/review-route-pins.mjs';

interface LatLng {
  lat: number;
  lng: number;
}

function eastWestLine(startLat: number, startLng: number, endLng: number, steps = 20): LatLng[] {
  const pts: LatLng[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    pts.push({
      lat: startLat,
      lng: startLng + t * (endLng - startLng),
    });
  }
  return pts;
}

function makeOsrmResponse(
  geometryPoints: LatLng[],
  waypointPoints: LatLng[],
  snapDistance = 0,
) {
  return {
    code: 'Ok',
    routes: [
      {
        geometry: encodePolyline5(geometryPoints),
      },
    ],
    waypoints: waypointPoints.map((p) => ({
      distance: snapDistance,
      location: [p.lng, p.lat] as [number, number],
    })),
  };
}

test('exact forward and reverse tracks pass with 2 and 5 pins', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 20);
  const poly = encodePolyline5(pts);
  const revPts = pts.slice().reverse();

  const twoPinIndexes = [0, pts.length - 1];
  const twoPinRes = reviewRoutePins(
    poly,
    twoPinIndexes,
    makeOsrmResponse(pts, [pts[0], pts[pts.length - 1]]),
    makeOsrmResponse(revPts, [pts[pts.length - 1], pts[0]]),
  );
  assert.equal(twoPinRes.ok, true);
  assert.ok(twoPinRes.forward.maxOffsetMeters < 1);
  assert.ok(twoPinRes.reverse.maxOffsetMeters < 1);
  assert.ok(Math.abs(twoPinRes.forward.lengthRatio - 1) < 1e-4);
  assert.ok(Math.abs(twoPinRes.reverse.lengthRatio - 1) < 1e-4);

  const fivePinIndexes = [0, 5, 10, 15, pts.length - 1];
  const fwdPins = fivePinIndexes.map((i) => pts[i]);
  const revPins = fwdPins.slice().reverse();
  const fivePinRes = reviewRoutePins(
    poly,
    fivePinIndexes,
    makeOsrmResponse(pts, fwdPins),
    makeOsrmResponse(revPts, revPins),
  );
  assert.equal(fivePinRes.ok, true);
  assert.ok(fivePinRes.forward.maxOffsetMeters < 1);
  assert.ok(fivePinRes.reverse.maxOffsetMeters < 1);
});

test('reversed direction mismatch fails when reverse response runs forward', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 20);
  const poly = encodePolyline5(pts);
  const indexes = [0, 10, pts.length - 1];
  const fwdPins = indexes.map((i) => pts[i]);

  const res = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(pts, fwdPins),
    makeOsrmResponse(pts, fwdPins),
  );
  assert.equal(res.ok, false);
  assert.ok(res.forward.maxOffsetMeters < 1);
  assert.ok(res.reverse.maxOffsetMeters > 1000);
  assert.equal(res.forward.ok, true);
  assert.equal(res.reverse.ok, false);
});

test('detour exceeding 100m offset or 2% length fails even with exact pins', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 20);
  const poly = encodePolyline5(pts);
  const indexes = [0, 10, pts.length - 1];
  const fwdPins = indexes.map((i) => pts[i]);
  const revPins = fwdPins.slice().reverse();

  // Mid-route lateral detour (~550m north at index 5).
  const detourPts = pts.map((p, i) => (i === 5 ? { lat: p.lat + 0.005, lng: p.lng } : p));
  const res = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(detourPts, fwdPins),
    makeOsrmResponse(pts.slice().reverse(), revPins),
  );
  assert.equal(res.ok, false);
  assert.ok(res.forward.maxOffsetMeters > 100);
  assert.ok(res.reverse.maxOffsetMeters < 1);
});

test('detour in original vertex between sparse calculated vertices is detected', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 10);
  // Original track has a ~220m spike at the midpoint.
  const spikeOrig = pts.map((p, i) => (i === 5 ? { lat: p.lat + 0.002, lng: p.lng } : p));
  const poly = encodePolyline5(spikeOrig);
  const indexes = [0, spikeOrig.length - 1];
  const fwdPins = [spikeOrig[0], spikeOrig[spikeOrig.length - 1]];
  const revPins = fwdPins.slice().reverse();

  // Sparse 2-point calculated route skips the spike vertex.
  const sparseCalc = [spikeOrig[0], spikeOrig[spikeOrig.length - 1]];
  const res = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(sparseCalc, fwdPins),
    makeOsrmResponse(sparseCalc.slice().reverse(), revPins),
  );
  assert.equal(res.ok, false);
  assert.ok(res.forward.maxOffsetMeters > 100);
  assert.ok(res.reverse.maxOffsetMeters > 100);
});

test('bad pin order and pin count constraints throw', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 10);
  const poly = encodePolyline5(pts);
  const fwd = makeOsrmResponse(pts, [pts[0], pts[pts.length - 1]]);
  const rev = makeOsrmResponse(pts.slice().reverse(), [pts[pts.length - 1], pts[0]]);

  const badIndexes: unknown[] = [
    [0, 5, 3, 10], // out of order
    [0, 5, 5, 10], // duplicate
    [1, 10], // missing start
    [0, 9], // missing end
    [0], // too few
    [0, 1, 3, 5, 7, 9, 10], // too many (7)
    [0, 2.5, 10], // non-integer
    [0, 11], // out of bounds
    'not-an-array',
  ];

  for (const indexes of badIndexes) {
    assert.throws(() => reviewRoutePins(poly, indexes as number[], fwd, rev));
  }
});

test('lateral track offset > 100m fails', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 20);
  const poly = encodePolyline5(pts);
  const indexes = [0, pts.length - 1];
  const fwdPins = [pts[0], pts[pts.length - 1]];
  const revPins = fwdPins.slice().reverse();

  // Shift entire calculated track ~150m north (~0.00135 deg lat).
  const shiftedPts = pts.map((p) => ({ lat: p.lat + 0.00135, lng: p.lng }));
  const res = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(shiftedPts, fwdPins),
    makeOsrmResponse(pts.slice().reverse(), revPins),
  );
  assert.equal(res.ok, false);
  assert.ok(res.forward.maxOffsetMeters > 100);
  assert.ok(res.reverse.maxOffsetMeters < 1);
});

test('waypoint location or snap distance > 20m fails', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 20);
  const poly = encodePolyline5(pts);
  const indexes = [0, pts.length - 1];
  const fwdPins = [pts[0], pts[pts.length - 1]];
  const revPins = fwdPins.slice().reverse();

  // Snap distance > 20m.
  const badSnapRes = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(pts, fwdPins, 25),
    makeOsrmResponse(pts.slice().reverse(), revPins, 0),
  );
  assert.equal(badSnapRes.ok, false);

  // Waypoint location shifted ~30m north (~0.00027 deg lat) while track stays exact.
  const shiftedFwdPins = [
    { lat: fwdPins[0].lat + 0.00027, lng: fwdPins[0].lng },
    fwdPins[1],
  ];
  const badLocRes = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(pts, shiftedFwdPins, 0),
    makeOsrmResponse(pts.slice().reverse(), revPins, 0),
  );
  assert.equal(badLocRes.ok, false);
});

test('length ratio outside 2% fails even when offset is small', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 60);
  const poly = encodePolyline5(pts);
  const indexes = [0, pts.length - 1];
  const fwdPins = [pts[0], pts[pts.length - 1]];
  const revPins = fwdPins.slice().reverse();

  // Small zig-zag (~56m north/south at each interior vertex) keeps offset <= 100m
  // while increasing total haversine path length by > 2% (~6%).
  const zigzagPts = pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    return { lat: p.lat + (i % 2 === 0 ? 0.0005 : -0.0005), lng: p.lng };
  });
  const res = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(zigzagPts, fwdPins),
    makeOsrmResponse(pts.slice().reverse(), revPins),
  );
  assert.equal(res.ok, false);
  assert.ok(res.forward.maxOffsetMeters <= 100);
  assert.ok(res.forward.lengthRatio > 1.02);
});

test('malformed inputs throw', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 10);
  const poly = encodePolyline5(pts);
  const indexes = [0, pts.length - 1];
  const validFwd = makeOsrmResponse(pts, [pts[0], pts[pts.length - 1]]);
  const validRev = makeOsrmResponse(pts.slice().reverse(), [pts[pts.length - 1], pts[0]]);

  // Malformed original polyline.
  assert.throws(() => reviewRoutePins('', indexes, validFwd, validRev));
  assert.throws(() => reviewRoutePins('!!!', indexes, validFwd, validRev));
  assert.throws(() => reviewRoutePins(encodePolyline5([pts[0]]), [0, 0], validFwd, validRev));
  assert.throws(() => reviewRoutePins(encodePolyline5([pts[0], pts[0]]), [0, 1], validFwd, validRev));

  // Malformed OSRM responses.
  assert.throws(() => reviewRoutePins(poly, indexes, null, validRev));
  assert.throws(() =>
    reviewRoutePins(poly, indexes, { ...validFwd, code: 'NoRoute' }, validRev),
  );
  assert.throws(() =>
    reviewRoutePins(poly, indexes, { ...validFwd, routes: [] }, validRev),
  );
  assert.throws(() =>
    reviewRoutePins(poly, indexes, { ...validFwd, routes: [{ geometry: '' }] }, validRev),
  );
  assert.throws(() =>
    reviewRoutePins(poly, indexes, { ...validFwd, waypoints: [validFwd.waypoints[0]] }, validRev),
  );
  assert.throws(() =>
    reviewRoutePins(
      poly,
      indexes,
      {
        ...validFwd,
        waypoints: [{ distance: -1, location: [pts[0].lng, pts[0].lat] }, validFwd.waypoints[1]],
      },
      validRev,
    ),
  );
  assert.throws(() =>
    reviewRoutePins(
      poly,
      indexes,
      {
        ...validFwd,
        waypoints: [{ distance: 0, location: [200, pts[0].lat] }, validFwd.waypoints[1]],
      },
      validRev,
    ),
  );
  assert.throws(() =>
    reviewRoutePins(poly, indexes, validFwd, {
      ...validRev,
      waypoints: [{ distance: NaN, location: [pts[10].lng, pts[10].lat] }, validRev.waypoints[1]],
    }),
  );
});

test('six pins pass and seven pins throw for multi-leg input', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 20);
  const poly = encodePolyline5(pts);
  const revPts = pts.slice().reverse();

  const sixPinIndexes = [0, 4, 8, 12, 16, pts.length - 1];
  const fwdSixPins = sixPinIndexes.map((i) => pts[i]);
  const revSixPins = fwdSixPins.slice().reverse();
  const sixPinRes = reviewRoutePins(
    poly,
    sixPinIndexes,
    makeOsrmResponse(pts, fwdSixPins),
    makeOsrmResponse(revPts, revSixPins),
  );
  assert.equal(sixPinRes.ok, true);
  assert.ok(sixPinRes.forward.maxOffsetMeters < 1);
  assert.ok(sixPinRes.reverse.maxOffsetMeters < 1);

  const sevenPinIndexes = [0, 3, 6, 10, 13, 16, pts.length - 1];
  const fwdSevenPins = sevenPinIndexes.map((i) => pts[i]);
  const revSevenPins = fwdSevenPins.slice().reverse();
  assert.throws(() =>
    reviewRoutePins(
      poly,
      sevenPinIndexes,
      makeOsrmResponse(pts, fwdSevenPins),
      makeOsrmResponse(revPts, revSevenPins),
    ),
  );
});

test('same loop traversed in wrong order fails even with identical roads and length', () => {
  // Closed square loop (~1.1 km per side): A -> B -> C -> D -> A.
  const a: LatLng = { lat: 34.2, lng: -112.2 };
  const b: LatLng = { lat: 34.2, lng: -112.19 };
  const c: LatLng = { lat: 34.21, lng: -112.19 };
  const d: LatLng = { lat: 34.21, lng: -112.2 };

  const loopPts: LatLng[] = [a, b, c, d, a];
  const wrongOrderPts: LatLng[] = [a, d, c, b, a];
  const poly = encodePolyline5(loopPts);
  const indexes = [0, 1, 2, 3, 4];
  const fwdPins = indexes.map((i) => loopPts[i]);
  const revPins = fwdPins.slice().reverse();

  // Exact forward and reverse pass.
  const okRes = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(loopPts, fwdPins),
    makeOsrmResponse(wrongOrderPts, revPins),
  );
  assert.equal(okRes.ok, true);

  // Traversing the same loop in opposite winding order keeps length identical
  // but must fail offset alignment.
  const badRes = reviewRoutePins(
    poly,
    indexes,
    makeOsrmResponse(wrongOrderPts, fwdPins),
    makeOsrmResponse(wrongOrderPts, revPins),
  );
  assert.equal(badRes.ok, false);
  assert.ok(Math.abs(badRes.forward.lengthRatio - 1) < 1e-6);
  assert.ok(badRes.forward.maxOffsetMeters > 100);
  assert.ok(badRes.reverse.maxOffsetMeters < 1);
});

function makeStagedOsrmResponse(
  geometryPoints: LatLng[],
  waypointPoints: LatLng[],
  legSteps?: Array<Array<{ maneuver?: { type?: string; modifier?: string } }>>,
  snapDistance = 0,
) {
  const legs =
    legSteps ??
    Array.from({ length: waypointPoints.length - 1 }, () => [
      { maneuver: { type: 'depart' } },
      { maneuver: { type: 'turn', modifier: 'straight' } },
    ]);
  return {
    code: 'Ok',
    routes: [
      {
        geometry: encodePolyline5(geometryPoints),
        legs: legs.map((steps) => ({ steps })),
      },
    ],
    waypoints: waypointPoints.map((p) => ({
      distance: snapDistance,
      location: [p.lng, p.lat] as [number, number],
    })),
  };
}

test('reviewStagedDirection passes forward and reverse without mutating inputs', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 24); // 25 points
  const poly = encodePolyline5(pts);
  const originalCopy = pts.map((p) => ({ ...p }));

  const fwdRes = reviewStagedDirection(poly, pts, makeStagedOsrmResponse(pts, pts));
  assert.equal(fwdRes.ok, true);
  assert.equal(fwdRes.uTurns, 0);
  assert.ok(fwdRes.maxOffsetMeters < 1);
  assert.ok(Math.abs(fwdRes.lengthRatio - 1) < 1e-4);

  const revPts = pts.slice().reverse();
  const revRes = reviewStagedDirection(poly, pts, makeStagedOsrmResponse(revPts, revPts), true);
  assert.equal(revRes.ok, true);
  assert.equal(revRes.uTurns, 0);
  assert.ok(revRes.maxOffsetMeters < 1);
  assert.ok(Math.abs(revRes.lengthRatio - 1) < 1e-4);
  assert.deepEqual(pts, originalCopy);
});

test('reviewStagedDirection rejects U-turns and counts them', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 10);
  const poly = encodePolyline5(pts);
  const pins = [pts[0], pts[5], pts[10]];
  const resp = makeStagedOsrmResponse(pts, pins, [
    [{ maneuver: { type: 'turn', modifier: 'straight' } }, { maneuver: { type: 'turn', modifier: 'uturn' } }],
    [{ maneuver: { type: 'turn', modifier: 'uturn' } }],
  ]);

  const res = reviewStagedDirection(poly, pins, resp);
  assert.equal(res.ok, false);
  assert.equal(res.uTurns, 2);
  assert.ok(res.maxOffsetMeters < 1);
});

test('reviewStagedDirection fails on reversed track mismatch', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 10);
  const poly = encodePolyline5(pts);
  const pins = [pts[0], pts[5], pts[10]];
  const res = reviewStagedDirection(poly, pins, makeStagedOsrmResponse(pts, pins), true);
  assert.equal(res.ok, false);
  assert.equal(res.uTurns, 0);
  assert.ok(res.maxOffsetMeters > 1000);
});

test('reviewStagedDirection throws on missing step evidence, wrong leg count, or bad inputs', () => {
  const pts = eastWestLine(34.2, -112.2, -112.0, 25);
  const poly = encodePolyline5(pts);
  const pins = [pts[0], pts[12], pts[25]];
  const validResp = makeStagedOsrmResponse(pts, pins);

  assert.throws(() =>
    reviewStagedDirection(poly, pins, makeStagedOsrmResponse(pts, pins, [
      [{ maneuver: {} }], [{ maneuver: { type: 'arrive' } }],
    ])), /maneuver.type/);
  // Wrong leg count / missing legs / empty or missing steps / missing maneuver.
  assert.throws(() =>
    reviewStagedDirection(poly, pins, {
      ...validResp,
      routes: [{ geometry: validResp.routes[0].geometry }],
    }),
  );
  assert.throws(() =>
    reviewStagedDirection(poly, pins, makeStagedOsrmResponse(pts, pins, [[{ maneuver: { type: 'depart' } }]])),
  );
  assert.throws(() =>
    reviewStagedDirection(poly, pins, makeStagedOsrmResponse(pts, pins, [[{ maneuver: { type: 'depart' } }], []])),
  );
  assert.throws(() =>
    reviewStagedDirection(poly, pins, {
      ...validResp,
      routes: [{ geometry: validResp.routes[0].geometry, legs: [{ steps: [{}] }, { steps: [{ maneuver: { type: 'depart' } }] }] }],
    }),
  );
  assert.throws(() =>
    reviewStagedDirection(poly, pins, {
      ...validResp,
      routes: [{ geometry: validResp.routes[0].geometry, legs: [{}, { steps: [{ maneuver: { type: 'depart' } }] }] }],
    }),
  );

  // Bad waypoints / reverse flag.
  assert.throws(() => reviewStagedDirection(poly, [pts[0]], validResp));
  assert.throws(() => reviewStagedDirection(poly, pts, makeStagedOsrmResponse(pts, pts))); // 26 waypoints
  assert.throws(() =>
    reviewStagedDirection(poly, [{ lat: 95, lng: -112.2 }, pts[25]], validResp),
  );
  assert.throws(() =>
    reviewStagedDirection(poly, pins, validResp, 'true' as unknown as boolean),
  );
});
