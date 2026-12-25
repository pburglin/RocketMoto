import type { LatLng } from '../types.ts';
import { haversineKm } from './geo.ts';

export interface TrackAlignment {
  aligned: boolean;
  maxOffsetMeters: number;
  missedWaypointIndices: number[];
  outOfOrder: boolean;
  endpointMismatch: boolean;
}

export const TRACK_ALIGNMENT_METERS = 250;
const METERS_PER_DEGREE = 6371000 * Math.PI / 180;

function validLine(points: readonly LatLng[]): boolean {
  if (!Array.isArray(points) || points.length < 2) return false;
  for (const p of points) {
    if (!p || !Number.isFinite(p.lat) || Math.abs(p.lat) > 90 ||
        !Number.isFinite(p.lng) || Math.abs(p.lng) > 180) return false;
  }
  return true;
}

function wrapLongitude(delta: number): number {
  return delta > 180 ? delta - 360 : delta < -180 ? delta + 360 : delta;
}

/**
 * Screen sparse shaping points against a road polyline. Never pass a dense GPX
 * as the shaping list. Memory is independent of the number of road segments.
 * Entry and exit must match the actual ends, even on tracks that revisit them.
 */
export function assessTrackAlignment(
  waypoints: readonly LatLng[],
  track: readonly LatLng[],
): TrackAlignment {
  if (!validLine(waypoints) || !validLine(track)) {
    return {
      aligned: false, maxOffsetMeters: Infinity, missedWaypointIndices: [],
      outOfOrder: false, endpointMismatch: true,
    };
  }

  const missedWaypointIndices: number[] = [];
  const last = waypoints.length - 1;
  const startOffset = haversineKm(waypoints[0], track[0]) * 1000;
  const endOffset = haversineKm(waypoints[last], track[track.length - 1]) * 1000;
  let maxOffsetMeters = Math.max(startOffset, endOffset);
  const endpointMismatch = maxOffsetMeters > TRACK_ALIGNMENT_METERS;
  if (startOffset > TRACK_ALIGNMENT_METERS) missedWaypointIndices.push(0);

  let position = 0;
  let outOfOrder = false;
  for (let i = 1; i < last; i++) {
    const point = waypoints[i];
    const longitudeScale = METERS_PER_DEGREE * Math.cos(point.lat * Math.PI / 180);
    let nearest = Infinity;
    let next = Infinity;
    for (let j = 0; j < track.length - 1; j++) {
      const a = track[j];
      const b = track[j + 1];
      // Local tangent plane at the waypoint. Unwrap each segment across ±180°.
      const x = wrapLongitude(a.lng - point.lng) * longitudeScale;
      const y = (a.lat - point.lat) * METERS_PER_DEGREE;
      const dx = wrapLongitude(b.lng - a.lng) * longitudeScale;
      const dy = (b.lat - a.lat) * METERS_PER_DEGREE;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared ? Math.max(0, Math.min(1, -(x * dx + y * dy) / lengthSquared)) : 0;
      const offset = Math.hypot(x + dx * t, y + dy * t);
      nearest = Math.min(nearest, offset);
      // Earliest feasible visit leaves all later visits available for loops.
      if (offset <= TRACK_ALIGNMENT_METERS && j + t >= position && next === Infinity) {
        next = j + t;
      }
    }
    maxOffsetMeters = Math.max(maxOffsetMeters, nearest);
    if (nearest > TRACK_ALIGNMENT_METERS) missedWaypointIndices.push(i);
    else if (next === Infinity) outOfOrder = true;
    else position = next;
  }
  if (endOffset > TRACK_ALIGNMENT_METERS) missedWaypointIndices.push(last);
  return {
    aligned: !outOfOrder && missedWaypointIndices.length === 0,
    maxOffsetMeters, missedWaypointIndices, outOfOrder, endpointMismatch,
  };
}
