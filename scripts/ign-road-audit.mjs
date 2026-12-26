/**
 * Pure offline IGN BD TOPO road elevation audit helper for RM-107.
 *
 * Recreates the documented `ign-bdtopo` method from docs/catalog/README.md:
 * - Filters WFS GeoJSON LineString features to eligible roads:
 *   - `etat_de_l_objet`: allowed if omitted (undefined), excluded if supplied and !== 'En service'
 *   - `nature`: exact match for 'Route à 1 chaussée', 'Route à 2 chaussées', 'Bretelle', 'Rond-point'
 *   - `prive`: must be strictly `false`
 *   - `acces_vehicule_leger`: must be strictly 'Libre'
 *   - `methode_d_acquisition_altimetrique`: excludes 'Pas de Z'
 *   - Deduplicates by `cleabs` when present
 *   - Excludes segments with missing heights, non-finite coordinates, or negative endpoint elevations
 * - Uses a spatial grid of bounding boxes to accelerate nearest-segment lookup.
 * - Samples the decoded polyline5 track with `sampleTrack()` (<= 250 m spacing).
 * - Projects each sample onto the closest eligible segment (longitude scaled by cos(lat)),
 *   interpolates endpoint elevation linearly (no smoothing), and rounds to feet.
 * - Rejects missing heights, offsets > 25 m, and adjacent elevation changes > 15% of spacing,
 *   recording every invalid sample in `failures`.
 * - Validates complete profiles with `reviewTerrainProfile()`.
 * - Returns `entry: [sha256Hex, feetArray, 'ign-bdtopo']` only when `ok` is true.
 *
 * Strictly offline: zero network code, zero external dependencies, no CLI.
 */

import { createHash } from 'node:crypto';
import { decodePolyline5 } from './catalog-corridors.mjs';
import { reviewTerrainProfile, sampleTrack } from './catalog-terrain.mjs';

const EARTH_RADIUS_M = 6_371_000;
const METERS_PER_DEGREE = (EARTH_RADIUS_M * Math.PI) / 180;
const METERS_PER_FOOT = 0.3048;
const MAX_OFFSET_M = 25;
const MAX_GRADE_RATIO = 0.15;
const PROFILE_SOURCE_TAG = 'ign-bdtopo';

const GRID_LAT_DEG = 0.005;
const GRID_LNG_DEG = 0.005;
const MAX_SEGMENT_GRID_CELLS = 64;

const ALLOWED_NATURES = new Set([
  'Route à 1 chaussée',
  'Route à 2 chaussées',
  'Bretelle',
  'Rond-point',
]);

function isFiniteCoord(point) {
  return (
    Array.isArray(point) &&
    point.length >= 2 &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= 180 &&
    Math.abs(point[1]) <= 90
  );
}

function hasValidHeight(point) {
  return point.length >= 3 && Number.isFinite(point[2]) && point[2] >= 0 && point[2] <= 5000;
}

function isEligibleFeature(feature) {
  if (!feature || typeof feature !== 'object') return false;
  if (feature.type !== 'Feature') return false;

  const props = feature.properties;
  if (!props || typeof props !== 'object') return false;

  // WFS responses may omit etat_de_l_objet when filtered server-side; reject if supplied and not En service.
  if (
    props.etat_de_l_objet !== undefined &&
    props.etat_de_l_objet !== 'En service'
  ) {
    return false;
  }

  if (!ALLOWED_NATURES.has(props.nature)) return false;
  if (props.prive !== false) return false;
  if (props.acces_vehicule_leger !== 'Libre') return false;
  if (props.methode_d_acquisition_altimetrique === 'Pas de Z') return false;

  const geom = feature.geometry;
  if (!geom || geom.type !== 'LineString' || !Array.isArray(geom.coordinates) || geom.coordinates.length < 2) {
    return false;
  }

  return true;
}

function buildSegmentIndex(features) {
  const segments = [];
  const grid = new Map();
  const oversized = [];
  const seenCleabs = new Set();

  for (let i = 0; i < features.length; i += 1) {
    const feature = features[i];
    if (!isEligibleFeature(feature)) continue;

    const cleabs = feature.properties.cleabs;
    if (typeof cleabs === 'string' && cleabs.length > 0) {
      if (seenCleabs.has(cleabs)) continue;
      seenCleabs.add(cleabs);
    }

    const coords = feature.geometry.coordinates;
    for (let j = 1; j < coords.length; j += 1) {
      const a = coords[j - 1];
      const b = coords[j];
      if (!isFiniteCoord(a) || !isFiniteCoord(b)) continue;
      if (!hasValidHeight(a) || !hasValidHeight(b)) continue;
      if (a[0] === b[0] && a[1] === b[1]) continue;

      const minLat = Math.min(a[1], b[1]);
      const maxLat = Math.max(a[1], b[1]);
      const minLng = Math.min(a[0], b[0]);
      const maxLng = Math.max(a[0], b[0]);

      const segIdx = segments.length;
      segments.push({ a, b, minLat, maxLat, minLng, maxLng });

      const r0 = Math.floor(minLat / GRID_LAT_DEG);
      const r1 = Math.floor(maxLat / GRID_LAT_DEG);
      const c0 = Math.floor(minLng / GRID_LNG_DEG);
      const c1 = Math.floor(maxLng / GRID_LNG_DEG);
      const cellCount = (r1 - r0 + 1) * (c1 - c0 + 1);

      if (cellCount > MAX_SEGMENT_GRID_CELLS) {
        oversized.push(segIdx);
        continue;
      }

      for (let r = r0; r <= r1; r += 1) {
        for (let c = c0; c <= c1; c += 1) {
          const key = `${r}:${c}`;
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(segIdx);
        }
      }
    }
  }

  return { segments, grid, oversized };
}

function projectToSegment(lat, lng, scale, seg) {
  const { a, b } = seg;
  const x = (a[0] - lng) * scale;
  const y = (a[1] - lat) * METERS_PER_DEGREE;
  const dx = (b[0] - a[0]) * scale;
  const dy = (b[1] - a[1]) * METERS_PER_DEGREE;
  const denom = dx * dx + dy * dy;
  if (!(denom > 0)) {
    return { squared: Infinity, height: NaN };
  }
  const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / denom));
  const rx = x + t * dx;
  const ry = y + t * dy;
  return {
    squared: rx * rx + ry * ry,
    height: a[2] + t * (b[2] - a[2]),
  };
}

function findNearestHeight(lat, lng, index, marks, stamp) {
  const { segments, grid, oversized } = index;
  if (segments.length === 0) {
    return { height: NaN, offset: Infinity };
  }

  const latRad = (lat * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  const scale = METERS_PER_DEGREE * cosLat;
  const dLat = MAX_OFFSET_M / METERS_PER_DEGREE;
  const dLng = MAX_OFFSET_M / (METERS_PER_DEGREE * Math.max(0.05, Math.abs(cosLat)));

  const r0 = Math.floor((lat - dLat) / GRID_LAT_DEG);
  const r1 = Math.floor((lat + dLat) / GRID_LAT_DEG);
  const c0 = Math.floor((lng - dLng) / GRID_LNG_DEG);
  const c1 = Math.floor((lng + dLng) / GRID_LNG_DEG);

  let bestSquared = Infinity;
  let bestHeight = NaN;

  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      const bucket = grid.get(`${r}:${c}`);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i += 1) {
        const segIdx = bucket[i];
        if (marks[segIdx] === stamp) continue;
        marks[segIdx] = stamp;

        const res = projectToSegment(lat, lng, scale, segments[segIdx]);
        if (res.squared < bestSquared) {
          bestSquared = res.squared;
          bestHeight = res.height;
        }
      }
    }
  }

  for (let i = 0; i < oversized.length; i += 1) {
    const segIdx = oversized[i];
    if (marks[segIdx] === stamp) continue;
    marks[segIdx] = stamp;

    const res = projectToSegment(lat, lng, scale, segments[segIdx]);
    if (res.squared < bestSquared) {
      bestSquared = res.squared;
      bestHeight = res.height;
    }
  }

  if (bestSquared <= MAX_OFFSET_M * MAX_OFFSET_M) {
    return { height: bestHeight, offset: Math.sqrt(bestSquared) };
  }

  // Fallback scan only on failing samples to report exact nearest offsetM.
  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    if (marks[segIdx] === stamp) continue;
    const res = projectToSegment(lat, lng, scale, segments[segIdx]);
    if (res.squared < bestSquared) {
      bestSquared = res.squared;
      bestHeight = res.height;
    }
  }

  return {
    height: bestHeight,
    offset: Number.isFinite(bestSquared) ? Math.sqrt(bestSquared) : Infinity,
  };
}

/**
 * Audits a single route row against an array of IGN BD TOPO GeoJSON features.
 *
 * @param {{ id?: string, polyline: string, distanceKm: number }} row
 * @param {Array<object>} features
 * @returns {{
 *   ok: boolean,
 *   maxOffsetM: number | null,
 *   maxGradePercent: number,
 *   failures: Array<{ km: number, lat: number, lng: number, reason: string, offsetM: number | null, gradePercent: number | null }>,
 *   entry?: [string, number[], 'ign-bdtopo'],
 * }}
 */
export function auditIgnRoad(row, features) {
  if (!row || typeof row !== 'object') {
    throw new TypeError('row must be an object containing polyline and distanceKm.');
  }
  if (typeof row.polyline !== 'string' || row.polyline.length === 0) {
    throw new TypeError('row.polyline must be a non-empty encoded polyline string.');
  }
  if (typeof row.distanceKm !== 'number' || !Number.isFinite(row.distanceKm) || row.distanceKm <= 0) {
    throw new RangeError('row.distanceKm must be a positive finite number.');
  }
  if (!Array.isArray(features)) {
    throw new TypeError('features must be an array of IGN GeoJSON features.');
  }

  const path = decodePolyline5(row.polyline);
  if (path.length < 2) {
    throw new RangeError('row.polyline failed to decode into at least two valid coordinates.');
  }

  const samples = sampleTrack(path, row.distanceKm);
  const index = buildSegmentIndex(features);
  const marks = new Int32Array(index.segments.length);

  const profile = [];
  const feet = [];
  const failures = [];

  let maxOffsetM = 0;
  let hasFiniteOffset = false;
  let maxGradePercent = 0;
  let prevSample = null;
  let prevFeet = null;

  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    const { height, offset } = findNearestHeight(sample.lat, sample.lng, index, marks, i + 1);

    const finiteOffset = Number.isFinite(offset) ? offset : null;
    if (finiteOffset !== null) {
      hasFiniteOffset = true;
      if (finiteOffset > maxOffsetM) maxOffsetM = finiteOffset;
    }

    if (!Number.isFinite(height)) {
      failures.push({
        km: sample.distanceKm,
        lat: sample.lat,
        lng: sample.lng,
        reason: 'missing_height',
        offsetM: finiteOffset,
        gradePercent: null,
      });
      prevSample = null;
      prevFeet = null;
      continue;
    }

    if (offset > MAX_OFFSET_M) {
      failures.push({
        km: sample.distanceKm,
        lat: sample.lat,
        lng: sample.lng,
        reason: 'offset',
        offsetM: finiteOffset,
        gradePercent: null,
      });
      prevSample = null;
      prevFeet = null;
      continue;
    }

    const roundedFt = Math.round(height / METERS_PER_FOOT);
    const elevationFt = roundedFt === 0 ? 0 : roundedFt;

    if (prevSample !== null && prevFeet !== null) {
      const stepM = (sample.distanceKm - prevSample.distanceKm) * 1000;
      const deltaElevM = Math.abs(elevationFt - prevFeet) * METERS_PER_FOOT;
      const gradePercent = stepM > 0 ? (deltaElevM / stepM) * 100 : 0;

      if (gradePercent > maxGradePercent) maxGradePercent = gradePercent;

      if (deltaElevM > stepM * MAX_GRADE_RATIO) {
        failures.push({
          km: sample.distanceKm,
          lat: sample.lat,
          lng: sample.lng,
          reason: 'grade',
          offsetM: finiteOffset,
          gradePercent,
        });
      }
    }

    profile.push({ distanceKm: sample.distanceKm, elevationFt });
    feet.push(elevationFt);
    prevSample = sample;
    prevFeet = elevationFt;
  }

  let ok = failures.length === 0 && profile.length === samples.length;
  if (ok) {
    const review = reviewTerrainProfile(profile, row.distanceKm);
    if (!review.ok) {
      ok = false;
      const last = samples[samples.length - 1];
      failures.push({
        km: last.distanceKm,
        lat: last.lat,
        lng: last.lng,
        reason: review.reason || 'review_failed',
        offsetM: hasFiniteOffset ? maxOffsetM : null,
        gradePercent: null,
      });
    }
  }

  const result = {
    ok,
    maxOffsetM: hasFiniteOffset ? maxOffsetM : null,
    maxGradePercent,
    failures,
  };

  if (ok) {
    const hash = createHash('sha256').update(row.polyline).digest('hex');
    result.entry = [hash, feet, PROFILE_SOURCE_TAG];
  }

  return result;
}
