import { formatDistance, haversineKm, polylineDistanceKm } from './geo.ts';
import type { RouteStop, StopLayer } from './stopsWeather.ts';
import { buildGoogleMapsSegments, type GoogleMapsSegment } from './trailFidelity.ts';
import type { LatLng, DistanceUnit } from '../types.ts';

export interface CorridorItineraryRow {
  stop: RouteStop;
  legKm: number;
  totalKm: number;
}

export interface CorridorItinerary {
  rows: CorridorItineraryRow[];
  finishLegKm: number;
  totalKm: number;
  segments: GoogleMapsSegment[];
}

interface StopStyleMeta {
  label: string;
  kmlColor: string;
}

const STOP_STYLE_META: Record<StopLayer, StopStyleMeta> = {
  fuel: { label: 'Fuel', kmlColor: 'ff00a5ff' },
  rest: { label: 'Rest', kmlColor: 'ff50af4c' },
  services: { label: 'Services', kmlColor: 'fff39621' },
  viewpoints: { label: 'Viewpoint', kmlColor: 'ffb0279c' },
};

const STOP_LAYERS: readonly StopLayer[] = ['fuel', 'rest', 'services', 'viewpoints'];

function isValidPoint(point: unknown): point is LatLng {
  if (!point || typeof point !== 'object') return false;
  const candidate = point as { lat?: unknown; lng?: unknown };
  return (
    typeof candidate.lat === 'number' &&
    Number.isFinite(candidate.lat) &&
    Math.abs(candidate.lat) <= 90 &&
    typeof candidate.lng === 'number' &&
    Number.isFinite(candidate.lng) &&
    Math.abs(candidate.lng) <= 180
  );
}

function wrapLongitude(degrees: number): number {
  return degrees > 180 ? degrees - 360 : degrees < -180 ? degrees + 360 : degrees;
}

function interpolateSegment(a: LatLng, b: LatLng, fraction: number): LatLng {
  if (fraction <= 0) return a;
  if (fraction >= 1) return b;
  return {
    lat: a.lat + (b.lat - a.lat) * fraction,
    lng: wrapLongitude(a.lng + wrapLongitude(b.lng - a.lng) * fraction),
  };
}

function closestSegmentFraction(point: LatLng, a: LatLng, b: LatLng): number {
  const delta = wrapLongitude(b.lng - a.lng);
  const middle = wrapLongitude(a.lng + delta / 2);
  const scale = Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  const dx = delta * scale;
  const dy = b.lat - a.lat;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return 0;
  const x = (wrapLongitude(point.lng - middle) + delta / 2) * scale;
  const y = point.lat - a.lat;
  return Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared));
}

function computeWaypointProgressKm(
  waypoints: readonly LatLng[],
  track: readonly LatLng[],
  effectiveDistanceKm: number,
): number[] {
  const count = waypoints.length;
  if (count === 0) return [];
  if (count === 1) return [0];

  if (track.length >= 2) {
    const cumulative: number[] = [0];
    const segLengths: number[] = [];
    for (let i = 1; i < track.length; i += 1) {
      const len = haversineKm(track[i - 1], track[i]);
      segLengths.push(len);
      cumulative.push(cumulative[i - 1] + len);
    }
    const trackLen = cumulative[cumulative.length - 1];
    if (trackLen > 0) {
      const progress: number[] = new Array(count);
      progress[0] = 0;
      progress[count - 1] = effectiveDistanceKm;

      let cursorSeg = 0;
      let cursorFrac = 0;

      for (let w = 1; w < count - 1; w += 1) {
        const pt = waypoints[w];
        let bestDist = Number.POSITIVE_INFINITY;
        let bestSeg = cursorSeg;
        let bestFrac = cursorFrac;

        for (let s = cursorSeg; s < track.length - 1; s += 1) {
          const a = track[s];
          const b = track[s + 1];
          const rawFrac = closestSegmentFraction(pt, a, b);
          const minFrac = s === cursorSeg ? cursorFrac : 0;
          const frac = Math.max(minFrac, rawFrac);
          const projected = interpolateSegment(a, b, frac);
          const dist = haversineKm(pt, projected);
          if (dist < bestDist) {
            bestDist = dist;
            bestSeg = s;
            bestFrac = frac;
          }
        }

        cursorSeg = bestSeg;
        cursorFrac = bestFrac;
        const alongTrackKm = cumulative[bestSeg] + segLengths[bestSeg] * bestFrac;
        const frac = alongTrackKm / trackLen;
        progress[w] = Math.max(progress[w - 1], Math.min(effectiveDistanceKm, frac * effectiveDistanceKm));
      }

      return progress;
    }
  }

  // Fallback when track polyline is unavailable or zero-length.
  const wpCumulative: number[] = [0];
  for (let i = 1; i < count; i += 1) {
    wpCumulative.push(wpCumulative[i - 1] + haversineKm(waypoints[i - 1], waypoints[i]));
  }
  const wpTotal = wpCumulative[count - 1];
  if (wpTotal > 0) {
    return wpCumulative.map((d) => (d / wpTotal) * effectiveDistanceKm);
  }
  return waypoints.map((_, idx) => (idx / (count - 1)) * effectiveDistanceKm);
}

function resolveEffectiveDistanceKm(
  distanceKm: number,
  validTrack: LatLng[],
  validWaypoints: LatLng[],
): number {
  if (typeof distanceKm === 'number' && Number.isFinite(distanceKm) && distanceKm > 0) {
    return distanceKm;
  }
  const trackDist = polylineDistanceKm(validTrack);
  if (trackDist > 0) return trackDist;
  const wpDist = polylineDistanceKm(validWaypoints);
  return wpDist > 0 ? wpDist : 0;
}

interface OrderedStopEntry {
  stop: RouteStop;
  alongKm: number;
  offsetKm: number;
  origIndex: number;
}

interface MergeItem {
  point: LatLng;
  progressKm: number;
  kindRank: number; // 0 = waypoint, 1 = stop (so ties preserve waypoints before stops)
  order: number;
}

/**
 * Builds a canonical-km corridor itinerary and mobile-safe connected Google Maps
 * segments by merging ALL original ordered route waypoints with the selected
 * corridor stops in monotonic order along the route track.
 */
export function buildCorridorItinerary(
  track: LatLng[],
  waypoints: LatLng[],
  distanceKm: number,
  stops: RouteStop[],
): CorridorItinerary {
  const validTrack = Array.isArray(track) ? track.filter(isValidPoint) : [];
  const validWaypoints = Array.isArray(waypoints) ? waypoints.filter(isValidPoint) : [];
  const effectiveDistanceKm = resolveEffectiveDistanceKm(distanceKm, validTrack, validWaypoints);

  const seenIds = new Set<string>();
  const orderedStops: OrderedStopEntry[] = [];

  if (Array.isArray(stops)) {
    for (let i = 0; i < stops.length; i += 1) {
      const stop = stops[i];
      if (!stop || typeof stop !== 'object') continue;
      const rawId = typeof stop.id === 'string' ? stop.id.trim() : '';
      if (!rawId || seenIds.has(rawId)) continue;
      if (!isValidPoint(stop)) continue;
      if (typeof stop.distanceAlongKm !== 'number' || !Number.isFinite(stop.distanceAlongKm)) continue;
      if (typeof stop.offsetFromRouteKm !== 'number' || !Number.isFinite(stop.offsetFromRouteKm)) continue;

      seenIds.add(rawId);
      const alongKm = Math.max(0, Math.min(effectiveDistanceKm, stop.distanceAlongKm));
      const offsetKm = Math.max(0, stop.offsetFromRouteKm);
      orderedStops.push({ stop, alongKm, offsetKm, origIndex: i });
    }
  }

  orderedStops.sort((a, b) => a.alongKm - b.alongKm || a.origIndex - b.origIndex);

  const rows: CorridorItineraryRow[] = [];
  let prevAlongKm = 0;
  let prevOffsetKm = 0;
  let runningTotalKm = 0;

  for (const entry of orderedStops) {
    const deltaAlongKm = Math.max(0, entry.alongKm - prevAlongKm);
    const legKm = prevOffsetKm + deltaAlongKm + entry.offsetKm;
    runningTotalKm += legKm;
    rows.push({
      stop: entry.stop,
      legKm,
      totalKm: runningTotalKm,
    });
    prevAlongKm = entry.alongKm;
    prevOffsetKm = entry.offsetKm;
  }

  const finishLegKm = prevOffsetKm + Math.max(0, effectiveDistanceKm - prevAlongKm);
  const totalKm = runningTotalKm + finishLegKm;

  // Build ordered navigation point list: Start + merged intermediate waypoints & stops + Finish.
  const baseWaypoints =
    validWaypoints.length > 0
      ? validWaypoints
      : validTrack.length >= 2
        ? [validTrack[0], validTrack[validTrack.length - 1]]
        : validTrack.length === 1
          ? [validTrack[0]]
          : [];

  const mergedPoints: LatLng[] = [];

  if (baseWaypoints.length === 0) {
    for (const entry of orderedStops) {
      mergedPoints.push({ lat: entry.stop.lat, lng: entry.stop.lng });
    }
  } else if (baseWaypoints.length === 1) {
    mergedPoints.push({ lat: baseWaypoints[0].lat, lng: baseWaypoints[0].lng });
    for (const entry of orderedStops) {
      mergedPoints.push({ lat: entry.stop.lat, lng: entry.stop.lng });
    }
  } else {
    const wpProgress = computeWaypointProgressKm(baseWaypoints, validTrack, effectiveDistanceKm);
    const middleItems: MergeItem[] = [];

    for (let i = 1; i < baseWaypoints.length - 1; i += 1) {
      middleItems.push({
        point: { lat: baseWaypoints[i].lat, lng: baseWaypoints[i].lng },
        progressKm: wpProgress[i],
        kindRank: 0,
        order: i,
      });
    }

    for (let i = 0; i < orderedStops.length; i += 1) {
      const entry = orderedStops[i];
      middleItems.push({
        point: { lat: entry.stop.lat, lng: entry.stop.lng },
        progressKm: entry.alongKm,
        kindRank: 1,
        order: i,
      });
    }

    middleItems.sort(
      (a, b) => a.progressKm - b.progressKm || a.kindRank - b.kindRank || a.order - b.order,
    );

    mergedPoints.push({ lat: baseWaypoints[0].lat, lng: baseWaypoints[0].lng });
    for (const item of middleItems) {
      mergedPoints.push(item.point);
    }
    const finishWp = baseWaypoints[baseWaypoints.length - 1];
    mergedPoints.push({ lat: finishWp.lat, lng: finishWp.lng });
  }

  const segments = buildGoogleMapsSegments(mergedPoints);

  return {
    rows,
    finishLegKm,
    totalKm,
    segments,
  };
}

function escapeXml(value: string): string {
  return value
    // Strip XML 1.0 illegal control characters while preserving tab, LF, CR.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatKmlCoord(point: LatLng): string {
  return `${point.lng.toFixed(6)},${point.lat.toFixed(6)},0`;
}

function resolveStopDisplayName(stop: RouteStop): string {
  const name = typeof stop.name === 'string' ? stop.name.trim() : '';
  if (name) return name;
  const brand = typeof stop.brand === 'string' ? stop.brand.trim() : '';
  if (brand) return brand;
  return `${stop.lat.toFixed(4)}, ${stop.lng.toFixed(4)}`;
}

function resolveStyleMeta(layer: StopLayer): { styleId: string; meta: StopStyleMeta } {
  if (Object.prototype.hasOwnProperty.call(STOP_STYLE_META, layer)) {
    return { styleId: `stop-${layer}`, meta: STOP_STYLE_META[layer] };
  }
  return { styleId: 'stop-services', meta: STOP_STYLE_META.services };
}

function extractFallbackTrackFromSegments(segments: readonly GoogleMapsSegment[]): LatLng[] {
  const points: LatLng[] = [];
  const pushUnique = (pt: LatLng) => {
    if (!isValidPoint(pt)) return;
    const prev = points[points.length - 1];
    if (prev && prev.lat === pt.lat && prev.lng === pt.lng) return;
    points.push(pt);
  };
  for (const seg of segments) {
    pushUnique(seg.origin);
    for (const mid of seg.intermediate) {
      pushUnique(mid);
    }
    pushUnique(seg.destination);
  }
  return points;
}

/**
 * Generates a KML 2.2 document containing category color styles, the actual
 * route LineString, Start/Finish placemarks, and ordered stop placemarks.
 * All text fields are XML-escaped with illegal control characters stripped.
 */
export function buildCorridorKml(
  title: string,
  track: LatLng[],
  itinerary: CorridorItinerary,
  unit: DistanceUnit = 'km',
): string {
  const safeTitle = escapeXml((typeof title === 'string' ? title.trim() : '') || 'RocketMoto Route');
  const validTrack = Array.isArray(track) ? track.filter(isValidPoint) : [];
  const linePoints =
    validTrack.length >= 2
      ? validTrack
      : extractFallbackTrackFromSegments(itinerary?.segments ?? []);

  const validRows = Array.isArray(itinerary?.rows)
    ? itinerary.rows.filter((row) => row && isValidPoint(row.stop))
    : [];

  const startPoint =
    linePoints[0] ??
    validTrack[0] ??
    (validRows.length > 0 ? { lat: validRows[0].stop.lat, lng: validRows[0].stop.lng } : null);
  const finishPoint =
    linePoints.length > 0
      ? linePoints[linePoints.length - 1]
      : validTrack.length > 0
        ? validTrack[validTrack.length - 1]
        : validRows.length > 0
          ? { lat: validRows[validRows.length - 1].stop.lat, lng: validRows[validRows.length - 1].stop.lng }
          : null;

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${safeTitle}</name>`,
    '    <Style id="route-line">',
    '      <LineStyle><color>ff2e5cff</color><width>4</width></LineStyle>',
    '    </Style>',
    '    <Style id="stop-start">',
    '      <IconStyle><color>ff4caf50</color><scale>1.1</scale></IconStyle>',
    '    </Style>',
    '    <Style id="stop-finish">',
    '      <IconStyle><color>ff3643f4</color><scale>1.1</scale></IconStyle>',
    '    </Style>',
  ];

  for (const layer of STOP_LAYERS) {
    const meta = STOP_STYLE_META[layer];
    lines.push(
      `    <Style id="stop-${layer}">`,
      `      <IconStyle><color>${meta.kmlColor}</color><scale>1.0</scale></IconStyle>`,
      '    </Style>',
    );
  }

  if (linePoints.length >= 2) {
    lines.push(
      '    <Placemark>',
      `      <name>${safeTitle}</name>`,
      '      <styleUrl>#route-line</styleUrl>',
      '      <LineString>',
      '        <tessellate>1</tessellate>',
      `        <coordinates>${linePoints.map(formatKmlCoord).join(' ')}</coordinates>`,
      '      </LineString>',
      '    </Placemark>',
    );
  }

  if (startPoint) {
    lines.push(
      '    <Placemark>',
      '      <name>Start</name>',
      '      <styleUrl>#stop-start</styleUrl>',
      `      <Point><coordinates>${formatKmlCoord(startPoint)}</coordinates></Point>`,
      '    </Placemark>',
    );
  }

  validRows.forEach((row, index) => {
    const { stop } = row;
    const { styleId, meta } = resolveStyleMeta(stop.layer);
    const displayName = resolveStopDisplayName(stop);
    const label = `${index + 1}. ${meta.label}: ${displayName}`;
    const descParts = [
      `Stop ${index + 1} (${meta.label})`,
      `Leg: ${formatDistance(row.legKm, unit, 1)}`,
      `Total: ${formatDistance(row.totalKm, unit, 1)}`,
    ];
    if (typeof stop.brand === 'string' && stop.brand.trim()) {
      descParts.push(`Brand: ${stop.brand.trim()}`);
    }
    lines.push(
      '    <Placemark>',
      `      <name>${escapeXml(label)}</name>`,
      `      <description>${escapeXml(descParts.join(' · '))}</description>`,
      `      <styleUrl>#${styleId}</styleUrl>`,
      `      <Point><coordinates>${formatKmlCoord(stop)}</coordinates></Point>`,
      '    </Placemark>',
    );
  });

  if (finishPoint) {
    const finishDesc = `Finish · Leg: ${formatDistance(itinerary.finishLegKm, unit, 1)} · Total: ${formatDistance(itinerary.totalKm, unit, 1)}`;
    lines.push(
      '    <Placemark>',
      '      <name>Finish</name>',
      `      <description>${escapeXml(finishDesc)}</description>`,
      '      <styleUrl>#stop-finish</styleUrl>',
      `      <Point><coordinates>${formatKmlCoord(finishPoint)}</coordinates></Point>`,
      '    </Placemark>',
    );
  }

  lines.push('  </Document>', '</kml>');
  return lines.join('\n');
}
