// Offline RM-003 comparison. Esri paths use WGS84 [longitude, latitude] coordinates.
import { haversineMeters } from './catalog-corridors.mjs';
import { projectPointToSegment } from './catalog-reconcile.mjs';

function validateLine(points, label) {
  if (!Array.isArray(points) || points.length < 2) throw new Error(`Invalid ${label} line`);
  let length = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Number.isFinite(p?.lat) || Math.abs(p.lat) > 90 ||
        !Number.isFinite(p?.lng) || Math.abs(p.lng) > 180) {
      throw new Error(`Invalid ${label} coordinate at ${i}`);
    }
    if (i) length += haversineMeters(points[i - 1], p);
  }
  if (!(length > 0)) throw new Error(`Invalid ${label} length`);
  return points;
}

// Carry distance across vertices but restart at zero for each independent part.
function* sampleLine(points, spacingMeters) {
  yield points[0];
  let distance = 0, index = 1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const length = haversineMeters(a, b);
    const deltaLng = ((b.lng - a.lng + 540) % 360) - 180;
    while (index * spacingMeters < distance + length) {
      const fraction = (index * spacingMeters - distance) / length;
      const lng = a.lng + fraction * deltaLng;
      yield {
        lat: a.lat + fraction * (b.lat - a.lat),
        lng: lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng,
      };
      index++;
    }
    distance += length;
  }
  yield points.at(-1);
}

function emptyCoverage() {
  return { samples: 0, within100m: 0, within250m: 0, maxMeters: 0 };
}

function measure(lines, targets, spacingMeters) {
  const result = emptyCoverage();
  for (const line of lines) {
    for (const point of sampleLine(line, spacingMeters)) {
      let nearest = Infinity;
      for (const target of targets) {
        for (let i = 1; i < target.length; i++) {
          const { distanceMeters } = projectPointToSegment(point, target[i - 1], target[i]);
          nearest = Math.min(nearest, distanceMeters);
        }
      }
      result.samples++;
      if (nearest <= 100) result.within100m++;
      if (nearest <= 250) result.within250m++;
      result.maxMeters = Math.max(result.maxMeters, nearest);
    }
  }
  return result;
}

/** Thresholds count samples, including each path's actual endpoints. Per-feature coverage is agency to track. */
export function compareAgencyPath(track, features, { spacingMeters = 100 } = {}) {
  if (!Number.isFinite(spacingMeters) || spacingMeters <= 0) throw new Error('Invalid spacingMeters');
  validateLine(track, 'track');
  if (!Array.isArray(features) || !features.length) throw new Error('Missing Esri features');
  const roads = Array.from(features, feature => {
    const paths = feature?.geometry?.paths;
    const objectid = feature?.attributes?.objectid ?? feature?.attributes?.OBJECTID ?? feature?.attributes?.FID;
    if (!Array.isArray(paths) || !paths.length || objectid == null) throw new Error('Invalid Esri feature');
    const lines = Array.from(paths, path => {
      if (!Array.isArray(path)) throw new Error('Invalid Esri path');
      return validateLine(Array.from(path, p => {
        if (!Array.isArray(p)) throw new Error('Invalid Esri coordinate');
        return { lng: p[0], lat: p[1] };
      }), `Esri feature ${objectid}`);
    });
    return { objectid, lines };
  });

  const trackToAgency = measure([track], roads.flatMap(road => road.lines), spacingMeters);
  const agencyToTrack = emptyCoverage();
  const perFeature = roads.map(({ objectid, lines }) => {
    const coverage = measure(lines, [track], spacingMeters);
    agencyToTrack.samples += coverage.samples;
    agencyToTrack.within100m += coverage.within100m;
    agencyToTrack.within250m += coverage.within250m;
    agencyToTrack.maxMeters = Math.max(agencyToTrack.maxMeters, coverage.maxMeters);
    return { objectid, ...coverage };
  });
  return { spacingMeters, trackToAgency, agencyToTrack, perFeature };
}
