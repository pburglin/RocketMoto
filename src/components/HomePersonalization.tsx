import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Bike,
  Bookmark,
  Compass,
  EyeOff,
  ListOrdered,
  LocateFixed,
  Navigation,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  Undo2,
} from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { RouteImage } from './RouteImage';
import { formatSurfaceDifficulty, normalizeDisplayText } from '../lib/artwork';
import { loadExplorePrefs } from '../lib/explorePreferences';
import { formatDistance, formatDuration } from '../lib/geo';
import { HOME_RADIUS_KM, HOME_RADIUS_MILES } from '../lib/nearby';
import {
  buildRecommendations,
  buildResumeSummary,
  evaluateBikeCompatibility,
  type BikeCompatibility,
} from '../lib/recommendations';
import { buildSavedRideDigest } from '../lib/rideDigest';
import { useRiderPrefs } from '../lib/useRiderPrefs';
import { useSavedRideDigest } from '../lib/useSavedRideDigest';
import type { RouteItem, SurfaceType } from '../types';
import './RiderExperience.css';

interface HomePersonalizationProps {
  onRequestGps: () => void;
  gpsLoading: boolean;
}

function fitPillClass(status: BikeCompatibility['status']): string {
  if (status === 'great') return 'fit-pill fit-pill-great';
  if (status === 'good') return 'fit-pill fit-pill-good';
  if (status === 'caution') return 'fit-pill fit-pill-caution';
  return 'fit-pill fit-pill-mismatch';
}

/**
 * Signed-in Home experience for RM-104 (recommendations), RM-105 (resume),
 * and RM-106 (controls & privacy). Never renders for guests, and keys inner
 * component state by rider ID so account switches wipe transient UI cleanly.
 */
export function HomePersonalization(props: HomePersonalizationProps) {
  const { activeUser } = useApp();
  if (!activeUser) return null;
  return <HomePersonalizationInner key={activeUser.id} userId={activeUser.id} {...props} />;
}

function HomePersonalizationInner({
  userId,
  onRequestGps,
  gpsLoading,
}: HomePersonalizationProps & { userId: string }) {
  const { state, distanceUnit, activeLocation, activityMap, notify } = useApp();
  const { queue } = useRideQueue();
  const {
    prefs,
    activeBike,
    loading: prefsLoading,
    saving: prefsSaving,
    error: prefsError,
    setPersonalizationEnabled,
    dismissRoute,
    undoDismissRoute,
    resetSuggestions,
  } = useRiderPrefs();

  const [lastDismissed, setLastDismissed] = useState<{ routeId: string; title: string } | null>(null);

  const favoriteIds = useMemo(() => state.bookmarks[userId] ?? [], [state.bookmarks, userId]);
  const queueRouteIds = useMemo(() => queue.items.map((item) => item.routeId), [queue.items]);
  const completedIds = useMemo(
    () => state.completions.filter((c) => c.userId === userId).map((c) => c.routeId),
    [state.completions, userId],
  );

  // Scoped strictly to this signed-in rider's Explore history (never guest or other user).
  const explorePrefs = useMemo(() => loadExplorePrefs(userId), [userId]);

  const resume = useMemo(
    () =>
      buildResumeSummary({
        queueItems: queue.items,
        routes: state.routes,
        favoriteIds,
        origin: activeLocation?.coords ?? null,
        explorePrefs,
      }),
    [queue.items, state.routes, favoriteIds, activeLocation, explorePrefs],
  );

  const recommendations = useMemo(
    () =>
      buildRecommendations({
        routes: state.routes,
        origin: activeLocation?.coords ?? null,
        favoriteIds,
        queueRouteIds,
        completedIds,
        activityMap,
        prefs,
        activeBike,
        distanceUnit,
        radiusKm: HOME_RADIUS_KM,
        limit: 6,
      }),
    [
      state.routes,
      activeLocation,
      favoriteIds,
      queueRouteIds,
      completedIds,
      activityMap,
      prefs,
      activeBike,
      distanceUnit,
    ],
  );

  const trackedRouteIds = useMemo(
    () => Array.from(new Set([...favoriteIds, ...queueRouteIds])),
    [favoriteIds, queueRouteIds],
  );

  const digestSources = useSavedRideDigest({
    userId,
    enabled: prefs.digest.enabled && !prefsLoading,
    trackedRouteIds,
  });

  const digestAuthMismatch =
    digestSources.conditionsStatus === 'auth_mismatch' ||
    digestSources.trackStatus === 'auth_mismatch';

  const digest = useMemo(
    () =>
      buildSavedRideDigest({
        routes: state.routes,
        favoriteIds,
        queueRouteIds,
        conditions: digestAuthMismatch ? [] : digestSources.conditions,
        trackEvidence: digestAuthMismatch ? [] : digestSources.trackEvidence,
        activityMap: digestAuthMismatch ? {} : activityMap,
        digestPrefs: prefs.digest,
      }),
    [
      state.routes,
      favoriteIds,
      queueRouteIds,
      digestSources.conditions,
      digestSources.trackEvidence,
      digestAuthMismatch,
      activityMap,
      prefs.digest,
    ],
  );

  const nextRouteCompatibility = useMemo(() => {
    if (!resume.nextRoute || !activeBike) return null;
    return evaluateBikeCompatibility(resume.nextRoute, activeBike, distanceUnit);
  }, [resume.nextRoute, activeBike, distanceUnit]);

  const radiusLabel = distanceUnit === 'mi' ? `${HOME_RADIUS_MILES} mi` : `${HOME_RADIUS_KM} km`;

  const handleDismiss = async (route: RouteItem) => {
    const surface: Exclude<SurfaceType, 'unknown'> | undefined =
      route.surface === 'unknown' ? undefined : route.surface;
    const res = await dismissRoute(route.id, { surface, tags: route.tags });
    if (res.ok) {
      setLastDismissed({ routeId: route.id, title: normalizeDisplayText(route.shortTitle || route.title) });
      notify('We will show fewer rides like this');
    } else if (res.error) {
      notify(res.error);
    }
  };

  const handleUndo = async () => {
    if (!lastDismissed) return;
    const res = await undoDismissRoute(lastDismissed.routeId);
    if (res.ok) {
      setLastDismissed(null);
      notify('Suggestion restored');
    } else if (res.error) {
      notify(res.error);
    }
  };

  const handleReset = async () => {
    const res = await resetSuggestions();
    if (res.ok) {
      setLastDismissed(null);
      notify('Suggestions reset. Favorites and My list were not changed.');
    } else if (res.error) {
      notify(res.error);
    }
  };

  const handleTogglePersonalization = async () => {
    const next = !prefs.personalizationEnabled;
    const res = await setPersonalizationEnabled(next);
    if (res.ok) {
      notify(next ? 'Personalization turned on' : 'Personalization paused — showing local picks');
    } else if (res.error) {
      notify(res.error);
    }
  };

  const sectionTitle =
    recommendations.mode === 'personalized'
      ? 'Recommended for you'
      : recommendations.mode === 'personalization-off'
        ? 'Local picks near you'
        : 'Local picks to get started';

  const sectionSubtitle =
    recommendations.mode === 'needs-origin'
      ? `Set a starting city, ZIP code, or use current location to see suggestions within ${radiusLabel}.`
      : recommendations.mode === 'personalized'
        ? `Ranked from your Favorites (${recommendations.favoriteSignalCount}) and My list (${recommendations.queueSignalCount}) within ${radiusLabel}. Queued and completed rides stay out of this section.`
        : recommendations.mode === 'personalization-off'
          ? `Personalization is turned off. Showing neutral local picks within ${radiusLabel} of ${activeLocation?.label ?? 'your origin'}.`
          : `Save Favorites or add rides to My list to personalize suggestions. Showing local picks within ${radiusLabel}.`;

  return (
    <>
      {/* RM-105: Pick up where I left off */}
      <section className="rider-band" aria-label="Pick up where I left off">
        <div className="container">
          <div className="rider-band-header">
            <div>
              <p className="rider-eyebrow">Your ride desk</p>
              <h2 className="section-title" style={{ margin: 0 }}>Pick up where I left off</h2>
            </div>
            <div className="rider-controls-row">
              {activeBike ? (
                <Link to="/profile#garage" className="rider-bike-chip">
                  <Bike size={14} aria-hidden="true" />
                  <span>{activeBike.name}</span>
                </Link>
              ) : (
                <Link to="/profile#garage" className="btn btn-ghost btn-sm">
                  <Bike size={14} aria-hidden="true" />
                  Add a bike
                </Link>
              )}
              {digest.enabled && (
                <Link to="/profile#ride-updates" className="btn btn-secondary btn-sm">
                  <Bell size={14} aria-hidden="true" />
                  <span>
                    Updates{!digestSources.loading && !digestAuthMismatch && digest.unreadCount > 0 ? ` (${digest.unreadCount})` : ''}
                  </span>
                </Link>
              )}
            </div>
          </div>

          <div className="resume-grid">
            {/* Next ride in My List */}
            <article className="resume-card">
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                <div className="resume-card-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <ListOrdered size={14} aria-hidden="true" />
                    Next in My list
                  </span>
                  {resume.nextRoute && (
                    <span className="tabular">
                      #{resume.nextPosition} of {resume.queueTotalCount}
                    </span>
                  )}
                </div>

                {resume.nextRoute ? (
                  <>
                    <h3 className="resume-card-title">
                      <Link to={`/routes/${resume.nextRoute.id}`}>
                        {normalizeDisplayText(resume.nextRoute.title)}
                      </Link>
                    </h3>
                    <div className="resume-card-meta tabular">
                      <span>{formatDistance(resume.nextRoute.distanceKm, distanceUnit)}</span>
                      <span>{formatDuration(resume.nextRoute.durationMinutes)}</span>
                      {formatSurfaceDifficulty(resume.nextRoute.surface, resume.nextRoute.difficulty) && (
                        <span>
                          {formatSurfaceDifficulty(resume.nextRoute.surface, resume.nextRoute.difficulty)}
                        </span>
                      )}
                      {resume.nextDistanceFromUserKm !== null && (
                        <span style={{ color: 'var(--course)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Navigation size={12} aria-hidden="true" />
                          {formatDistance(resume.nextDistanceFromUserKm, distanceUnit, 0)} to start
                        </span>
                      )}
                    </div>
                    {nextRouteCompatibility && (
                      <div>
                        <span className={fitPillClass(nextRouteCompatibility.status)}>
                          <Bike size={12} aria-hidden="true" />
                          {nextRouteCompatibility.summary}
                        </span>
                      </div>
                    )}
                    {resume.unavailableCount > 0 && (
                      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                        {resume.unavailableCount} queued {resume.unavailableCount === 1 ? 'route is' : 'routes are'} currently unavailable.
                      </p>
                    )}
                  </>
                ) : (
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    Your ordered ride queue is empty. Add a route to keep your next ride ready here.
                  </p>
                )}
              </div>

              <div className="resume-actions">
                {resume.nextRoute ? (
                  <>
                    <Link to={`/routes/${resume.nextRoute.id}`} className="btn btn-primary btn-sm">
                      Open route
                    </Link>
                    <Link to="/my-list" className="btn btn-secondary btn-sm">
                      Manage My list
                    </Link>
                  </>
                ) : (
                  <Link to="/search" className="btn btn-secondary btn-sm">
                    Find your next ride
                  </Link>
                )}
              </div>
            </article>

            {/* Quick access to Favorites */}
            <article className="resume-card">
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                <div className="resume-card-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Bookmark size={14} aria-hidden="true" />
                    Favorites
                  </span>
                  <span className="tabular">{resume.favoritesCount}</span>
                </div>

                {resume.favoritePreviews.length > 0 ? (
                  <ul className="resume-preview-list">
                    {resume.favoritePreviews.map((fav) => (
                      <li key={fav.id}>
                        <Link to={`/routes/${fav.id}`} className="resume-preview-link">
                          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {normalizeDisplayText(fav.title)}
                          </span>
                          <span aria-hidden="true" style={{ color: 'var(--course)', fontSize: '0.75rem' }}>→</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    Bookmark routes you love to build quick access and sharpen recommendations.
                  </p>
                )}
              </div>

              <div className="resume-actions">
                <Link to="/favorites" className="btn btn-secondary btn-sm">
                  View Favorites
                </Link>
              </div>
            </article>

            {/* Return to last Explore search */}
            <article className="resume-card">
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                <div className="resume-card-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Compass size={14} aria-hidden="true" />
                    Last Explore search
                  </span>
                </div>

                {resume.lastExploreLink ? (
                  <>
                    <h3 className="resume-card-title" style={{ fontSize: '1.15rem' }}>
                      {resume.lastExploreLink.label}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                      Jump back to the filters and origin from your last Explore session.
                    </p>
                  </>
                ) : (
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    Search by surface, tags, distance, or map area in Explore.
                  </p>
                )}
              </div>

              <div className="resume-actions">
                <Link
                  to={resume.lastExploreLink?.href ?? '/search'}
                  className="btn btn-secondary btn-sm"
                >
                  {resume.lastExploreLink ? 'Return to Explore' : 'Open Explore'}
                </Link>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* RM-104 & RM-106: Recommendations + Personalization controls */}
      <section className="rider-band-alt" aria-label="Route recommendations and personalization controls">
        <div className="container">
          <div className="rider-band-header">
            <div>
              <p className="rider-eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                {recommendations.mode === 'personalized' ? (
                  <Sparkles size={13} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={13} aria-hidden="true" />
                )}
                {recommendations.mode === 'personalized'
                  ? 'Personalized · Explained by your signals'
                  : recommendations.mode === 'personalization-off'
                    ? 'Personalization paused'
                    : 'Local picks'}
              </p>
              <h2 className="section-title" style={{ margin: 0 }}>{sectionTitle}</h2>
              <p className="rider-subcopy">{sectionSubtitle}</p>
            </div>

            <div className="rider-controls-row">
              <button
                type="button"
                className={`btn btn-sm ${prefs.personalizationEnabled ? 'btn-secondary' : 'btn-primary'}`}
                onClick={() => void handleTogglePersonalization()}
                disabled={prefsLoading || prefsSaving}
                aria-pressed={prefs.personalizationEnabled}
              >
                {prefs.personalizationEnabled ? <EyeOff size={14} aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
                <span>
                  {prefs.personalizationEnabled ? 'Personalization: On' : 'Personalization: Off'}
                </span>
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleReset()}
                disabled={
                  prefsLoading ||
                  prefsSaving ||
                  (prefs.dismissedRouteIds.length === 0 && prefs.personalizationEnabled)
                }
                title="Clears dismissed routes and suggestion tuning without erasing Favorites or My list"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reset suggestions</span>
              </button>
            </div>
          </div>

          {prefsError && (
            <div className="rider-inline-banner" role="alert">
              <span style={{ color: 'var(--warn)' }}>{prefsError}</span>
            </div>
          )}

          {lastDismissed && (
            <div className="rider-inline-banner" role="status" aria-live="polite">
              <span>
                Hidden <strong>{lastDismissed.title}</strong> from suggestions.
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleUndo()}
                disabled={prefsSaving}
              >
                <Undo2 size={14} aria-hidden="true" />
                Undo
              </button>
            </div>
          )}

          {!recommendations.hasOrigin ? (
            <div className="panel" style={{ display: 'grid', gap: '0.75rem', justifyItems: 'start' }}>
              <p style={{ margin: 0, color: 'var(--ink-muted)', maxWidth: '58ch' }}>
                Allow location access or enter a city or ZIP code in the origin bar above to unlock nearby recommendations.
              </p>
              <div className="resume-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onRequestGps}
                  disabled={gpsLoading}
                >
                  <LocateFixed size={14} aria-hidden="true" />
                  <span>{gpsLoading ? 'Locating...' : 'Near me'}</span>
                </button>
                <Link to="/search" className="btn btn-ghost btn-sm">
                  Browse Explore
                </Link>
              </div>
            </div>
          ) : recommendations.items.length > 0 ? (
            <div className="rec-grid">
              {recommendations.items.map(({ route, distanceFromUserKm, reasons, compatibility }) => {
                const displayTitle = normalizeDisplayText(route.title);
                const metaBadge = formatSurfaceDifficulty(route.surface, route.difficulty);
                return (
                  <article key={route.id} className="rec-card">
                    <Link
                      to={`/routes/${route.id}`}
                      className="rec-card-media"
                      aria-label={`Open ${displayTitle}`}
                    >
                      <RouteImage
                        route={route}
                        alt={displayTitle}
                        style={{ objectPosition: route.heroObjectPosition }}
                      />
                      {metaBadge && <span className="rec-card-badge">{metaBadge}</span>}
                    </Link>

                    <div className="rec-card-body">
                      <h3 className="rec-card-title">
                        <Link to={`/routes/${route.id}`}>{displayTitle}</Link>
                      </h3>

                      <div className="resume-card-meta tabular">
                        <span>{formatDistance(route.distanceKm, distanceUnit)}</span>
                        <span>{formatDuration(route.durationMinutes)}</span>
                        <span style={{ color: 'var(--course)' }}>
                          {formatDistance(distanceFromUserKm, distanceUnit, 0)} away
                        </span>
                      </div>

                      {compatibility && (
                        <div>
                          <span className={fitPillClass(compatibility.status)}>
                            <Bike size={12} aria-hidden="true" />
                            {compatibility.summary}
                          </span>
                        </div>
                      )}

                      <ul className="rec-reasons" aria-label={`Why ${displayTitle} is suggested`}>
                        {reasons.map((reason) => (
                          <li key={reason}>
                            <span className="rec-reason-dot" aria-hidden="true" />
                            <span>{reason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rec-card-footer">
                      <Link
                        to={`/routes/${route.id}`}
                        style={{
                          fontWeight: 700,
                          color: 'var(--course)',
                          fontSize: '0.78rem',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        View route
                      </Link>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handleDismiss(route)}
                        disabled={prefsSaving}
                        aria-label={`Fewer routes like ${displayTitle}`}
                      >
                        <ThumbsDown size={13} aria-hidden="true" />
                        <span>Fewer like this</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="panel" style={{ display: 'grid', gap: '0.75rem', justifyItems: 'start' }}>
              <p style={{ margin: 0, color: 'var(--ink-muted)', maxWidth: '58ch' }}>
                {recommendations.hiddenDismissedCount > 0
                  ? `You hid ${recommendations.hiddenDismissedCount} nearby ${recommendations.hiddenDismissedCount === 1 ? 'route' : 'routes'}. Reset suggestions to see them again.`
                  : `No unseen, unqueued routes remain within ${radiusLabel} of ${activeLocation?.label ?? 'your origin'}.`}
              </p>
              <div className="resume-actions">
                {recommendations.hiddenDismissedCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleReset()}
                    disabled={prefsSaving}
                  >
                    Reset suggestions
                  </button>
                )}
                <Link to="/search" className="btn btn-primary btn-sm">
                  Open Explore
                </Link>
              </div>
            </div>
          )}

          <p className="rider-privacy-note">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>
              Resetting suggestions never erases Favorites or My list. Private notes are never used for ranking or shown on Home.
            </span>
          </p>
        </div>
      </section>
    </>
  );
}
