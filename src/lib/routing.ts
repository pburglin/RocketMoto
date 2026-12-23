import { haversineKm } from './geo.ts';
import type { LatLng } from '../types.ts';

export interface RoadRouteResult {
  geometry: LatLng[];
  distanceKm: number;
  durationMinutes: number;
  provider: 'OSRM';
}

export type RoadRouteOutcome =
  | { ok: true; route: RoadRouteResult }
  | { ok: false; error: string; aborted?: boolean };

const MIN_DISTINCT_DISTANCE_KM = 0.05; // 50 meters

export function hasDistinctWaypoints(points: LatLng[]): boolean {
  if (points.length < 2) return false;
  const origin = points[0];
  return points.slice(1).some((p) => haversineKm(origin, p) >= MIN_DISTINCT_DISTANCE_KM);
}

export function waypointsEqual(a: LatLng[], b: LatLng[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (pt, idx) =>
      Math.abs(pt.lat - b[idx].lat) < 1e-6 && Math.abs(pt.lng - b[idx].lng) < 1e-6,
  );
}

export function resolveSaveMetrics(params: {
  mode: 'create' | 'edit';
  waypoints: LatLng[];
  originalWaypoints?: LatLng[];
  originalDistanceKm?: number;
  originalDurationMinutes?: number;
  calculatedRoad: RoadRouteResult | null;
  previewDistanceKm: number;
  previewDurationMinutes: number;
}): { distanceKm: number; durationMinutes: number } {
  const {
    mode,
    waypoints,
    originalWaypoints,
    originalDistanceKm,
    originalDurationMinutes,
    calculatedRoad,
    previewDistanceKm,
    previewDurationMinutes,
  } = params;

  if (calculatedRoad) {
    return {
      distanceKm: Math.max(0.1, Number(calculatedRoad.distanceKm.toFixed(1))),
      durationMinutes: Math.max(1, Math.round(calculatedRoad.durationMinutes)),
    };
  }

  if (
    mode === 'edit' &&
    originalWaypoints &&
    originalDistanceKm !== undefined &&
    originalDurationMinutes !== undefined &&
    waypointsEqual(waypoints, originalWaypoints)
  ) {
    return {
      distanceKm: originalDistanceKm,
      durationMinutes: originalDurationMinutes,
    };
  }

  return {
    distanceKm: Math.max(0.5, Number(previewDistanceKm.toFixed(1))),
    durationMinutes: previewDurationMinutes,
  };
}

interface FetchRoadOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Call to the public OSRM driving demo server.
 * Sends ordered waypoints in lon,lat format. Supports external AbortSignal for stale cancellation.
 */
export async function fetchRoadRoute(
  waypoints: LatLng[],
  options: FetchRoadOptions = {},
): Promise<RoadRouteOutcome> {
  if (options.signal?.aborted) {
    return {
      ok: false,
      aborted: true,
      error: 'Road routing cancelled.',
    };
  }

  if (!hasDistinctWaypoints(waypoints)) {
    return {
      ok: false,
      error: 'Place at least two distinct waypoints before calculating a road route.',
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return {
      ok: false,
      error: 'Network routing is unavailable in this environment.',
    };
  }

  const timeoutMs = options.timeoutMs ?? 10000;
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const coordParam = waypoints.map((p) => `${p.lng},${p.lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordParam}?overview=full&geometries=geojson`;

    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (options.signal?.aborted) {
      return {
        ok: false,
        aborted: true,
        error: 'Road routing cancelled.',
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        error: `OSRM returned status ${res.status}. Showing straight-line waypoints instead.`,
      };
    }

    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { type?: string; coordinates?: Array<[number, number]> };
      }>;
    };

    if (options.signal?.aborted) {
      return {
        ok: false,
        aborted: true,
        error: 'Road routing cancelled.',
      };
    }

    const first = data?.routes?.[0];
    const coords = first?.geometry?.coordinates;
    if (
      data?.code !== 'Ok' ||
      !first ||
      !Array.isArray(coords) ||
      coords.length < 2 ||
      typeof first.distance !== 'number' ||
      typeof first.duration !== 'number'
    ) {
      return {
        ok: false,
        error: 'No drivable road route was returned for these waypoints. Showing straight-line waypoints instead.',
      };
    }

    const geometry: LatLng[] = coords.map(([lng, lat]) => ({ lat, lng }));
    return {
      ok: true,
      route: {
        geometry,
        distanceKm: first.distance / 1000,
        durationMinutes: Math.max(1, Math.round(first.duration / 60)),
        provider: 'OSRM',
      },
    };
  } catch (err) {
    if (options.signal?.aborted && !timedOut) {
      return {
        ok: false,
        aborted: true,
        error: 'Road routing cancelled.',
      };
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isAbort || timedOut
        ? 'Road routing timed out. Showing straight-line waypoints instead.'
        : 'Could not reach the OSRM demo server. Check your connection or keep the straight-line preview.',
    };
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
