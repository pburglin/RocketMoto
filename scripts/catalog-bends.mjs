/**
 * Offline bend detector for RM-001/RM-107 catalog review.
 *
 * Locates potential technical sections (>= 60 degree heading changes) along a
 * decoded [{lat, lng}] path for manual comparison against independent agency
 * curve data. Strictly offline: zero network requests, no difficulty inference,
 * and no speed advice.
 */

import { haversineMeters } from './catalog-corridors.mjs';
import { sampleTrack } from './catalog-terrain.mjs';

const SAMPLE_METERS = 20;
const LOOK_METERS = 60;
const MIN_TURN_DEGREES = 60;
const NMS_METERS = 140;
const TERRAIN_MAX_SAMPLE_SPACING_KM = 0.25;

function isValidLatLng(point) {
  return (
    point !== null &&
    typeof point === 'object' &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

function wrapDeltaLng(dLng) {
  if (dLng > 180) return dLng - 360;
  if (dLng < -180) return dLng + 360;
  return dLng;
}

function normalizeLng(lng) {
  let wrapped = lng;
  while (wrapped > 180) wrapped -= 360;
  while (wrapped < -180) wrapped += 360;
  return wrapped;
}

function interpolatePoint(a, b, t) {
  const lat = a.lat + (b.lat - a.lat) * t;
  const dLng = wrapDeltaLng(b.lng - a.lng);
  const lng = normalizeLng(a.lng + dLng * t);
  return { lat, lng };
}

function interpolateAtSegment(line, cumulative, idx, targetDistM) {
  const startDist = cumulative[idx];
  const endDist = cumulative[idx + 1];
  const segLen = endDist - startDist;
  if (segLen <= 0) {
    return line[idx];
  }
  const t = Math.max(0, Math.min(1, (targetDistM - startDist) / segLen));
  return interpolatePoint(line[idx], line[idx + 1], t);
}

function toRad(degrees) {
  return (degrees * Math.PI) / 180;
}

function toDeg(radians) {
  return (radians * 180) / Math.PI;
}

function roundDistanceKm(value) {
  const rounded = Number(value.toFixed(4));
  return rounded === 0 ? 0 : rounded;
}

function roundTurnDegrees(value) {
  const rounded = Number(value.toFixed(1));
  return rounded === 0 ? 0 : rounded;
}

function headingDegrees(a, b) {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(wrapDeltaLng(b.lng - a.lng));
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return toDeg(Math.atan2(y, x));
}

function absAngleDiffDegrees(a, b) {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function cumulativeDistancesMeters(line) {
  const cumulative = new Array(line.length);
  cumulative[0] = 0;
  for (let i = 1; i < line.length; i += 1) {
    cumulative[i] = cumulative[i - 1] + haversineMeters(line[i - 1], line[i]);
  }
  return cumulative;
}

/**
 * Finds heading changes >= 60 degrees along a decoded [{lat, lng}] path.
 *
 * Samples every ~20 m using sampleTrack/haversineMeters, compares the 60 m
 * approach heading against the 60 m departure heading with angle wrapping,
 * applies strongest-first non-maximum suppression within 140 m, and returns
 * results sorted ascending by distanceKm.
 *
 * Short tracks (< 120 m total length) return [] with no fabricated segments.
 * Outputs geometry measurements only: no difficulty inference or speed advice.
 */
export function findBends(line) {
  if (!Array.isArray(line) || line.length < 2) {
    return [];
  }

  for (let i = 0; i < line.length; i += 1) {
    if (!isValidLatLng(line[i])) {
      throw new RangeError(`Invalid coordinate at line[${i}].`);
    }
  }

  const cumulative = cumulativeDistancesMeters(line);
  const totalM = cumulative[line.length - 1];
  if (!Number.isFinite(totalM) || totalM < 2 * LOOK_METERS) {
    return [];
  }

  const intervals = Math.max(1, Math.ceil(totalM / SAMPLE_METERS));
  // sampleTrack enforces spacing <= 0.25 km; multiplying integer intervals by
  // exact binary fraction 0.25 yields exactly `intervals` uniform segments.
  const samples = sampleTrack(line, intervals * TERRAIN_MAX_SAMPLE_SPACING_KM);
  const stepM = totalM / intervals;
  const span = Math.max(1, Math.round(LOOK_METERS / stepM));

  if (samples.length - 1 < 2 * span) {
    return [];
  }

  const candidates = [];
  for (let i = span; i <= samples.length - 1 - span; i += 1) {
    const prev = samples[i - span];
    const curr = samples[i];
    const next = samples[i + span];

    if (haversineMeters(prev, curr) === 0 || haversineMeters(curr, next) === 0) {
      continue;
    }

    const approach = headingDegrees(prev, curr);
    const departure = headingDegrees(curr, next);
    const turnDegrees = absAngleDiffDegrees(approach, departure);

    if (turnDegrees >= MIN_TURN_DEGREES) {
      candidates.push({
        distM: (i / intervals) * totalM,
        lat: curr.lat,
        lng: curr.lng,
        turnDegrees,
      });
    }
  }

  // Exact original vertex candidates with 60 m approach/departure points via
  // cumulative distances and monotonic pointers to stay linear on long tracks.
  let prevIdx = 0;
  let nextIdx = 0;
  for (let i = 1; i < line.length - 1; i += 1) {
    const distM = cumulative[i];
    if (distM < LOOK_METERS || totalM - distM < LOOK_METERS) {
      continue;
    }

    const targetPrev = distM - LOOK_METERS;
    const targetNext = distM + LOOK_METERS;

    while (prevIdx + 1 < line.length - 1 && cumulative[prevIdx + 1] < targetPrev) {
      prevIdx += 1;
    }
    while (nextIdx + 1 < line.length - 1 && cumulative[nextIdx + 1] < targetNext) {
      nextIdx += 1;
    }

    const prev = interpolateAtSegment(line, cumulative, prevIdx, targetPrev);
    const curr = line[i];
    const next = interpolateAtSegment(line, cumulative, nextIdx, targetNext);

    if (haversineMeters(prev, curr) === 0 || haversineMeters(curr, next) === 0) {
      continue;
    }

    const approach = headingDegrees(prev, curr);
    const departure = headingDegrees(curr, next);
    const turnDegrees = absAngleDiffDegrees(approach, departure);

    if (turnDegrees >= MIN_TURN_DEGREES) {
      candidates.push({
        distM,
        lat: curr.lat,
        lng: curr.lng,
        turnDegrees,
      });
    }
  }

  if (candidates.length === 0) {
    return [];
  }

  // Non-maximum suppression within 140 m, strongest turn first.
  candidates.sort((a, b) => b.turnDegrees - a.turnDegrees || a.distM - b.distM);

  const kept = [];
  for (const cand of candidates) {
    if (kept.some((existing) => Math.abs(existing.distM - cand.distM) <= NMS_METERS)) {
      continue;
    }
    kept.push(cand);
  }

  kept.sort((a, b) => a.distM - b.distM);

  return kept.map((bend) => ({
    distanceKm: roundDistanceKm(bend.distM / 1000),
    lat: bend.lat,
    lng: bend.lng,
    turnDegrees: roundTurnDegrees(bend.turnDegrees),
  }));
}
