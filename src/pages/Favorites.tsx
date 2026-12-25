import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteCard } from '../components/RouteCard';

export function Favorites() {
  const { state, activeUser, personalScope, retryPersonalLoad } = useApp();

  if (!activeUser) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 520, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.75rem', justifyItems: 'center' }}>
          <Bookmark size={28} color="var(--course)" aria-hidden="true" />
          <h1 className="panel-title" style={{ marginBottom: 0 }}>Select a rider to view favorites</h1>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Sign in from the top bar to save and revisit favorite routes.
          </p>
        </div>
      </div>
    );
  }

  const savedIds = state.bookmarks[activeUser.id] ?? [];
  const savedRoutes = state.routes.filter((r) => savedIds.includes(r.id));
  const isLoadingInitial = personalScope.active && personalScope.loading && savedRoutes.length === 0;
  const displayCount = isLoadingInitial ? savedIds.length : savedRoutes.length;

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title">Saved Routes</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {isLoadingInitial && savedIds.length === 0
              ? `Loading saved routes for ${activeUser.displayName}…`
              : `${displayCount} bookmarked for ${activeUser.displayName}.`}
          </p>
        </div>
        <Link to="/search" className="btn btn-secondary btn-sm">
          Explore more
        </Link>
      </div>

      {personalScope.active && personalScope.error && (
        <div
          role="alert"
          className="notice notice-warn"
          style={{ marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}
        >
          <span>Could not load all saved routes: {personalScope.error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={retryPersonalLoad}>
            Retry
          </button>
        </div>
      )}

      {personalScope.active && personalScope.truncated && (
        <div className="notice" style={{ marginBottom: '1rem' }}>
          Showing the first batch cap of your saved routes. Older saves beyond the batch limit are not shown in this view.
        </div>
      )}

      {savedRoutes.length > 0 ? (
        <div className="route-grid">
          {savedRoutes.map((route) => (
            <RouteCard key={route.id} route={route} />
          ))}
        </div>
      ) : isLoadingInitial ? (
        <div className="panel" role="status" style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--ink-muted)' }}>
          Loading saved routes…
        </div>
      ) : (
        <div className="panel" style={{ textAlign: 'center', padding: '3rem 1rem' }}>
          <p style={{ margin: '0 0 1rem', color: 'var(--ink-muted)' }}>
            No routes saved yet. Bookmark a route from the hero selector or detail page.
          </p>
          <Link to="/search" className="btn btn-primary">
            Browse routes
          </Link>
        </div>
      )}
    </div>
  );
}
