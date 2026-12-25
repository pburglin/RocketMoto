import { haversineKm } from './geo.ts';
import type { ActiveLocation } from './nearby.ts';
import type { DistanceUnit, LatLng, RouteTag } from '../types.ts';
import { convertDistanceFilterValue, type ExploreSortOption, type ExploreSurfaceFilter } from './explore.ts';
import {
  clampZoom,
  isValidBounds,
  isValidLatLng,
  parseBoundsParam,
  type ExploreBounds,
  type ExploreViewMode,
} from './exploreMap.ts';

export const EXPLORE_PREFS_VERSION = 1;
export const EXPLORE_PREFS_KEY_PREFIX = 'rocketmoto:explore-prefs:v1:';

export const EXPLORE_ALLOWED_TAGS: readonly RouteTag[] = [
  'curves',
  'mountain',
  'coastal',
  'scenic',
  'desert',
  'forest',
  'street',
  'dirt',
  'touring',
  'water',
];

const ALLOWED_TAG_SET = new Set<string>(EXPLORE_ALLOWED_TAGS);
const ALLOWED_SURFACES = new Set<ExploreSurfaceFilter>(['all', 'paved', 'mixed', 'gravel']);
const ALLOWED_SORTS = new Set<ExploreSortOption>(['distance', 'routeDistance', 'popularity', 'newest']);
const ALLOWED_VIEW_MODES = new Set<ExploreViewMode>(['split', 'list', 'map']);

export type ExploreOriginPref =
  | { mode: 'manual'; label: string; coords: LatLng }
  | { mode: 'near_me' }
  | null;

export interface PersistedExplorePrefs {
  version: typeof EXPLORE_PREFS_VERSION;
  query: string;
  tags: RouteTag[];
  surface: ExploreSurfaceFilter;
  maxFromUser: string;
  maxRouteLength: string;
  distanceUnit?: DistanceUnit;
  sortBy: ExploreSortOption;
  hideCompleted: boolean;
  origin: ExploreOriginPref;
  bounds?: ExploreBounds | null;
  mapCenter?: LatLng | null;
  mapZoom?: number | null;
  viewMode?: ExploreViewMode;
}

function boundsNearGps(bounds: ExploreBounds, gps: LatLng): boolean {
  const east = bounds.east < bounds.west ? bounds.east + 360 : bounds.east;
  const midpoint = (bounds.west + east) / 2;
  const lng = midpoint > 180 ? midpoint - 360 : midpoint;
  const lat = (bounds.south + bounds.north) / 2;
  if (haversineKm(gps, { lat, lng }) <= 1) return true;
  // Leaflet centers in Web Mercator. At low zoom the arithmetic latitude can
  // be kilometres away from the actual center of the rider's viewport.
  const radians = Math.PI / 180;
  const y = (degrees: number) => Math.asinh(Math.tan(degrees * radians));
  const projectedLat = Math.atan(Math.sinh((y(bounds.south) + y(bounds.north)) / 2)) / radians;
  return haversineKm(gps, { lat: projectedLat, lng }) <= 1;
}

/** Redact only the persistence copy. Never round or change the live map or search. */
export function exploreMapForPersistence(
  location: ActiveLocation | null,
  mapCenter: LatLng | null,
  bounds: ExploreBounds | null,
  privateViews?: WeakSet<object>,
) {
  const gps = location?.source === 'gps' ||
    (location?.source === 'manual' && location.label === 'Current GPS location') ? location.coords : null;
  const hideCenter = mapCenter && (privateViews?.has(mapCenter) || (gps && haversineKm(gps, mapCenter) <= 1));
  const hideBounds = bounds && (privateViews?.has(bounds) || (gps && boundsNearGps(bounds, gps)));
  return {
    gpsOrigin: gps !== null,
    mapCenter: hideCenter ? null : mapCenter,
    bounds: hideBounds ? null : bounds,
  };
}

export function exploreScrollFilterKey(
  filters: { originLat: number | null; originLng: number | null; bounds: string },
  persisted: ReturnType<typeof exploreMapForPersistence>,
): string {
  return JSON.stringify({
    ...filters,
    ...(persisted.gpsOrigin ? { originLat: null, originLng: null, gps: true } : {}),
    // Do not restore a private area snapshot against a later unbounded search.
    bounds: filters.bounds && !persisted.bounds ? 'private-area' : filters.bounds,
  });
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function defaultExplorePrefs(): PersistedExplorePrefs {
  return {
    version: EXPLORE_PREFS_VERSION,
    query: '',
    tags: [],
    surface: 'all',
    maxFromUser: '',
    maxRouteLength: '',
    sortBy: 'distance',
    hideCompleted: false,
    origin: null,
    bounds: null,
    mapCenter: null,
    mapZoom: null,
    viewMode: 'split',
  };
}

export function getExplorePrefsKey(userId: string | null | undefined): string {
  const scope = typeof userId === 'string' && userId.trim().length > 0
    ? `user:${userId.trim()}`
    : 'guest';
  return `${EXPLORE_PREFS_KEY_PREFIX}${scope}`;
}

export function getSafeLocalStorage(provided?: StorageLike | null): StorageLike | null {
  if (provided !== undefined) return provided;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeDistanceInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return '';
  return trimmed;
}

function sanitizeOrigin(raw: unknown): ExploreOriginPref {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.mode === 'near_me') {
    // Never persist exact GPS coordinates for Near me mode.
    return { mode: 'near_me' };
  }
  if (obj.mode === 'manual') {
    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (label === 'Current GPS location') return { mode: 'near_me' };
    const coords = obj.coords as Record<string, unknown> | undefined;
    const lat = Number(coords?.lat);
    const lng = Number(coords?.lng);
    if (
      label.length > 0 &&
      label.length <= 200 &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    ) {
      return {
        mode: 'manual',
        label,
        coords: { lat, lng },
      };
    }
  }
  return null;
}

export function validateExplorePrefs(raw: unknown): PersistedExplorePrefs | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== EXPLORE_PREFS_VERSION) return null;

  const query = typeof obj.query === 'string' ? obj.query.slice(0, 200) : '';
  const rawTags = Array.isArray(obj.tags) ? obj.tags : [];
  const tags = Array.from(
    new Set(
      rawTags
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim().toLowerCase())
        .filter((t): t is RouteTag => ALLOWED_TAG_SET.has(t)),
    ),
  ).sort();

  const surface =
    typeof obj.surface === 'string' && ALLOWED_SURFACES.has(obj.surface as ExploreSurfaceFilter)
      ? (obj.surface as ExploreSurfaceFilter)
      : 'all';

  const sortBy =
    typeof obj.sortBy === 'string' && ALLOWED_SORTS.has(obj.sortBy as ExploreSortOption)
      ? (obj.sortBy as ExploreSortOption)
      : 'distance';

  const bounds = isValidBounds(obj.bounds)
    ? {
        south: obj.bounds.south,
        west: obj.bounds.west,
        north: obj.bounds.north,
        east: obj.bounds.east,
      }
    : null;

  const mapCenter = isValidLatLng(obj.mapCenter)
    ? { lat: obj.mapCenter.lat, lng: obj.mapCenter.lng }
    : null;

  const mapZoom =
    typeof obj.mapZoom === 'number' && Number.isFinite(obj.mapZoom)
      ? clampZoom(obj.mapZoom)
      : null;

  const viewMode =
    typeof obj.viewMode === 'string' && ALLOWED_VIEW_MODES.has(obj.viewMode as ExploreViewMode)
      ? (obj.viewMode as ExploreViewMode)
      : 'split';

  const distanceUnit: DistanceUnit | undefined =
    obj.distanceUnit === 'mi' || obj.distanceUnit === 'km'
      ? obj.distanceUnit
      : undefined;

  return {
    version: EXPLORE_PREFS_VERSION,
    query,
    tags,
    surface,
    maxFromUser: sanitizeDistanceInput(obj.maxFromUser),
    maxRouteLength: sanitizeDistanceInput(obj.maxRouteLength),
    ...(distanceUnit ? { distanceUnit } : {}),
    sortBy,
    hideCompleted: Boolean(obj.hideCompleted),
    origin: sanitizeOrigin(obj.origin),
    bounds,
    mapCenter,
    mapZoom,
    viewMode,
  };
}

export function loadExplorePrefs(
  userId: string | null | undefined,
  storage?: StorageLike | null,
): PersistedExplorePrefs | null {
  const store = getSafeLocalStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(getExplorePrefsKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return validateExplorePrefs(parsed);
  } catch {
    return null;
  }
}

export function saveExplorePrefs(
  userId: string | null | undefined,
  prefs: Omit<PersistedExplorePrefs, 'version'>,
  storage?: StorageLike | null,
): void {
  const store = getSafeLocalStorage(storage);
  if (!store) return;
  const clean = validateExplorePrefs({ ...prefs, version: EXPLORE_PREFS_VERSION });
  if (!clean) return;
  try {
    store.setItem(getExplorePrefsKey(userId), JSON.stringify(clean));
  } catch {
    // Ignore quota or privacy-mode storage write failures.
  }
}

export function clearExplorePrefs(
  userId: string | null | undefined,
  storage?: StorageLike | null,
): void {
  const store = getSafeLocalStorage(storage);
  if (!store) return;
  try {
    store.removeItem(getExplorePrefsKey(userId));
  } catch {
    // Ignore storage removal failures.
  }
}

export function hasExplicitExploreUrlParams(searchParams: URLSearchParams): boolean {
  return (
    searchParams.has('q') ||
    searchParams.has('tag') ||
    searchParams.has('surface') ||
    searchParams.has('radius') ||
    searchParams.has('maxLen') ||
    searchParams.has('sort') ||
    searchParams.has('hideDone') ||
    searchParams.has('bbox') ||
    searchParams.has('view')
  );
}

export interface ExploreHistoryMarker {
  exploreSynced: true;
  userId: string | null;
}

export function isExploreSyncedHistoryState(state: unknown): state is ExploreHistoryMarker {
  return (
    Boolean(state) &&
    typeof state === 'object' &&
    (state as Record<string, unknown>).exploreSynced === true
  );
}

/**
 * Resolves initial Explore state synchronously:
 * - If returning to an app-generated Explore history entry (`exploreSynced: true`),
 *   trusts persisted preferences exclusively so obsolete URLs never replace newer
 *   preferences or resurrect cleared filters (and never leak another user's URL).
 * - For explicit incoming URLs (links/searches), merges ONLY present URL keys over
 *   persisted preferences so unrelated criteria and manual origin remain intact.
 */
export function resolveInitialExplorePrefs(
  searchParams: URLSearchParams,
  persisted: PersistedExplorePrefs | null,
  options?: { historyState?: unknown; activeUserId?: string | null; distanceUnit?: DistanceUnit },
): PersistedExplorePrefs {
  const targetUnit = options?.distanceUnit;
  const baseRaw = persisted ?? defaultExplorePrefs();
  const base: PersistedExplorePrefs = { ...baseRaw };

  if (targetUnit && base.distanceUnit && base.distanceUnit !== targetUnit) {
    if (base.maxFromUser) {
      base.maxFromUser = convertDistanceFilterValue(base.maxFromUser, base.distanceUnit, targetUnit);
    }
    if (base.maxRouteLength) {
      base.maxRouteLength = convertDistanceFilterValue(base.maxRouteLength, base.distanceUnit, targetUnit);
    }
    base.distanceUnit = targetUnit;
  } else if (targetUnit && !base.distanceUnit) {
    base.distanceUnit = targetUnit;
  }

  if (isExploreSyncedHistoryState(options?.historyState)) {
    return base;
  }
  if (!hasExplicitExploreUrlParams(searchParams)) {
    return base;
  }

  const next: PersistedExplorePrefs = { ...base };
  const rawUrlUnit = searchParams.get('unit');
  const urlUnit: DistanceUnit | undefined =
    rawUrlUnit === 'mi' || rawUrlUnit === 'km' ? rawUrlUnit : undefined;
  const sourceUnit = urlUnit ?? targetUnit ?? baseRaw.distanceUnit;
  const effectiveTargetUnit = targetUnit ?? urlUnit ?? baseRaw.distanceUnit;

  if (searchParams.has('q')) {
    next.query = (searchParams.get('q') ?? '').slice(0, 200);
  }
  if (searchParams.has('tag')) {
    const rawTags = searchParams
      .getAll('tag')
      .map((t) => t.trim().toLowerCase())
      .filter((t): t is RouteTag => ALLOWED_TAG_SET.has(t));
    next.tags = Array.from(new Set(rawTags)).sort();
  }
  if (searchParams.has('surface')) {
    const rawSurface = searchParams.get('surface') as ExploreSurfaceFilter | null;
    if (rawSurface && ALLOWED_SURFACES.has(rawSurface)) {
      next.surface = rawSurface;
    }
  }
  if (searchParams.has('radius')) {
    const rawRadius = sanitizeDistanceInput(searchParams.get('radius') ?? '');
    next.maxFromUser =
      rawRadius && sourceUnit && effectiveTargetUnit && sourceUnit !== effectiveTargetUnit
        ? convertDistanceFilterValue(rawRadius, sourceUnit, effectiveTargetUnit)
        : rawRadius;
  }
  if (searchParams.has('maxLen')) {
    const rawMaxLen = sanitizeDistanceInput(searchParams.get('maxLen') ?? '');
    next.maxRouteLength =
      rawMaxLen && sourceUnit && effectiveTargetUnit && sourceUnit !== effectiveTargetUnit
        ? convertDistanceFilterValue(rawMaxLen, sourceUnit, effectiveTargetUnit)
        : rawMaxLen;
  }
  if (effectiveTargetUnit) {
    next.distanceUnit = effectiveTargetUnit;
  }
  if (searchParams.has('sort')) {
    const rawSort = searchParams.get('sort') as ExploreSortOption | null;
    if (rawSort && ALLOWED_SORTS.has(rawSort)) {
      next.sortBy = rawSort;
    }
  }
  if (searchParams.has('hideDone')) {
    next.hideCompleted = searchParams.get('hideDone') === '1';
  }
  if (searchParams.has('bbox')) {
    next.bounds = parseBoundsParam(searchParams.get('bbox'));
  }
  if (searchParams.has('view')) {
    const rawView = searchParams.get('view') as ExploreViewMode | null;
    if (rawView && ALLOWED_VIEW_MODES.has(rawView)) {
      next.viewMode = rawView;
    }
  }

  return next;
}
