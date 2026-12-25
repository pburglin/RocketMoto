import { formatDistance, haversineKm } from './geo.ts';
import { assessTrackAlignment, TRACK_ALIGNMENT_METERS } from './trackAlignment.ts';
import { assessRouteConfidence } from './routeConfidence.ts';
import { parseRoadCacheRow } from './polyline.ts';
import { fetchRoadRoute } from './routing.ts';
import { reviewedRoadGuidance } from './roadGuidance.ts';
import { buildGpxTrackXml, isTrailRoute, ONE_WAY_ROUTE_WARNING } from './trailFidelity.ts';
import type { DistanceUnit, LatLng, RouteItem } from '../types.ts';

export interface ActiveBikeLike {
  name: string;
  rangeKm: number;
  terrain: readonly string[];
  skill: string;
}

export type TerrainPreference = 'any' | 'paved' | 'mixed' | 'gravel';
export type RoadPreference = 'any' | 'scenic' | 'curves' | 'backcountry' | 'touring';
export type PathStatus = 'verified_track' | 'saved_road' | 'approximate_corridor';
export type ConnectorStatus = 'not_needed' | 'routed' | 'estimated';
export type RoutingStatus = 'not_run' | 'not_needed' | 'routed' | 'partial' | 'unavailable';

export interface ConnectorLeg {
  status: ConnectorStatus;
  distanceKm: number;
  durationMinutes: number;
  geometry: LatLng[];
  provider: 'OSRM' | 'straight_line_estimate' | 'none';
  error?: string;
}

export interface PlannedGpxReadiness {
  ready: boolean;
  reasons: string[];
}

export type ReadyGpxResult =
  | { ok: true; gpxXml: string; filenameHint: string }
  | { ok: false; reasons: string[] };

export interface PlanRoutingOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
  maxRoutedCandidates?: number;
  nowIso?: string;
}

export interface RidePlanRequest {
  origin: LatLng;
  originLabel?: string;
  timeBudgetMinutes: number;
  activeBike: ActiveBikeLike | null;
  terrainPreference: TerrainPreference;
  roadPreference: RoadPreference;
  existingRoutes: readonly RouteItem[];
  excludeRouteIds?: readonly string[];
  variantOffset?: number;
  maxResults?: number;
  distanceUnit?: DistanceUnit;
}

export interface PlannedRideLoop {
  id: string;
  routeId: string;
  title: string;
  region: string;
  surface: RouteItem['surface'];
  difficulty: RouteItem['difficulty'];
  direction?: RouteItem['direction'];
  tags: RouteItem['tags'];
  origin: LatLng;
  originLabel: string;
  startPoint: LatLng;
  endPoint: LatLng;
  isClosedLoop: boolean;
  returnMode: 'closed_loop' | 'connector_loop';
  outboundKm: number;
  routeDistanceKm: number;
  returnKm: number;
  totalDistanceKm: number;
  outboundMinutes: number;
  routeDurationMinutes: number;
  returnMinutes: number;
  totalMinutes: number;
  pathStatus: PathStatus;
  reusesVerifiedPath: boolean;
  connectorsVerified: boolean;
  outboundConnectorStatus: ConnectorStatus;
  returnConnectorStatus: ConnectorStatus;
  connectorProvider: 'OSRM' | 'straight_line_estimate' | 'none' | 'mixed';
  outboundGeometry: LatLng[];
  returnGeometry: LatLng[];
  routeTrack: LatLng[];
  gpxReady: boolean;
  gpxBlockedReasons: string[];
  compatibilityNotes: string[];
  warnings: string[];
  rangeStatus: 'no_bike' | 'ok' | 'refuel_needed';
  bikeName?: string;
  safeRangeKm?: number;
  score: number;
  waypoints: LatLng[];
  generatedAt: string;
}

export interface RidePlanResult {
  plans: PlannedRideLoop[];
  eligibleCount: number;
  exhaustedVariations: boolean;
  noMatchReason: string | null;
  closestOption: {
    title: string;
    totalMinutes: number;
    totalDistanceKm: number;
    reason: string;
  } | null;
  routingStatus: RoutingStatus;
  routingMessage: string | null;
  routedAt: string | null;
  aborted?: boolean;
}

export interface SavedRidePlan {
  id: string;
  routeId: string;
  title: string;
  region: string;
  originLabel: string;
  totalDistanceKm: number;
  totalMinutes: number;
  outboundKm: number;
  returnKm: number;
  pathStatus: PathStatus;
  connectorsVerified?: boolean;
  outboundConnectorStatus?: ConnectorStatus;
  returnConnectorStatus?: ConnectorStatus;
  gpxReady?: boolean;
  surface: RouteItem['surface'];
  difficulty: RouteItem['difficulty'];
  direction?: RouteItem['direction'];
  rangeStatus: PlannedRideLoop['rangeStatus'];
  savedAt: string;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

const ROAD_WINDING_FACTOR = 1.22;
const CONNECTOR_AVG_KMH = 65;
const CLOSED_LOOP_THRESHOLD_KM = 5;
const CONNECTOR_NOT_NEEDED_KM = 0.2;
const LEG_CONTINUITY_MAX_KM = 0.5;
const TRACK_ENDPOINT_MAX_KM = TRACK_ALIGNMENT_METERS / 1000;
const BIKE_SAFE_RANGE_FACTOR = 0.85;
const DEFAULT_MAX_ROUTED_CANDIDATES = 6;
const SAVED_PLANS_STORAGE_KEY_PREFIX = 'rocketmoto-saved-ride-plans-v1';
const MAX_SAVED_PLANS = 20;

const SKILL_LEVEL_RANK: Record<string, number> = {
  beginner: 1,
  novice: 1,
  casual: 1,
  intermediate: 2,
  moderate: 2,
  advanced: 3,
  expert: 3,
  pro: 3,
};

const DIFFICULTY_RANK: Record<RouteItem['difficulty'], number> = {
  Easy: 1,
  Moderate: 1,
  Unknown: 1,
  Technical: 2,
  Backcountry: 3,
};

function pointsWithinKm(
  a: LatLng | null | undefined,
  b: LatLng | null | undefined,
  maxKm: number,
): boolean {
  if (!isValidCoord(a) || !isValidCoord(b)) return false;
  const dist = haversineKm(a, b);
  return Number.isFinite(dist) && dist <= maxKm;
}

function hasOnlyValidCoords(points: readonly LatLng[]): boolean {
  for (const point of points) {
    if (!isValidCoord(point)) return false;
  }
  return points.length > 0;
}

function decodeValidRoadCacheTrack(
  route: Pick<RouteItem, 'roadCache' | 'waypoints' | 'startPoint' | 'endPoint'>,
): LatLng[] | null {
  const cache = route.roadCache;
  if (!cache || !Array.isArray(route.waypoints) || route.waypoints.length < 2 || !hasOnlyValidCoords(route.waypoints)) {
    return null;
  }
  const parsed = parseRoadCacheRow(
    {
      waypoints: cache.waypoints,
      polyline: cache.polyline,
      distance_km: cache.distanceKm,
      duration_minutes: cache.durationMinutes,
    },
    route.waypoints,
  );
  if (!parsed) return null;
  const decoded = parsed.geometry;
  if (
    !isValidCoord(route.startPoint) ||
    !isValidCoord(route.endPoint) ||
    !pointsWithinKm(decoded[0], route.startPoint, TRACK_ENDPOINT_MAX_KM) ||
    !pointsWithinKm(decoded[decoded.length - 1], route.endPoint, TRACK_ENDPOINT_MAX_KM) ||
    !assessTrackAlignment(route.waypoints, decoded).aligned
  ) {
    return null;
  }
  return decoded;
}

type PathClassificationRoute = Pick<
  RouteItem,
  'surface' | 'tags' | 'difficulty' | 'trailVerified' | 'verifiedAt' | 'importedFromGpx' | 'waypoints'
> &
  Partial<Pick<RouteItem, 'createdAt' | 'updatedAt'>>;

export function resolvePathStatus(
  route: PathClassificationRoute & Pick<RouteItem, 'roadCache' | 'startPoint' | 'endPoint'>,
): PathStatus {
  return classifyPath(route, decodeValidRoadCacheTrack(route));
}

function classifyPath(
  route: PathClassificationRoute,
  savedTrack: LatLng[] | null,
): PathStatus {
  if (isTrailRoute(route)) {
    // Never infer trail verification from a flag or cached path alone.
    // Require a matched track and valid verifiedAt date via assessRouteConfidence,
    // and treat GPX-imported routes conservatively when preserved points are unavailable.
    if (!savedTrack || route.importedFromGpx === true) {
      return 'approximate_corridor';
    }
    const assessment = assessRouteConfidence(
      {
        surface: route.surface,
        tags: route.tags,
        difficulty: route.difficulty,
        trailVerified: route.trailVerified,
        waypoints: route.waypoints,
        createdAt: route.createdAt ?? '',
        updatedAt: route.updatedAt,
      },
      savedTrack,
      { verifiedAt: route.verifiedAt },
    );
    return assessment.isExplicitlyVerified && Boolean(assessment.verifiedAt)
      ? 'verified_track'
      : 'approximate_corridor';
  }
  return savedTrack ? 'saved_road' : 'approximate_corridor';
}

function fallbackTrack(route: Pick<RouteItem, 'waypoints' | 'startPoint' | 'endPoint'>): LatLng[] {
  if (route.waypoints.length >= 2) {
    return route.waypoints.map((p) => ({ lat: p.lat, lng: p.lng }));
  }
  return [
    { lat: route.startPoint.lat, lng: route.startPoint.lng },
    { lat: route.endPoint.lat, lng: route.endPoint.lng },
  ];
}

function estimateConnector(from: LatLng, to: LatLng, error?: string): ConnectorLeg {
  const airKm = haversineKm(from, to);
  if (!Number.isFinite(airKm) || airKm < CONNECTOR_NOT_NEEDED_KM) {
    return {
      status: 'not_needed',
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [{ lat: from.lat, lng: from.lng }],
      provider: 'none',
    };
  }
  const roadKm = Math.round(airKm * ROAD_WINDING_FACTOR * 10) / 10;
  const minutes = Math.max(2, Math.round((roadKm / CONNECTOR_AVG_KMH) * 60));
  return {
    status: 'estimated',
    distanceKm: roadKm,
    durationMinutes: minutes,
    geometry: [
      { lat: from.lat, lng: from.lng },
      { lat: to.lat, lng: to.lng },
    ],
    provider: 'straight_line_estimate',
    ...(error ? { error } : {}),
  };
}

function resolveConnectorProvider(
  outbound: ConnectorStatus,
  back: ConnectorStatus,
): PlannedRideLoop['connectorProvider'] {
  const hasRouted = outbound === 'routed' || back === 'routed';
  const hasEst = outbound === 'estimated' || back === 'estimated';
  if (hasRouted && hasEst) return 'mixed';
  if (hasRouted) return 'OSRM';
  if (hasEst) return 'straight_line_estimate';
  return 'none';
}

export function checkPlannedLoopGpxReadiness(
  plan: Pick<
    PlannedRideLoop,
    | 'surface'
    | 'tags'
    | 'difficulty'
    | 'pathStatus'
    | 'outboundConnectorStatus'
    | 'returnConnectorStatus'
    | 'outboundGeometry'
    | 'returnGeometry'
    | 'routeTrack'
    | 'waypoints'
  > & Partial<Pick<PlannedRideLoop, 'origin' | 'startPoint' | 'endPoint' | 'isClosedLoop' | 'returnMode'>>,
  distanceUnit: DistanceUnit = 'km',
): PlannedGpxReadiness {
  const unit: DistanceUnit = distanceUnit === 'mi' ? 'mi' : 'km';
  const reasons: string[] = [];

  if (isTrailRoute(plan)) {
    if (plan.pathStatus !== 'verified_track') {
      reasons.push('Trail route is not verified — unverified trails are rejected from ready GPX.');
    }
  } else if (plan.pathStatus !== 'saved_road') {
    reasons.push('Route lacks saved road geometry (approximate corridor only) — rejected from ready GPX.');
  }

  const hasValidTrack =
    Array.isArray(plan.routeTrack) &&
    plan.routeTrack.length >= 2 &&
    hasOnlyValidCoords(plan.routeTrack);
  if (!hasValidTrack) {
    reasons.push('Route track geometry is missing or contains invalid coordinates.');
  } else if (plan.pathStatus !== 'approximate_corridor' && !assessTrackAlignment(plan.waypoints, plan.routeTrack).aligned) {
    const alignLabel = unit === 'mi'
      ? `${Math.round(TRACK_ALIGNMENT_METERS / 0.3048)} ft`
      : `${TRACK_ALIGNMENT_METERS} m`;
    reasons.push(`Route track must pass within ${alignLabel} of each shaping waypoint in order before ready GPX export.`);
  }

  const hasOrigin = isValidCoord(plan.origin);
  const hasStart = isValidCoord(plan.startPoint);
  const hasEnd = isValidCoord(plan.endPoint);
  if (!hasOrigin || !hasStart || !hasEnd) {
    reasons.push('Loop origin, route start, or route end coordinates are missing or invalid.');
  } else if (hasValidTrack) {
    const trackStart = plan.routeTrack[0];
    const trackEnd = plan.routeTrack[plan.routeTrack.length - 1];
    if (!pointsWithinKm(trackStart, plan.startPoint, TRACK_ENDPOINT_MAX_KM)) {
      reasons.push('Route track does not start at the route start point — discontinuous path rejected from ready GPX.');
    }
    if (!pointsWithinKm(trackEnd, plan.endPoint, TRACK_ENDPOINT_MAX_KM)) {
      reasons.push('Route track does not end at the route end point — discontinuous path rejected from ready GPX.');
    }
  }

  if (plan.outboundConnectorStatus === 'estimated') {
    reasons.push('Outbound connector is a straight-line estimate — road routing is required for ready GPX.');
  } else if (plan.outboundConnectorStatus === 'routed') {
    if (
      !Array.isArray(plan.outboundGeometry) ||
      plan.outboundGeometry.length < 2 ||
      !hasOnlyValidCoords(plan.outboundGeometry)
    ) {
      reasons.push('Outbound road connector geometry is missing or contains invalid coordinates.');
    } else if (hasOrigin && hasStart && hasValidTrack) {
      const outStart = plan.outboundGeometry[0];
      const outEnd = plan.outboundGeometry[plan.outboundGeometry.length - 1];
      if (!pointsWithinKm(outStart, plan.origin, LEG_CONTINUITY_MAX_KM)) {
        reasons.push('Outbound connector does not start at the loop origin — discontinuous leg rejected from ready GPX.');
      }
      if (
        !pointsWithinKm(outEnd, plan.startPoint, LEG_CONTINUITY_MAX_KM) ||
        !pointsWithinKm(outEnd, plan.routeTrack[0], LEG_CONTINUITY_MAX_KM)
      ) {
        reasons.push('Outbound connector does not join the start of the route track — discontinuous leg rejected from ready GPX.');
      }
    }
  } else if (plan.outboundConnectorStatus === 'not_needed') {
    if (hasOrigin && hasStart && hasValidTrack) {
      if (
        !pointsWithinKm(plan.origin, plan.startPoint, LEG_CONTINUITY_MAX_KM) ||
        !pointsWithinKm(plan.origin, plan.routeTrack[0], LEG_CONTINUITY_MAX_KM)
      ) {
        reasons.push('Outbound connector is marked not needed, but the origin does not meet the start of the route track.');
      }
    }
  } else {
    reasons.push('Outbound connector status is invalid.');
  }

  if (plan.returnConnectorStatus === 'estimated') {
    reasons.push('Return connector is a straight-line estimate — road routing is required for ready GPX.');
  } else if (plan.returnConnectorStatus === 'routed') {
    if (
      !Array.isArray(plan.returnGeometry) ||
      plan.returnGeometry.length < 2 ||
      !hasOnlyValidCoords(plan.returnGeometry)
    ) {
      reasons.push('Return road connector geometry is missing or contains invalid coordinates.');
    } else if (hasOrigin && hasEnd && hasValidTrack) {
      const retStart = plan.returnGeometry[0];
      const retEnd = plan.returnGeometry[plan.returnGeometry.length - 1];
      if (
        !pointsWithinKm(retStart, plan.endPoint, LEG_CONTINUITY_MAX_KM) ||
        !pointsWithinKm(retStart, plan.routeTrack[plan.routeTrack.length - 1], LEG_CONTINUITY_MAX_KM)
      ) {
        reasons.push('Return connector does not start at the end of the route track — discontinuous leg rejected from ready GPX.');
      }
      if (!pointsWithinKm(retEnd, plan.origin, LEG_CONTINUITY_MAX_KM)) {
        reasons.push('Return connector does not return to the loop origin — discontinuous leg rejected from ready GPX.');
      }
    }
  } else if (plan.returnConnectorStatus === 'not_needed') {
    if (hasOrigin && hasEnd && hasValidTrack) {
      if (
        !pointsWithinKm(plan.endPoint, plan.origin, LEG_CONTINUITY_MAX_KM) ||
        !pointsWithinKm(plan.routeTrack[plan.routeTrack.length - 1], plan.origin, LEG_CONTINUITY_MAX_KM)
      ) {
        reasons.push('Return connector is marked not needed, but the end of the route track does not meet the origin.');
      }
    }
  } else {
    reasons.push('Return connector status is invalid.');
  }

  return {
    ready: reasons.length === 0,
    reasons,
  };
}

function appendDeduplicatedPoints(target: LatLng[], points: readonly LatLng[]): void {
  for (const pt of points) {
    const prev = target[target.length - 1];
    if (prev && Math.abs(prev.lat - pt.lat) < 1e-6 && Math.abs(prev.lng - pt.lng) < 1e-6) {
      continue;
    }
    target.push({ lat: pt.lat, lng: pt.lng });
  }
}

function assembleLoopTrack(plan: PlannedRideLoop): LatLng[] {
  const track: LatLng[] = [];

  if (plan.outboundConnectorStatus === 'routed' && plan.outboundGeometry.length >= 2) {
    appendDeduplicatedPoints(track, plan.outboundGeometry);
  } else if (plan.outboundConnectorStatus === 'estimated') {
    appendDeduplicatedPoints(track, [plan.origin, plan.startPoint]);
  }

  const baseTrack = plan.routeTrack.length >= 2 ? plan.routeTrack : plan.waypoints;
  appendDeduplicatedPoints(track, baseTrack);

  if (plan.returnConnectorStatus === 'routed' && plan.returnGeometry.length >= 2) {
    appendDeduplicatedPoints(track, plan.returnGeometry);
  } else if (plan.returnConnectorStatus === 'estimated') {
    appendDeduplicatedPoints(track, [plan.endPoint, plan.origin]);
  }

  return track;
}

function bikeSupportsSurface(bike: ActiveBikeLike, surface: RouteItem['surface']): boolean {
  const terrainTokens = bike.terrain.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  if (terrainTokens.length === 0) return true;

  const allowsDirt = terrainTokens.some((t) =>
    t.includes('dirt') || t.includes('gravel') || t.includes('trail') || t.includes('adv') || t.includes('dual') || t.includes('off'),
  );
  const allowsMixed = allowsDirt || terrainTokens.some((t) => t.includes('mixed') || t.includes('tour'));
  const allowsPaved = terrainTokens.some((t) =>
    t.includes('paved') || t.includes('street') || t.includes('road') || t.includes('sport') || t.includes('cruis') || t.includes('tour') || t.includes('adv') || t.includes('dual'),
  );

  if (surface === 'gravel') return allowsDirt;
  if (surface === 'mixed') return allowsMixed;
  if (surface === 'paved') return allowsPaved;
  return true;
}

function matchesTerrainPreference(route: RouteItem, pref: TerrainPreference): boolean {
  if (pref === 'any') return true;
  if (pref === 'paved') return route.surface === 'paved';
  if (pref === 'mixed') return route.surface === 'mixed' || route.surface === 'paved' && route.tags.includes('dirt');
  return route.surface === 'gravel' || (route.surface === 'mixed' && route.tags.includes('dirt'));
}

function matchesRoadPreference(route: RouteItem, pref: RoadPreference): boolean {
  if (pref === 'any') return true;
  if (pref === 'backcountry') {
    return route.difficulty === 'Backcountry' || route.tags.includes('dirt') || route.surface === 'gravel';
  }
  return route.tags.includes(pref);
}

function bearingSector(origin: LatLng, target: LatLng): number {
  const dLng = target.lng - origin.lng;
  const dLat = target.lat - origin.lat;
  const angleDeg = ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;
  return Math.floor(angleDeg / 60); // 6 compass sectors for loop diversity
}

function getBikeSkillRank(skill: string): number | null {
  const key = skill.trim().toLowerCase();
  if (!key) return null;
  for (const [token, rank] of Object.entries(SKILL_LEVEL_RANK)) {
    if (key.includes(token)) return rank;
  }
  return null;
}

function sanitizeLabel(label?: string): string {
  const trimmed = (label ?? '').trim();
  return trimmed.slice(0, 80) || 'Selected start';
}

function isValidCoord(pt: LatLng | null | undefined): pt is LatLng {
  return Boolean(
    pt &&
    typeof pt.lat === 'number' &&
    typeof pt.lng === 'number' &&
    Number.isFinite(pt.lat) &&
    Number.isFinite(pt.lng) &&
    pt.lat >= -90 &&
    pt.lat <= 90 &&
    pt.lng >= -180 &&
    pt.lng <= 180,
  );
}

interface ScoredCandidate {
  plan: PlannedRideLoop;
  sector: number;
  endKey: string;
}

interface ClosestRejected {
  title: string;
  totalMinutes: number;
  totalDistanceKm: number;
  reason: string;
  gapScore: number;
}

const BIKE_RANGE_NOTE_RE = /^Within .+ safe range \(.+ reserve-adjusted\)$/;
const BIKE_RANGE_WARNING_RE = /^Total loop \(.+\) exceeds 85% reserve range \(.+\) for .+ — plan fuel stop$/;
const ALIGNMENT_REASON_RE = /^Route track must pass within .+ of each shaping waypoint in order before ready GPX export\.$/;

function formatBikeRangeNote(bikeName: string, safeRangeKm: number, unit: DistanceUnit): string {
  return `Within ${bikeName} safe range (${formatDistance(safeRangeKm, unit, 0)} reserve-adjusted)`;
}

function formatBikeRangeWarning(
  totalDistanceKm: number,
  safeRangeKm: number,
  bikeName: string,
  unit: DistanceUnit,
): string {
  return `Total loop (${formatDistance(totalDistanceKm, unit, 1)}) exceeds 85% reserve range (${formatDistance(safeRangeKm, unit, 0)}) for ${bikeName} — plan fuel stop`;
}

export function reformatPlannedLoopForUnit(
  plan: PlannedRideLoop,
  distanceUnit: DistanceUnit = 'km',
): PlannedRideLoop {
  const unit: DistanceUnit = distanceUnit === 'mi' ? 'mi' : 'km';
  const gpxReadiness = checkPlannedLoopGpxReadiness(plan, unit);
  const freshAlignmentReason = gpxReadiness.reasons.find((r) => ALIGNMENT_REASON_RE.test(r)) ?? null;

  const compatibilityNotes = plan.compatibilityNotes.flatMap((note) => {
    if (BIKE_RANGE_NOTE_RE.test(note)) {
      if (plan.bikeName && typeof plan.safeRangeKm === 'number' && Number.isFinite(plan.safeRangeKm)) {
        return [formatBikeRangeNote(plan.bikeName, plan.safeRangeKm, unit)];
      }
      return [];
    }
    return [note];
  });

  const warnings = plan.warnings.flatMap((warning) => {
    if (BIKE_RANGE_WARNING_RE.test(warning)) {
      if (plan.bikeName && typeof plan.safeRangeKm === 'number' && Number.isFinite(plan.safeRangeKm)) {
        return [formatBikeRangeWarning(plan.totalDistanceKm, plan.safeRangeKm, plan.bikeName, unit)];
      }
      return [];
    }
    if (ALIGNMENT_REASON_RE.test(warning)) {
      return freshAlignmentReason ? [freshAlignmentReason] : [];
    }
    return [warning];
  });

  const guidanceText = reviewedRoadGuidance({
    id: plan.routeId,
    title: plan.title,
    waypoints: plan.waypoints,
  })?.text;
  if (guidanceText) warnings.push(guidanceText);

  return {
    ...plan,
    gpxReady: gpxReadiness.ready,
    gpxBlockedReasons: gpxReadiness.reasons,
    compatibilityNotes,
    warnings: [...new Set(warnings)],
  };
}

function buildScoredCandidate(params: {
  route: RouteItem;
  origin: LatLng;
  originLabel: string;
  safeBudget: number;
  activeBike: ActiveBikeLike | null;
  roadPreference: RoadPreference;
  bikeSkillRank: number | null;
  outbound: ConnectorLeg;
  back: ConnectorLeg;
  nowIso: string;
  distanceUnit?: DistanceUnit;
}): { ok: true; candidate: ScoredCandidate } | { ok: false; rejected: ClosestRejected } {
  const {
    route,
    origin,
    originLabel,
    safeBudget,
    activeBike,
    roadPreference,
    bikeSkillRank,
    outbound,
    back,
    nowIso,
  } = params;
  const unit: DistanceUnit = params.distanceUnit === 'mi' ? 'mi' : 'km';

  const totalDistanceKm = Math.round((outbound.distanceKm + route.distanceKm + back.distanceKm) * 10) / 10;
  const totalMinutes = outbound.durationMinutes + Math.round(route.durationMinutes) + back.durationMinutes;

  const connectorsVerified =
    outbound.status !== 'estimated' && back.status !== 'estimated';

  if (totalMinutes > safeBudget) {
    const gap = totalMinutes - safeBudget;
    const connectorDesc = connectorsVerified
      ? 'routed'
      : outbound.status === 'routed' || back.status === 'routed'
        ? 'mixed routed/estimated'
        : 'estimated';
    return {
      ok: false,
      rejected: {
        title: route.title,
        totalMinutes,
        totalDistanceKm,
        reason: `Needs ${totalMinutes} min including ${connectorDesc} outbound and return travel (${gap} min over your ${safeBudget} min budget).`,
        gapScore: gap,
      },
    };
  }

  const savedTrack = decodeValidRoadCacheTrack(route);
  const pathStatus = classifyPath(route, savedTrack);
  const reusesVerifiedPath = pathStatus === 'verified_track';
  const isClosedLoop = haversineKm(route.startPoint, route.endPoint) <= CLOSED_LOOP_THRESHOLD_KM;
  const roadPrefMatched = matchesRoadPreference(route, roadPreference);
  const routeTrack = savedTrack ?? fallbackTrack(route);

  const gpxReadiness = checkPlannedLoopGpxReadiness({
    surface: route.surface,
    tags: route.tags,
    difficulty: route.difficulty,
    pathStatus,
    origin,
    startPoint: route.startPoint,
    endPoint: route.endPoint,
    outboundConnectorStatus: outbound.status,
    returnConnectorStatus: back.status,
    outboundGeometry: outbound.geometry,
    returnGeometry: back.geometry,
    routeTrack,
    waypoints: route.waypoints,
  }, unit);

  const compatibilityNotes: string[] = [];
  const warnings: string[] = [];
  let score = 0;

  // Prefer verified / saved road paths for the base route segment
  if (pathStatus === 'verified_track') {
    score += 35;
    compatibilityNotes.push('Base trail route reuses verified track geometry (confirm current openness before riding)');
  } else if (pathStatus === 'saved_road') {
    score += 24;
    compatibilityNotes.push('Base route uses saved calculated road geometry (not trail-verified)');
  } else {
    warnings.push(
      isTrailRoute(route)
        ? route.importedFromGpx === true
          ? 'Imported GPX trail points unavailable in planner summary — treated as unverified and blocked from ready GPX'
          : 'Unverified trail corridor — not confirmed open and blocked from ready GPX'
        : 'Uses approximate waypoint corridor — verify path and blocked from ready GPX',
    );
  }

  if (
    !gpxReadiness.ready &&
    (pathStatus === 'verified_track' || pathStatus === 'saved_road') &&
    connectorsVerified
  ) {
    warnings.push(...gpxReadiness.reasons);
  }

  // Honest connector verification status
  if (outbound.status === 'not_needed' && back.status === 'not_needed') {
    score += 12;
    compatibilityNotes.push('Origin matches route start and finish — no connectors needed');
  } else if (connectorsVerified) {
    score += 12;
    compatibilityNotes.push('Outbound and return connectors routed on roads via OSRM (does not confirm trail openness)');
  } else {
    const estLegs: string[] = [];
    if (outbound.status === 'estimated') estLegs.push('outbound');
    if (back.status === 'estimated') estLegs.push('return');
    const detailError = outbound.error || back.error;
    warnings.push(
      `${estLegs.join(' and ')} connector${estLegs.length > 1 ? 's are' : ' is a'} straight-line estimate (not verified${detailError ? `: ${detailError}` : ' — road routing not yet run'}).`,
    );
  }

  // Road preference boost (soft preference so riders still get matches when rare tags are sparse)
  if (roadPreference !== 'any') {
    if (roadPrefMatched) {
      score += 25;
      compatibilityNotes.push(`Matches ${roadPreference} preference`);
    } else {
      score -= 10;
      warnings.push(`Does not carry the "${roadPreference}" tag`);
    }
  }

  // Ideal budget utilization (target 55%–98% of time budget)
  const util = totalMinutes / safeBudget;
  if (util >= 0.55 && util <= 0.98) {
    score += 20;
    compatibilityNotes.push(`Uses ${Math.round(util * 100)}% of your ${safeBudget} min budget`);
  } else if (util >= 0.35) {
    score += 10;
  } else {
    score += 2;
  }

  // Favor true loops and shorter connector ratios
  if (isClosedLoop) {
    score += 12;
    compatibilityNotes.push('Closed loop near route start');
  }
  const connectorShare = totalDistanceKm > 0 ? (outbound.distanceKm + back.distanceKm) / totalDistanceKm : 0;
  score += Math.round((1 - Math.min(1, connectorShare)) * 15);

  // Bike range and skill checks
  let rangeStatus: PlannedRideLoop['rangeStatus'] = 'no_bike';
  let planBikeName: string | undefined;
  let planSafeRangeKm: number | undefined;
  if (activeBike && Number.isFinite(activeBike.rangeKm) && activeBike.rangeKm > 0) {
    const safeRangeKm = activeBike.rangeKm * BIKE_SAFE_RANGE_FACTOR;
    planBikeName = activeBike.name;
    planSafeRangeKm = safeRangeKm;
    if (totalDistanceKm <= safeRangeKm) {
      rangeStatus = 'ok';
      score += 10;
      compatibilityNotes.push(formatBikeRangeNote(activeBike.name, safeRangeKm, unit));
    } else {
      rangeStatus = 'refuel_needed';
      score -= 6;
      warnings.push(formatBikeRangeWarning(totalDistanceKm, safeRangeKm, activeBike.name, unit));
    }

    if (bikeSkillRank !== null) {
      const diffRank = DIFFICULTY_RANK[route.difficulty] ?? 1;
      if (diffRank > bikeSkillRank) {
        score -= 12;
        warnings.push(`${route.difficulty} rating may exceed ${activeBike.skill} skill profile`);
      } else {
        score += 6;
      }
    }
  }

  const guidanceText = reviewedRoadGuidance(route)?.text;
  if (guidanceText && !warnings.includes(guidanceText)) {
    warnings.push(guidanceText);
  }

  // Light tie-break from community score
  const netVotes = route.baseUpvotes - route.baseDownvotes;
  score += Math.max(-5, Math.min(10, Math.round(netVotes / 10)));

  const plan: PlannedRideLoop = {
    id: `plan-${route.id}-${safeBudget}`,
    routeId: route.id,
    title: route.title,
    region: route.region,
    surface: route.surface,
    difficulty: route.difficulty,
    ...(route.direction ? { direction: route.direction } : {}),
    tags: [...route.tags],
    origin: { lat: origin.lat, lng: origin.lng },
    originLabel,
    startPoint: { lat: route.startPoint.lat, lng: route.startPoint.lng },
    endPoint: { lat: route.endPoint.lat, lng: route.endPoint.lng },
    isClosedLoop,
    returnMode: isClosedLoop ? 'closed_loop' : 'connector_loop',
    outboundKm: outbound.distanceKm,
    routeDistanceKm: Math.round(route.distanceKm * 10) / 10,
    returnKm: back.distanceKm,
    totalDistanceKm,
    outboundMinutes: outbound.durationMinutes,
    routeDurationMinutes: Math.round(route.durationMinutes),
    returnMinutes: back.durationMinutes,
    totalMinutes,
    pathStatus,
    reusesVerifiedPath,
    connectorsVerified,
    outboundConnectorStatus: outbound.status,
    returnConnectorStatus: back.status,
    connectorProvider: resolveConnectorProvider(outbound.status, back.status),
    outboundGeometry: outbound.geometry.map((p) => ({ lat: p.lat, lng: p.lng })),
    returnGeometry: back.geometry.map((p) => ({ lat: p.lat, lng: p.lng })),
    routeTrack: routeTrack.map((p) => ({ lat: p.lat, lng: p.lng })),
    gpxReady: gpxReadiness.ready,
    gpxBlockedReasons: gpxReadiness.reasons,
    compatibilityNotes,
    warnings,
    rangeStatus,
    ...(planBikeName !== undefined ? { bikeName: planBikeName } : {}),
    ...(planSafeRangeKm !== undefined ? { safeRangeKm: planSafeRangeKm } : {}),
    score,
    waypoints: route.waypoints.length > 0 ? route.waypoints.map((p) => ({ lat: p.lat, lng: p.lng })) : [route.startPoint, route.endPoint],
    generatedAt: nowIso,
  };

  return {
    ok: true,
    candidate: {
      plan,
      sector: bearingSector(origin, route.startPoint),
      endKey: `${route.endPoint.lat.toFixed(2)},${route.endPoint.lng.toFixed(2)}`,
    },
  };
}

function selectDiversePlans(
  eligible: ScoredCandidate[],
  excludeRouteIds: readonly string[],
  variantOffset: number,
  limit: number,
): { plans: PlannedRideLoop[]; exhaustedVariations: boolean } {
  eligible.sort(
    (a, b) =>
      b.plan.score - a.plan.score ||
      Number(b.plan.gpxReady) - Number(a.plan.gpxReady) ||
      Number(b.plan.reusesVerifiedPath) - Number(a.plan.reusesVerifiedPath) ||
      a.plan.totalMinutes - b.plan.totalMinutes ||
      a.plan.routeId.localeCompare(b.plan.routeId),
  );

  const excludedSet = new Set(excludeRouteIds);
  const freshPool = eligible.filter((item) => !excludedSet.has(item.plan.routeId));
  const exhaustedVariations = freshPool.length === 0 && excludedSet.size > 0;
  const activePool = freshPool.length > 0 ? freshPool : eligible;

  const safeOffset = Math.max(0, Math.trunc(variantOffset)) % activePool.length;
  const rotated = [...activePool.slice(safeOffset), ...activePool.slice(0, safeOffset)];

  const picked: ScoredCandidate[] = [];
  const usedRouteIds = new Set<string>();
  const usedSectors = new Set<number>();
  const usedEndKeys = new Set<string>();

  for (const item of rotated) {
    if (picked.length >= limit) break;
    if (usedRouteIds.has(item.plan.routeId)) continue;
    if (!usedSectors.has(item.sector) && !usedEndKeys.has(item.endKey)) {
      picked.push(item);
      usedRouteIds.add(item.plan.routeId);
      usedSectors.add(item.sector);
      usedEndKeys.add(item.endKey);
    }
  }

  for (const item of rotated) {
    if (picked.length >= limit) break;
    if (usedRouteIds.has(item.plan.routeId)) continue;
    picked.push(item);
    usedRouteIds.add(item.plan.routeId);
  }

  return {
    plans: picked.map((p) => p.plan),
    exhaustedVariations,
  };
}

function buildNoMatchResult(params: {
  terrainPreference: TerrainPreference;
  terrainRejectedCount: number;
  totalRoutes: number;
  activeBike: ActiveBikeLike | null;
  bikeRejectedCount: number;
  timeRejectedCount: number;
  safeBudget: number;
  originLabel: string;
  closestRejected: ClosestRejected | null;
  routingStatus: RoutingStatus;
  routingMessage: string | null;
  routedAt: string | null;
}): RidePlanResult {
  const {
    terrainPreference,
    terrainRejectedCount,
    totalRoutes,
    activeBike,
    bikeRejectedCount,
    timeRejectedCount,
    safeBudget,
    originLabel,
    closestRejected,
    routingStatus,
    routingMessage,
    routedAt,
  } = params;

  let noMatchReason = 'No catalog routes fit all of your selected ride criteria.';
  if (terrainPreference !== 'any' && terrainRejectedCount === totalRoutes) {
    noMatchReason = `No ${terrainPreference} routes exist in the loaded catalog right now. Try "Any" terrain or a broader search.`;
  } else if (activeBike && bikeRejectedCount > 0 && timeRejectedCount === 0) {
    noMatchReason = `No routes matched ${activeBike.name} terrain preferences within ${safeBudget} min. Adjust terrain preference or switch bikes.`;
  } else if (timeRejectedCount > 0) {
    noMatchReason = `No matching loops fit inside ${safeBudget} min once outbound and return travel from ${originLabel} are included. Increase your time budget or move the start point closer.`;
  }

  return {
    plans: [],
    eligibleCount: 0,
    exhaustedVariations: false,
    noMatchReason,
    closestOption: closestRejected
      ? {
          title: closestRejected.title,
          totalMinutes: closestRejected.totalMinutes,
          totalDistanceKm: closestRejected.totalDistanceKm,
          reason: closestRejected.reason,
        }
      : null,
    routingStatus,
    routingMessage,
    routedAt,
  };
}

export function planMyRide(request: RidePlanRequest): RidePlanResult {
  const {
    origin,
    timeBudgetMinutes,
    activeBike,
    terrainPreference,
    roadPreference,
    existingRoutes,
    excludeRouteIds = [],
    variantOffset = 0,
    maxResults = 3,
  } = request;

  const limit = Math.max(1, Math.min(3, Math.trunc(maxResults) || 3));
  const originLabel = sanitizeLabel(request.originLabel);
  const safeBudget = Number.isFinite(timeBudgetMinutes) ? Math.max(15, Math.min(1440, Math.round(timeBudgetMinutes))) : 0;

  if (!isValidCoord(origin) || safeBudget <= 0 || existingRoutes.length === 0) {
    return {
      plans: [],
      eligibleCount: 0,
      exhaustedVariations: false,
      noMatchReason: 'Set a valid starting location and time budget to plan loops from the catalog.',
      closestOption: null,
      routingStatus: 'not_run',
      routingMessage: null,
      routedAt: null,
    };
  }

  const bikeSkillRank = activeBike ? getBikeSkillRank(activeBike.skill) : null;
  const nowIso = new Date().toISOString();

  const eligible: ScoredCandidate[] = [];
  let closestRejected: ClosestRejected | null = null;
  let terrainRejectedCount = 0;
  let timeRejectedCount = 0;
  let bikeRejectedCount = 0;

  for (const route of existingRoutes) {
    if (!route || !route.id || !isValidCoord(route.startPoint) || !isValidCoord(route.endPoint)) continue;
    if (route.distanceKm <= 0 || route.durationMinutes <= 0) continue;

    const terrainOk = matchesTerrainPreference(route, terrainPreference);
    if (!terrainOk) {
      terrainRejectedCount += 1;
      continue;
    }

    const bikeTerrainOk = activeBike ? bikeSupportsSurface(activeBike, route.surface) : true;
    if (!bikeTerrainOk) {
      bikeRejectedCount += 1;
      continue;
    }

    const outbound = estimateConnector(origin, route.startPoint);
    const back = estimateConnector(route.endPoint, origin);
    const built = buildScoredCandidate({
      route,
      origin,
      originLabel,
      safeBudget,
      activeBike,
      roadPreference,
      bikeSkillRank,
      outbound,
      back,
      nowIso,
      distanceUnit: request.distanceUnit,
    });

    if (!built.ok) {
      timeRejectedCount += 1;
      if (!closestRejected || built.rejected.gapScore < closestRejected.gapScore) {
        closestRejected = built.rejected;
      }
      continue;
    }

    eligible.push(built.candidate);
  }

  if (eligible.length === 0) {
    return buildNoMatchResult({
      terrainPreference,
      terrainRejectedCount,
      totalRoutes: existingRoutes.length,
      activeBike,
      bikeRejectedCount,
      timeRejectedCount,
      safeBudget,
      originLabel,
      closestRejected,
      routingStatus: 'not_run',
      routingMessage: 'Connectors were estimated straight-line (road routing not run).',
      routedAt: null,
    });
  }

  const { plans, exhaustedVariations } = selectDiversePlans(eligible, excludeRouteIds, variantOffset, limit);
  const allNotNeeded = plans.every((p) => p.connectorsVerified);

  return {
    plans,
    eligibleCount: eligible.length,
    exhaustedVariations,
    noMatchReason: null,
    closestOption: null,
    routingStatus: allNotNeeded ? 'not_needed' : 'not_run',
    routingMessage: allNotNeeded
      ? 'Origin matches route start and finish — no connectors needed.'
      : 'Connectors are straight-line estimates (not verified) — run road routing before exporting ready GPX.',
    routedAt: null,
  };
}

async function resolveConnectorWithRouting(
  from: LatLng,
  to: LatLng,
  options: PlanRoutingOptions,
): Promise<{ leg: ConnectorLeg; attempted: boolean; aborted?: boolean }> {
  const airKm = haversineKm(from, to);
  if (!Number.isFinite(airKm) || airKm < CONNECTOR_NOT_NEEDED_KM) {
    return {
      attempted: false,
      leg: {
        status: 'not_needed',
        distanceKm: 0,
        durationMinutes: 0,
        geometry: [{ lat: from.lat, lng: from.lng }],
        provider: 'none',
      },
    };
  }

  const outcome = await fetchRoadRoute([from, to], {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    signal: options.signal,
  });

  if (outcome.ok) {
    return {
      attempted: true,
      leg: {
        status: 'routed',
        distanceKm: Math.round(outcome.route.distanceKm * 10) / 10,
        durationMinutes: outcome.route.durationMinutes,
        geometry: outcome.route.geometry,
        provider: 'OSRM',
      },
    };
  }

  if (outcome.aborted) {
    return {
      attempted: true,
      aborted: true,
      leg: estimateConnector(from, to, outcome.error),
    };
  }

  return {
    attempted: true,
    leg: estimateConnector(from, to, outcome.error),
  };
}

/**
 * Plans loops using the existing OSRM road routing service for outbound and return
 * connectors. Re-checks the real time budget and bike range against routed distances
 * and durations, never calls straight-line fallbacks verified, and stays honest when
 * routing is partial or unavailable.
 */
export async function planMyRideWithRouting(
  request: RidePlanRequest,
  options: PlanRoutingOptions = {},
): Promise<RidePlanResult> {
  const {
    origin,
    timeBudgetMinutes,
    activeBike,
    terrainPreference,
    roadPreference,
    existingRoutes,
    excludeRouteIds = [],
    variantOffset = 0,
    maxResults = 3,
  } = request;

  const limit = Math.max(1, Math.min(3, Math.trunc(maxResults) || 3));
  const originLabel = sanitizeLabel(request.originLabel);
  const safeBudget = Number.isFinite(timeBudgetMinutes) ? Math.max(15, Math.min(1440, Math.round(timeBudgetMinutes))) : 0;
  const maxRouted = Math.max(limit, Math.min(9, Math.trunc(options.maxRoutedCandidates ?? DEFAULT_MAX_ROUTED_CANDIDATES) || DEFAULT_MAX_ROUTED_CANDIDATES));
  const nowIso = options.nowIso ?? new Date().toISOString();

  if (options.signal?.aborted) {
    return {
      plans: [],
      eligibleCount: 0,
      exhaustedVariations: false,
      noMatchReason: null,
      closestOption: null,
      routingStatus: 'unavailable',
      routingMessage: 'Road routing was cancelled before starting.',
      routedAt: nowIso,
      aborted: true,
    };
  }

  if (!isValidCoord(origin) || safeBudget <= 0 || existingRoutes.length === 0) {
    return {
      plans: [],
      eligibleCount: 0,
      exhaustedVariations: false,
      noMatchReason: 'Set a valid starting location and time budget to plan loops from the catalog.',
      closestOption: null,
      routingStatus: 'not_needed',
      routingMessage: null,
      routedAt: nowIso,
    };
  }

  // First screen catalog candidates synchronously so we don't overload OSRM.
  const routeById = new Map<string, RouteItem>();
  const bikeSkillRank = activeBike ? getBikeSkillRank(activeBike.skill) : null;
  const preEligible: ScoredCandidate[] = [];
  let closestRejected: ClosestRejected | null = null;
  let terrainRejectedCount = 0;
  let timeRejectedCount = 0;
  let bikeRejectedCount = 0;

  for (const route of existingRoutes) {
    if (!route || !route.id || !isValidCoord(route.startPoint) || !isValidCoord(route.endPoint)) continue;
    if (route.distanceKm <= 0 || route.durationMinutes <= 0) continue;

    if (!matchesTerrainPreference(route, terrainPreference)) {
      terrainRejectedCount += 1;
      continue;
    }
    if (activeBike && !bikeSupportsSurface(activeBike, route.surface)) {
      bikeRejectedCount += 1;
      continue;
    }

    const estOut = estimateConnector(origin, route.startPoint);
    const estBack = estimateConnector(route.endPoint, origin);
    const built = buildScoredCandidate({
      route,
      origin,
      originLabel,
      safeBudget,
      activeBike,
      roadPreference,
      bikeSkillRank,
      outbound: estOut,
      back: estBack,
      nowIso,
      distanceUnit: request.distanceUnit,
    });

    if (!built.ok) {
      timeRejectedCount += 1;
      if (!closestRejected || built.rejected.gapScore < closestRejected.gapScore) {
        closestRejected = built.rejected;
      }
      continue;
    }

    routeById.set(route.id, route);
    preEligible.push(built.candidate);
  }

  if (preEligible.length === 0) {
    return buildNoMatchResult({
      terrainPreference,
      terrainRejectedCount,
      totalRoutes: existingRoutes.length,
      activeBike,
      bikeRejectedCount,
      timeRejectedCount,
      safeBudget,
      originLabel,
      closestRejected,
      routingStatus: 'not_needed',
      routingMessage: 'No candidate routes fit before road routing.',
      routedAt: nowIso,
    });
  }

  // Respect regeneration exclusions and offset before selecting the bounded set to route.
  preEligible.sort(
    (a, b) =>
      b.plan.score - a.plan.score ||
      Number(b.plan.reusesVerifiedPath) - Number(a.plan.reusesVerifiedPath) ||
      a.plan.totalMinutes - b.plan.totalMinutes ||
      a.plan.routeId.localeCompare(b.plan.routeId),
  );

  const excludedSet = new Set(excludeRouteIds);
  const freshPool = preEligible.filter((item) => !excludedSet.has(item.plan.routeId));
  const exhaustedVariations = freshPool.length === 0 && excludedSet.size > 0;
  const activePool = freshPool.length > 0 ? freshPool : preEligible;
  const safeOffset = Math.max(0, Math.trunc(variantOffset)) % activePool.length;
  const rotated = [...activePool.slice(safeOffset), ...activePool.slice(0, safeOffset)];
  const toRoute = rotated.slice(0, maxRouted);

  const routedEligible: ScoredCandidate[] = [];
  let attempts = 0;
  let successes = 0;
  let failures = 0;
  let lastError: string | null = null;

  for (const item of toRoute) {
    const route = routeById.get(item.plan.routeId);
    if (!route) continue;

    const outboundRes = await resolveConnectorWithRouting(origin, route.startPoint, options);
    if (outboundRes.aborted || options.signal?.aborted) {
      return {
        plans: [],
        eligibleCount: 0,
        exhaustedVariations: false,
        noMatchReason: null,
        closestOption: null,
        routingStatus: 'unavailable',
        routingMessage: 'Road routing was cancelled before completion.',
        routedAt: nowIso,
        aborted: true,
      };
    }

    const backRes = await resolveConnectorWithRouting(route.endPoint, origin, options);
    if (backRes.aborted || options.signal?.aborted) {
      return {
        plans: [],
        eligibleCount: 0,
        exhaustedVariations: false,
        noMatchReason: null,
        closestOption: null,
        routingStatus: 'unavailable',
        routingMessage: 'Road routing was cancelled before completion.',
        routedAt: nowIso,
        aborted: true,
      };
    }

    for (const res of [outboundRes, backRes]) {
      if (!res.attempted) continue;
      attempts += 1;
      if (res.leg.status === 'routed') {
        successes += 1;
      } else {
        failures += 1;
        if (res.leg.error) lastError = res.leg.error;
      }
    }

    const built = buildScoredCandidate({
      route,
      origin,
      originLabel,
      safeBudget,
      activeBike,
      roadPreference,
      bikeSkillRank,
      outbound: outboundRes.leg,
      back: backRes.leg,
      nowIso,
      distanceUnit: request.distanceUnit,
    });

    if (!built.ok) {
      timeRejectedCount += 1;
      if (!closestRejected || built.rejected.gapScore < closestRejected.gapScore) {
        closestRejected = built.rejected;
      }
      continue;
    }

    routedEligible.push(built.candidate);
  }

  let routingStatus: RoutingStatus = 'not_needed';
  let routingMessage: string | null = 'Origin matches route start and finish — no connectors needed.';

  if (attempts > 0) {
    if (failures === 0) {
      routingStatus = 'routed';
      routingMessage = 'Outbound and return connectors routed on roads via OSRM. Road routing does not confirm trail openness or current closures.';
    } else if (successes > 0) {
      routingStatus = 'partial';
      routingMessage = `Road routing was partial (${successes}/${attempts} connector legs routed). Straight-line fallback legs are labeled and blocked from ready GPX.${lastError ? ` ${lastError}` : ''}`;
    } else {
      routingStatus = 'unavailable';
      routingMessage = `OSRM road routing unavailable — connectors fell back to straight-line estimates and are blocked from ready GPX.${lastError ? ` ${lastError}` : ''}`;
    }
  }

  if (routedEligible.length === 0) {
    return buildNoMatchResult({
      terrainPreference,
      terrainRejectedCount,
      totalRoutes: existingRoutes.length,
      activeBike,
      bikeRejectedCount,
      timeRejectedCount,
      safeBudget,
      originLabel,
      closestRejected,
      routingStatus,
      routingMessage,
      routedAt: nowIso,
    });
  }

  const { plans } = selectDiversePlans(routedEligible, [], 0, limit);

  return {
    plans,
    eligibleCount: preEligible.length,
    exhaustedVariations,
    noMatchReason: null,
    closestOption: null,
    routingStatus,
    routingMessage,
    routedAt: nowIso,
  };
}

/**
 * Generates a draft/preview GPX for a planned loop. Never labels unverified trails
 * or straight-line connector estimates as verified. For ride-ready exports, use
 * `buildReadyPlannedLoopGpx`.
 */
export function buildPlannedLoopGpx(plan: PlannedRideLoop, distanceUnit: DistanceUnit = 'km'): string {
  const unit: DistanceUnit = distanceUnit === 'mi' ? 'mi' : 'km';
  const fullTrack = assembleLoopTrack(plan);
  const hasEstimatedConnectors =
    plan.outboundConnectorStatus === 'estimated' ||
    plan.returnConnectorStatus === 'estimated';
  const connectorNote = hasEstimatedConnectors
    ? 'Connectors are straight-line estimates; verify live roads before riding.'
    : plan.connectorProvider === 'OSRM'
      ? 'Outbound and return connectors routed via OSRM (trail openness not confirmed by routing).'
      : 'Origin matches route start and finish (no connectors needed).';

  const shapingWaypoints =
    plan.outboundConnectorStatus === 'not_needed' && plan.returnConnectorStatus === 'not_needed'
      ? [plan.startPoint, plan.endPoint]
      : [plan.origin, plan.startPoint, plan.endPoint, plan.origin];

  const oneWayNote = plan.direction === 'one_way' ? ONE_WAY_ROUTE_WARNING : '';
  const guidanceNote = reviewedRoadGuidance({
    id: plan.routeId,
    title: plan.title,
    waypoints: plan.waypoints,
  })?.text ?? '';
  const descriptionParts = Array.from(
    new Set(
      [
        oneWayNote,
        guidanceNote,
        `Outbound (${formatDistance(plan.outboundKm, unit, 1)}) + route (${formatDistance(plan.routeDistanceKm, unit, 1)}) + return (${formatDistance(plan.returnKm, unit, 1)}).`,
        connectorNote,
      ].filter(Boolean),
    ),
  );
  return buildGpxTrackXml(
    {
      title: `${plan.title} Loop from ${plan.originLabel}`,
      description: descriptionParts.join(' '),
      surface: plan.surface,
      tags: plan.tags,
    },
    fullTrack,
    shapingWaypoints,
    { isEstimate: plan.pathStatus === 'approximate_corridor' || hasEstimatedConnectors },
  );
}

/**
 * Strict ready-GPX export: rejects unverified trails, approximate corridors,
 * missing geometry, and straight-line/estimated connectors.
 */
export function buildReadyPlannedLoopGpx(plan: PlannedRideLoop, distanceUnit: DistanceUnit = 'km'): ReadyGpxResult {
  const readiness = checkPlannedLoopGpxReadiness(plan, distanceUnit);
  if (!readiness.ready) {
    return {
      ok: false,
      reasons: readiness.reasons,
    };
  }
  return {
    ok: true,
    gpxXml: buildPlannedLoopGpx(plan, distanceUnit),
    filenameHint: `${plan.title}-loop`,
  };
}

function getStorageKey(scopeId: string): string {
  const clean = scopeId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'guest';
  return `${SAVED_PLANS_STORAGE_KEY_PREFIX}:${clean}`;
}

export function toSavedRidePlan(plan: PlannedRideLoop): SavedRidePlan {
  return {
    id: `${plan.id}-${Date.now()}`,
    routeId: plan.routeId,
    title: plan.title,
    region: plan.region,
    originLabel: plan.originLabel,
    totalDistanceKm: plan.totalDistanceKm,
    totalMinutes: plan.totalMinutes,
    outboundKm: plan.outboundKm,
    returnKm: plan.returnKm,
    pathStatus: plan.pathStatus,
    connectorsVerified: plan.connectorsVerified,
    outboundConnectorStatus: plan.outboundConnectorStatus,
    returnConnectorStatus: plan.returnConnectorStatus,
    gpxReady: plan.gpxReady,
    surface: plan.surface,
    difficulty: plan.difficulty,
    ...(plan.direction ? { direction: plan.direction } : {}),
    rangeStatus: plan.rangeStatus,
    savedAt: new Date().toISOString(),
  };
}

const VALID_SAVED_DIRECTIONS = new Set<NonNullable<RouteItem['direction']>>([
  'one_way',
  'out_and_back',
  'loop',
  'either',
]);

export function deserializeSavedRidePlans(raw: string | null): SavedRidePlan[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedRidePlan => {
        if (!item || typeof item !== 'object') return false;
        const p = item as Partial<SavedRidePlan>;
        return (
          typeof p.id === 'string' &&
          typeof p.routeId === 'string' &&
          typeof p.title === 'string' &&
          typeof p.totalDistanceKm === 'number' &&
          Number.isFinite(p.totalDistanceKm) &&
          typeof p.totalMinutes === 'number' &&
          Number.isFinite(p.totalMinutes)
        );
      })
      .map((p) => {
        if (p.direction !== undefined && !VALID_SAVED_DIRECTIONS.has(p.direction)) {
          const { direction: _invalid, ...rest } = p;
          return rest;
        }
        return p;
      })
      .slice(0, MAX_SAVED_PLANS);
  } catch {
    return [];
  }
}

export function loadSavedRidePlans(scopeId = 'guest', storage?: StorageLike): SavedRidePlan[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return [];
  try {
    return deserializeSavedRidePlans(target.getItem(getStorageKey(scopeId)));
  } catch {
    return [];
  }
}

export function saveRidePlan(plan: PlannedRideLoop, scopeId = 'guest', storage?: StorageLike): SavedRidePlan[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const entry = toSavedRidePlan(plan);
  const existing = loadSavedRidePlans(scopeId, target);
  const deduped = existing.filter((p) => !(p.routeId === entry.routeId && p.originLabel === entry.originLabel && Math.abs(p.totalMinutes - entry.totalMinutes) <= 5));
  const next = [entry, ...deduped].slice(0, MAX_SAVED_PLANS);
  if (target) {
    try {
      target.setItem(getStorageKey(scopeId), JSON.stringify(next));
    } catch {
      // Ignore storage quota failures; return updated in-memory list.
    }
  }
  return next;
}

export function removeSavedRidePlan(planId: string, scopeId = 'guest', storage?: StorageLike): SavedRidePlan[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const next = loadSavedRidePlans(scopeId, target).filter((p) => p.id !== planId);
  if (target) {
    try {
      target.setItem(getStorageKey(scopeId), JSON.stringify(next));
    } catch {
      // Ignore storage errors.
    }
  }
  return next;
}

export function clearSavedRidePlans(scopeId = 'guest', storage?: StorageLike): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.removeItem(getStorageKey(scopeId));
  } catch {
    // Ignore storage errors.
  }
}
