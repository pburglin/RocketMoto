import type { AppState } from '../types.ts';
import { isRouteDetailRoute, isSearchRoute } from './explore.ts';
import { isHomeRoute } from './homeScope.ts';
import { isLeaderboardsRoute } from './leaderboardScope.ts';
import { isPersonalScopedRoute } from './personalScope.ts';

export type AncillaryScopeKind =
  | 'static'
  | 'submissions'
  | 'moderation'
  | 'route-create'
  | 'route-edit';

export function isStaticRoute(pathname: string): boolean {
  return /^\/(?:faq|terms)\/?$/.test(pathname);
}

export function isSubmissionsRoute(pathname: string): boolean {
  return /^\/submissions\/?$/.test(pathname);
}

export function isModerationAdminRoute(pathname: string): boolean {
  return /^\/admin\/moderation\/?$/.test(pathname);
}

export function isModerationRoute(pathname: string): boolean {
  return isSubmissionsRoute(pathname) || isModerationAdminRoute(pathname);
}

export function isRouteCreateRoute(pathname: string): boolean {
  return /^\/(?:routes\/new|create)\/?$/.test(pathname);
}

export function getRouteEditId(pathname: string): string | null {
  const match = pathname.match(/^\/routes\/([^/]+)\/edit\/?$/);
  if (!match) return null;
  const raw = match[1].trim();
  if (!raw || raw.toLowerCase() === 'new') return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function isRouteEditRoute(pathname: string): boolean {
  return getRouteEditId(pathname) !== null;
}

export function getAncillaryScopeKind(pathname: string): AncillaryScopeKind | null {
  if (isStaticRoute(pathname)) return 'static';
  if (isSubmissionsRoute(pathname)) return 'submissions';
  if (isModerationAdminRoute(pathname)) return 'moderation';
  if (isRouteCreateRoute(pathname)) return 'route-create';
  if (isRouteEditRoute(pathname)) return 'route-edit';
  return null;
}

export function isAncillaryScopedRoute(pathname: string): boolean {
  return getAncillaryScopeKind(pathname) !== null;
}

/**
 * Matches every defined route path in `src/App.tsx`.
 * Unknown paths redirect home (`/`), so startup must keep them in minimal scope
 * instead of triggering a blocking global catalog read.
 */
export function isKnownAppRoute(pathname: string): boolean {
  return (
    isHomeRoute(pathname) ||
    isSearchRoute(pathname) ||
    isRouteDetailRoute(pathname) ||
    isPersonalScopedRoute(pathname) ||
    isLeaderboardsRoute(pathname) ||
    isAncillaryScopedRoute(pathname)
  );
}

/**
 * Removes a deleted route and all of its linked client-side records from `AppState`.
 */
export function removeRouteFromAppState(state: AppState, routeId: string): AppState {
  return {
    ...state,
    routes: state.routes.filter((r) => r.id !== routeId),
    comments: state.comments.filter((c) => c.routeId !== routeId),
    photos: state.photos.filter((p) => p.routeId !== routeId),
    ratings: state.ratings.filter((r) => r.routeId !== routeId),
    completions: state.completions.filter((c) => c.routeId !== routeId),
    reports: state.reports.filter((rep) => rep.routeId !== routeId),
    bookmarks: Object.fromEntries(
      Object.entries(state.bookmarks).map(([uid, ids]) => [uid, ids.filter((id) => id !== routeId)]),
    ),
  };
}
