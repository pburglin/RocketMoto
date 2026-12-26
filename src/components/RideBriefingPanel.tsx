import { AlertTriangle, Download, ExternalLink, Mountain, Navigation } from 'lucide-react';
import { formatCoord, formatDistance, formatDuration, formatElevation } from '../lib/geo';
import type { ElevationStats, RideBriefing } from '../lib/rideBriefing';
import { isTerrainEstimate } from '../lib/terrainEstimate';
import type { GoogleMapsSegment } from '../lib/trailFidelity';
import type { DistanceUnit, RouteItem } from '../types';

interface RideBriefingPanelProps {
  route: RouteItem;
  briefing: RideBriefing;
  distanceUnit: DistanceUnit;
  activeLocationLabel: string | null;
  mapsSegments: GoogleMapsSegment[];
  navigationWarning?: string;
  googleToStartUrl: string;
  onDownloadGpx: () => void;
  creatorName?: string;
  creatorBike?: string;
  showBookmarkCount: boolean;
  bookmarkCount: number;
  completionCount: number;
}

function ElevationProfileSvg({
  profile,
  distanceUnit,
  rideDistanceKm,
}: {
  profile: ElevationStats;
  distanceUnit: DistanceUnit;
  rideDistanceKm: number;
}) {
  const width = 320;
  const height = 100;
  const padX = 8;
  const padY = 10;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const eleSpan = Math.max(10, profile.maxFt - profile.minFt);

  const coords = profile.points.map((pt) => {
    const x = padX + (pt.distanceKm / profile.totalDistanceKm) * innerW;
    const y = padY + innerH - ((pt.elevationFt - profile.minFt) / eleSpan) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${(padX + innerW).toFixed(1)},${(padY + innerH).toFixed(1)} L ${padX},${(padY + innerH).toFixed(1)} Z`;

  const formattedProfileLength = formatDistance(profile.totalDistanceKm, distanceUnit);
  const hasValidRideDistance = Number.isFinite(rideDistanceKm) && rideDistanceKm > 0;
  const formattedRideDistance = hasValidRideDistance ? formatDistance(rideDistanceKm, distanceUnit) : null;
  const hasProfileLengthDifference =
    formattedRideDistance !== null && formattedProfileLength !== formattedRideDistance;

  return (
    <div className="rm-elev-card">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem 0.5rem' }}>
        <span className="rm-meta-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
          <Mountain size={13} aria-hidden="true" />
          Elevation profile
        </span>
        <span className="tabular" style={{ fontSize: '0.72rem', color: 'var(--ink-dim)', overflowWrap: 'anywhere' }}>
          Profile length {formattedProfileLength}
        </span>
      </div>
      <svg
        className="rm-elev-svg"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Elevation profile from ${formatElevation(profile.minFt, distanceUnit)} to ${formatElevation(profile.maxFt, distanceUnit)}, profile length ${formattedProfileLength}`}
      >
        <path d={areaPath} fill="rgba(232, 184, 58, 0.2)" />
        <path d={linePath} fill="none" stroke="var(--course)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="rm-elev-stats tabular">
        <span>Min {formatElevation(profile.minFt, distanceUnit)}</span>
        <span>Max {formatElevation(profile.maxFt, distanceUnit)}</span>
        <span>Gain +{formatElevation(profile.gainFt, distanceUnit)}</span>
        <span>Loss -{formatElevation(profile.lossFt, distanceUnit)}</span>
      </div>
      {hasProfileLengthDifference && (
        <small style={{ color: 'var(--ink-muted)', overflowWrap: 'anywhere' }}>
          The elevation samples span {formattedProfileLength}. The listed ride distance is {formattedRideDistance}.
        </small>
      )}
      {profile.elevationSource && (
        <small style={{ color: 'var(--ink-muted)', overflowWrap: 'anywhere' }}>
          Elevation data from {profile.elevationSourceUrl ? (
            <a href={profile.elevationSourceUrl} target="_blank" rel="noopener noreferrer">
              {profile.elevationSource}
            </a>
          ) : profile.elevationSource}
          {isTerrainEstimate(profile.elevationSource) && (
            <> · Terrain estimates can differ from road height at bridges, tunnels and steep slopes.</>
          )}
        </small>
      )}
    </div>
  );
}

export function RideBriefingPanel({
  route,
  briefing,
  distanceUnit,
  activeLocationLabel,
  mapsSegments,
  navigationWarning,
  googleToStartUrl,
  onDownloadGpx,
  creatorName,
  creatorBike,
  showBookmarkCount,
  bookmarkCount,
  completionCount,
}: RideBriefingPanelProps) {
  const { metrics, coverage } = briefing;
  const hasAnyDiscrepancy = metrics.hasDistanceDiscrepancy || metrics.hasDurationDiscrepancy;

  return (
    <section className="panel" style={{ display: 'grid', gap: '1rem' }} aria-label="Ride briefing">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.5rem' }}>
        <h2 className="panel-title" style={{ marginBottom: 0 }}>Ride briefing</h2>
        <span className="tabular" style={{ fontSize: '0.72rem', color: 'var(--ink-dim)' }}>
          {metrics.source === 'cached_road' ? 'From cached road track' : 'Route record'}
        </span>
      </div>

      {/* Primary Ride Metrics — strictly separated from travel-to-start */}
      <div className="rm-briefing-grid">
        <div className="rm-briefing-stat">
          <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Ride distance</div>
          <div className="rm-briefing-stat-value tabular">
            {metrics.rideDistanceKm > 0 ? formatDistance(metrics.rideDistanceKm, distanceUnit) : '—'}
          </div>
        </div>
        <div className="rm-briefing-stat">
          <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Est. ride time</div>
          <div className="rm-briefing-stat-value tabular">
            {metrics.rideDurationMinutes > 0 ? formatDuration(metrics.rideDurationMinutes) : '—'}
          </div>
        </div>
        {briefing.elevationGainFt !== null && (
          <div className="rm-briefing-stat">
            <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Elevation gain</div>
            <div className="rm-briefing-stat-value tabular">
              +{formatElevation(briefing.elevationGainFt, distanceUnit)}
            </div>
          </div>
        )}
        {briefing.peakElevationFt !== null && (
          <div className="rm-briefing-stat">
            <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Peak elevation</div>
            <div className="rm-briefing-stat-value tabular">
              {formatElevation(briefing.peakElevationFt, distanceUnit)}
            </div>
          </div>
        )}
        {briefing.surfaceLabel && (
          <div className="rm-briefing-stat">
            <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Surface</div>
            <div className="rm-briefing-stat-value rm-briefing-stat-value--compact">
              {briefing.surfaceLabel}
            </div>
          </div>
        )}
        {briefing.difficultyLabel && (
          <div className="rm-briefing-stat">
            <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Difficulty</div>
            <div className="rm-briefing-stat-value rm-briefing-stat-value--compact">
              {briefing.difficultyLabel}
            </div>
          </div>
        )}
        {briefing.directionLabel && (
          <div className="rm-briefing-stat">
            <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Direction</div>
            <div className="rm-briefing-stat-value rm-briefing-stat-value--compact">
              {briefing.directionLabel}
            </div>
          </div>
        )}
      </div>

      {/* Reconcile discrepancies honestly */}
      {hasAnyDiscrepancy && (
        <div className="rm-deviation-box" role="note">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700 }}>
            <AlertTriangle size={14} color="var(--warn)" aria-hidden="true" />
            <span>{metrics.hasDistanceDiscrepancy
              ? (metrics.hasDurationDiscrepancy ? 'Distance and time estimates differ' : 'Distance estimates differ')
              : 'Time estimates differ'}</span>
          </div>
          <span style={{ color: 'var(--ink-muted)' }} className="tabular">
            Route listing · {formatDistance(metrics.storedDistanceKm, distanceUnit)} · {formatDuration(metrics.storedDurationMinutes)}.
            {' '}Saved road path · {metrics.roadDistanceKm !== null ? formatDistance(metrics.roadDistanceKm, distanceUnit) : '—'}
            {' '}· {metrics.roadDurationMinutes !== null ? formatDuration(metrics.roadDurationMinutes) : '—'}.
          </span>
          {metrics.hasDistanceDiscrepancy && (
            <span>Compare the saved track with your planned route before choosing fuel stops.</span>
          )}
        </div>
      )}

      {/* Travel to start — explicitly separated from ride distance/time */}
      {metrics.travelToStartKm !== null && (
        <div className="rm-travel-box">
          <span className="rm-travel-title">
            <Navigation size={14} aria-hidden="true" />
            Travel to start
          </span>
          <span className="tabular" style={{ color: 'var(--ink)' }}>
            <strong>{formatDistance(metrics.travelToStartKm, distanceUnit, 1)}</strong>
            {metrics.travelToStartEstMinutes !== null && (
              <span style={{ color: 'var(--ink-muted)' }}>
                {' '}· ~{formatDuration(metrics.travelToStartEstMinutes)} est.
              </span>
            )}
            {activeLocationLabel && (
              <span style={{ color: 'var(--ink-dim)' }}> from {activeLocationLabel}</span>
            )}
          </span>
        </div>
      )}

      {/* Surface breakdown — evidence-only */}
      {briefing.surfaceBreakdown && (
        <div style={{ display: 'grid', gap: '0.4rem', borderTop: '1px solid var(--line)', paddingTop: '0.75rem' }}>
          <span className="rm-meta-label">Surface breakdown</span>
          <div className="rm-surface-bar" role="img" aria-label={briefing.surfaceBreakdown.map((s) => `${s.label} ${s.percent}%`).join(', ')}>
            {briefing.surfaceBreakdown.map((seg) => (
              <div
                key={seg.key}
                className={`rm-surface-seg--${seg.key}`}
                style={{ width: `${seg.percent}%` }}
                title={`${seg.label}: ${seg.percent}%`}
              />
            ))}
          </div>
          <div className="rm-surface-legend tabular">
            {briefing.surfaceBreakdown.map((seg) => (
              <span key={seg.key}>
                <span className={`rm-surface-dot rm-surface-seg--${seg.key}`} aria-hidden="true" />
                {seg.label} {seg.percent}%
              </span>
            ))}
          </div>
          {briefing.surfaceSourceUrl && (
            <small style={{ color: 'var(--ink-muted)', overflowWrap: 'anywhere' }}>
              <a href={briefing.surfaceSourceUrl} target="_blank" rel="noopener noreferrer">
                Surface source
              </a>
            </small>
          )}
        </div>
      )}

      {/* Elevation profile — evidence-only */}
      {briefing.elevationProfile && (
        <ElevationProfileSvg
          profile={briefing.elevationProfile}
          distanceUnit={distanceUnit}
          rideDistanceKm={metrics.rideDistanceKm}
        />
      )}

      {/* Technical sections — evidence-only */}
      {briefing.technicalSections && (
        <div style={{ display: 'grid', gap: '0.45rem', borderTop: '1px solid var(--line)', paddingTop: '0.75rem' }}>
          <span className="rm-meta-label">Technical sections ({briefing.technicalSections.length})</span>
          <ul className="rm-tech-list">
            {briefing.technicalSections.map((sec) => (
              <li key={sec.id} className="rm-tech-item">
                <div className="rm-tech-head">
                  <strong>{sec.label}</strong>
                  {sec.difficulty && <span className="tag-chip">{sec.difficulty}</span>}
                </div>
                {sec.milepost && (
                  <span className="tabular" style={{ fontSize: '0.74rem', color: 'var(--course)' }}>
                    {sec.milepost}
                  </span>
                )}
                {sec.description && (
                  <span style={{ color: 'var(--ink-muted)' }}>{sec.description}</span>
                )}
              </li>
            ))}
          </ul>
          {briefing.technicalSourceUrl && (
            <small style={{ color: 'var(--ink-muted)', overflowWrap: 'anywhere' }}>
              <a href={briefing.technicalSourceUrl} target="_blank" rel="noopener noreferrer">
                Technical sections source
              </a>
            </small>
          )}
        </div>
      )}

      {/* Navigation handoff & GPX */}
      <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.85rem', display: 'grid', gap: '0.5rem' }}>
        {navigationWarning && (
          <p id="navigation-warning" role="status" style={{ margin: 0, fontWeight: 600 }}>
            {navigationWarning}
          </p>
        )}
        {mapsSegments.length === 1 ? (
          <a aria-describedby={navigationWarning ? 'navigation-warning' : undefined} href={mapsSegments[0].url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
            <ExternalLink size={15} aria-hidden="true" />
            Open route in Google Maps
          </a>
        ) : (
          <div style={{ display: 'grid', gap: '0.4rem' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-muted)' }}>
              Segmented Google Maps ({mapsSegments.length} legs · preserves all {route.waypoints.length} stops)
            </div>
            {mapsSegments.map((seg) => (
              <a
                key={seg.index}
                aria-describedby={navigationWarning ? 'navigation-warning' : undefined}
                href={seg.url}
                target="_blank"
                rel="noopener noreferrer"
                className={seg.index === 0 ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
              >
                <ExternalLink size={14} aria-hidden="true" />
                {seg.label}
              </a>
            ))}
          </div>
        )}

        <button type="button" className="btn btn-secondary" aria-describedby={navigationWarning ? 'navigation-warning' : undefined} onClick={onDownloadGpx}>
          <Download size={15} aria-hidden="true" />
          Download GPX track
        </button>

        <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--ink-dim)', lineHeight: 1.4 }}>
          Google Maps may reroute onto faster paved roads. Check the GPX track against local maps before riding.
        </p>

        <a href={googleToStartUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
          <Navigation size={15} aria-hidden="true" />
          Directions to start point
        </a>
      </div>

      {/* Coordinates & stats */}
      <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.85rem', fontSize: '0.8rem', color: 'var(--ink-muted)', display: 'grid', gap: '0.35rem' }} className="tabular">
        <div><strong>Start:</strong> {formatCoord(route.startPoint)}</div>
        <div><strong>End:</strong> {formatCoord(route.endPoint)}</div>
        <div>
          <strong>Stats:</strong>{' '}
          {showBookmarkCount && <>{bookmarkCount} saved · </>}
          {completionCount} completed
        </div>
        {creatorName && (
          <div>
            <strong>Shared by:</strong> {creatorName}
            {creatorBike ? ` (${creatorBike})` : ''}
          </div>
        )}
      </div>

      {/* Evidence coverage indicator vs 95% target */}
      <div className="rm-coverage-wrap" aria-label="Briefing field coverage">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.74rem' }} className="tabular">
          <span className="rm-meta-label">Briefing coverage</span>
          <strong style={{ color: coverage.meetsTarget ? 'var(--ok)' : 'var(--ink-muted)' }}>
            {coverage.presentCount}/{coverage.totalCount} ({coverage.percent}% · target {coverage.targetPercent}%)
          </strong>
        </div>
        <div className="rm-coverage-bar" role="progressbar" aria-valuenow={coverage.percent} aria-valuemin={0} aria-valuemax={100}>
          <div
            className={`rm-coverage-fill${coverage.meetsTarget ? ' rm-coverage-fill--ok' : ''}`}
            style={{ width: `${coverage.percent}%` }}
          />
        </div>
        <div className="rm-coverage-list">
          {coverage.items.map((item) => (
            <span
              key={item.key}
              className={`rm-cov-pill${item.present ? ' rm-cov-pill--ok' : ''}`}
              title={item.present ? `${item.label} documented` : `${item.label} not documented (suppressed)`}
            >
              {item.present ? '✓ ' : '— '}
              {item.label}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
