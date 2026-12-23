import { haversineKm } from './geo.ts';
import type { ComputedRouteStats, LatLng, RouteItem } from '../types.ts';

export const POPULAR_NEARBY_RADIUS_KM = 50;
export const POPULAR_NEARBY_LIMIT = 5;

/**
 * High-contrast colors distinct from the primary route yellow (#e8b83a),
 * start marker green (#3ea66b), and end marker red (#df3d1c).
 */
export const NEARBY_ROUTE_COLORS = [
  '#0284c7', // sky blue
  '#db2777', // magenta
  '#7c3aed', // violet
  '#0d9488', // teal
  '#ea580c', // orange
] as const;

export interface NearbyRouteOverlay {
  id: string;
  title: string;
  rank: number;
  color: string;
  points: LatLng[];
  isApproximate: boolean;
  distanceKm: number;
  score: number;
}

export interface PopularNearbyRoute {
  route: RouteItem;
  stats: ComputedRouteStats;
  distanceKm: number;
  rank: number;
  color: string;
  points: LatLng[];
  isApproximate: boolean;
}

export interface LayerCleanupHandle {
  dispose: () => void;
}

function isValidLatLng(point: unknown): point is LatLng {
  if (!point || typeof point !== 'object') return false;
  const p = point as Partial<LatLng>;
  return (
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180
  );
}

export function getRoutePoints(route: RouteItem): { points: LatLng[]; isApproximate: boolean } {
  const withStored = route as RouteItem & { roadGeometry?: LatLng[] };
  if (Array.isArray(withStored.roadGeometry) && withStored.roadGeometry.length >= 2) {
    const validRoad = withStored.roadGeometry.filter(isValidLatLng);
    if (validRoad.length >= 2) {
      return { points: validRoad, isApproximate: false };
    }
  }
  const validWaypoints = Array.isArray(route.waypoints) ? route.waypoints.filter(isValidLatLng) : [];
  if (validWaypoints.length > 0) {
    return { points: validWaypoints, isApproximate: true };
  }
  const fallback = [route.startPoint, route.endPoint].filter(isValidLatLng);
  return { points: fallback, isApproximate: true };
}

export function nearestWaypointPairKm(aPoints: LatLng[], bPoints: LatLng[]): number {
  if (aPoints.length === 0 || bPoints.length === 0) return Number.POSITIVE_INFINITY;
  let minKm = Number.POSITIVE_INFINITY;
  for (let i = 0; i < aPoints.length; i += 1) {
    const a = aPoints[i];
    for (let j = 0; j < bPoints.length; j += 1) {
      const dist = haversineKm(a, bPoints[j]);
      if (dist < minKm) {
        minKm = dist;
      }
    }
  }
  return minKm;
}

export function selectPopularNearbyRoutes(
  viewedRoute: RouteItem,
  allRoutes: RouteItem[],
  getStats: (route: RouteItem) => ComputedRouteStats,
  options: { radiusKm?: number; limit?: number } = {},
): PopularNearbyRoute[] {
  const radiusKm = options.radiusKm ?? POPULAR_NEARBY_RADIUS_KM;
  const limit = options.limit ?? POPULAR_NEARBY_LIMIT;
  if (limit <= 0) return [];

  const viewedPoints = getRoutePoints(viewedRoute).points;
  if (viewedPoints.length === 0) return [];

  const seenIds = new Set<string>([viewedRoute.id]);
  const candidates: Array<{
    route: RouteItem;
    stats: ComputedRouteStats;
    distanceKm: number;
    points: LatLng[];
    isApproximate: boolean;
  }> = [];

  for (const route of allRoutes) {
    if (!route || !route.id || seenIds.has(route.id)) continue;
    seenIds.add(route.id);

    const { points, isApproximate } = getRoutePoints(route);
    if (points.length === 0) continue;

    const distanceKm = nearestWaypointPairKm(viewedPoints, points);
    if (!Number.isFinite(distanceKm) || distanceKm > radiusKm) continue;

    candidates.push({
      route,
      stats: getStats(route),
      distanceKm,
      points,
      isApproximate,
    });
  }

  candidates.sort((a, b) => {
    const scoreDiff = b.stats.score - a.stats.score;
    if (scoreDiff !== 0) return scoreDiff;

    const engagementA = a.stats.bookmarkCount + a.stats.completionCount;
    const engagementB = b.stats.bookmarkCount + b.stats.completionCount;
    const engagementDiff = engagementB - engagementA;
    if (engagementDiff !== 0) return engagementDiff;

    const distDiff = a.distanceKm - b.distanceKm;
    if (distDiff !== 0) return distDiff;

    return a.route.id.localeCompare(b.route.id);
  });

  return candidates.slice(0, limit).map((item, idx) => ({
    ...item,
    rank: idx + 1,
    color: NEARBY_ROUTE_COLORS[idx % NEARBY_ROUTE_COLORS.length],
  }));
}

function pointAtFraction(points: LatLng[], fraction: number): LatLng {
  if (points.length === 1) return points[0];
  let total = 0;
  const segLengths: number[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const len = haversineKm(points[i - 1], points[i]);
    segLengths.push(len);
    total += len;
  }
  if (total <= 0) return points[0];
  const target = Math.max(0, Math.min(1, fraction)) * total;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i += 1) {
    const seg = segLengths[i];
    if (acc + seg >= target && seg > 0) {
      const t = (target - acc) / seg;
      const a = points[i];
      const b = points[i + 1];
      return {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
      };
    }
    acc += seg;
  }
  return points[points.length - 1];
}

function minDistanceToAvoid(candidate: LatLng, avoidPoints: LatLng[]): number {
  if (avoidPoints.length === 0) return Number.POSITIVE_INFINITY;
  let minKm = Number.POSITIVE_INFINITY;
  for (const pt of avoidPoints) {
    const d = haversineKm(candidate, pt);
    if (d < minKm) minKm = d;
  }
  return minKm;
}

/**
 * Picks a marker point along the polyline (geometric midpoint for 2+ points,
 * never returning the start endpoint on a 2-point segment). When avoidPoints
 * (e.g. primary S/E markers) are supplied, tries alternate interior fractions
 * to keep the nearby badge from covering them.
 */
export function pickMarkerPoint(points: LatLng[], avoidPoints: LatLng[] = []): LatLng | null {
  if (points.length === 0) return null;
  if (points.length === 1) return points[0];

  const candidates = [0.5, 0.35, 0.65, 0.25, 0.75];
  let best = pointAtFraction(points, 0.5);
  let bestClearance = minDistanceToAvoid(best, avoidPoints);
  if (bestClearance >= 2 || avoidPoints.length === 0) return best;

  for (let i = 1; i < candidates.length; i += 1) {
    const candidate = pointAtFraction(points, candidates[i]);
    const clearance = minDistanceToAvoid(candidate, avoidPoints);
    if (clearance > bestClearance) {
      best = candidate;
      bestClearance = clearance;
    }
  }
  return best;
}

/**
 * Registers event listeners on a target and returns a disposable cleanup handle.
 * Used to ensure Leaflet map overlay listeners are always detached on teardown.
 */
export function bindDisposableListeners(
  bindings: Array<{
    on: (event: string, handler: (...args: unknown[]) => void) => void;
    off: (event: string, handler: (...args: unknown[]) => void) => void;
    event: string;
    handler: (...args: unknown[]) => void;
  }>,
): LayerCleanupHandle {
  for (const b of bindings) {
    b.on(b.event, b.handler);
  }
  let disposed = false;
  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const b of bindings) {
        b.off(b.event, b.handler);
      }
    },
  };
}
