import { decodePolyline5, haversineMeters } from './catalog-corridors.mjs';

const MIN_PINS = 2;
const MAX_PINS = 6;
const MAX_STAGED_PINS = 25;
const MAX_WAYPOINT_OFFSET_METERS = 20;
const MAX_TRACK_OFFSET_METERS = 100;
const MAX_LENGTH_RATIO_DELTA = 0.02;

function wrapDeltaLng(dLng) {
  if (dLng > 180) return dLng - 360;
  if (dLng < -180) return dLng + 360;
  return dLng;
}

function isValidLatLng(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

function decodeRequiredPolyline(encoded, label) {
  if (typeof encoded !== 'string' || encoded.length === 0) {
    throw new Error(`${label} must be a non-empty encoded polyline5 string.`);
  }
  const points = decodePolyline5(encoded);
  if (points.length < 2) {
    throw new Error(`${label} must decode to at least 2 valid points.`);
  }
  return points;
}

function validateIndexes(indexes, pointCount) {
  if (!Array.isArray(indexes)) {
    throw new Error('indexes must be an array.');
  }
  if (indexes.length < MIN_PINS || indexes.length > MAX_PINS) {
    throw new Error(`indexes must contain between ${MIN_PINS} and ${MAX_PINS} pin indexes.`);
  }
  for (let i = 0; i < indexes.length; i += 1) {
    const idx = indexes[i];
    if (!Number.isInteger(idx)) {
      throw new Error(`indexes[${i}] must be an integer.`);
    }
    if (idx < 0 || idx >= pointCount) {
      throw new Error(`indexes[${i}] is out of bounds for polyline length ${pointCount}.`);
    }
    if (i > 0 && idx <= indexes[i - 1]) {
      throw new Error('indexes must be strictly increasing.');
    }
  }
  if (indexes[0] !== 0) {
    throw new Error('indexes must start at 0.');
  }
  if (indexes[indexes.length - 1] !== pointCount - 1) {
    throw new Error(`indexes must end at ${pointCount - 1}.`);
  }
}

function parseOsrmResponse(response, expectedWaypointCount, label) {
  if (!response || typeof response !== 'object') {
    throw new Error(`${label} must be an OSRM response object.`);
  }
  if (response.code !== 'Ok') {
    throw new Error(`${label}.code must be "Ok".`);
  }
  if (!Array.isArray(response.routes) || response.routes.length < 1 || !response.routes[0]) {
    throw new Error(`${label}.routes must contain at least one route.`);
  }
  const route = response.routes[0];
  if (typeof route !== 'object') {
    throw new Error(`${label}.routes[0] must be an object.`);
  }
  const geometry = decodeRequiredPolyline(route.geometry, `${label}.routes[0].geometry`);

  if (!Array.isArray(response.waypoints)) {
    throw new Error(`${label}.waypoints must be an array.`);
  }
  if (response.waypoints.length !== expectedWaypointCount) {
    throw new Error(
      `${label}.waypoints length (${response.waypoints.length}) must match expected pin count (${expectedWaypointCount}).`,
    );
  }

  const waypoints = response.waypoints.map((wp, i) => {
    if (!wp || typeof wp !== 'object') {
      throw new Error(`${label}.waypoints[${i}] must be an object.`);
    }
    if (typeof wp.distance !== 'number' || !Number.isFinite(wp.distance) || wp.distance < 0) {
      throw new Error(`${label}.waypoints[${i}].distance must be a non-negative finite number.`);
    }
    if (!Array.isArray(wp.location) || wp.location.length < 2) {
      throw new Error(`${label}.waypoints[${i}].location must be a [lng, lat] array.`);
    }
    const [lng, lat] = wp.location;
    if (!isValidLatLng(lat, lng)) {
      throw new Error(`${label}.waypoints[${i}].location must contain valid finite [lng, lat].`);
    }
    return {
      distance: wp.distance,
      location: { lat, lng },
    };
  });

  return { geometry, waypoints };
}

function buildNormalizedCumulative(points) {
  const cum = new Array(points.length);
  cum[0] = 0;
  for (let i = 1; i < points.length; i += 1) {
    cum[i] = cum[i - 1] + haversineMeters(points[i - 1], points[i]);
  }
  const total = cum[points.length - 1];
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error('Polyline must have positive total length.');
  }
  const fracs = new Array(points.length);
  for (let i = 0; i < points.length - 1; i += 1) {
    fracs[i] = cum[i] / total;
  }
  fracs[points.length - 1] = 1;
  return { total, fracs };
}

function maxAlignedOffsetMeters(srcPoints, srcFracs, dstPoints, dstFracs) {
  let segIdx = 0;
  let maxOffset = 0;
  const lastSeg = dstPoints.length - 2;

  for (let i = 0; i < srcPoints.length; i += 1) {
    const f = srcFracs[i];
    while (segIdx < lastSeg && dstFracs[segIdx + 1] < f) {
      segIdx += 1;
    }
    const f0 = dstFracs[segIdx];
    const f1 = dstFracs[segIdx + 1];
    const span = f1 - f0;
    const t = span > 0 ? Math.max(0, Math.min(1, (f - f0) / span)) : 0;
    const p0 = dstPoints[segIdx];
    const p1 = dstPoints[segIdx + 1];
    const interp = {
      lat: p0.lat + t * (p1.lat - p0.lat),
      lng: p0.lng + t * wrapDeltaLng(p1.lng - p0.lng),
    };
    const offset = haversineMeters(srcPoints[i], interp);
    if (offset > maxOffset) {
      maxOffset = offset;
    }
  }

  return maxOffset;
}

function evaluateDirection(origPoints, origTotal, origFracs, expectedPins, response, label) {
  const { geometry, waypoints } = parseOsrmResponse(response, expectedPins.length, label);
  const { total: calcTotal, fracs: calcFracs } = buildNormalizedCumulative(geometry);

  let waypointsOk = true;
  for (let i = 0; i < expectedPins.length; i += 1) {
    const wp = waypoints[i];
    const locOffset = haversineMeters(wp.location, expectedPins[i]);
    if (wp.distance > MAX_WAYPOINT_OFFSET_METERS || locOffset > MAX_WAYPOINT_OFFSET_METERS) {
      waypointsOk = false;
      break;
    }
  }

  const calcToOrig = maxAlignedOffsetMeters(geometry, calcFracs, origPoints, origFracs);
  const origToCalc = maxAlignedOffsetMeters(origPoints, origFracs, geometry, calcFracs);
  const maxOffsetMeters = Math.max(calcToOrig, origToCalc);
  const lengthRatio = calcTotal / origTotal;
  const lengthOk =
    lengthRatio >= 1 - MAX_LENGTH_RATIO_DELTA && lengthRatio <= 1 + MAX_LENGTH_RATIO_DELTA;
  const offsetOk = maxOffsetMeters <= MAX_TRACK_OFFSET_METERS;

  return {
    ok: waypointsOk && lengthOk && offsetOk,
    result: {
      maxOffsetMeters,
      lengthRatio,
    },
  };
}

/**
 * Validates forward and reverse OSRM route responses against an original
 * encoded polyline5 track and ordered pin indexes. Pure offline.
 *
 * @param {string} polyline - Original encoded polyline5 string.
 * @param {number[]} indexes - Strictly increasing pin indexes (2..6, incl. 0 and last).
 * @param {object} forward - OSRM response object for forward pin order.
 * @param {object} reverse - OSRM response object for reverse pin order.
 * @returns {{ok: boolean, forward: {ok: boolean, maxOffsetMeters: number, lengthRatio: number}, reverse: {ok: boolean, maxOffsetMeters: number, lengthRatio: number}}}
 */
export function reviewRoutePins(polyline, indexes, forward, reverse) {
  const origForward = decodeRequiredPolyline(polyline, 'polyline');
  validateIndexes(indexes, origForward.length);

  const origReverse = origForward.slice().reverse();
  const { total: origTotal, fracs: forwardFracs } = buildNormalizedCumulative(origForward);
  const { total: revTotal, fracs: reverseFracs } = buildNormalizedCumulative(origReverse);

  const forwardPins = indexes.map((idx) => origForward[idx]);
  const reversePins = forwardPins.slice().reverse();

  const fwd = evaluateDirection(origForward, origTotal, forwardFracs, forwardPins, forward, 'forward');
  const rev = evaluateDirection(origReverse, revTotal, reverseFracs, reversePins, reverse, 'reverse');

  return {
    ok: fwd.ok && rev.ok,
    forward: { ...fwd.result, ok: fwd.ok },
    reverse: { ...rev.result, ok: rev.ok },
  };
}

function validateWaypoints(waypoints) {
  if (!Array.isArray(waypoints)) {
    throw new Error('waypoints must be an array.');
  }
  if (waypoints.length < MIN_PINS || waypoints.length > MAX_STAGED_PINS) {
    throw new Error(`waypoints must contain between ${MIN_PINS} and ${MAX_STAGED_PINS} points.`);
  }
  return waypoints.map((wp, i) => {
    if (!wp || typeof wp !== 'object' || !isValidLatLng(wp.lat, wp.lng)) {
      throw new Error(`waypoints[${i}] must have valid finite lat and lng.`);
    }
    return { lat: wp.lat, lng: wp.lng };
  });
}

function countOsrmUTurns(response, expectedWaypointCount, label) {
  const legs = response.routes[0].legs;
  const expectedLegCount = expectedWaypointCount - 1;
  if (!Array.isArray(legs) || legs.length !== expectedLegCount) {
    throw new Error(
      `${label}.routes[0].legs length must match expected leg count (${expectedLegCount}).`,
    );
  }
  let uTurns = 0;
  for (let i = 0; i < legs.length; i += 1) {
    const leg = legs[i];
    if (!leg || typeof leg !== 'object' || !Array.isArray(leg.steps) || leg.steps.length === 0) {
      throw new Error(`${label}.routes[0].legs[${i}].steps must be a non-empty array.`);
    }
    for (let j = 0; j < leg.steps.length; j += 1) {
      const step = leg.steps[j];
      if (!step || typeof step !== 'object' || !step.maneuver || typeof step.maneuver !== 'object') {
        throw new Error(`${label}.routes[0].legs[${i}].steps[${j}].maneuver must be an object.`);
      }
      if (typeof step.maneuver.type !== 'string' || !step.maneuver.type.trim()) {
        throw new Error(`${label}.routes[0].legs[${i}].steps[${j}].maneuver.type is required.`);
      }
      if (step.maneuver.modifier === 'uturn') {
        uTurns += 1;
      }
    }
  }
  return uTurns;
}

/**
 * Validates a staged route OSRM response for one direction against an original
 * encoded polyline5 track and ordered original {lat, lng} waypoints (2..25).
 * Pure offline; fails closed on missing leg/step evidence or wrong leg count.
 *
 * @param {string} polyline - Original encoded polyline5 string.
 * @param {Array<{lat: number, lng: number}>} waypoints - Ordered original waypoints (2..25).
 * @param {object} response - OSRM response object for the requested direction.
 * @param {boolean} [reverse=false] - Whether to reverse copies of the line and waypoints.
 * @returns {{ok: boolean, maxOffsetMeters: number, lengthRatio: number, uTurns: number}}
 */
export function reviewStagedDirection(polyline, waypoints, response, reverse = false) {
  if (typeof reverse !== 'boolean') {
    throw new Error('reverse must be a boolean.');
  }
  const origPoints = decodeRequiredPolyline(polyline, 'polyline');
  const origWaypoints = validateWaypoints(waypoints);
  const linePoints = reverse ? origPoints.slice().reverse() : origPoints;
  const expectedPins = reverse ? origWaypoints.slice().reverse() : origWaypoints;
  const { total, fracs } = buildNormalizedCumulative(linePoints);
  const label = reverse ? 'reverse' : 'forward';

  const evaluated = evaluateDirection(linePoints, total, fracs, expectedPins, response, label);
  const uTurns = countOsrmUTurns(response, expectedPins.length, label);

  return {
    ok: evaluated.ok && uTurns === 0,
    maxOffsetMeters: evaluated.result.maxOffsetMeters,
    lengthRatio: evaluated.result.lengthRatio,
    uTurns,
  };
}
