import { Link } from 'react-router-dom';
import { Bookmark, Check, ThumbsUp, Navigation } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { formatDistance, formatDuration, formatElevation } from '../lib/geo';
import type { RouteItem } from '../types';

interface RouteCardProps {
  route: RouteItem;
  showEdit?: boolean;
}

export function RouteCard({ route, showEdit = false }: RouteCardProps) {
  const { distanceUnit, getRouteStats, activeUser } = useApp();
  const stats = getRouteStats(route);
  const isAuthor = activeUser?.id === route.createdBy;

  return (
    <article className="route-card">
      <Link to={`/routes/${route.id}`} className="route-card-media" aria-label={`Open stage ${route.stageNumber}: ${route.title}`}>
        <img
          src={route.heroImage}
          alt={`${route.title} — ${route.region}`}
          style={{ objectPosition: route.heroObjectPosition }}
          loading="lazy"
        />
        <span className="route-card-stage tabular">STG {route.stageNumber}</span>
        <span className="route-card-surface">{route.surface} · {route.difficulty}</span>
      </Link>

      <div className="route-card-body">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
          <Link to={`/routes/${route.id}`}>
            <h3 className="route-card-title">{route.title}</h3>
          </Link>
        </div>

        <p className="route-card-desc">{route.subtitle}</p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
          {route.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="tag-chip">
              {tag}
            </span>
          ))}
        </div>

        <div className="route-card-stats">
          <span>{formatDistance(route.distanceKm, distanceUnit)}</span>
          <span>{formatDuration(route.durationMinutes)}</span>
          <span>+{formatElevation(route.elevationGainFt, distanceUnit)}</span>
          {stats.distanceFromUserKm !== null && (
            <span style={{ color: 'var(--course)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <Navigation size={12} aria-hidden="true" />
              {formatDistance(stats.distanceFromUserKm, distanceUnit, 0)} away
            </span>
          )}
        </div>
      </div>

      <div className="route-card-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', color: 'var(--ink-muted)' }} className="tabular">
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
          <Link to={`/routes/${route.id}`} style={{ fontWeight: 700, color: 'var(--course)', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            View stage
          </Link>
        )}
      </div>
    </article>
  );
}
