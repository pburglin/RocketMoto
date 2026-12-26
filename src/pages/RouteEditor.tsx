import { db, live } from '../lib/backend';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, MapPin, RefreshCw, Route, Trash2, Undo2, Upload } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteMap } from '../components/RouteMap';
import {
  createMissingRouteLookupManager,
  isValidRouteId,
  makeRouteRefreshKey,
  type MissingRouteLookupStatus,
} from '../lib/routeRefresh';
import {
  estimateDurationMinutes,
  formatCoord,
  formatDistance,
  formatDuration,
  formatElevation,
  lookupAddressOnline,
  polylineDistanceKm,
} from '../lib/geo';
import { ART_OPTIONS, pickRouteIllustration } from '../lib/artwork';
import { buildRoadCachePayload } from '../lib/polyline';
import { loadRouteRoadCache } from '../lib/roadCache';
import { loadRouteProvenanceMeta } from '../lib/routeExtrasLoader';
import {
  MAX_GPX_BYTES,
  buildEditorProvenancePayload,
  detectNavigationDeviations,
  formatNavigationDeviationSummary,
  parseGpxXml,
  sanitizeHttpsUrl,
  type RouteProvenanceMeta,
  type SurfaceBreakdown,
  type TechnicalSection,
} from '../lib/routeConfidence';
import { isTrailRoute, shouldPreserveVerifiedTrail } from '../lib/trailFidelity';
import {
  fetchRoadRoute,
  hasDistinctWaypoints,
  resolveSaveMetrics,
  waypointsEqual,
  type RoadRouteResult,
} from '../lib/routing';
import type { DistanceUnit, LatLng, RouteItem, RouteTag, SurfaceType } from '../types';

const METERS_PER_FOOT = 0.3048;

function elevationFtToDisplayInput(canonicalFt: string, unit: DistanceUnit): string {
  const trimmed = canonicalFt.trim();
  if (!trimmed) return '';
  if (unit === 'mi') return canonicalFt;
  const ft = Number(trimmed);
  if (!Number.isFinite(ft)) return '';
  return String(Math.round(ft * METERS_PER_FOOT));
}

function displayElevationToCanonicalFt(raw: string, unit: DistanceUnit): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return '';
  if (unit === 'mi') return trimmed;
  return String(Math.round(num / METERS_PER_FOOT));
}
import '../styles/ride-briefing.css';

const ALL_TAGS: RouteTag[] = [
  'curves',
  'mountain',
  'coastal',
  'scenic',
  'desert',
  'forest',
  'street',
  'dirt',
  'touring',
  'water',
];

const MISSING_STAGE_TABLE_CODES = new Set(['42P01', 'PGRST205']);

type StageProbeStatus = 'loading' | 'supported' | 'unsupported' | 'error';

/**
 * Bounded 1-row probe against `public.route_stages` to determine v2 schema
 * support when starting from minimal state where `state.stageSupport` is unknown.
 */
async function probeRouteStageSupport(signal?: AbortSignal): Promise<'supported' | 'unsupported' | 'error'> {
  if (!live || !db) return 'supported';
  if (signal?.aborted) return 'error';
  try {
    const { error } = await db.from('route_stages').select('route_id').limit(1);
    if (signal?.aborted) return 'error';
    if (!error) return 'supported';
    if (MISSING_STAGE_TABLE_CODES.has(error.code ?? '')) return 'unsupported';
    return 'error';
  } catch {
    return 'error';
  }
}

export function RouteEditor({ mode }: { mode: 'create' | 'edit' }) {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { state, activeUser, ensureRouteLoaded } = useApp();

  const activeUserId = activeUser?.id ?? null;
  const navKey = location.key || 'default';
  const editRouteId = mode === 'edit' ? (id ?? '') : '';
  const detailScopeKey = `${navKey}:${activeUserId ?? 'guest'}`;
  const currentDetailKey =
    mode === 'edit' && editRouteId ? makeRouteRefreshKey(detailScopeKey, editRouteId) : '';
  const currentProbeKey = activeUserId ?? 'guest';

  const lookupManagerRef = useRef(createMissingRouteLookupManager());
  const [detailState, setDetailState] = useState<{
    key: string;
    status: MissingRouteLookupStatus;
  } | null>(null);
  const [detailRetryCount, setDetailRetryCount] = useState(0);

  const [probeState, setProbeState] = useState<{
    key: string;
    status: StageProbeStatus;
  } | null>(null);
  const [probeRetryCount, setProbeRetryCount] = useState(0);

  const existing = mode === 'edit' ? state.routes.find((r) => r.id === editRouteId) : undefined;
  const knownStageSupport = state.stageSupport;

  // In live edit mode, require one full requested detail fetch via ensureRouteLoaded
  // before mounting the form (even if a card summary is already in state.routes).
  const shouldLoadDetail =
    live && Boolean(activeUserId) && mode === 'edit' && knownStageSupport !== false;

  useEffect(() => {
    if (!shouldLoadDetail) {
      setDetailState(null);
      return;
    }
    if (!isValidRouteId(editRouteId)) {
      setDetailState(currentDetailKey ? { key: currentDetailKey, status: 'not_found' } : null);
      return;
    }

    const keyForRun = currentDetailKey;
    const unsubscribe = lookupManagerRef.current.run(
      detailScopeKey,
      editRouteId,
      () => ensureRouteLoaded(editRouteId),
      (nextStatus) => {
        setDetailState({ key: keyForRun, status: nextStatus });
      },
    );

    return unsubscribe;
  }, [shouldLoadDetail, detailScopeKey, editRouteId, currentDetailKey, detailRetryCount, ensureRouteLoaded]);

  const activeDetailStatus: MissingRouteLookupStatus = !shouldLoadDetail
    ? 'found'
    : !isValidRouteId(editRouteId)
      ? 'not_found'
      : detailState?.key === currentDetailKey
        ? detailState.status
        : 'loading';

  // Probe route_stages only when live, signed in, and stageSupport is unknown.
  // In edit mode, wait until detail settles 'found' and ownership matches so
  // missing or unauthorized routes avoid an extra probe.
  const needsStageProbe =
    live &&
    Boolean(activeUserId) &&
    typeof knownStageSupport !== 'boolean' &&
    (mode === 'create' ||
      (activeDetailStatus === 'found' && Boolean(existing) && existing!.createdBy === activeUserId));

  useEffect(() => {
    if (!needsStageProbe) {
      setProbeState((prev) => (prev && prev.key !== currentProbeKey ? null : prev));
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const keyForRun = currentProbeKey;
    setProbeState({ key: keyForRun, status: 'loading' });

    probeRouteStageSupport(controller.signal).then((result) => {
      if (cancelled || controller.signal.aborted) return;
      setProbeState({ key: keyForRun, status: result });
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [needsStageProbe, currentProbeKey, probeRetryCount]);

  const stageStatus: StageProbeStatus = !live
    ? 'supported'
    : typeof knownStageSupport === 'boolean'
      ? knownStageSupport
        ? 'supported'
        : 'unsupported'
      : probeState?.key === currentProbeKey
        ? probeState.status
        : 'loading';

  if (!activeUser) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Sign in to manage routes</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            Open the rider menu to continue.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to routes
          </Link>
        </div>
      </div>
    );
  }

  if (live && knownStageSupport === false) {
    return (
      <p className="container section">
        Route editing requires the v2 database migration. Existing routes are still available.
      </p>
    );
  }

  if (mode === 'edit' && activeDetailStatus === 'loading') {
    return (
      <div className="container section">
        <div
          className="panel"
          style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.85rem' }}
        >
          <h1 className="panel-title">Loading route...</h1>
          <p role="status" style={{ color: 'var(--ink-muted)', margin: 0, fontSize: '0.9rem' }}>
            Loading full route details before opening the editor.
          </p>
        </div>
      </div>
    );
  }

  if (mode === 'edit' && activeDetailStatus === 'error') {
    return (
      <div className="container section">
        <div
          className="panel"
          style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.85rem' }}
        >
          <h1 className="panel-title">Could not load route</h1>
          <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
            Check your connection and try again.
          </p>
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (editRouteId) {
                  lookupManagerRef.current.clear(detailScopeKey, editRouteId);
                }
                setDetailRetryCount((n) => n + 1);
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Retry
            </button>
            <Link to="/search" className="btn btn-ghost">
              Explore routes
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'edit' && (activeDetailStatus === 'not_found' || !existing || existing.createdBy !== activeUser.id)) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Author-only edit</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            {existing && activeDetailStatus !== 'not_found'
              ? 'Only the rider who created this route can edit or delete it.'
              : 'Route not found.'}
          </p>
          <Link to={existing && activeDetailStatus !== 'not_found' ? `/routes/${existing.id}` : '/search'} className="btn btn-primary">
            {existing && activeDetailStatus !== 'not_found' ? 'Return to route' : 'Explore routes'}
          </Link>
        </div>
      </div>
    );
  }

  if (live && stageStatus === 'loading') {
    return (
      <div className="container section">
        <div
          className="panel"
          style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.85rem' }}
        >
          <h1 className="panel-title">Checking route editor...</h1>
          <p role="status" style={{ color: 'var(--ink-muted)', margin: 0, fontSize: '0.9rem' }}>
            Verifying route editing support before opening the form.
          </p>
        </div>
      </div>
    );
  }

  if (live && stageStatus === 'error') {
    return (
      <div className="container section">
        <div
          className="panel"
          style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.85rem' }}
        >
          <h1 className="panel-title">Could not verify editor availability</h1>
          <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
            Check your connection and try again.
          </p>
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setProbeRetryCount((n) => n + 1)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Retry
            </button>
            <Link to={existing ? `/routes/${existing.id}` : '/search'} className="btn btn-ghost">
              {existing ? 'Return to route' : 'Explore routes'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (live && stageStatus === 'unsupported') {
    return (
      <p className="container section">
        Route editing requires the v2 database migration. Existing routes are still available.
      </p>
    );
  }

  const formKey = `${mode}:${activeUser.id}:${existing?.id ?? 'new'}:${navKey}`;
  return <RouteEditorForm key={formKey} mode={mode} existing={existing} />;
}

function RouteEditorForm({ mode, existing }: { mode: 'create' | 'edit'; existing?: RouteItem }) {
  const navigate = useNavigate();
  const { state, activeUser, moderation, distanceUnit, theme, createRoute, updateRoute, deleteRoute } = useApp();

  const [title, setTitle] = useState(existing?.title ?? '');
  const [shortTitle, setShortTitle] = useState(existing?.shortTitle ?? '');
  const [subtitle, setSubtitle] = useState(existing?.subtitle ?? '');
  const [region, setRegion] = useState(existing?.region ?? (live ? '' : 'Central Arizona'));
  const [description, setDescription] = useState(existing?.description ?? '');
  const [roadNotes, setRoadNotes] = useState(
    existing?.roadNotes ?? 'Verify live road closures, weather, and surface conditions before departing.',
  );
  const [surface, setSurface] = useState<SurfaceType>(existing?.surface ?? 'paved');
  const [difficulty, setDifficulty] = useState<RouteItem['difficulty']>(
    existing?.difficulty ?? 'Moderate',
  );
  const [elevationGainFt, setElevationGainFt] = useState(String(existing?.elevationGainFt ?? 0));
  const [peakElevationFt, setPeakElevationFt] = useState(String(existing?.peakElevationFt ?? 0));
  const [elevationGainDraft, setElevationGainDraft] = useState<{ unit: DistanceUnit; raw: string } | null>(null);
  const [peakElevationDraft, setPeakElevationDraft] = useState<{ unit: DistanceUnit; raw: string } | null>(null);
  const [heroImage, setHeroImage] = useState(existing?.heroImage ?? '/yarnell.webp');
  const [hasCustomArtwork, setHasCustomArtwork] = useState<boolean>(Boolean(existing?.hasCustomArtwork));
  const [tags, setTags] = useState<Set<RouteTag>>(new Set(existing?.tags ?? ['scenic', 'curves']));
  const [waypoints, setWaypoints] = useState<LatLng[]>(existing?.waypoints ?? []);
  const [calculatedRoad, setCalculatedRoad] = useState<RoadRouteResult | null>(null);
  const [calculatedForKey, setCalculatedForKey] = useState<string>('');
  const [manualCalculatedKey, setManualCalculatedKey] = useState<string>('');
  const [cacheLoading, setCacheLoading] = useState(false);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [routingError, setRoutingError] = useState<string | null>(null);
  const [needsApproxConfirm, setNeedsApproxConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [startQuery, setStartQuery] = useState('');
  const [endQuery, setEndQuery] = useState('');
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // RM-101 & RM-107 provenance / GPX preservation / briefing metadata
  const [gpxImportInfo, setGpxImportInfo] = useState<{
    pointCount: number;
    distanceKm: number;
    isLoop: boolean;
    hasElevationData: boolean;
  } | null>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [importedFromGpx, setImportedFromGpx] = useState(false);
  const [importedAt, setImportedAt] = useState<string | null>(null);
  const [originalFilename, setOriginalFilename] = useState<string | null>(null);
  const [preservedTrack, setPreservedTrack] = useState<LatLng[] | null>(null);
  const [elevationProfile, setElevationProfile] = useState<Array<{ distanceKm: number; elevationFt: number }> | null>(null);
  const [provenanceSource, setProvenanceSource] = useState('');
  const [provenanceUrl, setProvenanceUrl] = useState('');
  const [direction, setDirection] = useState<'' | 'one_way' | 'out_and_back' | 'loop' | 'either'>('');
  const [pavedPct, setPavedPct] = useState('');
  const [mixedPct, setMixedPct] = useState('');
  const [gravelPct, setGravelPct] = useState('');
  const [dirtPct, setDirtPct] = useState('');
  const [unpavedPct, setUnpavedPct] = useState('');
  const [unknownPct, setUnknownPct] = useState('');
  const [technicalSections, setTechnicalSections] = useState<TechnicalSection[]>([]);
  const [newTechLabel, setNewTechLabel] = useState('');
  const [newTechMilepost, setNewTechMilepost] = useState('');
  const [newTechDesc, setNewTechDesc] = useState('');
  const [loadedProvenance, setLoadedProvenance] = useState<RouteProvenanceMeta>({});
  const [provenanceLoadedForId, setProvenanceLoadedForId] = useState<string | null>(null);
  const [provenanceLoading, setProvenanceLoading] = useState(false);
  const [provenanceError, setProvenanceError] = useState<string | null>(null);
  const [provenanceAttempt, setProvenanceAttempt] = useState(0);
  const [gpxReplaced, setGpxReplaced] = useState(false);
  const [gpxHasElevation, setGpxHasElevation] = useState(false);

  const routingAbortRef = useRef<AbortController | null>(null);
  const cacheAbortRef = useRef<AbortController | null>(null);
  const provenanceAbortRef = useRef<AbortController | null>(null);
  const routingSeqRef = useRef(0);
  const waypointsKeyRef = useRef('');

  const cancelCacheLoad = useCallback(() => {
    if (cacheAbortRef.current) {
      cacheAbortRef.current.abort();
      cacheAbortRef.current = null;
    }
    setCacheLoading(false);
  }, []);

  const cancelProvenanceLoad = useCallback(() => {
    if (provenanceAbortRef.current) {
      provenanceAbortRef.current.abort();
      provenanceAbortRef.current = null;
    }
    setProvenanceLoading(false);
  }, []);

  const cancelRouting = useCallback(() => {
    routingSeqRef.current += 1;
    if (routingAbortRef.current) {
      routingAbortRef.current.abort();
      routingAbortRef.current = null;
    }
    setRoutingLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      cancelRouting();
    };
  }, [cancelRouting]);

  const waypointsKey = useMemo(
    () => waypoints.map((p) => `${p.lat},${p.lng}`).join(';'),
    [waypoints],
  );
  waypointsKeyRef.current = waypointsKey;

  useEffect(() => {
    if (mode === 'edit' && existing) {
      setTitle(existing.title);
      setShortTitle(existing.shortTitle);
      setSubtitle(existing.subtitle);
      setRegion(existing.region);
      setDescription(existing.description);
      setRoadNotes(existing.roadNotes);
      setSurface(existing.surface);
      setDifficulty(existing.difficulty);
      setElevationGainFt(String(existing.elevationGainFt));
      setPeakElevationFt(String(existing.peakElevationFt));
      setElevationGainDraft(null);
      setPeakElevationDraft(null);
      setHeroImage(existing.heroImage);
      setHasCustomArtwork(Boolean(existing.hasCustomArtwork));
      setTags(new Set(existing.tags));
      setWaypoints(existing.waypoints);
      setCalculatedRoad(null);
      setCalculatedForKey('');
      setManualCalculatedKey('');
      setRoutingError(null);
      setNeedsApproxConfirm(false);
      setGpxReplaced(false);
      setGpxHasElevation(false);
      setGpxImportInfo(null);
      setGpxError(null);
      setLoadedProvenance({});
      setProvenanceLoadedForId(null);
      setProvenanceError(null);
      cancelRouting();
      cancelCacheLoad();
      setCacheLoading(true);

      const controller = new AbortController();
      cacheAbortRef.current = controller;
      let cancelled = false;
      const existingKey = existing.waypoints.map((p) => `${p.lat},${p.lng}`).join(';');
      waypointsKeyRef.current = existingKey;
      loadRouteRoadCache(existing.id, existing.waypoints, { signal: controller.signal })
        .then((cached) => {
          if (cancelled || controller.signal.aborted || waypointsKeyRef.current !== existingKey) return;
          if (cached) {
            setCalculatedRoad(cached);
            setCalculatedForKey(existingKey);
          }
          cacheAbortRef.current = null;
          setCacheLoading(false);
        })
        .catch(() => {
          if (!cancelled && !controller.signal.aborted) {
            cacheAbortRef.current = null;
            setCacheLoading(false);
          }
        });
      return () => {
        cancelled = true;
        controller.abort();
        cacheAbortRef.current = null;
      };
    }
  }, [mode, existing?.id, cancelRouting, cancelCacheLoad]);

  // Load provenance metadata with its own AbortController so waypoint edits (which
  // abort road cache loading) never cancel or bypass provenance loading.
  useEffect(() => {
    if (mode !== 'edit' || !existing) {
      cancelProvenanceLoad();
      setProvenanceLoadedForId(null);
      setProvenanceError(null);
      return;
    }
    const routeId = existing.id;
    cancelProvenanceLoad();
    setProvenanceLoading(true);
    setProvenanceError(null);
    setProvenanceLoadedForId(null);

    const controller = new AbortController();
    provenanceAbortRef.current = controller;
    let cancelled = false;

    loadRouteProvenanceMeta(routeId, {
      signal: controller.signal,
      localFallback: existing,
      throwOnError: true,
    })
      .then((meta) => {
        if (cancelled || controller.signal.aborted) return;
        setLoadedProvenance(meta);
        setImportedFromGpx(Boolean(meta.importedFromGpx));
        setImportedAt(meta.importedAt ?? null);
        setOriginalFilename(meta.originalFilename ?? null);
        setPreservedTrack(meta.preservedTrack ?? null);
        setElevationProfile(meta.elevationProfile ?? null);
        setProvenanceSource(meta.provenanceSource ?? '');
        setProvenanceUrl(meta.provenanceUrl ?? '');
        setDirection(meta.direction ?? '');
        setPavedPct(meta.surfaceBreakdown?.paved !== undefined ? String(meta.surfaceBreakdown.paved) : '');
        setMixedPct(meta.surfaceBreakdown?.mixed !== undefined ? String(meta.surfaceBreakdown.mixed) : '');
        setGravelPct(meta.surfaceBreakdown?.gravel !== undefined ? String(meta.surfaceBreakdown.gravel) : '');
        setDirtPct(meta.surfaceBreakdown?.dirt !== undefined ? String(meta.surfaceBreakdown.dirt) : '');
        setUnpavedPct(meta.surfaceBreakdown?.unpaved !== undefined ? String(meta.surfaceBreakdown.unpaved) : '');
        setUnknownPct(meta.surfaceBreakdown?.unknown !== undefined ? String(meta.surfaceBreakdown.unknown) : '');
        setTechnicalSections(meta.technicalSections ?? []);
        setProvenanceLoadedForId(routeId);
        setProvenanceError(null);
        setProvenanceLoading(false);
        if (provenanceAbortRef.current === controller) {
          provenanceAbortRef.current = null;
        }
      })
      .catch(() => {
        if (cancelled || controller.signal.aborted) return;
        setProvenanceLoadedForId(null);
        setProvenanceError('Check your connection and try again.');
        setProvenanceLoading(false);
        if (provenanceAbortRef.current === controller) {
          provenanceAbortRef.current = null;
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (provenanceAbortRef.current === controller) {
        provenanceAbortRef.current = null;
      }
    };
  }, [mode, existing?.id, provenanceAttempt, cancelProvenanceLoad]);

  // Auto-select the best illustration while creating unless the rider explicitly chose one.
  const recommendedArtwork = useMemo(
    () =>
      pickRouteIllustration({
        surface,
        difficulty,
        tags: Array.from(tags),
        title,
        subtitle,
        description,
        region,
      }),
    [surface, difficulty, tags, title, subtitle, description, region],
  );

  useEffect(() => {
    if (mode === 'create' && !hasCustomArtwork) {
      setHeroImage(recommendedArtwork);
    }
  }, [mode, hasCustomArtwork, recommendedArtwork]);

  const updateWaypoints = (updater: (prev: LatLng[]) => LatLng[]) => {
    cancelRouting();
    cancelCacheLoad();
    setWaypoints(updater);
    setCalculatedRoad(null);
    setCalculatedForKey('');
    setManualCalculatedKey('');
    setRoutingError(null);
    setNeedsApproxConfirm(false);
    setGpxHasElevation(false);
  };

  const activeCalculatedRoad =
    calculatedRoad && calculatedForKey === waypointsKey ? calculatedRoad : null;
  const hasMatchingCalculation = Boolean(activeCalculatedRoad);
  const hasManualCalculation = Boolean(activeCalculatedRoad && manualCalculatedKey === waypointsKey);

  const waypointsUnchanged =
    mode === 'edit' && Boolean(existing) && waypointsEqual(waypoints, existing!.waypoints);
  const provenanceReady =
    mode !== 'edit' ||
    (Boolean(existing) && provenanceLoadedForId === existing!.id && !provenanceLoading && !provenanceError);

  const previewDistanceKm = useMemo(() => polylineDistanceKm(waypoints), [waypoints]);
  const previewDurationMin = useMemo(
    () => estimateDurationMinutes(previewDistanceKm, surface),
    [previewDistanceKm, surface],
  );

  const briefing = useMemo(() => {
    const rawProvenanceUrl = provenanceUrl.trim();
    const safeProvenanceUrl = rawProvenanceUrl ? sanitizeHttpsUrl(rawProvenanceUrl) : null;
    if (rawProvenanceUrl && !safeProvenanceUrl) {
      return { error: 'Provenance source URL must start with https://.' };
    }

    const sbCandidate: SurfaceBreakdown = {};
    let sbEntered = false;
    for (const [key, raw] of [
      ['paved', pavedPct],
      ['mixed', mixedPct],
      ['gravel', gravelPct],
      ['dirt', dirtPct],
      ['unpaved', unpavedPct],
      ['unknown', unknownPct],
    ] as const) {
      if (raw.trim() !== '') {
        sbEntered = true;
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0 || val > 100) {
          return { error: 'Surface breakdown percentages must be between 0 and 100.' };
        }
        if (val > 0) sbCandidate[key] = val;
      }
    }
    let surfaceBreakdown: SurfaceBreakdown | null = null;
    if (sbEntered) {
      const sum = Object.values(sbCandidate).reduce((acc, v) => acc + (v ?? 0), 0);
      if (sum < 95 || sum > 105) {
        return { error: `Surface breakdown must total ~100% (currently ${sum}%). Leave blank if unknown.` };
      }
      surfaceBreakdown = sbCandidate;
    }

    const normalizedElevationGainFt = Math.max(0, Number(elevationGainFt) || 0);
    const normalizedPeakElevationFt = Math.max(0, Number(peakElevationFt) || 0);
    const provenancePayload = buildEditorProvenancePayload({
      mode,
      existing: existing
        ? {
            elevationGainFt: existing.elevationGainFt,
            peakElevationFt: existing.peakElevationFt,
            trailVerified: existing.trailVerified,
          }
        : undefined,
      loadedProvenance,
      pathUnchanged: waypointsUnchanged,
      manualRecalc: hasManualCalculation,
      gpxReplaced,
      gpxHasElevation,
      elevationGainFt: normalizedElevationGainFt,
      peakElevationFt: normalizedPeakElevationFt,
      elevationProfile,
      surfaceBreakdown,
      direction,
      technicalSections,
      provenanceSource,
      provenanceUrl: safeProvenanceUrl,
      importedFromGpx,
      importedAt,
      originalFilename,
      preservedTrack,
    });

    return { provenancePayload };
  }, [mode, existing, loadedProvenance, waypointsUnchanged, hasManualCalculation,
    gpxReplaced, gpxHasElevation, elevationGainFt, peakElevationFt, elevationProfile,
    pavedPct, mixedPct, gravelPct, dirtPct, unpavedPct, unknownPct, direction, technicalSections,
    provenanceSource, provenanceUrl, importedFromGpx, importedAt, originalFilename, preservedTrack]);

  const previewProvenance = briefing.provenancePayload;
  const discardedNoticeLabels = useMemo(() => {
    if (!previewProvenance || previewProvenance.discardedInherited.length === 0) return [];
    const fields = new Set(previewProvenance.discardedInherited);
    const labels: string[] = [];
    if (fields.has('surfaceBreakdown')) labels.push('surface breakdown');
    if (fields.has('technicalSections')) labels.push('technical sections');
    if (fields.has('elevationProfile')) labels.push('elevation profile');
    const dropGain = fields.has('elevationGainFt');
    const dropPeak = fields.has('peakElevationFt');
    if (dropGain && dropPeak) labels.push('elevation gain/peak');
    else if (dropGain) labels.push('elevation gain');
    else if (dropPeak) labels.push('peak elevation');
    return labels;
  }, [previewProvenance]);

  const gpxDeviation = useMemo(() => {
    if (!preservedTrack || preservedTrack.length < 2) return null;
    const candidate = activeCalculatedRoad?.geometry ?? waypoints;
    if (candidate.length < 2) return null;
    return detectNavigationDeviations(preservedTrack, candidate, { unit: distanceUnit });
  }, [preservedTrack, activeCalculatedRoad, waypoints, distanceUnit]);

  if (live && state.stageSupport === false) {
    return (
      <p className="container section">
        Route editing requires the v2 database migration. Existing routes are still available.
      </p>
    );
  }

  if (!activeUser) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Sign in to manage routes</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            Open the rider menu to continue.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to routes
          </Link>
        </div>
      </div>
    );
  }

  if (mode === 'edit' && (!existing || existing.createdBy !== activeUser.id)) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Author-only edit</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            {existing
              ? 'Only the rider who created this route can edit or delete it.'
              : 'Route not found.'}
          </p>
          <Link to={existing ? `/routes/${existing.id}` : '/search'} className="btn btn-primary">
            {existing ? 'Return to route' : 'Explore routes'}
          </Link>
        </div>
      </div>
    );
  }

  if (mode === 'edit' && existing && !provenanceReady) {
    return (
      <div className="container section">
        <div
          className="panel"
          style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '0.85rem' }}
        >
          {provenanceError ? (
            <>
              <h1 className="panel-title">Could not load route metadata</h1>
              <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
                {provenanceError}
              </p>
              <p style={{ color: 'var(--ink-muted)', margin: 0, fontSize: '0.9rem' }}>
                We need to load the saved track and its sources before you can edit this ride.
              </p>
              <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setProvenanceAttempt((n) => n + 1)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  Retry
                </button>
                <Link to={`/routes/${existing.id}`} className="btn btn-ghost">
                  Return to route
                </Link>
              </div>
            </>
          ) : (
            <>
              <h1 className="panel-title">Loading route metadata...</h1>
              <p role="status" style={{ color: 'var(--ink-muted)', margin: 0, fontSize: '0.9rem' }}>
                Loading the saved track and its sources.
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const toggleTag = (tag: RouteTag) => {
    setTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  const handleApplyAddresses = async () => {
    setGeoMsg('Looking up locations...');
    const [startMatch, endMatch] = await Promise.all([
      lookupAddressOnline(startQuery),
      lookupAddressOnline(endQuery),
    ]);
    if (!startMatch || !endMatch) {
      setGeoMsg('Could not resolve one or both places. Enter a city, ZIP code, street address, or lat,lng pair.');
      return;
    }
    updateWaypoints(() => [startMatch.coords, endMatch.coords]);
    setGeoMsg(`Placed start (${startMatch.label}) and end (${endMatch.label}). Click the map to refine intermediate waypoints.`);
  };

  const handleGpxFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    setGpxImportInfo(null);
    setGpxError(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.gpx') && !file.type.includes('gpx') && !file.type.includes('xml')) {
      input.value = '';
      setGpxError('Select a valid .gpx file. Route was not modified.');
      return;
    }
    if (file.size > MAX_GPX_BYTES) {
      input.value = '';
      setGpxError('GPX file exceeds the 5 MB safety limit. Route was not modified.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      input.value = '';
      if (typeof reader.result !== 'string') {
        setGpxError('Could not read GPX file contents. Route was not modified.');
        return;
      }
      const parsed = parseGpxXml(reader.result);
      if (!parsed.ok) {
        setGpxError(`${parsed.error} Route was not modified.`);
        return;
      }
      updateWaypoints(() => parsed.shapingWaypoints);
      setPreservedTrack(parsed.trackPoints);
      setImportedFromGpx(true);
      setImportedAt(new Date().toISOString());
      setOriginalFilename(file.name.slice(0, 120));
      setGpxReplaced(true);
      setGpxHasElevation(parsed.hasElevationData);
      if (!provenanceSource.trim()) {
        setProvenanceSource(`Imported GPX (${file.name.slice(0, 80)})`);
      }
      if (!title.trim() && parsed.name) {
        setTitle(parsed.name);
      }
      if (!description.trim() && parsed.description) {
        setDescription(parsed.description);
      }
      if (parsed.isLoop && !direction) {
        setDirection('loop');
      }
      if (parsed.hasElevationData) {
        setElevationProfile(parsed.elevationProfile);
        setElevationGainFt(String(parsed.elevationGainFt));
        setPeakElevationFt(String(parsed.peakElevationFt));
      } else {
        setElevationProfile(null);
        setElevationGainFt('0');
        setPeakElevationFt('0');
      }
      setElevationGainDraft(null);
      setPeakElevationDraft(null);
      setGpxImportInfo({
        pointCount: parsed.trackPoints.length,
        distanceKm: parsed.distanceKm,
        isLoop: parsed.isLoop,
        hasElevationData: parsed.hasElevationData,
      });
    };
    reader.onerror = () => {
      input.value = '';
      setGpxError('Failed to read the selected GPX file. Route was not modified.');
    };
    reader.readAsText(file);
  };

  const handleAddTechnicalSection = () => {
    const label = newTechLabel.trim();
    if (!label) return;
    setTechnicalSections((prev) => [
      ...prev,
      {
        id: `tech-${Date.now()}-${prev.length + 1}`,
        label: label.slice(0, 100),
        milepost: newTechMilepost.trim() ? newTechMilepost.trim().slice(0, 40) : undefined,
        description: newTechDesc.trim() ? newTechDesc.trim().slice(0, 240) : undefined,
      },
    ]);
    setNewTechLabel('');
    setNewTechMilepost('');
    setNewTechDesc('');
  };

  const handleCalculateRoad = async () => {
    cancelRouting();
    const seq = routingSeqRef.current;
    const controller = new AbortController();
    routingAbortRef.current = controller;
    setRoutingError(null);
    setRoutingLoading(true);
    const outcome = await fetchRoadRoute(waypoints, { signal: controller.signal });
    if (seq !== routingSeqRef.current || controller.signal.aborted || (!outcome.ok && outcome.aborted)) {
      return;
    }
    routingAbortRef.current = null;
    if (outcome.ok) {
      setCalculatedRoad(outcome.route);
      setCalculatedForKey(waypointsKey);
      setManualCalculatedKey(waypointsKey);
      setNeedsApproxConfirm(false);
    } else {
      setCalculatedRoad(null);
      setCalculatedForKey('');
      setManualCalculatedKey('');
      setRoutingError(outcome.error);
    }
    setRoutingLoading(false);
  };

  const persistRoute = async (opts: { allowApproximate?: boolean } = {}) => {
    setFormError(null);

    if (mode === 'edit' && !provenanceReady) {
      setFormError('Wait for route provenance metadata to finish loading before saving.');
      return;
    }
    if (gpxError) {
      setFormError('Resolve or dismiss the rejected GPX import error before saving.');
      return;
    }
    if (!title.trim()) {
      setFormError('Enter a route title.');
      return;
    }
    if (!hasDistinctWaypoints(waypoints)) {
      const minSpacingLabel = formatElevation(50 / METERS_PER_FOOT, distanceUnit);
      setFormError(`Add at least two distinct waypoints (more than ${minSpacingLabel} apart) before saving.`);
      return;
    }

    if (!briefing.provenancePayload) {
      setFormError(briefing.error);
      return;
    }
    const provenancePayload = briefing.provenancePayload;

    const preserveTrail =
      !gpxReplaced &&
      shouldPreserveVerifiedTrail({
        mode,
        isTrail: isTrailRoute({ surface, difficulty, tags: Array.from(tags) }),
        trailVerified: existing?.trailVerified,
        hasCachedGeometry: hasMatchingCalculation && !hasManualCalculation,
        waypointsUnchanged,
        manualRecalc: hasManualCalculation,
      });
    const needRoadCalc = !preserveTrail && (mode === 'create' || !waypointsUnchanged || gpxReplaced);
    let roadForSave: RoadRouteResult | null = hasMatchingCalculation ? calculatedRoad : null;
    let roadCachePayload: RouteItem['roadCache'] = undefined;

    if (preserveTrail) {
      // Never auto-recalculate or overwrite verified trail geometry with paved shortcuts.
      roadCachePayload = undefined;
    } else if (hasManualCalculation && calculatedRoad) {
      // Save manually calculated geometry even on an unchanged legacy route with no prior cache.
      roadCachePayload = buildRoadCachePayload(waypoints, calculatedRoad);
    } else if (needRoadCalc) {
      if (roadForSave) {
        roadCachePayload = buildRoadCachePayload(waypoints, roadForSave);
      } else if (opts.allowApproximate) {
        roadCachePayload = null;
      } else {
        setSaving(true);
        setRoutingError(null);
        setRoutingLoading(true);
        const controller = new AbortController();
        routingAbortRef.current = controller;
        const seq = ++routingSeqRef.current;
        const outcome = await fetchRoadRoute(waypoints, { signal: controller.signal });
        if (seq !== routingSeqRef.current || controller.signal.aborted) {
          setSaving(false);
          return;
        }
        routingAbortRef.current = null;
        setRoutingLoading(false);
        if (outcome.ok) {
          roadForSave = outcome.route;
          setCalculatedRoad(outcome.route);
          setCalculatedForKey(waypointsKey);
          setManualCalculatedKey(waypointsKey);
          setNeedsApproxConfirm(false);
          roadCachePayload = buildRoadCachePayload(waypoints, outcome.route);
        } else {
          setCalculatedRoad(null);
          setCalculatedForKey('');
          setManualCalculatedKey('');
          setSaving(false);
          setRoutingError(outcome.error);
          setNeedsApproxConfirm(true);
          return;
        }
      }
    }

    const metrics = resolveSaveMetrics({
      mode,
      waypoints,
      originalWaypoints: existing?.waypoints,
      originalDistanceKm: existing?.distanceKm,
      originalDurationMinutes: existing?.durationMinutes,
      calculatedRoad: needRoadCalc || hasManualCalculation ? roadForSave : null,
      previewDistanceKm,
      previewDurationMinutes: previewDurationMin,
    });

    const chosenArtwork = hasCustomArtwork ? heroImage : recommendedArtwork;
    const payload = {
      title: title.trim(),
      shortTitle: shortTitle.trim() || title.trim().slice(0, 28),
      subtitle: subtitle.trim() || (region.trim() ? `${region.trim()} motorcycle route.` : 'Community motorcycle route.'),
      region: region.trim(),
      description: description.trim() || subtitle.trim() || title.trim(),
      roadNotes: roadNotes.trim() || 'Check road closures and weather before riding.',
      surface,
      difficulty,
      elevationGainFt: provenancePayload.elevationGainFt,
      peakElevationFt: provenancePayload.peakElevationFt,
      distanceKm: metrics.distanceKm,
      durationMinutes: metrics.durationMinutes,
      waypoints,
      startPoint: waypoints[0],
      endPoint: waypoints[waypoints.length - 1],
      heroImage: chosenArtwork,
      hasCustomArtwork,
      heroObjectPosition: existing?.heroObjectPosition || '75% 60%',
      tags: Array.from(tags),
      // Never allow arbitrary client creation of trailVerified=true; preserve only when
      // editing metadata on an already-verified route with unchanged waypoints and no GPX replacement.
      trailVerified: provenancePayload.trailVerified,
      ...provenancePayload.details,
      ...(roadCachePayload !== undefined ? { roadCache: roadCachePayload } : {}),
    };

    setSaving(true);
    try {
      if (mode === 'create') {
        const created = await createRoute(payload);
        if (created) {
          navigate(created.id === 'pending' ? '/submissions' : `/routes/${created.id}`);
        }
      } else if (existing) {
        const ok = await updateRoute(existing.id, payload);
        if (ok) navigate(`/routes/${existing.id}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistRoute({ allowApproximate: false });
  };

  const handleDelete = async () => {
    if (existing && window.confirm('Delete this route? This cannot be undone.') && (await deleteRoute(existing.id))) {
      navigate('/profile');
    }
  };

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title">{mode === 'create' ? 'Add Route' : 'Edit Route'}</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            Plot waypoints by clicking the map or entering cities / coordinates.{' '}
            {live ? 'Save to share this route with the community.' : 'Demo changes stay in memory for this session.'}
          </p>
        </div>
        {mode === 'edit' && existing && (
          <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete}>
            <Trash2 size={14} aria-hidden="true" />
            Delete route
          </button>
        )}
      </div>

      {live && moderation.supported && !moderation.isTrusted && (
        <div role="note" className="notice notice-warn" style={{ marginBottom: '1.25rem' }}>
          <strong>First-contribution review:</strong> Your submission will be sent to the private moderation queue.
          {mode === 'edit' ? ' The existing public route stays live until approved.' : ' Once approved, future contributions publish directly.'}
          {' '}<Link to="/submissions" style={{ color: 'var(--course)', fontWeight: 600 }}>View My submissions</Link>.
        </div>
      )}

      <form onSubmit={handleSubmit} className="detail-grid">
        <div style={{ display: 'grid', gap: '1.25rem', minWidth: 0 }}>
          <div className="panel" style={{ display: 'grid', gap: '0.9rem' }}>
            <h2 className="panel-title" style={{ marginBottom: 0 }}>Route waypoints</h2>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.65rem', alignItems: 'end' }}>
              <div className="field">
                <label htmlFor="start-addr">Start city or lat,lng</label>
                <input
                  id="start-addr"
                  type="text"
                  className="input"
                  value={startQuery}
                  onChange={(e) => setStartQuery(e.target.value)}
                  placeholder="e.g. Wickenburg"
                />
              </div>
              <div className="field">
                <label htmlFor="end-addr">End city or lat,lng</label>
                <input
                  id="end-addr"
                  type="text"
                  className="input"
                  value={endQuery}
                  onChange={(e) => setEndQuery(e.target.value)}
                  placeholder="e.g. Prescott"
                />
              </div>
              <button type="button" className="btn btn-secondary" onClick={handleApplyAddresses}>
                <MapPin size={15} aria-hidden="true" />
                Place points
              </button>
            </div>

            {geoMsg && (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--course)' }}>{geoMsg}</p>
            )}
            <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--ink-dim)' }}>
              Address lookup runs only on click via OpenStreetMap Nominatim (no autocomplete). Road geometry is calculated once on create or waypoint edit (sending ordered waypoints to router.project-osrm.org) and cached for all riders so viewing routes never calls OSRM.
            </p>

            <div className="rm-gpx-box">
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <strong style={{ fontSize: '0.86rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Upload size={14} aria-hidden="true" />
                  Import GPX track (preserves original geometry)
                </strong>
                {preservedTrack && preservedTrack.length >= 2 && (
                  <span className="rm-conf-badge rm-conf-badge--calculated_route">
                    GPX preserved · {preservedTrack.length} pts
                  </span>
                )}
              </div>
              <input
                id="route-gpx-file"
                type="file"
                accept=".gpx,application/gpx+xml,text/xml"
                onChange={handleGpxFileUpload}
                aria-label="Import GPX track file"
              />
              {gpxImportInfo && (
                <p role="status" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ok)' }}>
                  Preserved {gpxImportInfo.pointCount} GPX track points ({formatDistance(gpxImportInfo.distanceKm, distanceUnit, 1)}
                  {gpxImportInfo.isLoop ? ', loop detected' : ''}
                  {gpxImportInfo.hasElevationData ? ', elevation profile extracted' : ', no elevation data in file'}). Saving keeps verification off until reviewed.
                </p>
              )}
              {gpxError && (
                <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--danger)', flex: '1 1 200px' }}>{gpxError}</p>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setGpxError(null)}
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>

            <RouteMap
              waypoints={waypoints}
              roadGeometry={activeCalculatedRoad?.geometry ?? null}
              referenceTrack={preservedTrack}
              interactive
              theme={theme}
              height={390}
              onMapClick={(pt) => updateWaypoints((prev) => [...prev, pt])}
              label="Interactive route builder map"
            />

            {gpxDeviation && (
              <div
                className={`rm-deviation-box${gpxDeviation.hasDeviation ? '' : ' rm-deviation-box--ok'}`}
                role={gpxDeviation.hasDeviation ? 'alert' : 'note'}
              >
                <strong>
                  {gpxDeviation.bypassDetected
                    ? 'Bypass / deviation vs preserved GPX'
                    : gpxDeviation.hasDeviation
                      ? 'Deviation vs preserved GPX'
                      : 'Matches preserved GPX track'}
                </strong>
                <span style={{ color: 'var(--ink-muted)' }}>{formatNavigationDeviationSummary(gpxDeviation, distanceUnit)}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="tabular" style={{ fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
                {activeCalculatedRoad ? (
                  <>
                    Road route (OSRM):{' '}
                    <strong style={{ color: 'var(--course)' }}>
                      {formatDistance(activeCalculatedRoad.distanceKm, distanceUnit)}
                    </strong>{' '}
                    · Est.{' '}
                    <strong style={{ color: 'var(--course)' }}>
                      {formatDuration(activeCalculatedRoad.durationMinutes)}
                    </strong>
                  </>
                ) : waypointsUnchanged && existing ? (
                  <>
                    Saved route:{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {formatDistance(existing.distanceKm, distanceUnit)}
                    </strong>{' '}
                    · Est.{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {formatDuration(existing.durationMinutes)}
                    </strong>{' '}
                    (preserved)
                  </>
                ) : (
                  <>
                    Straight-line preview:{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {hasDistinctWaypoints(waypoints) ? formatDistance(previewDistanceKm, distanceUnit) : '—'}
                    </strong>{' '}
                    · Est.{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {hasDistinctWaypoints(waypoints) ? formatDuration(previewDurationMin) : '—'}
                    </strong>
                  </>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCalculateRoad}
                  disabled={routingLoading || cacheLoading || hasMatchingCalculation || !hasDistinctWaypoints(waypoints)}
                >
                  {routingError ? <RefreshCw size={14} aria-hidden="true" /> : <Route size={14} aria-hidden="true" />}
                  {routingLoading
                    ? 'Calculating...'
                    : cacheLoading
                      ? 'Loading cache...'
                      : routingError
                        ? 'Retry road route'
                        : 'Calculate road route'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => updateWaypoints((prev) => prev.slice(0, -1))}
                  disabled={waypoints.length === 0}
                >
                  <Undo2 size={14} aria-hidden="true" />
                  Undo point
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => updateWaypoints(() => [])}
                  disabled={waypoints.length === 0}
                >
                  Clear points
                </button>
              </div>
            </div>

            {routingError && (
              <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--accent)' }}>
                {routingError}
              </p>
            )}

            {waypoints.length > 0 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)', display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem' }} className="tabular">
                <span>Start: {formatCoord(waypoints[0])}</span>
                {waypoints.length > 1 && <span>End: {formatCoord(waypoints[waypoints.length - 1])}</span>}
              </div>
            )}
          </div>
        </div>

        <div className="panel" style={{ display: 'grid', gap: '0.95rem', minWidth: 0 }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>Details</h2>

          <div className="field">
            <label htmlFor="route-title">Route title *</label>
            <input
              id="route-title"
              type="text"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Skull Valley Loop"
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.75rem' }}>
            <div className="field">
              <label htmlFor="route-short">Short label</label>
              <input
                id="route-short"
                type="text"
                className="input"
                value={shortTitle}
                onChange={(e) => setShortTitle(e.target.value)}
                placeholder="Skull Valley"
              />
            </div>
            <div className="field">
              <label htmlFor="route-region">Region</label>
              <input
                id="route-region"
                type="text"
                className="input"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="route-subtitle">One-line summary</label>
            <input
              id="route-subtitle"
              type="text"
              className="input"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Fast granite sweepers west of Prescott."
            />
          </div>

          <div className="field">
            <label htmlFor="route-desc">Description</label>
            <textarea
              id="route-desc"
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What riders should expect along the route..."
            />
          </div>

          <div className="field">
            <label htmlFor="route-notes">Road &amp; surface cautions</label>
            <textarea
              id="route-notes"
              className="textarea"
              style={{ minHeight: 72 }}
              value={roadNotes}
              onChange={(e) => setRoadNotes(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.75rem' }}>
            <div className="field">
              <label htmlFor="route-surface">Surface</label>
              <select
                id="route-surface"
                className="select"
                value={surface}
                onChange={(e) => setSurface(e.target.value as SurfaceType)}
              >
                <option value="unknown">Not specified</option>
                <option value="paved">Paved</option>
                <option value="mixed">Mixed</option>
                <option value="gravel">Gravel</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="route-diff">Difficulty</label>
              <select
                id="route-diff"
                className="select"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as RouteItem['difficulty'])}
              >
                <option value="Unknown">Not specified</option>
                {existing?.difficulty === 'Easy' && <option value="Easy">Easy</option>}
                <option value="Moderate">Moderate</option>
                <option value="Technical">Technical</option>
                <option value="Backcountry">Backcountry</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.75rem' }}>
            <div className="field">
              <label htmlFor="route-gain">Elevation gain ({distanceUnit === 'km' ? 'm' : 'ft'})</label>
              <input
                id="route-gain"
                type="number"
                min="0"
                className="input"
                value={
                  elevationGainDraft && elevationGainDraft.unit === distanceUnit
                    ? elevationGainDraft.raw
                    : elevationFtToDisplayInput(elevationGainFt, distanceUnit)
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  setElevationGainDraft({ unit: distanceUnit, raw });
                  setElevationGainFt(displayElevationToCanonicalFt(raw, distanceUnit));
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="route-peak">Peak elevation ({distanceUnit === 'km' ? 'm' : 'ft'})</label>
              <input
                id="route-peak"
                type="number"
                min="0"
                className="input"
                value={
                  peakElevationDraft && peakElevationDraft.unit === distanceUnit
                    ? peakElevationDraft.raw
                    : elevationFtToDisplayInput(peakElevationFt, distanceUnit)
                }
                onChange={(e) => {
                  const raw = e.target.value;
                  setPeakElevationDraft({ unit: distanceUnit, raw });
                  setPeakElevationFt(displayElevationToCanonicalFt(raw, distanceUnit));
                }}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="route-direction">Direction (optional)</label>
            <select
              id="route-direction"
              className="select"
              value={direction}
              onChange={(e) => setDirection(e.target.value as '' | 'one_way' | 'out_and_back' | 'loop' | 'either')}
            >
              <option value="">Not specified</option>
              <option value="one_way">One-way</option>
              <option value="out_and_back">Out &amp; back</option>
              <option value="loop">Loop</option>
              <option value="either">Either direction</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.65rem' }}>
            <div className="field">
              <label htmlFor="route-prov-source">Provenance source (optional)</label>
              <input
                id="route-prov-source"
                type="text"
                className="input"
                value={provenanceSource}
                onChange={(e) => setProvenanceSource(e.target.value)}
                placeholder="e.g. USFS MVUM / Rider GPX"
              />
            </div>
            <div className="field">
              <label htmlFor="route-prov-url">Source URL (HTTPS, optional)</label>
              <input
                id="route-prov-url"
                type="url"
                className="input"
                value={provenanceUrl}
                onChange={(e) => setProvenanceUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>

          <div className="field">
            <label>Documented surface breakdown % (optional, must total ~100%)</label>
            <small>Use Unpaved only where the source does not distinguish dirt from gravel. Count each stretch once.</small>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))', gap: '0.45rem' }}>
              <input type="number" min="0" max="100" step="any" className="input" placeholder="Paved" aria-label="Paved percentage" value={pavedPct} onChange={(e) => setPavedPct(e.target.value)} />
              <input type="number" min="0" max="100" step="any" className="input" placeholder="Mixed" aria-label="Mixed percentage" value={mixedPct} onChange={(e) => setMixedPct(e.target.value)} />
              <input type="number" min="0" max="100" step="any" className="input" placeholder="Gravel" aria-label="Gravel percentage" value={gravelPct} onChange={(e) => setGravelPct(e.target.value)} />
              <input type="number" min="0" max="100" step="any" className="input" placeholder="Dirt" aria-label="Dirt percentage" value={dirtPct} onChange={(e) => setDirtPct(e.target.value)} />
              <input type="number" min="0" max="100" step="any" className="input" placeholder="Unpaved" aria-label="Unpaved percentage" value={unpavedPct} onChange={(e) => setUnpavedPct(e.target.value)} />
              <input type="number" min="0" max="100" step="any" className="input" placeholder="Unknown" aria-label="Unknown percentage" value={unknownPct} onChange={(e) => setUnknownPct(e.target.value)} />
            </div>
          </div>

          <div className="field">
            <label>Technical sections (optional, evidence-only)</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: '0.45rem' }}>
              <input type="text" className="input" placeholder="Section label (e.g. Creek crossing)" value={newTechLabel} onChange={(e) => setNewTechLabel(e.target.value)} />
              <input type="text" className="input" placeholder={distanceUnit === 'km' ? 'KM marker' : 'Milepost'} value={newTechMilepost} onChange={(e) => setNewTechMilepost(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <input type="text" className="input" style={{ flex: '1 1 200px' }} placeholder="Short guidance note (optional)" value={newTechDesc} onChange={(e) => setNewTechDesc(e.target.value)} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddTechnicalSection} disabled={!newTechLabel.trim()}>
                Add section
              </button>
            </div>
            {technicalSections.length > 0 && (
              <ul className="rm-tech-list">
                {technicalSections.map((sec) => (
                  <li key={sec.id} className="rm-tech-item">
                    <div className="rm-tech-head">
                      <strong>{sec.label}{sec.milepost ? ` (${sec.milepost})` : ''}</strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setTechnicalSections((prev) => prev.filter((item) => item.id !== sec.id))}
                      >
                        Remove
                      </button>
                    </div>
                    {sec.description && <span style={{ color: 'var(--ink-muted)' }}>{sec.description}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="field">
            <label htmlFor="route-art">Route artwork</label>
            <select
              id="route-art"
              className="select"
              value={heroImage}
              onChange={(e) => {
                setHeroImage(e.target.value);
                setHasCustomArtwork(true);
              }}
            >
              {ART_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Tags</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {ALL_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`tag-chip${tags.has(tag) ? ' active' : ''}`}
                  aria-pressed={tags.has(tag)}
                  onClick={() => toggleTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          {discardedNoticeLabels.length > 0 && (
            <div className="notice notice-warn" role="note" style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
              <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
              <span>
                Saving will discard inherited {discardedNoticeLabels.join(', ')} because the route path changed.
                Review the new path before saving.
              </span>
            </div>
          )}

          {formError && (
            <div className="notice notice-warn" role="alert" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {needsApproxConfirm && routingError && (
            <div className="notice notice-warn" role="alert" style={{ display: 'grid', gap: '0.6rem' }}>
              <span>
                Could not calculate road geometry from OSRM ({routingError}). You can retry, or save this route as an approximate waypoint corridor without caching fallback geometry.
              </span>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void persistRoute({ allowApproximate: false })}
                  disabled={saving || routingLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  Retry road route
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => void persistRoute({ allowApproximate: true })}
                  disabled={saving || routingLoading}
                >
                  Save as approximate
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Link to={existing ? `/routes/${existing.id}` : '/search'} className="btn btn-ghost">
              Cancel
            </Link>
            <button type="submit" className="btn btn-primary" disabled={saving || routingLoading}>
              {saving ? 'Saving...' : mode === 'create' ? 'Save route' : 'Save changes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
