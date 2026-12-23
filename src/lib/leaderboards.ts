import type {
  ComputedRouteStats,
  RiderProfile,
  RouteComment,
  RouteCompletion,
  RouteItem,
} from '../types';

export const LEADERBOARD_PAGE_SIZE = 10;

export interface RankedRoute {
  route: RouteItem;
  stats: ComputedRouteStats;
}

export interface RankedContributor {
  user: RiderProfile;
  routesCreated: number;
  completions: number;
  notes: number;
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, 'en', { sensitivity: 'base' });
}

export function rankTopRoutes(
  routes: RouteItem[],
  getStats: (route: RouteItem) => ComputedRouteStats,
): RankedRoute[] {
  return routes
    .map((route) => ({ route, stats: getStats(route) }))
    .sort(
      (a, b) =>
        b.stats.score - a.stats.score ||
        b.stats.upvotes - a.stats.upvotes ||
        compareText(a.route.title, b.route.title) ||
        a.route.id.localeCompare(b.route.id),
    );
}

export function rankTopContributors(
  users: RiderProfile[],
  routes: RouteItem[],
  completions: RouteCompletion[],
  comments: RouteComment[],
): RankedContributor[] {
  return users
    .map((user) => ({
      user,
      routesCreated: routes.filter((r) => r.createdBy === user.id).length,
      completions: completions.filter((c) => c.userId === user.id).length,
      notes: comments.filter((c) => c.userId === user.id).length,
    }))
    .sort(
      (a, b) =>
        b.routesCreated - a.routesCreated ||
        b.completions - a.completions ||
        b.notes - a.notes ||
        compareText(a.user.displayName, b.user.displayName) ||
        a.user.id.localeCompare(b.user.id),
    );
}

export function rankContributorRoutes(
  routes: RouteItem[],
  contributorId: string,
  getStats: (route: RouteItem) => ComputedRouteStats,
): RankedRoute[] {
  return routes
    .filter((route) => route.createdBy === contributorId)
    .map((route) => ({ route, stats: getStats(route) }))
    .sort(
      (a, b) =>
        b.stats.score - a.stats.score ||
        b.stats.upvotes - a.stats.upvotes ||
        compareText(a.route.title, b.route.title) ||
        a.route.id.localeCompare(b.route.id),
    );
}

export function paginateRows<T>(rows: T[], visibleCount: number): {
  items: T[];
  hasMore: boolean;
  remaining: number;
} {
  const safeCount = Math.max(0, visibleCount);
  const items = rows.slice(0, safeCount);
  const remaining = Math.max(0, rows.length - items.length);
  return {
    items,
    hasMore: remaining > 0,
    remaining,
  };
}
