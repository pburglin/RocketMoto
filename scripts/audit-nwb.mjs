import { projectPointToSegment } from './catalog-reconcile.mjs';

const EARTH_RADIUS_M = 6_371_000;
const MAX_STEP_METERS = 2;
const MATCH_THRESHOLD_METERS = 20;
const MAX_HEADING_DIFF_DEG = 60;
const SAFE_LAT_METERS_PER_DEG = 109_000;
const ALLOWED_DIRECTIONS = new Set(['H', 'T', 'B']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

function wrapDeltaLng(dLng) {
  if (dLng > 180) return dLng - 360;
  if (dLng < -180) return dLng + 360;
  return dLng;
}

function haversineMeters(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(wrapDeltaLng(b.lng - a.lng));
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

function headingRadians(a, b) {
  const midLatRad = (((a.lat + b.lat) / 2) * Math.PI) / 180;
  const dx = wrapDeltaLng(b.lng - a.lng) * Math.cos(midLatRad);
  const dy = b.lat - a.lat;
  return Math.atan2(dx, dy);
}

function angleDiffDegrees(a, b) {
  let diff = Math.abs(a - b) % (2 * Math.PI);
  if (diff > Math.PI) diff = 2 * Math.PI - diff;
  return (diff * 180) / Math.PI;
}

function isHeadingCompatible(travelHeading, edge) {
  if (edge.dir === 'H' || edge.dir === 'B') {
    if (angleDiffDegrees(travelHeading, edge.fwdHeading) <= MAX_HEADING_DIFF_DEG) return true;
  }
  if (edge.dir === 'T' || edge.dir === 'B') {
    if (angleDiffDegrees(travelHeading, edge.revHeading) <= MAX_HEADING_DIFF_DEG) return true;
  }
  return false;
}

function validateTrack(track) {
  if (!Array.isArray(track) || track.length < 2) {
    throw new Error('Invalid track: expected an array with at least 2 points');
  }
  for (let i = 0; i < track.length; i += 1) {
    const pt = track[i];
    if (!isPlainObject(pt) || !isValidLatLng(pt.lat, pt.lng)) {
      throw new Error(`Invalid track coordinate at index ${i}`);
    }
  }
}

function parseLineCoords(coords, label) {
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new Error(`Invalid ${label}: expected at least 2 coordinates`);
  }
  const points = new Array(coords.length);
  for (let i = 0; i < coords.length; i += 1) {
    const pos = coords[i];
    if (!Array.isArray(pos) || pos.length < 2 || !isValidLatLng(pos[1], pos[0])) {
      throw new Error(`Invalid ${label} coordinate at index ${i}`);
    }
    points[i] = { lat: pos[1], lng: pos[0] };
  }
  return points;
}

function compileEdges(features) {
  if (!Array.isArray(features)) {
    throw new Error('Invalid features: expected an array of GeoJSON Features');
  }

  const edges = [];
  for (let i = 0; i < features.length; i += 1) {
    const feature = features[i];
    if (!isPlainObject(feature) || !isPlainObject(feature.properties)) {
      throw new Error(`Invalid NWB feature at index ${i}`);
    }
    const props = feature.properties;
    const rawId = props.wvk_id;
    const sectionId = rawId == null ? '' : String(rawId).trim();
    if (!sectionId) {
      throw new Error(`Missing NWB properties.wvk_id at index ${i}`);
    }

    const geom = feature.geometry;
    if (!isPlainObject(geom) || (geom.type !== 'LineString' && geom.type !== 'MultiLineString')) {
      throw new Error(`Invalid geometry at feature ${i}: expected LineString or MultiLineString`);
    }

    const lines =
      geom.type === 'LineString'
        ? [parseLineCoords(geom.coordinates, `feature ${i} LineString`)]
        : (() => {
            if (!Array.isArray(geom.coordinates) || geom.coordinates.length === 0) {
              throw new Error(`Invalid feature ${i} MultiLineString: expected at least one line`);
            }
            return geom.coordinates.map((coords, lineIdx) =>
              parseLineCoords(coords, `feature ${i} MultiLineString ${lineIdx}`),
            );
          })();

    const rawDir = typeof props.rijrichtng === 'string' ? props.rijrichtng.trim().toUpperCase() : '';
    if (!ALLOWED_DIRECTIONS.has(rawDir)) continue;

    for (const line of lines) {
      for (let j = 1; j < line.length; j += 1) {
        const a = line[j - 1];
        const b = line[j];
        if (a.lat === b.lat && a.lng === b.lng) continue;
        const fwdHeading = headingRadians(a, b);
        const revHeading = fwdHeading + Math.PI;
        const crossesAntimeridian = Math.abs(b.lng - a.lng) > 180;
        const minLat = Math.min(a.lat, b.lat);
        const maxLat = Math.max(a.lat, b.lat);
        edges.push({
          sectionId,
          dir: rawDir,
          a,
          b,
          fwdHeading,
          revHeading,
          minLat,
          maxLat,
          minLng: Math.min(a.lng, b.lng),
          maxLng: Math.max(a.lng, b.lng),
          maxAbsLat: Math.max(Math.abs(minLat), Math.abs(maxLat)),
          crossesAntimeridian,
        });
      }
    }
  }

  return edges;
}

function edgeLowerBoundMeters(pt, edge, bestDist) {
  const latGapDeg = Math.max(0, edge.minLat - pt.lat, pt.lat - edge.maxLat);
  const latGapM = latGapDeg * SAFE_LAT_METERS_PER_DEG;
  if (latGapM > bestDist) return latGapM;

  if (!edge.crossesAntimeridian && bestDist < 50_000) {
    const lngGapDeg = Math.max(0, edge.minLng - pt.lng, pt.lng - edge.maxLng);
    if (lngGapDeg > 0 && lngGapDeg < 10) {
      const cosLat = Math.cos((Math.min(90, Math.max(Math.abs(pt.lat), edge.maxAbsLat)) * Math.PI) / 180);
      const lngGapM = lngGapDeg * SAFE_LAT_METERS_PER_DEG * cosLat;
      if (lngGapM > bestDist) return lngGapM;
    }
  }
  return 0;
}

/**
 * Checks a track against already-filtered NWB GeoJSON line features,
 * sampling each segment (including both ends) every <= 2 m and comparing
 * only edges whose allowed travel direction (rijrichtng: H, T, B) is
 * within 60 degrees of the segment travel heading.
 */
export function auditNwb(track, features) {
  validateTrack(track);
  const edges = compileEdges(features);

  const matchedIds = new Set();
  let samples = 0;
  let unmatched = 0;
  let maxMeters = null;
  let worstPoint = null;
  let totalMeters = 0;

  for (let i = 0; i < track.length - 1; i += 1) {
    const start = track[i];
    const end = track[i + 1];
    const segMeters = haversineMeters(start, end);
    if (segMeters === 0) continue;
    totalMeters += segMeters;

    const travelHeading = headingRadians(start, end);
    const compatible = [];
    for (let eIdx = 0; eIdx < edges.length; eIdx += 1) {
      const edge = edges[eIdx];
      if (isHeadingCompatible(travelHeading, edge)) compatible.push(edge);
    }

    const steps = Math.max(1, Math.ceil(segMeters / MAX_STEP_METERS));
    const dLat = end.lat - start.lat;
    const dLng = wrapDeltaLng(end.lng - start.lng);
    let lastBestEdge = null;

    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const pt =
        s === 0
          ? { lat: start.lat, lng: start.lng }
          : s === steps
            ? { lat: end.lat, lng: end.lng }
            : { lat: start.lat + dLat * t, lng: start.lng + dLng * t };

      samples += 1;
      let bestDist = Infinity;
      let bestEdge = null;

      if (lastBestEdge !== null) {
        bestDist = projectPointToSegment(pt, lastBestEdge.a, lastBestEdge.b).distanceMeters;
        bestEdge = lastBestEdge;
      }

      for (let cIdx = 0; cIdx < compatible.length; cIdx += 1) {
        const edge = compatible[cIdx];
        if (edge === lastBestEdge) continue;
        if (bestDist < Infinity && edgeLowerBoundMeters(pt, edge, bestDist) > bestDist) continue;
        const { distanceMeters } = projectPointToSegment(pt, edge.a, edge.b);
        if (distanceMeters < bestDist) {
          bestDist = distanceMeters;
          bestEdge = edge;
        }
      }

      lastBestEdge = bestEdge;

      if (bestEdge === null) {
        unmatched += 1;
        continue;
      }

      if (maxMeters === null || bestDist > maxMeters) {
        maxMeters = bestDist;
        worstPoint = { lat: pt.lat, lng: pt.lng };
      }

      if (bestDist <= MATCH_THRESHOLD_METERS) {
        matchedIds.add(bestEdge.sectionId);
      } else {
        unmatched += 1;
      }
    }
  }

  if (!(totalMeters > 0)) {
    throw new Error('Invalid track: total length must be greater than zero');
  }

  return {
    samples,
    maxMeters,
    sectionIds: Array.from(matchedIds).sort(),
    unmatched,
    worstPoint,
  };
}
