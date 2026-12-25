import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  ChevronsUp,
  ListOrdered,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Account } from '../components/Account';
import { RouteImage } from '../components/RouteImage';
import { SharedTripRecipientView, TripPlannerPanel } from '../components/TripPlannerPanel';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { formatSurfaceDifficulty, normalizeDisplayText } from '../lib/artwork';
import { live } from '../lib/backend';
import { formatDistance, formatDuration, formatElevation } from '../lib/geo';
import { extractShareTokenFromSearch, type SharedTripSnapshot } from '../lib/tripPlanner';
import { fetchSharedTripByToken } from '../lib/tripPlannerBackend';
import '../styles/tripPassport.css';

interface DemoShareEntry {
  snapshot: SharedTripSnapshot;
  expiresAt: string | null;
  createdAt: string;
}

export function MyList() {
  const { activeUser } = useApp();
  // Drop all session-only demo links and recipient snapshots on identity changes.
  return <RiderList key={activeUser?.id ?? 'guest'} />;
}

function RiderList() {
  const {
    state,
    activeUser,
    distanceUnit,
    getRouteStats,
    personalScope,
    retryPersonalLoad,
    hydratePersonalRouteIds,
  } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const sharedToken = extractShareTokenFromSearch(searchParams.toString());
  const requestedTab = searchParams.get('tab') === 'trips' ? 'trips' : 'queue';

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

  const [activeTab, setActiveTab] = useState<'queue' | 'trips'>(requestedTab);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  // In-memory demo share lookup (never written to localStorage).
  const [demoShares, setDemoShares] = useState<Record<string, DemoShareEntry>>({});

  // Shared trip recipient loader (works for signed-out guests too).
  const [sharedStatus, setSharedStatus] = useState<
    | { state: 'idle' }
    | { state: 'loading' }
    | { state: 'found'; snapshot: SharedTripSnapshot; expiresAt: string | null; createdAt: string }
    | { state: 'unavailable'; reason: string }
  >({ state: 'idle' });

  useEffect(() => {
    setActiveTab(requestedTab);
  }, [requestedTab]);

  // Clear local editing/confirmation state when switching riders or signing out.
  useEffect(() => {
    setEditingId(null);
    setNoteDraft('');
    setConfirmRemoveId(null);
  }, [activeUser?.id]);

  // Forward signed-in My List queue route IDs so scoped live My List hydrates them in bounded batches.
  const queueRouteKey = useMemo(
    () => queue.items.map((item) => item.routeId).join('|'),
    [queue.items],
  );
  useEffect(() => {
    if (!personalScope.active || !activeUser?.id || !queueRouteKey || sharedToken) return;
    void hydratePersonalRouteIds(queueRouteKey.split('|'));
  }, [personalScope.active, activeUser?.id, queueRouteKey, sharedToken, hydratePersonalRouteIds]);

  // Resolve shared trip token for recipients (both guests and signed-in riders).
  useLayoutEffect(() => {
    if (!sharedToken) {
      setSharedStatus({ state: 'idle' });
      return;
    }

    if (!live) {
      const local = demoShares[sharedToken];
      if (local && (!local.expiresAt || new Date(local.expiresAt).getTime() > Date.now())) {
        setSharedStatus({
          state: 'found',
          snapshot: local.snapshot,
          expiresAt: local.expiresAt,
          createdAt: local.createdAt,
        });
      } else {
        setSharedStatus({
          state: 'unavailable',
          reason: 'This demo share link is invalid, expired, or from another session.',
        });
      }
      return;
    }

    let active = true;
    setSharedStatus({ state: 'loading' });
    fetchSharedTripByToken(sharedToken)
      .then((res) => {
        if (!active) return;
        if (res.status === 'found') {
          setSharedStatus({
            state: 'found',
            snapshot: res.snapshot,
            expiresAt: res.expiresAt,
            createdAt: res.createdAt,
          });
        } else if (res.status === 'unsupported') {
          setSharedStatus({
            state: 'unavailable',
            reason: 'Shared trip links require migration 20261224000400_trips_and_passport.sql to be applied.',
          });
        } else {
          setSharedStatus({
            state: 'unavailable',
            reason: 'This shared trip link has been revoked, expired, or does not exist.',
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setSharedStatus({
          state: 'unavailable',
          reason: 'Unable to verify this shared trip link right now.',
        });
      });

    return () => {
      active = false;
    };
  }, [sharedToken, demoShares]);

  // Recipient view takes priority when a valid ?trip=<token> param is present (including guests!).
  if (sharedToken) {
    return (
      <div className="container section">
        {sharedStatus.state === 'loading' || sharedStatus.state === 'idle' ? (
          <div className="panel" role="status" style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
            Loading shared trip…
          </div>
        ) : sharedStatus.state === 'found' ? (
          <SharedTripRecipientView
            snapshot={sharedStatus.snapshot}
            expiresAt={sharedStatus.expiresAt}
            createdAt={sharedStatus.createdAt}
          />
        ) : (
          <div className="panel" style={{ maxWidth: 540, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.8rem', justifyItems: 'center' }}>
            <h1 className="panel-title" style={{ marginBottom: 0 }}>Shared trip unavailable</h1>
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>{sharedStatus.reason}</p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setSearchParams({})}
            >
              Return to My list
            </button>
          </div>
        )}
      </div>
    );
  }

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
            Sign in with a demo rider in the top-right menu to build your private ordered ride queue and multi-day trip itineraries.
          </p>
        </div>
      </div>
    );
  }

  const switchTab = (next: 'queue' | 'trips') => {
    setActiveTab(next);
    if (next === 'trips') {
      setSearchParams({ tab: 'trips' }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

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
            {activeTab === 'queue' ? (
              <ListOrdered size={26} color="var(--course)" aria-hidden="true" />
            ) : (
              <CalendarRange size={26} color="var(--course)" aria-hidden="true" />
            )}
            My list
          </h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {activeTab === 'queue'
              ? live
                ? 'Private ordered list of your next rides. Only visible to your account.'
                : 'Private ordered list of your next rides (demo mode keeps changes in memory only).'
              : 'Named multi-day itineraries with reversals, connectors, stops, fuel gap alerts, GPX export, and revocable share links or QR codes.'}
          </p>
        </div>
        {activeTab === 'queue' && queue.items.length > 0 && (
          <span className="tabular" style={{ fontSize: '0.88rem', color: 'var(--ink-dim)', fontWeight: 600 }}>
            {queue.items.length} ride{queue.items.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div className="mylist-tabs" role="tablist" aria-label="My list views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'queue'}
          className={`mylist-tab${activeTab === 'queue' ? ' active' : ''}`}
          onClick={() => switchTab('queue')}
        >
          <ListOrdered size={15} aria-hidden="true" />
          Ride queue
          {queue.items.length > 0 && (
            <span className="mylist-tab-count tabular">{queue.items.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'trips'}
          className={`mylist-tab${activeTab === 'trips' ? ' active' : ''}`}
          onClick={() => switchTab('trips')}
        >
          <CalendarRange size={15} aria-hidden="true" />
          Trip planner
        </button>
      </div>

      {personalScope.active && personalScope.error && (
        <div
          role="alert"
          className="notice notice-warn"
          style={{ marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}
        >
          <span>Could not load all saved route summaries: {personalScope.error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={retryPersonalLoad}>
            Retry
          </button>
        </div>
      )}

      {personalScope.active && personalScope.truncated && (
        <div className="notice" style={{ marginBottom: '1rem' }}>
          Showing the first batch cap of your saved route summaries. Older entries beyond the batch limit are omitted here.
        </div>
      )}

      {activeTab === 'trips' ? (
        <TripPlannerPanel
          onDemoShareRevoked={(token) => {
            setDemoShares((prev) => {
              const next = { ...prev };
              delete next[token];
              return next;
            });
          }}
          onDemoShareCreated={(token, snapshot, expiresAt) => {
            setDemoShares((prev) => ({
              ...prev,
              [token]: { snapshot, expiresAt, createdAt: new Date().toISOString() },
            }));
          }}
        />
      ) : (
        <>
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
                Your ride list is empty. Open any route and tap <strong>Add to My list</strong> to queue your next rides in order with private notes, or switch to <strong>Trip planner</strong> to build a multi-day itinerary.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'center' }}>
                <Link to="/search" className="btn btn-primary">
                  Explore routes
                </Link>
                <button type="button" className="btn btn-secondary" onClick={() => switchTab('trips')}>
                  Open trip planner
                </button>
              </div>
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
                        ) : personalScope.active && personalScope.loading ? (
                          <>
                            <div className="queue-route-unavailable">Loading route details…</div>
                            <div className="queue-route-meta">
                              Fetching summary for your queued ride.
                            </div>
                          </>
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
        </>
      )}
    </div>
  );
}
