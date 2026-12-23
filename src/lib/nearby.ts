import { haversineKm, kmToMiles } from './geo.ts';
import type {
  LatLng,
  RouteActivityInfo,
  RouteActivityKind,
  RouteComment,
  RouteCompletion,
  RouteItem,
  RoutePhoto,
  RouteRating,
} from '../types.ts';

// Matches v1 Home radius: 100 km (~62 miles)
export const HOME_RADIUS_KM = 100;
export const HOME_RADIUS_MILES = Math.round(kmToMiles(HOME_RADIUS_KM));
export const HOME_NEAREST_LIMIT = 12;
export const HOME_BOARD_LIMIT = 6;

export interface ActiveLocation {
  label: string;
  coords: LatLng;
  source: 'gps' | 'manual' | 'profile';
}

export interface OriginResolutionInput {
  manualLocation: { label: string; coords: LatLng } | null;
  gpsLocation: LatLng | null;
  useCurrentLocation: boolean;
  profileCoords: LatLng | null;
  profileHomeBase?: string | null;
  lookupPlace?: (query: string) => { label: string; coords: LatLng } | null;
}

/**
 * Determines the effective origin with precedence:
 * 1. Manual override always wins.
 * 2. Current GPS location (only when the current-location toggle is ON).
 * 3. Saved profile coordinates, or ZIP/city lookup fallback from profile homeBase.
 */
export function resolveEffectiveOrigin(input: OriginResolutionInput): ActiveLocation | null {
  if (input.manualLocation) {
    return {
      label: input.manualLocation.label,
      coords: input.manualLocation.coords,
      source: 'manual',
    };
  }
  if (input.useCurrentLocation && input.gpsLocation) {
    return {
      label: 'Current GPS location',
      coords: input.gpsLocation,
      source: 'gps',
    };
  }
  if (input.profileCoords) {
    return {
      label: input.profileHomeBase?.trim() || 'Saved home location',
      coords: input.profileCoords,
      source: 'profile',
    };
  }
  const base = input.profileHomeBase?.trim();
  if (base && input.lookupPlace) {
    const matched = input.lookupPlace(base);
    if (matched) {
      return {
        label: matched.label,
        coords: matched.coords,
        source: 'profile',
      };
    }
  }
  return null;
}

function parseTimeMs(iso?: string | null): number {
  if (!iso || typeof iso !== 'string') return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function buildRouteActivityMap(input: {
  routes: RouteItem[];
  comments: RouteComment[];
  completions: RouteCompletion[];
  photos: RoutePhoto[];
  ratings: RouteRating[];
  bookmarks?: Record<string, string[]>;
  bookmarkTimestamps?: Record<string, string>;
  serverActivity?: Record<string, RouteActivityInfo>;
}): Record<string, RouteActivityInfo> {
  const best = new Map<string, { ms: number; at: string; kind: RouteActivityKind }>();

  const consider = (routeId: string, iso: string | null | undefined, kind: RouteActivityKind) => {
    const ms = parseTimeMs(iso);
    if (ms <= 0 || !iso) return;
    const prev = best.get(routeId);
    if (!prev || ms > prev.ms) {
      best.set(routeId, { ms, at: iso, kind });
    }
  };

  for (const route of input.routes) {
    consider(route.id, route.createdAt, 'created');
    consider(route.id, route.updatedAt, 'updated');
  }
  for (const comment of input.comments) {
    consider(comment.routeId, comment.createdAt, 'comment');
  }
  for (const comp of input.completions) {
    consider(comp.routeId, comp.completedAt, 'completed');
  }
  for (const photo of input.photos) {
    consider(photo.routeId, photo.createdAt, 'photo');
  }
  for (const rating of input.ratings) {
    consider(rating.routeId, rating.createdAt, 'vote');
  }
  if (input.bookmarkTimestamps) {
    for (const [routeId, iso] of Object.entries(input.bookmarkTimestamps)) {
      consider(routeId, iso, 'save');
    }
  }
  if (input.serverActivity) {
    for (const [routeId, info] of Object.entries(input.serverActivity)) {
      consider(routeId, info.lastActivityAt, info.kind ?? 'updated');
    }
  }

  const out: Record<string, RouteActivityInfo> = {};
  for (const [routeId, entry] of best.entries()) {
    out[routeId] = {
      lastActivityAt: entry.at,
      kind: entry.kind,
      hasPhotos: input.serverActivity?.[routeId]?.hasPhotos,
    };
  }
  return out;
}

export interface HomeRouteSelection {
  hasOrigin: boolean;
  inRadiusCount: number;
  nearest: RouteItem[];
  board: RouteItem[];
}

/**
 * Selects routes for Home (`/`):
 * - No origin => empty lists (no distant/global dump).
 * - Filters ALL routes to `radiusKm` (default 100 km / ~62 mi) by distance to `route.startPoint`.
 * - `nearest`: up to 12 routes sorted by distance to start ascending.
 * - `board`: up to 6 routes from the ENTIRE same local radius sorted by latest community activity descending.
 */
export function selectHomeRoutes(
  routes: RouteItem[],
  origin: LatLng | null,
  activityMap: Record<string, RouteActivityInfo>,
  options: {
    radiusKm?: number;
    nearestLimit?: number;
    boardLimit?: number;
  } = {},
): HomeRouteSelection {
  if (!origin) {
    return {
      hasOrigin: false,
      inRadiusCount: 0,
      nearest: [],
      board: [],
    };
  }

  const radiusKm = options.radiusKm ?? HOME_RADIUS_KM;
  const nearestLimit = options.nearestLimit ?? HOME_NEAREST_LIMIT;
  const boardLimit = options.boardLimit ?? HOME_BOARD_LIMIT;

  const inRadius = routes
    .map((route) => ({
      route,
      distanceKm: haversineKm(origin, route.startPoint),
      activityMs: parseTimeMs(activityMap[route.id]?.lastActivityAt ?? route.updatedAt ?? route.createdAt),
    }))
    .filter((item) => Number.isFinite(item.distanceKm) && item.distanceKm <= radiusKm);

  const nearest = [...inRadius]
    .sort((a, b) => a.distanceKm - b.distanceKm || a.route.title.localeCompare(b.route.title))
    .slice(0, nearestLimit)
    .map((item) => item.route);

  const board = [...inRadius]
    .sort(
      (a, b) =>
        b.activityMs - a.activityMs ||
        a.distanceKm - b.distanceKm ||
        a.route.id.localeCompare(b.route.id),
    )
    .slice(0, boardLimit)
    .map((item) => item.route);

  return {
    hasOrigin: true,
    inRadiusCount: inRadius.length,
    nearest,
    board,
  };
}

const ACTIVITY_KIND_LABELS: Record<RouteActivityKind, string> = {
  completed: 'Ridden',
  comment: 'Note',
  save: 'Saved',
  vote: 'Voted',
  photo: 'Photo',
  updated: 'Updated',
  created: 'New',
};

export function formatActivityLabel(info?: RouteActivityInfo | null): string | null {
  if (!info?.lastActivityAt) return null;
  const ms = parseTimeMs(info.lastActivityAt);
  if (ms <= 0) return null;
  const label = ACTIVITY_KIND_LABELS[info.kind ?? 'updated'] ?? 'Updated';
  const dateText = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(new Date(ms));
  return `${label} · ${dateText}`;
}
