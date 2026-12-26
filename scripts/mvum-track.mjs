import { haversineKm } from '../src/lib/geo.ts';
import { decodePolyline5, encodePolyline5 } from '../src/lib/polyline.ts';

const requiredAttributes = {
  trailstatus: 'EX - EXISTING',
  trailsystem: 'NFST - NATIONAL FOREST SYSTEM TRAIL',
  jurisdiction: 'FS - FOREST SERVICE',
  seasonal: 'yearlong',
  motorcycle: 'open',
  motorcycle_datesopen: '01/01-12/31',
};

// Geographic sanity check for USFS coordinates, not a survey of national borders.
function inUSBounds(lat, lng) {
  return (lat >= 24.39 && lat <= 49.39 && lng >= -124.85 && lng <= -66.93) ||
    (lat >= 51.2 && lat <= 71.4 && (lng <= -129.97 || lng >= 172.4) && Math.abs(lng) <= 180) ||
    (lat >= 18.9 && lat <= 22.24 && lng >= -160.26 && lng <= -154.8) ||
    (lat >= 17.88 && lat <= 18.52 && lng >= -67.96 && lng <= -65.2);
}

function isWgs84(reference) {
  return reference?.wkid === 4326 &&
    (reference.latestWkid === undefined || reference.latestWkid === 4326);
}

// Reviews a single USFS MVUM trail query result. Designation does not establish
// current opening, access to a trailhead, or absence of temporary closure orders.
export function reviewMvumTrack(response, identity) {
  if (!response || 'error' in response ||
      (response.exceededTransferLimit !== undefined && response.exceededTransferLimit !== false)) {
    throw new Error('Failed or truncated MVUM response');
  }
  if (!Array.isArray(response.features) || response.features.length !== 1) {
    throw new Error('Expected exactly one MVUM feature');
  }
  const { attributes, geometry } = response.features[0] ?? {};
  for (const key of ['id', 'adminorg', 'rte_cn']) {
    const expected = identity?.[key];
    if (typeof expected !== 'string' || !expected.trim() || attributes?.[key] !== expected) {
      throw new Error('Missing or mismatched MVUM identity field ' + key);
    }
  }
  for (const [key, value] of Object.entries(requiredAttributes)) {
    if (attributes[key] !== value) throw new Error('Rejected MVUM designation field ' + key);
  }
  if (!isWgs84(response.spatialReference) ||
      (geometry?.spatialReference !== undefined && !isWgs84(geometry.spatialReference))) {
    throw new Error('Expected WGS84 (4326) geometry');
  }
  if ((response.geometryType !== undefined && response.geometryType !== 'esriGeometryPolyline') ||
      response.transform !== undefined || !Array.isArray(geometry?.paths) ||
      geometry.paths.length !== 1 || !Array.isArray(geometry.paths[0]) || geometry.paths[0].length < 2) {
    throw new Error('Expected one continuous, unquantized MVUM path');
  }

  const points = [];
  let lengthKm = 0;
  let maxGapM = 0;
  for (const position of geometry.paths[0]) {
    if (!Array.isArray(position) || position.length !== 2 || !position.every(Number.isFinite) ||
        !inUSBounds(position[1], position[0])) {
      throw new Error('Invalid MVUM coordinate or outside US bounds');
    }
    const point = { lat: position[1], lng: position[0] };
    if (points.length) {
      const step = haversineKm(points.at(-1), point);
      if (step * 1000 > 250) throw new Error('MVUM gap exceeds 250 m');
      maxGapM = Math.max(maxGapM, step * 1000);
      lengthKm += step;
    }
    points.push(point);
  }
  const polyline = encodePolyline5(points);
  const decoded = decodePolyline5(polyline);
  if (decoded.length !== points.length || !decoded.some(p => p.lat !== decoded[0].lat || p.lng !== decoded[0].lng)) {
    throw new Error('Unusable MVUM polyline');
  }
  return {
    points,
    polyline,
    distanceKm: Number(lengthKm.toFixed(2)),
    endpointGapM: haversineKm(points[0], points.at(-1)) * 1000,
    maxGapM,
  };
}
