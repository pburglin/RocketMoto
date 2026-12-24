import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteCard } from '../components/RouteCard';
import { db } from '../lib/backend';
import {
  createExploreRequestGuard,
  dedupeExploreEntries,
  EXPLORE_DEBOUNCE_MS,
  EXPLORE_PAGE_SIZE,
  fetchExplorePage,
  paginateExploreMemory,
  type ExploreFilters,
  type ExploreRouteEntry,
  type ExploreSortOption,
  type ExploreSurfaceFilter,
} from '../lib/explore';
import {
  clearExplorePrefs,
  EXPLORE_ALLOWED_TAGS,
  hasExplicitExploreUrlParams,
  isExploreSyncedHistoryState,
  loadExplorePrefs,
  resolveInitialExplorePrefs,
  saveExplorePrefs,
  type ExploreOriginPref,
} from '../lib/explorePreferences';
import {
  clearExploreScrollSnapshot,
  loadExploreScrollSnapshot,
  saveExploreScrollSnapshot,
  type ExploreScrollSnapshot,
} from '../lib/exploreScroll';
import { lookupAddressOnline } from '../lib/geo';
import type { RouteTag } from '../types';

const ALL_TAGS: readonly RouteTag[] = EXPLORE_ALLOWED_TAGS;

/**
 * Outer wrapper keys the inner Explore view by active rider ID (or 'guest').
 * Switching users physically unmounts the previous rider's state so old criteria,
 * URL state, or in-flight origin lookups can never leak into the new user's key.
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
        { historyState: incomingHistoryState, activeUserId },
      ),
      shouldPersistOnMount: hasIncomingUrl,
    };
  }
  const initialPrefs = initialMountRef.current.prefs;

  const [query, setQuery] = useState(initialPrefs.query);
  const [debouncedQuery, setDebouncedQuery] = useState(initialPrefs.query);
  const [selectedTags, setSelectedTags] = useState<Set<RouteTag>>(() => new Set(initialPrefs.tags));
  const [maxFromUser, setMaxFromUser] = useState(initialPrefs.maxFromUser);
  const [maxRouteLength, setMaxRouteLength] = useState(initialPrefs.maxRouteLength);
  const [surface, setSurface] = useState<ExploreSurfaceFilter>(initialPrefs.surface);
  const [sortBy, setSortBy] = useState<ExploreSortOption>(initialPrefs.sortBy);
  const [hideCompleted, setHideCompleted] = useState(initialPrefs.hideCompleted);
  const [originPref, setOriginPref] = useState<ExploreOriginPref>(initialPrefs.origin);
  const [locationInput, setLocationInput] = useState('');
  const [locationMsg, setLocationMsg] = useState<string | null>(null);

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

  // Paginated feed state
  const [items, setItems] = useState<ExploreRouteEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const requestGuardRef = useRef(createExploreRequestGuard());
  const sentinelRef = useRef<HTMLDivElement>(null);
  const filterGenerationRef = useRef(0);
  const loadingRef = useRef(loading);
  const loadingMoreRef = useRef(loadingMore);
  const hasMoreRef = useRef(hasMore);
  const nextOffsetRef = useRef(nextOffset);
  const itemsLengthRef = useRef(items.length);
  loadingRef.current = loading;
  loadingMoreRef.current = loadingMore;
  hasMoreRef.current = hasMore;
  nextOffsetRef.current = nextOffset;
  itemsLengthRef.current = items.length;

  // On browser Back (POP) to Explore, remember the saved scroll position and loaded item count
  // so we can fetch enough pages and restore vertical scroll seamlessly.
  const pendingScrollRestoreRef = useRef<ExploreScrollSnapshot | null>(null);
  const scrollInitCheckedRef = useRef(false);
  if (!scrollInitCheckedRef.current) {
    scrollInitCheckedRef.current = true;
    if (navigationType === 'POP' && !switchedUser) {
      pendingScrollRestoreRef.current = loadExploreScrollSnapshot(activeUserId);
    }
  }

  // Apply persisted origin once on mount without overwriting an explicit manual origin with GPS/profile.
  // If we just switched users and the new user has no manual origin, clear the previous user's manualLocation.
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

  // Persist explicit criteria immediately for the active rider/guest (never stores exact GPS coords).
  useEffect(() => {
    if (!shouldPersistRef.current) return;
    saveExplorePrefs(activeUserId, {
      query,
      tags: sortedTags,
      surface,
      maxFromUser,
      maxRouteLength,
      sortBy,
      hideCompleted,
      origin: originPref,
    });
  }, [activeUserId, query, tagsKey, surface, maxFromUser, maxRouteLength, sortBy, hideCompleted, originPref, sortedTags]);

  // Sync URL query params with a user-scoped history marker so returning via Back
  // never lets an obsolete URL overwrite newer preferences or resurrect cleared filters.
  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set('q', query.trim());
    if (maxFromUser) next.set('radius', maxFromUser);
    if (maxRouteLength) next.set('maxLen', maxRouteLength);
    if (surface !== 'all') next.set('surface', surface);
    if (sortBy !== 'distance') next.set('sort', sortBy);
    if (hideCompleted) next.set('hideDone', '1');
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
  }, [query, maxFromUser, maxRouteLength, surface, sortBy, hideCompleted, sortedTags, searchParams, setSearchParams, activeUserId, location.state]);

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
      maxFromUser,
      maxRouteLength,
      sortBy,
      hideCompleted,
      distanceUnit,
      signedIn,
    }),
    [debouncedQuery, tagsKey, surface, maxFromUser, maxRouteLength, sortBy, hideCompleted, distanceUnit, signedIn],
  );

  const demoEntries = useMemo<ExploreRouteEntry[]>(() => {
    if (db) return [];
    return state.routes.map((route) => ({ route, stats: getRouteStats(route) }));
  }, [state.routes, getRouteStats]);

  const demoEntriesRef = useRef(demoEntries);
  demoEntriesRef.current = demoEntries;
  const demoCatalogKey = db ? 'live' : `${demoEntries.length}:${demoEntries.map((e) => e.route.id).join(',')}`;

  const filterKey = useMemo(
    () =>
      JSON.stringify({
        q: debouncedQuery.trim(),
        tags: tagsKey,
        surface,
        maxFromUser,
        maxRouteLength,
        sortBy,
        hideCompleted: Boolean(signedIn && hideCompleted),
        distanceUnit,
        originLat,
        originLng,
        userId: activeUserId,
      }),
    [debouncedQuery, tagsKey, surface, maxFromUser, maxRouteLength, sortBy, hideCompleted, signedIn, distanceUnit, originLat, originLng, activeUserId],
  );

  const filterKeyRef = useRef(filterKey);
  filterKeyRef.current = filterKey;

  const loadPage = useCallback(
    async (offset: number, append: boolean, expectedGen: number) => {
      if (expectedGen !== filterGenerationRef.current) return;
      const token = requestGuardRef.current.next();
      if (append) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
        setLoadMoreError(null);
      } else {
        loadingRef.current = true;
        loadingMoreRef.current = false;
        setLoading(true);
        setLoadingMore(false);
        setError(null);
        setLoadMoreError(null);
      }

      try {
        const pendingRestore = !append ? pendingScrollRestoreRef.current : null;
        const shouldRestoreCount =
          pendingRestore &&
          pendingRestore.filterKey === filterKeyRef.current &&
          pendingRestore.loadedCount > EXPLORE_PAGE_SIZE
            ? pendingRestore.loadedCount
            : EXPLORE_PAGE_SIZE;

        const fetchSinglePage = (pageOffset: number) =>
          db
            ? fetchExplorePage(db, {
                filters: activeFilters,
                origin: originCoords,
                offset: pageOffset,
                limit: EXPLORE_PAGE_SIZE,
              })
            : Promise.resolve(
                paginateExploreMemory(demoEntriesRef.current, activeFilters, pageOffset, EXPLORE_PAGE_SIZE),
              );

        let collected: ExploreRouteEntry[] = [];
        let pageTotal = 0;
        let pageHasMore = false;
        let cursor = offset;

        for (;;) {
          const result = await fetchSinglePage(cursor);
          if (!requestGuardRef.current.isCurrent(token) || expectedGen !== filterGenerationRef.current) {
            return;
          }
          collected = dedupeExploreEntries(collected, result.items);
          pageTotal = result.total;
          pageHasMore = result.hasMore;
          cursor += result.items.length;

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
          nextOffsetRef.current = 0;
          hasMoreRef.current = false;
          setItems([]);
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
    [activeFilters, originCoords],
  );

  // Reset and load first page whenever filters/sort/origin/unit/demo catalog change
  useEffect(() => {
    filterGenerationRef.current += 1;
    const gen = filterGenerationRef.current;
    void loadPage(0, false, gen);
    return () => {
      requestGuardRef.current.invalidate();
    };
  }, [filterKey, demoCatalogKey, loadPage]);

  // Apply pending scroll restoration once restored items are rendered in the DOM.
  useEffect(() => {
    const pending = pendingScrollRestoreRef.current;
    if (!pending || loading) return;
    if (pending.filterKey !== filterKey) {
      pendingScrollRestoreRef.current = null;
      return;
    }
    const targetY = pending.scrollY;
    pendingScrollRestoreRef.current = null;
    if (targetY <= 0) return;
    const raf1 = window.requestAnimationFrame(() => {
      window.scrollTo?.({ top: targetY, behavior: 'auto' });
      window.requestAnimationFrame(() => {
        window.scrollTo?.({ top: targetY, behavior: 'auto' });
      });
    });
    return () => window.cancelAnimationFrame(raf1);
  }, [loading, items.length, filterKey]);

  // Continuously save vertical scroll position and loaded page count for Back navigation.
  useEffect(() => {
    let rafId: number | null = null;
    const persistScroll = () => {
      if (pendingScrollRestoreRef.current || loadingRef.current || itemsLengthRef.current === 0) return;
      saveExploreScrollSnapshot(activeUserId, {
        filterKey: filterKeyRef.current,
        scrollY: window.scrollY || 0,
        loadedCount: Math.max(EXPLORE_PAGE_SIZE, itemsLengthRef.current),
      });
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        persistScroll();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      persistScroll();
    };
  }, [activeUserId]);

  const handleLoadMore = useCallback(() => {
    if (loadingRef.current || loadingMoreRef.current || !hasMoreRef.current) return;
    void loadPage(nextOffsetRef.current, true, filterGenerationRef.current);
  }, [loadPage]);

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
    shouldPersistRef.current = false;
    pendingScrollRestoreRef.current = null;
    setQuery('');
    setDebouncedQuery('');
    setSelectedTags(new Set());
    setMaxFromUser('');
    setMaxRouteLength('');
    setSurface('all');
    setSortBy('distance');
    setHideCompleted(false);
    setOriginPref(null);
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
    Boolean(state.manualLocation);

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title">Explore Routes</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }} aria-live="polite">
            {loading && items.length === 0 ? (
              'Loading routes…'
            ) : (
              <>
                Showing <strong className="tabular">{items.length}</strong> of{' '}
                <strong className="tabular">{total}</strong> routes
                {effectiveOrigin && ` · Origin: ${effectiveOrigin.label}`}
              </>
            )}
          </p>
        </div>
        {hasFilters && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
            <X size={14} aria-hidden="true" />
            Clear filters
          </button>
        )}
      </div>

      <div className="panel" style={{ marginBottom: '1.75rem', display: 'grid', gap: '1.1rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem' }}>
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
              value={maxFromUser}
              onChange={(e) => {
                shouldPersistRef.current = true;
                setMaxFromUser(e.target.value);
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
              value={maxRouteLength}
              onChange={(e) => {
                shouldPersistRef.current = true;
                setMaxRouteLength(e.target.value);
              }}
              placeholder={distanceUnit === 'mi' ? 'e.g. 40' : 'e.g. 65'}
            />
          </div>
        </div>

        <form onSubmit={handleSetLocation} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <div className="input-icon-wrap" style={{ flex: '1 1 240px', maxWidth: 380 }}>
            <MapPin size={15} aria-hidden="true" />
            <input
              type="text"
              className="input"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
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
          <div className="route-grid" aria-busy={loading || loadingMore}>
            {items.map(({ route, stats }) => (
              <RouteCard key={route.id} route={route} statsOverride={stats} />
            ))}
          </div>

          <div
            key={filterKey}
            ref={sentinelRef}
            aria-hidden="true"
            style={{ height: 1, marginTop: '1.5rem' }}
          />

          <div style={{ display: 'grid', justifyItems: 'center', gap: '0.65rem', marginTop: '1rem' }}>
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
            No routes match your current filters.
          </p>
          <button type="button" className="btn btn-primary" onClick={resetFilters}>
            Reset filters
          </button>
        </div>
      )}
    </div>
  );
}
