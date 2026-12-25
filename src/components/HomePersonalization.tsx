import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Bike,
  Bookmark,
  ChevronDown,
  Compass,
  EyeOff,
  ListOrdered,
  LocateFixed,
  Navigation,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  Undo2,
} from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { RouteImage } from './RouteImage';
import { formatSurfaceDifficulty, normalizeDisplayText } from '../lib/artwork';
import { fromKmLimit, toKmLimit } from '../lib/explore';
import { EXPLORE_ALLOWED_TAGS, loadExplorePrefs } from '../lib/explorePreferences';
import { formatDistance, formatDuration } from '../lib/geo';
import { HOME_RADIUS_KM } from '../lib/nearby';
import {
  buildRecommendations,
  buildResumeSummary,
  evaluateBikeCompatibility,
  type BikeCompatibility,
  type RecommendationFilters,
} from '../lib/recommendations';
import { buildSavedRideDigest } from '../lib/rideDigest';
import { useRiderPrefs } from '../lib/useRiderPrefs';
import { useSavedRideDigest } from '../lib/useSavedRideDigest';
import type { DistanceUnit, RouteItem, RouteTag, SurfaceType } from '../types';
import './RiderExperience.css';

type SuggestionSurfaceFilter = 'all' | Exclude<SurfaceType, 'unknown'>;
type SuggestionDifficultyFilter = 'all' | Exclude<RouteItem['difficulty'], 'Unknown'>;

const SURFACE_OPTIONS: ReadonlyArray<{ value: SuggestionSurfaceFilter; label: string }> = [
  { value: 'all', label: 'All surfaces' },
  { value: 'paved', label: 'Paved' },
  { value: 'mixed', label: 'Mixed' },
  { value: 'gravel', label: 'Gravel' },
];

const DIFFICULTY_OPTIONS: ReadonlyArray<{ value: SuggestionDifficultyFilter; label: string }> = [
  { value: 'all', label: 'All difficulties' },
  { value: 'Easy', label: 'Easy' },
  { value: 'Moderate', label: 'Moderate' },
  { value: 'Technical', label: 'Technical' },
  { value: 'Backcountry', label: 'Backcountry' },
];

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
  const filterIdPrefix = useId();
  const [surfaceFilter, setSurfaceFilter] = useState<SuggestionSurfaceFilter>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<SuggestionDifficultyFilter>('all');
  const [selectedTag, setSelectedTag] = useState<RouteTag | 'all'>('all');
  const [maxRouteKm, setMaxRouteKm] = useState<number | null>(null);
  const [maxDistanceDraft, setMaxDistanceDraft] = useState('');
  const [maxDistanceUnit, setMaxDistanceUnit] = useState<DistanceUnit>(distanceUnit);
  const [includeCompleted, setIncludeCompleted] = useState(false);

  const maxDistanceInputValue =
    maxDistanceUnit === distanceUnit
      ? maxDistanceDraft
      : maxRouteKm !== null
        ? fromKmLimit(maxRouteKm, distanceUnit, 2)
        : '';

  const recommendationFilters = useMemo<RecommendationFilters>(
    () => ({
      surface: surfaceFilter,
      difficulty: difficultyFilter,
      requiredTags: selectedTag === 'all' ? undefined : [selectedTag],
      maxRouteKm,
      includeCompleted,
    }),
    [surfaceFilter, difficultyFilter, selectedTag, maxRouteKm, includeCompleted],
  );

  const activeFilterCount =
    (surfaceFilter !== 'all' ? 1 : 0) +
    (difficultyFilter !== 'all' ? 1 : 0) +
    (selectedTag !== 'all' ? 1 : 0) +
    (maxRouteKm !== null ? 1 : 0) +
    (includeCompleted ? 1 : 0);
  const hasActiveFilters = activeFilterCount > 0;

  const handleClearFilters = () => {
    setSurfaceFilter('all');
    setDifficultyFilter('all');
    setSelectedTag('all');
    setMaxRouteKm(null);
    setMaxDistanceDraft('');
    setMaxDistanceUnit(distanceUnit);
    setIncludeCompleted(false);
  };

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
        completedIds,
        origin: activeLocation?.coords ?? null,
        explorePrefs,
      }),
    [queue.items, state.routes, favoriteIds, completedIds, activeLocation, explorePrefs],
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
        filters: recommendationFilters,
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
      recommendationFilters,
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

  const radiusLabel = formatDistance(HOME_RADIUS_KM, distanceUnit, 0);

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
        ? includeCompleted
          ? `Ranked from your Favorites (${recommendations.favoriteSignalCount}) and My list (${recommendations.queueSignalCount}) within ${radiusLabel}. Completed rides are included. Queued rides stay out.`
          : `Ranked from your Favorites (${recommendations.favoriteSignalCount}) and My list (${recommendations.queueSignalCount}) within ${radiusLabel}. Queued and completed rides stay out of this section.`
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
                  {resume.nextRoute ? (
                    <span className="tabular">
                      #{resume.nextPosition} of {resume.queueTotalCount}
                    </span>
                  ) : resume.queueTotalCount > 0 ? (
                    <span className="tabular">
                      {resume.queueTotalCount} saved
                    </span>
                  ) : null}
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
                    {resume.completedCount > 0 && (
                      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                        {resume.completedCount} completed {resume.completedCount === 1 ? 'ride stays' : 'rides stay'} in My list and {resume.completedCount === 1 ? 'is' : 'are'} skipped here.
                      </p>
                    )}
                    {resume.unavailableCount > 0 && (
                      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                        {resume.unavailableCount} queued {resume.unavailableCount === 1 ? 'route is' : 'routes are'} currently unavailable.
                      </p>
                    )}
                  </>
                ) : resume.queueTotalCount === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    Your ordered ride queue is empty. Add a route to keep your next ride ready here.
                  </p>
                ) : resume.completedCount > 0 && resume.unavailableCount === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    All {resume.queueTotalCount} queued {resume.queueTotalCount === 1 ? 'ride is' : 'rides are'} completed. Your My list order is unchanged.
                  </p>
                ) : resume.unavailableCount > 0 && resume.completedCount === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    All {resume.queueTotalCount} queued {resume.queueTotalCount === 1 ? 'route is' : 'routes are'} currently unavailable. Your My list order is unchanged.
                  </p>
                ) : (
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    All {resume.queueTotalCount} queued rides are either completed ({resume.completedCount}) or unavailable ({resume.unavailableCount}). Your My list order is unchanged.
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
                  <>
                    {resume.queueTotalCount > 0 && (
                      <Link to="/my-list" className="btn btn-secondary btn-sm">
                        Manage My list
                      </Link>
                    )}
                    <Link to="/search" className="btn btn-secondary btn-sm">
                      Find your next ride
                    </Link>
                  </>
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

          {recommendations.hasOrigin && (
            <details className="rec-filters">
              <summary className="rec-filters-summary">
                <span className="rec-filters-summary-label">
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>Filters</span>
                  {hasActiveFilters && (
                    <span className="rec-filters-count tabular" aria-label={`${activeFilterCount} active`}>
                      {activeFilterCount}
                    </span>
                  )}
                  <ChevronDown size={14} className="rec-filters-chevron" aria-hidden="true" />
                </span>
                {hasActiveFilters && (
                  <span className="rec-filters-summary-meta tabular" role="status" aria-live="polite">
                    {recommendations.eligibleCount === 0
                      ? 'No matches'
                      : recommendations.eligibleCount > recommendations.items.length
                        ? `${recommendations.items.length} of ${recommendations.eligibleCount} shown`
                        : `${recommendations.eligibleCount} ${recommendations.eligibleCount === 1 ? 'match' : 'matches'}`}
                  </span>
                )}
              </summary>

              <div className="rec-filters-panel">
                <div className="rec-filters-grid">
                  <label className="rec-filter-field" htmlFor={`${filterIdPrefix}-surface`}>
                    <span className="rec-filter-label">Surface</span>
                    <select
                      id={`${filterIdPrefix}-surface`}
                      className="rec-filter-control"
                      value={surfaceFilter}
                      onChange={(e) => setSurfaceFilter(e.target.value as SuggestionSurfaceFilter)}
                    >
                      {SURFACE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="rec-filter-field" htmlFor={`${filterIdPrefix}-difficulty`}>
                    <span className="rec-filter-label">Difficulty</span>
                    <select
                      id={`${filterIdPrefix}-difficulty`}
                      className="rec-filter-control"
                      value={difficultyFilter}
                      onChange={(e) => setDifficultyFilter(e.target.value as SuggestionDifficultyFilter)}
                    >
                      {DIFFICULTY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="rec-filter-field" htmlFor={`${filterIdPrefix}-tag`}>
                    <span className="rec-filter-label">Tag</span>
                    <select
                      id={`${filterIdPrefix}-tag`}
                      className="rec-filter-control"
                      value={selectedTag}
                      onChange={(e) => setSelectedTag(e.target.value as RouteTag | 'all')}
                    >
                      <option value="all">All tags</option>
                      {EXPLORE_ALLOWED_TAGS.map((tag) => (
                        <option key={tag} value={tag}>
                          {tag.charAt(0).toUpperCase() + tag.slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="rec-filter-field" htmlFor={`${filterIdPrefix}-max-distance`}>
                    <span className="rec-filter-label">Max distance ({distanceUnit})</span>
                    <input
                      id={`${filterIdPrefix}-max-distance`}
                      className="rec-filter-control tabular"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      step="any"
                      placeholder="No limit"
                      value={maxDistanceInputValue}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setMaxDistanceDraft(raw);
                        setMaxDistanceUnit(distanceUnit);
                        setMaxRouteKm(toKmLimit(raw, distanceUnit));
                      }}
                    />
                  </label>
                </div>

                <div className="rec-filters-footer">
                  <label className="rec-filter-check" htmlFor={`${filterIdPrefix}-include-completed`}>
                    <input
                      id={`${filterIdPrefix}-include-completed`}
                      type="checkbox"
                      checked={includeCompleted}
                      onChange={(e) => setIncludeCompleted(e.target.checked)}
                    />
                    <span>Include completed rides</span>
                  </label>

                  <div className="rec-filters-actions">
                    <span className="rec-filters-scope tabular">
                      {hasActiveFilters
                        ? recommendations.eligibleCount === 0
                          ? `0 matching routes within ${radiusLabel}`
                          : recommendations.eligibleCount > recommendations.items.length
                            ? `Showing ${recommendations.items.length} of ${recommendations.eligibleCount} matches`
                            : `${recommendations.eligibleCount} ${recommendations.eligibleCount === 1 ? 'match' : 'matches'}`
                        : `Within ${radiusLabel} · queued excluded`}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleClearFilters}
                      disabled={!hasActiveFilters}
                    >
                      Clear all filters
                    </button>
                  </div>
                </div>
              </div>
            </details>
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
                {hasActiveFilters
                  ? `No suggestions match your active ${activeFilterCount === 1 ? 'filter' : `${activeFilterCount} filters`} within ${radiusLabel} of ${activeLocation?.label ?? 'your origin'}.${
                      recommendations.hiddenDismissedCount > 0
                        ? ` ${recommendations.hiddenDismissedCount} nearby ${recommendations.hiddenDismissedCount === 1 ? 'route is' : 'routes are'} hidden by your preferences.`
                        : ''
                    }`
                  : recommendations.hiddenDismissedCount > 0
                    ? `You hid ${recommendations.hiddenDismissedCount} nearby ${recommendations.hiddenDismissedCount === 1 ? 'route' : 'routes'}. Reset suggestions to see them again.`
                    : `No unseen, unqueued routes remain within ${radiusLabel} of ${activeLocation?.label ?? 'your origin'}.`}
              </p>
              <div className="resume-actions">
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleClearFilters}
                  >
                    Clear all filters
                  </button>
                )}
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
