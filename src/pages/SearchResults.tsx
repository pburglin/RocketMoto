import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { Columns2, List, LocateFixed, Map as MapIcon, MapPin, Search, X } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteCard } from '../components/RouteCard';
import { ExploreMap, type ExploreMapViewport } from '../components/ExploreMap';
import '../components/ExploreDiscovery.css';
import { db } from '../lib/backend';
import {
  createExploreRequestGuard,
  dedupeExploreEntries,
  entryToMapPin,
  EXPLORE_DEBOUNCE_MS,
  EXPLORE_MAX_MAP_PINS,
  EXPLORE_PAGE_SIZE,
  fetchExploreBoundedPage,
  fromKmLimit,
  paginateExploreMemory,
  toKmLimit,
  type ExploreFilters,
  type ExploreQuerySource,
  type ExploreRouteEntry,
  type ExploreSortOption,
  type ExploreSurfaceFilter,
} from '../lib/explore';
import {
  dedupeMapPins,
  formatBoundsParam,
  type ExploreBounds,
  type ExploreMapPin,
  type ExploreViewMode,
} from '../lib/exploreMap';
import {
  clearExplorePrefs,
  exploreMapForPersistence,
  exploreScrollFilterKey,
  EXPLORE_ALLOWED_TAGS,
  hasExplicitExploreUrlParams,
  isExploreSyncedHistoryState,
  loadExplorePrefs,
  resolveInitialExplorePrefs,
  saveExplorePrefs,
  type ExploreOriginPref,
} from '../lib/explorePreferences';
import {
  alignExplorePageOffset,
  clearExploreScrollSnapshot,
  isDeepExploreSnapshot,
  loadExploreScrollSnapshot,
  MAX_RESTORED_EXPLORE_ITEMS,
  prependUniqueExploreItems,
  restoreDeepExploreSlice,
  saveExploreScrollSnapshot,
  type ExploreScrollSnapshot,
  type ExploreSheetSnap,
} from '../lib/exploreScroll';
import { lookupAddressOnline } from '../lib/geo';
import type { DistanceUnit, LatLng, RouteTag } from '../types';

const ALL_TAGS: readonly RouteTag[] = EXPLORE_ALLOWED_TAGS;
type SheetSnap = ExploreSheetSnap;

const SHEET_ORDER: readonly SheetSnap[] = ['collapsed', 'half', 'expanded'];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isListPaneScrollable(el: HTMLDivElement | null): boolean {
  return Boolean(el && el.scrollHeight > el.clientHeight + 1);
}

/**
 * Outer wrapper keys the inner Explore view by active rider ID (or 'guest').
 * Switching users physically unmounts the previous rider's state so old criteria,
 * bounds, map position, URL state, or in-flight lookups can never leak across accounts.
 */
export function SearchResults() {
  const { activeUser } = useApp();
  const activeUserId = activeUser?.id ?? null;
  const riderKey = activeUserId ?? 'guest';
  const prevRiderKeyRef = useRef<string>(riderKey);
  const switchedUser = prevRiderKeyRef.current !== riderKey;

  useEffect(() => {
    prevRiderKeyRef.current = riderKey;
  }, [riderKey]);

  return (
    <SearchResultsInner
      key={riderKey}
      activeUserId={activeUserId}
      switchedUser={switchedUser}
    />
  );
}

function SearchResultsInner({
  activeUserId,
  switchedUser,
}: {
  activeUserId: string | null;
  switchedUser: boolean;
}) {
  const {
    state,
    distanceUnit,
    theme,
    activeLocation,
    getRouteStats,
    setManualLocation,
    clearManualLocation,
    requestGpsLocation,
  } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const signedIn = activeUserId !== null;

  // Restore persisted preferences synchronously for THIS rider only.
  const initialMountRef = useRef<{
    prefs: ReturnType<typeof resolveInitialExplorePrefs>;
    shouldPersistOnMount: boolean;
  } | null>(null);
  if (initialMountRef.current === null) {
    const incomingParams = switchedUser ? new URLSearchParams() : searchParams;
    const incomingHistoryState = switchedUser ? null : location.state;
    const isSyncedHistory = isExploreSyncedHistoryState(incomingHistoryState);
    const hasIncomingUrl = !isSyncedHistory && hasExplicitExploreUrlParams(incomingParams);
    initialMountRef.current = {
      prefs: resolveInitialExplorePrefs(
        incomingParams,
        loadExplorePrefs(activeUserId),
        { historyState: incomingHistoryState, activeUserId, distanceUnit },
      ),
      shouldPersistOnMount: hasIncomingUrl,
    };
  }
  const initialPrefs = initialMountRef.current.prefs;

  // On browser Back (POP) to Explore, read saved scroll, nested list scroll, sheet snap, and selected link.
  const pendingScrollRestoreRef = useRef<ExploreScrollSnapshot | null>(null);
  const scrollInitCheckedRef = useRef(false);
  if (!scrollInitCheckedRef.current) {
    scrollInitCheckedRef.current = true;
    if (navigationType === 'POP' && !switchedUser) {
      pendingScrollRestoreRef.current = loadExploreScrollSnapshot(activeUserId);
    }
  }

  const [query, setQuery] = useState(initialPrefs.query);
  const [debouncedQuery, setDebouncedQuery] = useState(initialPrefs.query);
  const [selectedTags, setSelectedTags] = useState<Set<RouteTag>>(() => new Set(initialPrefs.tags));
  const [maxFromUser, setMaxFromUser] = useState(initialPrefs.maxFromUser);
  const [maxRouteLength, setMaxRouteLength] = useState(initialPrefs.maxRouteLength);
  const [limitUnit, setLimitUnit] = useState<DistanceUnit>(distanceUnit);
  const maxFromKmRef = useRef<number | null>(toKmLimit(initialPrefs.maxFromUser, distanceUnit));
  const maxRouteLenKmRef = useRef<number | null>(toKmLimit(initialPrefs.maxRouteLength, distanceUnit));
  const [surface, setSurface] = useState<ExploreSurfaceFilter>(initialPrefs.surface);
  const [sortBy, setSortBy] = useState<ExploreSortOption>(initialPrefs.sortBy);
  const [hideCompleted, setHideCompleted] = useState(initialPrefs.hideCompleted);
  const [originPref, setOriginPref] = useState<ExploreOriginPref>(initialPrefs.origin);
  const [activeBounds, setActiveBounds] = useState<ExploreBounds | null>(initialPrefs.bounds ?? null);
  const [mapCenter, setMapCenter] = useState<LatLng | null>(initialPrefs.mapCenter ?? null);
  const [mapZoom, setMapZoom] = useState<number | null>(initialPrefs.mapZoom ?? null);
  const [viewMode, setViewMode] = useState<ExploreViewMode>(initialPrefs.viewMode ?? 'split');
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>(
    () => pendingScrollRestoreRef.current?.sheetSnap ?? 'half',
  );

  const [locationInput, setLocationInput] = useState('');
  const [locationMsg, setLocationMsg] = useState<string | null>(null);

  // Card <-> Map sync state
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [hoveredRouteId, setHoveredRouteId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ routeId: string; lat: number; lng: number; seq: number } | null>(null);
  const [previewFocusRequest, setPreviewFocusRequest] = useState<{ routeId: string; seq: number } | null>(null);
  const focusSeqRef = useRef(0);
  const previewFocusSeqRef = useRef(0);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Only persist when the user explicitly changes criteria or arrives with an explicit incoming query.
  const shouldPersistRef = useRef(initialMountRef.current.shouldPersistOnMount);
  const restoringOriginRef = useRef(false);
  const originLookupTokenRef = useRef(0);

  // Invalidate any in-flight origin lookup on unmount.
  useEffect(() => {
    return () => {
      originLookupTokenRef.current += 1;
    };
  }, []);

  // Paginated feed + compact map pins state
  const [items, setItems] = useState<ExploreRouteEntry[]>([]);
  const [pins, setPins] = useState<ExploreMapPin[]>([]);
  const [pinsTruncated, setPinsTruncated] = useState(false);
  const [querySource, setQuerySource] = useState<ExploreQuerySource | null>(null);
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [baseOffset, setBaseOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [loadEarlierError, setLoadEarlierError] = useState<string | null>(null);

  const requestGuardRef = useRef(createExploreRequestGuard());
  const sentinelRef = useRef<HTMLDivElement>(null);
  const listPaneRef = useRef<HTMLDivElement>(null);
  const navigationSnapshotLockedRef = useRef(false);
  const filterGenerationRef = useRef(0);
  const earlierTokenRef = useRef(0);
  const pendingPrependAnchorRef = useRef<{
    routeId: string;
    topOffset: number;
    mode: 'list' | 'window';
  } | null>(null);
  const loadingRef = useRef(loading);
  const loadingMoreRef = useRef(loadingMore);
  const loadingEarlierRef = useRef(loadingEarlier);
  const hasMoreRef = useRef(hasMore);
  const baseOffsetRef = useRef(baseOffset);
  const nextOffsetRef = useRef(nextOffset);
  const itemsRef = useRef(items);
  const itemsLengthRef = useRef(items.length);
  const selectedRouteIdRef = useRef(selectedRouteId);
  const sheetSnapRef = useRef<SheetSnap>(sheetSnap);
  loadingRef.current = loading;
  loadingMoreRef.current = loadingMore;
  loadingEarlierRef.current = loadingEarlier;
  hasMoreRef.current = hasMore;
  baseOffsetRef.current = baseOffset;
  nextOffsetRef.current = nextOffset;
  itemsRef.current = items;
  itemsLengthRef.current = items.length;
  selectedRouteIdRef.current = selectedRouteId;
  sheetSnapRef.current = sheetSnap;
  const hasEarlier = baseOffset > 0;

  // Apply persisted origin once on mount without overwriting an explicit manual origin with GPS/profile.
  useEffect(() => {
    if (restoringOriginRef.current) return;
    restoringOriginRef.current = true;
    if (originPref?.mode === 'manual') {
      const sameLabel = state.manualLocation?.label === originPref.label;
      const sameCoords =
        state.manualLocation &&
        Math.abs(state.manualLocation.coords.lat - originPref.coords.lat) < 1e-6 &&
        Math.abs(state.manualLocation.coords.lng - originPref.coords.lng) < 1e-6;
      if (!sameLabel || !sameCoords) {
        setManualLocation(originPref.label, originPref.coords, { silent: true });
      }
    } else if (switchedUser) {
      clearManualLocation({ silent: true });
      if (originPref?.mode === 'near_me') {
        void requestGpsLocation({ auto: true });
      }
    } else if (originPref?.mode === 'near_me' && !state.manualLocation) {
      void requestGpsLocation({ auto: true });
    }
  }, [originPref, switchedUser, state.manualLocation, setManualLocation, clearManualLocation, requestGpsLocation]);

  // Debounce keyword search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, EXPLORE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const sortedTags = useMemo(() => Array.from(selectedTags).sort(), [selectedTags]);
  const tagsKey = sortedTags.join(',');
  const boundsKey = activeBounds ? formatBoundsParam(activeBounds) : '';

  // A later clear or city change must not make an earlier GPS viewport shareable.
  // Weak keys mark only the current rider's view objects, without retaining coordinates.
  const [privateViews] = useState(() => new WeakSet<object>());
  const persisted = exploreMapForPersistence(activeLocation, mapCenter, activeBounds, privateViews);
  const { mapCenter: savedCenter, bounds: savedBounds } = persisted;

  const displayedMaxFromUser =
    limitUnit !== distanceUnit && maxFromKmRef.current !== null
      ? fromKmLimit(maxFromKmRef.current, distanceUnit, 2)
      : maxFromUser;
  const displayedMaxRouteLength =
    limitUnit !== distanceUnit && maxRouteLenKmRef.current !== null
      ? fromKmLimit(maxRouteLenKmRef.current, distanceUnit, 2)
      : maxRouteLength;

  // Preserve physical distance across unit switches without cumulative rounding drift or render lag.
  useLayoutEffect(() => {
    if (limitUnit === distanceUnit) return;
    if (maxFromKmRef.current !== null) {
      setMaxFromUser(fromKmLimit(maxFromKmRef.current, distanceUnit, 2));
    }
    if (maxRouteLenKmRef.current !== null) {
      setMaxRouteLength(fromKmLimit(maxRouteLenKmRef.current, distanceUnit, 2));
    }
    setLimitUnit(distanceUnit);
  }, [distanceUnit, limitUnit]);

  // Persist explicit criteria immediately for the active rider/guest (never stores exact GPS coords).
  useEffect(() => {
    if (mapCenter && !savedCenter) privateViews.add(mapCenter);
    if (activeBounds && !savedBounds) privateViews.add(activeBounds);
    if (!shouldPersistRef.current) {
      // Remove a previously saved GPS-adjacent view when a delayed fix arrives.
      // Never recreate preferences that Reset has just cleared.
      if (savedCenter === mapCenter && savedBounds === activeBounds) return;
      const previous = loadExplorePrefs(activeUserId);
      if (!previous || (!previous.mapCenter && !previous.bounds)) return;
    }
    saveExplorePrefs(activeUserId, {
      query,
      tags: sortedTags,
      surface,
      maxFromUser: displayedMaxFromUser,
      maxRouteLength: displayedMaxRouteLength,
      distanceUnit,
      sortBy,
      hideCompleted,
      origin: originPref,
      bounds: savedBounds,
      mapCenter: savedCenter,
      mapZoom,
      viewMode,
    });
  }, [
    activeUserId,
    query,
    tagsKey,
    surface,
    displayedMaxFromUser,
    displayedMaxRouteLength,
    distanceUnit,
    sortBy,
    hideCompleted,
    originPref,
    sortedTags,
    boundsKey,
    privateViews,
    savedBounds,
    savedCenter,
    activeBounds,
    mapCenter,
    mapZoom,
    viewMode,
  ]);

  // Sync URL query params with a user-scoped history marker so returning via Back
  // never lets an obsolete URL overwrite newer preferences or resurrect cleared filters.
  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set('q', query.trim());
    if (displayedMaxFromUser) next.set('radius', displayedMaxFromUser);
    if (displayedMaxRouteLength) next.set('maxLen', displayedMaxRouteLength);
    if (displayedMaxFromUser || displayedMaxRouteLength) next.set('unit', distanceUnit);
    if (surface !== 'all') next.set('surface', surface);
    if (sortBy !== 'distance') next.set('sort', sortBy);
    if (hideCompleted) next.set('hideDone', '1');
    if (savedBounds) next.set('bbox', formatBoundsParam(savedBounds));
    if (viewMode !== 'split') next.set('view', viewMode);
    sortedTags.forEach((tag) => next.append('tag', tag));
    const currentState = (location.state && typeof location.state === 'object'
      ? location.state
      : {}) as Record<string, unknown>;
    const alreadyMarked =
      currentState.exploreSynced === true && currentState.userId === activeUserId;
    if (next.toString() !== searchParams.toString() || !alreadyMarked) {
      setSearchParams(next, {
        replace: true,
        state: { exploreSynced: true, userId: activeUserId },
      });
    }
  }, [
    query,
    displayedMaxFromUser,
    displayedMaxRouteLength,
    distanceUnit,
    surface,
    sortBy,
    hideCompleted,
    sortedTags,
    savedBounds,
    viewMode,
    searchParams,
    setSearchParams,
    activeUserId,
    location.state,
  ]);

  // Synchronous effective origin: explicit persisted manual origin wins immediately on mount.
  const effectiveOrigin = useMemo(() => {
    if (originPref?.mode === 'manual') {
      return { label: originPref.label, coords: originPref.coords };
    }
    if (switchedUser && !originPref) {
      return null;
    }
    return activeLocation;
  }, [originPref, switchedUser, activeLocation]);

  const originLat = effectiveOrigin?.coords.lat ?? null;
  const originLng = effectiveOrigin?.coords.lng ?? null;
  const originCoords = useMemo(
    () => (originLat !== null && originLng !== null ? { lat: originLat, lng: originLng } : null),
    [originLat, originLng],
  );

  const activeFilters = useMemo<ExploreFilters>(
    () => ({
      query: debouncedQuery,
      tags: sortedTags,
      surface,
      maxFromUser: displayedMaxFromUser,
      maxRouteLength: displayedMaxRouteLength,
      sortBy,
      hideCompleted,
      distanceUnit,
      signedIn,
    }),
    [debouncedQuery, tagsKey, surface, displayedMaxFromUser, displayedMaxRouteLength, sortBy, hideCompleted, distanceUnit, signedIn],
  );

  const demoEntries = useMemo<ExploreRouteEntry[]>(() => {
    if (db) return [];
    return state.routes.map((route) => ({ route, stats: getRouteStats(route) }));
  }, [state.routes, getRouteStats]);

  const demoEntriesRef = useRef(demoEntries);
  demoEntriesRef.current = demoEntries;
  const demoCatalogKey = db ? 'live' : `${demoEntries.length}:${demoEntries.map((e) => e.route.id).join(',')}`;

  const filterFields = useMemo(
    () => ({
      q: debouncedQuery.trim(),
      tags: tagsKey,
      surface,
      maxFromUser: displayedMaxFromUser,
      maxRouteLength: displayedMaxRouteLength,
      sortBy,
      hideCompleted: Boolean(signedIn && hideCompleted),
      distanceUnit,
      originLat,
      originLng,
      bounds: boundsKey,
      userId: activeUserId,
    }),
    [
      debouncedQuery,
      tagsKey,
      surface,
      displayedMaxFromUser,
      displayedMaxRouteLength,
      sortBy,
      hideCompleted,
      signedIn,
      distanceUnit,
      originLat,
      originLng,
      boundsKey,
      activeUserId,
    ],
  );

  const filterKey = JSON.stringify(filterFields);
  const scrollKey = exploreScrollFilterKey(filterFields, persisted);
  const scrollKeyRef = useRef(scrollKey);
  scrollKeyRef.current = scrollKey;
  const filterKeyRef = useRef(filterKey);
  filterKeyRef.current = filterKey;
  const prevFilterKeyRef = useRef<string | null>(null);

  const loadPage = useCallback(
    async (offset: number, append: boolean, expectedGen: number) => {
      if (expectedGen !== filterGenerationRef.current) return;
      const token = requestGuardRef.current.next();
      if (append) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
        setLoadMoreError(null);
      } else {
        earlierTokenRef.current += 1;
        pendingPrependAnchorRef.current = null;
        loadingRef.current = true;
        loadingMoreRef.current = false;
        loadingEarlierRef.current = false;
        setLoading(true);
        setLoadingMore(false);
        setLoadingEarlier(false);
        setError(null);
        setLoadMoreError(null);
        setLoadEarlierError(null);
      }

      try {
        const pendingRestore = !append ? pendingScrollRestoreRef.current : null;
        const shouldRestoreCount =
          pendingRestore &&
          pendingRestore.filterKey === scrollKeyRef.current &&
          pendingRestore.loadedCount > EXPLORE_PAGE_SIZE
            ? pendingRestore.loadedCount
            : EXPLORE_PAGE_SIZE;

        const fetchSinglePage = (
          pageOffset: number,
          includePins: boolean,
          pageLimit = EXPLORE_PAGE_SIZE,
        ) =>
          db
            ? fetchExploreBoundedPage(db, {
                filters: activeFilters,
                origin: originCoords,
                bounds: activeBounds,
                offset: pageOffset,
                limit: pageLimit,
                includeMapPins: includePins,
                maxPins: EXPLORE_MAX_MAP_PINS,
              })
            : Promise.resolve(
                paginateExploreMemory(
                  demoEntriesRef.current,
                  activeFilters,
                  pageOffset,
                  pageLimit,
                  {
                    bounds: activeBounds,
                    includeMapPins: includePins,
                    maxPins: EXPLORE_MAX_MAP_PINS,
                  },
                ),
              );

        if (
          !append &&
          pendingRestore &&
          pendingRestore.filterKey === scrollKeyRef.current &&
          isDeepExploreSnapshot(pendingRestore)
        ) {
          const slice = await restoreDeepExploreSlice(
            pendingRestore.anchorOffset!,
            (pageOffset, includePins) => fetchSinglePage(pageOffset, includePins),
            (entry: ExploreRouteEntry) => entry.route.id,
            {
              pageSize: EXPLORE_PAGE_SIZE,
              shouldContinue: () =>
                requestGuardRef.current.isCurrent(token) && expectedGen === filterGenerationRef.current,
            },
          );
          if (slice.aborted || !requestGuardRef.current.isCurrent(token) || expectedGen !== filterGenerationRef.current) {
            return;
          }
          let pagePins: ExploreMapPin[];
          let pagePinsTruncated = false;
          if (slice.targetPage.pins) {
            pagePins = slice.targetPage.pins;
            pagePinsTruncated = Boolean(slice.targetPage.pinsTruncated);
          } else if (slice.targetPage.source === 'rpc_page') {
            pagePins = dedupeMapPins(
              dedupeMapPins(
                slice.prevPage ? slice.prevPage.items.map(entryToMapPin) : [],
                slice.targetPage.items.map(entryToMapPin),
              ),
              slice.nextPage ? slice.nextPage.items.map(entryToMapPin) : [],
            );
            pagePinsTruncated = Boolean(slice.hasMore || slice.baseOffset > 0);
          } else {
            pagePins = slice.items.map(entryToMapPin);
          }
          if (slice.fellBackToStart) {
            pendingScrollRestoreRef.current = null;
          }
          baseOffsetRef.current = slice.baseOffset;
          nextOffsetRef.current = slice.nextOffset;
          hasMoreRef.current = slice.hasMore;
          setBaseOffset(slice.baseOffset);
          setItems(slice.items);
          setPins(pagePins);
          setPinsTruncated(pagePinsTruncated);
          setQuerySource(slice.targetPage.source ?? null);
          setSourceNotice(slice.targetPage.notice ?? null);
          setTotal(slice.total);
          setNextOffset(slice.nextOffset);
          setHasMore(slice.hasMore);
          return;
        }

        if (!append) {
          baseOffsetRef.current = 0;
          setBaseOffset(0);
        }

        let collected: ExploreRouteEntry[] = [];
        let pagePins: ExploreMapPin[] | undefined;
        let pagePinsTruncated = false;
        let pageSource: ExploreQuerySource | null = null;
        let pageNotice: string | null = null;
        let pageTotal = 0;
        let pageHasMore = false;
        let cursor = offset;
        let isFirstCall = true;

        for (;;) {
          const result = await fetchSinglePage(cursor, !append && isFirstCall);
          if (!requestGuardRef.current.isCurrent(token) || expectedGen !== filterGenerationRef.current) {
            return;
          }
          if (isFirstCall && !append && result.pins) {
            pagePins = result.pins;
            pagePinsTruncated = Boolean(result.pinsTruncated);
          } else if (!append && result.source === 'rpc_page') {
            pagePins = dedupeMapPins(pagePins ?? [], result.items.map(entryToMapPin));
            pagePinsTruncated = Boolean(result.hasMore);
          }
          pageSource = result.source ?? pageSource;
          pageNotice = result.notice ?? pageNotice;
          collected = dedupeExploreEntries(collected, result.items);
          pageTotal = result.total;
          pageHasMore = result.hasMore;
          cursor += result.items.length;
          isFirstCall = false;

          if (
            append ||
            !pageHasMore ||
            result.items.length === 0 ||
            collected.length >= shouldRestoreCount
          ) {
            break;
          }
        }

        const updatedOffset = cursor;
        nextOffsetRef.current = updatedOffset;
        hasMoreRef.current = pageHasMore;
        setItems((prev) => (append ? dedupeExploreEntries(prev, collected) : collected));
        if (!append) {
          setPins(pagePins ?? collected.map(entryToMapPin));
          setPinsTruncated(pagePinsTruncated);
        } else if (pageSource === 'rpc_page') {
          // Legacy page RPC pins grow only with loaded pages.
          setPins((prev) => dedupeMapPins(prev, collected.map(entryToMapPin)));
        }
        setQuerySource(pageSource);
        setSourceNotice(pageNotice);
        setTotal(pageTotal);
        setNextOffset(updatedOffset);
        setHasMore(pageHasMore);
      } catch (e) {
        if (!requestGuardRef.current.isCurrent(token) || expectedGen !== filterGenerationRef.current) {
          return;
        }
        const msg = e instanceof Error ? e.message : 'Unable to load routes. Please try again.';
        if (append) {
          setLoadMoreError(msg);
        } else {
          baseOffsetRef.current = 0;
          nextOffsetRef.current = 0;
          hasMoreRef.current = false;
          setBaseOffset(0);
          setItems([]);
          setPins([]);
          setPinsTruncated(false);
          setTotal(0);
          setNextOffset(0);
          setHasMore(false);
          setError(msg);
        }
      } finally {
        if (requestGuardRef.current.isCurrent(token) && expectedGen === filterGenerationRef.current) {
          if (append) {
            loadingMoreRef.current = false;
            setLoadingMore(false);
          } else {
            loadingRef.current = false;
            setLoading(false);
          }
        }
      }
    },
    [activeFilters, originCoords, activeBounds],
  );

  // Reset and load first page whenever filters/sort/origin/bounds/unit/demo catalog change
  useEffect(() => {
    if (prevFilterKeyRef.current !== null && prevFilterKeyRef.current !== filterKey) {
      if (!pendingScrollRestoreRef.current) {
        setSelectedRouteId(null);
        setHoveredRouteId(null);
        setFocusRequest(null);
        setPreviewFocusRequest(null);
      }
    }
    prevFilterKeyRef.current = filterKey;
    filterGenerationRef.current += 1;
    const gen = filterGenerationRef.current;
    void loadPage(0, false, gen);
    return () => {
      requestGuardRef.current.invalidate();
    };
  }, [filterKey, demoCatalogKey, loadPage]);

  const persistCurrentScroll = useCallback(
    (overrides?: {
      selectedRouteId?: string | null;
      selectedLinkIndex?: number | null;
      anchorOffset?: number;
      cardViewportY?: number;
      cardListOffset?: number;
      lock?: boolean;
    }) => {
      if (navigationSnapshotLockedRef.current && !overrides?.lock) return;
      if (pendingScrollRestoreRef.current || loadingRef.current || itemsLengthRef.current === 0) return;
      const routeId =
        overrides && 'selectedRouteId' in overrides
          ? overrides.selectedRouteId
          : selectedRouteIdRef.current;
      const listScrollTop = Math.max(0, listPaneRef.current?.scrollTop ?? 0);
      const snapshot: ExploreScrollSnapshot = {
        filterKey: scrollKeyRef.current,
        scrollY: Math.max(0, window.scrollY || 0),
        loadedCount: Math.max(EXPLORE_PAGE_SIZE, baseOffsetRef.current + itemsLengthRef.current),
        sheetSnap: sheetSnapRef.current,
      };
      if (listScrollTop > 0) {
        snapshot.listScrollTop = listScrollTop;
      }
      if (routeId) {
        snapshot.selectedRouteId = routeId;
      }
      if (
        overrides &&
        typeof overrides.selectedLinkIndex === 'number' &&
        Number.isInteger(overrides.selectedLinkIndex) &&
        overrides.selectedLinkIndex >= 0
      ) {
        snapshot.selectedLinkIndex = overrides.selectedLinkIndex;
      }
      const deepAnchor =
        overrides && 'anchorOffset' in overrides
          ? overrides.anchorOffset
          : baseOffsetRef.current >= MAX_RESTORED_EXPLORE_ITEMS
            ? alignExplorePageOffset(baseOffsetRef.current, EXPLORE_PAGE_SIZE)
            : undefined;
      if (deepAnchor !== undefined && deepAnchor >= MAX_RESTORED_EXPLORE_ITEMS) {
        snapshot.anchorOffset = deepAnchor;
        if (overrides && typeof overrides.cardViewportY === 'number') {
          snapshot.cardViewportY = overrides.cardViewportY;
        }
        if (overrides && typeof overrides.cardListOffset === 'number') {
          snapshot.cardListOffset = overrides.cardListOffset;
        }
      }
      if (overrides?.lock) {
        navigationSnapshotLockedRef.current = true;
      }
      saveExploreScrollSnapshot(activeUserId, snapshot);
    },
    [activeUserId],
  );

  // Capture exact window + nested list scroll immediately on card link click BEFORE DOM removal.
  const handleCardClickCapture = useCallback(
    (routeId: string, e: React.MouseEvent<HTMLDivElement>) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || !e.currentTarget.contains(anchor)) return;
      const href = anchor.getAttribute('href') ?? '';
      if (!href.startsWith('/routes/')) return;
      const anchors = Array.from(e.currentTarget.querySelectorAll<HTMLAnchorElement>('a[href]'));
      const linkIndex = anchors.indexOf(anchor);
      const localIndex = itemsRef.current.findIndex((entry) => entry.route.id === routeId);
      const absoluteIndex = localIndex >= 0 ? baseOffsetRef.current + localIndex : -1;
      const isDeepClick = absoluteIndex >= MAX_RESTORED_EXPLORE_ITEMS;
      const cardRect = isDeepClick ? e.currentTarget.getBoundingClientRect() : null;
      const listEl = listPaneRef.current;
      const cardListOffset =
        isDeepClick && cardRect && listEl && isListPaneScrollable(listEl)
          ? Math.round(cardRect.top - listEl.getBoundingClientRect().top)
          : undefined;
      persistCurrentScroll({
        selectedRouteId: routeId,
        selectedLinkIndex: linkIndex >= 0 ? linkIndex : null,
        anchorOffset: isDeepClick ? alignExplorePageOffset(absoluteIndex, EXPLORE_PAGE_SIZE) : undefined,
        cardViewportY: isDeepClick && cardRect ? Math.round(cardRect.top) : undefined,
        cardListOffset,
        lock: true,
      });
    },
    [persistCurrentScroll],
  );

  // Capture exact window + nested list scroll immediately on map preview link click BEFORE DOM removal.
  const handlePreviewLinkClick = useCallback(
    (pin: ExploreMapPin) => {
      const index = itemsRef.current.findIndex((entry) => entry.route.id === pin.id);
      const position = baseOffsetRef.current + Math.max(0, index);
      persistCurrentScroll({
        selectedRouteId: pin.id,
        selectedLinkIndex: null,
        anchorOffset:
          position >= MAX_RESTORED_EXPLORE_ITEMS
            ? alignExplorePageOffset(position, EXPLORE_PAGE_SIZE)
            : undefined,
        lock: true,
      });
    },
    [persistCurrentScroll],
  );

  // Apply pending window + nested list scroll and focus same link (without moving) once items render.
  useEffect(() => {
    const pending = pendingScrollRestoreRef.current;
    if (!pending || loading) return;
    if (pending.filterKey !== scrollKey) {
      pendingScrollRestoreRef.current = null;
      return;
    }
    const targetWindowY = pending.scrollY;
    const targetListTop = pending.listScrollTop ?? 0;
    const targetRouteId = pending.selectedRouteId ?? null;
    const targetLinkIndex = pending.selectedLinkIndex ?? null;
    const isDeep = isDeepExploreSnapshot(pending);
    const targetCardViewportY = pending.cardViewportY;
    const targetCardListOffset = pending.cardListOffset;

    if (targetRouteId) {
      setSelectedRouteId(targetRouteId);
    }
    pendingScrollRestoreRef.current = null;
    if (targetWindowY <= 0 && targetListTop <= 0 && !targetRouteId) return;

    const applyRestore = () => {
      if (targetWindowY > 0) {
        window.scrollTo?.({ top: targetWindowY, behavior: 'instant' });
      }
      const listEl = listPaneRef.current;
      if (isDeep && targetRouteId) {
        const cardEl = cardRefs.current.get(targetRouteId);
        if (cardEl) {
          if (listEl && isListPaneScrollable(listEl) && targetCardListOffset !== undefined) {
            const currentTop = cardEl.getBoundingClientRect().top - listEl.getBoundingClientRect().top;
            const delta = currentTop - targetCardListOffset;
            if (Math.abs(delta) > 0.5) {
              listEl.scrollTop = Math.max(0, listEl.scrollTop + delta);
            }
            // A range such as 381–440 can wrap the mobile header onto another line.
            if (targetCardViewportY !== undefined) {
              window.scrollBy({ top: cardEl.getBoundingClientRect().top - targetCardViewportY, behavior: 'instant' });
            }
            return;
          }
          if (targetCardViewportY !== undefined) {
            const delta = cardEl.getBoundingClientRect().top - targetCardViewportY;
            if (Math.abs(delta) > 0.5) {
              window.scrollTo?.({ top: Math.max(0, (window.scrollY || 0) + delta), behavior: 'instant' });
            }
            return;
          }
        }
      }
      if (listEl && targetListTop > 0) {
        listEl.scrollTo?.({ top: targetListTop, behavior: 'instant' });
        if (Math.abs(listEl.scrollTop - targetListTop) > 1) {
          listEl.scrollTop = targetListTop;
        }
      }
    };

    const focusTargetLink = () => {
      if (!targetRouteId) return;
      if (viewMode === 'map' || (viewMode === 'split' && targetLinkIndex == null)) {
        previewFocusSeqRef.current += 1;
        setPreviewFocusRequest({ routeId: targetRouteId, seq: previewFocusSeqRef.current });
        return;
      }
      const cardEl = cardRefs.current.get(targetRouteId);
      if (!cardEl) return;
      const anchors = cardEl.querySelectorAll<HTMLAnchorElement>('a[href]');
      const targetAnchor =
        targetLinkIndex !== null && targetLinkIndex >= 0 && targetLinkIndex < anchors.length
          ? anchors[targetLinkIndex]
          : anchors[0];
      if (targetAnchor && typeof targetAnchor.focus === 'function') {
        targetAnchor.focus({ preventScroll: true });
      }
    };

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      applyRestore();
      raf2 = window.requestAnimationFrame(() => {
        applyRestore();
        focusTargetLink();
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [loading, items.length, scrollKey]);

  // Continuously save window + nested list scroll while browsing.
  // Never overwrite on unmount cleanup, which runs passively after DOM removal when scroll is clamped.
  useEffect(() => {
    let rafId: number | null = null;
    const listEl = listPaneRef.current;
    const onScroll = () => {
      if (navigationSnapshotLockedRef.current || rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        persistCurrentScroll();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    listEl?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      listEl?.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [persistCurrentScroll, viewMode]);

  const handleLoadMore = useCallback(() => {
    if (loadingRef.current || loadingMoreRef.current || !hasMoreRef.current) return;
    void loadPage(nextOffsetRef.current, true, filterGenerationRef.current);
  }, [loadPage]);

  const handleLoadEarlier = useCallback(async () => {
    if (loadingRef.current || loadingEarlierRef.current || baseOffsetRef.current <= 0) return;
    const currentBase = baseOffsetRef.current;
    const fetchOffset = Math.max(0, currentBase - EXPLORE_PAGE_SIZE);
    const fetchLimit = currentBase - fetchOffset;
    if (fetchLimit <= 0) return;

    const capturedGen = filterGenerationRef.current;
    const earlierToken = ++earlierTokenRef.current;
    loadingEarlierRef.current = true;
    setLoadingEarlier(true);
    setLoadEarlierError(null);

    try {
      const result = db
        ? await fetchExploreBoundedPage(db, {
            filters: activeFilters,
            origin: originCoords,
            bounds: activeBounds,
            offset: fetchOffset,
            limit: fetchLimit,
            includeMapPins: false,
            maxPins: EXPLORE_MAX_MAP_PINS,
          })
        : paginateExploreMemory(
            demoEntriesRef.current,
            activeFilters,
            fetchOffset,
            fetchLimit,
            {
              bounds: activeBounds,
              includeMapPins: false,
              maxPins: EXPLORE_MAX_MAP_PINS,
            },
          );

      if (capturedGen !== filterGenerationRef.current || earlierToken !== earlierTokenRef.current) {
        return;
      }

      // Capture the first visible card position right before prepending so the viewport stays anchored.
      const listEl = listPaneRef.current;
      const inListPane = isListPaneScrollable(listEl);
      const containerTop = inListPane && listEl ? listEl.getBoundingClientRect().top : 0;
      let anchorRouteId: string | null = null;
      let anchorTopOffset = 0;
      for (const entry of itemsRef.current) {
        const el = cardRefs.current.get(entry.route.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.bottom > containerTop + 1) {
          anchorRouteId = entry.route.id;
          anchorTopOffset = rect.top - containerTop;
          break;
        }
      }
      if (!anchorRouteId && itemsRef.current.length > 0) {
        const fallbackId = itemsRef.current[0].route.id;
        const fallbackEl = cardRefs.current.get(fallbackId);
        if (fallbackEl) {
          anchorRouteId = fallbackId;
          anchorTopOffset = fallbackEl.getBoundingClientRect().top - containerTop;
        }
      }
      if (anchorRouteId) {
        pendingPrependAnchorRef.current = {
          routeId: anchorRouteId,
          topOffset: anchorTopOffset,
          mode: inListPane ? 'list' : 'window',
        };
      }

      baseOffsetRef.current = fetchOffset;
      setBaseOffset(fetchOffset);
      setItems((prev) => prependUniqueExploreItems(prev, result.items, (entry) => entry.route.id));
      if (result.source === 'rpc_page') {
        setPins((prev) => dedupeMapPins(result.items.map(entryToMapPin), prev));
      }
      setTotal(result.total);
    } catch (e) {
      if (capturedGen !== filterGenerationRef.current || earlierToken !== earlierTokenRef.current) {
        return;
      }
      const msg = e instanceof Error ? e.message : 'Unable to load earlier routes. Please try again.';
      setLoadEarlierError(msg);
    } finally {
      if (capturedGen === filterGenerationRef.current && earlierToken === earlierTokenRef.current) {
        loadingEarlierRef.current = false;
        setLoadingEarlier(false);
      }
    }
  }, [activeFilters, originCoords, activeBounds]);

  // Restore scroll anchor synchronously before paint after prepending earlier rows.
  useLayoutEffect(() => {
    const anchor = pendingPrependAnchorRef.current;
    if (!anchor) return;
    pendingPrependAnchorRef.current = null;
    const el = cardRefs.current.get(anchor.routeId);
    if (!el) return;
    if (anchor.mode === 'list') {
      const listEl = listPaneRef.current;
      if (!listEl) return;
      const nextTop = el.getBoundingClientRect().top - listEl.getBoundingClientRect().top;
      const delta = nextTop - anchor.topOffset;
      if (Math.abs(delta) > 0.5) {
        listEl.scrollTop = Math.max(0, listEl.scrollTop + delta);
      }
      return;
    }
    const delta = el.getBoundingClientRect().top - anchor.topOffset;
    if (Math.abs(delta) > 0.5) {
      window.scrollTo?.({ top: Math.max(0, (window.scrollY || 0) + delta), behavior: 'instant' });
    }
  }, [baseOffset, items.length]);

  // Infinite scroll near bottom (stops on error, end, or active request; guards against stale callbacks)
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loading || loadingMore || error || loadMoreError) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const capturedFilterKey = filterKey;
    const capturedGen = filterGenerationRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          capturedFilterKey !== filterKeyRef.current ||
          capturedGen !== filterGenerationRef.current ||
          loadingRef.current ||
          loadingMoreRef.current ||
          !hasMoreRef.current
        ) {
          observer.disconnect();
          return;
        }
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void loadPage(nextOffsetRef.current, true, capturedGen);
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [filterKey, hasMore, loading, loadingMore, error, loadMoreError, loadPage]);

  const mapPins = useMemo(() => {
    if (!selectedRouteId || pins.some((p) => p.id === selectedRouteId)) return pins;
    const matchingEntry = items.find((entry) => entry.route.id === selectedRouteId);
    if (!matchingEntry) return pins;
    const derivedPin = entryToMapPin(matchingEntry);
    if (pins.length >= EXPLORE_MAX_MAP_PINS) {
      return [...pins.slice(0, EXPLORE_MAX_MAP_PINS - 1), derivedPin];
    }
    return [...pins, derivedPin];
  }, [pins, items, selectedRouteId]);

  const handleSelectPin = useCallback((pin: ExploreMapPin | null) => {
    setPreviewFocusRequest(null);
    if (!pin) {
      setSelectedRouteId(null);
      return;
    }
    setSelectedRouteId(pin.id);
    const cardEl = cardRefs.current.get(pin.id);
    const shouldOpenSheet =
      viewMode === 'split' && sheetSnapRef.current === 'collapsed' && Boolean(cardEl);
    if (shouldOpenSheet) {
      setSheetSnap('half');
    }
    const scrollToCard = () => {
      const targetEl = cardRefs.current.get(pin.id);
      if (targetEl && viewMode !== 'map') {
        targetEl.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'nearest',
        });
      }
    };
    if (shouldOpenSheet) {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(scrollToCard);
      });
    } else {
      scrollToCard();
    }
  }, [viewMode]);

  const handleLocateCard = useCallback((entry: ExploreRouteEntry) => {
    const { route } = entry;
    shouldPersistRef.current = true;
    setPreviewFocusRequest(null);
    setSelectedRouteId(route.id);
    focusSeqRef.current += 1;
    setFocusRequest({
      routeId: route.id,
      lat: route.startPoint.lat,
      lng: route.startPoint.lng,
      seq: focusSeqRef.current,
    });
    if (viewMode === 'list') {
      setViewMode('split');
    }
    setSheetSnap('half');
  }, [viewMode]);

  const handleSearchArea = useCallback((bounds: ExploreBounds) => {
    shouldPersistRef.current = true;
    setActiveBounds(bounds);
  }, []);

  const handleClearArea = useCallback(() => {
    shouldPersistRef.current = true;
    setActiveBounds(null);
  }, []);

  const handleViewportChange = useCallback((viewport: ExploreMapViewport) => {
    if (!viewport.userMoved) return;
    shouldPersistRef.current = true;
    setMapCenter(viewport.center);
    setMapZoom(viewport.zoom);
  }, []);

  const handleSheetKeyDown = (e: React.KeyboardEvent) => {
    const idx = SHEET_ORDER.indexOf(sheetSnap);
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSheetSnap(SHEET_ORDER[Math.min(SHEET_ORDER.length - 1, idx + 1)]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSheetSnap(SHEET_ORDER[Math.max(0, idx - 1)]);
    }
  };

  const toggleTag = (tag: RouteTag) => {
    shouldPersistRef.current = true;
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  const resetFilters = () => {
    originLookupTokenRef.current += 1;
    earlierTokenRef.current += 1;
    pendingPrependAnchorRef.current = null;
    baseOffsetRef.current = 0;
    loadingEarlierRef.current = false;
    shouldPersistRef.current = false;
    pendingScrollRestoreRef.current = null;
    navigationSnapshotLockedRef.current = false;
    setBaseOffset(0);
    setLoadingEarlier(false);
    setLoadEarlierError(null);
    setQuery('');
    setDebouncedQuery('');
    setSelectedTags(new Set());
    maxFromKmRef.current = null;
    maxRouteLenKmRef.current = null;
    setLimitUnit(distanceUnit);
    setMaxFromUser('');
    setMaxRouteLength('');
    setSurface('all');
    setSortBy('distance');
    setHideCompleted(false);
    setOriginPref(null);
    setActiveBounds(null);
    setSelectedRouteId(null);
    setHoveredRouteId(null);
    setFocusRequest(null);
    setPreviewFocusRequest(null);
    setLocationInput('');
    setLocationMsg(null);
    clearManualLocation({ silent: true });
    clearExplorePrefs(activeUserId);
    clearExploreScrollSnapshot(activeUserId);
  };

  const handleSetLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = ++originLookupTokenRef.current;
    const match = await lookupAddressOnline(locationInput);
    if (token !== originLookupTokenRef.current) return;
    if (!match) {
      setLocationMsg('Enter an exact Arizona city, ZIP code (e.g. 85383, 86301), street address, or lat,lng.');
      return;
    }
    shouldPersistRef.current = true;
    setManualLocation(match.label, match.coords);
    setOriginPref({ mode: 'manual', label: match.label, coords: match.coords });
    setLocationMsg(null);
    setLocationInput('');
  };

  const handleResetOrigin = () => {
    originLookupTokenRef.current += 1;
    shouldPersistRef.current = true;
    clearManualLocation();
    setOriginPref(null);
    setLocationMsg(null);
  };

  const handleNearMe = async () => {
    const token = ++originLookupTokenRef.current;
    const res = await requestGpsLocation();
    if (token !== originLookupTokenRef.current) return;
    if (!res.ok) {
      setLocationMsg(res.message);
      return;
    }
    // Store only Near me mode — never persist exact GPS coordinates.
    shouldPersistRef.current = true;
    setOriginPref({ mode: 'near_me' });
    setLocationMsg(null);
  };

  const hasFilters =
    Boolean(query) ||
    selectedTags.size > 0 ||
    Boolean(maxFromUser) ||
    Boolean(maxRouteLength) ||
    surface !== 'all' ||
    sortBy !== 'distance' ||
    hideCompleted ||
    originPref !== null ||
    Boolean(activeBounds) ||
    Boolean(state.manualLocation);

  const cycleSheetSnap = () => {
    const idx = SHEET_ORDER.indexOf(sheetSnap);
    setSheetSnap(SHEET_ORDER[(idx + 1) % SHEET_ORDER.length]);
  };

  return (
    <div className="container explore-page">
      <div className="explore-header">
        <div>
          <h1 className="section-title">Explore Routes</h1>
          <p className="explore-header-meta" aria-live="polite">
            {loading && items.length === 0 ? (
              'Loading routes…'
            ) : (
              <>
                Showing{' '}
                {baseOffset > 0 ? (
                  <>
                    <strong className="tabular">{baseOffset + 1}</strong>–
                    <strong className="tabular">{baseOffset + items.length}</strong>
                  </>
                ) : (
                  <strong className="tabular">{items.length}</strong>
                )}{' '}
                of <strong className="tabular">{total}</strong> routes
                {effectiveOrigin && ` · Origin: ${effectiveOrigin.label}`}
                {activeBounds && (
                  <>
                    {' '}
                    <span className="explore-active-area-pill">
                      Map area filter
                      <button
                        type="button"
                        onClick={handleClearArea}
                        aria-label="Clear map area filter"
                        style={{ background: 'transparent', border: 'none', padding: 0, display: 'inline-grid', color: 'inherit' }}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </span>
                  </>
                )}
              </>
            )}
          </p>
        </div>

        <div className="explore-header-actions">
          <div className="explore-view-toggle" role="group" aria-label="Explore view mode">
            <button
              type="button"
              className={`explore-view-btn explore-view-btn-split${viewMode === 'split' ? ' active' : ''}`}
              aria-pressed={viewMode === 'split'}
              onClick={() => {
                shouldPersistRef.current = true;
                setViewMode('split');
              }}
            >
              <Columns2 size={14} aria-hidden="true" />
              Split
            </button>
            <button
              type="button"
              className={`explore-view-btn${viewMode === 'list' ? ' active' : ''}`}
              aria-pressed={viewMode === 'list'}
              onClick={() => {
                shouldPersistRef.current = true;
                setViewMode('list');
              }}
            >
              <List size={14} aria-hidden="true" />
              List
            </button>
            <button
              type="button"
              className={`explore-view-btn${viewMode === 'map' ? ' active' : ''}`}
              aria-pressed={viewMode === 'map'}
              onClick={() => {
                shouldPersistRef.current = true;
                setViewMode('map');
              }}
            >
              <MapIcon size={14} aria-hidden="true" />
              Map
            </button>
          </div>

          {hasFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
              <X size={14} aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      <div className="panel explore-filter-panel">
        <div className="explore-filter-grid">
          <div className="field">
            <label htmlFor="search-q">Keyword</label>
            <div className="input-icon-wrap">
              <Search size={15} aria-hidden="true" />
              <input
                id="search-q"
                type="search"
                className="input"
                value={query}
                onChange={(e) => {
                  shouldPersistRef.current = true;
                  setQuery(e.target.value);
                }}
                placeholder="Route name, region, keyword..."
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="search-sort">Sort by</label>
            <select
              id="search-sort"
              className="select"
              value={sortBy}
              onChange={(e) => {
                shouldPersistRef.current = true;
                setSortBy(e.target.value as ExploreSortOption);
              }}
            >
              <option value="distance">Distance from origin</option>
              <option value="routeDistance">Route length (shortest first)</option>
              <option value="popularity">Highest rated</option>
              <option value="newest">Newest added</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="search-surface">Surface</label>
            <select
              id="search-surface"
              className="select"
              value={surface}
              onChange={(e) => {
                shouldPersistRef.current = true;
                setSurface(e.target.value as ExploreSurfaceFilter);
              }}
            >
              <option value="all">All surfaces</option>
              <option value="paved">Paved</option>
              <option value="mixed">Mixed (pavement + dirt)</option>
              <option value="gravel">Gravel / backcountry</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="search-radius">Max distance from you ({distanceUnit})</label>
            <input
              id="search-radius"
              type="number"
              min="1"
              className="input"
              value={displayedMaxFromUser}
              onChange={(e) => {
                const nextVal = e.target.value;
                shouldPersistRef.current = true;
                maxFromKmRef.current = toKmLimit(nextVal, distanceUnit);
                setLimitUnit(distanceUnit);
                setMaxFromUser(nextVal);
              }}
              placeholder={distanceUnit === 'mi' ? 'e.g. 80' : 'e.g. 130'}
            />
          </div>

          <div className="field">
            <label htmlFor="search-maxlen">Max route length ({distanceUnit})</label>
            <input
              id="search-maxlen"
              type="number"
              min="1"
              className="input"
              value={displayedMaxRouteLength}
              onChange={(e) => {
                const nextVal = e.target.value;
                shouldPersistRef.current = true;
                maxRouteLenKmRef.current = toKmLimit(nextVal, distanceUnit);
                setLimitUnit(distanceUnit);
                setMaxRouteLength(nextVal);
              }}
              placeholder={distanceUnit === 'mi' ? 'e.g. 40' : 'e.g. 65'}
            />
          </div>
        </div>

        <form onSubmit={handleSetLocation} className="explore-origin-row">
          <div className="input-icon-wrap" style={{ flex: '1 1 240px', maxWidth: 380 }}>
            <MapPin size={15} aria-hidden="true" />
            <input
              type="text"
              className="input"
              value={locationInput}
              onChange={(e) => {
                originLookupTokenRef.current += 1;
                setLocationInput(e.target.value);
                setLocationMsg(null);
              }}
              placeholder="Set origin: city, ZIP, or lat,lng"
              aria-label="Set origin city, ZIP, or coordinates"
            />
          </div>
          <button type="submit" className="btn btn-secondary btn-sm">
            Apply origin
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleNearMe()}
          >
            <LocateFixed size={14} aria-hidden="true" />
            Near me
          </button>
          {(state.manualLocation || originPref !== null) && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleResetOrigin}>
              Reset origin
            </button>
          )}
          {signedIn && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', marginLeft: 'auto', fontSize: '0.85rem', color: 'var(--ink-muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={hideCompleted}
                onChange={(e) => {
                  shouldPersistRef.current = true;
                  setHideCompleted(e.target.checked);
                }}
              />
              Hide ridden routes
            </label>
          )}
        </form>

        {locationMsg && (
          <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--course)' }}>
            {locationMsg}
          </p>
        )}

        <div>
          <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--ink-muted)', marginBottom: '0.45rem' }}>
            Filter by terrain &amp; riding tags (match all selected)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {ALL_TAGS.map((tag) => {
              const active = selectedTags.has(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  className={`tag-chip${active ? ' active' : ''}`}
                  aria-pressed={active}
                  onClick={() => toggleTag(tag)}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {sourceNotice && querySource && querySource !== 'rpc_bounds' && querySource !== 'memory' && (
        <div className="explore-notice-bar" role="status">
          <span>{sourceNotice}</span>
        </div>
      )}

      <div className={`explore-workspace mode-${viewMode}`}>
        {viewMode !== 'list' && (
          <div className="explore-map-pane">
            <ExploreMap
              pins={mapPins}
              pinsTruncated={pinsTruncated}
              totalMatching={total}
              selectedRouteId={selectedRouteId}
              hoveredRouteId={hoveredRouteId}
              userLocation={originCoords}
              activeBounds={activeBounds}
              initialCenter={mapCenter}
              initialZoom={mapZoom}
              focusRequest={focusRequest}
              previewFocusRequest={previewFocusRequest}
              distanceUnit={distanceUnit}
              theme={theme}
              loading={loading}
              onSelectPin={handleSelectPin}
              onHoverPin={setHoveredRouteId}
              onPreviewLinkClick={handlePreviewLinkClick}
              onSearchArea={handleSearchArea}
              onClearArea={handleClearArea}
              onViewportChange={handleViewportChange}
            />
          </div>
        )}

        {viewMode !== 'map' && (
          <div ref={listPaneRef} className={`explore-list-pane sheet-${sheetSnap}`}>
            {viewMode === 'split' && (
              <div className="explore-mobile-sheet-host">
                <button
                  type="button"
                  className="explore-sheet-handle-btn"
                  onClick={cycleSheetSnap}
                  onKeyDown={handleSheetKeyDown}
                  aria-expanded={sheetSnap !== 'collapsed'}
                  aria-label={`Route list sheet, currently ${sheetSnap}. Press Enter to cycle or Up and Down arrows to resize.`}
                >
                  <span className="explore-sheet-pill" aria-hidden="true" />
                  <span className="tabular">{total} routes</span>
                </button>
                <div className="explore-sheet-controls" role="group" aria-label="Sheet size">
                  <button
                    type="button"
                    className={`explore-sheet-snap-btn${sheetSnap === 'collapsed' ? ' active' : ''}`}
                    aria-pressed={sheetSnap === 'collapsed'}
                    onClick={() => setSheetSnap('collapsed')}
                  >
                    Map
                  </button>
                  <button
                    type="button"
                    className={`explore-sheet-snap-btn${sheetSnap === 'half' ? ' active' : ''}`}
                    aria-pressed={sheetSnap === 'half'}
                    onClick={() => setSheetSnap('half')}
                  >
                    Half
                  </button>
                  <button
                    type="button"
                    className={`explore-sheet-snap-btn${sheetSnap === 'expanded' ? ' active' : ''}`}
                    aria-pressed={sheetSnap === 'expanded'}
                    onClick={() => setSheetSnap('expanded')}
                  >
                    List
                  </button>
                </div>
              </div>
            )}

            <div className="explore-list-inner">
              {error ? (
                <div className="panel" role="alert" style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
                  <p style={{ margin: '0 0 1rem', color: 'var(--ink-muted)' }}>
                    Could not load routes. {error}
                  </p>
                  <button type="button" className="btn btn-primary" onClick={() => void loadPage(0, false, filterGenerationRef.current)}>
                    Retry
                  </button>
                </div>
              ) : loading && items.length === 0 ? (
                <div className="panel" role="status" aria-live="polite" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--ink-muted)' }}>
                  Loading routes…
                </div>
              ) : items.length > 0 ? (
                <>
                  {hasEarlier && (
                    <div className="explore-pagination-wrap" style={{ marginBottom: '1rem' }}>
                      {loadEarlierError && (
                        <div role="alert" style={{ textAlign: 'center', color: 'var(--course)', fontSize: '0.9rem' }}>
                          Could not load earlier routes. {loadEarlierError}
                        </div>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void handleLoadEarlier()}
                        disabled={loadingEarlier}
                        aria-busy={loadingEarlier}
                      >
                        {loadingEarlier
                          ? 'Loading earlier routes…'
                          : loadEarlierError
                            ? 'Retry loading earlier routes'
                            : 'Show earlier routes'}
                      </button>
                    </div>
                  )}

                  <div className="explore-cards-grid" aria-busy={loading || loadingMore || loadingEarlier}>
                    {items.map(({ route, stats }) => {
                      const isSelected = route.id === selectedRouteId;
                      const isHighlighted = route.id === hoveredRouteId;
                      return (
                        <div
                          key={route.id}
                          ref={(el) => {
                            if (el) cardRefs.current.set(route.id, el);
                            else cardRefs.current.delete(route.id);
                          }}
                          className={`explore-card-slot${isHighlighted ? ' is-highlighted' : ''}${isSelected ? ' is-selected' : ''}`}
                          onClickCapture={(e) => handleCardClickCapture(route.id, e)}
                          onMouseEnter={() => setHoveredRouteId(route.id)}
                          onMouseLeave={() => setHoveredRouteId((prev) => (prev === route.id ? null : prev))}
                          onFocus={() => setHoveredRouteId(route.id)}
                          onBlur={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                              setHoveredRouteId((prev) => (prev === route.id ? null : prev));
                            }
                          }}
                        >
                          <button
                            type="button"
                            className="explore-card-locate-btn"
                            onClick={() => handleLocateCard({ route, stats })}
                            aria-label={`Show ${route.title} on map`}
                          >
                            <MapPin size={12} aria-hidden="true" />
                            Map
                          </button>
                          <RouteCard route={route} statsOverride={stats} />
                        </div>
                      );
                    })}
                  </div>

                  <div
                    key={filterKey}
                    ref={sentinelRef}
                    aria-hidden="true"
                    style={{ height: 1, marginTop: '1.25rem' }}
                  />

                  <div className="explore-pagination-wrap">
                    {loadMoreError && (
                      <div role="alert" style={{ textAlign: 'center', color: 'var(--course)', fontSize: '0.9rem' }}>
                        Could not load more routes. {loadMoreError}
                      </div>
                    )}

                    {hasMore ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={handleLoadMore}
                        disabled={loadingMore}
                        aria-busy={loadingMore}
                      >
                        {loadingMore
                          ? 'Loading more routes…'
                          : loadMoreError
                            ? 'Retry loading more'
                            : 'Load more routes'}
                      </button>
                    ) : (
                      <p
                        role="status"
                        style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-dim)' }}
                      >
                        You&apos;ve reached the end — showing all <strong className="tabular">{items.length}</strong> routes.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div className="panel" style={{ textAlign: 'center', padding: '3rem 1rem' }}>
                  <p style={{ margin: '0 0 1rem', color: 'var(--ink-muted)' }}>
                    No routes match your current filters{activeBounds ? ' in this map area' : ''}.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'center' }}>
                    {activeBounds && (
                      <button type="button" className="btn btn-secondary" onClick={handleClearArea}>
                        Clear map area
                      </button>
                    )}
                    <button type="button" className="btn btn-primary" onClick={resetFilters}>
                      Reset filters
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
