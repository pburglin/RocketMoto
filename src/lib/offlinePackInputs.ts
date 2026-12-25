import { parseRoadCacheRow } from './polyline.ts';
import {
  isValidLatLng,
  isValidTrack,
  type RouteProvenanceMeta,
} from './routeConfidence.ts';
import {
  partitionConditions,
  type RouteCondition,
} from './routeConditions.ts';
import type { RoadRouteResult } from './routing.ts';
import { haversineKm } from './geo.ts';
import type { LatLng, RouteItem } from '../types.ts';

export type OfflineTrackSourceKind =
  | 'preserved_gpx'
  | 'saved_road'
  | 'waypoints_fallback';

export type OfflineConditionsStatus =
  | 'loaded'
  | 'loading'
  | 'unavailable'
  | 'not_provided';

export interface ResolvedOfflineTrack {
  trackPoints: LatLng[];
  source: OfflineTrackSourceKind;
  isPreservedGpx: boolean;
  isValidatedSavedRoad: boolean;
  isFallback: boolean;
  label: string;
}

export interface OfflinePublicConditionItem {
  id: string;
  label: string;
  details: string;
  source: 'official' | 'community';
  reportedAt: string;
  expiresAt: string;
}

const LEG_CONTINUITY_MAX_KM = 0.5;

export function sanitizeLatLngArray(points: readonly LatLng[] | null | undefined): LatLng[] {
  if (!isValidTrack(points)) return [];
  return points.map((p) => ({ lat: p.lat, lng: p.lng }));
}

function pointsWithinKm(
  a: LatLng | null | undefined,
  b: LatLng | null | undefined,
  maxKm: number,
): boolean {
  if (!isValidLatLng(a) || !isValidLatLng(b)) return false;
  const dist = haversineKm(a, b);
  return Number.isFinite(dist) && dist <= maxKm;
}

export function isTrackContinuousWithRoute(
  trackPoints: readonly LatLng[],
  route: Pick<RouteItem, 'startPoint' | 'endPoint'>,
): boolean {
  if (!isValidTrack(trackPoints)) return false;
  if (!isValidLatLng(route.startPoint) || !isValidLatLng(route.endPoint)) return false;
  return (
    pointsWithinKm(trackPoints[0], route.startPoint, LEG_CONTINUITY_MAX_KM) &&
    pointsWithinKm(trackPoints[trackPoints.length - 1], route.endPoint, LEG_CONTINUITY_MAX_KM)
  );
}

export function decodeValidatedRouteRoadCache(
  route: Pick<RouteItem, 'roadCache' | 'waypoints' | 'startPoint' | 'endPoint'>,
): LatLng[] | null {
  const cache = route.roadCache;
  if (!cache || !isValidTrack(route.waypoints) || !isValidTrack(cache.waypoints)) {
    return null;
  }
  const parsed = parseRoadCacheRow(
    {
      waypoints: cache.waypoints,
      polyline: cache.polyline,
      distance_km: cache.distanceKm,
      duration_minutes: cache.durationMinutes,
    },
    route.waypoints,
  );
  if (!parsed) return null;
  const decoded = sanitizeLatLngArray(parsed.geometry);
  if (!isTrackContinuousWithRoute(decoded, route)) {
    return null;
  }
  return decoded;
}

export function tracksMatchExactly(a: readonly LatLng[], b: readonly LatLng[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      Math.abs(a[i].lat - b[i].lat) > 1e-6 ||
      Math.abs(a[i].lng - b[i].lng) > 1e-6
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves the authoritative track geometry for offline packs, stops, weather,
 * and Ride Mode:
 * 1. Exact preserved imported GPX track (never overwritten by calculated roads).
 * 2. Validated saved road geometry (calculatedRoad or matching roadCache).
 * 3. Sparse waypoint fallback (never marked verified).
 */
export function resolveOfflineTrackSource(params: {
  route: Pick<RouteItem, 'waypoints' | 'startPoint' | 'endPoint' | 'roadCache'>;
  provenance?: Pick<RouteProvenanceMeta, 'preservedTrack'> | null;
  calculatedRoad?: Pick<RoadRouteResult, 'geometry'> | null;
  cachedGeometry?: readonly LatLng[] | null;
}): ResolvedOfflineTrack {
  const { route, provenance, calculatedRoad, cachedGeometry } = params;

  const preserved = sanitizeLatLngArray(provenance?.preservedTrack);
  if (preserved.length >= 2) {
    return {
      trackPoints: preserved,
      source: 'preserved_gpx',
      isPreservedGpx: true,
      isValidatedSavedRoad: false,
      isFallback: false,
      label: 'Exact preserved GPX track',
    };
  }

  const fromCalculated = sanitizeLatLngArray(calculatedRoad?.geometry);
  if (fromCalculated.length >= 2 && isTrackContinuousWithRoute(fromCalculated, route)) {
    return {
      trackPoints: fromCalculated,
      source: 'saved_road',
      isPreservedGpx: false,
      isValidatedSavedRoad: true,
      isFallback: false,
      label: 'Saved road geometry',
    };
  }

  const fromCached = sanitizeLatLngArray(cachedGeometry);
  if (fromCached.length >= 2 && isTrackContinuousWithRoute(fromCached, route)) {
    return {
      trackPoints: fromCached,
      source: 'saved_road',
      isPreservedGpx: false,
      isValidatedSavedRoad: true,
      isFallback: false,
      label: 'Saved road geometry',
    };
  }

  const fromRouteCache = decodeValidatedRouteRoadCache(route);
  if (fromRouteCache && fromRouteCache.length >= 2) {
    return {
      trackPoints: fromRouteCache,
      source: 'saved_road',
      isPreservedGpx: false,
      isValidatedSavedRoad: true,
      isFallback: false,
      label: 'Saved road geometry',
    };
  }

  const waypoints = sanitizeLatLngArray(route.waypoints);
  const fallbackPoints =
    waypoints.length >= 2
      ? waypoints
      : sanitizeLatLngArray([route.startPoint, route.endPoint]);

  return {
    trackPoints: fallbackPoints,
    source: 'waypoints_fallback',
    isPreservedGpx: false,
    isValidatedSavedRoad: false,
    isFallback: true,
    label: 'Sparse waypoint fallback (unverified)',
  };
}

/**
 * Filters RouteCondition records down to approved, active, non-expired,
 * non-superseded, dated public conditions. Explicitly excludes private
 * pending/rejected reports, reviewer notes, reviewer identities, and submitter IDs.
 */
export function filterPublicConditionsForOfflinePack(
  conditions: readonly RouteCondition[] | undefined,
  nowMs = Date.now(),
): OfflinePublicConditionItem[] {
  if (!Array.isArray(conditions) || conditions.length === 0) return [];

  // Always pass viewerUserId=null and isAdmin=false so private/pending/rejected items never leak.
  const { fresh } = partitionConditions([...conditions], nowMs, null, false);

  const items: OfflinePublicConditionItem[] = [];
  for (const cond of fresh) {
    if (cond.status !== 'active') continue;
    const reportedMs = Date.parse(cond.reportedAt);
    const expiresMs = Date.parse(cond.expiresAt);
    if (!Number.isFinite(reportedMs) || !Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      continue;
    }
    const summary = typeof cond.summary === 'string' ? cond.summary.trim() : '';
    if (!summary) continue;

    const detailsText = typeof cond.details === 'string' ? cond.details.trim() : '';
    const combinedDetails = detailsText ? `${summary} — ${detailsText}` : summary;
    const isOfficial = cond.sourceType === 'official_restriction';

    items.push({
      id: String(cond.id),
      label: isOfficial ? 'Official restriction' : 'Community observation',
      details: combinedDetails.slice(0, 500),
      source: isOfficial ? 'official' : 'community',
      reportedAt: cond.reportedAt,
      expiresAt: cond.expiresAt,
    });
  }

  return items;
}

export function resolveOfflineConditionsStatus(params: {
  conditions?: readonly RouteCondition[];
  supported?: boolean;
  loading?: boolean;
  error?: string | null;
}): { status: OfflineConditionsStatus; note: string } {
  const { conditions, supported, loading, error } = params;
  if (supported === false) {
    return {
      status: 'unavailable',
      note: 'Public conditions are unavailable on this backend and were not included.',
    };
  }
  if (error) {
    return {
      status: 'unavailable',
      note: 'Public conditions could not be loaded and were not included.',
    };
  }
  if (loading) {
    return {
      status: 'loading',
      note: 'Public conditions were still loading when this package was built.',
    };
  }
  if (conditions === undefined) {
    return {
      status: 'not_provided',
      note: 'Public conditions were not supplied for this package.',
    };
  }
  return {
    status: 'loaded',
    note: 'Includes only approved, active, dated public conditions.',
  };
}
