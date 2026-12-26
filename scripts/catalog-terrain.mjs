/**
 * Pure offline terrain sampling and Terrarium tile/elevation helpers for RM-107.
 *
 * Strictly offline: zero network code, zero external dependencies.
 */

import { haversineMeters } from './catalog-corridors.mjs';

const MAX_SAMPLE_SPACING_KM = 0.25;
const TILE_SIZE = 256;
const DEFAULT_TERRARIUM_ZOOM = 11;
const MIN_ZOOM = 0;
const MAX_ZOOM = 22;
const MAX_MERCATOR_LAT = (Math.atan(Math.sinh(Math.PI)) * 180) / Math.PI;
const METERS_PER_FOOT = 0.3048;
const MAX_SPACING_M = MAX_SAMPLE_SPACING_KM * 1000;
const SPACING_TOLERANCE_M = 0.01;
const MAX_GRADE_RATIO = 0.15;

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
  let out = lng;
  while (out > 180) out -= 360;
  while (out < -180) out += 360;
  return out;
}

function roundDistanceKm(value) {
  const rounded = Number(value.toFixed(4));
  return rounded === 0 ? 0 : rounded;
}

function assertByte(value, name) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`Expected ${name} to be an integer between 0 and 255.`);
  }
}

/**
 * Resamples a decoded [{lat, lng}] track at even spacing <= 0.25 km along
 * actual cumulative haversine distance, preserving both exact endpoints and
 * scaling distanceKm proportionally to the supplied route distanceKm.
 * Intermediate distances are rounded to 4 decimal places.
 */
export function sampleTrack(path, distanceKm) {
  if (!Array.isArray(path) || path.length < 2) {
    throw new TypeError('path must be an array containing at least two {lat, lng} points.');
  }
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    throw new RangeError('distanceKm must be a positive finite number.');
  }

  for (let i = 0; i < path.length; i += 1) {
    if (!isValidLatLng(path[i])) {
      throw new RangeError(`Invalid coordinate at path[${i}].`);
    }
  }

  const cumM = [0];
  for (let i = 1; i < path.length; i += 1) {
    cumM.push(cumM[i - 1] + haversineMeters(path[i - 1], path[i]));
  }

  const totalM = cumM[cumM.length - 1];
  if (!Number.isFinite(totalM) || totalM <= 0) {
    throw new RangeError('path is collapsed and has zero cumulative length.');
  }

  const intervals = Math.max(1, Math.ceil(distanceKm / MAX_SAMPLE_SPACING_KM));
  if (intervals > 100000) throw new RangeError("Too many terrain samples.");
  const lastIndex = path.length - 1;
  const samples = [];
  let segIdx = 0;

  for (let i = 0; i <= intervals; i += 1) {
    if (i === 0) {
      samples.push({ lat: path[0].lat, lng: path[0].lng, distanceKm: 0 });
      continue;
    }
    if (i === intervals) {
      samples.push({ lat: path[lastIndex].lat, lng: path[lastIndex].lng, distanceKm });
      continue;
    }

    const targetM = (i / intervals) * totalM;
    while (segIdx < path.length - 2 && cumM[segIdx + 1] < targetM) {
      segIdx += 1;
    }

    const segStartM = cumM[segIdx];
    const segEndM = cumM[segIdx + 1];
    const segLen = segEndM - segStartM;
    const t = segLen > 0 ? Math.max(0, Math.min(1, (targetM - segStartM) / segLen)) : 0;
    const a = path[segIdx];
    const b = path[segIdx + 1];

    samples.push({
      lat: a.lat + t * (b.lat - a.lat),
      lng: normalizeLng(a.lng + t * wrapDeltaLng(b.lng - a.lng)),
      distanceKm: roundDistanceKm((targetM / totalM) * distanceKm),
    });
  }

  return samples;
}

/**
 * Returns Web Mercator slippy tile indices {x, y} and containing 256px pixel
 * indices {px, py} for a coordinate at the specified zoom level.
 */
export function terrariumPixel(lat, lng, zoom = DEFAULT_TERRARIUM_ZOOM) {
  if (typeof lat !== 'number' || !Number.isFinite(lat) || Math.abs(lat) > MAX_MERCATOR_LAT) {
    throw new RangeError(
      `lat must be a finite number within Web Mercator bounds (±${MAX_MERCATOR_LAT.toFixed(6)}).`,
    );
  }
  if (typeof lng !== 'number' || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    throw new RangeError('lng must be a finite number between -180 and 180.');
  }
  if (typeof zoom !== 'number' || !Number.isInteger(zoom) || zoom < MIN_ZOOM || zoom > MAX_ZOOM) {
    throw new RangeError(`zoom must be an integer between ${MIN_ZOOM} and ${MAX_ZOOM}.`);
  }

  const n = 2 ** zoom;
  const latRad = (lat * Math.PI) / 180;
  const worldX = ((lng + 180) / 360) * n * TILE_SIZE;
  const worldY =
    ((1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2) * n * TILE_SIZE;

  const maxWorldPx = n * TILE_SIZE - 1;
  const gx = Math.min(maxWorldPx, Math.max(0, Math.floor(worldX)));
  const gy = Math.min(maxWorldPx, Math.max(0, Math.floor(worldY)));
  const x = Math.floor(gx / TILE_SIZE);
  const y = Math.floor(gy / TILE_SIZE);

  return {
    x,
    y,
    px: gx - x * TILE_SIZE,
    py: gy - y * TILE_SIZE,
  };
}

/**
 * Converts Mapzen/AWS Terrarium RGB pixel bytes to elevation in rounded feet.
 */
export function terrariumFeet(r, g, b) {
  assertByte(r, 'r');
  assertByte(g, 'g');
  assertByte(b, 'b');

  const meters = r * 256 + g + b / 256 - 32768;
  const feet = Math.round(meters / METERS_PER_FOOT);
  return feet === 0 ? 0 : feet;
}

function isValidProfileSample(sample) {
  return (
    sample !== null &&
    typeof sample === 'object' &&
    typeof sample.distanceKm === 'number' &&
    typeof sample.elevationFt === 'number' &&
    Number.isFinite(sample.distanceKm) &&
    Number.isFinite(sample.elevationFt)
  );
}

/**
 * Validates a sampled terrain profile [{distanceKm, elevationFt}] against the
 * Mapzen quality screen used for catalog elevation profiles.
 */
export function reviewTerrainProfile(profile, distanceKm) {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return { ok: false, reason: 'Route distanceKm must be a finite positive number.' };
  }

  if (!Array.isArray(profile) || profile.length < 2) {
    return { ok: false, reason: 'Terrain profile must contain at least two samples.' };
  }

  for (let i = 0; i < profile.length; i += 1) {
    if (!isValidProfileSample(profile[i])) {
      return { ok: false, reason: 'Terrain profile contains an invalid or incomplete sample.' };
    }
  }

  if (profile[0].distanceKm !== 0) {
    return { ok: false, reason: 'First terrain sample distanceKm must be exactly 0.' };
  }

  if (profile[profile.length - 1].distanceKm !== distanceKm) {
    return { ok: false, reason: 'Last terrain sample distanceKm must equal route distanceKm.' };
  }

  for (let i = 1; i < profile.length; i += 1) {
    const prev = profile[i - 1];
    const curr = profile[i];
    const stepKm = curr.distanceKm - prev.distanceKm;

    if (!(stepKm > 0)) {
      return { ok: false, reason: 'Terrain sample distances must be strictly increasing.' };
    }

    const stepM = stepKm * 1000;
    if (stepM > MAX_SPACING_M + SPACING_TOLERANCE_M) {
      return { ok: false, reason: 'Terrain sample spacing exceeds 250 m maximum.' };
    }

    const deltaElevM = Math.abs(curr.elevationFt - prev.elevationFt) * METERS_PER_FOOT;
    if (deltaElevM > stepM * MAX_GRADE_RATIO) {
      return { ok: false, reason: 'Terrain elevation change exceeds 15% grade maximum.' };
    }
  }

  return { ok: true, reason: '' };
}

/**
 * Computes summary diagnostics for a sampled terrain profile
 * [{distanceKm, elevationFt}].
 */
export function summarizeTerrainProfile(profile) {
  if (!Array.isArray(profile) || profile.length < 2) {
    throw new TypeError('profile must be an array containing at least two samples.');
  }

  for (let i = 0; i < profile.length; i += 1) {
    if (!isValidProfileSample(profile[i])) {
      throw new RangeError(`Invalid terrain sample at profile[${i}].`);
    }
  }

  let minFt = profile[0].elevationFt;
  let maxFt = profile[0].elevationFt;
  let belowZeroCount = profile[0].elevationFt < 0 ? 1 : 0;
  let steepGradeCount = 0;
  let maxAbsGradePct = 0;
  let maxAbsGradeEndKm = profile[1].distanceKm;

  for (let i = 1; i < profile.length; i += 1) {
    const prev = profile[i - 1];
    const curr = profile[i];
    const stepKm = curr.distanceKm - prev.distanceKm;

    if (!(stepKm > 0)) {
      throw new RangeError('Terrain sample distances must be strictly increasing.');
    }

    if (curr.elevationFt < minFt) minFt = curr.elevationFt;
    if (curr.elevationFt > maxFt) maxFt = curr.elevationFt;
    if (curr.elevationFt < 0) belowZeroCount += 1;

    const stepM = stepKm * 1000;
    const deltaElevM = Math.abs(curr.elevationFt - prev.elevationFt) * METERS_PER_FOOT;
    if (deltaElevM > stepM * MAX_GRADE_RATIO) {
      steepGradeCount += 1;
    }

    const absGradePct = (deltaElevM / stepM) * 100;
    if (absGradePct > maxAbsGradePct) {
      maxAbsGradePct = absGradePct;
      maxAbsGradeEndKm = curr.distanceKm;
    }
  }

  return {
    sampleCount: profile.length,
    minFt,
    maxFt,
    belowZeroCount,
    steepGradeCount,
    maxAbsGradePct,
    maxAbsGradeEndKm,
  };
}
