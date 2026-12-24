import { live } from '../lib/backend';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  Download,
  Edit3,
  ExternalLink,
  Flag,
  ImageOff,
  ListOrdered,
  Maximize2,
  MessageSquare,
  Navigation,
  Play,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { RouteMap } from '../components/RouteMap';
import { RouteImage } from '../components/RouteImage';
import { PhotoLightbox, type LightboxPhoto } from '../components/PhotoLightbox';
import {
  buildGoogleDirectionsUrl,
  formatCoord,
  formatDateShort,
  formatDistance,
  formatDuration,
  formatElevation,
} from '../lib/geo';
import {
  formatDifficultyLabel,
  formatRouteMeta,
  formatSurfaceLabel,
  normalizeDisplayText,
} from '../lib/artwork';
import {
  POPULAR_NEARBY_RADIUS_KM,
  selectPopularNearbyRoutes,
  type NearbyRouteOverlay,
} from '../lib/routeProximity';
import { loadRouteRoadCache } from '../lib/roadCache';
import {
  buildGoogleMapsSegments,
  buildGpxTrackXml,
  GOOGLE_MAPS_MAX_INTERMEDIATE,
  isUnverifiedTrailEstimate,
  isVerifiedTrailTrack,
  sanitizeGpxFilename,
} from '../lib/trailFidelity';
import { normalizeMediaSource, youTubeThumbnailUrl } from '../lib/video';
import {
  createMissingRouteLookupManager,
  isValidRouteId,
  makeRouteRefreshKey,
  type MissingRouteLookupStatus,
} from '../lib/routeRefresh';
import type { RoadRouteResult } from '../lib/routing';
import type { RouteReport } from '../types';

export function RouteDetails() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    state,
    activeUser,
    moderation,
    distanceUnit,
    theme,
    activeLocation,
    ensureRouteLoaded,
    getRouteStats,
    toggleVote,
    toggleBookmark,
    toggleCompletion,
    addComment,
    addPhoto,
    addReport,
    deleteRoute,
  } = useApp();

  const route = state.routes.find((r) => r.id === id);
  const { isInList, addRoute: addRouteToMyList, saving: queueSaving, loading: queueLoading, canMutate: queueCanMutate } = useRideQueue();
  const inMyList = route ? isInList(route.id) : false;
  const waypointsKey = route
    ? route.waypoints.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`).join(';')
    : '';
  const waypointsRef = useRef(route?.waypoints ?? []);
  waypointsRef.current = route?.waypoints ?? [];

  const [commentText, setCommentText] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [showPhotoForm, setShowPhotoForm] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState<RouteReport['reason']>('surface');
  const [reportDetails, setReportDetails] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [calculatedRoad, setCalculatedRoad] = useState<RoadRouteResult | null>(null);
  const [brokenGallery, setBrokenGallery] = useState<Record<string, true>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lookupState, setLookupState] = useState<{ key: string; status: MissingRouteLookupStatus } | null>(null);
  const [lookupRetryCount, setLookupRetryCount] = useState(0);

  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const lookupManagerRef = useRef(createMissingRouteLookupManager());
  const navKey = location.key || 'default';
  const currentLookupKey = id ? makeRouteRefreshKey(navKey, id) : '';

  // On missing valid route ID in live mode, check existence via indexed query and
  // hydrate full state only if present. Shares in-flight promises across StrictMode
  // remounts; cleanup only unsubscribes so second mount never hangs forever.
  useEffect(() => {
    if (route) {
      setLookupState(null);
      return;
    }
    if (!live || !isValidRouteId(id)) {
      setLookupState(currentLookupKey ? { key: currentLookupKey, status: 'not_found' } : null);
      return;
    }

    const keyForRun = currentLookupKey;
    const unsubscribe = lookupManagerRef.current.run(
      navKey,
      id,
      () => ensureRouteLoaded(id),
      (nextStatus) => {
        setLookupState({ key: keyForRun, status: nextStatus });
      },
    );

    return unsubscribe;
  }, [route, id, navKey, currentLookupKey, lookupRetryCount, ensureRouteLoaded]);

  // Reset state when route changes.
  useEffect(() => {
    setCalculatedRoad(null);
    setBrokenGallery({});
    setLightboxIndex(null);
    setCommentText('');
    setPhotoUrl('');
    setPhotoCaption('');
    setPhotoError(null);
    setShowPhotoForm(false);
    setShowReportForm(false);
    setReportReason('surface');
    setReportDetails('');
    setConfirmDelete(false);
    window.scrollTo?.({ top: 0, behavior: 'auto' });
  }, [id]);

  const handleSelectNearbyRoute = useCallback(
    (routeId: string) => {
      if (!routeId || routeId === id) return;
      setCalculatedRoad(null);
      navigate(`/routes/${routeId}`);
      window.scrollTo?.({ top: 0, behavior: 'auto' });
    },
    [id, navigate],
  );

  const popularNearbyRoutes = useMemo(() => {
    if (!route) return [];
    return selectPopularNearbyRoutes(route, state.routes, getRouteStats);
  }, [route, state.routes, getRouteStats]);

  const nearbyMapOverlays: NearbyRouteOverlay[] = useMemo(
    () =>
      popularNearbyRoutes.map((nr) => ({
        id: nr.route.id,
        title: normalizeDisplayText(nr.route.title),
        rank: nr.rank,
        color: nr.color,
        points: nr.points,
        isApproximate: nr.isApproximate,
        distanceKm: nr.distanceKm,
        score: nr.stats.score,
      })),
    [popularNearbyRoutes],
  );

  // Lazily load cached road geometry for this route by ID.
  // Never calls OSRM when viewing routes.
  useEffect(() => {
    if (!route?.id || !waypointsKey) return;
    const controller = new AbortController();
    let cancelled = false;
    loadRouteRoadCache(route.id, waypointsRef.current, { signal: controller.signal })
      .then((cached) => {
        if (cancelled || controller.signal.aborted) return;
        if (cached) {
          setCalculatedRoad(cached);
        }
      })
      .catch(() => {
        // Ignore cache read failures; keep approximate waypoint corridor.
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [route?.id, waypointsKey]);

  const photos = useMemo(() => {
    if (!route) return [];
    return state.photos
      .filter((p) => p.routeId === route.id)
      .map((p) => {
        const media = normalizeMediaSource(p.url);
        if (!media) return null;
        return {
          ...p,
          url: media.url,
          kind: media.kind,
          videoId: media.videoId,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);
  }, [state.photos, route]);

  const videoCount = useMemo(() => photos.filter((p) => p.kind === 'youtube').length, [photos]);

  const lightboxPhotos: LightboxPhoto[] = useMemo(() => {
    if (!route) return [];
    return photos.map((p) => ({
      id: p.id,
      url: p.url,
      kind: p.kind,
      videoId: p.videoId,
      caption: p.caption || undefined,
      alt: p.caption || route.title,
    }));
  }, [photos, route]);

  if (!route) {
    const trackedStatus = live && isValidRouteId(id)
      ? lookupManagerRef.current.getStatus(navKey, id)
      : 'not_found';
    const keyMatchedStatus = lookupState?.key === currentLookupKey ? lookupState.status : 'idle';
    const effectiveStatus = keyMatchedStatus !== 'idle' ? keyMatchedStatus : trackedStatus;
    const isChecking =
      live && isValidRouteId(id) && (effectiveStatus === 'loading' || effectiveStatus === 'idle' || effectiveStatus === 'found');

    if (isChecking) {
      return (
        <div className="container section">
          <div className="panel" role="status" aria-live="polite" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
            <h1 className="panel-title">Loading route…</h1>
            <p style={{ color: 'var(--ink-muted)' }}>
              Checking the latest route catalog.
            </p>
          </div>
        </div>
      );
    }

    if (effectiveStatus === 'error') {
      return (
        <div className="container section">
          <div className="panel" role="alert" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
            <h1 className="panel-title">Could not load route</h1>
            <p style={{ color: 'var(--ink-muted)' }}>
              Unable to check the latest route catalog right now. Please check your connection and try again.
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (id) lookupManagerRef.current.clear(navKey, id);
                  setLookupState(currentLookupKey ? { key: currentLookupKey, status: 'idle' } : null);
                  setLookupRetryCount((n) => n + 1);
                }}
              >
                Retry
              </button>
              <Link to="/" className="btn btn-secondary">
                Back to routes
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Route not found</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            This route may have been removed or is unavailable.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to routes
          </Link>
        </div>
      </div>
    );
  }

  const stats = getRouteStats(route);
  const creator = state.users.find((u) => u.id === route.createdBy);
  const isAuthor = activeUser?.id === route.createdBy;
  const comments = state.comments.filter((c) => c.routeId === route.id);
  const reports = state.reports.filter((rep) => rep.routeId === route.id && rep.userId === activeUser?.id);

  const surfaceLabel = formatSurfaceLabel(route.surface);
  const difficultyLabel = formatDifficultyLabel(route.difficulty);
  const metaLine = formatRouteMeta([normalizeDisplayText(route.region), surfaceLabel, difficultyLabel]);

  const mapsSegments = buildGoogleMapsSegments(route.waypoints, GOOGLE_MAPS_MAX_INTERMEDIATE);
  const hasSavedRoadTrack = Boolean(calculatedRoad?.geometry && calculatedRoad.geometry.length >= 2);
  const isVerifiedTrail = isVerifiedTrailTrack(route, calculatedRoad?.geometry);
  const isTrailEstimate = isUnverifiedTrailEstimate(route, calculatedRoad?.geometry);
  const googleToStartUrl = activeLocation
    ? buildGoogleDirectionsUrl([route.startPoint], activeLocation.coords)
    : `https://www.google.com/maps/dir/?api=1&destination=${route.startPoint.lat},${route.startPoint.lng}&travelmode=driving`;

  const handleDownloadGpx = () => {
    const trackPoints = hasSavedRoadTrack ? calculatedRoad!.geometry : route.waypoints;
    const xml = buildGpxTrackXml(route, trackPoints, route.waypoints, {
      isEstimate: isTrailEstimate,
    });
    const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeGpxFilename(route.title);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    if ((await addComment(route.id, commentText)) === false) return;
    setCommentText('');
  };

  const handlePhotoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhotoError(null);
    const media = normalizeMediaSource(photoUrl);
    if (!media) {
      setPhotoError('Enter a valid HTTPS image URL, HTTPS YouTube link (watch, shorts, embed, or youtu.be), or pick an image file.');
      return;
    }
    if ((await addPhoto(route.id, media.url, photoCaption)) === false) return;
    setPhotoUrl('');
    setPhotoCaption('');
    setShowPhotoForm(false);
  };

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPhotoError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError('Select an image file (JPEG, PNG, WebP, GIF, or AVIF).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setPhotoError('Image must be 8 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1280;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setPhotoUrl(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setPhotoUrl(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => {
        setPhotoError('Could not read that image file.');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportDetails.trim()) return;
    if ((await addReport(route.id, reportReason, reportDetails)) === false) return;
    setReportDetails('');
    setShowReportForm(false);
  };

  const handleDelete = async () => {
    if (await deleteRoute(route.id)) {
      navigate('/search');
    }
  };

  const openLightbox = (idx: number, triggerEl: HTMLElement | null) => {
    lastTriggerRef.current = triggerEl;
    setLightboxIndex(idx);
  };

  return (
    <div>
      <section className="detail-hero">
        <RouteImage
          route={route}
          alt={route.title}
          eager
          style={{ objectPosition: route.heroObjectPosition }}
        />
        <div className="detail-hero-scrim" aria-hidden="true" />
        <div className="detail-hero-inner">
          <Link to="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', color: '#e8b83a', fontWeight: 700, marginBottom: '0.75rem' }}>
            <ArrowLeft size={14} aria-hidden="true" />
            All routes
          </Link>
          <div className="stage-index-line tabular" style={{ marginBottom: '0.35rem', flexWrap: 'wrap' }}>
            <span>Route {route.stageNumber}</span>
            {metaLine && <span>{metaLine}</span>}
          </div>
          <h1 className="hero-title" style={{ fontSize: 'clamp(1.95rem, 5.2vw, 4.25rem)' }}>
            {normalizeDisplayText(route.title)}
          </h1>
          {route.subtitle && (
            <p className="hero-subtitle detail-wrap" style={{ marginBottom: 0, marginTop: '0.6rem' }}>
              {normalizeDisplayText(route.subtitle)}
            </p>
          )}
          {photos.length > 0 && (
            <button
              type="button"
              className="btn btn-hero-secondary btn-sm"
              style={{ marginTop: '0.9rem' }}
              onClick={(e) => openLightbox(0, e.currentTarget)}
            >
              <Maximize2 size={14} aria-hidden="true" />
              <span>{videoCount > 0 ? `View media (${photos.length})` : `View photos (${photos.length})`}</span>
            </button>
          )}
        </div>
      </section>

      <div className="container section">
        <div className="detail-grid">
          <div style={{ display: 'grid', gap: '1.5rem', minWidth: 0 }}>
            <div className="panel" style={{ display: 'grid', gap: '1rem' }}>
              {route.tags.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                  {route.tags.map((tag) => (
                    <Link key={tag} to={`/search?tag=${tag}`} className="tag-chip">
                      {tag}
                    </Link>
                  ))}
                </div>
              )}

              {route.description && (
                <p className="detail-wrap" style={{ margin: 0, color: 'var(--ink)', lineHeight: 1.6, maxWidth: '72ch' }}>
                  {normalizeDisplayText(route.description)}
                </p>
              )}

              <div className="notice notice-warn" style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent)' }} aria-hidden="true" />
                <div className="detail-wrap">
                  <strong style={{ color: 'var(--ink)', display: 'block', marginBottom: '0.2rem' }}>
                    Road guidance notice
                  </strong>
                  <span>{normalizeDisplayText(route.roadNotes)}</span>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`btn ${stats.userVote === 1 ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                  onClick={() => toggleVote(route.id, 1)}
                  aria-pressed={stats.userVote === 1}
                >
                  <ThumbsUp size={15} aria-hidden="true" />
                  <span className="tabular">{stats.upvotes}</span>
                </button>
                <button
                  type="button"
                  className={`btn ${stats.userVote === -1 ? 'btn-danger' : 'btn-secondary'} btn-sm`}
                  onClick={() => toggleVote(route.id, -1)}
                  aria-pressed={stats.userVote === -1}
                >
                  <ThumbsDown size={15} aria-hidden="true" />
                  <span className="tabular">{stats.downvotes}</span>
                </button>
                <button
                  type="button"
                  className={`btn ${stats.isBookmarked ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                  onClick={() => toggleBookmark(route.id)}
                  aria-pressed={stats.isBookmarked}
                >
                  <Bookmark size={15} fill={stats.isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                  <span>{stats.isBookmarked ? 'Saved' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  className={`btn ${inMyList ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                  onClick={() => {
                    if (!inMyList) void addRouteToMyList(route.id);
                  }}
                  disabled={queueSaving || queueLoading || inMyList || (Boolean(activeUser) && !queueCanMutate)}
                  aria-pressed={inMyList}
                >
                  <ListOrdered size={15} aria-hidden="true" />
                  <span>{inMyList ? 'In My list' : queueLoading ? 'Loading list...' : 'Add to My list'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={stats.isCompleted ? { borderColor: 'var(--ok)', color: 'var(--ok)' } : undefined}
                  onClick={() => toggleCompletion(route.id)}
                  aria-pressed={stats.isCompleted}
                >
                  <Check size={15} aria-hidden="true" />
                  <span>{stats.isCompleted ? 'Completed' : 'Mark completed'}</span>
                </button>

                {isAuthor && (
                  <div style={{ marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                    <Link to={`/routes/${route.id}/edit`} className="btn btn-secondary btn-sm">
                      <Edit3 size={14} aria-hidden="true" />
                      Edit
                    </Link>
                    {!confirmDelete ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        Delete
                      </button>
                    ) : (
                      <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete}>
                          Confirm delete
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gap: '0.6rem' }}>
              <RouteMap
                key={route.id}
                waypoints={route.waypoints}
                roadGeometry={calculatedRoad?.geometry ?? null}
                userLocation={activeLocation?.coords ?? null}
                nearbyRoutes={nearbyMapOverlays}
                onSelectNearbyRoute={handleSelectNearbyRoute}
                theme={theme}
                height={430}
                label={`Interactive map for ${normalizeDisplayText(route.title)}`}
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                <span style={{ flex: '1 1 240px' }}>
                  {calculatedRoad
                    ? `Saved road route: ${formatDistance(calculatedRoad.distanceKm, distanceUnit)} · ${formatDuration(calculatedRoad.durationMinutes)} (OpenStreetMap data).`
                    : isAuthor
                      ? 'Showing approximate waypoint corridor. Use Edit to calculate and save road geometry.'
                      : 'Showing approximate waypoint corridor. Road geometry is calculated when the route owner creates or edits this route.'}
                </span>
              </div>
            </div>

            <div className="panel" style={{ display: 'grid', gap: '1rem' }}>
              <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: 0 }}>
                <MessageSquare size={18} aria-hidden="true" />
                Rider notes ({comments.length})
              </h2>

              {activeUser ? (
                <form onSubmit={handleCommentSubmit} style={{ display: 'grid', gap: '0.6rem' }}>
                  <textarea
                    className="textarea"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Share recent surface conditions, gravel, closures, or timing tips..."
                    aria-label="Add rider note"
                  />
                  <div>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={!commentText.trim()}>
                      Post note
                    </button>
                  </div>
                </form>
              ) : (
                <div className="notice">Sign in to post notes.</div>
              )}

              {comments.length > 0 ? (
                <div style={{ display: 'grid', gap: '0.75rem' }}>
                  {comments.map((comment) => {
                    const author = state.users.find((u) => u.id === comment.userId);
                    return (
                      <div key={comment.id} style={{ borderTop: '1px solid var(--line)', paddingTop: '0.75rem', display: 'flex', gap: '0.75rem' }}>
                        <span
                          className="avatar-dot"
                          style={{ backgroundColor: author?.accentColor ?? '#555', marginTop: 2 }}
                          aria-hidden="true"
                        >
                          {author?.avatarInitials ?? '?'}
                        </span>
                        <div className="detail-wrap" style={{ display: 'grid', gap: '0.2rem' }}>
                          <div style={{ fontSize: '0.84rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <strong>{author?.displayName ?? 'Rider'}</strong>
                            <span style={{ color: 'var(--ink-dim)' }}>{formatDateShort(comment.createdAt)}</span>
                          </div>
                          <p className="detail-wrap" style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.92rem' }}>
                            {normalizeDisplayText(comment.content)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p style={{ margin: 0, color: 'var(--ink-dim)', fontSize: '0.88rem' }}>
                  No rider notes yet for this route.
                </p>
              )}
            </div>

            {popularNearbyRoutes.length > 0 && (
              <section className="panel" style={{ display: 'grid', gap: '0.85rem' }} aria-label="Popular nearby routes">
                <div style={{ display: 'grid', gap: '0.2rem' }}>
                  <h2 className="panel-title" style={{ marginBottom: 0 }}>
                    Popular nearby routes
                  </h2>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-dim)' }}>
                    Routes with a waypoint within {formatDistance(POPULAR_NEARBY_RADIUS_KM, distanceUnit, 0)} of this ride. Dashed lines show approximate paths.
                  </p>
                </div>

                <ol className="nearby-list">
                  {popularNearbyRoutes.map((nr) => {
                    const displayTitle = normalizeDisplayText(nr.route.title);
                    const distLabel = formatDistance(nr.distanceKm, distanceUnit, 1);
                    return (
                      <li key={nr.route.id} className="nearby-item">
                        <Link
                          to={`/routes/${nr.route.id}`}
                          className="nearby-link"
                          aria-label={`${nr.rank}. ${displayTitle}, ${distLabel} away, score ${nr.stats.score}`}
                        >
                          <span
                            className="nearby-badge tabular"
                            style={{ backgroundColor: nr.color }}
                            aria-hidden="true"
                          >
                            {nr.rank}
                          </span>
                          <span className="nearby-title detail-wrap">{displayTitle}</span>
                          <span className="nearby-meta tabular">
                            <span>{distLabel} away</span>
                            <span className="nearby-score" title={`Score ${nr.stats.score}`}>
                              <ThumbsUp size={12} aria-hidden="true" />
                              {nr.stats.score}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}
          </div>

          <aside style={{ display: 'grid', gap: '1.25rem', minWidth: 0 }}>
            <div className="panel" style={{ display: 'grid', gap: '1rem' }}>
              <h2 className="panel-title" style={{ marginBottom: 0 }}>Route telemetry</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.85rem' }}>
                <div>
                  <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Distance</div>
                  <div className="font-display tabular" style={{ fontSize: '1.65rem', fontWeight: 800 }}>
                    {formatDistance(route.distanceKm, distanceUnit)}
                  </div>
                </div>
                <div>
                  <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Est. ride time</div>
                  <div className="font-display tabular" style={{ fontSize: '1.65rem', fontWeight: 800 }}>
                    {formatDuration(route.durationMinutes)}
                  </div>
                </div>
                <div>
                  <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Elevation gain</div>
                  <div className="font-display tabular" style={{ fontSize: '1.45rem', fontWeight: 800 }}>
                    {route.elevationGainFt > 0 ? `+${formatElevation(route.elevationGainFt, distanceUnit)}` : '—'}
                  </div>
                </div>
                <div>
                  <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Peak elevation</div>
                  <div className="font-display tabular" style={{ fontSize: '1.45rem', fontWeight: 800 }}>
                    {route.peakElevationFt > 0 ? formatElevation(route.peakElevationFt, distanceUnit) : '—'}
                  </div>
                </div>
                {surfaceLabel && (
                  <div>
                    <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Surface</div>
                    <div className="font-display" style={{ fontSize: '1.35rem', fontWeight: 800, textTransform: 'uppercase' }}>
                      {surfaceLabel}
                    </div>
                  </div>
                )}
                {difficultyLabel && (
                  <div>
                    <div className="telemetry-label" style={{ color: 'var(--ink-dim)' }}>Difficulty</div>
                    <div className="font-display" style={{ fontSize: '1.35rem', fontWeight: 800, textTransform: 'uppercase' }}>
                      {difficultyLabel}
                    </div>
                  </div>
                )}
              </div>

              {stats.distanceFromUserKm !== null && (
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.75rem', fontSize: '0.88rem', color: 'var(--course)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Navigation size={14} aria-hidden="true" />
                  <span className="tabular">
                    {formatDistance(stats.distanceFromUserKm, distanceUnit, 1)} from {activeLocation?.label}
                  </span>
                </div>
              )}

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.85rem', display: 'grid', gap: '0.5rem' }}>
                {isVerifiedTrail && (
                  <p role="note" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ok)', fontWeight: 600 }}>
                    Verified trail track — matches saved shaping points and cached geometry.
                  </p>
                )}
                {isTrailEstimate && (
                  <p role="note" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--course)', fontWeight: 600 }}>
                    Estimated trail corridor — path is unverified. Download the GPX and verify local forest/BLM maps before riding.
                  </p>
                )}

                {mapsSegments.length === 1 ? (
                  <a href={mapsSegments[0].url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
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

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleDownloadGpx}
                >
                  <Download size={15} aria-hidden="true" />
                  Download GPX track
                </button>

                <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--ink-dim)', lineHeight: 1.4 }}>
                  Google Maps may reroute onto faster paved roads. Use the GPX track for precise route following.
                </p>

                <a href={googleToStartUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                  <Navigation size={15} aria-hidden="true" />
                  Directions to start point
                </a>
              </div>

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.85rem', fontSize: '0.8rem', color: 'var(--ink-muted)', display: 'grid', gap: '0.35rem' }} className="tabular">
                <div><strong>Start:</strong> {formatCoord(route.startPoint)}</div>
                <div><strong>End:</strong> {formatCoord(route.endPoint)}</div>
                <div><strong>Stats:</strong> {!live && <>{stats.bookmarkCount} saved · </>}{stats.completionCount} completed</div>
                {creator && (
                  <div>
                    <strong>Shared by:</strong> {creator.displayName}
                    {creator.bike ? ` (${creator.bike})` : ''}
                  </div>
                )}
              </div>
            </div>

            <div className="panel" style={{ display: 'grid', gap: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Camera size={17} aria-hidden="true" />
                  {videoCount > 0 ? `Photos & Videos (${photos.length})` : `Photos (${photos.length})`}
                </h2>
                {activeUser && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowPhotoForm((s) => !s)}
                  >
                    {showPhotoForm ? 'Cancel' : 'Add media'}
                  </button>
                )}
              </div>

              {showPhotoForm && (
                <form onSubmit={handlePhotoSubmit} style={{ display: 'grid', gap: '0.6rem', borderBottom: '1px solid var(--line)', paddingBottom: '0.85rem' }}>
                  {live && moderation.supported && !moderation.isTrusted && (
                    <p role="note" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--course)' }}>
                      First-contribution review: this media item will be held privately until approved.
                    </p>
                  )}
                  <div className="field">
                    <label htmlFor="photo-url">Photo or YouTube URL</label>
                    <input
                      id="photo-url"
                      type="text"
                      className="input"
                      value={photoUrl}
                      onChange={(e) => setPhotoUrl(e.target.value)}
                      placeholder="https://... image, YouTube link, or upload below"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="photo-file">Or pick local image</label>
                    <input id="photo-file" type="file" accept="image/*" onChange={handlePhotoFile} />
                  </div>
                  <div className="field">
                    <label htmlFor="photo-caption">Caption</label>
                    <input
                      id="photo-caption"
                      type="text"
                      className="input"
                      value={photoCaption}
                      onChange={(e) => setPhotoCaption(e.target.value)}
                      placeholder="Landmark or road note"
                    />
                  </div>
                  {photoError && (
                    <p role="alert" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--accent)' }}>
                      {photoError}
                    </p>
                  )}
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!photoUrl.trim()}>
                    Save to gallery
                  </button>
                </form>
              )}

              {photos.length > 0 ? (
                <div style={{ display: 'grid', gap: '0.75rem' }}>
                  {photos.map((photo, idx) => {
                    const isVideo = photo.kind === 'youtube' && Boolean(photo.videoId);
                    const thumbSrc = isVideo ? youTubeThumbnailUrl(photo.videoId!) : photo.url;
                    const isBroken = Boolean(brokenGallery[photo.id]);
                    return (
                      <figure key={photo.id} style={{ margin: 0, display: 'grid', gap: '0.35rem' }}>
                        <button
                          type="button"
                          className="gallery-thumb-btn"
                          onClick={(e) => openLightbox(idx, e.currentTarget)}
                          aria-label={
                            isVideo
                              ? `Open video ${idx + 1} of ${photos.length}${photo.caption ? `: ${photo.caption}` : ''}`
                              : `Open photo ${idx + 1} of ${photos.length}${photo.caption ? `: ${photo.caption}` : ''}`
                          }
                        >
                          {isBroken ? (
                            <span className="gallery-thumb-fallback">
                              {isVideo ? <Video size={20} aria-hidden="true" /> : <ImageOff size={20} aria-hidden="true" />}
                              <span>{isVideo ? 'Video unavailable' : 'Photo unavailable'}</span>
                            </span>
                          ) : (
                            <img
                              src={thumbSrc}
                              alt={photo.caption || route.title}
                              loading="lazy"
                              decoding="async"
                              onError={() => setBrokenGallery((prev) => ({ ...prev, [photo.id]: true }))}
                            />
                          )}
                          {isVideo && (
                            <>
                              <span className="gallery-video-badge">
                                <Video size={11} aria-hidden="true" />
                                Video
                              </span>
                              <span className="gallery-video-play gallery-video-play-sm" aria-hidden="true">
                                <Play size={18} fill="currentColor" />
                              </span>
                            </>
                          )}
                        </button>
                        {photo.caption && (
                          <figcaption className="detail-wrap" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                            {normalizeDisplayText(photo.caption)}
                          </figcaption>
                        )}
                      </figure>
                    );
                  })}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-dim)' }}>
                  No rider photos or videos added yet.
                </p>
              )}
            </div>

            <div className="panel" style={{ display: 'grid', gap: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Flag size={16} aria-hidden="true" />
                  Report issue
                </h2>
                {activeUser && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowReportForm((s) => !s)}
                  >
                    {showReportForm ? 'Hide' : 'Report'}
                  </button>
                )}
              </div>

              {!activeUser && (
                <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--ink-dim)' }}>
                  Sign in to flag road closures or inaccurate waypoints.
                </p>
              )}

              {activeUser && showReportForm && (
                <form onSubmit={handleReportSubmit} style={{ display: 'grid', gap: '0.6rem' }}>
                  <div className="field">
                    {!live && <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-dim)' }}>Demo reports are kept in memory only and are not sent to a moderator.</p>}
                    <label htmlFor="report-reason">Reason</label>
                    <select
                      id="report-reason"
                      className="select"
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value as RouteReport['reason'])}
                    >
                      <option value="closure">Road closure</option>
                      <option value="surface">Hazardous surface / gravel</option>
                      <option value="inaccurate">Inaccurate waypoints</option>
                      <option value="safety">Safety concern</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="report-details">Details</label>
                    <textarea
                      id="report-details"
                      className="textarea"
                      value={reportDetails}
                      onChange={(e) => setReportDetails(e.target.value)}
                      placeholder="Describe what needs review..."
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-danger btn-sm">
                    {live ? 'Submit report' : 'Save report'}
                  </button>
                </form>
              )}

              {reports.length > 0 && (
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', borderTop: '1px solid var(--line)', paddingTop: '0.65rem' }}>
                  {reports.length} report{reports.length === 1 ? '' : 's'} saved for this route.
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>

      {lightboxIndex !== null && lightboxPhotos.length > 0 && (
        <PhotoLightbox
          photos={lightboxPhotos}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
          returnFocusRef={lastTriggerRef}
        />
      )}
    </div>
  );
}
