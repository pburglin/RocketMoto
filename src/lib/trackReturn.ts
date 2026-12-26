import type { LatLng } from '../types.ts';
import { haversineKm } from './geo.ts';

interface TrackReturn {
  startKm: number;
  turnKm: number;
  endKm: number;
}

function same(a: LatLng, b: LatLng): boolean {
  return a.lat === b.lat && a.lng === b.lng;
}

const epsilonKm = 1e-9;

/** Find the longest embedded exact retrace by distance along the original track. */
export function longestTrackReturn(points: readonly LatLng[]): TrackReturn | null {
  if (!Array.isArray(points)) return null;
  const track: LatLng[] = [];
  const km: number[] = [];
  const steps: number[] = [];
  let total = 0;
  for (const point of points) {
    if (!point || !Number.isFinite(point.lat) || Math.abs(point.lat) > 90 ||
        !Number.isFinite(point.lng) || Math.abs(point.lng) > 180) return null;
    const prev = track.at(-1);
    if (prev && same(prev, point)) continue;
    const step = prev ? haversineKm(prev, point) : 0;
    steps.push(step);
    total += step;
    km.push(total);
    track.push(point);
  }

  // Odd Manacher radii count edges. Duplicate removal leaves one point at each turn.
  const radii = new Uint32Array(track.length);
  let center = 0;
  let right = 0;
  let lastGap = 0;
  const recent: number[] = [];
  let best: TrackReturn | null = null;
  let longest = 0;
  for (let i = 0; i < track.length; i++) {
    let r = i < right ? Math.min(right - i, radii[2 * center - i]) : 0;
    while (i > r && i + r + 1 < track.length && same(track[i - r - 1], track[i + r + 1])) r++;
    radii[i] = r;
    if (i + r > right) {
      center = i;
      right = i + r;
    }

    // Exact symmetry mirrors each gap. Clip both legs at the last outbound gap.
    if (steps[i] > 0.5 + epsilonKm) lastGap = i;
    const start = Math.max(i - r, lastGap);
    // Keeping only five latest distinct positions bounds work even on repetitive tracks.
    const previous = recent.findIndex(j => same(track[j], track[i]));
    if (previous >= 0) recent.splice(previous, 1);
    recent.push(i);
    if (recent.length > 5) recent.shift();
    if (recent.length < 5 || recent[0] < start) continue;

    const distance = km[i] - km[start];
    if (distance + epsilonKm < 0.9 || distance <= longest + epsilonKm) continue;
    longest = distance;
    best = { startKm: km[start], turnKm: km[i], endKm: km[2 * i - start] };
  }
  return best && best.endKm - best.startKm <= total * 0.9 + epsilonKm ? best : null;
}
