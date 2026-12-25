import type { LatLng, RouteItem } from '../types.ts';

export const GOOGLE_MAPS_MAX_INTERMEDIATE = 3;
export const ONE_WAY_ROUTE_WARNING = 'One-way route — follow saved direction only.';

export interface GoogleMapsSegment {
  index: number;
  total: number;
  label: string;
  origin: LatLng;
  destination: LatLng;
  intermediate: LatLng[];
  url: string;
}

export function isTrailRoute(
  route: Pick<RouteItem, 'surface' | 'tags' | 'difficulty'>,
): boolean {
  return (
    route.surface === 'gravel' ||
    route.surface === 'mixed' ||
    route.difficulty === 'Backcountry' ||
    route.tags.includes('dirt')
  );
}

/**
 * A trail track is displayed as verified ONLY when the datastore explicitly marks
 * `route_stages.details.trailVerified === true` AND a matching cached road track
 * is loaded for the route's exact ordered shaping points.
 */
export function isVerifiedTrailTrack(
  route: Pick<RouteItem, 'surface' | 'tags' | 'difficulty' | 'trailVerified'>,
  roadGeometry: LatLng[] | null | undefined,
): boolean {
  return (
    isTrailRoute(route) &&
    route.trailVerified === true &&
    Array.isArray(roadGeometry) &&
    roadGeometry.length >= 2
  );
}

export function isUnverifiedTrailEstimate(
  route: Pick<RouteItem, 'surface' | 'tags' | 'difficulty' | 'trailVerified'>,
  roadGeometry: LatLng[] | null | undefined,
): boolean {
  if (!isTrailRoute(route)) return false;
  return !isVerifiedTrailTrack(route, roadGeometry);
}

export function shouldPreserveVerifiedTrail(params: {
  mode: 'create' | 'edit';
  isTrail: boolean;
  trailVerified?: boolean;
  hasCachedGeometry: boolean;
  waypointsUnchanged: boolean;
  manualRecalc: boolean;
}): boolean {
  if (params.mode !== 'edit' || !params.isTrail || params.manualRecalc) {
    return false;
  }
  return (params.trailVerified === true && params.hasCachedGeometry) || (params.hasCachedGeometry && params.waypointsUnchanged);
}

function formatPointParam(p: LatLng): string {
  return `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
}

/**
 * Builds mobile-safe Google Maps directions links preserving ALL ordered shaping
 * points without silently dropping or subsampling intermediate stops.
 * Each link has at most `maxIntermediate` intermediate stops (default: 3).
 * Adjacent segments overlap on their junction waypoint for continuous navigation.
 */
export function buildGoogleMapsSegments(
  waypoints: LatLng[],
  maxIntermediate = GOOGLE_MAPS_MAX_INTERMEDIATE,
): GoogleMapsSegment[] {
  const safeMax = Math.max(1, Math.trunc(maxIntermediate) || GOOGLE_MAPS_MAX_INTERMEDIATE);
  if (waypoints.length === 0) return [];
  if (waypoints.length === 1) {
    const pt = waypoints[0];
    const params = new URLSearchParams({
      api: '1',
      destination: formatPointParam(pt),
      travelmode: 'driving',
    });
    return [
      {
        index: 0,
        total: 1,
        label: 'Open route in Google Maps',
        origin: pt,
        destination: pt,
        intermediate: [],
        url: `https://www.google.com/maps/dir/?${params.toString()}`,
      },
    ];
  }

  // Step size: origin + up to safeMax intermediate + destination
  const step = safeMax + 1;
  const rawSegments: Array<{ origin: LatLng; destination: LatLng; intermediate: LatLng[] }> = [];

  for (let startIdx = 0; startIdx < waypoints.length - 1; startIdx += step) {
    const endIdx = Math.min(startIdx + step, waypoints.length - 1);
    const origin = waypoints[startIdx];
    const destination = waypoints[endIdx];
    const intermediate = waypoints.slice(startIdx + 1, endIdx);
    rawSegments.push({ origin, destination, intermediate });
  }

  const total = rawSegments.length;
  return rawSegments.map((seg, index) => {
    const params = new URLSearchParams({
      api: '1',
      origin: formatPointParam(seg.origin),
      destination: formatPointParam(seg.destination),
      travelmode: 'driving',
    });
    if (seg.intermediate.length > 0) {
      params.set('waypoints', seg.intermediate.map(formatPointParam).join('|'));
    }
    return {
      index,
      total,
      label: total === 1 ? 'Open route in Google Maps' : `Google Maps: Leg ${index + 1} of ${total}`,
      origin: seg.origin,
      destination: seg.destination,
      intermediate: seg.intermediate,
      url: `https://www.google.com/maps/dir/?${params.toString()}`,
    };
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeGpxFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'rocketmoto-route'}.gpx`;
}

/**
 * Generates a GPX 1.1 document containing ordered shaping waypoints (<wpt>)
 * and the exact saved track geometry (<trk>/<trkseg>/<trkpt>) for precise
 * offline GPS navigation without paved-road rerouting.
 */
export function buildGpxTrackXml(
  route: Pick<RouteItem, 'title' | 'description' | 'surface' | 'tags'>,
  trackPoints: LatLng[],
  shapingWaypoints: LatLng[] = [],
  options: { isEstimate?: boolean } = {},
): string {
  const safeTitle = escapeXml(route.title || 'RocketMoto Route');
  const descParts = [
    route.description?.trim() || '',
    options.isEstimate ? '[Estimated trail corridor — unverified path]' : '',
  ].filter(Boolean);
  const safeDesc = escapeXml(descParts.join(' '));

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="RocketMoto" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${safeTitle}</name>`,
  ];
  if (safeDesc) {
    lines.push(`    <desc>${safeDesc}</desc>`);
  }
  lines.push('  </metadata>');

  shapingWaypoints.forEach((pt, idx) => {
    const label =
      idx === 0
        ? 'Start'
        : idx === shapingWaypoints.length - 1
          ? 'Finish'
          : `Shaping ${idx}`;
    lines.push(
      `  <wpt lat="${pt.lat.toFixed(6)}" lon="${pt.lng.toFixed(6)}"><name>${escapeXml(label)}</name></wpt>`,
    );
  });

  const trkPts = trackPoints.length >= 2 ? trackPoints : shapingWaypoints;
  lines.push('  <trk>');
  lines.push(`    <name>${safeTitle}</name>`);
  lines.push('    <trkseg>');
  for (const pt of trkPts) {
    lines.push(`      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lng.toFixed(6)}" />`);
  }
  lines.push('    </trkseg>');
  lines.push('  </trk>');
  lines.push('</gpx>');

  return lines.join('\n');
}
