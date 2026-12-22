import type { LatLng, RouteItem, RouteTag } from '../types.ts';

export function validPoint(value: unknown): value is LatLng {
  const p = value as LatLng;
  return Number.isFinite(p?.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
}

export function point(raw: unknown): LatLng {
  const geo = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const [lng, lat] = geo.coordinates;
  if (!validPoint({ lat, lng })) throw new Error('Invalid route coordinates');
  return { lat, lng };
}

export function minutes(interval: string) {
  const days = Number(interval.match(/(\d+) days?/)?.[1] ?? 0);
  const time = interval.match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!time && !days) throw new Error('Unsupported route duration');
  return days * 1440 + (time ? Math.round(+time[1] * 60 + +time[2] + +time[3] / 60) : 0);
}

type LegacyRoute = {
  id: string; title: string; description: string | null; created_by: string; created_at: string;
  start_point: unknown; end_point: unknown; distance: number | string; duration: string;
  upvotes: number; downvotes: number; route_tags: { tag: string }[];
};

export function readRoute(row: LegacyRoute, index: number, extra: Partial<RouteItem> = {}): RouteItem {
  const startPoint = point(row.start_point), endPoint = point(row.end_point);
  const stops = extra.waypoints;
  const matches = (a: LatLng, b: LatLng) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
  const aligned = Array.isArray(stops) && stops.length >= 2 && stops.every(validPoint)
    && matches(stops[0], startPoint) && matches(stops[stops.length - 1], endPoint);
  const meta = aligned ? extra : {};
  const text = (v: unknown, fallback = '') => typeof v === 'string' ? v : fallback;
  return {
    id: row.id, createdBy: row.created_by, createdAt: row.created_at, title: row.title,
    stageNumber: String(index + 1).padStart(2, '0'), description: row.description ?? '',
    shortTitle: text(meta.shortTitle, row.title), subtitle: text(meta.subtitle, row.description?.slice(0, 140) ?? ''),
    region: text(meta.region, 'Community ride'), roadNotes: text(meta.roadNotes, 'Only endpoints are recorded. Verify the road before riding.'),
    surface: meta.surface && ['mixed', 'gravel', 'paved'].includes(meta.surface) ? meta.surface : 'unknown',
    difficulty: meta.difficulty && ['Technical', 'Moderate', 'Backcountry'].includes(meta.difficulty) ? meta.difficulty : 'Unknown',
    elevationGainFt: Number(meta.elevationGainFt ?? 0), peakElevationFt: Number(meta.peakElevationFt ?? 0),
    heroImage: /^\/[a-z0-9-]+\.webp$/i.test(text(meta.heroImage)) ? meta.heroImage! : '/yarnell.webp',
    heroObjectPosition: '75% 60%', tags: row.route_tags.map(t => t.tag as RouteTag),
    startPoint, endPoint, waypoints: aligned ? stops : [startPoint, endPoint],
    distanceKm: Number(row.distance), durationMinutes: minutes(row.duration),
    baseUpvotes: row.upvotes ?? 0, baseDownvotes: row.downvotes ?? 0,
  };
}
