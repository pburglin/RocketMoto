import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertOctagon, Check, Clock, ExternalLink, Eye, Map as MapIcon, MapPin, Shield, X } from 'lucide-react';
import { Account } from '../components/Account';
import { RouteMap } from '../components/RouteMap';
import { useApp } from '../context/AppStore';
import { db, live } from '../lib/backend';
import { formatCoord, formatDateShort, formatDistance, formatDuration, formatElevation } from '../lib/geo';
import { parseRoadCacheRow, type RoadCacheRow } from '../lib/polyline';
import {
  formatSubmissionKindLabel,
  loadAdminPendingQueue,
  loadMySubmissions,
  reviewPendingSubmission,
  type PendingSubmission,
} from '../lib/moderation';
import {
  CONDITION_CATEGORY_LABELS,
  CONDITION_SEVERITY_LABELS,
  formatConditionAge,
  formatConditionExpiry,
  type RouteCondition,
} from '../lib/routeConditions';
import {
  loadPendingRouteConditions,
  moderateRouteConditionById,
} from '../lib/routeConditionsBackend';
import { normalizeMediaSource, youTubeThumbnailUrl } from '../lib/video';
import type { LatLng } from '../types';

function parseWaypoints(raw: unknown): LatLng[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((pt) => {
      const obj = pt as Partial<LatLng> | null;
      if (
        !obj ||
        typeof obj.lat !== 'number' ||
        typeof obj.lng !== 'number' ||
        !Number.isFinite(obj.lat) ||
        !Number.isFinite(obj.lng)
      ) {
        return null;
      }
      return { lat: obj.lat, lng: obj.lng };
    })
    .filter((pt): pt is LatLng => pt !== null);
}

function SubmissionPreview({
  item,
  requireOptInMedia,
}: {
  item: PendingSubmission;
  requireOptInMedia: boolean;
}) {
  const { distanceUnit, theme } = useApp();
  const [mediaLoaded, setMediaLoaded] = useState(!requireOptInMedia);
  const [showMap, setShowMap] = useState(false);
  const p = item.payload;

  if (item.kind === 'route_create' || item.kind === 'route_edit') {
    const title = typeof p.title === 'string' ? p.title : 'Untitled route';
    const shortTitle = typeof p.shortTitle === 'string' ? p.shortTitle : '';
    const subtitle = typeof p.subtitle === 'string' ? p.subtitle : '';
    const region = typeof p.region === 'string' ? p.region : '';
    const surface = typeof p.surface === 'string' ? p.surface : '';
    const difficulty = typeof p.difficulty === 'string' ? p.difficulty : '';
    const distanceKm = typeof p.distanceKm === 'number' ? p.distanceKm : 0;
    const durationMinutes = typeof p.durationMinutes === 'number' ? p.durationMinutes : 0;
    const elevationGainFt = typeof p.elevationGainFt === 'number' ? p.elevationGainFt : 0;
    const peakElevationFt = typeof p.peakElevationFt === 'number' ? p.peakElevationFt : 0;
    const waypoints = parseWaypoints(p.waypoints);
    const rawCache = p.roadCache && typeof p.roadCache === 'object' ? (p.roadCache as Record<string, unknown>) : null;
    const cachedRoad = rawCache
      ? parseRoadCacheRow(
          {
            waypoints: rawCache.waypoints,
            polyline: typeof rawCache.polyline === 'string' ? rawCache.polyline : '',
            distance_km: typeof rawCache.distanceKm === 'number' ? rawCache.distanceKm : 0,
            duration_minutes: typeof rawCache.durationMinutes === 'number' ? rawCache.durationMinutes : 0,
          } as RoadCacheRow,
          waypoints,
        )
      : null;
    const tags = Array.isArray(p.tags) ? p.tags.filter((t): t is string => typeof t === 'string') : [];
    const description = typeof p.description === 'string' ? p.description : '';
    const roadNotes = typeof p.roadNotes === 'string' ? p.roadNotes : '';

    return (
      <div style={{ display: 'grid', gap: '0.5rem' }}>
        <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{title}</div>
        {shortTitle && shortTitle !== title && (
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>Short title: {shortTitle}</div>
        )}
        {subtitle && (
          <div style={{ fontSize: '0.88rem', color: 'var(--ink-muted)' }}>{subtitle}</div>
        )}
        <div className="tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', display: 'flex', flexWrap: 'wrap', gap: '0.3rem 0.7rem' }}>
          <span>{distanceKm > 0 ? formatDistance(distanceKm, distanceUnit) : 'Distance TBD'}</span>
          {durationMinutes > 0 && <span>{formatDuration(durationMinutes)}</span>}
          {elevationGainFt > 0 && <span>+{formatElevation(elevationGainFt, distanceUnit)} gain</span>}
          {peakElevationFt > 0 && <span>{formatElevation(peakElevationFt, distanceUnit)} peak</span>}
          {surface && <span>{surface}</span>}
          {difficulty && <span>{difficulty}</span>}
          {region && <span>{region}</span>}
          <span>{waypoints.length} stops</span>
        </div>
        {tags.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
            {tags.map((tag) => (
              <span key={tag} className="tag-chip">{tag}</span>
            ))}
          </div>
        )}
        {description && (
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink)', whiteSpace: 'pre-wrap' }}>
            {description}
          </p>
        )}
        {roadNotes && (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap' }}>
            <strong>Road notes:</strong> {roadNotes}
          </p>
        )}
        {waypoints.length >= 2 && (
          <div style={{ display: 'grid', gap: '0.45rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowMap((s) => !s)}
                aria-expanded={showMap}
              >
                <MapIcon size={14} aria-hidden="true" />
                {showMap ? 'Hide map preview' : 'Preview stops on map'}
              </button>
              <span className="tabular" style={{ fontSize: '0.76rem', color: 'var(--ink-dim)' }}>
                Start {formatCoord(waypoints[0])} → End {formatCoord(waypoints[waypoints.length - 1])}
              </span>
            </div>
            {showMap && (
              <RouteMap
                waypoints={waypoints}
                roadGeometry={cachedRoad?.geometry ?? null}
                theme={theme}
                height={260}
                label={`Pending route preview: ${title}`}
              />
            )}
          </div>
        )}
      </div>
    );
  }

  if (item.kind === 'photo') {
    const raw = (typeof p.photo_url === 'string' && p.photo_url) || (typeof p.photo_blob === 'string' && p.photo_blob) || '';
    const media = normalizeMediaSource(raw);
    const caption = typeof p.caption === 'string' ? p.caption : '';
    const isExternal = media?.kind === 'youtube' || Boolean(media?.url.startsWith('https://'));
    const thumbSrc = media?.kind === 'youtube' && media.videoId ? youTubeThumbnailUrl(media.videoId) : media?.url ?? '';

    return (
      <div style={{ display: 'grid', gap: '0.45rem' }}>
        {media ? (
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', wordBreak: 'break-all' }}>
            <strong>{media.kind === 'youtube' ? 'YouTube URL:' : 'Media source:'}</strong>{' '}
            {media.url.startsWith('data:') ? 'Uploaded raster image (base64 data URI)' : media.url}
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-dim)' }}>Invalid or unavailable media source.</p>
        )}

        {media && isExternal && !mediaLoaded ? (
          <div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setMediaLoaded(true)}
            >
              <Eye size={14} aria-hidden="true" />
              Load preview
            </button>
          </div>
        ) : thumbSrc ? (
          <img
            src={thumbSrc}
            alt={caption || 'Pending media preview'}
            loading="lazy"
            referrerPolicy="no-referrer"
            style={{ width: '100%', maxWidth: 280, aspectRatio: '3 / 2', objectFit: 'cover', borderRadius: 6, border: '1px solid var(--line)' }}
          />
        ) : null}

        {caption && <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>{caption}</p>}
      </div>
    );
  }

  const content = typeof p.content === 'string' ? p.content : '';
  return (
    <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink)', whiteSpace: 'pre-wrap' }}>
      {content}
    </p>
  );
}

function ConditionPhotoPreview({ url, label }: { url: string; label: string }) {
  const isExternal = url.startsWith('https://');
  const [loaded, setLoaded] = useState(!isExternal);
  if (isExternal && !loaded) {
    return (
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => setLoaded(true)}
      >
        <Eye size={14} aria-hidden="true" />
        Load preview
      </button>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <img
        src={url}
        alt={label}
        loading="lazy"
        referrerPolicy="no-referrer"
        style={{ width: 120, height: 84, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--line)' }}
      />
    </a>
  );
}

export function Moderation({ mode }: { mode: 'mine' | 'admin' }) {
  const { state, activeUser, moderation, notify, refreshState, refreshModerationStatus } = useApp();
  const [items, setItems] = useState<PendingSubmission[]>([]);
  const [pendingConditions, setPendingConditions] = useState<RouteCondition[]>([]);
  const [conditionsSupported, setConditionsSupported] = useState(true);
  const [conditionsError, setConditionsError] = useState<string | null>(null);
  const [conditionNotes, setConditionNotes] = useState<Record<string, string>>({});
  const [busyConditionId, setBusyConditionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!db || !activeUser) {
      setItems([]);
      setPendingConditions([]);
      setLoading(false);
      return;
    }
    if (mode === 'admin' && !moderation.isAdmin) {
      setItems([]);
      setPendingConditions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setConditionsError(null);
    try {
      if (mode === 'admin') {
        const [list, condRes] = await Promise.all([
          loadAdminPendingQueue(db),
          loadPendingRouteConditions(),
        ]);
        setItems(list);
        setPendingConditions(condRes.conditions);
        setConditionsSupported(condRes.supported);
        setConditionsError(condRes.error);
      } else {
        const list = await loadMySubmissions(db, activeUser.id);
        setItems(list);
        setPendingConditions([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load submissions.');
    } finally {
      setLoading(false);
    }
  }, [activeUser, mode, moderation.isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  if (live && !activeUser) {
    return (
      <main className="container section" style={{ maxWidth: 500 }}>
        <Account />
      </main>
    );
  }

  if (!live || !moderation.supported) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 620, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">{mode === 'admin' ? 'Moderation queue' : 'My submissions'}</h1>
          <p style={{ color: 'var(--ink-muted)', marginBottom: 0 }}>
            {live
              ? 'Apply the first-contribution moderation migration to enable private review queues.'
              : 'Moderation queues run on live Supabase accounts only.'}
          </p>
        </div>
      </div>
    );
  }

  if (mode === 'admin' && !moderation.isAdmin) {
    return (
      <div className="container section">
        <div className="panel" role="alert" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Admin access required</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            Only designated moderation admins can review pending contributions.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to routes
          </Link>
        </div>
      </div>
    );
  }

  const handleReview = async (id: string, decision: 'approve' | 'reject') => {
    if (!db || busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await reviewPendingSubmission(db, id, decision, notes[id] ?? '');
      notify(
        res.status === 'approved'
          ? 'Approved and published. Account is now trusted for future submissions.'
          : 'Submission rejected. Author trust was not granted.',
      );
      setItems((prev) => prev.filter((item) => item.id !== id));
      if (res.status === 'approved') {
        await refreshState();
        await refreshModerationStatus();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review failed. Reloading queue.');
      void load();
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateCondition = async (
    cond: RouteCondition,
    decision: 'approve' | 'reject' | 'expire',
  ) => {
    if (!db || busyConditionId) return;
    setBusyConditionId(cond.id);
    setConditionsError(null);
    try {
      const res = await moderateRouteConditionById(
        cond.id,
        cond.routeId,
        decision,
        conditionNotes[cond.id] ?? '',
      );
      if (!res.ok) {
        setConditionsError(res.error ?? 'Condition review failed. Reloading queue.');
        void load();
        return;
      }
      notify(
        decision === 'approve'
          ? 'Condition report approved and published.'
          : decision === 'reject'
            ? 'Condition report rejected.'
            : 'Condition report marked expired.',
      );
      setPendingConditions((prev) => prev.filter((item) => item.id !== cond.id));
    } finally {
      setBusyConditionId(null);
    }
  };

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {mode === 'admin' ? <Shield size={24} color="var(--course)" aria-hidden="true" /> : <Clock size={24} color="var(--course)" aria-hidden="true" />}
            {mode === 'admin' ? 'Moderation queue' : 'My submissions'}
          </h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {mode === 'admin'
              ? 'First contributions from untrusted accounts. Approving grants account-level trust; older pending items remain pending until reviewed.'
              : moderation.isTrusted
                ? 'Your account is approved. New contributions publish directly.'
                : 'Your first contribution is reviewed privately before appearing publicly.'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="notice notice-warn" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="panel" role="status" style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--ink-muted)' }}>
          Loading…
        </div>
      ) : items.length === 0 ? (
        <div className="panel" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--ink-muted)' }}>
          {mode === 'admin' ? 'No pending submissions in the review queue.' : 'You have no submitted items in the review queue.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {items.map((item) => {
            const author = state.users.find((u) => u.id === item.authorId);
            const routeRefId = item.publishedId || item.targetRouteId;
            return (
              <article key={item.id} className="panel" style={{ display: 'grid', gap: '0.75rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                    <span className="tag-chip">{formatSubmissionKindLabel(item.kind)}</span>
                    <span
                      className="tag-chip"
                      style={{
                        color: item.status === 'approved' ? 'var(--ok)' : item.status === 'rejected' ? 'var(--danger)' : 'var(--course)',
                      }}
                    >
                      {item.status}
                    </span>
                    <span className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                      {formatDateShort(item.createdAt)}
                    </span>
                    {mode === 'admin' && (
                      <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                        by {author?.displayName ?? item.authorId.slice(0, 8)}
                      </span>
                    )}
                  </div>
                  {routeRefId && item.status !== 'pending' && (
                    <Link to={`/routes/${routeRefId}`} className="btn btn-ghost btn-sm">
                      View route
                    </Link>
                  )}
                </div>

                <SubmissionPreview item={item} requireOptInMedia={mode === 'admin'} />

                {item.reviewNote && (
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)', borderTop: '1px solid var(--line)', paddingTop: '0.5rem' }}>
                    <strong>Reviewer note:</strong> {item.reviewNote}
                  </p>
                )}

                {mode === 'admin' && (
                  <div style={{ display: 'grid', gap: '0.55rem', borderTop: '1px solid var(--line)', paddingTop: '0.75rem' }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="Optional reviewer note"
                      value={notes[item.id] ?? ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      disabled={busyId === item.id}
                      aria-label={`Reviewer note for submission ${item.id}`}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleReview(item.id, 'approve')}
                        disabled={busyId !== null}
                      >
                        <Check size={14} aria-hidden="true" />
                        Approve &amp; trust author
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void handleReview(item.id, 'reject')}
                        disabled={busyId !== null}
                      >
                        <X size={14} aria-hidden="true" />
                        Reject
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {mode === 'admin' && (
        <section style={{ display: 'grid', gap: '1rem', marginTop: '2.25rem' }} aria-label="Pending route conditions">
          <div>
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.35rem' }}>
              <AlertOctagon size={20} color="var(--course)" aria-hidden="true" />
              Pending condition reports ({pendingConditions.length})
            </h2>
            <p style={{ margin: '0.25rem 0 0', color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
              Review geolocated obstacle, closure, and official restriction reports before they appear publicly. Reviewer notes remain private to admins.
            </p>
          </div>

          {!conditionsSupported && (
            <div className="notice" role="note">
              Apply migration <code>20261224000300_route_conditions.sql</code> to enable condition report moderation.
            </div>
          )}

          {conditionsError && (
            <div role="alert" className="notice notice-warn">
              {conditionsError}
            </div>
          )}

          {loading ? (
            <div className="panel" role="status" style={{ textAlign: 'center', padding: '1.5rem 1rem', color: 'var(--ink-muted)' }}>
              Loading condition reports…
            </div>
          ) : conditionsSupported && pendingConditions.length === 0 ? (
            <div className="panel" style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--ink-muted)' }}>
              No pending condition reports in the review queue.
            </div>
          ) : conditionsSupported ? (
            <div style={{ display: 'grid', gap: '1rem' }}>
              {pendingConditions.map((cond) => {
                const routeRef = state.routes.find((r) => r.id === cond.routeId);
                const isOfficial = cond.sourceType === 'official_restriction';
                return (
                  <article key={cond.id} className="panel" style={{ display: 'grid', gap: '0.7rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                        <span className="tag-chip" style={{ color: isOfficial ? 'var(--danger)' : 'var(--course)' }}>
                          {isOfficial ? 'Official restriction' : 'Community observation'}
                        </span>
                        <span className="tag-chip">{CONDITION_SEVERITY_LABELS[cond.severity]}</span>
                        <span className="tag-chip">{CONDITION_CATEGORY_LABELS[cond.category]}</span>
                        <span className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                          {formatConditionAge(cond.reportedAt)} · {formatConditionExpiry(cond.expiresAt)}
                        </span>
                      </div>
                      <Link to={`/routes/${cond.routeId}`} className="btn btn-ghost btn-sm">
                        {routeRef ? routeRef.shortTitle || routeRef.title : `Route ${cond.routeId.slice(0, 8)}`}
                      </Link>
                    </div>

                    <div style={{ fontWeight: 700, fontSize: '1rem' }}>{cond.summary}</div>
                    {cond.details && (
                      <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap' }}>
                        {cond.details}
                      </p>
                    )}

                    <div className="tabular" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem 0.9rem', fontSize: '0.8rem', color: 'var(--ink-dim)' }}>
                      <span>
                        <MapPin size={12} style={{ verticalAlign: '-1px', marginRight: 2 }} aria-hidden="true" />
                        {formatCoord({ lat: cond.lat, lng: cond.lng })}
                      </span>
                      {cond.sourceRef && <span>Source: {cond.sourceRef}</span>}
                      {cond.sourceUrl && (
                        <a
                          href={cond.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: 'var(--course)', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                        >
                          Source link <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                      {cond.supersedesId && (
                        <span>Correction for report {cond.supersedesId.slice(0, 8)}</span>
                      )}
                    </div>

                    {cond.photoUrls.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                        {cond.photoUrls.map((url, idx) => (
                          <ConditionPhotoPreview
                            key={`${cond.id}-photo-${idx}`}
                            url={url}
                            label={`Pending condition photo ${idx + 1} for ${cond.summary}`}
                          />
                        ))}
                      </div>
                    )}

                    {cond.moderationNote && (
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                        <strong>Previous reviewer note:</strong> {cond.moderationNote}
                      </p>
                    )}

                    <div style={{ display: 'grid', gap: '0.55rem', borderTop: '1px solid var(--line)', paddingTop: '0.75rem' }}>
                      <input
                        type="text"
                        className="input"
                        placeholder="Optional private reviewer note"
                        value={conditionNotes[cond.id] ?? ''}
                        onChange={(e) => setConditionNotes((prev) => ({ ...prev, [cond.id]: e.target.value }))}
                        disabled={busyConditionId === cond.id}
                        aria-label={`Reviewer note for condition ${cond.id}`}
                        maxLength={400}
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleModerateCondition(cond, 'approve')}
                          disabled={busyConditionId !== null}
                        >
                          <Check size={14} aria-hidden="true" />
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleModerateCondition(cond, 'reject')}
                          disabled={busyConditionId !== null}
                        >
                          <X size={14} aria-hidden="true" />
                          Reject
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleModerateCondition(cond, 'expire')}
                          disabled={busyConditionId !== null}
                        >
                          Expire
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
