import { formatDistance, haversineKm, KM_PER_MILE } from './geo.ts';
import { savedTrackWarning } from './offlinePackInputs.ts';
import { parseRoadCacheRow } from './polyline.ts';
import type { ReverseRoad } from './reverseRoad.ts';
import { reviewedRoadGuidance } from './roadGuidance.ts';
import { assessRouteConfidence, type RouteProvenanceMeta } from './routeConfidence.ts';
import { formatTechnicalSectionsForGpx } from './technicalNotes.ts';
import { isTrailRoute, isUnverifiedTrailEstimate, ONE_WAY_ROUTE_WARNING } from './trailFidelity.ts';
import type { DistanceUnit, LatLng, RouteItem } from '../types.ts';

export type TripStopKind = 'lodging' | 'meetup' | 'fuel' | 'note';

export interface TripStop {
  id: string;
  kind: TripStopKind;
  beforeRideEntryId?: string;
  label: string;
  locationLabel: string;
  coords: LatLng | null;
  timeLabel: string;
  privateNote: string;
}

export interface TripConnector {
  id: string;
  fromRideEntryId: string;
  toRideEntryId: string;
  label: string;
  distanceKm: number;
  durationMinutes: number;
  surfaceNote: string;
  isEstimate: boolean;
}

export interface TripRideEntry {
  id: string;
  routeId: string;
  reversed: boolean;
  legalReversalWarning: string;
  privateNote: string;
}

export interface TripDay {
  id: string;
  dayNumber: number;
  title: string;
  dateLabel: string;
  rides: TripRideEntry[];
  connectors: TripConnector[];
  stops: TripStop[];
  privateNote: string;
}

export interface TripItinerary {
  id: string;
  name: string;
  tankRangeKm: number;
  reserveBufferKm: number;
  privateNote: string;
  days: TripDay[];
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface FuelGapAlert {
  id: string;
  dayId: string;
  afterRideEntryId: string | null;
  afterLabel: string;
  segmentDistanceKm: number;
  cumulativeSinceFuelKm: number;
  safeRangeKm: number;
  tankRangeKm: number;
  deficitKm: number;
  severity: 'warning' | 'critical';
  message: string;
}

export interface ClimbSummary {
  elevationGainFt: number | null;
  climbIncomplete: boolean;
}

export interface DayTotals extends ClimbSummary {
  rideCount: number;
  unavailableRideCount: number;
  rideDistanceKm: number;
  connectorDistanceKm: number;
  totalDistanceKm: number;
  rideDurationMinutes: number;
  connectorDurationMinutes: number;
  totalDurationMinutes: number;
  fuelGapCount: number;
  criticalFuelGapCount: number;
}

export interface TripTotals extends ClimbSummary {
  dayCount: number;
  rideCount: number;
  unavailableRideCount: number;
  rideDistanceKm: number;
  connectorDistanceKm: number;
  totalDistanceKm: number;
  rideDurationMinutes: number;
  connectorDurationMinutes: number;
  totalDurationMinutes: number;
  fuelGapCount: number;
  criticalFuelGapCount: number;
}

export interface SharedTripStop {
  id: string;
  kind: TripStopKind;
  beforeRideEntryId?: string;
  label: string;
  locationLabel: string;
  coords: LatLng | null;
  timeLabel: string;
  privateNote?: string;
}

export interface SharedTripRide {
  id: string;
  routeId: string;
  title: string;
  stageNumber: string;
  region: string;
  surface: RouteItem['surface'];
  difficulty: RouteItem['difficulty'];
  distanceKm: number;
  durationMinutes: number;
  elevationGainFt: number;
  reversed: boolean;
  legalReversalWarning: string;
  direction?: RouteItem['direction'];
  waypoints: LatLng[];
  privateNote?: string;
}

export interface SharedTripDay {
  id: string;
  dayNumber: number;
  title: string;
  dateLabel: string;
  rides: SharedTripRide[];
  connectors: TripConnector[];
  stops: SharedTripStop[];
  privateNote?: string;
}

export interface SharedTripSnapshot {
  version: 1;
  tripName: string;
  tankRangeKm: number;
  reserveBufferKm: number;
  includePrivateNotes: boolean;
  createdAt: string;
  privateNote?: string;
  days: SharedTripDay[];
}

export interface TripShareRecord {
  id: string;
  tripId: string;
  tokenPreview: string;
  url: string | null;
  includePrivateNotes: boolean;
  revokedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export { KM_PER_MILE };
export const MIN_TANK_RANGE_KM = 20;
export const MAX_TANK_RANGE_KM = 2000;
export const MAX_RESERVE_BUFFER_KM = 500;
export const DEFAULT_TANK_RANGE_KM = 240; // ~149 mi typical ADV / street range
export const DEFAULT_RESERVE_BUFFER_KM = 40; // ~25 mi reserve cushion
export const CONNECTOR_ROAD_FACTOR = 1.25;
export const CONNECTOR_AVG_KMH = 68;

export function distanceInputToKm(value: number, unit: DistanceUnit): number {
  return unit === 'mi' ? value * KM_PER_MILE : value;
}

export function kmToDistanceInput(km: number, unit: DistanceUnit, decimals = 1): number {
  const raw = unit === 'mi' ? km / KM_PER_MILE : km;
  const factor = 10 ** decimals;
  return Math.round(raw * factor) / factor;
}

export function getTripRangeLimits(unit: DistanceUnit): {
  tankMin: number;
  tankMax: number;
  reserveMin: number;
  reserveMax: number;
} {
  if (unit === 'mi') {
    return {
      tankMin: Math.ceil(MIN_TANK_RANGE_KM / KM_PER_MILE),
      tankMax: Math.floor(MAX_TANK_RANGE_KM / KM_PER_MILE),
      reserveMin: 0,
      reserveMax: Math.floor(MAX_RESERVE_BUFFER_KM / KM_PER_MILE),
    };
  }
  return {
    tankMin: MIN_TANK_RANGE_KM,
    tankMax: MAX_TANK_RANGE_KM,
    reserveMin: 0,
    reserveMax: MAX_RESERVE_BUFFER_KM,
  };
}

export function formatFuelGapMessage(
  gap: Pick<FuelGapAlert, 'severity' | 'tankRangeKm' | 'safeRangeKm' | 'cumulativeSinceFuelKm' | 'afterLabel'>,
  distanceUnit: DistanceUnit = 'km',
): string {
  if (gap.severity === 'critical') {
    return `Exceeds estimated tank range (${formatDistance(gap.tankRangeKm, distanceUnit, 0)}) by ${formatDistance(gap.cumulativeSinceFuelKm - gap.tankRangeKm, distanceUnit, 1)} after ${gap.afterLabel}. Add a fuel stop or split the day.`;
  }
  return `Enters reserve buffer (${formatDistance(gap.safeRangeKm, distanceUnit, 0)} safe range) after ${gap.afterLabel}. Plan fuel before departing.`;
}

const ONE_WAY_KEYWORD_RE = /\b(one[- ]?way|northbound only|southbound only|eastbound only|westbound only|clockwise only|counter[- ]?clockwise only|directional)\b/i;
const STEEP_OR_TECH_RE = /\b(switchbacks?|hairpins?|single[- ]?track|ledge|cliff|steep|drop[- ]?off|washout|rock garden)\b/i;

function makeLocalId(prefix: string): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function clampTankRange(rangeKm: number): number {
  if (!Number.isFinite(rangeKm) || rangeKm <= 0) return DEFAULT_TANK_RANGE_KM;
  return Math.min(MAX_TANK_RANGE_KM, Math.max(MIN_TANK_RANGE_KM, Math.round(rangeKm)));
}

function clampReserveBuffer(bufferKm: number, tankRangeKm: number): number {
  const requested = Number.isFinite(bufferKm) && bufferKm >= 0 ? Math.round(bufferKm) : DEFAULT_RESERVE_BUFFER_KM;
  return Math.min(requested, MAX_RESERVE_BUFFER_KM, tankRangeKm - 5);
}

function renumberDays(days: TripDay[]): TripDay[] {
  return days.map((day, idx) => ({ ...day, dayNumber: idx + 1 }));
}

export function createTrip(
  name: string,
  options?: {
    id?: string;
    tankRangeKm?: number;
    reserveBufferKm?: number;
    dayCount?: number;
    now?: string;
  },
): TripItinerary {
  const cleanName = name.trim().slice(0, 120) || 'Untitled trip';
  const tankRangeKm = clampTankRange(options?.tankRangeKm ?? DEFAULT_TANK_RANGE_KM);
  const reserveBufferKm = clampReserveBuffer(
    options?.reserveBufferKm ?? DEFAULT_RESERVE_BUFFER_KM,
    tankRangeKm,
  );
  const now = options?.now ?? new Date().toISOString();
  const count = Math.min(14, Math.max(1, Math.trunc(options?.dayCount ?? 1)));
  const days: TripDay[] = Array.from({ length: count }, (_, idx) => ({
    id: makeLocalId('day'),
    dayNumber: idx + 1,
    title: idx === 0 ? 'Day 1' : `Day ${idx + 1}`,
    dateLabel: '',
    rides: [],
    connectors: [],
    stops: [],
    privateNote: '',
  }));

  return {
    id: options?.id ?? makeLocalId('trip'),
    name: cleanName,
    tankRangeKm,
    reserveBufferKm,
    privateNote: '',
    days,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

/** Adopt server identity and revision without discarding edits made during the request. */
export function reconcileSavedTrip(
  current: TripItinerary,
  submitted: TripItinerary,
  saved: TripItinerary,
): TripItinerary {
  if (current.id !== submitted.id) return current;
  if (current === submitted) return saved;
  return { ...current, id: saved.id, revision: saved.revision, createdAt: saved.createdAt };
}

export function updateTripSettings(
  trip: TripItinerary,
  patch: {
    name?: string;
    tankRangeKm?: number;
    reserveBufferKm?: number;
    privateNote?: string;
    now?: string;
  },
): TripItinerary {
  const tankRangeKm = clampTankRange(patch.tankRangeKm ?? trip.tankRangeKm);
  const reserveBufferKm = clampReserveBuffer(
    patch.reserveBufferKm ?? trip.reserveBufferKm,
    tankRangeKm,
  );
  return {
    ...trip,
    name: patch.name !== undefined ? patch.name.trim().slice(0, 120) || trip.name : trip.name,
    tankRangeKm,
    reserveBufferKm,
    privateNote: patch.privateNote !== undefined ? patch.privateNote.slice(0, 2000) : trip.privateNote,
    updatedAt: patch.now ?? new Date().toISOString(),
  };
}

export function addTripDay(trip: TripItinerary, title?: string, dateLabel = ''): TripItinerary {
  const nextNumber = trip.days.length + 1;
  const newDay: TripDay = {
    id: makeLocalId('day'),
    dayNumber: nextNumber,
    title: title?.trim() || `Day ${nextNumber}`,
    dateLabel: dateLabel.trim(),
    rides: [],
    connectors: [],
    stops: [],
    privateNote: '',
  };
  return {
    ...trip,
    days: renumberDays([...trip.days, newDay]),
    updatedAt: new Date().toISOString(),
  };
}

export function removeTripDay(trip: TripItinerary, dayId: string): TripItinerary {
  if (trip.days.length <= 1) return trip;
  const next = trip.days.filter((day) => day.id !== dayId);
  if (next.length === trip.days.length) return trip;
  return {
    ...trip,
    days: renumberDays(next),
    updatedAt: new Date().toISOString(),
  };
}

export function updateTripDayMeta(
  trip: TripItinerary,
  dayId: string,
  patch: { title?: string; dateLabel?: string; privateNote?: string },
): TripItinerary {
  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id !== dayId) return day;
      return {
        ...day,
        title: patch.title !== undefined ? patch.title.trim() || `Day ${day.dayNumber}` : day.title,
        dateLabel: patch.dateLabel !== undefined ? patch.dateLabel.trim() : day.dateLabel,
        privateNote: patch.privateNote !== undefined ? patch.privateNote.slice(0, 1000) : day.privateNote,
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function canReverseRide(route: Pick<RouteItem, 'direction'> | undefined): boolean {
  return route?.direction !== 'one_way';
}

export function hasBlockedReversal(
  trip: TripItinerary,
  routesById: ReadonlyMap<string, Pick<RouteItem, 'direction'>>,
  provenanceByRouteId?: ReadonlyMap<string, Pick<RouteProvenanceMeta, 'direction'>>,
): boolean {
  return trip.days.some((day) =>
    day.rides.some((entry) => {
      if (!entry.reversed) return false;
      const route = routesById.get(entry.routeId);
      const provenance = provenanceByRouteId?.get(entry.routeId);
      return !canReverseRide(route) || provenance?.direction === 'one_way';
    }),
  );
}

const BLOCKED_REVERSAL_MESSAGE =
  'Trip includes a reversed one-way route. Switch it back to Forward before exporting or sharing.';

/**
 * Computes conservative legal/safety guidance for reversing a route.
 * Never claims a trail or highway reversal is legal without verification.
 */
export function getLegalReversalGuidance(
  route: Pick<RouteItem, 'title' | 'description' | 'roadNotes' | 'surface' | 'difficulty' | 'tags'> | undefined,
): string {
  if (!route) {
    return 'Reversal legality unverified: check signage, one-way rules, and seasonal restrictions before riding in reverse.';
  }
  const combined = `${route.title} ${route.description} ${route.roadNotes}`;
  if (ONE_WAY_KEYWORD_RE.test(combined)) {
    return 'Caution: route text mentions one-way or directional travel. Verify legal direction before reversing.';
  }
  if (route.surface === 'gravel' || route.difficulty === 'Backcountry' || route.tags.includes('dirt')) {
    return 'Unpaved/backcountry reversal: verify OHV/USFS directional rules, gate status, and climb grades before riding in reverse.';
  }
  if (route.difficulty === 'Technical' || STEEP_OR_TECH_RE.test(combined)) {
    return 'Technical reversal: steep grades, sightlines, and switchbacks differ in reverse. Check posted signage and turnouts.';
  }
  return 'Verify local one-way segments, divided highways, and posted signage before riding in reverse.';
}

export function getEffectiveRidePoints(
  route: Pick<RouteItem, 'waypoints' | 'startPoint' | 'endPoint'>,
  reversed: boolean,
): LatLng[] {
  const base = route.waypoints.length > 0 ? route.waypoints : [route.startPoint, route.endPoint];
  return reversed ? [...base].reverse() : [...base];
}

const MAX_TRACK_ENDPOINT_DRIFT_KM = 0.5;
const SPARSE_TRACK_ESTIMATE_NOTE =
  'Estimated sparse waypoint track: cached road geometry is missing or stale. Do not rely on this track for turn-by-turn navigation.';
const UNVERIFIED_TRAIL_NOTE =
  'Unverified trail path: trail geometry has not been field-verified. Confirm legal access and trail conditions before riding.';
const SHARED_SPARSE_TRACK_ESTIMATE_NOTE =
  'Estimated sparse waypoint track: shared trip snapshots omit full road geometry. Do not rely on this track for turn-by-turn navigation.';
const REVIEWED_REVERSE_ROAD_CAUTION =
  'Separate reverse road track: confirm posted signs, turn restrictions, and local access before riding.';

function isValidCoord(pt: LatLng | null | undefined): pt is LatLng {
  return Boolean(
    pt &&
      typeof pt.lat === 'number' &&
      typeof pt.lng === 'number' &&
      Number.isFinite(pt.lat) &&
      Number.isFinite(pt.lng) &&
      Math.abs(pt.lat) <= 90 &&
      Math.abs(pt.lng) <= 180,
  );
}

function isValidTrackGeometry(
  geometry: LatLng[],
  expectedStart: LatLng | undefined,
  expectedEnd: LatLng | undefined,
): boolean {
  if (geometry.length < 2) return false;
  if (!isValidCoord(expectedStart) || !isValidCoord(expectedEnd)) return false;
  if (!geometry.every((pt) => isValidCoord(pt))) return false;
  if (haversineKm(geometry[0], expectedStart) > MAX_TRACK_ENDPOINT_DRIFT_KM) return false;
  if (haversineKm(geometry[geometry.length - 1], expectedEnd) > MAX_TRACK_ENDPOINT_DRIFT_KM) {
    return false;
  }
  return true;
}

export type TripTrackSource = 'preserved_gpx' | 'cached_road' | 'waypoint_estimate';

export interface ResolvedTripTrack {
  points: LatLng[];
  source: TripTrackSource;
  isEstimate: boolean;
  isUnverifiedTrail: boolean;
  preservedRejected: boolean;
  trackWarning?: string;
  usedReviewedReverseRoad?: boolean;
}

export interface TripGpxSourceCounts {
  totalLegs: number;
  uniqueRoutes: number;
  preservedGpxCount: number;
  cachedRoadCount: number;
  waypointEstimateCount: number;
}

export function resolveEffectiveTripTrack(
  route: Pick<
    RouteItem,
    | 'waypoints'
    | 'startPoint'
    | 'endPoint'
    | 'roadCache'
    | 'surface'
    | 'tags'
    | 'difficulty'
    | 'trailVerified'
    | 'verifiedAt'
    | 'importedFromGpx'
    | 'updatedAt'
    | 'createdAt'
  > &
    Partial<Pick<RouteItem, 'direction'>>,
  reversed: boolean,
  provenance?: RouteProvenanceMeta | null,
  reverseRoad?: ReverseRoad | null,
): ResolvedTripTrack {
  const expectedStart = route.waypoints[0] ?? route.startPoint;
  const expectedEnd = route.waypoints[route.waypoints.length - 1] ?? route.endPoint;

  const hasPreservedCandidate = Array.isArray(provenance?.preservedTrack) && provenance!.preservedTrack!.length > 0;
  let preservedRejected = false;
  if (hasPreservedCandidate) {
    const preserved = provenance!.preservedTrack!;
    if (isValidTrackGeometry(preserved, expectedStart, expectedEnd)) {
      return {
        points: reversed ? [...preserved].reverse() : [...preserved],
        source: 'preserved_gpx',
        isEstimate: false,
        isUnverifiedTrail: isUnverifiedTrailEstimate(route, null),
        preservedRejected: false,
      };
    }
    preservedRejected = true;
  }

  const cached = route.roadCache
    ? parseRoadCacheRow(
        {
          waypoints: route.roadCache.waypoints,
          polyline: route.roadCache.polyline,
          distance_km: route.roadCache.distanceKm,
          duration_minutes: route.roadCache.durationMinutes,
        },
        route.waypoints,
      )
    : null;
  if (cached && isValidTrackGeometry(cached.geometry, expectedStart, expectedEnd) &&
      isValidTrackGeometry(cached.geometry, route.startPoint, route.endPoint)) {
    const trackWarning = savedTrackWarning(route, cached.geometry);
    const trail = isTrailRoute(route);
    const confidenceProvenance: RouteProvenanceMeta = {
      ...(provenance ?? {}),
      verifiedAt: provenance ? provenance.verifiedAt : route.verifiedAt,
    };
    const importedFromGpx = Boolean(provenance?.importedFromGpx || route.importedFromGpx);
    const confidence = trail && !trackWarning && !importedFromGpx
      ? assessRouteConfidence(route, cached.geometry, confidenceProvenance)
      : null;
    const isUnverifiedTrail =
      trail && !(confidence?.isExplicitlyVerified && Boolean(confidence.verifiedAt));
    const useReviewedReverse = Boolean(
      reversed &&
        reverseRoad &&
        !trackWarning &&
        !preservedRejected &&
        !importedFromGpx &&
        route.direction !== 'one_way' &&
        provenance?.direction !== 'one_way' &&
        Array.isArray(reverseRoad.waypoints) &&
        reverseRoad.waypoints.length >= 2 &&
        reverseRoad.waypoints.every((pt) => isValidCoord(pt)) &&
        reverseRoad.road &&
        isValidTrackGeometry(reverseRoad.road.geometry, expectedEnd, expectedStart) &&
        isValidTrackGeometry(reverseRoad.road.geometry, route.endPoint, route.startPoint),
    );
    if (useReviewedReverse && reverseRoad) {
      return {
        points: reverseRoad.road.geometry.map((pt) => ({ lat: pt.lat, lng: pt.lng })),
        source: 'cached_road',
        isEstimate: false,
        trackWarning,
        isUnverifiedTrail,
        preservedRejected,
        usedReviewedReverseRoad: true,
      };
    }
    return {
      points: reversed ? [...cached.geometry].reverse() : [...cached.geometry],
      source: 'cached_road',
      isEstimate: false,
      trackWarning,
      isUnverifiedTrail,
      preservedRejected,
    };
  }

  return {
    points: getEffectiveRidePoints(route, reversed),
    source: 'waypoint_estimate',
    isEstimate: true,
    isUnverifiedTrail: isUnverifiedTrailEstimate(route, null),
    preservedRejected,
  };
}

function getEffectiveTripTrack(
  route: Pick<
    RouteItem,
    | 'waypoints'
    | 'startPoint'
    | 'endPoint'
    | 'roadCache'
    | 'surface'
    | 'tags'
    | 'difficulty'
    | 'trailVerified'
    | 'verifiedAt'
    | 'importedFromGpx'
    | 'updatedAt'
    | 'createdAt'
  > &
    Partial<Pick<RouteItem, 'direction'>>,
  reversed: boolean,
  provenance?: RouteProvenanceMeta | null,
  reverseRoad?: ReverseRoad | null,
): ResolvedTripTrack {
  return resolveEffectiveTripTrack(route, reversed, provenance, reverseRoad);
}

export function computeConnectorEstimate(
  fromRoute: Pick<RouteItem, 'waypoints' | 'startPoint' | 'endPoint'>,
  fromReversed: boolean,
  toRoute: Pick<RouteItem, 'waypoints' | 'startPoint' | 'endPoint'>,
  toReversed: boolean,
): { straightLineKm: number; distanceKm: number; durationMinutes: number; isEstimate: true } {
  const fromPts = getEffectiveRidePoints(fromRoute, fromReversed);
  const toPts = getEffectiveRidePoints(toRoute, toReversed);
  const endPt = fromPts[fromPts.length - 1] ?? fromRoute.endPoint;
  const startPt = toPts[0] ?? toRoute.startPoint;
  const straightLineKm = haversineKm(endPt, startPt);
  const distanceKm = straightLineKm < 0.2 ? 0 : Number((straightLineKm * CONNECTOR_ROAD_FACTOR).toFixed(1));
  const durationMinutes = distanceKm <= 0 ? 0 : Math.max(5, Math.round((distanceKm / CONNECTOR_AVG_KMH) * 60));
  return {
    straightLineKm: Number(straightLineKm.toFixed(1)),
    distanceKm,
    durationMinutes,
    isEstimate: true,
  };
}

function validFuelPlacement(
  stop: Pick<TripStop, 'kind' | 'beforeRideEntryId'>,
  rides: readonly { id: string }[],
): string | undefined {
  const id = stop.beforeRideEntryId;
  return stop.kind === 'fuel' && typeof id === 'string' && id.trim() && rides.some(ride => ride.id === id)
    ? id : undefined;
}

function clearFuelPlacement(stops: TripStop[], entryId: string): TripStop[] {
  return stops.map(stop => {
    if (stop.beforeRideEntryId !== entryId) return stop;
    const { beforeRideEntryId: _placement, ...unplaced } = stop;
    return unplaced;
  });
}

function pruneStaleConnectors(day: TripDay): TripDay {
  const validPairs = new Set<string>();
  for (let i = 0; i < day.rides.length - 1; i += 1) {
    validPairs.add(`${day.rides[i].id}->${day.rides[i + 1].id}`);
  }
  return {
    ...day,
    connectors: day.connectors.filter((c) => validPairs.has(`${c.fromRideEntryId}->${c.toRideEntryId}`)),
  };
}

export function addRideToDay(
  trip: TripItinerary,
  dayId: string,
  routeId: string,
  options?: { reversed?: boolean; privateNote?: string; route?: RouteItem },
): TripItinerary {
  const cleanId = routeId.trim();
  if (!cleanId) return trip;
  const reversed = Boolean(options?.reversed);
  if (reversed && !canReverseRide(options?.route)) return trip;
  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id !== dayId) return day;
      const entry: TripRideEntry = {
        id: makeLocalId('ride'),
        routeId: cleanId,
        reversed,
        legalReversalWarning: reversed ? getLegalReversalGuidance(options?.route) : '',
        privateNote: options?.privateNote?.trim().slice(0, 1000) ?? '',
      };
      return {
        ...day,
        rides: [...day.rides, entry],
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function removeRideFromDay(trip: TripItinerary, dayId: string, entryId: string): TripItinerary {
  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id !== dayId) return day;
      const nextRides = day.rides.filter((r) => r.id !== entryId);
      if (nextRides.length === day.rides.length) return day;
      return pruneStaleConnectors({ ...day, rides: nextRides, stops: clearFuelPlacement(day.stops, entryId) });
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function moveRideInDay(
  trip: TripItinerary,
  dayId: string,
  entryId: string,
  direction: 'up' | 'down' | 'top',
): TripItinerary {
  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id !== dayId) return day;
      const idx = day.rides.findIndex((r) => r.id === entryId);
      if (idx < 0) return day;
      const next = [...day.rides];
      if (direction === 'top') {
        if (idx === 0) return day;
        const [moved] = next.splice(idx, 1);
        next.unshift(moved);
      } else if (direction === 'up') {
        if (idx === 0) return day;
        const tmp = next[idx - 1];
        next[idx - 1] = next[idx];
        next[idx] = tmp;
      } else {
        if (idx === next.length - 1) return day;
        const tmp = next[idx + 1];
        next[idx + 1] = next[idx];
        next[idx] = tmp;
      }
      return pruneStaleConnectors({ ...day, rides: next });
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function moveRideToDay(
  trip: TripItinerary,
  fromDayId: string,
  toDayId: string,
  entryId: string,
): TripItinerary {
  if (fromDayId === toDayId) return trip;
  const fromDay = trip.days.find((d) => d.id === fromDayId);
  const targetDay = trip.days.find((d) => d.id === toDayId);
  if (!fromDay || !targetDay) return trip;
  const entry = fromDay.rides.find((r) => r.id === entryId);
  if (!entry) return trip;

  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id === fromDayId) {
        return pruneStaleConnectors({
          ...day,
          rides: day.rides.filter((r) => r.id !== entryId),
          stops: clearFuelPlacement(day.stops, entryId),
        });
      }
      if (day.id === toDayId) {
        return {
          ...day,
          rides: [...day.rides, entry],
          stops: clearFuelPlacement(day.stops, entryId),
        };
      }
      return day;
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function toggleRideReversal(
  trip: TripItinerary,
  dayId: string,
  entryId: string,
  route?: RouteItem,
): TripItinerary {
  const targetDay = trip.days.find(d => d.id === dayId);
  const targetEntry = targetDay?.rides.find(entry => entry.id === entryId);
  if (!targetEntry) return trip;
  if (!targetEntry.reversed && !canReverseRide(route)) return trip;
  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id !== dayId) return day;
      return {
        ...day,
        stops: clearFuelPlacement(day.stops, entryId),
        connectors: day.connectors.filter(c => c.fromRideEntryId !== entryId && c.toRideEntryId !== entryId),
        rides: day.rides.map((entry) => {
          if (entry.id !== entryId) return entry;
          const reversed = !entry.reversed;
          return {
            ...entry,
            reversed,
            legalReversalWarning: reversed ? getLegalReversalGuidance(route) : '',
          };
        }),
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function updateRidePrivateNote(
  trip: TripItinerary,
  dayId: string,
  entryId: string,
  privateNote: string,
): TripItinerary {
  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id !== dayId) return day;
      return {
        ...day,
        rides: day.rides.map((entry) =>
          entry.id === entryId ? { ...entry, privateNote: privateNote.slice(0, 1000) } : entry,
        ),
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function upsertDayConnector(
  trip: TripItinerary,
  dayId: string,
  input: Omit<TripConnector, 'id'> & { id?: string },
): TripItinerary {
  return {
    ...trip,
    days: trip.days.map((day) => {
      if (day.id !== dayId) return day;
      const existing = day.connectors.find(
        (c) => c.fromRideEntryId === input.fromRideEntryId && c.toRideEntryId === input.toRideEntryId,
      );
      const nextConnector: TripConnector = {
        id: existing?.id ?? input.id ?? makeLocalId('conn'),
        fromRideEntryId: input.fromRideEntryId,
        toRideEntryId: input.toRideEntryId,
        label: input.label.trim().slice(0, 120) || 'Connector leg',
        distanceKm: Math.max(0, Number.isFinite(input.distanceKm) ? Number(input.distanceKm.toFixed(1)) : 0),
        durationMinutes: Math.max(0, Number.isFinite(input.durationMinutes) ? Math.round(input.durationMinutes) : 0),
        surfaceNote: input.surfaceNote.trim().slice(0, 120),
        isEstimate: Boolean(input.isEstimate),
      };
      const connectors = existing
        ? day.connectors.map((c) => (c.id === existing.id ? nextConnector : c))
        : [...day.connectors, nextConnector];
      return { ...day, connectors };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function removeDayConnector(trip: TripItinerary, dayId: string, connectorId: string): TripItinerary {
  return {
    ...trip,
    days: trip.days.map((day) =>
      day.id === dayId
        ? { ...day, connectors: day.connectors.filter((c) => c.id !== connectorId) }
        : day,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function addTripStop(
  trip: TripItinerary,
  dayId: string,
  input: Omit<TripStop, 'id'> & { id?: string },
): TripItinerary {
  const target = trip.days.find(day => day.id === dayId);
  if (!target) return trip;
  const beforeRideEntryId = validFuelPlacement(input, target.rides);
  const stop: TripStop = {
    id: input.id ?? makeLocalId('stop'),
    kind: input.kind,
    ...(beforeRideEntryId ? { beforeRideEntryId } : {}),
    label: input.label.trim().slice(0, 120) || 'Stop',
    locationLabel: input.locationLabel.trim().slice(0, 160),
    coords: input.coords,
    timeLabel: input.timeLabel.trim().slice(0, 40),
    privateNote: input.privateNote.trim().slice(0, 500),
  };
  return {
    ...trip,
    days: trip.days.map((day) =>
      day.id === dayId ? { ...day, stops: [...day.stops, stop] } : day,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function removeTripStop(trip: TripItinerary, dayId: string, stopId: string): TripItinerary {
  return {
    ...trip,
    days: trip.days.map((day) =>
      day.id === dayId ? { ...day, stops: day.stops.filter((s) => s.id !== stopId) } : day,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function resolveConnectorForPair(
  day: TripDay,
  fromEntry: TripRideEntry,
  toEntry: TripRideEntry,
  routesById: Map<string, RouteItem>,
): TripConnector | null {
  const explicit = day.connectors.find(
    (c) => c.fromRideEntryId === fromEntry.id && c.toRideEntryId === toEntry.id,
  );
  if (explicit) return explicit;
  const fromRoute = routesById.get(fromEntry.routeId);
  const toRoute = routesById.get(toEntry.routeId);
  if (!fromRoute || !toRoute) return null;
  const est = computeConnectorEstimate(fromRoute, fromEntry.reversed, toRoute, toEntry.reversed);
  if (est.distanceKm <= 0) return null;
  return {
    id: `auto-${fromEntry.id}-${toEntry.id}`,
    fromRideEntryId: fromEntry.id,
    toRideEntryId: toEntry.id,
    label: 'Estimated connector',
    distanceKm: est.distanceKm,
    durationMinutes: est.durationMinutes,
    surfaceNote: 'Straight-line × 1.25 road factor',
    isEstimate: true,
  };
}

/**
 * Evaluates cumulative distance against bike tank range and reserve buffer.
 * Only a planned refill at this ride's start resets the counter. The previous
 * ride's distance and outgoing connector have already been checked for alerts.
 */
export function computeFuelGapsForDay(
  day: TripDay,
  routesById: Map<string, RouteItem>,
  tankRangeKm: number,
  reserveBufferKm: number,
  distanceUnit: DistanceUnit = 'km',
): FuelGapAlert[] {
  const safeTank = clampTankRange(tankRangeKm);
  const safeBuffer = clampReserveBuffer(reserveBufferKm, safeTank);
  const safeRangeKm = safeTank - safeBuffer;
  const fuelStarts = new Set(day.stops
    .filter(stop => stop.kind === 'fuel' && stop.beforeRideEntryId)
    .map(stop => stop.beforeRideEntryId));

  let cumulativeKm = 0;
  const alerts: FuelGapAlert[] = [];

  for (let i = 0; i < day.rides.length; i += 1) {
    const entry = day.rides[i];
    const route = routesById.get(entry.routeId);
    const segKm = route ? Math.max(0, route.distanceKm) : 0;

    if (fuelStarts.has(entry.id)) cumulativeKm = 0;
    cumulativeKm += segKm;

    if (i < day.rides.length - 1) {
      const conn = resolveConnectorForPair(day, entry, day.rides[i + 1], routesById);
      if (conn) {
        cumulativeKm += conn.distanceKm;
      }
    }

    // Reaching the limit exactly leaves the full reserve intact, including a zero buffer.
    if (cumulativeKm > safeRangeKm) {
      const severity: 'warning' | 'critical' = cumulativeKm > safeTank ? 'critical' : 'warning';
      const deficitKm = Number(Math.max(0, cumulativeKm - safeRangeKm).toFixed(1));
      const label = route ? route.title : 'Unavailable route';
      alerts.push({
        id: `fuel-${day.id}-${entry.id}`,
        dayId: day.id,
        afterRideEntryId: entry.id,
        afterLabel: label,
        segmentDistanceKm: Number(segKm.toFixed(1)),
        cumulativeSinceFuelKm: Number(cumulativeKm.toFixed(1)),
        safeRangeKm,
        tankRangeKm: safeTank,
        deficitKm,
        severity,
        message: formatFuelGapMessage(
          {
            severity,
            tankRangeKm: safeTank,
            safeRangeKm,
            cumulativeSinceFuelKm: cumulativeKm,
            afterLabel: label,
          },
          distanceUnit,
        ),
      });
    }
  }

  return alerts;
}

// Version 1 snapshots use zero for missing gain and may carry forward gain on reversed rides.
export function knownRideGainFt(gain: number | undefined, reversed: boolean): number | null {
  return !reversed && gain !== undefined && Number.isFinite(gain) && gain > 0 ? gain : null;
}

function summarizeClimb(gains: (number | null)[], hasConnector: boolean): ClimbSummary {
  const known = gains.filter((gain): gain is number => gain !== null);
  return {
    elevationGainFt: known.length ? Math.round(known.reduce((sum, gain) => sum + gain, 0)) : null,
    climbIncomplete: hasConnector || known.length !== gains.length,
  };
}

export function sharedTripClimb(snapshot: SharedTripSnapshot): ClimbSummary {
  return summarizeClimb(
    snapshot.days.flatMap(day => day.rides.map(ride => knownRideGainFt(ride.elevationGainFt, ride.reversed))),
    snapshot.days.some(day => day.connectors.some(conn => conn.distanceKm > 0)),
  );
}

export function computeDayTotals(
  day: TripDay,
  routesById: Map<string, RouteItem>,
  tankRangeKm: number,
  reserveBufferKm: number,
): DayTotals {
  let rideDistanceKm = 0;
  let rideDurationMinutes = 0;
  const gains: (number | null)[] = [];
  let connectorDistanceKm = 0;
  let connectorDurationMinutes = 0;
  let unavailableRideCount = 0;

  for (let i = 0; i < day.rides.length; i += 1) {
    const entry = day.rides[i];
    const route = routesById.get(entry.routeId);
    if (!route) {
      gains.push(null);
      unavailableRideCount += 1;
      continue;
    }
    rideDistanceKm += Math.max(0, route.distanceKm);
    rideDurationMinutes += Math.max(0, route.durationMinutes);
    gains.push(knownRideGainFt(route.elevationGainFt, entry.reversed));

    if (i < day.rides.length - 1) {
      const conn = resolveConnectorForPair(day, entry, day.rides[i + 1], routesById);
      if (conn) {
        connectorDistanceKm += conn.distanceKm;
        connectorDurationMinutes += conn.durationMinutes;
      }
    }
  }

  const gaps = computeFuelGapsForDay(day, routesById, tankRangeKm, reserveBufferKm);

  return {
    rideCount: day.rides.length,
    unavailableRideCount,
    rideDistanceKm: Number(rideDistanceKm.toFixed(1)),
    connectorDistanceKm: Number(connectorDistanceKm.toFixed(1)),
    totalDistanceKm: Number((rideDistanceKm + connectorDistanceKm).toFixed(1)),
    rideDurationMinutes: Math.round(rideDurationMinutes),
    connectorDurationMinutes: Math.round(connectorDurationMinutes),
    totalDurationMinutes: Math.round(rideDurationMinutes + connectorDurationMinutes),
    ...summarizeClimb(gains, connectorDistanceKm > 0),
    fuelGapCount: gaps.length,
    criticalFuelGapCount: gaps.filter((g) => g.severity === 'critical').length,
  };
}

export function computeTripTotals(trip: TripItinerary, routesById: Map<string, RouteItem>): TripTotals {
  const initial: TripTotals = {
    dayCount: trip.days.length,
    rideCount: 0,
    unavailableRideCount: 0,
    rideDistanceKm: 0,
    connectorDistanceKm: 0,
    totalDistanceKm: 0,
    rideDurationMinutes: 0,
    connectorDurationMinutes: 0,
    totalDurationMinutes: 0,
    elevationGainFt: null,
    climbIncomplete: false,
    fuelGapCount: 0,
    criticalFuelGapCount: 0,
  };
  for (const day of trip.days) {
    const t = computeDayTotals(day, routesById, trip.tankRangeKm, trip.reserveBufferKm);
    initial.rideCount += t.rideCount;
    initial.unavailableRideCount += t.unavailableRideCount;
    initial.rideDistanceKm += t.rideDistanceKm;
    initial.connectorDistanceKm += t.connectorDistanceKm;
    initial.totalDistanceKm += t.totalDistanceKm;
    initial.rideDurationMinutes += t.rideDurationMinutes;
    initial.connectorDurationMinutes += t.connectorDurationMinutes;
    initial.totalDurationMinutes += t.totalDurationMinutes;
    if (t.elevationGainFt !== null) {
      initial.elevationGainFt = (initial.elevationGainFt ?? 0) + t.elevationGainFt;
    }
    initial.climbIncomplete ||= t.climbIncomplete;
    initial.fuelGapCount += t.fuelGapCount;
    initial.criticalFuelGapCount += t.criticalFuelGapCount;
  }
  initial.rideDistanceKm = Number(initial.rideDistanceKm.toFixed(1));
  initial.connectorDistanceKm = Number(initial.connectorDistanceKm.toFixed(1));
  initial.totalDistanceKm = Number(initial.totalDistanceKm.toFixed(1));
  return initial;
}

/**
 * Builds a portable, recipient-safe snapshot for revocable share links.
 * Strictly EXCLUDES all private notes (trip, day, ride, stop) unless
 * `includePrivateNotes` is explicitly set to `true`.
 */
export function buildSharedTripSnapshot(
  trip: TripItinerary,
  routesById: Map<string, RouteItem>,
  options?: {
    includePrivateNotes?: boolean;
    now?: string;
    provenanceByRouteId?: ReadonlyMap<string, RouteProvenanceMeta>;
  },
): SharedTripSnapshot {
  if (hasBlockedReversal(trip, routesById, options?.provenanceByRouteId)) {
    throw new Error(BLOCKED_REVERSAL_MESSAGE);
  }
  const includePrivateNotes = options?.includePrivateNotes === true;

  const days: SharedTripDay[] = trip.days.map((day) => {
    const rides: SharedTripRide[] = day.rides.map((entry) => {
      const route = routesById.get(entry.routeId);
      const provenanceDir = options?.provenanceByRouteId?.get(entry.routeId)?.direction ?? undefined;
      const direction =
        route?.direction === 'one_way' || provenanceDir === 'one_way'
          ? 'one_way'
          : (route?.direction ?? provenanceDir);
      const ride: SharedTripRide = {
        id: entry.id,
        routeId: entry.routeId,
        title: route?.title ?? 'Unavailable route',
        stageNumber: route?.stageNumber ?? '--',
        region: route?.region ?? '',
        surface: route?.surface ?? 'unknown',
        difficulty: route?.difficulty ?? 'Unknown',
        distanceKm: route?.distanceKm ?? 0,
        durationMinutes: route?.durationMinutes ?? 0,
        elevationGainFt: knownRideGainFt(route?.elevationGainFt, entry.reversed) ?? 0,
        reversed: entry.reversed,
        legalReversalWarning: entry.reversed
          ? entry.legalReversalWarning || getLegalReversalGuidance(route)
          : '',
        ...(direction ? { direction } : {}),
        waypoints: route ? getEffectiveRidePoints(route, entry.reversed) : [],
      };
      if (includePrivateNotes && entry.privateNote.trim()) {
        ride.privateNote = entry.privateNote;
      }
      return ride;
    });

    const resolvedConnectors: TripConnector[] = [];
    for (let i = 0; i < day.rides.length - 1; i += 1) {
      const conn = resolveConnectorForPair(day, day.rides[i], day.rides[i + 1], routesById);
      if (conn) resolvedConnectors.push(conn);
    }

    const stops: SharedTripStop[] = day.stops.map((stop) => {
      const beforeRideEntryId = validFuelPlacement(stop, day.rides);
      const cleanStop: SharedTripStop = {
        id: stop.id,
        kind: stop.kind,
        ...(beforeRideEntryId ? { beforeRideEntryId } : {}),
        label: stop.label,
        locationLabel: stop.locationLabel,
        coords: stop.coords,
        timeLabel: stop.timeLabel,
      };
      if (includePrivateNotes && stop.privateNote.trim()) {
        cleanStop.privateNote = stop.privateNote;
      }
      return cleanStop;
    });

    const sharedDay: SharedTripDay = {
      id: day.id,
      dayNumber: day.dayNumber,
      title: day.title,
      dateLabel: day.dateLabel,
      rides,
      connectors: resolvedConnectors,
      stops,
    };
    if (includePrivateNotes && day.privateNote.trim()) {
      sharedDay.privateNote = day.privateNote;
    }
    return sharedDay;
  });

  const snapshot: SharedTripSnapshot = {
    version: 1,
    tripName: trip.name,
    tankRangeKm: trip.tankRangeKm,
    reserveBufferKm: trip.reserveBufferKm,
    includePrivateNotes,
    createdAt: options?.now ?? new Date().toISOString(),
    days,
  };
  if (includePrivateNotes && trip.privateNote.trim()) {
    snapshot.privateNote = trip.privateNote;
  }
  return snapshot;
}

/**
 * Defensive recipient-side scrubber ensuring no privateNote keys survive
 * when includePrivateNotes is false.
 */
export function sanitizeSnapshotForRecipient(snapshot: SharedTripSnapshot): SharedTripSnapshot {
  function sharedFields<T extends { privateNote?: string }>(item: T) {
    const { privateNote: _note, ...rest } = item;
    return snapshot.includePrivateNotes ? item : rest;
  }
  return {
    ...sharedFields(snapshot),
    days: snapshot.days.map(day => ({
      ...sharedFields(day),
      rides: day.rides.map(sharedFields),
      stops: day.stops.map(stop => {
        const { beforeRideEntryId: _placement, ...rest } = sharedFields(stop);
        const beforeRideEntryId = validFuelPlacement(stop, day.rides);
        return beforeRideEntryId ? { ...rest, beforeRideEntryId } : rest;
      }),
    })),
  };
}

/**
 * Generates an opaque 192-bit URL-safe share token.
 * Raw tokens are returned to the owner UI for link/QR generation and NEVER stored raw in Postgres.
 */
export function generateShareToken(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function buildTripShareUrl(origin: string, token: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/my-list?trip=${encodeURIComponent(token.trim())}`;
}

export function extractShareTokenFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const token = params.get('trip')?.trim() ?? '';
    return token.length >= 24 && token.length <= 128 ? token : null;
  } catch {
    return null;
  }
}

function plannedRefuelNote(stops: readonly SharedTripStop[], entryId: string): string {
  const labels = stops
    .filter(stop => stop.kind === 'fuel' && stop.beforeRideEntryId === entryId)
    .map(stop => stop.label);
  return labels.length ? `Planned refuel at ride start (unconfirmed): ${labels.join(', ')}.` : '';
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeTripFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'rocketmoto-trip'}.gpx`;
}

/**
 * Generates a GPX 1.1 multi-day itinerary document.
 * Prefers validated preserved GPX over cached road geometry over labeled sparse estimates,
 * respects legal reversal ordering for every ride track, never connects across missing legs,
 * and EXCLUDES private notes by default.
 */
export function buildTripGpxXml(
  trip: TripItinerary,
  routesById: Map<string, RouteItem>,
  options?: {
    includePrivateNotes?: boolean;
    provenanceByRouteId?: ReadonlyMap<string, RouteProvenanceMeta>;
    reverseRoadsByRouteId?: ReadonlyMap<string, ReverseRoad>;
    strict?: boolean;
  },
): string {
  if (hasBlockedReversal(trip, routesById, options?.provenanceByRouteId)) {
    throw new Error(BLOCKED_REVERSAL_MESSAGE);
  }
  const includePrivateNotes = options?.includePrivateNotes === true;
  const provenanceByRouteId = options?.provenanceByRouteId;
  const reverseRoadsByRouteId = options?.reverseRoadsByRouteId;
  const strict = options?.strict === true;
  const safeName = escapeXml(trip.name || 'RocketMoto Trip');
  const descParts = [
    `${trip.days.length}-day motorcycle itinerary from RocketMoto.`,
    includePrivateNotes && trip.privateNote.trim() ? trip.privateNote.trim() : '',
  ].filter(Boolean);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="RocketMoto Trip Planner" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${safeName}</name>`,
    `    <desc>${escapeXml(descParts.join(' '))}</desc>`,
    '  </metadata>',
  ];

  for (const day of trip.days) {
    for (const stop of day.stops) {
      if (!stop.coords) continue;
      const wptDescParts = [
        `Day ${day.dayNumber} · ${stop.kind}`,
        stop.locationLabel,
        stop.timeLabel,
        includePrivateNotes && stop.privateNote.trim() ? stop.privateNote.trim() : '',
      ].filter(Boolean);
      lines.push(
        `  <wpt lat="${stop.coords.lat.toFixed(6)}" lon="${stop.coords.lng.toFixed(6)}">`,
      );
      lines.push(`    <name>${escapeXml(stop.label)}</name>`);
      lines.push(`    <desc>${escapeXml(wptDescParts.join(' — '))}</desc>`);
      lines.push(`    <type>${escapeXml(stop.kind)}</type>`);
      lines.push('  </wpt>');
    }
  }

  for (const day of trip.days) {
    for (let i = 0; i < day.rides.length; i += 1) {
      const entry = day.rides[i];
      const route = routesById.get(entry.routeId);
      if (!route) {
        if (strict) {
          throw new Error(`Missing route "${entry.routeId}" on Day ${day.dayNumber}, ride ${i + 1}.`);
        }
        continue;
      }
      const provenance = provenanceByRouteId?.get(entry.routeId);
      const track = getEffectiveTripTrack(
        route,
        entry.reversed,
        provenance,
        reverseRoadsByRouteId?.get(entry.routeId),
      );
      const pts = track.points;
      const hasValidPts = pts.length >= 2 && pts.every((pt) => isValidCoord(pt));
      if (!hasValidPts) {
        if (strict) {
          throw new Error(`Invalid or incomplete track geometry for route "${route.title}" on Day ${day.dayNumber}, ride ${i + 1}.`);
        }
        if (pts.length === 0 || !pts.every((pt) => isValidCoord(pt))) continue;
      }

      const trackTitle = `Day ${day.dayNumber}: ${route.title}${entry.reversed ? ' (Reversed)' : ''}${track.isEstimate ? ' (Waypoint estimate)' : ''}`;
      const isOneWay =
        route.direction === 'one_way' ||
        provenance?.direction === 'one_way';
      const oneWayNote =
        !entry.reversed &&
        isOneWay &&
        !track.trackWarning?.includes(ONE_WAY_ROUTE_WARNING) &&
        !(includePrivateNotes && entry.privateNote.includes(ONE_WAY_ROUTE_WARNING))
          ? ONE_WAY_ROUTE_WARNING
          : '';
      const guidance = reviewedRoadGuidance(route);
      const guidanceNote =
        guidance &&
        !track.trackWarning?.includes(guidance.text) &&
        !(includePrivateNotes && entry.privateNote.includes(guidance.text))
          ? guidance.text
          : '';
      const technicalGpx = formatTechnicalSectionsForGpx(provenance);
      const technicalNote =
        technicalGpx &&
        !track.trackWarning?.includes(technicalGpx) &&
        !guidanceNote.includes(technicalGpx) &&
        !(includePrivateNotes && entry.privateNote.includes(technicalGpx))
          ? technicalGpx
          : '';
      const reverseRoadNote =
        entry.reversed &&
        track.usedReviewedReverseRoad &&
        !track.trackWarning?.includes(REVIEWED_REVERSE_ROAD_CAUTION) &&
        !(includePrivateNotes && entry.privateNote.includes(REVIEWED_REVERSE_ROAD_CAUTION))
          ? REVIEWED_REVERSE_ROAD_CAUTION
          : '';
      const trkDescParts = [
        track.trackWarning,
        oneWayNote,
        guidanceNote,
        technicalNote,
        track.source === 'preserved_gpx' ? 'Preserved original GPX track.' : '',
        track.isEstimate ? SPARSE_TRACK_ESTIMATE_NOTE : '',
        track.isUnverifiedTrail ? UNVERIFIED_TRAIL_NOTE : '',
        plannedRefuelNote(day.stops, entry.id),
        entry.reversed ? entry.legalReversalWarning || getLegalReversalGuidance(route) : '',
        reverseRoadNote,
        includePrivateNotes && entry.privateNote.trim() ? entry.privateNote.trim() : '',
      ].filter(Boolean);

      lines.push('  <trk>');
      lines.push(`    <name>${escapeXml(trackTitle)}</name>`);
      if (trkDescParts.length > 0) {
        lines.push(`    <desc>${escapeXml(trkDescParts.join(' '))}</desc>`);
      }
      lines.push('    <trkseg>');
      for (const pt of pts) {
        lines.push(`      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lng.toFixed(6)}" />`);
      }
      lines.push('    </trkseg>');
      lines.push('  </trk>');

      if (i < day.rides.length - 1) {
        const nextEntry = day.rides[i + 1];
        const nextRoute = routesById.get(nextEntry.routeId);
        if (nextRoute && hasValidPts) {
          const nextPts = getEffectiveTripTrack(
            nextRoute,
            nextEntry.reversed,
            provenanceByRouteId?.get(nextEntry.routeId),
            reverseRoadsByRouteId?.get(nextEntry.routeId),
          ).points;
          const nextValid = nextPts.length >= 2 && nextPts.every((pt) => isValidCoord(pt));
          const fromEnd = pts[pts.length - 1];
          const toStart = nextPts[0];
          const conn = resolveConnectorForPair(day, entry, nextEntry, routesById);
          if (nextValid && isValidCoord(fromEnd) && isValidCoord(toStart) && conn && conn.distanceKm > 0) {
            lines.push('  <rte>');
            lines.push(`    <name>${escapeXml(`Day ${day.dayNumber} connector: ${conn.label}`)}</name>`);
            lines.push(
              `    <rtept lat="${fromEnd.lat.toFixed(6)}" lon="${fromEnd.lng.toFixed(6)}"><name>Connector start</name></rtept>`,
            );
            lines.push(
              `    <rtept lat="${toStart.lat.toFixed(6)}" lon="${toStart.lng.toFixed(6)}"><name>Connector end</name></rtept>`,
            );
            lines.push('  </rte>');
          }
        }
      }
    }
  }

  lines.push('</gpx>');
  return lines.join('\n');
}

export function hasReversedOneWaySnapshot(snapshot: SharedTripSnapshot): boolean {
  return snapshot.days.some(day => day.rides.some(ride => ride.reversed && ride.direction === 'one_way'));
}

export function buildGpxFromSharedSnapshot(snapshot: SharedTripSnapshot): string {
  const safe = sanitizeSnapshotForRecipient(snapshot);
  if (hasReversedOneWaySnapshot(safe)) throw new Error(BLOCKED_REVERSAL_MESSAGE);
  const safeName = escapeXml(safe.tripName || 'RocketMoto Shared Trip');
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="RocketMoto Trip Planner" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${safeName}</name>`,
    `    <desc>${escapeXml(`${safe.days.length}-day shared motorcycle itinerary.`)}</desc>`,
    '  </metadata>',
  ];

  for (const day of safe.days) {
    for (const stop of day.stops) {
      if (!stop.coords) continue;
      const wptDescParts = [
        `Day ${day.dayNumber} · ${stop.kind}`,
        stop.locationLabel,
        stop.timeLabel,
        safe.includePrivateNotes && stop.privateNote ? stop.privateNote : '',
      ].filter(Boolean);
      lines.push(
        `  <wpt lat="${stop.coords.lat.toFixed(6)}" lon="${stop.coords.lng.toFixed(6)}">`,
      );
      lines.push(`    <name>${escapeXml(stop.label)}</name>`);
      lines.push(`    <desc>${escapeXml(wptDescParts.join(' — '))}</desc>`);
      lines.push(`    <type>${escapeXml(stop.kind)}</type>`);
      lines.push('  </wpt>');
    }
  }

  for (const day of safe.days) {
    for (let i = 0; i < day.rides.length; i += 1) {
      const ride = day.rides[i];
      if (ride.waypoints.length === 0) continue;
      const trackTitle = `Day ${day.dayNumber}: ${ride.title}${ride.reversed ? ' (Reversed)' : ''} (Waypoint estimate)`;
      const oneWayNote = !ride.reversed && ride.direction === 'one_way' ? ONE_WAY_ROUTE_WARNING : '';
      const guidanceNote = reviewedRoadGuidance({
        id: ride.routeId,
        title: ride.title,
        waypoints: ride.waypoints,
      })?.text;
      lines.push('  <trk>');
      lines.push(`    <name>${escapeXml(trackTitle)}</name>`);
      const description = [oneWayNote, guidanceNote, SHARED_SPARSE_TRACK_ESTIMATE_NOTE, plannedRefuelNote(day.stops, ride.id)]
        .filter(Boolean).join(' ');
      lines.push(`    <desc>${escapeXml(description)}</desc>`);
      lines.push('    <trkseg>');
      for (const pt of ride.waypoints) {
        lines.push(`      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lng.toFixed(6)}" />`);
      }
      lines.push('    </trkseg>');
      lines.push('  </trk>');
    }
  }

  lines.push('</gpx>');
  return lines.join('\n');
}
