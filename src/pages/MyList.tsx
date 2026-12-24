import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ChevronsUp,
  ListOrdered,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Account } from '../components/Account';
import { RouteImage } from '../components/RouteImage';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { formatSurfaceDifficulty, normalizeDisplayText } from '../lib/artwork';
import { live } from '../lib/backend';
import { formatDistance, formatDuration, formatElevation } from '../lib/geo';

export function MyList() {
  const { state, activeUser, distanceUnit, getRouteStats } = useApp();
  const {
    queue,
    loading,
    canMutate,
    saving,
    error,
    clearError,
    reload,
    removeRoute,
    moveRoute,
    saveNote,
    clearNote,
  } = useRideQueue();
  const controlsDisabled = saving || !canMutate;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  // Clear local editing/confirmation state when switching riders or signing out.
  useEffect(() => {
    setEditingId(null);
    setNoteDraft('');
    setConfirmRemoveId(null);
  }, [activeUser?.id]);

  if (live && !activeUser) {
    return (
      <main className="container section" style={{ maxWidth: 500 }}>
        <Account />
      </main>
    );
  }

  if (!activeUser) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 520, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.75rem' }}>
          <h1 className="panel-title" style={{ marginBottom: 0 }}>My list</h1>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Sign in with a demo rider in the top-right menu to build your private ordered ride queue.
          </p>
        </div>
      </div>
    );
  }

  const startEditNote = (routeId: string, currentNote: string) => {
    setEditingId(routeId);
    setNoteDraft(currentNote);
    setConfirmRemoveId(null);
  };

  const handleSaveNote = async (routeId: string) => {
    const ok = await saveNote(routeId, noteDraft);
    if (ok) {
      setEditingId(null);
      setNoteDraft('');
    }
  };

  const handleClearNote = async (routeId: string) => {
    const ok = await clearNote(routeId);
    if (ok) {
      setEditingId(null);
      setNoteDraft('');
    }
  };

  const handleRemoveClick = async (routeId: string, note: string) => {
    if (note.trim().length > 0 && confirmRemoveId !== routeId) {
      setConfirmRemoveId(routeId);
      setEditingId(null);
      return;
    }
    const ok = await removeRoute(routeId);
    if (ok) {
      setConfirmRemoveId(null);
      if (editingId === routeId) {
        setEditingId(null);
        setNoteDraft('');
      }
    }
  };

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ListOrdered size={26} color="var(--course)" aria-hidden="true" />
            My list
          </h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {live
              ? 'Private ordered list of your next rides. Only visible to your account.'
              : 'Private ordered list of your next rides (demo mode keeps changes in memory only).'}
          </p>
        </div>
        {queue.items.length > 0 && (
          <span className="tabular" style={{ fontSize: '0.88rem', color: 'var(--ink-dim)', fontWeight: 600 }}>
            {queue.items.length} ride{queue.items.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="notice notice-warn"
          style={{ marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}
        >
          <span>{error}</span>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {live && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void reload()}
                disabled={loading || saving}
              >
                <RefreshCw size={13} aria-hidden="true" />
                Reload
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearError}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loading && queue.items.length === 0 ? (
        <div className="panel" role="status" style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--ink-muted)' }}>
          Loading My list...
        </div>
      ) : queue.items.length === 0 ? (
        <div className="panel" style={{ textAlign: 'center', padding: '3rem 1rem', display: 'grid', gap: '1rem', justifyItems: 'center' }}>
          <p style={{ margin: 0, color: 'var(--ink-muted)', maxWidth: '46ch' }}>
            Your ride list is empty. Open any route and tap <strong>Add to My list</strong> to queue your next rides in order with private notes.
          </p>
          <Link to="/search" className="btn btn-primary">
            Explore routes
          </Link>
        </div>
      ) : (
        <ol className="queue-list" aria-label="Ordered next rides">
          {queue.items.map((item, idx) => {
            const route = state.routes.find((r) => r.id === item.routeId);
            const displayTitle = route ? normalizeDisplayText(route.title) : 'Unavailable route';
            const displaySubtitle = route ? normalizeDisplayText(route.subtitle) : '';
            const displayRegion = route ? normalizeDisplayText(route.region) : '';
            const metaBadge = route ? formatSurfaceDifficulty(route.surface, route.difficulty) : '';
            const stats = route ? getRouteStats(route) : null;
            const hasNote = item.note.trim().length > 0;
            const isEditing = editingId === item.routeId;
            const isConfirmingRemove = confirmRemoveId === item.routeId;
            const isFirst = idx === 0;
            const isLast = idx === queue.items.length - 1;

            return (
              <li key={item.routeId} className="panel queue-item">
                <div className="queue-item-header">
                  <span className="queue-rank tabular font-display" aria-hidden="true">
                    {String(idx + 1).padStart(2, '0')}
                  </span>

                  <div className="queue-item-main">
                    {route ? (
                      <div className="queue-route-card">
                        <Link
                          to={`/routes/${route.id}`}
                          className="queue-route-thumb"
                          aria-label={`Open ${displayTitle}`}
                        >
                          <RouteImage
                            route={route}
                            alt={displayRegion ? `${displayTitle} — ${displayRegion}` : displayTitle}
                            style={{ objectPosition: route.heroObjectPosition }}
                          />
                          <span className="queue-route-stage tabular">RTE {route.stageNumber}</span>
                        </Link>
                        <div className="queue-route-info">
                          <Link to={`/routes/${route.id}`} className="queue-route-link detail-wrap">
                            {displayTitle}
                          </Link>
                          {displaySubtitle && (
                            <p className="queue-route-subtitle">{displaySubtitle}</p>
                          )}
                          <div className="queue-route-meta tabular">
                            <span>{formatDistance(route.distanceKm, distanceUnit)}</span>
                            <span>{formatDuration(route.durationMinutes)}</span>
                            {route.elevationGainFt > 0 && (
                              <span>+{formatElevation(route.elevationGainFt, distanceUnit)}</span>
                            )}
                            {metaBadge && <span>{metaBadge}</span>}
                            {displayRegion && <span>{displayRegion}</span>}
                            {stats && <span>{stats.score} votes</span>}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="queue-route-unavailable">Unavailable route</div>
                        <div className="queue-route-meta">
                          This route may have been removed or is no longer available.
                        </div>
                      </>
                    )}
                  </div>

                  <div className="queue-move-controls" role="group" aria-label={`Reorder ${displayTitle}`}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm queue-icon-btn"
                      onClick={() => void moveRoute(item.routeId, 'top')}
                      disabled={isFirst || controlsDisabled}
                      aria-label={`Move ${displayTitle} to top`}
                      title="Move to top"
                    >
                      <ChevronsUp size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm queue-icon-btn"
                      onClick={() => void moveRoute(item.routeId, 'up')}
                      disabled={isFirst || controlsDisabled}
                      aria-label={`Move ${displayTitle} up`}
                      title="Move up"
                    >
                      <ArrowUp size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm queue-icon-btn"
                      onClick={() => void moveRoute(item.routeId, 'down')}
                      disabled={isLast || controlsDisabled}
                      aria-label={`Move ${displayTitle} down`}
                      title="Move down"
                    >
                      <ArrowDown size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="queue-note-area">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSaveNote(item.routeId);
                      }}
                      style={{ display: 'grid', gap: '0.55rem' }}
                    >
                      <label htmlFor={`queue-note-${item.routeId}`} className="queue-note-label">
                        Private note (only you can see this)
                      </label>
                      <textarea
                        id={`queue-note-${item.routeId}`}
                        className="textarea"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Gear, meetup timing, fuel stops, or personal reminders..."
                        rows={3}
                        disabled={saving}
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                        <button type="submit" className="btn btn-primary btn-sm" disabled={controlsDisabled}>
                          Save note
                        </button>
                        {hasNote && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleClearNote(item.routeId)}
                            disabled={controlsDisabled}
                          >
                            Clear note
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setEditingId(null);
                            setNoteDraft('');
                          }}
                          disabled={saving}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="queue-note-row">
                      <div className="detail-wrap" style={{ flex: '1 1 200px', minWidth: 0 }}>
                        {hasNote ? (
                          <p className="queue-note-text">{item.note}</p>
                        ) : (
                          <p className="queue-note-empty">No private note yet.</p>
                        )}
                      </div>

                      <div className="queue-item-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => startEditNote(item.routeId, item.note)}
                          disabled={controlsDisabled}
                        >
                          {hasNote ? 'Edit note' : 'Add note'}
                        </button>
                        {hasNote && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => void handleClearNote(item.routeId)}
                            disabled={controlsDisabled}
                          >
                            Clear note
                          </button>
                        )}
                        {!isConfirmingRemove ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleRemoveClick(item.routeId, item.note)}
                            disabled={controlsDisabled}
                            aria-label={`Remove ${displayTitle} from My list`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            Remove
                          </button>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.78rem', color: 'var(--danger)', fontWeight: 600 }}>
                              Remove route &amp; note?
                            </span>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => void handleRemoveClick(item.routeId, item.note)}
                              disabled={controlsDisabled}
                            >
                              Confirm remove
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setConfirmRemoveId(null)}
                              disabled={saving}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
