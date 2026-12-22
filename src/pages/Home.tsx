import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bookmark, Check, LocateFixed, MapPin, Search, Navigation } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteCard } from '../components/RouteCard';
import { formatDistance, formatDuration, formatElevation, lookupAddressOnline } from '../lib/geo';

export function Home() {
  const {
    state,
    distanceUnit,
    activeLocation,
    getRouteStats,
    toggleBookmark,
    setManualLocation,
    requestGpsLocation,
  } = useApp();
  const navigate = useNavigate();

  const [selectedId, setSelectedId] = useState<string>(
    state.routes.find((r) => r.featured)?.id ?? state.routes[0]?.id ?? '',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [locationFeedback, setLocationFeedback] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  const selectedStage =
    state.routes.find((r) => r.id === selectedId) ?? state.routes[0];
  const stageStats = selectedStage ? getRouteStats(selectedStage) : null;

  const sortedPopular = [...state.routes]
    .sort((a, b) => getRouteStats(b).score - getRouteStats(a).score)
    .slice(0, 6);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
  };

  const handleLocationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const match = await lookupAddressOnline(locationInput);
    if (!match) {
      setLocationFeedback('Try an Arizona city (Peoria, Phoenix, Prescott, Sedona, Yarnell), ZIP code, street address, or lat,lng.');
      return;
    }
    setManualLocation(match.label, match.coords);
    setLocationFeedback(null);
    setLocationInput('');
  };

  const handleUseGps = async () => {
    setGpsLoading(true);
    setLocationFeedback(null);
    const res = await requestGpsLocation();
    if (!res.ok) setLocationFeedback(res.message);
    setGpsLoading(false);
  };

  const handleStripKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = state.routes[(idx + 1) % state.routes.length];
      setSelectedId(next.id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = state.routes[(idx - 1 + state.routes.length) % state.routes.length];
      setSelectedId(prev.id);
    }
  };

  return (
    <div>
      {selectedStage && stageStats && (
        <section className="hero-stage" aria-label="Featured rally stage">
          <div className="hero-bg-layer" aria-hidden="true">
            <img
              key={selectedStage.id}
              src={selectedStage.heroImage}
              alt=""
              className="hero-bg-img"
              style={{ position: 'absolute', inset: 0, objectPosition: selectedStage.heroObjectPosition }}
            />
          </div>
          <div className="hero-scrim" aria-hidden="true" />

          <div className="hero-content">
            <div className="hero-copy">
              <div className="stage-index-line tabular">
                <span className="stage-rule" aria-hidden="true" />
                <span>Stage {selectedStage.stageNumber} / {String(state.routes.length).padStart(2, '0')}</span>
                <span>{selectedStage.region}</span>
              </div>

              <h1 className="hero-title">{selectedStage.shortTitle}</h1>

              <p className="hero-subtitle">{selectedStage.subtitle}</p>

              <div className="hero-telemetry" aria-label="Stage metrics">
                <div className="telemetry-cell">
                  <div className="telemetry-value">{formatDistance(selectedStage.distanceKm, distanceUnit)}</div>
                  <div className="telemetry-label">Distance</div>
                </div>
                <div className="telemetry-cell">
                  <div className="telemetry-value">{formatDuration(selectedStage.durationMinutes)}</div>
                  <div className="telemetry-label">Est. time</div>
                </div>
                <div className="telemetry-cell">
                  <div className="telemetry-value">{selectedStage.elevationGainFt?'+'+formatElevation(selectedStage.elevationGainFt,distanceUnit):'—'}</div>
                  <div className="telemetry-label">Climb</div>
                </div>
                <div className="telemetry-cell">
                  <div className="telemetry-value" style={{ textTransform: 'uppercase' }}>{selectedStage.surface}</div>
                  <div className="telemetry-label">{selectedStage.difficulty}</div>
                </div>
              </div>

              <div className="hero-actions">
                <Link to={`/routes/${selectedStage.id}`} className="btn btn-primary">
                  Open stage briefing
                </Link>
                <button
                  type="button"
                  className="btn btn-hero-secondary"
                  onClick={() => toggleBookmark(selectedStage.id)}
                >
                  <Bookmark size={16} fill={stageStats.isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                  <span>{stageStats.isBookmarked ? 'Saved' : 'Save stage'}</span>
                </button>
                {stageStats.distanceFromUserKm !== null && (
                  <span className="btn btn-hero-secondary" style={{ cursor: 'default' }}>
                    <Navigation size={15} aria-hidden="true" />
                    <span className="tabular">{formatDistance(stageStats.distanceFromUserKm, distanceUnit, 0)} from you</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="stage-strip-wrap">
            <div className="stage-strip" role="tablist" aria-label="Select stage">
              {state.routes.map((route, idx) => {
                const isActive = route.id === selectedStage.id;
                const rStats = getRouteStats(route);
                return (
                  <button
                    key={route.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`stage-strip-item${isActive ? ' active' : ''}`}
                    onClick={() => setSelectedId(route.id)}
                    onKeyDown={(e) => handleStripKeyDown(e, idx)}
                  >
                    <span className="stage-strip-num">
                      {route.stageNumber} {rStats.isCompleted && <Check size={12} style={{ display: 'inline', marginLeft: 4 }} aria-label="Completed" />}
                    </span>
                    <span className="stage-strip-name">{route.shortTitle}</span>
                    <span className="stage-strip-meta">
                      {formatDistance(route.distanceKm, distanceUnit, 0)} · {route.surface}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      <section className="search-band" aria-label="Search stages and set rider location">
        <div className="container">
          <form onSubmit={handleSearchSubmit} className="search-band-grid">
            <div className="input-icon-wrap">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                className="input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search stages (Yarnell, Bartlett, Seven Springs, gravel...)"
                aria-label="Search stages"
              />
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <div className="input-icon-wrap" style={{ flex: 1 }}>
                <MapPin size={16} aria-hidden="true" />
                <input
                  type="text"
                  className="input"
                  value={locationInput}
                  onChange={(e) => setLocationInput(e.target.value)}
                  placeholder={activeLocation ? `Origin: ${activeLocation.label}` : 'City, ZIP, or lat,lng'}
                  aria-label="Set starting city or ZIP code"
                />
              </div>
              <button type="button" className="btn btn-secondary" onClick={handleLocationSubmit}>
                Set
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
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
                Find stages
              </button>
            </div>
          </form>

          {locationFeedback && (
            <p role="alert" style={{ margin: '0.65rem 0 0', fontSize: '0.82rem', color: 'var(--course)' }}>
              {locationFeedback}
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-header">
            <div>
              <h2 className="section-title">Stage Board</h2>
              <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.92rem' }}>
                {state.routes.length} rides to choose from. Compare the most popular ones below.
              </p>
            </div>
            <Link to="/search" className="btn btn-secondary btn-sm">
              Filter all stages
            </Link>
          </div>

          <div className="route-grid">
            {sortedPopular.map((route) => (
              <RouteCard key={route.id} route={route} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
