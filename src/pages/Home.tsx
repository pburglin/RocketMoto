import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bookmark, Check, LocateFixed, MapPin, Search, Navigation } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { RouteCard } from '../components/RouteCard';
import { RouteImage } from '../components/RouteImage';
import { HomePersonalization } from '../components/HomePersonalization';
import { formatDistance, formatDuration, formatElevation, lookupAddressOnline } from '../lib/geo';
import {
  formatDifficultyLabel,
  formatRouteMeta,
  formatSurfaceLabel,
  normalizeDisplayText,
} from '../lib/artwork';
import { getNextRouteIndex, shouldIgnoreHeroArrowKey } from '../lib/homeKeys';
import { HOME_RADIUS_KM, HOME_RADIUS_MILES, selectHomeRoutes } from '../lib/nearby';

export function Home() {
  const { state } = useApp();
  // Remount before painting another rider's search, origin, or featured route.
  return <RiderHome key={state.activeUserId ? `rider:${state.activeUserId}` : 'guest'} />;
}

function RiderHome() {
  const {
    state,
    activeUser,
    distanceUnit,
    activeLocation,
    activityMap,
    useCurrentLocation,
    homeScope,
    retryHomeLoad,
    hydrateHomeRouteIds,
    getRouteStats,
    toggleBookmark,
    setManualLocation,
    requestGpsLocation,
    tryAutoGpsOnHome,
  } = useApp();
  const { queue } = useRideQueue();
  const navigate = useNavigate();

  const [selectedId, setSelectedId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [locationFeedback, setLocationFeedback] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const stripRef = useRef<HTMLDivElement | null>(null);

  const locationRequest = useRef(0);
  useLayoutEffect(() => () => {
    locationRequest.current += 1;
  }, []);

  const beginLocationChoice = (gps: boolean) => {
    setGpsLoading(gps);
    setLocationFeedback(null);
    return ++locationRequest.current;
  };

  // Request browser GPS once when landing on Home if the rider toggle is enabled.
  useEffect(() => {
    tryAutoGpsOnHome();
  }, [tryAutoGpsOnHome]);

  // Forward signed-in My List queue route IDs so scoped live Home hydrates them in capped batches.
  const queueRouteKey = useMemo(
    () => queue.items.map((item) => item.routeId).join('|'),
    [queue.items],
  );
  useEffect(() => {
    if (!homeScope.active || !activeUser?.id || !queueRouteKey) return;
    void hydrateHomeRouteIds(queueRouteKey.split('|'));
  }, [homeScope.active, activeUser?.id, queueRouteKey, hydrateHomeRouteIds]);

  const homeSelection = useMemo(
    () => selectHomeRoutes(state.routes, activeLocation?.coords ?? null, activityMap),
    [state.routes, activeLocation, activityMap],
  );

  const nearbyRoutes = homeSelection.nearest;
  const boardRoutes = homeSelection.board;

  const selectedRoute =
    nearbyRoutes.find((r) => r.id === selectedId) ?? nearbyRoutes[0] ?? null;
  const selectedIndex = selectedRoute
    ? nearbyRoutes.findIndex((r) => r.id === selectedRoute.id)
    : -1;
  const routeStats = selectedRoute ? getRouteStats(selectedRoute) : null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
  };

  const handleLocationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const request = beginLocationChoice(false);
    const trimmed = locationInput.trim();
    if (!trimmed) return;
    const match = await lookupAddressOnline(trimmed);
    if (request !== locationRequest.current) return;
    if (!match) {
      setLocationFeedback('Enter a city (e.g. Phoenix, Prescott, Sedona, Yarnell), ZIP code, street address, or lat,lng.');
      return;
    }
    setManualLocation(match.label, match.coords);
    setLocationInput('');
  };

  const handleUseGps = async () => {
    const request = beginLocationChoice(true);
    const res = await requestGpsLocation({ auto: false }).catch(() => ({
      ok: false,
      message: 'Could not get your location. Enter a city or ZIP code instead.',
    }));
    if (request !== locationRequest.current) return;
    if (!res.ok) setLocationFeedback(res.message);
    setGpsLoading(false);
  };

  useEffect(() => {
    if (nearbyRoutes.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreHeroArrowKey(e)) return;
      const nextIdx = getNextRouteIndex(selectedIndex, nearbyRoutes.length, e.key);
      if (nextIdx < 0) return;
      e.preventDefault();
      const nextRoute = nearbyRoutes[nextIdx];
      if (!nextRoute) return;
      setSelectedId(nextRoute.id);
      const nextTab = tabRefs.current[nextIdx];
      const activeEl = document.activeElement;
      const strip = stripRef.current;
      if (nextTab) {
        if (activeEl && strip?.contains(activeEl)) {
          nextTab.focus({ preventScroll: true });
        }
        if (strip) {
          const tabLeft = nextTab.offsetLeft;
          const tabRight = tabLeft + nextTab.offsetWidth;
          const viewLeft = strip.scrollLeft;
          const viewRight = viewLeft + strip.clientWidth;
          if (tabLeft < viewLeft) {
            strip.scrollLeft = tabLeft;
          } else if (tabRight > viewRight) {
            strip.scrollLeft = tabRight - strip.clientWidth;
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [nearbyRoutes, selectedIndex]);

  const radiusLabel =
    distanceUnit === 'mi'
      ? `${HOME_RADIUS_MILES} mi`
      : `${HOME_RADIUS_KM} km`;

  const surfaceLabel = selectedRoute ? formatSurfaceLabel(selectedRoute.surface) : null;
  const difficultyLabel = selectedRoute ? formatDifficultyLabel(selectedRoute.difficulty) : null;
  const hasSurfaceOrDifficulty = Boolean(surfaceLabel || difficultyLabel);

  return (
    <div>
      {selectedRoute && routeStats ? (
        <section className="hero-stage" aria-label="Featured nearby route">
          <div className="hero-bg-layer" aria-hidden="true">
            <RouteImage
              key={selectedRoute.id}
              route={selectedRoute}
              alt=""
              eager
              className="hero-bg-img"
              style={{ position: 'absolute', inset: 0, objectPosition: selectedRoute.heroObjectPosition }}
            />
          </div>
          <div className="hero-scrim" aria-hidden="true" />

          <div className="hero-content">
            <div className="hero-copy">
              <div className="stage-index-line tabular">
                <span className="stage-rule" aria-hidden="true" />
                <span>
                  Route {String(selectedIndex + 1).padStart(2, '0')} / {String(nearbyRoutes.length).padStart(2, '0')}
                </span>
                {selectedRoute.region && <span>{normalizeDisplayText(selectedRoute.region)}</span>}
              </div>

              <h1 className="hero-title">{normalizeDisplayText(selectedRoute.shortTitle || selectedRoute.title)}</h1>

              <p className="hero-subtitle" aria-hidden={!selectedRoute.subtitle || undefined}>
                {normalizeDisplayText(selectedRoute.subtitle) || '\u00A0'}
              </p>

              <div className="hero-telemetry" aria-label="Route metrics">
                <div className="telemetry-cell">
                  <div className="telemetry-value">{formatDistance(selectedRoute.distanceKm, distanceUnit)}</div>
                  <div className="telemetry-label">Distance</div>
                </div>
                <div className="telemetry-cell">
                  <div className="telemetry-value">{formatDuration(selectedRoute.durationMinutes)}</div>
                  <div className="telemetry-label">Est. time</div>
                </div>
                <div className="telemetry-cell">
                  <div className="telemetry-value">
                    {selectedRoute.elevationGainFt > 0
                      ? `+${formatElevation(selectedRoute.elevationGainFt, distanceUnit)}`
                      : '—'}
                  </div>
                  <div className="telemetry-label">Climb</div>
                </div>
                <div className="telemetry-cell">
                  <div className="telemetry-value" style={{ textTransform: 'uppercase' }}>
                    {hasSurfaceOrDifficulty ? (surfaceLabel ?? difficultyLabel) : '—'}
                  </div>
                  <div className="telemetry-label">
                    {surfaceLabel && difficultyLabel
                      ? difficultyLabel
                      : surfaceLabel
                        ? 'Surface'
                        : difficultyLabel
                          ? 'Difficulty'
                          : 'Surface'}
                  </div>
                </div>
              </div>

              <div className="hero-actions">
                <Link to={`/routes/${selectedRoute.id}`} className="btn btn-primary hero-cta-btn">
                  Open route details
                </Link>
                <button
                  type="button"
                  className="btn btn-hero-secondary hero-save-btn"
                  onClick={() => toggleBookmark(selectedRoute.id)}
                  aria-pressed={routeStats.isBookmarked}
                >
                  <Bookmark size={16} fill={routeStats.isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                  <span>{routeStats.isBookmarked ? 'Saved' : 'Save route'}</span>
                </button>
                <span
                  className="btn btn-hero-secondary hero-origin-chip"
                  aria-hidden={routeStats.distanceFromUserKm === null || undefined}
                  style={routeStats.distanceFromUserKm === null ? { visibility: 'hidden' } : undefined}
                >
                  <Navigation size={15} aria-hidden="true" />
                  <span className="tabular">
                    {routeStats.distanceFromUserKm !== null
                      ? `${formatDistance(routeStats.distanceFromUserKm, distanceUnit, 0)} from origin`
                      : '0 mi from origin'}
                  </span>
                </span>
              </div>
            </div>
          </div>

          <div className="stage-strip-wrap">
            <div ref={stripRef} className="stage-strip" role="tablist" aria-label="Select nearby route">
              {nearbyRoutes.map((route, idx) => {
                const isActive = route.id === selectedRoute.id;
                const rStats = getRouteStats(route);
                const stripMeta = formatRouteMeta([
                  formatDistance(route.distanceKm, distanceUnit, 0),
                  formatSurfaceLabel(route.surface),
                ]);
                return (
                  <button
                    key={route.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`stage-strip-item${isActive ? ' active' : ''}`}
                    onClick={() => setSelectedId(route.id)}
                  >
                    <span className="stage-strip-num">
                      {String(idx + 1).padStart(2, '0')}{' '}
                      {rStats.isCompleted && (
                        <Check size={12} style={{ display: 'inline', marginLeft: 4 }} aria-label="Completed" />
                      )}
                    </span>
                    <span className="stage-strip-name">{normalizeDisplayText(route.shortTitle || route.title)}</span>
                    <span className="stage-strip-meta">
                      {stripMeta}
                      {rStats.distanceFromUserKm !== null
                        ? ` · ${formatDistance(rStats.distanceFromUserKm, distanceUnit, 0)} away`
                        : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      ) : (
        <section className="hero-empty" aria-label="Set location to discover nearby routes">
          <div className="container" style={{ maxWidth: 720, textAlign: 'center', display: 'grid', gap: '1rem', justifyItems: 'center' }}>
            <div className="stage-index-line" style={{ justifyContent: 'center', marginBottom: 0 }}>
              <span className="stage-rule" aria-hidden="true" />
              <span>Local Routes · Within {radiusLabel}</span>
            </div>
            {homeScope.active && homeScope.nearbyOriginKey && homeScope.nearbyLoading ? (
              <>
                <h1 className="hero-title" style={{ fontSize: 'clamp(2.2rem, 6vw, 4rem)' }} role="status">
                  Loading nearby routes…
                </h1>
                <p style={{ margin: 0, color: 'rgba(244, 236, 225, 0.82)', maxWidth: '52ch' }}>
                  Fetching bounded route summaries within {radiusLabel} of {activeLocation?.label ?? 'your origin'}.
                </p>
              </>
            ) : homeScope.active && homeScope.nearbyOriginKey && homeScope.nearbyError ? (
              <>
                <h1 className="hero-title" style={{ fontSize: 'clamp(2.2rem, 6vw, 4rem)' }}>
                  Could not load nearby routes
                </h1>
                <p role="alert" style={{ margin: 0, color: 'rgba(244, 236, 225, 0.82)', maxWidth: '52ch' }}>
                  {homeScope.nearbyError}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'center' }}>
                  <button type="button" className="btn btn-primary" onClick={retryHomeLoad}>
                    Retry
                  </button>
                  <Link to="/search" className="btn btn-hero-secondary">
                    Explore all routes
                  </Link>
                </div>
              </>
            ) : (
              <>
                <h1 className="hero-title" style={{ fontSize: 'clamp(2.2rem, 6vw, 4rem)' }}>
                  {homeSelection.hasOrigin
                    ? `No routes within ${radiusLabel} of ${activeLocation?.label}`
                    : 'Set your location to see nearby routes'}
                </h1>
                <p style={{ margin: 0, color: 'rgba(244, 236, 225, 0.82)', maxWidth: '52ch' }}>
                  {homeSelection.hasOrigin
                    ? `Home only shows routes starting within ${radiusLabel} of your chosen origin. Try another city or ZIP code below, or browse every route in Explore.`
                    : useCurrentLocation
                      ? `Allow browser location, enter a city or ZIP code below, or save a home base in your profile to load routes within ${radiusLabel}.`
                      : 'Automatic current location is turned off in your profile. Enter a city or ZIP code below, tap Near me, or browse every route in Explore.'}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'center' }}>
                  <button type="button" className="btn btn-primary" onClick={handleUseGps} disabled={gpsLoading}>
                    <LocateFixed size={15} aria-hidden="true" />
                    <span>{gpsLoading ? 'Locating...' : 'Use current location'}</span>
                  </button>
                  <Link to="/search" className="btn btn-hero-secondary">
                    Explore all routes
                  </Link>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      <section className="search-band" aria-label="Search routes and set rider location">
        <div className="container">
          <form onSubmit={handleSearchSubmit} className="search-band-grid">
            <div className="input-icon-wrap" style={{ minWidth: 0 }}>
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                className="input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search routes (Yarnell, Bartlett, Seven Springs, gravel...)"
                aria-label="Search routes"
              />
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', minWidth: 0 }}>
              <div className="input-icon-wrap" style={{ flex: 1, minWidth: 0 }}>
                <MapPin size={16} aria-hidden="true" />
                <input
                  type="text"
                  className="input"
                  value={locationInput}
                  onChange={(e) => {
                    beginLocationChoice(false);
                    setLocationInput(e.target.value);
                  }}
                  placeholder={activeLocation ? `Origin: ${activeLocation.label}` : 'City, ZIP, or lat,lng'}
                  aria-label="Set starting city or ZIP code"
                />
              </div>
              <button type="button" className="btn btn-secondary" onClick={handleLocationSubmit}>
                Set
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleUseGps}
                disabled={gpsLoading}
              >
                <LocateFixed size={15} aria-hidden="true" />
                <span>{gpsLoading ? 'Locating...' : 'Near me'}</span>
              </button>
              <button type="submit" className="btn btn-primary">
                Find routes
              </button>
            </div>
          </form>

          {locationFeedback && (
            <p role="alert" style={{ margin: '0.65rem 0 0', fontSize: '0.82rem', color: 'var(--course)' }}>
              {locationFeedback}
            </p>
          )}
          {homeScope.active && (homeScope.collectionsError || (homeScope.nearbyError && nearbyRoutes.length > 0)) && (
            <div role="alert" style={{ marginTop: '0.65rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', fontSize: '0.82rem', color: 'var(--warn)' }}>
              <span>{homeScope.nearbyError || homeScope.collectionsError}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={retryHomeLoad}>
                Retry
              </button>
            </div>
          )}
        </div>
      </section>

      <HomePersonalization onRequestGps={() => void handleUseGps()} gpsLoading={gpsLoading} />

      <section className="section">
        <div className="container">
          <div className="section-header">
            <div>
              <h2 className="section-title">Route Board</h2>
              <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.92rem' }}>
                {!homeSelection.hasOrigin
                  ? `Set your origin above to view local community activity within ${radiusLabel}.`
                  : homeScope.active && homeScope.nearbyLoading && boardRoutes.length === 0
                    ? `Loading local community activity within ${radiusLabel} of ${activeLocation?.label}…`
                    : homeSelection.inRadiusCount === 0
                      ? `No routes start within ${radiusLabel} of ${activeLocation?.label}.`
                      : homeScope.active && homeScope.nearbyTruncated && homeScope.nearbyTotal > homeSelection.inRadiusCount
                        ? `Latest community activity across the nearest ${homeSelection.inRadiusCount} of ${homeScope.nearbyTotal} routes within ${radiusLabel} of ${activeLocation?.label}. Open Explore for all matches.`
                        : `Latest community activity across ${homeSelection.inRadiusCount} route${homeSelection.inRadiusCount === 1 ? '' : 's'} within ${radiusLabel} of ${activeLocation?.label}.`}
              </p>
            </div>
            <Link to="/search" className="btn btn-secondary btn-sm">
              Explore all routes
            </Link>
          </div>

          {boardRoutes.length > 0 ? (
            <div className="route-grid">
              {boardRoutes.map((route) => (
                <RouteCard key={route.id} route={route} activity={activityMap[route.id]} />
              ))}
            </div>
          ) : (
            <div className="panel" style={{ textAlign: 'center', padding: '2.5rem 1rem', display: 'grid', gap: '0.85rem', justifyItems: 'center' }}>
              <p style={{ margin: 0, color: 'var(--ink-muted)', maxWidth: '48ch' }} role={homeScope.active && homeScope.nearbyLoading ? 'status' : undefined}>
                {homeScope.active && homeScope.nearbyOriginKey && homeScope.nearbyLoading
                  ? `Loading routes within ${radiusLabel} of ${activeLocation?.label}…`
                  : homeScope.active && homeScope.nearbyOriginKey && homeScope.nearbyError
                    ? `Unable to load nearby routes: ${homeScope.nearbyError}`
                    : homeSelection.hasOrigin
                      ? `We did not find routes starting within ${radiusLabel} of ${activeLocation?.label}. Change your origin or browse all routes without distance limits in Explore.`
                      : 'Choose a city, ZIP code, or allow location access to see routes near you.'}
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                {homeScope.active && homeScope.nearbyOriginKey && homeScope.nearbyError ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={retryHomeLoad}>
                    Retry
                  </button>
                ) : (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleUseGps} disabled={gpsLoading}>
                    <LocateFixed size={14} aria-hidden="true" />
                    Near me
                  </button>
                )}
                <Link to="/search" className="btn btn-primary btn-sm">
                  Open Explore
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
