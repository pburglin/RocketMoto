import { Link } from 'react-router-dom';
import { Bookmark, Check, ThumbsUp, Navigation } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteImage } from './RouteImage';
import { formatDistance, formatDuration, formatElevation } from '../lib/geo';
import { formatSurfaceDifficulty, normalizeDisplayText } from '../lib/artwork';
import { formatActivityLabel } from '../lib/nearby';
import { reconcileBriefingMetrics } from '../lib/rideBriefing';
import { assessRouteConfidence, isValidTrack } from '../lib/routeConfidence';
import type { ConditionSummary } from '../lib/routeConditions';
import type { ComputedRouteStats, LatLng, RouteActivityInfo, RouteItem } from '../types';
import '../styles/ride-briefing.css';

interface RouteCardProps {
  route: RouteItem;
  showEdit?: boolean;
  activity?: RouteActivityInfo;
  statsOverride?: ComputedRouteStats;
  roadGeometry?: LatLng[] | null;
  conditionSummary?: ConditionSummary | null;
}

export function RouteCard({
  route,
  showEdit = false,
  activity,
  statsOverride,
  roadGeometry = null,
  conditionSummary = null,
}: RouteCardProps) {
  const { distanceUnit, getRouteStats, activeUser } = useApp();
  const stats = statsOverride ?? getRouteStats(route);
  const isAuthor = activeUser?.id === route.createdBy;
  const metaBadge = formatSurfaceDifficulty(route.surface, route.difficulty);
  const activityLabel = formatActivityLabel(activity);
  const displayTitle = normalizeDisplayText(route.title);
  const displaySubtitle = normalizeDisplayText(route.subtitle);
  const displayRegion = normalizeDisplayText(route.region);
  const metrics = reconcileBriefingMetrics(route, null, stats.distanceFromUserKm);
  const hasLoadedGeometry = isValidTrack(roadGeometry);
  const confidence = hasLoadedGeometry ? assessRouteConfidence(route, roadGeometry) : null;
  const confClassName = confidence
    ? `rm-conf-card-badge rm-conf-card-badge--${
        confidence.tier === 'verified_track'
          ? 'verified'
          : confidence.tier === 'calculated_route'
            ? 'calc'
            : 'low'
      }`
    : 'rm-conf-card-badge';
  const confShortLabel = confidence
    ? confidence.tier === 'verified_track'
      ? 'Verified track'
      : confidence.tier === 'calculated_route'
        ? 'Calculated'
        : confidence.badgeLabel === 'Track mismatch'
          ? 'Track mismatch'
          : 'Unverified'
    : 'Check track';
  const confExplanation = confidence
    ? confidence.headline
    : 'Track geometry is not loaded in this summary view. Open route details to check saved track and verification status.';

  return (
    <article className="route-card">
      <Link
        to={`/routes/${route.id}`}
        className="route-card-media"
        aria-label={`Open route ${route.stageNumber}: ${displayTitle}`}
      >
        <RouteImage
          route={route}
          alt={displayRegion ? `${displayTitle} — ${displayRegion}` : displayTitle}
          style={{ objectPosition: route.heroObjectPosition }}
        />
        <span className="route-card-stage tabular">RTE {route.stageNumber}</span>
        {metaBadge && <span className="route-card-surface">{metaBadge}</span>}
      </Link>

      <div className="route-card-body">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', minWidth: 0 }}>
          <Link to={`/routes/${route.id}`} style={{ minWidth: 0 }}>
            <h3 className="route-card-title">{displayTitle}</h3>
          </Link>
        </div>

        {displaySubtitle && <p className="route-card-desc">{displaySubtitle}</p>}

        {route.tags.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {route.tags.slice(0, 4).map((tag) => (
              <span key={tag} className="tag-chip">
                {tag}
              </span>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
          <span
            className={confClassName}
            title={confExplanation}
            aria-label={`${confShortLabel}: ${confExplanation}`}
          >
            {confShortLabel}
          </span>
          {conditionSummary && conditionSummary.overallStatus === 'official_restriction' && (
            <span className="rm-cond-pill rm-cond-pill--official">Official alert</span>
          )}
          {conditionSummary && conditionSummary.overallStatus === 'community_observation' && (
            <span className="rm-cond-pill rm-cond-pill--community">
              {conditionSummary.freshCount} report{conditionSummary.freshCount === 1 ? '' : 's'}
            </span>
          )}
        </div>

        <div className="route-card-stats">
          <span>{formatDistance(metrics.rideDistanceKm, distanceUnit)}</span>
          <span>{formatDuration(metrics.rideDurationMinutes)}</span>
          {route.elevationGainFt > 0 && (
            <span>+{formatElevation(route.elevationGainFt, distanceUnit)}</span>
          )}
          {metrics.travelToStartKm !== null && (
            <span style={{ color: 'var(--course)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <Navigation size={12} aria-hidden="true" />
              {formatDistance(metrics.travelToStartKm, distanceUnit, 0)} to start
            </span>
          )}
        </div>

        {activityLabel && (
          <div style={{ fontSize: '0.75rem', color: 'var(--ink-dim)' }} className="tabular">
            {activityLabel}
          </div>
        )}
      </div>

      <div className="route-card-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', color: 'var(--ink-muted)', minWidth: 0, flexWrap: 'wrap' }} className="tabular">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <ThumbsUp size={13} aria-hidden="true" />
            {stats.score}
          </span>
          {stats.isBookmarked && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'var(--course)' }}>
              <Bookmark size={13} fill="currentColor" aria-hidden="true" />
              Saved
            </span>
          )}
          {stats.isCompleted && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: 'var(--ok)' }}>
              <Check size={13} aria-hidden="true" />
              Ridden
            </span>
          )}
        </div>

        {showEdit && isAuthor ? (
          <Link to={`/routes/${route.id}/edit`} className="btn btn-ghost btn-sm">
            Edit
          </Link>
        ) : (
          <Link
            to={`/routes/${route.id}`}
            style={{ fontWeight: 700, color: 'var(--course)', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' }}
          >
            View route
          </Link>
        )}
      </div>
    </article>
  );
}
