import { db, live } from './backend';
import { parseRoadCacheRow, type RoadCacheRow } from './polyline';
import type { LatLng } from '../types';
import type { RoadRouteResult } from './routing';

/**
 * Lazily fetches cached road geometry for a single route by ID.
 * Never loads geometry at app boot, never calls OSRM on cache miss,
 * and validates exact ordered waypoints before returning a result.
 */
export async function loadRouteRoadCache(
  routeId: string,
  currentWaypoints: LatLng[],
  options: { signal?: AbortSignal } = {},
): Promise<RoadRouteResult | null> {
  if (!live || !db || !routeId || currentWaypoints.length < 2) return null;
  if (options.signal?.aborted) return null;

  try {
    const query = db
      .from('route_road_cache')
      .select('waypoints, polyline, distance_km, duration_minutes')
      .eq('route_id', routeId)
      .maybeSingle();

    const { data, error } = await query;
    if (options.signal?.aborted || error || !data) return null;
    return parseRoadCacheRow(data as RoadCacheRow, currentWaypoints);
  } catch {
    return null;
  }
}
