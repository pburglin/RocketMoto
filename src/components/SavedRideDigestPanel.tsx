import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff, Check, CheckCheck, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { formatDateShort } from '../lib/geo';
import { buildSavedRideDigest } from '../lib/rideDigest';
import { useConditionClock } from '../lib/useConditionClock';
import { useRiderPrefs } from '../lib/useRiderPrefs';
import { useSavedRideDigest } from '../lib/useSavedRideDigest';
import './RiderExperience.css';

export function SavedRideDigestPanel() {
  const { state, activeUser, activityMap, notify } = useApp();
  const { queue } = useRideQueue();
  const {
    prefs,
    loading,
    saving,
    error,
    setDigestEnabled,
    toggleDigestMuteRoute,
    markDigestEventsRead,
  } = useRiderPrefs();

  if (!activeUser) return null;

  return (
    <SavedRideDigestPanelInner
      key={activeUser.id}
      userId={activeUser.id}
      routes={state.routes}
      favoriteIds={state.bookmarks[activeUser.id] ?? []}
      queueRouteIds={queue.items.map((item) => item.routeId)}
      activityMap={activityMap}
      digestPrefs={prefs.digest}
      loading={loading}
      saving={saving}
      error={error}
      setDigestEnabled={setDigestEnabled}
      toggleDigestMuteRoute={toggleDigestMuteRoute}
      markDigestEventsRead={markDigestEventsRead}
      notify={notify}
    />
  );
}

function SavedRideDigestPanelInner({
  userId,
  routes,
  favoriteIds,
  queueRouteIds,
  activityMap,
  digestPrefs,
  loading,
  saving,
  error,
  setDigestEnabled,
  toggleDigestMuteRoute,
  markDigestEventsRead,
  notify,
}: {
  userId: string;
  routes: ReturnType<typeof useApp>['state']['routes'];
  favoriteIds: string[];
  queueRouteIds: string[];
  activityMap: ReturnType<typeof useApp>['activityMap'];
  digestPrefs: ReturnType<typeof useRiderPrefs>['prefs']['digest'];
  loading: boolean;
  saving: boolean;
  error: string | null;
  setDigestEnabled: (enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
  toggleDigestMuteRoute: (routeId: string) => Promise<{ ok: boolean; error?: string }>;
  markDigestEventsRead: (eventIds: string[]) => Promise<{ ok: boolean; error?: string }>;
  notify: (message: string) => void;
}) {
  const trackedRouteIds = useMemo(
    () => Array.from(new Set([...favoriteIds, ...queueRouteIds])),
    [favoriteIds, queueRouteIds],
  );

  const sources = useSavedRideDigest({
    userId,
    enabled: digestPrefs.enabled && !loading,
    trackedRouteIds,
  });

  const authMismatch =
    sources.conditionsStatus === 'auth_mismatch' ||
    sources.trackStatus === 'auth_mismatch';

  const conditionNowMs = useConditionClock(authMismatch ? undefined : sources.conditions);

  const digest = useMemo(
    () =>
      buildSavedRideDigest({
        routes,
        favoriteIds,
        queueRouteIds,
        conditions: authMismatch ? [] : sources.conditions,
        trackEvidence: authMismatch ? [] : sources.trackEvidence,
        activityMap: authMismatch ? {} : activityMap,
        digestPrefs,
        nowMs: conditionNowMs,
      }),
    [
      routes,
      favoriteIds,
      queueRouteIds,
      sources.conditions,
      sources.trackEvidence,
      authMismatch,
      activityMap,
      digestPrefs,
      conditionNowMs,
    ],
  );

  const mutedRouteEntries = useMemo(
    () =>
      digestPrefs.mutedRouteIds.map((id) => {
        const match = routes.find((r) => r.id === id);
        return { id, title: match?.shortTitle || match?.title || id };
      }),
    [digestPrefs.mutedRouteIds, routes],
  );

  const handleToggleDigest = async (enabled: boolean) => {
    const res = await setDigestEnabled(enabled);
    if (res.ok) notify(enabled ? 'Saved ride updates enabled' : 'Saved ride updates turned off');
    else if (res.error) notify(res.error);
  };

  const handleMarkRead = async (eventId: string) => {
    const res = await markDigestEventsRead([eventId]);
    if (!res.ok && res.error) notify(res.error);
  };

  const handleMarkAllRead = async () => {
    const unreadIds = digest.events.filter((e) => !e.isRead).map((e) => e.id);
    if (unreadIds.length === 0) return;
    const res = await markDigestEventsRead(unreadIds);
    if (res.ok) notify('Marked all updates as read');
    else if (res.error) notify(res.error);
  };

  const handleMuteToggle = async (routeId: string, title: string, currentlyMuted: boolean) => {
    const res = await toggleDigestMuteRoute(routeId);
    if (res.ok) {
      notify(currentlyMuted ? `Unmuted updates for ${title}` : `Muted updates for ${title}`);
    } else if (res.error) {
      notify(res.error);
    }
  };

  const showEvents = !loading && !sources.loading && !authMismatch;

  return (
    <section id="ride-updates" className="panel" style={{ display: 'grid', gap: '1rem', minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div>
          <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            {digest.enabled ? (
              <Bell size={18} color="var(--course)" aria-hidden="true" />
            ) : (
              <BellOff size={18} color="var(--ink-dim)" aria-hidden="true" />
            )}
            Saved ride updates
            {digest.enabled && showEvents && digest.unreadCount > 0 && (
              <span className="fit-pill fit-pill-caution tabular">{digest.unreadCount} unread</span>
            )}
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Opt-in digest of approved active condition reports and recorded track updates across your Favorites and My list ({digest.trackedRouteCount} tracked).
          </p>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem', fontWeight: 600, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={digest.enabled}
            disabled={loading || saving}
            onChange={(e) => void handleToggleDigest(e.target.checked)}
            style={{ width: 17, height: 17, accentColor: 'var(--accent)' }}
          />
          <span>{digest.enabled ? 'On' : 'Off'}</span>
        </label>
      </div>

      {error && (
        <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--warn)' }}>
          {error}
        </p>
      )}

      {!digest.enabled ? (
        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-dim)' }}>
          Turn on updates above to review material changes to your saved and queued rides here.
        </p>
      ) : (
        <>
          {sources.truncated && (
            <p role="note" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-dim)' }}>
              Checking the first {sources.trackedCountQueried} of {sources.trackedCountRequested} tracked routes.
            </p>
          )}

          {authMismatch && (
            <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--warn)' }}>
              Session changed while loading updates. Please sign in again to view saved ride updates.
            </p>
          )}

          {!authMismatch && sources.conditionsStatus === 'unavailable' && (
            <p role="note" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-dim)' }}>
              Live condition alerts are unavailable until the <code>route_conditions</code> migration is applied. No private reports are shown here.
            </p>
          )}

          {!authMismatch && sources.conditionsStatus === 'demo' && (
            <p role="note" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-dim)' }}>
              Demo mode does not connect to the live <code>route_conditions</code> feed. Private demo reports are excluded from updates.
            </p>
          )}

          {!authMismatch && sources.conditionsStatus === 'error' && (
            <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--warn)' }}>
              {sources.error ?? 'Could not load public condition updates right now.'}
            </p>
          )}

          {!authMismatch && (sources.trackStatus === 'unavailable' || sources.trackStatus === 'error') && (
            <p role="note" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-dim)' }}>
              Track verification change feed is currently unavailable; generic saves are not treated as track updates.
            </p>
          )}

          {sources.loading ? (
            <p role="status" style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-dim)' }}>
              Checking saved ride updates…
            </p>
          ) : showEvents ? (
            <>
              {digest.unreadCount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleMarkAllRead()}
                    disabled={saving}
                  >
                    <CheckCheck size={14} aria-hidden="true" />
                    Mark all read
                  </button>
                </div>
              )}

              {digest.events.length > 0 ? (
                <div className="digest-list">
                  {digest.events.map((evt) => (
                    <article
                      key={evt.id}
                      className={`digest-item${!evt.isRead ? ' unread' : ''}${evt.severity === 'high' ? ' high' : ''}`}
                    >
                      <div className="digest-item-head">
                        <div style={{ minWidth: 0 }}>
                          <h3 className="digest-item-title">{evt.title}</h3>
                          <div className="digest-item-meta tabular">
                            {evt.source}
                            {evt.timestamp ? ` · ${formatDateShort(evt.timestamp)}` : ''}
                            {evt.isRead ? ' · Read' : ' · Unread'}
                          </div>
                        </div>
                      </div>
                      <p className="digest-item-summary">{evt.summary}</p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                        <Link to={evt.href} className="btn btn-secondary btn-sm">
                          Open section
                        </Link>
                        {!evt.isRead && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => void handleMarkRead(evt.id)}
                            disabled={saving}
                          >
                            <Check size={13} aria-hidden="true" />
                            Mark read
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleMuteToggle(evt.routeId, evt.routeTitle, false)}
                          disabled={saving}
                          aria-label={`Mute updates for ${evt.routeTitle}`}
                        >
                          <VolumeX size={13} aria-hidden="true" />
                          Mute route
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-dim)' }}>
                  No new approved condition reports or recorded track updates on your active saved routes.
                </p>
              )}
            </>
          ) : null}

          {mutedRouteEntries.length > 0 && (
            <div className="digest-muted-row">
              <span>Muted routes:</span>
              {mutedRouteEntries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleMuteToggle(entry.id, entry.title, true)}
                  disabled={saving}
                >
                  <Volume2 size={13} aria-hidden="true" />
                  <span>Unmute {entry.title}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <p className="rider-privacy-note" style={{ marginTop: 0 }}>
        <ShieldCheck size={14} aria-hidden="true" />
        <span>Private reports, moderation notes, and notes from My list or completions are never included in updates.</span>
      </p>
    </section>
  );
}
