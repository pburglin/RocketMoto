import { parseRoadCacheRow } from './polyline.ts';
import { resolveReverseRoad, type ReverseRoad } from './reverseRoad.ts';
import {
  buildTripGpxXml,
  resolveEffectiveTripTrack,
  sanitizeTripFilename,
  type TripGpxSourceCounts,
  type TripItinerary,
} from './tripPlanner.ts';
import type { RouteProvenanceMeta } from './routeConfidence.ts';
import type { LatLng, RouteItem } from '../types.ts';

export const TRIP_EXPORT_MAX_UNIQUE_ROUTES = 200;
export const TRIP_EXPORT_ROUTE_BATCH_SIZE = 50;
export const TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE = 12;
export const TRIP_EXPORT_PROVENANCE_CONCURRENCY = 4;

export interface TripExportSources {
  loadRoutesByIds?: (routeIds: string[], signal: AbortSignal) => Promise<RouteItem[]>;
  hydrateRoadCaches?: (routes: readonly RouteItem[], signal: AbortSignal) => Promise<RouteItem[]>;
  loadProvenanceMeta?: (routeId: string, signal: AbortSignal) => Promise<RouteProvenanceMeta>;
}

export interface MissingTripRideLeg {
  dayNumber: number;
  rideIndex: number;
  routeId: string;
  reason: 'missing_route' | 'invalid_geometry';
}

export type TripGpxExportResult =
  | { status: 'cancelled' }
  | {
      status: 'incomplete';
      reason: 'empty_trip' | 'route_limit_exceeded' | 'missing_legs';
      missingRouteIds: string[];
      missingLegs: MissingTripRideLeg[];
      message: string;
    }
  | {
      status: 'ready';
      xml: string;
      filename: string;
      includePrivateNotes: boolean;
      summary: TripGpxSourceCounts;
      warnings: string[];
    };

export interface PrepareOwnerTripGpxOptions {
  trip: TripItinerary;
  existingRoutesById?: ReadonlyMap<string, RouteItem>;
  includePrivateNotes?: boolean;
  sources?: TripExportSources;
  signal?: AbortSignal;
  isCurrent?: () => boolean;
  roadCacheBatchSize?: number;
  routeBatchSize?: number;
  provenanceConcurrency?: number;
  maxUniqueRoutes?: number;
}

function isValidCoord(pt: LatLng | null | undefined): pt is LatLng {
  return Boolean(
    pt &&
      typeof pt.lat === 'number' &&
      typeof pt.lng === 'number' &&
      Number.isFinite(pt.lat) &&
      Number.isFinite(pt.lng) &&
      Math.abs(pt.lat) <= 90 &&
      Math.abs(pt.lng) <= 180,
  );
}

function hasValidRoadCacheShape(route: RouteItem): boolean {
  const cache = route.roadCache;
  return Boolean(
    cache &&
      typeof cache.polyline === 'string' &&
      cache.polyline.length > 0 &&
      Array.isArray(cache.waypoints) &&
      cache.waypoints.length >= 2,
  );
}

export function collectUniqueActiveTripRouteIds(trip: TripItinerary): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const day of trip.days) {
    for (const entry of day.rides) {
      const cleanId = entry.routeId?.trim() ?? '';
      if (!cleanId || seen.has(cleanId)) continue;
      seen.add(cleanId);
      ordered.push(cleanId);
    }
  }
  return ordered;
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  isActive: () => boolean,
  worker: (item: T) => Promise<void>,
): Promise<boolean> {
  if (items.length === 0) return isActive();
  const limit = Math.max(1, Math.min(items.length, Math.trunc(concurrency) || 1));
  let cursor = 0;

  const runner = async () => {
    while (isActive()) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      await worker(items[index]);
    }
  };

  await Promise.all(Array.from({ length: limit }, () => runner()));
  return isActive();
}

function formatMissingLegsMessage(missingLegs: readonly MissingTripRideLeg[]): string {
  const uniqueIds = Array.from(new Set(missingLegs.map((leg) => leg.routeId)));
  const missingCount = missingLegs.filter((leg) => leg.reason === 'missing_route').length;
  const invalidCount = missingLegs.filter((leg) => leg.reason === 'invalid_geometry').length;
  const parts: string[] = [];
  if (missingCount > 0) {
    parts.push(`${missingCount} missing route${missingCount === 1 ? '' : 's'}`);
  }
  if (invalidCount > 0) {
    parts.push(`${invalidCount} leg${invalidCount === 1 ? '' : 's'} with incomplete geometry`);
  }
  const preview = uniqueIds.slice(0, 3).join(', ');
  const extra = uniqueIds.length > 3 ? ` (+${uniqueIds.length - 3} more)` : '';
  return `GPX export blocked to avoid omitting rides: ${parts.join(' and ')} (${preview}${extra}).`;
}

/**
 * Prepares an owner-only trip GPX export by:
 * 1. Fetching only unique active trip routes missing from the local cache.
 * 2. Loading original GPX provenance metadata with bounded concurrency.
 * 3. Hydrating route_road_cache in capped batches for routes without a validated preserved GPX.
 * 4. Preferring validated preserved GPX > validated cached road > labeled waypoint estimate.
 * 5. Refusing silent omissions if any leg is missing or lacks valid geometry.
 * 6. Excluding private notes unless explicitly opted in.
 * 7. Checking abort/stale guards across every async boundary.
 */
export async function prepareOwnerTripGpxExport(
  options: PrepareOwnerTripGpxOptions,
): Promise<TripGpxExportResult> {
  const { trip, sources = {}, signal } = options;
  const includePrivateNotes = options.includePrivateNotes === true;
  const isActive = () => !signal?.aborted && (options.isCurrent ? options.isCurrent() : true);
  const controller = new AbortController();
  const effectiveSignal = signal ?? controller.signal;

  if (!isActive()) return { status: 'cancelled' };

  const uniqueRouteIds = collectUniqueActiveTripRouteIds(trip);
  if (uniqueRouteIds.length === 0) {
    return {
      status: 'incomplete',
      reason: 'empty_trip',
      missingRouteIds: [],
      missingLegs: [],
      message: 'Add at least one ride to this trip before exporting GPX.',
    };
  }

  const maxUniqueRoutes = Math.max(
    1,
    Math.min(
      TRIP_EXPORT_MAX_UNIQUE_ROUTES,
      Math.trunc(options.maxUniqueRoutes ?? TRIP_EXPORT_MAX_UNIQUE_ROUTES) || TRIP_EXPORT_MAX_UNIQUE_ROUTES,
    ),
  );
  if (uniqueRouteIds.length > maxUniqueRoutes) {
    return {
      status: 'incomplete',
      reason: 'route_limit_exceeded',
      missingRouteIds: [],
      missingLegs: [],
      message: `GPX export supports up to ${maxUniqueRoutes} unique routes per trip (found ${uniqueRouteIds.length}). Split the trip to export every leg.`,
    };
  }

  const routeBatchSize = Math.max(
    1,
    Math.min(
      TRIP_EXPORT_ROUTE_BATCH_SIZE,
      Math.trunc(options.routeBatchSize ?? TRIP_EXPORT_ROUTE_BATCH_SIZE) || TRIP_EXPORT_ROUTE_BATCH_SIZE,
    ),
  );
  const roadCacheBatchSize = Math.max(
    1,
    Math.min(
      TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE,
      Math.trunc(options.roadCacheBatchSize ?? TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE) || TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE,
    ),
  );
  const provenanceConcurrency = Math.max(
    1,
    Math.min(
      6,
      Math.trunc(options.provenanceConcurrency ?? TRIP_EXPORT_PROVENANCE_CONCURRENCY) ||
        TRIP_EXPORT_PROVENANCE_CONCURRENCY,
    ),
  );

  const routesById = new Map<string, RouteItem>();
  if (options.existingRoutesById) {
    for (const id of uniqueRouteIds) {
      const existing = options.existingRoutesById.get(id);
      if (existing) routesById.set(id, existing);
    }
  }

  const warnings: string[] = [];

  // 1. Fetch only unique active trip routes that are not already in memory.
  const idsToLoad = uniqueRouteIds.filter((id) => !routesById.has(id));
  if (idsToLoad.length > 0 && sources.loadRoutesByIds) {
    const batches = chunkArray(idsToLoad, routeBatchSize);
    for (const batch of batches) {
      if (!isActive()) return { status: 'cancelled' };
      try {
        const fetched = await sources.loadRoutesByIds(batch, effectiveSignal);
        if (!isActive()) return { status: 'cancelled' };
        for (const route of fetched) {
          if (route?.id && uniqueRouteIds.includes(route.id)) {
            routesById.set(route.id, route);
          }
        }
      } catch {
        if (!isActive()) return { status: 'cancelled' };
        warnings.push('Some trip routes could not be fetched from the server.');
      }
    }
  }

  if (!isActive()) return { status: 'cancelled' };

  // Refuse early if any active leg references a missing route.
  const missingRouteLegs: MissingTripRideLeg[] = [];
  for (const day of trip.days) {
    day.rides.forEach((entry, idx) => {
      if (!routesById.has(entry.routeId)) {
        missingRouteLegs.push({
          dayNumber: day.dayNumber,
          rideIndex: idx + 1,
          routeId: entry.routeId,
          reason: 'missing_route',
        });
      }
    });
  }
  if (missingRouteLegs.length > 0) {
    return {
      status: 'incomplete',
      reason: 'missing_legs',
      missingRouteIds: Array.from(new Set(missingRouteLegs.map((leg) => leg.routeId))),
      missingLegs: missingRouteLegs,
      message: formatMissingLegsMessage(missingRouteLegs),
    };
  }

  // 2. Load original GPX provenance metadata with limited concurrency.
  const provenanceByRouteId = new Map<string, RouteProvenanceMeta>();
  if (sources.loadProvenanceMeta) {
    let provenanceFailureCount = 0;
    const stillActive = await runWithConcurrency(
      uniqueRouteIds,
      provenanceConcurrency,
      isActive,
      async (routeId) => {
        try {
          const meta = await sources.loadProvenanceMeta!(routeId, effectiveSignal);
          if (!isActive()) return;
          if (meta && typeof meta === 'object') {
            provenanceByRouteId.set(routeId, meta);
          }
        } catch {
          if (!isActive()) return;
          provenanceFailureCount += 1;
        }
      },
    );
    if (!stillActive) return { status: 'cancelled' };
    if (provenanceFailureCount > 0) {
      warnings.push(
        `Original GPX provenance could not be loaded for ${provenanceFailureCount} route${provenanceFailureCount === 1 ? '' : 's'}; falling back to cached road or waypoint estimates.`,
      );
    }
  }

  if (!isActive()) return { status: 'cancelled' };

  // 3. Hydrate route_road_cache in capped batches only for routes lacking a
  // validated preserved GPX and lacking an already-present roadCache.
  const routesNeedingRoadCache: RouteItem[] = [];
  for (const routeId of uniqueRouteIds) {
    const route = routesById.get(routeId);
    if (!route) continue;
    const current = resolveEffectiveTripTrack(route, false, provenanceByRouteId.get(routeId));
    if (current.source === 'preserved_gpx') continue;
    if (hasValidRoadCacheShape(route)) continue;
    routesNeedingRoadCache.push(route);
  }

  if (routesNeedingRoadCache.length > 0 && sources.hydrateRoadCaches) {
    let cacheFailureCount = 0;
    const cacheBatches = chunkArray(routesNeedingRoadCache, roadCacheBatchSize);
    for (const batch of cacheBatches) {
      if (!isActive()) return { status: 'cancelled' };
      try {
        const hydrated = await sources.hydrateRoadCaches(batch, effectiveSignal);
        if (!isActive()) return { status: 'cancelled' };
        for (const route of hydrated) {
          if (route?.id && routesById.has(route.id) && route.roadCache) {
            routesById.set(route.id, route);
          }
        }
      } catch {
        if (!isActive()) return { status: 'cancelled' };
        cacheFailureCount += 1;
      }
    }
    if (cacheFailureCount > 0) {
      warnings.push('Some cached road tracks could not be loaded; affected legs are labeled as waypoint estimates.');
    }
  }

  if (!isActive()) return { status: 'cancelled' };

  // 3b. Resolve reviewed separate reverse road tracks once per unique reversed
  // eligible cached_road route (never one-way, imported GPX, rejected import, or warned tracks).
  const reverseRoadsByRouteId = new Map<string, ReverseRoad>();
  const uniqueReversedRouteIds: string[] = [];
  const seenReversedIds = new Set<string>();
  for (const day of trip.days) {
    for (const entry of day.rides) {
      if (!entry.reversed || seenReversedIds.has(entry.routeId)) continue;
      seenReversedIds.add(entry.routeId);
      uniqueReversedRouteIds.push(entry.routeId);
    }
  }

  for (const routeId of uniqueReversedRouteIds) {
    if (!isActive()) return { status: 'cancelled' };
    const route = routesById.get(routeId);
    if (!route) continue;
    const provenance = provenanceByRouteId.get(routeId);
    if (route.direction === 'one_way' || provenance?.direction === 'one_way') continue;
    if (route.importedFromGpx === true || provenance?.importedFromGpx === true) continue;
    if (Array.isArray(provenance?.preservedTrack) && provenance.preservedTrack.length > 0) continue;

    const current = resolveEffectiveTripTrack(route, true, provenance);
    if (current.source !== 'cached_road' || current.trackWarning || current.preservedRejected) continue;

    const parsedForwardRoad = route.roadCache
      ? parseRoadCacheRow(
          {
            waypoints: route.roadCache.waypoints,
            polyline: route.roadCache.polyline,
            distance_km: route.roadCache.distanceKm,
            duration_minutes: route.roadCache.durationMinutes,
          },
          route.waypoints,
        )
      : null;
    if (!parsedForwardRoad) continue;

    const reverseMeta: RouteProvenanceMeta = {
      ...(provenance ?? {}),
      direction: provenance?.direction ?? route.direction ?? null,
      importedFromGpx: Boolean(provenance?.importedFromGpx || route.importedFromGpx),
    };
    const reverseRoad = await resolveReverseRoad(route, parsedForwardRoad, reverseMeta, effectiveSignal);
    if (!isActive()) return { status: 'cancelled' };
    if (reverseRoad) {
      reverseRoadsByRouteId.set(routeId, reverseRoad);
    }
  }

  if (!isActive()) return { status: 'cancelled' };

  // 4. Final leg-by-leg validation (refuse silent omissions).
  const invalidLegs: MissingTripRideLeg[] = [];
  let totalLegs = 0;
  let preservedGpxCount = 0;
  let cachedRoadCount = 0;
  let waypointEstimateCount = 0;
  let rejectedPreservedCount = 0;

  for (const day of trip.days) {
    day.rides.forEach((entry, idx) => {
      totalLegs += 1;
      const route = routesById.get(entry.routeId);
      if (!route) {
        invalidLegs.push({
          dayNumber: day.dayNumber,
          rideIndex: idx + 1,
          routeId: entry.routeId,
          reason: 'missing_route',
        });
        return;
      }
      const resolved = resolveEffectiveTripTrack(
        route,
        entry.reversed,
        provenanceByRouteId.get(entry.routeId),
        reverseRoadsByRouteId.get(entry.routeId),
      );
      if (resolved.trackWarning) {
        warnings.push(`Day ${day.dayNumber}, ride ${idx + 1}. ${resolved.trackWarning}`);
      }
      if (resolved.preservedRejected) {
        rejectedPreservedCount += 1;
      }
      if (resolved.points.length < 2 || !resolved.points.every((pt) => isValidCoord(pt))) {
        invalidLegs.push({
          dayNumber: day.dayNumber,
          rideIndex: idx + 1,
          routeId: entry.routeId,
          reason: 'invalid_geometry',
        });
        return;
      }
      if (resolved.source === 'preserved_gpx') {
        preservedGpxCount += 1;
      } else if (resolved.source === 'cached_road') {
        cachedRoadCount += 1;
      } else {
        waypointEstimateCount += 1;
      }
    });
  }

  if (invalidLegs.length > 0) {
    return {
      status: 'incomplete',
      reason: 'missing_legs',
      missingRouteIds: Array.from(new Set(invalidLegs.map((leg) => leg.routeId))),
      missingLegs: invalidLegs,
      message: formatMissingLegsMessage(invalidLegs),
    };
  }

  if (rejectedPreservedCount > 0) {
    warnings.push(
      `Skipped invalid or drifted preserved GPX on ${rejectedPreservedCount} leg${rejectedPreservedCount === 1 ? '' : 's'} and fell back to cached road or labeled estimates.`,
    );
  }

  // 5. Build GPX XML strictly preserving order, reversals, and privacy defaults.
  const xml = buildTripGpxXml(trip, routesById, {
    includePrivateNotes,
    provenanceByRouteId,
    reverseRoadsByRouteId,
    strict: true,
  });

  return {
    status: 'ready',
    xml,
    filename: sanitizeTripFilename(trip.name),
    includePrivateNotes,
    summary: {
      totalLegs,
      uniqueRoutes: uniqueRouteIds.length,
      preservedGpxCount,
      cachedRoadCount,
      waypointEstimateCount,
    },
    warnings,
  };
}
