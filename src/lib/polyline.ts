import type { LatLng } from '../types.ts';
import type { RoadRouteResult } from './routing.ts';

function encodeSigned(value: number): string {
  let num = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (num >= 0x20) {
    out += String.fromCharCode((0x20 | (num & 0x1f)) + 63);
    num >>= 5;
  }
  out += String.fromCharCode(num + 63);
  return out;
}

/**
 * Standard Google Encoded Polyline Algorithm Format (precision 1e-5).
 */
export function encodePolyline5(points: LatLng[]): string {
  let prevLat = 0;
  let prevLng = 0;
  let result = '';

  for (const pt of points) {
    const lat = Math.round(pt.lat * 1e5);
    const lng = Math.round(pt.lng * 1e5);
    result += encodeSigned(lat - prevLat);
    result += encodeSigned(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }

  return result;
}

const MAX_POLYLINE_LENGTH = 500_000;
const MAX_POLYLINE_POINTS = 100_000;
const MAX_VARINT_SHIFT = 35;

/**
 * Decodes a Google polyline5 string. Bounded and validated so malformed
 * strings cannot hang the browser. Returns [] if invalid or truncated.
 */
export function decodePolyline5(encoded: string): LatLng[] {
  return decodePolyline(encoded, 1e5);
}

/** Valhalla native route responses use six decimal places. */
export function decodePolyline6(encoded: string): LatLng[] {
  return decodePolyline(encoded, 1e6);
}

function decodePolyline(encoded: string, scale: number): LatLng[] {
  if (typeof encoded !== 'string' || encoded.length === 0 || encoded.length > MAX_POLYLINE_LENGTH) {
    return [];
  }
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    if (points.length >= MAX_POLYLINE_POINTS) return [];

    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= encoded.length || shift > MAX_VARINT_SHIFT) return [];
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) return [];
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += (result & 1) ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length || shift > MAX_VARINT_SHIFT) return [];
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) return [];
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += (result & 1) ? ~(result >> 1) : result >> 1;

    const decLat = lat / scale;
    const decLng = lng / scale;
    if (
      !Number.isFinite(decLat) ||
      !Number.isFinite(decLng) ||
      Math.abs(decLat) > 90 ||
      Math.abs(decLng) > 180
    ) {
      return [];
    }
    points.push({ lat: decLat, lng: decLng });
  }

  return points;
}

export function waypointsMatchExact(
  a: unknown,
  b: LatLng[],
  tolerance = 1e-5,
): boolean {
  if (!Array.isArray(a) || a.length !== b.length || b.length === 0) return false;
  for (let i = 0; i < b.length; i += 1) {
    const raw = a[i] as Partial<LatLng> | null | undefined;
    if (
      !raw ||
      typeof raw.lat !== 'number' ||
      typeof raw.lng !== 'number' ||
      !Number.isFinite(raw.lat) ||
      !Number.isFinite(raw.lng)
    ) {
      return false;
    }
    if (
      Math.abs(raw.lat - b[i].lat) > tolerance ||
      Math.abs(raw.lng - b[i].lng) > tolerance
    ) {
      return false;
    }
  }
  return true;
}

export interface RoadCacheRow {
  waypoints: unknown;
  polyline: unknown;
  distance_km: unknown;
  duration_minutes: unknown;
}

export interface RoadCachePayload {
  waypoints: LatLng[];
  polyline: string;
  distanceKm: number;
  durationMinutes: number;
}

export function buildRoadCachePayload(
  waypoints: LatLng[],
  road: RoadRouteResult,
): RoadCachePayload | null {
  if (waypoints.length < 2 || road.geometry.length < 2) return null;
  const polyline = encodePolyline5(road.geometry);
  if (!polyline) return null;
  return {
    waypoints: waypoints.map((p) => ({ lat: p.lat, lng: p.lng })),
    polyline,
    distanceKm: Math.max(0, Number(road.distanceKm)),
    durationMinutes: Math.max(0, Math.round(road.durationMinutes)),
  };
}

/**
 * Validates a public.route_road_cache row against the route's current ordered
 * waypoints. Returns null if malformed, stale, or mismatched.
 */
export function parseRoadCacheRow(
  row: RoadCacheRow | null | undefined,
  currentWaypoints: LatLng[],
): RoadRouteResult | null {
  if (!row || currentWaypoints.length < 2) return null;
  if (!waypointsMatchExact(row.waypoints, currentWaypoints)) return null;
  if (typeof row.polyline !== 'string' || row.polyline.length === 0) return null;

  const distanceKm = Number(row.distance_km);
  const durationMinutes = Number(row.duration_minutes);
  if (
    !Number.isFinite(distanceKm) ||
    distanceKm < 0 ||
    !Number.isFinite(durationMinutes) ||
    durationMinutes < 0
  ) {
    return null;
  }

  const geometry = decodePolyline5(row.polyline);
  if (geometry.length < 2) return null;

  return {
    geometry,
    distanceKm,
    durationMinutes,
    provider: 'OSRM',
  };
}
