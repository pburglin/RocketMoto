/**
 * Pure offline road surface audit helper for RM-003 and RM-107.
 *
 * Samples a decoded [{lat, lng}] track at ~20 m spacing using sampleTrack()
 * and matches each sample to its nearest WGS84 Esri polyline feature segment
 * via projectPointToSegment(), with exact spherical bounding-box pruning.
 */

import { haversineMeters } from './catalog-corridors.mjs';
import { projectPointToSegment } from './catalog-reconcile.mjs';
import { sampleTrack } from './catalog-terrain.mjs';

const EARTH_RADIUS_M = 6_371_000;
const SPACING_SCALE = 12.5; // sampleTrack uses 250 m max spacing; 250 / 12.5 = 20 m
const UNKNOWN_SURFACE = 'Unknown';
const DEG_TO_RAD = Math.PI / 180;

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

function isValidCoordPair(coord) {
  return (
    Array.isArray(coord) &&
    coord.length >= 2 &&
    typeof coord[0] === 'number' &&
    typeof coord[1] === 'number' &&
    Number.isFinite(coord[0]) &&
    Number.isFinite(coord[1]) &&
    Math.abs(coord[0]) <= 180 &&
    Math.abs(coord[1]) <= 90
  );
}

function normalizeSurface(attributes) {
  const raw = attributes?.SurfaceType_Value;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return UNKNOWN_SURFACE;
  }
  return raw;
}

function buildSegmentBounds(start, end) {
  const minLat = Math.min(start.lat, end.lat);
  const maxLat = Math.max(start.lat, end.lat);
  const minLng = Math.min(start.lng, end.lng);
  const maxLng = Math.max(start.lng, end.lng);
  const crossesAntimeridian = Math.abs(end.lng - start.lng) > 180;
  const maxAbsLat = Math.max(Math.abs(minLat), Math.abs(maxLat));
  const minCosLat = Math.max(0, Math.cos(maxAbsLat * DEG_TO_RAD));

  return {
    start,
    end,
    minLat,
    maxLat,
    minLng,
    maxLng,
    crossesAntimeridian,
    minCosLat,
  };
}

function bboxLowerBoundMeters(point, pointCosLat, bounds) {
  const latDiffDeg =
    point.lat < bounds.minLat
      ? bounds.minLat - point.lat
      : point.lat > bounds.maxLat
        ? point.lat - bounds.maxLat
        : 0;

  let lngDiffDeg = 0;
  if (!bounds.crossesAntimeridian) {
    if (point.lng < bounds.minLng) {
      lngDiffDeg = Math.min(bounds.minLng - point.lng, point.lng + 360 - bounds.maxLng);
    } else if (point.lng > bounds.maxLng) {
      lngDiffDeg = Math.min(point.lng - bounds.maxLng, bounds.minLng + 360 - point.lng);
    }
  }

  const sinLat = Math.sin((latDiffDeg * DEG_TO_RAD) / 2);
  const sinLng = Math.sin((lngDiffDeg * DEG_TO_RAD) / 2);
  const h = sinLat * sinLat + pointCosLat * bounds.minCosLat * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function prepareFeatures(features) {
  if (!Array.isArray(features) || features.length === 0) {
    throw new TypeError('features must be a non-empty array of WGS84 Esri polyline features.');
  }

  const prepared = [];

  for (let i = 0; i < features.length; i += 1) {
    const feature = features[i];
    if (feature === null || typeof feature !== 'object') {
      throw new TypeError(`Invalid feature at features[${i}].`);
    }

    const paths = feature.geometry?.paths;
    if (!Array.isArray(paths) || paths.length === 0) {
      throw new TypeError(`Invalid geometry.paths at features[${i}].`);
    }

    // Preserve input order for ties while bounding long agency polylines in
    // small contiguous blocks. A distant block can skip all its projections.
    const surface = normalizeSurface(feature.attributes);
    let segments = [];
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    let crossesAntimeridian = false;
    let minCosLat = Infinity;

    function flushBlock() {
      if (!segments.length) return;
      prepared.push({ surface, minLat, maxLat, minLng, maxLng, crossesAntimeridian, minCosLat, segments });
      segments = [];
      minLat = minLng = minCosLat = Infinity;
      maxLat = maxLng = -Infinity;
      crossesAntimeridian = false;
    }

    for (let p = 0; p < paths.length; p += 1) {
      const path = paths[p];
      if (!Array.isArray(path) || path.length < 2) {
        throw new TypeError(`Invalid polyline path at features[${i}].geometry.paths[${p}].`);
      }

      for (let j = 0; j < path.length; j += 1) {
        if (!isValidCoordPair(path[j])) {
          throw new RangeError(
            `Invalid coordinate at features[${i}].geometry.paths[${p}][${j}].`,
          );
        }
      }

      for (let j = 1; j < path.length; j += 1) {
        const start = { lat: path[j - 1][1], lng: path[j - 1][0] };
        const end = { lat: path[j][1], lng: path[j][0] };
        const seg = buildSegmentBounds(start, end);
        if (segments.length === 64) flushBlock();
        segments.push(seg);

        if (seg.minLat < minLat) minLat = seg.minLat;
        if (seg.maxLat > maxLat) maxLat = seg.maxLat;
        if (seg.minLng < minLng) minLng = seg.minLng;
        if (seg.maxLng > maxLng) maxLng = seg.maxLng;
        if (seg.crossesAntimeridian) crossesAntimeridian = true;
        if (seg.minCosLat < minCosLat) minCosLat = seg.minCosLat;
      }
    }

    flushBlock();
  }

  return prepared;
}

/**
 * Audits a decoded [{lat, lng}] track against WGS84 Esri polyline features
 * containing attributes.OBJECTID, attributes.SurfaceType_Value, and geometry.paths.
 *
 * Returns { samples, maxMeters, counts } where counts maps exact surface text
 * (or "Unknown" for missing/blank surface values) to sample count.
 *
 * When optional third argument options is supplied with gapThresholdMeters
 * (must be a finite nonnegative number), the return object also includes
 * gaps: an array of contiguous runs of samples strictly beyond the threshold
 * (distanceMeters > gapThresholdMeters). Each gap entry has
 * { startKm, endKm, samples, maxMeters, peakLat, peakLng }, where startKm and
 * endKm are sample.distanceKm / SPACING_SCALE without rounding (note that
 * sampleTrack() rounds intermediate scaled distanceKm values to 4 decimal
 * places). On ties for a run's maximum distance, the first sample's peakLat
 * and peakLng are kept. A run extending to the final sample is included.
 * When options or options.gapThresholdMeters is omitted (undefined), the
 * returned object omits gaps to preserve the previous return shape exactly.
 */
export function auditSurface(track, features, options) {
  let gapThresholdMeters;
  if (options !== undefined) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
      throw new TypeError('options must be an object when provided.');
    }
    if (options.gapThresholdMeters !== undefined) {
      if (typeof options.gapThresholdMeters !== 'number') {
        throw new TypeError('options.gapThresholdMeters must be a finite nonnegative number.');
      }
      if (!Number.isFinite(options.gapThresholdMeters) || options.gapThresholdMeters < 0) {
        throw new RangeError('options.gapThresholdMeters must be a finite nonnegative number.');
      }
      gapThresholdMeters = options.gapThresholdMeters;
    }
  }

  if (!Array.isArray(track) || track.length < 2) {
    throw new TypeError('track must be an array containing at least two {lat, lng} points.');
  }

  for (let i = 0; i < track.length; i += 1) {
    if (!isValidLatLng(track[i])) {
      throw new RangeError(`Invalid coordinate at track[${i}].`);
    }
  }

  let totalMeters = 0;
  for (let i = 1; i < track.length; i += 1) {
    totalMeters += haversineMeters(track[i - 1], track[i]);
  }
  if (!Number.isFinite(totalMeters) || totalMeters <= 0) {
    throw new RangeError('track is collapsed and has zero cumulative length.');
  }

  const prepared = prepareFeatures(features);
  const scaledDistanceKm = (totalMeters / 1000) * SPACING_SCALE;
  const sampled = sampleTrack(track, scaledDistanceKm);

  const countMap = new Map();
  let maxMeters = 0;
  const trackGaps = gapThresholdMeters !== undefined;
  const gaps = trackGaps ? [] : null;
  let activeGap = null;

  let previousSegment = null;
  for (let s = 0; s < sampled.length; s += 1) {
    const point = sampled[s];
    const pointLatRad = point.lat * DEG_TO_RAD;
    const pointCosLat = Math.max(0, Math.cos(pointLatRad));

    // Reproject the previous winner for an upper bound only. Still scan
    // in source order so an earlier equally close surface wins.
    const ceiling = previousSegment && prepared.length > 1
      ? projectPointToSegment(point, previousSegment.start, previousSegment.end).distanceMeters + 1e-6
      : Infinity;
    let bestMeters = Infinity;
    let bestSurface = UNKNOWN_SURFACE;

    for (let f = 0; f < prepared.length; f += 1) {
      const feature = prepared[f];
      if (
        bboxLowerBoundMeters(point, pointCosLat, feature) > Math.min(ceiling, bestMeters)
      ) {
        continue;
      }

      const { segments } = feature;
      for (let k = 0; k < segments.length; k += 1) {
        const seg = segments[k];
        if (
          Number.isFinite(bestMeters) &&
          bboxLowerBoundMeters(point, pointCosLat, seg) > bestMeters
        ) {
          continue;
        }

        const { distanceMeters } = projectPointToSegment(point, seg.start, seg.end);
        if (distanceMeters < bestMeters) {
          bestMeters = distanceMeters;
          bestSurface = feature.surface;
          previousSegment = seg;
        }
      }
    }

    if (bestMeters > maxMeters) {
      maxMeters = bestMeters;
    }
    countMap.set(bestSurface, (countMap.get(bestSurface) ?? 0) + 1);

    if (trackGaps) {
      if (bestMeters > gapThresholdMeters) {
        const km = point.distanceKm / SPACING_SCALE;
        if (activeGap === null) {
          activeGap = {
            startKm: km,
            endKm: km,
            samples: 1,
            maxMeters: bestMeters,
            peakLat: point.lat,
            peakLng: point.lng,
          };
        } else {
          activeGap.endKm = km;
          activeGap.samples += 1;
          if (bestMeters > activeGap.maxMeters) {
            activeGap.maxMeters = bestMeters;
            activeGap.peakLat = point.lat;
            activeGap.peakLng = point.lng;
          }
        }
      } else if (activeGap !== null) {
        gaps.push(activeGap);
        activeGap = null;
      }
    }
  }

  if (trackGaps && activeGap !== null) {
    gaps.push(activeGap);
  }

  const result = {
    samples: sampled.length,
    maxMeters,
    counts: Object.fromEntries(countMap),
  };
  if (trackGaps) {
    result.gaps = gaps;
  }
  return result;
}
