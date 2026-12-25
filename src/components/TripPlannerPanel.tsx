import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  BedDouble,
  ChevronsUp,
  Copy,
  Download,
  Fuel,
  Link2,
  Lock,
  MapPin,
  Plus,
  QrCode,
  Route as RouteIcon,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { normalizeDisplayText } from '../lib/artwork';
import { db, live } from '../lib/backend';
import { formatDateShort, formatDistance, formatDuration, formatElevation } from '../lib/geo';
import { buildQrSvgPath, encodeQrMatrix } from '../lib/qrCode';
import { hydrateRouteRoadCaches, loadRoutesByIdsBatched } from '../lib/repository';
import { loadRouteProvenanceMeta } from '../lib/routeExtrasLoader';
import {
  TRIP_EXPORT_PROVENANCE_CONCURRENCY,
  TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE,
  TRIP_EXPORT_ROUTE_BATCH_SIZE,
  prepareOwnerTripGpxExport,
} from '../lib/tripExport';
import {
  addRideToDay,
  addTripDay,
  addTripStop,
  buildGpxFromSharedSnapshot,
  hasReversedOneWaySnapshot,
  buildSharedTripSnapshot,
  buildTripShareUrl,
  canReverseRide,
  computeDayTotals,
  computeFuelGapsForDay,
  computeTripTotals,
  createTrip,
  distanceInputToKm,
  getTripRangeLimits,
  hasBlockedReversal,
  kmToDistanceInput,
  reconcileSavedTrip,
  generateShareToken,
  knownRideGainFt,
  sharedTripClimb,
  type ClimbSummary,
  moveRideInDay,
  moveRideToDay,
  removeRideFromDay,
  removeTripDay,
  removeTripStop,
  resolveConnectorForPair,
  sanitizeSnapshotForRecipient,
  sanitizeTripFilename,
  toggleRideReversal,
  updateRidePrivateNote,
  updateTripDayMeta,
  updateTripSettings,
  upsertDayConnector,
  type SharedTripSnapshot,
  type TripItinerary,
  type TripShareRecord,
  type TripStopKind,
} from '../lib/tripPlanner';
import {
  createOwnerTripShare,
  deleteOwnerTrip,
  listOwnerTripShares,
  loadOwnerTrips,
  revokeOwnerTripShare,
  saveOwnerTrip,
} from '../lib/tripPlannerBackend';
import type { DistanceUnit, RouteItem } from '../types';

function downloadTextFile(filename: string, content: string, mime = 'application/gpx+xml'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function StopIcon({ kind }: { kind: TripStopKind }) {
  if (kind === 'lodging') return <BedDouble size={13} aria-hidden="true" />;
  if (kind === 'meetup') return <Users size={13} aria-hidden="true" />;
  if (kind === 'fuel') return <Fuel size={13} aria-hidden="true" />;
  return <MapPin size={13} aria-hidden="true" />;
}

interface FuelRide {
  id: string;
  reversed: boolean;
  title: string;
}

function fuelRideLabel(ride: FuelRide, index: number) {
  return `Ride ${index + 1} · ${normalizeDisplayText(ride.title)}${ride.reversed ? ' (reversed)' : ''}`;
}

function FuelPlacement({ rides, beforeRideEntryId }: { rides: FuelRide[]; beforeRideEntryId?: string }) {
  const index = rides.findIndex(ride => ride.id === beforeRideEntryId);
  return (
    <span className="trip-fuel-placement">
      {index < 0
        ? 'Unplaced · Does not reset fuel range'
        : `Refuel at the start of ${fuelRideLabel(rides[index], index)}`}
    </span>
  );
}

export function QrCodeSvg({ url, size = 180 }: { url: string; size?: number }) {
  const encoded = useMemo(() => encodeQrMatrix(url), [url]);
  if (!encoded) {
    return (
      <div className="trip-qr-box" style={{ maxWidth: size }}>
        <span className="trip-qr-caption">Link too long for offline QR. Copy the URL instead.</span>
      </div>
    );
  }
  const { viewBoxSize, path } = buildQrSvgPath(encoded, 4);
  return (
    <div className="trip-qr-box">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        role="img"
        aria-label="Scannable QR code for this trip share link"
        shapeRendering="crispEdges"
      >
        <rect width={viewBoxSize} height={viewBoxSize} fill="#ffffff" />
        <path d={path} fill="#0d0c0b" />
      </svg>
      <span className="trip-qr-caption">Scan to open trip (no external QR API)</span>
    </div>
  );
}

function TripClimb({ totals }: { totals: ClimbSummary }) {
  const { distanceUnit } = useApp();
  if (totals.elevationGainFt === null) return null;
  return (
    <div className="trip-kpi-cell">
      <div className="trip-kpi-value tabular">{formatElevation(totals.elevationGainFt, distanceUnit)}</div>
      <div className="trip-kpi-label">{totals.climbIncomplete ? 'Known climb (partial)' : 'Total climb'}</div>
    </div>
  );
}

interface SharedTripRecipientViewProps {
  snapshot: SharedTripSnapshot;
  expiresAt: string | null;
  createdAt: string;
}

export function SharedTripRecipientView({
  snapshot,
  expiresAt,
  createdAt,
}: SharedTripRecipientViewProps) {
  const { distanceUnit } = useApp();
  const safe = useMemo(() => sanitizeSnapshotForRecipient(snapshot), [snapshot]);

  const totals = useMemo(() => {
    let totalKm = 0;
    let totalMin = 0;
    let rideCount = 0;
    for (const day of safe.days) {
      for (const ride of day.rides) {
        rideCount += 1;
        totalKm += ride.distanceKm;
        totalMin += ride.durationMinutes;
      }
      for (const conn of day.connectors) {
        totalKm += conn.distanceKm;
        totalMin += conn.durationMinutes;
      }
    }
    return { totalKm, totalMin, rideCount, ...sharedTripClimb(safe) };
  }, [safe]);

  const blockedDirection = hasReversedOneWaySnapshot(safe);
  const handleDownloadGpx = () => {
    if (blockedDirection) return;
    downloadTextFile(sanitizeTripFilename(safe.tripName), buildGpxFromSharedSnapshot(safe));
  };

  return (
    <section className="trip-shell" aria-label="Shared motorcycle trip itinerary">
      <div className="section-header">
        <div>
          <span className="trip-day-badge">Shared Trip Itinerary</span>
          <h1 className="section-title">{normalizeDisplayText(safe.tripName)}</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
            Shared {formatDateShort(createdAt)}
            {expiresAt ? ` · Expires ${formatDateShort(expiresAt)}` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <button type="button" className="btn btn-primary btn-sm" disabled={blockedDirection} onClick={handleDownloadGpx}>
            <Download size={14} aria-hidden="true" />
            Export GPX
          </button>
          <Link to="/my-list" className="btn btn-secondary btn-sm">
            Go to My list
          </Link>
        </div>
      </div>

      <div className="notice" role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Lock size={15} aria-hidden="true" />
        <span>
          {safe.includePrivateNotes
            ? 'The trip owner explicitly chose to include notes in this link.'
            : 'Private owner notes are excluded from this shared link by default.'}
        </span>
      </div>

      <div className="trip-kpi-strip">
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{safe.days.length}</div>
          <div className="trip-kpi-label">Days</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{totals.rideCount}</div>
          <div className="trip-kpi-label">Rides</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{formatDistance(totals.totalKm, distanceUnit)}</div>
          <div className="trip-kpi-label">Total distance</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{formatDuration(totals.totalMin)}</div>
          <div className="trip-kpi-label">Est. time</div>
        </div>
        <TripClimb totals={totals} />
      </div>

      {safe.includePrivateNotes && safe.privateNote && (
        <div className="panel">
          <strong style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>Trip notes (shared)</strong>
          <p style={{ margin: '0.35rem 0 0', whiteSpace: 'pre-wrap' }}>{safe.privateNote}</p>
        </div>
      )}

      <div className="trip-days-list">
        {safe.days.map((day) => (
          <section key={day.id} className="panel trip-day-card">
            <div className="trip-day-header">
              <div>
                <span className="trip-day-badge">Day {day.dayNumber}{day.dateLabel ? ` · ${day.dateLabel}` : ''}</span>
                <h2 className="trip-day-title">{normalizeDisplayText(day.title)}</h2>
              </div>
            </div>

            {safe.includePrivateNotes && day.privateNote && (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap' }}>
                {day.privateNote}
              </p>
            )}

            <ol className="trip-ride-list">
              {day.rides.map((ride, idx) => {
                const nextRide = day.rides[idx + 1];
                const conn = nextRide
                  ? day.connectors.find((c) => c.fromRideEntryId === ride.id && c.toRideEntryId === nextRide.id)
                  : null;
                return (
                  <li key={ride.id}>
                    <div className="trip-ride-row">
                      <div className="trip-ride-top">
                        <div className="trip-ride-main">
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                            <span className="tabular" style={{ fontWeight: 800, color: 'var(--course)' }}>
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <Link to={`/routes/${ride.routeId}`} className="trip-ride-link">
                              {normalizeDisplayText(ride.title)}
                            </Link>
                            {ride.reversed && (
                              <span className="trip-reversal-badge">
                                <ArrowLeftRight size={11} aria-hidden="true" />
                                Reversed
                              </span>
                            )}
                          </div>
                          <div className="trip-ride-meta tabular">
                            <span>{formatDistance(ride.distanceKm, distanceUnit)}</span>
                            <span>{formatDuration(ride.durationMinutes)}</span>
                            {knownRideGainFt(ride.elevationGainFt, ride.reversed) !== null && (
                              <span>+{formatElevation(ride.elevationGainFt, distanceUnit)}</span>
                            )}
                            {ride.region && <span>{normalizeDisplayText(ride.region)}</span>}
                          </div>
                        </div>
                      </div>
                      {ride.direction === 'one_way' && (
                        <div className="trip-warning-line">
                          {ride.reversed
                            ? 'This one-way ride is reversed. Export disabled. Ask the owner for a corrected itinerary.'
                            : 'One-way route — follow saved direction only.'}
                        </div>
                      )}
                      {ride.reversed && ride.legalReversalWarning && (
                        <div className="trip-warning-line">
                          <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{ride.legalReversalWarning}</span>
                        </div>
                      )}
                      {safe.includePrivateNotes && ride.privateNote && (
                        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)', whiteSpace: 'pre-wrap' }}>
                          {ride.privateNote}
                        </p>
                      )}
                    </div>
                    {conn && (
                      <div className="trip-connector-row tabular">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          <RouteIcon size={13} aria-hidden="true" />
                          {conn.label}: {formatDistance(conn.distanceKm, distanceUnit)} · {formatDuration(conn.durationMinutes)}
                        </span>
                        {conn.surfaceNote && <span style={{ color: 'var(--ink-dim)' }}>{conn.surfaceNote}</span>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            {day.stops.length > 0 && (
              <div className="trip-stops-section">
                <strong style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-dim)' }}>
                  Stops (Lodging · Meetup · Fuel)
                </strong>
                <div className="trip-stop-list">
                  {day.stops.map((stop) => (
                    <div key={stop.id} className="trip-stop-item">
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                        <span className="trip-stop-badge">
                          <StopIcon kind={stop.kind} />
                          {stop.kind}
                        </span>
                        <strong>{stop.label}</strong>
                        {stop.kind === 'fuel' && (
                          <FuelPlacement rides={day.rides} beforeRideEntryId={stop.beforeRideEntryId} />
                        )}
                        {stop.locationLabel && <span style={{ color: 'var(--ink-muted)' }}>{stop.locationLabel}</span>}
                        {stop.timeLabel && <span className="tabular" style={{ color: 'var(--course)' }}>{stop.timeLabel}</span>}
                      </div>
                      {safe.includePrivateNotes && stop.privateNote && (
                        <span style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>{stop.privateNote}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}

interface TripPlannerPanelProps {
  onDemoShareRevoked?: (token: string) => void;
  onDemoShareCreated?: (token: string, snapshot: SharedTripSnapshot, expiresAt: string | null) => void;
}

export function TripPlannerPanel({ onDemoShareCreated, onDemoShareRevoked }: TripPlannerPanelProps) {
  const { state, activeUser, distanceUnit, notify } = useApp();
  const { queue } = useRideQueue();
  const userId = activeUser?.id ?? null;

  const [trips, setTrips] = useState<TripItinerary[]>([]);
  const [persistedTrips, setPersistedTrips] = useState<TripItinerary[]>([]);
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [backendSupported, setBackendSupported] = useState<boolean>(!live);
  const [loading, setLoading] = useState<boolean>(live && !!userId);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [newTripName, setNewTripName] = useState('');
  const [selectedRouteByDay, setSelectedRouteByDay] = useState<Record<string, string>>({});
  const [stopDraftByDay, setStopDraftByDay] = useState<
    Record<string, { kind: TripStopKind; beforeRideEntryId?: string; label: string; locationLabel: string; timeLabel: string; privateNote: string }>
  >({});
  const [connectorDraftKey, setConnectorDraftKey] = useState<string | null>(null);
  const [connectorDraftLabel, setConnectorDraftLabel] = useState('');
  const [connectorDraftDistance, setConnectorDraftDistance] = useState('');
  const [connectorDraftDistanceUnit, setConnectorDraftDistanceUnit] = useState<DistanceUnit>(distanceUnit);
  const [connectorDraftOriginalKm, setConnectorDraftOriginalKm] = useState<number | null>(null);
  const [connectorDraftKm, setConnectorDraftKm] = useState<number | null>(null);
  const [connectorDraftDistanceDirty, setConnectorDraftDistanceDirty] = useState(false);
  const [connectorDraftMinutes, setConnectorDraftMinutes] = useState('');
  const [connectorDraftSurface, setConnectorDraftSurface] = useState('');

  const canonicalConnectorKm =
    !connectorDraftDistanceDirty && connectorDraftOriginalKm !== null
      ? connectorDraftOriginalKm
      : connectorDraftKm;
  const displayedConnectorDraftDistance =
    connectorDraftKey !== null &&
    connectorDraftDistanceUnit !== distanceUnit &&
    canonicalConnectorKm !== null &&
    Number.isFinite(canonicalConnectorKm)
      ? String(kmToDistanceInput(canonicalConnectorKm, distanceUnit, 1))
      : connectorDraftDistance;

  useLayoutEffect(() => {
    if (connectorDraftDistanceUnit === distanceUnit) return;
    if (
      connectorDraftKey !== null &&
      canonicalConnectorKm !== null &&
      Number.isFinite(canonicalConnectorKm)
    ) {
      setConnectorDraftDistance(String(kmToDistanceInput(canonicalConnectorKm, distanceUnit, 1)));
    }
    setConnectorDraftDistanceUnit(distanceUnit);
  }, [
    canonicalConnectorKm,
    connectorDraftDistanceUnit,
    connectorDraftKey,
    distanceUnit,
  ]);

  // Export & Share state
  const [includeNotesInGpx, setIncludeNotesInGpx] = useState(false);
  const [exportingGpx, setExportingGpx] = useState(false);
  const [includeNotesInShare, setIncludeNotesInShare] = useState(false);
  const [shareExpiryDays, setShareExpiryDays] = useState<number>(30);
  const [shares, setShares] = useState<TripShareRecord[]>([]);
  const [latestShareId, setLatestShareId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [sharingSupported, setSharingSupported] = useState(true);
  const shareScope = useRef<{ userId: string | null; tripId?: string } | null>(null);
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);

  const mountedRef = useRef(true);
  const exportTokenRef = useRef(0);
  const exportAbortRef = useRef<AbortController | null>(null);

  const cancelActiveExport = () => {
    exportTokenRef.current += 1;
    if (exportAbortRef.current) {
      exportAbortRef.current.abort();
      exportAbortRef.current = null;
    }
    if (mountedRef.current) {
      setExportingGpx(false);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      exportTokenRef.current += 1;
      if (exportAbortRef.current) {
        exportAbortRef.current.abort();
        exportAbortRef.current = null;
      }
    };
  }, []);

  const routesById = useMemo(() => {
    const map = new Map<string, RouteItem>();
    for (const r of state.routes) map.set(r.id, r);
    return map;
  }, [state.routes]);

  // Clear ALL local state on account switch / sign-out (strict two-account isolation).
  useEffect(() => {
    cancelActiveExport();
    setTrips([]);
    setPersistedTrips([]);
    setActiveTripId(null);
    setShares([]);
    setLatestShareId(null);
    setIncludeNotesInGpx(false);
    setIncludeNotesInShare(false);
    setError(null);
    setConfirmDeleteTrip(false);
    setSelectedRouteByDay({});
    setStopDraftByDay({});
    setConnectorDraftKey(null);

    if (!live || !userId) {
      setBackendSupported(!live);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    loadOwnerTrips(userId)
      .then((res) => {
        if (!active) return;
        setBackendSupported(res.supported);
        setTrips(res.trips);
        setPersistedTrips(res.trips);
        setActiveTripId(res.trips[0]?.id ?? null);
        if (res.error) setError(res.error);
      })
      .catch(() => {
        if (!active) return;
        setError('Could not load saved trips.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) ?? trips[0] ?? null,
    [trips, activeTripId],
  );

  // Cancel any in-flight GPX export if trip, account, or note consent changes.
  useEffect(() => {
    cancelActiveExport();
  }, [activeTrip?.id, includeNotesInGpx, userId]);

  // A new identity on every selection also guards against switching A → B → A.
  useLayoutEffect(() => () => { shareScope.current = null; }, []);
  useLayoutEffect(() => {
    setIncludeNotesInGpx(false);
    setIncludeNotesInShare(false);
    setConfirmDeleteTrip(false);
    if (shareScope.current?.userId === userId && shareScope.current.tripId === activeTrip?.id) return;
    shareScope.current = { userId, tripId: activeTrip?.id };
    setLatestShareId(null);
    setSharing(false);
    setSaving(false);
    if (live) setShares([]);
  }, [userId, activeTrip?.id]);

  const persistedTrip = persistedTrips.find((trip) => trip.id === activeTrip?.id);
  const persistedTripId = persistedTrip?.id ?? null;
  const tripSelectionLocked = loading || saving || sharing;
  useEffect(() => {
    if (!live || !backendSupported || !userId || !persistedTripId) return;
    const scope = shareScope.current;
    let active = true;
    listOwnerTripShares(userId, persistedTripId).then((res) => {
      if (!active || scope !== shareScope.current) return;
      if (!res.supported) {
        setSharingSupported(false);
        return;
      }
      if (res.error) {
        setError(res.error);
        return;
      }
      // List responses omit raw URLs and may predate a create or revoke.
      setShares((prev) => [
        ...prev,
        ...res.shares.filter((item) => item.tripId === persistedTripId && !prev.some((s) => s.id === item.id)),
      ]);
    }).catch(() => {
      if (active && scope === shareScope.current) setError('Could not load share links.');
    });
    return () => { active = false; };
  }, [userId, persistedTripId, backendSupported]);

  const mutateActiveTrip = (updater: (trip: TripItinerary) => TripItinerary) => {
    if (!activeTrip) return;
    setTrips((prev) => prev.map((t) => (t.id === activeTrip.id ? updater(t) : t)));
  };

  const handleCreateTrip = (importFromQueue: boolean) => {
    if (tripSelectionLocked) return;
    const label = newTripName.trim() || `Weekend Ride ${trips.length + 1}`;
    let created = createTrip(label, { dayCount: importFromQueue && queue.items.length > 2 ? 2 : 1 });
    if (importFromQueue && queue.items.length > 0) {
      queue.items.forEach((item, idx) => {
        const dayIndex = created.days.length > 1 && idx >= Math.ceil(queue.items.length / 2) ? 1 : 0;
        const targetDay = created.days[dayIndex];
        created = addRideToDay(created, targetDay.id, item.routeId, {
          privateNote: item.note,
          route: routesById.get(item.routeId),
        });
      });
    }
    setTrips((prev) => [created, ...prev]);
    setActiveTripId(created.id);
    setNewTripName('');
    notify(importFromQueue ? 'Trip created from My list queue.' : 'New trip created.');
  };

  const persistTrip = async (submitted: TripItinerary) => {
    const scope = shareScope.current;
    if (!scope || !userId) return null;
    setError(null);
    try {
      const result = await saveOwnerTrip(userId, submitted, !persistedTrip);
      if (scope !== shareScope.current) return null;
      if (!result.ok) {
        if (!result.supported) setBackendSupported(false);
        setError(result.error);
        return null;
      }
      const saved = result.trip;
      // An insert changes the ID, but the pending share still belongs to this trip.
      scope.tripId = saved.id;
      setTrips((prev) => prev.map((current) => reconcileSavedTrip(current, submitted, saved)));
      setPersistedTrips((prev) => [...prev.filter((trip) => trip.id !== submitted.id), saved]);
      setActiveTripId(saved.id);
      return saved;
    } catch {
      if (scope === shareScope.current) setError('Could not confirm the save. Your edits are still here.');
      return null;
    }
  };

  const handleSaveTrip = async () => {
    if (!activeTrip || !userId || tripSelectionLocked) return;
    if (!live || !backendSupported) {
      notify('Trip saved in memory for this session.');
      return;
    }
    const scope = shareScope.current;
    setSaving(true);
    const saved = await persistTrip(activeTrip);
    if (scope !== shareScope.current) return;
    setSaving(false);
    if (saved) notify('Submitted trip saved.');
  };

  const handleDeleteTrip = async () => {
    if (!activeTrip || !userId) return;
    if (live && backendSupported && persistedTrip) {
      setSaving(true);
      const scope = shareScope.current;
      const res = await deleteOwnerTrip(userId, activeTrip.id).catch(() => ({
        ok: false, error: 'Could not confirm trip deletion.',
      }));
      if (scope !== shareScope.current) return;
      setSaving(false);
      if (!res.ok) {
        setError(res.error || 'Could not confirm trip deletion.');
        return;
      }
    }
    const remaining = trips.filter((t) => t.id !== activeTrip.id);
    setTrips(remaining);
    setPersistedTrips((prev) => prev.filter((trip) => trip.id !== activeTrip.id));
    setActiveTripId(remaining[0]?.id ?? null);
    if (!live) {
      for (const share of shares) {
        if (share.tripId === activeTrip.id) onDemoShareRevoked?.(share.id);
      }
    }
    setShares((prev) => prev.filter((s) => s.tripId !== activeTrip.id));
    setLatestShareId(null);
    setConfirmDeleteTrip(false);
    notify('Trip deleted.');
  };

  const handleExportGpx = async () => {
    if (!activeTrip) return;
    if (blockedReversal) {
      const msg = 'GPX export blocked: this trip includes a reversed one-way route. Switch it back to Forward before exporting.';
      setError(msg);
      notify(msg);
      return;
    }
    cancelActiveExport();
    const token = exportTokenRef.current;
    const controller = new AbortController();
    exportAbortRef.current = controller;

    const exportTrip = activeTrip;
    const exportIncludeNotes = includeNotesInGpx;
    const exportRoutesById = routesById;
    const isCurrent = () =>
      mountedRef.current &&
      exportTokenRef.current === token &&
      !controller.signal.aborted;

    setExportingGpx(true);
    setError(null);

    try {
      const client = live ? db : null;
      const result = await prepareOwnerTripGpxExport({
        trip: exportTrip,
        existingRoutesById: exportRoutesById,
        includePrivateNotes: exportIncludeNotes,
        signal: controller.signal,
        isCurrent,
        roadCacheBatchSize: TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE,
        routeBatchSize: TRIP_EXPORT_ROUTE_BATCH_SIZE,
        provenanceConcurrency: TRIP_EXPORT_PROVENANCE_CONCURRENCY,
        sources: client
          ? {
              loadRoutesByIds: async (routeIds, signal) => {
                const res = await loadRoutesByIdsBatched(client, routeIds, {
                  chunkSize: TRIP_EXPORT_ROUTE_BATCH_SIZE,
                  signal,
                });
                return res.routes;
              },
              hydrateRoadCaches: (routes, signal) =>
                hydrateRouteRoadCaches(client, routes, {
                  maxCandidates: TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE,
                  signal,
                }),
              loadProvenanceMeta: (routeId, signal) =>
                loadRouteProvenanceMeta(routeId, { signal }),
            }
          : {},
      });

      if (!isCurrent()) return;

      if (result.status === 'cancelled') return;

      if (result.status === 'incomplete') {
        setError(result.message);
        notify(result.message);
        return;
      }

      downloadTextFile(result.filename, result.xml);

      const sourceParts: string[] = [];
      if (result.summary.preservedGpxCount > 0) {
        sourceParts.push(`${result.summary.preservedGpxCount} preserved GPX`);
      }
      if (result.summary.cachedRoadCount > 0) {
        sourceParts.push(`${result.summary.cachedRoadCount} cached road`);
      }
      if (result.summary.waypointEstimateCount > 0) {
        sourceParts.push(`${result.summary.waypointEstimateCount} estimate${result.summary.waypointEstimateCount === 1 ? '' : 's'}`);
      }
      const sourceText = sourceParts.length > 0 ? ` (${sourceParts.join(', ')})` : '';
      const privacyText = result.includePrivateNotes
        ? 'with your notes included'
        : 'private notes excluded';
      notify(`Exported GPX — ${privacyText}${sourceText}.`);
      if (result.warnings.length > 0) {
        setError(result.warnings.join(' '));
      }
    } catch (err) {
      if (!isCurrent()) return;
      const msg =
        err instanceof Error && /one-way/i.test(err.message)
          ? err.message
          : 'Could not export GPX. Please try again.';
      setError(msg);
      notify(msg);
    } finally {
      if (mountedRef.current && exportTokenRef.current === token) {
        exportAbortRef.current = null;
        setExportingGpx(false);
      }
    }
  };

  const canShare = !live || (backendSupported && sharingSupported);
  const blockedReversal = activeTrip ? hasBlockedReversal(activeTrip, routesById) : false;
  const handleCreateShareLink = async () => {
    const scope = shareScope.current;
    if (!activeTrip || !userId || !scope || sharing || saving || !canShare) return;
    if (blockedReversal) {
      const msg = 'Sharing blocked: this trip includes a reversed one-way route. Switch it back to Forward before creating a share link.';
      setError(msg);
      notify(msg);
      return;
    }
    setLatestShareId(null);
    const token = generateShareToken();
    const expiresAt =
      shareExpiryDays > 0
        ? new Date(Date.now() + shareExpiryDays * 24 * 60 * 60 * 1000).toISOString()
        : null;
    const snapshot = buildSharedTripSnapshot(activeTrip, routesById, {
      includePrivateNotes: includeNotesInShare,
    });
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://rocketmoto.us';

    if (live) {
      setSharing(true);
      try {
        const saved = persistedTrip ?? await persistTrip(activeTrip);
        if (!saved || scope !== shareScope.current) return;
        const res = await createOwnerTripShare({
          tripId: saved.id,
          token,
          snapshot,
          includePrivateNotes: includeNotesInShare,
          expiresAt,
          origin,
        });
        if (scope !== shareScope.current) return;
        if (!res.ok) {
          if (!res.supported) setSharingSupported(false);
          setError(res.error);
          return;
        }
        if (res.record.tripId !== scope.tripId) return;
        setShares((prev) => [res.record, ...prev.filter((s) => s.id !== res.record.id)]);
        setLatestShareId(res.record.id);
        notify(
          includeNotesInShare
            ? 'Share link created (notes included).'
            : 'Share link created (private notes excluded).',
        );
      } catch {
        if (scope === shareScope.current) setError('Could not create the share link.');
      } finally {
        if (scope === shareScope.current) setSharing(false);
      }
      return;
    }

    // Only demo riders use in-memory links.
    const url = buildTripShareUrl(origin, token);
    const localRecord: TripShareRecord = {
      id: token,
      tripId: activeTrip.id,
      tokenPreview: `${token.slice(0, 4)}…${token.slice(-4)}`,
      url,
      includePrivateNotes: includeNotesInShare,
      revokedAt: null,
      expiresAt,
      createdAt: new Date().toISOString(),
    };
    setShares((prev) => [localRecord, ...prev]);
    setLatestShareId(localRecord.id);
    onDemoShareCreated?.(token, snapshot, expiresAt);
    notify('Demo share link created (valid in this session only).');
  };

  const handleRevokeShare = async (shareId: string) => {
    const scope = shareScope.current;
    if (!scope || !shares.some((s) => s.id === shareId && s.tripId === scope.tripId)) return;
    if (live) {
      const res = await revokeOwnerTripShare(shareId).catch(() => ({
        ok: false, error: 'Could not revoke share link.',
      }));
      if (scope !== shareScope.current) return;
      if (!res.ok) {
        setError(res.error || 'Could not revoke share link.');
        return;
      }
    } else {
      onDemoShareRevoked?.(shareId);
    }
    const revokedAt = new Date().toISOString();
    setShares((prev) =>
      prev.map((s) => (s.id === shareId ? { ...s, revokedAt, url: null } : s)),
    );
    setLatestShareId((curr) => curr === shareId ? null : curr);
    notify('Share link revoked.');
  };

  const handleCopyUrl = async (url: string) => {
    const scope = shareScope.current;
    try {
      await navigator.clipboard.writeText(url);
      if (scope === shareScope.current) notify('Share link copied.');
    } catch {
      if (scope === shareScope.current) notify('Copy the URL directly from the link field.');
    }
  };

  const tripTotals = activeTrip ? computeTripTotals(activeTrip, routesById) : null;
  const activeTripShares = activeTrip ? shares.filter((s) => s.tripId === activeTrip.id) : [];

  const latestShare = activeTripShares.find((s) => s.id === latestShareId && !s.revokedAt);
  const latestShareUrl = latestShare?.url;

  const rangeLimits = getTripRangeLimits(distanceUnit);
  const formatRangeInput = (km: number) =>
    kmToDistanceInput(km, distanceUnit, 0);

  return (
    <div className="trip-shell">
      {!backendSupported && live && (
        <div className="notice">
          Trips are kept in memory for this session until migration <code>20261224000400_trips_and_passport.sql</code> is applied. GPX export is available. Sharing requires the live trip service.
        </div>
      )}

      {error && (
        <div role="alert" className="notice notice-warn">
          {error}
        </div>
      )}

      {/* Create / Select trip bar */}
      <div className="panel trip-toolbar">
        <div className="trip-selector-group">
          {trips.length > 0 && (
            <select
              className="select"
              aria-label="Select trip itinerary"
              disabled={tripSelectionLocked}
              value={activeTrip?.id ?? ''}
              onChange={(e) => setActiveTripId(e.target.value)}
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.days.length}d)
                </option>
              ))}
            </select>
          )}
          <input
            className="input"
            style={{ maxWidth: 240 }}
            value={newTripName}
            onChange={(e) => setNewTripName(e.target.value)}
            placeholder="New trip name (e.g. Verde Loop)"
            aria-label="New trip name"
          />
          <button type="button" className="btn btn-primary btn-sm" disabled={tripSelectionLocked} onClick={() => handleCreateTrip(false)}>
            <Plus size={14} aria-hidden="true" />
            New trip
          </button>
          {queue.items.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={tripSelectionLocked} onClick={() => handleCreateTrip(true)}>
              From My list ({queue.items.length})
            </button>
          )}
        </div>
      </div>

      {loading && trips.length === 0 ? (
        <div className="panel" role="status">Loading trips…</div>
      ) : !activeTrip || !tripTotals ? (
        <div className="panel" style={{ textAlign: 'center', padding: '2.5rem 1rem', display: 'grid', gap: '0.75rem', justifyItems: 'center' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>Plan your first multi-day ride</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)', maxWidth: '48ch' }}>
            Build named itineraries with daily order, legal reversal warnings, connectors, lodging, meetups, fuel gap alerts, GPX export, and revocable share links or QR codes.
          </p>
        </div>
      ) : (
        <>
          {/* Trip Totals Strip */}
          <div className="trip-kpi-strip" aria-label="Trip totals">
            <div className="trip-kpi-cell">
              <div className="trip-kpi-value tabular">{tripTotals.dayCount}</div>
              <div className="trip-kpi-label">Days</div>
            </div>
            <div className="trip-kpi-cell">
              <div className="trip-kpi-value tabular">{tripTotals.rideCount}</div>
              <div className="trip-kpi-label">Rides</div>
            </div>
            <div className="trip-kpi-cell">
              <div className="trip-kpi-value tabular">{formatDistance(tripTotals.totalDistanceKm, distanceUnit)}</div>
              <div className="trip-kpi-label">Total distance</div>
            </div>
            <div className="trip-kpi-cell">
              <div className="trip-kpi-value tabular">{formatDistance(tripTotals.connectorDistanceKm, distanceUnit)}</div>
              <div className="trip-kpi-label">Connectors</div>
            </div>
            <div className="trip-kpi-cell">
              <div className="trip-kpi-value tabular">{formatDuration(tripTotals.totalDurationMinutes)}</div>
              <div className="trip-kpi-label">Est. time</div>
            </div>
            <TripClimb totals={tripTotals} />
            <div className="trip-kpi-cell">
              <div className={`trip-kpi-value tabular${tripTotals.criticalFuelGapCount > 0 ? ' danger' : tripTotals.fuelGapCount > 0 ? ' warn' : ''}`}>
                {tripTotals.fuelGapCount}
              </div>
              <div className="trip-kpi-label">Fuel alerts</div>
            </div>
          </div>

          {/* Trip Settings */}
          <div className="panel" style={{ display: 'grid', gap: '0.9rem' }}>
            <div className="trip-settings-grid">
              <div className="field">
                <label htmlFor="trip-name-input">Trip name</label>
                <input
                  id="trip-name-input"
                  className="input"
                  value={activeTrip.name}
                  onChange={(e) => mutateActiveTrip((t) => updateTripSettings(t, { name: e.target.value }))}
                />
              </div>
              <div className="field">
                <label htmlFor="trip-tank-input">Tank range ({distanceUnit})</label>
                <input
                  id="trip-tank-input"
                  className="input tabular"
                  type="number"
                  min={rangeLimits.tankMin}
                  max={rangeLimits.tankMax}
                  value={formatRangeInput(activeTrip.tankRangeKm)}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (!Number.isFinite(num) || num <= 0) return;
                    const km = distanceInputToKm(num, distanceUnit);
                    mutateActiveTrip((t) => updateTripSettings(t, { tankRangeKm: km }));
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="trip-reserve-input">Reserve buffer ({distanceUnit})</label>
                <input
                  id="trip-reserve-input"
                  className="input tabular"
                  type="number"
                  min={rangeLimits.reserveMin}
                  max={rangeLimits.reserveMax}
                  value={formatRangeInput(activeTrip.reserveBufferKm)}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (!Number.isFinite(num) || num < 0) return;
                    const km = distanceInputToKm(num, distanceUnit);
                    mutateActiveTrip((t) => updateTripSettings(t, { reserveBufferKm: km }));
                  }}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="trip-private-note">Private trip notes (excluded from shares &amp; GPX by default)</label>
              <textarea
                id="trip-private-note"
                className="textarea"
                rows={2}
                value={activeTrip.privateNote}
                onChange={(e) => mutateActiveTrip((t) => updateTripSettings(t, { privateNote: e.target.value }))}
                placeholder="Confirmation codes, emergency contacts, or personal packing reminders..."
              />
            </div>

            {persistedTrip && activeTrip !== persistedTrip && (
              <div role="status" className="notice notice-warn">
                You have unsaved edits. Save again to keep your latest changes.
              </div>
            )}

            {blockedReversal && (
              <div role="alert" className="notice notice-warn">
                This trip includes a reversed one-way route. Switch it back to Forward before exporting GPX or creating a share link.
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleSaveTrip()} disabled={saving || sharing}>
                  <Save size={14} aria-hidden="true" />
                  {saving ? 'Saving…' : 'Save trip'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => mutateActiveTrip((t) => addTripDay(t))}
                >
                  <Plus size={14} aria-hidden="true" />
                  Add day
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleExportGpx()}
                  disabled={exportingGpx || blockedReversal}
                >
                  <Download size={14} aria-hidden="true" />
                  {exportingGpx ? 'Exporting…' : 'Export GPX'}
                </button>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--ink-muted)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={includeNotesInGpx}
                    onChange={(e) => setIncludeNotesInGpx(e.target.checked)}
                  />
                  Include private notes in GPX
                </label>
              </div>

              {!confirmDeleteTrip ? (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmDeleteTrip(true)}>
                  <Trash2 size={14} aria-hidden="true" />
                  Delete trip
                </button>
              ) : (
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                  <button type="button" className="btn btn-danger btn-sm" disabled={sharing || saving} onClick={() => void handleDeleteTrip()}>
                    Confirm delete
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDeleteTrip(false)}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Days */}
          <div className="trip-days-list">
            {activeTrip.days.map((day) => {
              const dayTotals = computeDayTotals(day, routesById, activeTrip.tankRangeKm, activeTrip.reserveBufferKm);
              const fuelGaps = computeFuelGapsForDay(day, routesById, activeTrip.tankRangeKm, activeTrip.reserveBufferKm, distanceUnit);
              const fuelRides = day.rides.map(entry => ({
                id: entry.id,
                reversed: entry.reversed,
                title: routesById.get(entry.routeId)?.title ?? 'Unavailable route',
              }));
              const stopDraft = stopDraftByDay[day.id] ?? {
                kind: 'lodging' as TripStopKind,
                beforeRideEntryId: undefined,
                label: '',
                locationLabel: '',
                timeLabel: '',
                privateNote: '',
              };

              const placement = stopDraft.kind === 'fuel'
                ? fuelRides.find(ride => ride.id === stopDraft.beforeRideEntryId)?.id
                : undefined;

              return (
                <section key={day.id} className="panel trip-day-card" aria-label={`Day ${day.dayNumber}: ${day.title}`}>
                  <div className="trip-day-header">
                    <div style={{ display: 'grid', gap: '0.35rem', flex: '1 1 240px' }}>
                      <span className="trip-day-badge">Day {day.dayNumber}</span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <input
                          className="input"
                          style={{ maxWidth: 260, fontWeight: 700 }}
                          aria-label={`Day ${day.dayNumber} title`}
                          value={day.title}
                          onChange={(e) =>
                            mutateActiveTrip((t) => updateTripDayMeta(t, day.id, { title: e.target.value }))
                          }
                        />
                        <input
                          className="input"
                          style={{ maxWidth: 160 }}
                          aria-label={`Day ${day.dayNumber} date label`}
                          placeholder="Date (optional)"
                          value={day.dateLabel}
                          onChange={(e) =>
                            mutateActiveTrip((t) => updateTripDayMeta(t, day.id, { dateLabel: e.target.value }))
                          }
                        />
                      </div>
                      <div className="trip-day-totals tabular">
                        <span>{formatDistance(dayTotals.totalDistanceKm, distanceUnit)} total</span>
                        <span>{formatDistance(dayTotals.rideDistanceKm, distanceUnit)} rides</span>
                        <span>{formatDistance(dayTotals.connectorDistanceKm, distanceUnit)} connectors</span>
                        <span>{formatDuration(dayTotals.totalDurationMinutes)}</span>
                        {dayTotals.elevationGainFt !== null && (
                          <span>+{formatElevation(dayTotals.elevationGainFt, distanceUnit)} {dayTotals.climbIncomplete ? 'partial climb' : 'climb'}</span>
                        )}
                      </div>
                    </div>

                    {activeTrip.days.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => mutateActiveTrip((t) => removeTripDay(t, day.id))}
                        aria-label={`Remove day ${day.dayNumber}`}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Remove day
                      </button>
                    )}
                  </div>

                  {/* Fuel gaps */}
                  {fuelGaps.map((gap) => (
                    <div
                      key={gap.id}
                      role="alert"
                      className={`trip-warning-line${gap.severity === 'critical' ? ' critical' : ''}`}
                    >
                      <Fuel size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{gap.message}</span>
                    </div>
                  ))}

                  {/* Rides list */}
                  {day.rides.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-dim)' }}>
                      No rides added to Day {day.dayNumber} yet. Add a route below.
                    </p>
                  ) : (
                    <ol className="trip-ride-list">
                      {day.rides.map((entry, idx) => {
                        const route = routesById.get(entry.routeId);
                        const nextEntry = day.rides[idx + 1];
                        const conn = nextEntry
                          ? resolveConnectorForPair(day, entry, nextEntry, routesById)
                          : null;
                        const pairKey = nextEntry ? `${day.id}:${entry.id}:${nextEntry.id}` : '';
                        const hasManualConnector = day.connectors.some(c => !c.isEstimate &&
                          (c.fromRideEntryId === entry.id || c.toRideEntryId === entry.id));
                        const hasFuelPlacement = placement === entry.id ||
                          day.stops.some(stop => stop.kind === 'fuel' && stop.beforeRideEntryId === entry.id);
                        const reverseBlocked = !entry.reversed && !canReverseRide(route);
                        const staleBlockedReversal = entry.reversed && !canReverseRide(route);
                        const oneWayReason = staleBlockedReversal
                          ? 'This route is marked one-way and cannot be ridden in reverse. Switch it back to Forward.'
                          : reverseBlocked
                            ? 'One-way route: reversal is disabled.'
                            : '';
                        const reversalWarning = [
                          hasManualConnector && 'Changing direction removes manual connectors to and from this ride.',
                          hasFuelPlacement && 'Changing direction clears fuel placement at this ride’s start.',
                        ].filter(Boolean).join(' ');
                        const reverseDescribedBy = [
                          oneWayReason ? `one-way-reason-${entry.id}` : '',
                          reversalWarning ? `reverse-warning-${entry.id}` : '',
                        ].filter(Boolean).join(' ') || undefined;
                        const isFirst = idx === 0;
                        const isLast = idx === day.rides.length - 1;

                        return (
                          <li key={entry.id}>
                            <div className="trip-ride-row">
                              <div className="trip-ride-top">
                                <div className="trip-ride-main">
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                                    <span className="tabular" style={{ fontWeight: 800, color: 'var(--course)' }}>
                                      {String(idx + 1).padStart(2, '0')}
                                    </span>
                                    {route ? (
                                      <Link to={`/routes/${route.id}`} className="trip-ride-link">
                                        {normalizeDisplayText(route.title)}
                                      </Link>
                                    ) : (
                                      <strong>Unavailable route</strong>
                                    )}
                                    {entry.reversed && (
                                      <span className="trip-reversal-badge">
                                        <ArrowLeftRight size={11} aria-hidden="true" />
                                        Reversed
                                      </span>
                                    )}
                                  </div>
                                  {route && (
                                    <div className="trip-ride-meta tabular">
                                      <span>{formatDistance(route.distanceKm, distanceUnit)}</span>
                                      <span>{formatDuration(route.durationMinutes)}</span>
                                      {knownRideGainFt(route.elevationGainFt, entry.reversed) !== null && (
                                        <span>+{formatElevation(route.elevationGainFt, distanceUnit)}</span>
                                      )}
                                      {route.region && <span>{normalizeDisplayText(route.region)}</span>}
                                    </div>
                                  )}
                                </div>

                                <div className="trip-ride-controls">
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    disabled={reverseBlocked}
                                    aria-describedby={reverseDescribedBy}
                                    onClick={() => {
                                      if (reverseBlocked) return;
                                      if (placement === entry.id) {
                                        setStopDraftByDay(prev => ({
                                          ...prev,
                                          [day.id]: { ...stopDraft, beforeRideEntryId: undefined },
                                        }));
                                      }
                                      if (connectorDraftKey === pairKey ||
                                        connectorDraftKey === `${day.id}:${day.rides[idx - 1]?.id}:${entry.id}`) {
                                        setConnectorDraftKey(null);
                                      }
                                      mutateActiveTrip(t => toggleRideReversal(t, day.id, entry.id, route));
                                    }}
                                    aria-pressed={entry.reversed}
                                    title={
                                      reverseBlocked
                                        ? 'One-way route cannot be reversed'
                                        : entry.reversed
                                          ? 'Restore forward direction'
                                          : 'Toggle reverse direction (shows legal/safety guidance)'
                                    }
                                  >
                                    <ArrowLeftRight size={13} aria-hidden="true" />
                                    {entry.reversed ? 'Forward' : 'Reverse'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm queue-icon-btn"
                                    disabled={isFirst}
                                    onClick={() => mutateActiveTrip((t) => moveRideInDay(t, day.id, entry.id, 'top'))}
                                    aria-label="Move ride to top of day"
                                  >
                                    <ChevronsUp size={14} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm queue-icon-btn"
                                    disabled={isFirst}
                                    onClick={() => mutateActiveTrip((t) => moveRideInDay(t, day.id, entry.id, 'up'))}
                                    aria-label="Move ride up"
                                  >
                                    <ArrowUp size={14} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm queue-icon-btn"
                                    disabled={isLast}
                                    onClick={() => mutateActiveTrip((t) => moveRideInDay(t, day.id, entry.id, 'down'))}
                                    aria-label="Move ride down"
                                  >
                                    <ArrowDown size={14} aria-hidden="true" />
                                  </button>
                                  {activeTrip.days.length > 1 && (
                                    <select
                                      className="select"
                                      style={{ width: 'auto', minHeight: 34, padding: '0.2rem 0.45rem', fontSize: '0.78rem' }}
                                      aria-label="Move ride to another day"
                                      value={day.id}
                                      onChange={(e) =>
                                        mutateActiveTrip((t) => moveRideToDay(t, day.id, e.target.value, entry.id))
                                      }
                                    >
                                      {activeTrip.days.map((d) => (
                                        <option key={d.id} value={d.id}>
                                          Day {d.dayNumber}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm queue-icon-btn"
                                    onClick={() => mutateActiveTrip((t) => removeRideFromDay(t, day.id, entry.id))}
                                    aria-label="Remove ride from day"
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                  </button>
                                </div>
                              </div>

                              {oneWayReason && (
                                <div
                                  className={`trip-warning-line${staleBlockedReversal ? ' critical' : ''}`}
                                  id={`one-way-reason-${entry.id}`}
                                  role={staleBlockedReversal ? 'alert' : undefined}
                                >
                                  <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                                  <span>{oneWayReason}</span>
                                </div>
                              )}
                              {reversalWarning && (
                                <div className="trip-warning-line" id={`reverse-warning-${entry.id}`}>
                                  <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                                  <span>{reversalWarning}</span>
                                </div>
                              )}
                              {entry.reversed && entry.legalReversalWarning && (
                                <div className="trip-warning-line">
                                  <AlertTriangle size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                                  <span>{entry.legalReversalWarning}</span>
                                </div>
                              )}

                              <div className="field">
                                <label htmlFor={`ride-note-${entry.id}`}>Private ride note (excluded from shares by default)</label>
                                <input
                                  id={`ride-note-${entry.id}`}
                                  className="input"
                                  value={entry.privateNote}
                                  onChange={(e) =>
                                    mutateActiveTrip((t) => updateRidePrivateNote(t, day.id, entry.id, e.target.value))
                                  }
                                  placeholder="Private meetup note, gate code, or reminder..."
                                />
                              </div>
                            </div>

                            {nextEntry && (
                              <div className="trip-connector-row">
                                <span className="tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  <RouteIcon size={13} aria-hidden="true" />
                                  {conn
                                    ? `${conn.label}: ${formatDistance(conn.distanceKm, distanceUnit)} · ${formatDuration(conn.durationMinutes)}${conn.isEstimate ? ' (est.)' : ''}`
                                    : 'No connector added yet'}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => {
                                    if (connectorDraftKey === pairKey) {
                                      setConnectorDraftKey(null);
                                      return;
                                    }
                                    setConnectorDraftKey(pairKey);
                                    setConnectorDraftLabel(conn?.label ?? 'Highway connector');
                                    setConnectorDraftDistance(
                                      conn ? String(kmToDistanceInput(conn.distanceKm, distanceUnit, 1)) : '10',
                                    );
                                    setConnectorDraftDistanceUnit(distanceUnit);
                                    setConnectorDraftOriginalKm(conn ? conn.distanceKm : null);
                                    setConnectorDraftKm(conn ? conn.distanceKm : distanceInputToKm(10, distanceUnit));
                                    setConnectorDraftDistanceDirty(!conn);
                                    setConnectorDraftMinutes(String(conn?.durationMinutes ?? 15));
                                    setConnectorDraftSurface(conn?.surfaceNote ?? '');
                                  }}
                                >
                                  {connectorDraftKey === pairKey ? 'Close' : conn ? 'Edit connector' : 'Add connector'}
                                </button>
                              </div>
                            )}

                            {nextEntry && connectorDraftKey === pairKey && (
                              <form
                                className="passport-checkin-form"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const distKm =
                                    !connectorDraftDistanceDirty && connectorDraftOriginalKm !== null
                                      ? connectorDraftOriginalKm
                                      : connectorDraftKm !== null && Number.isFinite(connectorDraftKm)
                                        ? connectorDraftKm
                                        : 0;
                                  const mins = Number(connectorDraftMinutes);
                                  mutateActiveTrip((t) =>
                                    upsertDayConnector(t, day.id, {
                                      fromRideEntryId: entry.id,
                                      toRideEntryId: nextEntry.id,
                                      label: connectorDraftLabel || 'Connector leg',
                                      distanceKm: distKm,
                                      durationMinutes: Number.isFinite(mins) ? mins : 0,
                                      surfaceNote: connectorDraftSurface,
                                      isEstimate: false,
                                    }),
                                  );
                                  setConnectorDraftKey(null);
                                }}
                              >
                                <div className="trip-settings-grid">
                                  <div className="field">
                                    <label>Connector label</label>
                                    <input className="input" value={connectorDraftLabel} onChange={(e) => setConnectorDraftLabel(e.target.value)} />
                                  </div>
                                  <div className="field">
                                    <label>Distance ({distanceUnit})</label>
                                    <input
                                      className="input tabular"
                                      type="number"
                                      step="0.1"
                                      min="0"
                                      value={displayedConnectorDraftDistance}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        setConnectorDraftDistance(raw);
                                        setConnectorDraftDistanceUnit(distanceUnit);
                                        setConnectorDraftDistanceDirty(true);
                                        const trimmed = raw.trim();
                                        const parsed = Number(trimmed);
                                        setConnectorDraftKm(
                                          trimmed !== '' && Number.isFinite(parsed)
                                            ? distanceInputToKm(parsed, distanceUnit)
                                            : null,
                                        );
                                      }}
                                    />
                                  </div>
                                  <div className="field">
                                    <label>Minutes</label>
                                    <input className="input tabular" type="number" min="0" value={connectorDraftMinutes} onChange={(e) => setConnectorDraftMinutes(e.target.value)} />
                                  </div>
                                  <div className="field">
                                    <label>Surface note</label>
                                    <input className="input" value={connectorDraftSurface} onChange={(e) => setConnectorDraftSurface(e.target.value)} placeholder="e.g. AZ-89 paved" />
                                  </div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem' }}>
                                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConnectorDraftKey(null)}>
                                    Cancel
                                  </button>
                                  <button type="submit" className="btn btn-primary btn-sm">
                                    Save connector
                                  </button>
                                </div>
                              </form>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  )}

                  {/* Add Ride to Day */}
                  <div className="trip-add-row">
                    <div className="field">
                      <label htmlFor={`add-ride-${day.id}`}>Add route to Day {day.dayNumber}</label>
                      <select
                        id={`add-ride-${day.id}`}
                        className="select"
                        value={selectedRouteByDay[day.id] ?? ''}
                        onChange={(e) =>
                          setSelectedRouteByDay((prev) => ({ ...prev, [day.id]: e.target.value }))
                        }
                      >
                        <option value="">Select a route…</option>
                        {queue.items.length > 0 && (
                          <optgroup label="From My list queue">
                            {queue.items.map((item) => {
                              const r = routesById.get(item.routeId);
                              if (!r) return null;
                              return (
                                <option key={`q-${item.routeId}`} value={r.id}>
                                  {normalizeDisplayText(r.title)} ({formatDistance(r.distanceKm, distanceUnit)})
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                        <optgroup label="All routes">
                          {state.routes.slice(0, 120).map((r) => (
                            <option key={r.id} value={r.id}>
                              {normalizeDisplayText(r.title)} ({formatDistance(r.distanceKm, distanceUnit)})
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!selectedRouteByDay[day.id]}
                      onClick={() => {
                        const routeId = selectedRouteByDay[day.id];
                        if (!routeId) return;
                        mutateActiveTrip((t) =>
                          addRideToDay(t, day.id, routeId, { route: routesById.get(routeId) }),
                        );
                        setSelectedRouteByDay((prev) => ({ ...prev, [day.id]: '' }));
                      }}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add ride
                    </button>
                  </div>

                  {/* Stops (Lodging, Meetup, Fuel) */}
                  <div className="trip-stops-section">
                    <strong style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-dim)' }}>
                      Lodging, Meetups &amp; Fuel Stops
                    </strong>
                    {day.stops.length > 0 && (
                      <div className="trip-stop-list">
                        {day.stops.map((stop) => (
                          <div key={stop.id} className="trip-stop-item">
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
                              <span className="trip-stop-badge">
                                <StopIcon kind={stop.kind} />
                                {stop.kind}
                              </span>
                              <strong>{stop.label}</strong>
                              {stop.kind === 'fuel' && (
                                <FuelPlacement rides={fuelRides} beforeRideEntryId={stop.beforeRideEntryId} />
                              )}
                              {stop.locationLabel && <span style={{ color: 'var(--ink-muted)' }}>{stop.locationLabel}</span>}
                              {stop.timeLabel && <span className="tabular" style={{ color: 'var(--course)' }}>{stop.timeLabel}</span>}
                              {stop.privateNote && (
                                <span className="passport-status-pill private">
                                  <Lock size={10} aria-hidden="true" />
                                  Private note
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => mutateActiveTrip((t) => removeTripStop(t, day.id, stop.id))}
                              aria-label={`Remove stop ${stop.label}`}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      className="trip-add-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!stopDraft.label.trim()) return;
                        mutateActiveTrip((t) =>
                          addTripStop(t, day.id, {
                            kind: stopDraft.kind,
                            beforeRideEntryId: placement,
                            label: stopDraft.label,
                            locationLabel: stopDraft.locationLabel,
                            coords: null,
                            timeLabel: stopDraft.timeLabel,
                            privateNote: stopDraft.privateNote,
                          }),
                        );
                        setStopDraftByDay((prev) => ({
                          ...prev,
                          [day.id]: { kind: stopDraft.kind, label: '', locationLabel: '', timeLabel: '', privateNote: '' },
                        }));
                      }}
                    >
                      <div className="field" style={{ flex: '0 1 130px' }}>
                        <label htmlFor={`stop-kind-${day.id}`}>Type</label>
                        <select
                          id={`stop-kind-${day.id}`}
                          className="select"
                          value={stopDraft.kind}
                          onChange={(e) =>
                            setStopDraftByDay((prev) => ({
                              ...prev,
                              [day.id]: { ...stopDraft, kind: e.target.value as TripStopKind, beforeRideEntryId: undefined },
                            }))
                          }
                        >
                          <option value="lodging">Lodging</option>
                          <option value="meetup">Meetup</option>
                          <option value="fuel">Fuel</option>
                          <option value="note">Note</option>
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor={`stop-label-${day.id}`}>Name</label>
                        <input
                          id={`stop-label-${day.id}`}
                          className="input"
                          placeholder="e.g. Chevron Cottonwood"
                          value={stopDraft.label}
                          onChange={(e) =>
                            setStopDraftByDay((prev) => ({
                              ...prev,
                              [day.id]: { ...stopDraft, label: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`stop-time-${day.id}`}>Time</label>
                        <input
                          id={`stop-time-${day.id}`}
                          className="input"
                          placeholder="e.g. 08:30"
                          value={stopDraft.timeLabel}
                          onChange={(e) =>
                            setStopDraftByDay((prev) => ({
                              ...prev,
                              [day.id]: { ...stopDraft, timeLabel: e.target.value },
                            }))
                          }
                        />
                      </div>
                      {stopDraft.kind === 'fuel' && (
                        <div className="field trip-fuel-field">
                          <label htmlFor={`fuel-placement-${day.id}`}>Fuel placement (optional)</label>
                          <select
                            id={`fuel-placement-${day.id}`}
                            className="select"
                            aria-describedby={`fuel-help-${day.id}`}
                            value={placement ?? ''}
                            onChange={(e) => {
                              const beforeRideEntryId = e.currentTarget.value || undefined;
                              setStopDraftByDay(prev => ({
                                ...prev,
                                [day.id]: { ...stopDraft, beforeRideEntryId },
                              }));
                            }}
                          >
                            <option value="">Unplaced</option>
                            {fuelRides.map((ride, index) => (
                              <option key={ride.id} value={ride.id}>{fuelRideLabel(ride, index)}</option>
                            ))}
                          </select>
                          <small id={`fuel-help-${day.id}`}>
                            Refuel at the selected ride’s start, after any inbound connector.
                            Unplaced stops do not reset fuel range.
                          </small>
                        </div>
                      )}
                      <button type="submit" className="btn btn-secondary btn-sm" disabled={!stopDraft.label.trim()}>
                        <Plus size={14} aria-hidden="true" />
                        Add stop
                      </button>
                    </form>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Revocable Share Links & QR Code */}
          <section className="panel trip-share-panel" aria-label="Share trip link and QR code">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <QrCode size={18} color="var(--course)" aria-hidden="true" />
                Revocable share links &amp; QR code
              </h2>
              <span className="passport-status-pill private">
                <Lock size={10} aria-hidden="true" />
                Private notes excluded by default
              </span>
            </div>

            {!canShare && <p role="status">Share links are unavailable. You can still export GPX.</p>}
            {blockedReversal && (
              <div role="alert" className="notice notice-warn">
                Sharing is disabled while a one-way route is reversed. Switch it back to Forward first.
              </div>
            )}
            <div className="trip-share-grid">
              <div style={{ display: 'grid', gap: '0.75rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.86rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    disabled={sharing || !canShare}
                    checked={includeNotesInShare}
                    onChange={(e) => setIncludeNotesInShare(e.target.checked)}
                  />
                  Include my private trip, day, ride, and stop notes in this link
                </label>

                {includeNotesInShare && (
                  <div className="notice notice-warn">
                    Recipients with this link will see your private notes until you revoke it.
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '0.6rem' }}>
                  <div className="field" style={{ maxWidth: 180 }}>
                    <label htmlFor="share-expiry">Link expiration</label>
                    <select
                      id="share-expiry"
                      className="select"
                      value={shareExpiryDays}
                      onChange={(e) => setShareExpiryDays(Number(e.target.value))}
                    >
                      <option value={7}>7 days</option>
                      <option value={30}>30 days</option>
                      <option value={90}>90 days</option>
                      <option value={0}>No expiry (manual revoke)</option>
                    </select>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" disabled={!canShare || sharing || saving || blockedReversal} onClick={() => void handleCreateShareLink()}>
                    <Link2 size={14} aria-hidden="true" />
                    Create share link &amp; QR
                  </button>
                </div>

                {latestShareUrl && (
                  <div className="notice notice-ok" style={{ display: 'grid', gap: '0.45rem' }}>
                    <strong style={{ fontSize: '0.82rem' }}>Active link · {latestShare?.includePrivateNotes ? 'Private notes included' : 'Private notes excluded'}</strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                      <input
                        className="input"
                        readOnly
                        value={latestShareUrl}
                        aria-label="Generated share URL"
                        style={{ flex: '1 1 220px' }}
                      />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCopyUrl(latestShareUrl)}>
                        <Copy size={13} aria-hidden="true" />
                        Copy
                      </button>
                    </div>
                  </div>
                )}

                {activeTripShares.length > 0 && (
                  <div className="trip-share-list">
                    {activeTripShares.map((s) => (
                      <div key={s.id} className="trip-share-item">
                        <div>
                          <strong className="tabular">{s.tokenPreview}</strong>{' '}
                          <span style={{ color: 'var(--ink-dim)' }}>
                            {s.revokedAt ? 'Revoked' : s.expiresAt ? `Expires ${formatDateShort(s.expiresAt)}` : 'Active'}
                            {' · '}
                            {s.includePrivateNotes ? 'Notes included' : 'Notes excluded'}
                          </span>
                        </div>
                        {!s.revokedAt && (
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => void handleRevokeShare(s.id)}>
                            Revoke
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {latestShareUrl && <QrCodeSvg url={latestShareUrl} size={172} />}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
