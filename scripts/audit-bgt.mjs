const EARTH_RADIUS_M = 6_371_000;
const EPS = 1e-12;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidLatLng(point) {
  return (
    isPlainObject(point) &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

function isSet(value) {
  if (value === null || value === undefined) return false;
  return typeof value !== 'string' || value.trim() !== '';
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

function validateAndDensifyTrack(track, maxStepMeters = 1) {
  if (!Array.isArray(track) || track.length < 2) {
    throw new Error('Invalid track: expected an array with at least 2 points');
  }
  for (let i = 0; i < track.length; i += 1) {
    if (!isValidLatLng(track[i])) {
      throw new Error(`Invalid track coordinate at index ${i}`);
    }
  }

  const samples = [{ lat: track[0].lat, lng: track[0].lng }];
  let totalMeters = 0;

  for (let i = 0; i < track.length - 1; i += 1) {
    const a = track[i];
    const b = track[i + 1];
    const segMeters = haversineMeters(a, b);
    if (segMeters === 0) continue;
    totalMeters += segMeters;
    const steps = Math.max(1, Math.ceil(segMeters / maxStepMeters));
    const dLat = b.lat - a.lat;
    const dLng = wrapDeltaLng(b.lng - a.lng);
    for (let s = 1; s < steps; s += 1) {
      const t = s / steps;
      samples.push({ lat: a.lat + dLat * t, lng: a.lng + dLng * t });
    }
    samples.push({ lat: b.lat, lng: b.lng });
  }

  if (!(totalMeters > 0)) {
    throw new Error('Invalid track: total length must be greater than zero');
  }

  return samples;
}

function validateRing(ring, label) {
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new Error(`Invalid ${label}: ring must have at least 4 positions`);
  }
  for (let i = 0; i < ring.length; i += 1) {
    const pos = ring[i];
    if (
      !Array.isArray(pos) ||
      pos.length < 2 ||
      typeof pos[0] !== 'number' ||
      typeof pos[1] !== 'number' ||
      !Number.isFinite(pos[0]) ||
      !Number.isFinite(pos[1]) ||
      Math.abs(pos[0]) > 180 ||
      Math.abs(pos[1]) > 90
    ) {
      throw new Error(`Invalid ${label} coordinate at index ${i}`);
    }
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    throw new Error(`Invalid ${label}: ring must be closed`);
  }
}

function compilePolygon(rings, label) {
  if (!Array.isArray(rings) || rings.length === 0) {
    throw new Error(`Invalid ${label}: expected at least one ring`);
  }
  rings.forEach((ring, idx) => validateRing(ring, `${label} ring ${idx}`));

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const pos of rings[0]) {
    if (pos[0] < minLng) minLng = pos[0];
    if (pos[0] > maxLng) maxLng = pos[0];
    if (pos[1] < minLat) minLat = pos[1];
    if (pos[1] > maxLat) maxLat = pos[1];
  }
  return { rings, bbox: { minLng, maxLng, minLat, maxLat } };
}

function validateAndFilterFeatures(collection) {
  if (!isPlainObject(collection) || collection.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
    throw new Error('Invalid collection: expected a GeoJSON FeatureCollection');
  }

  const active = [];
  for (let i = 0; i < collection.features.length; i += 1) {
    const feature = collection.features[i];
    if (!isPlainObject(feature) || feature.type !== 'Feature' || !isPlainObject(feature.properties)) {
      throw new Error(`Invalid feature at index ${i}`);
    }
    const geom = feature.geometry;
    if (!isPlainObject(geom) || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) {
      throw new Error(`Invalid geometry at feature ${i}: expected Polygon or MultiPolygon`);
    }

    const polygons =
      geom.type === 'Polygon'
        ? [compilePolygon(geom.coordinates, `feature ${i} Polygon`)]
        : (() => {
            if (!Array.isArray(geom.coordinates) || geom.coordinates.length === 0) {
              throw new Error(`Invalid feature ${i} MultiPolygon: expected at least one polygon`);
            }
            return geom.coordinates.map((poly, pIdx) =>
              compilePolygon(poly, `feature ${i} MultiPolygon ${pIdx}`),
            );
          })();

    const props = feature.properties;
    const ended = isSet(props.eind_registratie) || isSet(props.termination_date);
    const bestaand = typeof props.status === 'string' && props.status.trim().toLowerCase() === 'bestaand';
    if (ended || !bestaand) continue;

    const functie =
      typeof props.functie === 'string' && props.functie.trim()
        ? props.functie.trim()
        : 'unknown';

    active.push({ functie, polygons });
  }

  return active;
}

function onSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const scale = Math.hypot(dx, dy);
  if (scale === 0) return Math.hypot(px - ax, py - ay) <= EPS;
  if (Math.abs((px - ax) * dy - (py - ay) * dx) > EPS * scale) return false;
  return (
    px >= Math.min(ax, bx) - EPS &&
    px <= Math.max(ax, bx) + EPS &&
    py >= Math.min(ay, by) - EPS &&
    py <= Math.max(ay, by) + EPS
  );
}

function pointInRing(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j][0];
    const ay = ring[j][1];
    const bx = ring[i][0];
    const by = ring[i][1];
    if (onSegment(px, py, ax, ay, bx, by)) return 'boundary';
    const crosses = (ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax;
    if (crosses) inside = !inside;
  }
  return inside ? 'inside' : 'outside';
}

function pointInPolygon(lng, lat, poly) {
  const { minLng, maxLng, minLat, maxLat } = poly.bbox;
  if (lng < minLng - EPS || lng > maxLng + EPS || lat < minLat - EPS || lat > maxLat + EPS) {
    return false;
  }
  if (pointInRing(lng, lat, poly.rings[0]) === 'outside') return false;
  for (let i = 1; i < poly.rings.length; i += 1) {
    if (pointInRing(lng, lat, poly.rings[i]) === 'inside') return false;
  }
  return true;
}

export function auditBgt(track, collection) {
  const samples = validateAndDensifyTrack(track, 1);
  const features = validateAndFilterFeatures(collection);
  const counts = new Map();
  let uncovered = 0;
  let ambiguous = 0;

  for (const pt of samples) {
    const matched = new Set();
    for (const feature of features) {
      if (matched.has(feature.functie)) continue;
      if (feature.polygons.some((poly) => pointInPolygon(pt.lng, pt.lat, poly))) {
        matched.add(feature.functie);
      }
    }

    if (matched.size === 0) {
      uncovered += 1;
    } else if (matched.size === 1) {
      const [fn] = matched;
      counts.set(fn, (counts.get(fn) ?? 0) + 1);
    } else {
      ambiguous += 1;
    }
  }

  return { samples: samples.length, counts: Object.fromEntries(counts), uncovered, ambiguous };
}
