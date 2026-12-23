import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LocateFixed, MapPin, Search, X } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteCard } from '../components/RouteCard';
import { lookupAddressOnline, milesToKm } from '../lib/geo';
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

type SortOption = 'distance' | 'routeDistance' | 'popularity' | 'newest';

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
  const [selectedTags, setSelectedTags] = useState<Set<RouteTag>>(() => {
    const raw = searchParams.getAll('tag') as RouteTag[];
    return new Set(raw.filter((t) => ALL_TAGS.includes(t)));
  });
  const [maxFromUser, setMaxFromUser] = useState(searchParams.get('radius') ?? '');
  const [maxRouteLength, setMaxRouteLength] = useState(searchParams.get('maxLen') ?? '');
  const [surface, setSurface] = useState<'all' | 'paved' | 'mixed' | 'gravel'>(
    (searchParams.get('surface') as 'all' | 'paved' | 'mixed' | 'gravel') || 'all',
  );
  const [sortBy, setSortBy] = useState<SortOption>(
    (searchParams.get('sort') as SortOption) || 'distance',
  );
  const [hideCompleted, setHideCompleted] = useState(searchParams.get('hideDone') === '1');
  const [locationInput, setLocationInput] = useState('');
  const [locationMsg, setLocationMsg] = useState<string | null>(null);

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const maxFromKm = maxFromUser
      ? distanceUnit === 'mi'
        ? milesToKm(Number(maxFromUser))
        : Number(maxFromUser)
      : null;
    const maxLenKm = maxRouteLength
      ? distanceUnit === 'mi'
        ? milesToKm(Number(maxRouteLength))
        : Number(maxRouteLength)
      : null;

    const list = state.routes
      .map((route) => ({ route, stats: getRouteStats(route) }))
      .filter(({ route, stats }) => {
        if (q) {
          const hay = `${route.title} ${route.subtitle} ${route.region} ${route.description} ${route.surface} ${route.tags.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (surface !== 'all' && route.surface !== surface) return false;
        if (selectedTags.size > 0 && ![...selectedTags].every((tag) => route.tags.includes(tag))) {
          return false;
        }
        if (maxLenKm !== null && !Number.isNaN(maxLenKm) && route.distanceKm > maxLenKm) {
          return false;
        }
        if (
          maxFromKm !== null &&
          !Number.isNaN(maxFromKm) &&
          stats.distanceFromUserKm !== null &&
          stats.distanceFromUserKm > maxFromKm
        ) {
          return false;
        }
        if (hideCompleted && activeUser && stats.isCompleted) return false;
        return true;
      });

    list.sort((a, b) => {
      if (sortBy === 'distance') {
        return (a.stats.distanceFromUserKm ?? Infinity) - (b.stats.distanceFromUserKm ?? Infinity);
      }
      if (sortBy === 'routeDistance') return a.route.distanceKm - b.route.distanceKm;
      if (sortBy === 'popularity') return b.stats.score - a.stats.score;
      return new Date(b.route.createdAt).getTime() - new Date(a.route.createdAt).getTime();
    });

    return list;
  }, [state.routes, query, selectedTags, maxFromUser, maxRouteLength, surface, sortBy, hideCompleted, activeUser, distanceUnit, getRouteStats]);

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
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            Showing <strong className="tabular">{filtered.length}</strong> of {state.routes.length} routes
            {activeLocation && ` · Origin: ${activeLocation.label}`}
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
              onChange={(e) => setSortBy(e.target.value as SortOption)}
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
              onChange={(e) => setSurface(e.target.value as 'all' | 'paved' | 'mixed' | 'gravel')}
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

      {filtered.length > 0 ? (
        <div className="route-grid">
          {filtered.map(({ route }) => (
            <RouteCard key={route.id} route={route} />
          ))}
        </div>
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
