import rawReverseRoads from '../data/reverseRoads.json' with { type: 'json' };
import type { LatLng, RouteItem } from '../types.ts';
import { haversineKm, polylineDistanceKm } from './geo.ts';
import { encodePolyline5, parseRoadCacheRow, waypointsMatchExact } from './polyline.ts';
import { isValidTrack, type RouteProvenanceMeta } from './routeConfidence.ts';
import type { RoadRouteResult } from './routing.ts';
import { assessTrackAlignment } from './trackAlignment.ts';

export type ReverseRoad = {
  waypoints: LatLng[];
  road: RoadRouteResult;
};

interface ReverseRoadPayload {
  waypoints: LatLng[];
  polyline: string;
  distanceKm: number;
  durationMinutes: number;
}

interface ReverseRoadEntry {
  title: string;
  waypoints: LatLng[];
  hash: string;
  reverse: ReverseRoadPayload;
}

const ENDPOINT_CONTINUITY_METERS = 60;
const MAX_LENGTH_DIFF_RATIO = 0.02;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

function isReverseRoadEntry(value: unknown): value is ReverseRoadEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.title !== 'string' || !entry.title) return false;
  if (typeof entry.hash !== 'string' || !SHA256_HEX_RE.test(entry.hash)) return false;
  if (!isValidTrack(entry.waypoints)) return false;
  if (!entry.reverse || typeof entry.reverse !== 'object') return false;
  const rev = entry.reverse as Record<string, unknown>;
  if (!isValidTrack(rev.waypoints)) return false;
  if (typeof rev.polyline !== 'string' || rev.polyline.length === 0) return false;
  if (typeof rev.distanceKm !== 'number' || !Number.isFinite(rev.distanceKm) || rev.distanceKm <= 0) return false;
  if (typeof rev.durationMinutes !== 'number' || !Number.isFinite(rev.durationMinutes) || rev.durationMinutes <= 0) {
    return false;
  }
  return true;
}

async function sha256Hex(value: string, signal?: AbortSignal): Promise<string | null> {
  if (signal?.aborted) return null;
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle || typeof subtle.digest !== 'function') return null;
    const encoded = new TextEncoder().encode(value);
    const buffer = await subtle.digest('SHA-256', encoded);
    if (signal?.aborted) return null;
    return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

function cloneTrack(points: readonly LatLng[]): LatLng[] {
  return points.map((p) => ({ lat: p.lat, lng: p.lng }));
}

function isNearOriginalLength(candidateKm: number, originalKm: number): boolean {
  if (!Number.isFinite(candidateKm) || candidateKm <= 0) return false;
  if (!Number.isFinite(originalKm) || originalKm <= 0) return false;
  return Math.abs(candidateKm - originalKm) / originalKm <= MAX_LENGTH_DIFF_RATIO;
}

export async function resolveReverseRoad(
  route: Pick<RouteItem, 'title' | 'waypoints' | 'direction'>,
  road: RoadRouteResult | null,
  meta: RouteProvenanceMeta,
  signal?: AbortSignal,
): Promise<ReverseRoad | null> {
  if (signal?.aborted) return null;
  if (!route || typeof route.title !== 'string' || !road) return null;
  if (route.direction === 'one_way' || meta?.direction === 'one_way') return null;
  if (meta?.importedFromGpx === true) return null;
  if (Array.isArray(meta?.preservedTrack) && meta.preservedTrack.length > 0) return null;
  if (!isValidTrack(route.waypoints) || !isValidTrack(road.geometry)) return null;
  if (!Number.isFinite(road.distanceKm) || road.distanceKm <= 0) return null;
  if (!Number.isFinite(road.durationMinutes) || road.durationMinutes <= 0) return null;

  const entries: readonly unknown[] = Array.isArray(rawReverseRoads) ? rawReverseRoads : [];
  const candidates = entries.filter(
    (item): item is ReverseRoadEntry =>
      isReverseRoadEntry(item) &&
      item.title === route.title &&
      waypointsMatchExact(item.waypoints, route.waypoints, 0),
  );
  if (candidates.length === 0) return null;

  const encodedForward = encodePolyline5(road.geometry);
  if (!encodedForward) return null;

  const digest = await sha256Hex(encodedForward, signal);
  if (!digest || signal?.aborted) return null;

  const match = candidates.find((entry) => entry.hash === digest);
  if (!match) return null;

  const reverseWaypoints = cloneTrack(match.reverse.waypoints);
  const parsedRoad = parseRoadCacheRow(
    {
      waypoints: reverseWaypoints,
      polyline: match.reverse.polyline,
      distance_km: match.reverse.distanceKm,
      duration_minutes: match.reverse.durationMinutes,
    },
    reverseWaypoints,
  );
  if (!parsedRoad || parsedRoad.distanceKm <= 0 || parsedRoad.durationMinutes <= 0) return null;

  const forwardStart = route.waypoints[0];
  const forwardEnd = route.waypoints[route.waypoints.length - 1];
  const reverseStart = reverseWaypoints[0];
  const reverseEnd = reverseWaypoints[reverseWaypoints.length - 1];
  const reverseGeomStart = parsedRoad.geometry[0];
  const reverseGeomEnd = parsedRoad.geometry[parsedRoad.geometry.length - 1];

  const continuityChecks = [
    haversineKm(reverseStart, forwardEnd) * 1000,
    haversineKm(reverseEnd, forwardStart) * 1000,
    haversineKm(reverseGeomStart, forwardEnd) * 1000,
    haversineKm(reverseGeomEnd, forwardStart) * 1000,
  ];
  if (continuityChecks.some((meters) => !Number.isFinite(meters) || meters > ENDPOINT_CONTINUITY_METERS)) {
    return null;
  }

  if (!isNearOriginalLength(parsedRoad.distanceKm, road.distanceKm)) return null;
  if (!isNearOriginalLength(polylineDistanceKm(parsedRoad.geometry), road.distanceKm)) return null;

  const alignment = assessTrackAlignment(reverseWaypoints, parsedRoad.geometry);
  if (!alignment.aligned) return null;

  if (signal?.aborted) return null;

  return {
    waypoints: reverseWaypoints,
    road: {
      geometry: cloneTrack(parsedRoad.geometry),
      distanceKm: parsedRoad.distanceKm,
      durationMinutes: parsedRoad.durationMinutes,
      provider: 'OSRM',
    },
  };
}
