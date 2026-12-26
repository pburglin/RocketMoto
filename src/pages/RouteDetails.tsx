import { useConditionClock } from '../lib/useConditionClock';
import { CommonsCredit } from '../components/CommonsCredit';
import { parseCommonsUploadUrl } from '../lib/commonsCredit';
import { live } from '../lib/backend';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Camera,
  Check,
  Edit3,
  Flag,
  ImageOff,
  ListOrdered,
  Maximize2,
  MessageSquare,
  Play,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { RouteMap, type MapConditionPin } from '../components/RouteMap';
import { RouteImage } from '../components/RouteImage';
import { PhotoLightbox, type LightboxPhoto } from '../components/PhotoLightbox';
import { RouteConfidencePanel } from '../components/RouteConfidencePanel';
import { RideBriefingPanel } from '../components/RideBriefingPanel';
import { RouteConditionsPanel } from '../components/RouteConditionsPanel';
import { RideExtras } from '../components/RideExtras';
import {
  buildGoogleDirectionsUrl,
  formatDateShort,
  formatDistance,
  formatDuration,
  haversineKm,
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
import { loadRouteProvenanceMeta } from '../lib/routeExtrasLoader';
import { patchRoutePreferences, readRoutePreferences } from '../lib/routePreferences';
import {
  assessRouteConfidence,
  buildRouteDownload,
  extractRouteProvenance,
  type RouteProvenanceMeta,
} from '../lib/routeConfidence';
import { loadTerrainFallback } from '../lib/terrainFallback';
import { IGN_ELEVATION_SOURCE, isTerrainEstimate } from '../lib/terrainEstimate';
import {
  buildDerivedTechnicalProvenance,
  formatTechnicalFallbackSections,
  loadTechnicalFallback,
  type ResolvedTechnicalFallback,
} from '../lib/technicalFallback';
import { trackReturnNotice } from '../lib/trackReturnNotice';
import { reviewedRoadGuidance } from '../lib/roadGuidance';
import { resolveReviewedMapPins } from '../lib/reviewedMapPins';
import { buildRideBriefing } from '../lib/rideBriefing';
import {
  formatConditionAge,
  partitionConditions,
  type ConditionDraftInput,
  type RouteCondition,
} from '../lib/routeConditions';
import {
  loadRouteConditions,
  moderateRouteConditionById,
  resolveRouteConditionById,
  submitRouteCondition,
} from '../lib/routeConditionsBackend';
import {
  buildGoogleMapsSegments,
  GOOGLE_MAPS_MAX_INTERMEDIATE,
  isVerifiedTrailTrack,
  sanitizeGpxFilename,
} from '../lib/trailFidelity';
import { canonicalYouTubeUrl, extractYouTubeVideoId, normalizeMediaSource, youTubeThumbnailUrl } from '../lib/video';
import {
  createMissingRouteLookupManager,
  isValidRouteId,
  makeRouteRefreshKey,
  type MissingRouteLookupStatus,
} from '../lib/routeRefresh';
import { resolveReverseRoad, type ReverseRoad } from '../lib/reverseRoad';
import type { RoadRouteResult } from '../lib/routing';
import type { LatLng, RouteReport } from '../types';
import '../styles/ride-briefing.css';

const MISSING_STAGE_TABLE_CODES = new Set(['42P01', 'PGRST205']);
const DIGEST_ANCHOR_IDS = new Set(['conditions', 'map', 'confidence', 'photos', 'notes']);
const DIGEST_ANCHOR_SCROLL_MARGIN = '5rem';

type DigestAnchorId = 'conditions' | 'map' | 'confidence' | 'photos' | 'notes';

function parseDigestAnchor(hash: string): DigestAnchorId | null {
  const normalized = hash.startsWith('#') ? hash.slice(1) : hash;
  let decoded = normalized;
  try {
    decoded = decodeURIComponent(normalized);
  } catch {
    decoded = normalized;
  }
  const key = decoded.trim().toLowerCase();
  return DIGEST_ANCHOR_IDS.has(key) ? (key as DigestAnchorId) : null;
}

function isDigestAnchorReady(
  anchor: DigestAnchorId,
  status: {
    hasRoute: boolean;
    trackReady: boolean;
    hasTrackError: boolean;
    conditionsSettled: boolean;
  },
): boolean {
  if (!status.hasRoute) return false;
  const trackSettled = status.trackReady || status.hasTrackError;
  switch (anchor) {
    case 'map':
      return true;
    case 'confidence':
      return trackSettled;
    case 'conditions':
    case 'notes':
    case 'photos':
      return trackSettled && status.conditionsSettled;
  }
}

function resolveDigestAnchorTarget(
  anchor: DigestAnchorId,
  status: { trackReady: boolean; hasTrackError: boolean },
  getElement: (id: string) => HTMLElement | null,
): HTMLElement | null {
  if (anchor === 'confidence' && !status.trackReady && status.hasTrackError) {
    return getElement('track-error-fallback') ?? getElement(anchor);
  }
  return getElement(anchor);
}

function shouldResetScrollToTop(navigationType: string, hash: string): boolean {
  return navigationType !== 'POP' && !hash;
}

function isMissingStageTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && MISSING_STAGE_TABLE_CODES.has(code);
}

const ALTERNATIVE_PREVIEW_META = {
  tamiami: { label: 'US 41 alternative', panelId: 'us41-preview', loadingLabel: 'Loading US 41 preview…' },
  poudre: { label: 'CO 14 alternative', panelId: 'co14-preview', loadingLabel: 'Loading CO 14 preview…' },
  evoTriangle: { label: 'closed Evo Triangle loop', panelId: 'evo-loop-preview', loadingLabel: 'Loading Evo Triangle loop…' },
  burrTrail: {
    label: 'Burr Trail without Wolverine Loop',
    panelId: 'burr-trail-preview',
    loadingLabel: 'Loading Burr Trail preview…',
  },
} as const;

const TamiamiAlternative = lazy(() => import('../components/TamiamiAlternative').catch(() => ({
  default: () => <p role="alert">Could not load the alternative route preview. Reload while online to try again.</p>,
})));

export function RouteDetails() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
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
  const rideKey = route
    ? JSON.stringify([activeUser?.id ?? 'guest', `${route.id}::${waypointsKey}`])
    : '';
  const trackKey = JSON.stringify([location.key, route?.id, route?.title, route?.direction, route?.updatedAt, route?.waypoints]);
  const routeRef = useRef(route);
  routeRef.current = route;

  const [commentText, setCommentText] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [showPhotoForm, setShowPhotoForm] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState<RouteReport['reason']>('surface');
  const [reportDetails, setReportDetails] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loadedTrack, setLoadedTrack] = useState<{
    key: string;
    road: RoadRouteResult | null;
    reverseRoad?: ReverseRoad | null;
    terrain?: RouteProvenanceMeta;
    technical?: ResolvedTechnicalFallback;
    reviewedMapPins?: LatLng[];
    provenance: RouteProvenanceMeta;
  } | null>(null);
  const [trackLoadError, setTrackLoadError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const [trackRetryCount, setTrackRetryCount] = useState(0);
  // Effects run after render. Never expose a previous route's actions or errors during that window.
  const trackReady = loadedTrack?.key === trackKey;
  const activeTrackError = !trackReady && trackLoadError?.key === trackKey ? trackLoadError.message : null;
  const calculatedRoad = trackReady ? loadedTrack.road : null;
  const provenance: RouteProvenanceMeta = trackReady ? loadedTrack.provenance : {};
  const [loadedConditions, setConditions] = useState<RouteCondition[]>([]);
  const conditionScope = JSON.stringify([route?.id, activeUser?.id]);
  const conditionScopeRef = useRef(conditionScope);
  conditionScopeRef.current = conditionScope;
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const conditions = useMemo(() => loadedScope === conditionScope ? loadedConditions : [],
    [loadedScope, conditionScope, loadedConditions]);
  const conditionNowMs = useConditionClock(conditions);
  const [conditionsLoading, setConditionsLoading] = useState(false);
  const [conditionsSupported, setConditionsSupported] = useState(true);
  const [conditionsError, setConditionsError] = useState<string | null>(null);
  const [conditionsSettledKey, setConditionsSettledKey] = useState<string | null>(null);
  const [pickingCorrection, setPickingCorrection] = useState(false);
  const [correctionPoints, setCorrectionPoints] = useState<LatLng[]>([]);
  const [pickingConditionPin, setPickingConditionPin] = useState(false);
  const [draftConditionPin, setDraftConditionPin] = useState<LatLng | null>(null);
  const [brokenGallery, setBrokenGallery] = useState<Record<string, true>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lookupState, setLookupState] = useState<{ key: string; status: MissingRouteLookupStatus } | null>(null);
  const [lookupRetryCount, setLookupRetryCount] = useState(0);
  const [reversedState, setReversedState] = useState<{ key: string; reversed: boolean } | null>(null);
  const [directionStorageError, setDirectionStorageError] = useState<{ key: string; failed: boolean } | null>(null);

  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const lookupManagerRef = useRef(createMissingRouteLookupManager());
  const conditionsReqIdRef = useRef(0);
  const trackReqIdRef = useRef(0);
  const handledAnchorKeyRef = useRef<string | null>(null);
  const navigationTypeRef = useRef(navigationType);
  navigationTypeRef.current = navigationType;
  const locationHashRef = useRef(location.hash);
  locationHashRef.current = location.hash;
  const navKey = location.key || 'default';
  const digestAnchor = parseDigestAnchor(location.hash);
  const anchorRequestKey = digestAnchor ? `${navKey}::${route?.id ?? id ?? ''}::#${digestAnchor}` : null;
  const conditionsSettled = Boolean(route && !conditionsLoading && conditionsSettledKey === route.id);
  const currentLookupKey = id ? makeRouteRefreshKey(navKey, id) : '';
  const [previewScope, setPreviewScope] = useState<string | null>(null);
  const directionScopeKey = `${navKey}::${id ?? ''}::${waypointsKey}`;
  // A saved preference can predate a one-way restriction in the stage metadata.
  const isOneWayRoute = route?.direction === 'one_way' || provenance.direction === 'one_way';
  const canReverse = trackReady && !isOneWayRoute;
  const directionRestriction = isOneWayRoute
    ? 'One-way route. Follow the original direction.'
    : activeTrackError ? 'Reload track details to check direction.' : 'Checking route direction…';
  const reversed = useMemo(() => {
    if (!route || !canReverse) return false;
    if (reversedState?.key === rideKey) return reversedState.reversed;
    return readRoutePreferences(rideKey).reversed;
  }, [route, rideKey, reversedState, canReverse]);
  const directionStorageFailed = Boolean(route && directionStorageError?.key === rideKey && directionStorageError.failed);
  const reversedRef = useRef(reversed);
  reversedRef.current = reversed;

  const toggleReversed = useCallback(() => {
    if (!route || !canReverse) return;
    const nextReversed = !reversedRef.current;
    reversedRef.current = nextReversed;
    setReversedState({ key: rideKey, reversed: nextReversed });
    const saved = patchRoutePreferences(rideKey, { reversed: nextReversed });
    setDirectionStorageError({ key: rideKey, failed: !saved });
  }, [route, rideKey, canReverse]);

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
    conditionsReqIdRef.current += 1;
    setConditions([]);
    setConditionsSupported(true);
    setConditionsLoading(false);
    setConditionsError(null);
    setConditionsSettledKey(null);
    setPickingCorrection(false);
    setCorrectionPoints([]);
    setPickingConditionPin(false);
    setDraftConditionPin(null);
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
    if (shouldResetScrollToTop(navigationTypeRef.current, locationHashRef.current)) {
      window.scrollTo?.({ top: 0, behavior: 'auto' });
    }
  }, [id]);

  // Clear coordinate-dependent overlays when waypoints change on the same route ID.
  useEffect(() => {
    setPickingCorrection(false);
    setCorrectionPoints([]);
    setPickingConditionPin(false);
    setDraftConditionPin(null);
  }, [waypointsKey]);

  const handleSelectNearbyRoute = useCallback(
    (routeId: string) => {
      if (!routeId || routeId === id) return;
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
  // Lazily load provenance & briefing metadata (RM-101 / RM-107).
  useEffect(() => {
    const reqId = ++trackReqIdRef.current;
    const keyForRun = trackKey;
    setLoadedTrack(null);
    setTrackLoadError(null);
    const current = routeRef.current;
    if (!current) return;
    const controller = new AbortController();
    const { signal } = controller;

    const provenancePromise = loadRouteProvenanceMeta(current.id, {
      signal,
      localFallback: current,
      throwOnError: true,
    }).then(
      (meta) => ({ ok: true as const, provenance: meta }),
      (err: unknown) => {
        if (isMissingStageTableError(err)) {
          return { ok: true as const, provenance: extractRouteProvenance(current) };
        }
        return { ok: false as const, error: err };
      },
    );

    // Publish both sources together so a slower GPX import always takes priority.
    Promise.all([
      loadRouteRoadCache(current.id, current.waypoints, { signal }).catch(() => null),
      provenancePromise,
    ]).then(async ([road, provenanceResult]) => {
      if (signal.aborted || trackReqIdRef.current !== reqId) return;
      if (!provenanceResult.ok) {
        setLoadedTrack(null);
        setTrackLoadError({
          key: keyForRun,
          message: 'Could not load saved track details. Check your connection and try again.',
        });
        return;
      }
      const meta = provenanceResult.provenance;
      let reverseRoad: ReverseRoad | null = null;
      try {
        reverseRoad = await resolveReverseRoad(current, road, meta, signal);
      } catch {
        reverseRoad = null;
      }
      if (signal.aborted || trackReqIdRef.current !== reqId) return;
      setTrackLoadError(null);
      const loaded = { key: keyForRun, road, reverseRoad, provenance: meta };
      setLoadedTrack(loaded);
      // Optional fallbacks never delay navigation or replace imported/existing route data.
      if (road && !meta.preservedTrack?.length && !meta.importedFromGpx) {
        if (!meta.elevationProfile?.length) {
          void loadTerrainFallback(current.id, road.geometry, road.distanceKm, signal).then(terrain => {
            if (!terrain || signal.aborted || trackReqIdRef.current !== reqId) return;
            setLoadedTrack(previous =>
              previous && previous.key === loaded.key && previous.road === loaded.road
                ? { ...previous, terrain }
                : previous,
            );
          });
        }
        if (!meta.technicalSections?.length) {
          void loadTechnicalFallback(current.id, road.geometry, road.distanceKm, signal).then(technical => {
            if (!technical || signal.aborted || trackReqIdRef.current !== reqId) return;
            setLoadedTrack(previous =>
              previous && previous.key === loaded.key && previous.road === loaded.road
                ? { ...previous, technical }
                : previous,
            );
          });
        }
        void resolveReviewedMapPins(current.id, road.geometry, signal).then(reviewedMapPins => {
          if (!reviewedMapPins || signal.aborted || trackReqIdRef.current !== reqId) return;
          setLoadedTrack(previous =>
            previous && previous.key === loaded.key && previous.road === loaded.road
              ? { ...previous, reviewedMapPins }
              : previous,
          );
        }).catch(() => undefined);
      }
    });

    return () => {
      controller.abort();
      if (trackReqIdRef.current === reqId) {
        trackReqIdRef.current += 1;
      }
    };
  }, [trackKey, trackRetryCount]);

  const handleRetryTrackLoad = useCallback(() => {
    setTrackRetryCount((n) => n + 1);
  }, []);

  const refreshConditions = useCallback(async (routeId: string, signal?: AbortSignal) => {
    if (conditionScopeRef.current !== conditionScope || routeRef.current?.id !== routeId) return;
    const reqId = ++conditionsReqIdRef.current;
    setConditionsLoading(true);
    setConditionsError(null);
    const res = await loadRouteConditions(routeId, { signal });
    if (signal?.aborted || conditionsReqIdRef.current !== reqId || conditionScopeRef.current !== conditionScope) return;
    setLoadedScope(conditionScope);
    setConditions(res.conditions);
    setConditionsSupported(res.supported);
    setConditionsError(res.error);
    setConditionsSettledKey(routeId);
    setConditionsLoading(false);
  }, [conditionScope]);

  // Lazily load route conditions (RM-108).
  useEffect(() => {
    setConditions([]);
    setConditionsSupported(true);
    setConditionsError(null);
    setConditionsSettledKey(null);
    if (!route?.id) {
      setConditionsLoading(false);
      return;
    }
    const controller = new AbortController();
    void refreshConditions(route.id, controller.signal);
    return () => {
      controller.abort();
    };
  }, [route?.id, activeUser?.id, refreshConditions]);

  // Accessible scroll and focus for digest deep links after relevant async data settles.
  useEffect(() => {
    if (!digestAnchor || !anchorRequestKey) {
      handledAnchorKeyRef.current = null;
      return;
    }
    if (handledAnchorKeyRef.current === anchorRequestKey) return;
    const ready = isDigestAnchorReady(digestAnchor, {
      hasRoute: Boolean(route),
      trackReady,
      hasTrackError: Boolean(activeTrackError),
      conditionsSettled,
    });
    if (!ready) return;

    const target = resolveDigestAnchorTarget(
      digestAnchor,
      { trackReady, hasTrackError: Boolean(activeTrackError) },
      (targetId) => document.getElementById(targetId),
    );
    if (!target) return;

    handledAnchorKeyRef.current = anchorRequestKey;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';
    target.scrollIntoView?.({ block: 'start', behavior });
    target.focus?.({ preventScroll: true });
  }, [digestAnchor, anchorRequestKey, route, trackReady, activeTrackError, conditionsSettled]);

  const conditionPins: MapConditionPin[] = useMemo(() => {
    const { fresh } = partitionConditions(conditions, conditionNowMs, activeUser?.id ?? null, moderation.isAdmin);
    return fresh.map((c) => ({
      id: c.id,
      lat: c.lat,
      lng: c.lng,
      label: `${c.sourceType === 'official_restriction' ? 'Official restriction' : 'Community observation'}: ${c.summary}`,
      severity: c.severity,
      sourceType: c.sourceType,
      summary: c.summary,
      reportedLabel: formatConditionAge(c.reportedAt),
    }));
  }, [conditions, conditionNowMs, activeUser?.id, moderation.isAdmin]);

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

  const reverseNotice = "The reverse track follows a separately routed path. Check signs and current access before riding.";
  const activeReverseRoad = reversed && trackReady ? loadedTrack.reverseRoad ?? null : null;

  const displayRoute = useMemo(() => {
    if (!route || !reversed) return route;
    if (activeReverseRoad) {
      const reverseWaypoints = activeReverseRoad.waypoints;
      return {
        ...route,
        description: [reverseNotice, route.description].filter(Boolean).join(" "),
        roadNotes: [reverseNotice, route.roadNotes].filter(Boolean).join(" "),
        waypoints: reverseWaypoints,
        startPoint: reverseWaypoints[0] ?? route.endPoint,
        endPoint: reverseWaypoints[reverseWaypoints.length - 1] ?? route.startPoint,
        distanceKm: activeReverseRoad.road.distanceKm,
        durationMinutes: activeReverseRoad.road.durationMinutes,
        roadCache: undefined,
      };
    }
    const reversedWaypoints = [...route.waypoints].reverse();
    return {
      ...route,
      waypoints: reversedWaypoints,
      startPoint: reversedWaypoints[0] ?? route.endPoint,
      endPoint: reversedWaypoints[reversedWaypoints.length - 1] ?? route.startPoint,
    };
  }, [route, reversed, activeReverseRoad, reverseNotice]);

  const displayRoad = useMemo<RoadRouteResult | null>(() => {
    if (activeReverseRoad) return activeReverseRoad.road;
    if (!calculatedRoad || !reversed) return calculatedRoad;
    return {
      ...calculatedRoad,
      geometry: [...calculatedRoad.geometry].reverse(),
    };
  }, [activeReverseRoad, calculatedRoad, reversed]);

  const displayProvenance = useMemo<RouteProvenanceMeta>(() => {
    if (!reversed || !provenance.preservedTrack || provenance.preservedTrack.length < 2) {
      return provenance;
    }
    return {
      ...provenance,
      preservedTrack: [...provenance.preservedTrack].reverse(),
    };
  }, [provenance, reversed]);

  const rideExtrasProvenance = useMemo<RouteProvenanceMeta>(() => {
    if (
      !trackReady ||
      !loadedTrack?.technical ||
      !calculatedRoad ||
      displayProvenance.technicalSections?.length ||
      displayProvenance.preservedTrack?.length ||
      displayProvenance.importedFromGpx
    ) {
      return displayProvenance;
    }
    const derived = buildDerivedTechnicalProvenance(
      loadedTrack.technical,
      calculatedRoad.distanceKm,
      reversed,
    );
    if (!derived) return displayProvenance;
    const existingSources = Array.isArray(displayProvenance.sources) ? displayProvenance.sources : [];
    const sources = existingSources.includes(derived.technicalSourceUrl)
      ? existingSources
      : [...existingSources, derived.technicalSourceUrl];
    return {
      ...displayProvenance,
      technicalSections: derived.technicalSections,
      technicalSourceUrl: derived.technicalSourceUrl,
      sources,
    };
  }, [trackReady, loadedTrack, calculatedRoad, displayProvenance, reversed]);

  const guidance = displayRoute ? reviewedRoadGuidance(displayRoute) : null;
  const returnNotice = useMemo(() => {
    if (!trackReady) return '';
    const original = displayProvenance.preservedTrack;
    const points = original && original.length >= 2 ? original : displayRoad?.geometry;
    return points ? trackReturnNotice(points, guidance?.text, distanceUnit) : '';
  }, [trackReady, displayProvenance.preservedTrack, displayRoad, guidance?.text, distanceUnit]);

  const memoizedConfidence = useMemo(
    () => (route ? assessRouteConfidence(route, calculatedRoad?.geometry, provenance, distanceUnit) : null),
    [route, calculatedRoad?.geometry, provenance, distanceUnit],
  );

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

  const activeRoute = displayRoute ?? route;
  const stats = getRouteStats(route);
  const creator = state.users.find((u) => u.id === route.createdBy);
  const isAuthor = activeUser?.id === route.createdBy;
  const comments = state.comments.filter((c) => c.routeId === route.id);
  const reports = state.reports.filter((rep) => rep.routeId === route.id && rep.userId === activeUser?.id);

  const surfaceLabel = formatSurfaceLabel(route.surface);
  const difficultyLabel = formatDifficultyLabel(route.difficulty);
  const metaLine = formatRouteMeta([normalizeDisplayText(route.region), surfaceLabel, difficultyLabel]);

  const reversedWarningText = activeReverseRoad
    ? reverseNotice
    : 'Reversed view: one-way roads and access are not verified.';
  const effectiveDistanceFromUserKm = reversed && activeLocation
    ? haversineKm(activeLocation.coords, activeRoute.startPoint)
    : stats.distanceFromUserKm;

  const mapsSegments = buildGoogleMapsSegments(activeRoute.waypoints, GOOGLE_MAPS_MAX_INTERMEDIATE);
  const reviewedMapPinsSegments =
    trackReady && guidance && !guidance.hideReviewedPins && loadedTrack.reviewedMapPins?.length
      ? buildGoogleMapsSegments(
          reversed ? [...loadedTrack.reviewedMapPins].reverse() : loadedTrack.reviewedMapPins,
          GOOGLE_MAPS_MAX_INTERMEDIATE,
        )
      : [];
  const hasSavedRoadTrack = Boolean(calculatedRoad?.geometry && calculatedRoad.geometry.length >= 2);
  const hasPreservedGpx = Boolean(provenance.preservedTrack && provenance.preservedTrack.length >= 2);
  const confidenceAssessment = memoizedConfidence!;
  const isVerifiedTrail = confidenceAssessment.isExplicitlyVerified && isVerifiedTrailTrack(route, calculatedRoad?.geometry);
  const isTrailEstimate = confidenceAssessment.isTrail && !isVerifiedTrail;
  const technicalFallbackMeta =
    trackReady &&
    loadedTrack.technical &&
    calculatedRoad &&
    !displayProvenance.technicalSections?.length &&
    !displayProvenance.preservedTrack?.length &&
    !displayProvenance.importedFromGpx
      ? formatTechnicalFallbackSections(
          loadedTrack.technical,
          calculatedRoad.distanceKm,
          distanceUnit,
          reversed,
        )
      : null;
  const briefingProvenance: RouteProvenanceMeta = trackReady
    ? {
        ...displayProvenance,
        ...(loadedTrack.terrain ?? {}),
        ...(technicalFallbackMeta ?? {}),
        sources: displayProvenance.sources,
      }
    : displayProvenance;
  const briefing = buildRideBriefing(activeRoute, {
    road: displayRoad,
    distanceFromUserKm: effectiveDistanceFromUserKm,
    provenance: briefingProvenance,
    reversed,
  });
  const googleToStartUrl = activeLocation
    ? buildGoogleDirectionsUrl([activeRoute.startPoint], activeLocation.coords)
    : `https://www.google.com/maps/dir/?api=1&destination=${activeRoute.startPoint.lat},${activeRoute.startPoint.lng}&travelmode=driving`;

  const videoReference = displayProvenance.sources?.map(extractYouTubeVideoId).find(Boolean);
  const normalizedRoadNotes = normalizeDisplayText(route.roadNotes).trim();
  const guidanceText = guidance?.text.trim() ?? '';
  const baseNavigationWarning = confidenceAssessment.trackWarning
    ? `${confidenceAssessment.trackWarning} Google Maps calculates directions from waypoints and may take a different road. ${hasPreservedGpx
      ? 'The GPX download preserves the original import.'
      : 'The GPX download keeps the mismatched path.'}`
    : !hasPreservedGpx && !hasSavedRoadTrack
      ? 'The GPX is an estimate. Straight lines connect the waypoints.'
      : undefined;
  const advisories = [reversed ? reversedWarningText : '', guidanceText, returnNotice].filter(Boolean);
  const navigationWarning = [...advisories, baseNavigationWarning].filter(Boolean).join(' ') || undefined;

  const handleDownloadGpx = () => {
    if (!trackReady) return;
    const description = activeRoute.description ?? '';
    const gpxRoute = {
      ...activeRoute,
      title: reversed ? `${activeRoute.title} (reversed)` : activeRoute.title,
      description: [...advisories.filter((text) => !description.includes(text)), description].filter(Boolean).join(' '),
    };
    const gpxAssessment = reversed
      ? assessRouteConfidence(activeRoute, displayRoad?.geometry, displayProvenance, distanceUnit)
      : confidenceAssessment;
    const xml = buildRouteDownload(
      gpxRoute,
      displayRoad?.geometry,
      displayProvenance.preservedTrack,
      gpxAssessment,
      rideExtrasProvenance,
    );
    const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeGpxFilename(reversed ? `${route.title}-reversed` : route.title);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleMapClick = (pt: LatLng) => {
    if (pickingCorrection) {
      setCorrectionPoints((prev) => [...prev, pt]);
    } else if (pickingConditionPin) {
      setDraftConditionPin(pt);
    }
  };

  const handleSubmitCorrection = async (detailsText: string): Promise<boolean> => {
    const res = await addReport(route.id, 'inaccurate', detailsText);
    return res !== false;
  };

  const handleSubmitCondition = async (draft: ConditionDraftInput) => {
    if (!activeUser) return { ok: false, error: 'Sign in to report conditions.' };
    const res = await submitRouteCondition(draft, { userId: activeUser.id, moderation });
    if (conditionScopeRef.current !== conditionScope) return res;
    if (res.ok) {
      await refreshConditions(route.id);
    }
    return res;
  };

  const handleResolveCondition = async (conditionId: string) => {
    if (!activeUser) return;
    setConditionsError(null);
    const res = await resolveRouteConditionById(conditionId, route.id, activeUser.id);
    if (conditionScopeRef.current !== conditionScope) return;
    if (res.ok) {
      await refreshConditions(route.id);
    } else {
      setConditionsError(res.error ?? 'Unable to resolve condition report.');
    }
  };

  const handleModerateCondition = async (conditionId: string, decision: 'approve' | 'reject' | 'expire') => {
    setConditionsError(null);
    const res = await moderateRouteConditionById(conditionId, route.id, decision);
    if (conditionScopeRef.current !== conditionScope) return;
    if (res.ok) {
      await refreshConditions(route.id);
    } else {
      setConditionsError(res.error ?? 'Unable to moderate condition report.');
    }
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

              {(normalizedRoadNotes || guidance || returnNotice || videoReference) && (
                <div className="notice notice-warn" style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
                  <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent)' }} aria-hidden="true" />
                  <div className="detail-wrap">
                    <strong style={{ color: 'var(--ink)', display: 'block', marginBottom: '0.2rem' }}>
                      Road guidance notice
                    </strong>
                    {returnNotice && <p>{returnNotice}</p>}
                    {normalizedRoadNotes && <span>{normalizedRoadNotes}</span>}
                    {videoReference && (
                      <p style={{ margin: '0.65rem 0 0' }}>
                        <a href={canonicalYouTubeUrl(videoReference)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                          Watch the route video on YouTube
                        </a>
                      </p>
                    )}
                    {guidance && (
                      <>
                        <p style={{ margin: normalizedRoadNotes ? '0.65rem 0' : '0 0 0.65rem' }}>{guidance.text}</p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem' }}>
                          {guidance.sources.map(({ label, url }) => (
                            <a key={url} href={url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>
                              {label}
                            </a>
                          ))}
                        </div>
                        {reviewedMapPinsSegments.length > 0 && (
                          <div style={{ marginTop: '0.65rem', display: 'grid', gap: '0.25rem' }}>
                            {reviewedMapPinsSegments.map((segment) => (
                              <a
                                key={segment.index}
                                href={segment.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ textDecoration: 'underline', fontWeight: 600, justifySelf: 'start' }}
                              >
                                {reviewedMapPinsSegments.length === 1
                                  ? 'Open saved track pins in Google Maps'
                                  : `Open saved track pins in Google Maps · Leg ${segment.index + 1} of ${segment.total}`}
                              </a>
                            ))}
                            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                              Uses points on the saved track, omitting original off-track pins and custom stops. Google Maps may still reroute.
                              {reviewedMapPinsSegments.length > 1 && ' Legs share endpoints. Plan all legs before departure and only switch when parked.'}
                              {route.id === 'faefa0a0-4de3-4d1a-875a-3e5e5652add2' && ' Uses the Price Canyon end of the saved track.'}
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {guidance?.alternative && (
                <div style={{ display: 'grid', gap: '0.7rem', minWidth: 0 }}>
                  <button type="button" className="btn btn-secondary btn-sm"
                    aria-expanded={previewScope === directionScopeKey}
                    aria-controls={ALTERNATIVE_PREVIEW_META[guidance.alternative].panelId}
                    onClick={() => setPreviewScope(current => current === directionScopeKey ? null : directionScopeKey)}>
                    {previewScope === directionScopeKey
                      ? `Hide ${ALTERNATIVE_PREVIEW_META[guidance.alternative].label}`
                      : `Preview ${ALTERNATIVE_PREVIEW_META[guidance.alternative].label}`}
                  </button>
                  <div id={ALTERNATIVE_PREVIEW_META[guidance.alternative].panelId} hidden={previewScope !== directionScopeKey}>
                    {previewScope === directionScopeKey && (
                      <Suspense fallback={<p role="status">{ALTERNATIVE_PREVIEW_META[guidance.alternative].loadingLabel}</p>}>
                        <TamiamiAlternative
                          alternative={guidance.alternative}
                          distanceUnit={distanceUnit}
                          theme={theme}
                          reversed={reversed}
                          onReverse={canReverse ? toggleReversed : undefined}
                        />
                      </Suspense>
                    )}
                  </div>
                </div>
              )}

              <div className="rm-actions-sticky" role="group" aria-label="Route actions">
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

            <div id="map" tabIndex={-1} style={{ display: 'grid', gap: '0.6rem', scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <button
                  type="button"
                  className={`btn ${reversed ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                  onClick={toggleReversed}
                  disabled={!canReverse}
                  aria-pressed={reversed}
                  aria-label="Reverse direction for map, navigation, GPX export, and ride planner"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{reversed ? 'Reversed direction' : 'Reverse direction'}</span>
                </button>
                <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }} role="status" aria-live="polite">
                  {!canReverse ? directionRestriction : reversed ? 'Viewing start-to-end reversed' : 'Viewing original direction'}
                </span>
              </div>
              {directionStorageFailed && (
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--accent)' }} role="status">
                  Direction kept for this session only — browser storage unavailable.
                </p>
              )}
              {reversed && (
                <div className="notice notice-warn" role="note" style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start' }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent)' }} aria-hidden="true" />
                  <span style={{ fontSize: '0.82rem' }}>{reversedWarningText}</span>
                </div>
              )}
              <RouteMap
                key={route.id}
                waypoints={activeRoute.waypoints}
                roadGeometry={displayRoad?.geometry ?? null}
                referenceTrack={displayProvenance.preservedTrack ?? null}
                correctionPoints={correctionPoints}
                conditionPins={conditionPins}
                draftPin={pickingConditionPin ? draftConditionPin : null}
                userLocation={activeLocation?.coords ?? null}
                nearbyRoutes={nearbyMapOverlays}
                onSelectNearbyRoute={handleSelectNearbyRoute}
                onMapClick={pickingCorrection || pickingConditionPin ? handleMapClick : undefined}
                pickingHint={
                  pickingCorrection
                    ? 'Correction mode active: click the map to add proposed track pins.'
                    : pickingConditionPin
                      ? 'Condition pin mode active: click the map to place the report location.'
                      : null
                }
                theme={theme}
                height={430}
                label={`Interactive map for ${normalizeDisplayText(route.title)}${reversed ? ' (reversed direction)' : ''}`}
              />
              {trackReady && (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                    <span style={{ flex: '1 1 240px' }}>
                      {displayRoad
                        ? `${activeReverseRoad ? 'Reverse road route' : 'Saved road route'}: ${formatDistance(displayRoad.distanceKm, distanceUnit)} · ${formatDuration(displayRoad.durationMinutes)} (OpenStreetMap data).`
                        : isAuthor
                          ? 'Showing approximate waypoint corridor. Use Edit to calculate and save road geometry.'
                          : 'Showing approximate waypoint corridor. Road geometry is calculated when the route owner creates or edits this route.'}
                      {' '}Google Maps may reroute onto faster paved roads.
                      {' '}{hasPreservedGpx
                        ? 'Download GPX track uses the original import.'
                        : activeReverseRoad
                          ? 'Download GPX track uses this reverse path.'
                          : hasSavedRoadTrack
                            ? 'Download GPX track uses the saved path.'
                            : 'Download GPX track connects waypoints with straight lines only.'}
                    </span>
                  </div>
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
                </>
              )}
            </div>

            {trackReady && (
              <div id="confidence" tabIndex={-1} style={{ scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN, minWidth: 0 }}>
                <RouteConfidencePanel
                  assessment={confidenceAssessment}
                  provenance={provenance}
                  referenceTrack={hasSavedRoadTrack ? calculatedRoad!.geometry : route.waypoints}
                  candidateTrack={calculatedRoad?.geometry ?? null}
                  canProposeCorrection={Boolean(activeUser)}
                  isLive={live}
                  isAuthor={isAuthor}
                  pickingCorrectionPoints={pickingCorrection}
                  correctionPoints={correctionPoints}
                  onTogglePickMode={(next) => {
                    setPickingCorrection(next);
                    if (next) setPickingConditionPin(false);
                  }}
                  onUndoCorrectionPoint={() => setCorrectionPoints((prev) => prev.slice(0, -1))}
                  onClearCorrectionPoints={() => setCorrectionPoints([])}
                  onSubmitCorrection={handleSubmitCorrection}
                />
              </div>
            )}

            <div id="conditions" tabIndex={-1} style={{ scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN, minWidth: 0 }}>
              <RouteConditionsPanel
                key={conditionScope}
                routeId={route.id}
                waypoints={route.waypoints}
                conditions={conditions}
                loading={conditionsLoading}
                supported={conditionsSupported}
                loadError={conditionsError}
                isLive={live}
                activeUserId={activeUser?.id ?? null}
                moderation={moderation}
                pickedLocation={draftConditionPin}
                pickingLocation={pickingConditionPin}
                onTogglePickLocation={(next) => {
                  setPickingConditionPin(next);
                  if (next) setPickingCorrection(false);
                }}
                onSelectMapLocation={(pt) => {
                  setDraftConditionPin(pt);
                  setPickingConditionPin(false);
                }}
                onSubmitCondition={handleSubmitCondition}
                onResolveCondition={handleResolveCondition}
                onModerateCondition={handleModerateCondition}
              />
            </div>

            <div style={{ display: 'grid', gap: '0.6rem' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <button
                  type="button"
                  className={`btn ${reversed ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                  onClick={toggleReversed}
                  disabled={!canReverse}
                  aria-pressed={reversed}
                  aria-label="Reverse direction for ride planner, stops, weather, and map"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{reversed ? 'Reversed direction' : 'Reverse direction'}</span>
                </button>
                <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  {!canReverse ? directionRestriction : reversed ? 'Planner using reversed track' : 'Planner using original track'}
                </span>
              </div>
              {directionStorageFailed && (
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--accent)' }} role="status">
                  Direction kept for this session only — browser storage unavailable.
                </p>
              )}
              {reversed && (
                <div className="notice notice-warn" role="note" style={{ display: 'flex', gap: '0.55rem', alignItems: 'flex-start' }}>
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent)' }} aria-hidden="true" />
                  <span style={{ fontSize: '0.82rem' }}>{reversedWarningText}</span>
                </div>
              )}
              {trackReady ? (
                <RideExtras
                  key={rideKey}
                  route={activeRoute}
                  preferenceWaypoints={route.waypoints}
                  offlineElevation={{
                    elevationGainFt: briefing.elevationGainFt ?? 0,
                    peakElevationFt: briefing.peakElevationFt ?? 0,
                    terrainEstimate: isTerrainEstimate(briefing.elevationProfile?.elevationSource),
                    directUsgsTerrain: briefing.elevationProfile?.elevationSource?.startsWith('USGS 3DEP') ?? false,
                    terrainSource: briefing.elevationProfile?.elevationSource === IGN_ELEVATION_SOURCE
                      || briefing.elevationProfile?.elevationSource?.startsWith('Mapzen Terrain Tiles · estimate ·')
                      ? briefing.elevationProfile.elevationSource
                      : undefined,
                  }}
                  calculatedRoad={displayRoad}
                  provenance={rideExtrasProvenance}
                  reversed={reversed}
                  conditions={conditions}
                  conditionsSupported={conditionsSupported}
                  conditionsLoading={conditionsLoading}
                  conditionsError={conditionsError}
                />
              ) : activeTrackError ? (
                <div id="track-error-fallback" tabIndex={-1} className="panel" role="alert" style={{ display: 'grid', gap: '0.65rem', scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN }}>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <AlertTriangle size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} aria-hidden="true" />
                    <strong style={{ color: 'var(--ink)' }}>Ride planner unavailable</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                    {activeTrackError} Exports and track-dependent planning are paused until retry succeeds.
                  </p>
                  <div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleRetryTrackLoad}
                      aria-label="Retry loading saved track details for ride planner"
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                </div>
              ) : (
                <p className="panel" role="status">Loading ride tools…</p>
              )}
            </div>

            <div id="notes" tabIndex={-1} className="panel" style={{ display: 'grid', gap: '1rem', scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN }}>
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
            {trackReady ? (
              <RideBriefingPanel
                route={activeRoute}
                briefing={briefing}
                distanceUnit={distanceUnit}
                activeLocationLabel={activeLocation?.label ?? null}
                mapsSegments={mapsSegments}
                navigationWarning={navigationWarning}
                googleToStartUrl={googleToStartUrl}
                onDownloadGpx={handleDownloadGpx}
                creatorName={creator?.displayName}
                creatorBike={creator?.bike || undefined}
                showBookmarkCount={!live}
                bookmarkCount={stats.bookmarkCount}
                completionCount={stats.completionCount}
              />
            ) : activeTrackError ? (
              <div className="panel" role="alert" style={{ display: 'grid', gap: '0.65rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <AlertTriangle size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} aria-hidden="true" />
                  <strong style={{ color: 'var(--ink)' }}>Could not load saved track</strong>
                </div>
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
                  {activeTrackError} GPX download and route briefing are disabled until retry succeeds.
                </p>
                <div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleRetryTrackLoad}
                    aria-label="Retry loading saved track details"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Retry
                  </button>
                </div>
              </div>
            ) : (
              <p className="panel" role="status">Loading saved track…</p>
            )}

            <div id="photos" tabIndex={-1} className="panel" style={{ display: 'grid', gap: '0.85rem', scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN }}>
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
                    const showCredit = !isVideo && parseCommonsUploadUrl(photo.url) !== null;
                    const thumbSrc = isVideo ? youTubeThumbnailUrl(photo.videoId!) : photo.url;
                    const isBroken = Boolean(brokenGallery[photo.id]);
                    return (
                      <figure key={photo.id} style={{ minWidth: 0, margin: 0, display: 'grid', gap: '0.35rem' }}>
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
                        {(photo.caption || showCredit) && (
                          <figcaption className="detail-wrap" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                            {showCredit
                              ? <CommonsCredit url={photo.url} caption={photo.caption} />
                              : normalizeDisplayText(photo.caption)}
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
