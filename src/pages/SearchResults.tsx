import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import { lookupAddressOnline } from '../lib/geo';
import type { RouteTag } from '../types';

const ALL_TAGS: RouteTag[] = [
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

export function SearchResults() {
  const {
    state,
    activeUser,
    distanceUnit,
    activeLocation,
    getRouteStats,
    setManualLocation,
    clearManualLocation,
    requestGpsLocation,
  } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [debouncedQuery, setDebouncedQuery] = useState(searchParams.get('q') ?? '');
  const [selectedTags, setSelectedTags] = useState<Set<RouteTag>>(() => {
    const raw = searchParams.getAll('tag') as RouteTag[];
    return new Set(raw.filter((t) => ALL_TAGS.includes(t)));
  });
  const [maxFromUser, setMaxFromUser] = useState(searchParams.get('radius') ?? '');
  const [maxRouteLength, setMaxRouteLength] = useState(searchParams.get('maxLen') ?? '');
  const [surface, setSurface] = useState<ExploreSurfaceFilter>(
    (searchParams.get('surface') as ExploreSurfaceFilter) || 'all',
  );
  const [sortBy, setSortBy] = useState<ExploreSortOption>(
    (searchParams.get('sort') as ExploreSortOption) || 'distance',
  );
  const [hideCompleted, setHideCompleted] = useState(searchParams.get('hideDone') === '1');
  const [locationInput, setLocationInput] = useState('');
  const [locationMsg, setLocationMsg] = useState<string | null>(null);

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
  loadingRef.current = loading;
  loadingMoreRef.current = loadingMore;
  hasMoreRef.current = hasMore;
  nextOffsetRef.current = nextOffset;

  const activeUserId = activeUser?.id ?? null;
  const signedIn = activeUserId !== null;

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

  // Sync URL query params
  useEffect(() => {
    const next = new URLSearchParams();
    if (query.trim()) next.set('q', query.trim());
    if (maxFromUser) next.set('radius', maxFromUser);
    if (maxRouteLength) next.set('maxLen', maxRouteLength);
    if (surface !== 'all') next.set('surface', surface);
    if (sortBy !== 'distance') next.set('sort', sortBy);
    if (hideCompleted) next.set('hideDone', '1');
    selectedTags.forEach((tag) => next.append('tag', tag));
    setSearchParams(next, { replace: true });
  }, [query, maxFromUser, maxRouteLength, surface, sortBy, hideCompleted, selectedTags, setSearchParams]);

  const originLat = activeLocation?.coords.lat ?? null;
  const originLng = activeLocation?.coords.lng ?? null;
  const originCoords = useMemo(
    () => (originLat !== null && originLng !== null ? { lat: originLat, lng: originLng } : null),
    [originLat, originLng],
  );

  const sortedTags = useMemo(() => Array.from(selectedTags).sort(), [selectedTags]);
  const tagsKey = sortedTags.join(',');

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
        const result = db
          ? await fetchExplorePage(db, {
              filters: activeFilters,
              origin: originCoords,
              offset,
              limit: EXPLORE_PAGE_SIZE,
            })
          : paginateExploreMemory(demoEntriesRef.current, activeFilters, offset, EXPLORE_PAGE_SIZE);

        if (!requestGuardRef.current.isCurrent(token) || expectedGen !== filterGenerationRef.current) {
          return;
        }

        const updatedOffset = offset + result.items.length;
        nextOffsetRef.current = updatedOffset;
        hasMoreRef.current = result.hasMore;
        setItems((prev) => (append ? dedupeExploreEntries(prev, result.items) : result.items));
        setTotal(result.total);
        setNextOffset(updatedOffset);
        setHasMore(result.hasMore);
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
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  const resetFilters = () => {
    setQuery('');
    setDebouncedQuery('');
    setSelectedTags(new Set());
    setMaxFromUser('');
    setMaxRouteLength('');
    setSurface('all');
    setSortBy('distance');
    setHideCompleted(false);
  };

  const handleSetLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const match = await lookupAddressOnline(locationInput);
    if (!match) {
      setLocationMsg('Enter an exact Arizona city, ZIP code (e.g. 85383, 86301), street address, or lat,lng.');
      return;
    }
    setManualLocation(match.label, match.coords);
    setLocationMsg(null);
    setLocationInput('');
  };

  const hasFilters =
    Boolean(query) ||
    selectedTags.size > 0 ||
    Boolean(maxFromUser) ||
    Boolean(maxRouteLength) ||
    surface !== 'all' ||
    hideCompleted;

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
                {activeLocation && ` · Origin: ${activeLocation.label}`}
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
                onChange={(e) => setQuery(e.target.value)}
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
              onChange={(e) => setSortBy(e.target.value as ExploreSortOption)}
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
              onChange={(e) => setSurface(e.target.value as ExploreSurfaceFilter)}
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
              onChange={(e) => setMaxFromUser(e.target.value)}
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
              onChange={(e) => setMaxRouteLength(e.target.value)}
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
            onClick={async () => {
              const res = await requestGpsLocation();
              if (!res.ok) setLocationMsg(res.message);
            }}
          >
            <LocateFixed size={14} aria-hidden="true" />
            Near me
          </button>
          {state.manualLocation && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearManualLocation}>
              Reset origin
            </button>
          )}
          {activeUser && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', marginLeft: 'auto', fontSize: '0.85rem', color: 'var(--ink-muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={hideCompleted}
                onChange={(e) => setHideCompleted(e.target.checked)}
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
