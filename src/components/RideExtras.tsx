import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  CloudSun,
  Compass,
  Download,
  ExternalLink,
  Fuel,
  HardDrive,
  MapPin,
  Navigation,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { checkOfflineReadiness, offlineWorkerContainer, type OfflineReadiness } from '../lib/offlineReadiness';
import { offlineMapAreaUrl } from '../lib/offlineMapArea';
import { useApp } from '../context/AppStore';
import { db, live } from '../lib/backend';
import { useConditionClock } from '../lib/useConditionClock';
import { useRiderPrefs } from '../lib/useRiderPrefs';
import { formatDistance, formatDuration, haversineKm, KM_PER_MILE, lookupLocalPlace, polylineDistanceKm } from '../lib/geo';
import { normalizeDisplayText } from '../lib/artwork';
import {
  hydrateRouteRoadCaches,
  loadLocalAlternativeRoutes,
  MAX_HYDRATED_ROAD_CACHE_CANDIDATES,
  type LocalAlternativesResult,
} from '../lib/repository';
import { loadRouteRoadCache } from '../lib/roadCache';
import {
  patchRoutePreferences,
  readRoutePreferences,
  type RoutePreferences,
} from '../lib/routePreferences';
import { isTrailRoute, sanitizeGpxFilename } from '../lib/trailFidelity';
import {
  buildReadyPlannedLoopGpx,
  clearSavedRidePlans,
  loadSavedRidePlans,
  planMyRideWithRouting,
  reformatPlannedLoopForUnit,
  removeSavedRidePlan,
  saveRidePlan,
  type PlannedRideLoop,
  type RidePlanResult,
  type RoadPreference,
  type SavedRidePlan,
  type TerrainPreference,
} from '../lib/ridePlanner';
import {
  checkFuelTrackDistanceDiscrepancy,
  fetchRouteStops,
  fetchRouteWeather,
  parseLocalDeparture,
  formatTemperature,
  formatWindSpeed,
  STOP_LAYER_META,
  type RouteStop,
  type RouteWeatherResult,
  type StopLayer,
  type StopsFetchResult,
} from '../lib/stopsWeather';
import { buildCorridorItinerary, type CorridorItinerary } from '../lib/corridorItinerary';
import type { FuelPlan } from '../lib/fuelPlan';
import { planItineraryFuel } from '../lib/itineraryFuel';
import { CorridorItineraryPanel } from './CorridorItineraryPanel';
import { CorridorMap } from './CorridorMap';
import { FuelPlanPanel } from './FuelPlanPanel';
import {
  buildOfflineRoutePackage,
  clearAllOfflinePacks,
  DEFAULT_OFF_COURSE_METERS,
  deleteOfflinePack,
  estimateNavigatorStorage,
  evaluateRideProgress,
  formatBytes,
  getOfflineStorageSummary,
  listOfflinePacks,
  flagReversedOneWayPack,
  OFFLINE_LICENSE_NOTICE,
  OFFLINE_PLATFORM_LIMITS,
  saveOfflinePack,
  type OfflineRoutePackage,
  type OfflineStorageSummary,
} from '../lib/offlinePacks';
import { trackReturnNotice } from '../lib/trackReturnNotice';
import { reviewedRoadGuidance } from '../lib/roadGuidance';
import {
  filterPublicConditionsForOfflinePack,
  resolveOfflineConditionsStatus,
  resolveOfflineTrackSource,
} from '../lib/offlinePackInputs';
import type { RouteCondition } from '../lib/routeConditions';
import type { RouteProvenanceMeta } from '../lib/routeConfidence';
import type { RoadRouteResult } from '../lib/routing';
import type { DistanceUnit, LatLng, RouteItem } from '../types';
import '../styles/rideExtras.css';

const MANUAL_RANGE_MIN_KM = 20;
const MANUAL_RANGE_MAX_KM = 1200;
const STRICT_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

type PlanNoticeState =
  | { kind: 'text'; message: string }
  | { kind: 'truncated'; shown: number; total: number; radiusKm: number };

function isValidManualRangeKm(km: number | null): km is number {
  return km !== null && Number.isFinite(km) && km >= MANUAL_RANGE_MIN_KM && km <= MANUAL_RANGE_MAX_KM;
}

const EMPTY_STOP_IDS: string[] = [];
const EMPTY_STOP_LAYERS: Record<string, StopLayer> = {};

function rangeKmToDisplayValue(km: number, unit: DistanceUnit): string {
  const value = unit === 'mi' ? km / KM_PER_MILE : km;
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

const RIDE_GUIDANCE_PREVIEW_CHARS = 220;

function splitRideGuidance(
  text: string,
  limit = RIDE_GUIDANCE_PREVIEW_CHARS,
): { preview: string; remainder: string } {
  if (text.length <= limit) return { preview: text, remainder: '' };

  const prefix = text.slice(0, limit);
  const boundary = /[.!?](?=\s)[^.!?]*$/.exec(prefix);
  const lastSpace = prefix.search(/\s+\S*$/);
  let splitIdx = boundary ? boundary.index + 1 : lastSpace >= limit / 2 ? lastSpace : limit;
  if (/[\uD800-\uDBFF]/.test(text[splitIdx - 1])) splitIdx--;

  return {
    preview: text.slice(0, splitIdx).trimEnd(),
    remainder: text.slice(splitIdx).trimStart(),
  };
}

function formatShortDistance(meters: number, unit: DistanceUnit): string {
  const safeMeters = Number.isFinite(meters) ? Math.max(0, meters) : 0;
  if (unit === 'mi') {
    const feet = Math.round(safeMeters / 0.3048);
    if (feet < 1000) return `${feet.toLocaleString()} ft`;
    return formatDistance(safeMeters / 1000, 'mi', 2);
  }
  if (safeMeters < 1000) return `${Math.round(safeMeters)} m`;
  return formatDistance(safeMeters / 1000, 'km', 2);
}

export interface RideExtrasProps {
  offlineElevation?: {
    elevationGainFt: number;
    peakElevationFt: number;
    terrainEstimate: boolean;
    directUsgsTerrain?: boolean;
    terrainSource?: string;
  };
  route: RouteItem;
  preferenceWaypoints?: readonly LatLng[];
  reversed?: boolean;
  calculatedRoad?: RoadRouteResult | null;
  provenance?: RouteProvenanceMeta | null;
  conditions?: readonly RouteCondition[];
  conditionsSupported?: boolean;
  conditionsLoading?: boolean;
  conditionsError?: string | null;
}

function mirrorStop(
  stop: RouteStop,
  routeDistanceKm: number,
  routeDurationMinutes: number,
): RouteStop {
  const safeDist = Number.isFinite(routeDistanceKm) && routeDistanceKm > 0 ? routeDistanceKm : 0;
  const safeDur = Number.isFinite(routeDurationMinutes) && routeDurationMinutes > 0 ? routeDurationMinutes : 0;
  const nextDist = safeDist > 0
    ? Math.max(0, Math.min(safeDist, safeDist - stop.distanceAlongKm))
    : Math.max(0, stop.distanceAlongKm);
  const nextEta = safeDur > 0
    ? Math.max(0, Math.min(Math.round(safeDur), Math.round(safeDur - stop.etaMinutes)))
    : Math.max(0, stop.etaMinutes);
  return {
    ...stop,
    distanceAlongKm: nextDist,
    etaMinutes: nextEta,
  };
}

function mirrorStopsResult(
  result: StopsFetchResult,
  routeDistanceKm: number,
  routeDurationMinutes: number,
): StopsFetchResult {
  const mirroredStops = result.stops
    .map((s) => mirrorStop(s, routeDistanceKm, routeDurationMinutes))
    .sort((a, b) => a.distanceAlongKm - b.distanceAlongKm || a.offsetFromRouteKm - b.offsetFromRouteKm);
  return {
    ...result,
    stops: mirroredStops,
  };
}

function coordsMatch(a: LatLng | undefined, b: LatLng | undefined, toleranceDeg = 1e-5): boolean {
  if (!a || !b) return false;
  return Math.abs(a.lat - b.lat) <= toleranceDeg && Math.abs(a.lng - b.lng) <= toleranceDeg;
}

function isPackReversedRelativeToCurrent(
  pack: OfflineRoutePackage,
  currentWaypoints: readonly LatLng[],
  currentTrack: readonly LatLng[],
): boolean {
  const packPts = pack.trackPoints.length >= 2 ? pack.trackPoints : pack.waypoints;
  const currPts = currentTrack.length >= 2 ? currentTrack : currentWaypoints;
  if (packPts.length < 2 || currPts.length < 2) return false;

  const packStart = packPts[0];
  const packEnd = packPts[packPts.length - 1];
  const currStart = currPts[0];
  const currEnd = currPts[currPts.length - 1];

  if (coordsMatch(currStart, currEnd)) {
    const n = Math.min(packPts.length, currPts.length);
    for (let i = 1; i < n - 1; i += 1) {
      if (!coordsMatch(currPts[i], currPts[currPts.length - 1 - i])) {
        const matchesForward = coordsMatch(packPts[i], currPts[i]);
        const matchesReverse = coordsMatch(packPts[i], currPts[currPts.length - 1 - i]);
        return matchesReverse && !matchesForward;
      }
    }
    return false;
  }

  const startMatchesEnd = coordsMatch(packStart, currEnd, 5e-4);
  const endMatchesStart = coordsMatch(packEnd, currStart, 5e-4);
  const startMatchesStart = coordsMatch(packStart, currStart, 5e-4);
  const endMatchesEnd = coordsMatch(packEnd, currEnd, 5e-4);
  return startMatchesEnd && endMatchesStart && !(startMatchesStart && endMatchesEnd);
}

const offlineStatusText: Record<OfflineReadiness, string> = {
  checking: 'Checking offline page…',
  ready: 'Offline page ready',
  missing: 'Offline page missing from browser storage.',
  unsupported: 'This browser cannot check offline page support.',
  uncontrolled: 'The offline service is not active on this page.',
  timeout: 'The offline page check timed out.',
  unknown: 'Could not verify the offline page.',
};

type ExtrasTab = 'planner' | 'stops' | 'offline';
type OfflineStopsScope = 'selected' | 'all' | 'none';

const ORIGIN_PRESETS: Array<{ value: string; label: string }> = [
  { value: 'active', label: 'Active location' },
  { value: 'route-start', label: 'This route start' },
  { value: 'Peoria, AZ', label: 'Peoria, AZ' },
  { value: 'Phoenix, AZ', label: 'Phoenix, AZ' },
  { value: 'Cave Creek, AZ', label: 'Cave Creek, AZ' },
  { value: 'Prescott, AZ', label: 'Prescott, AZ' },
  { value: 'Tucson, AZ', label: 'Tucson, AZ' },
  { value: 'custom', label: 'Custom city / lat,lng' },
];

const STOP_LAYERS: StopLayer[] = ['fuel', 'rest', 'services', 'viewpoints'];

const PLANNER_ALTERNATIVES_LIMIT = 40;
const PLANNER_ROAD_WINDING_FACTOR = 1.22;
const PLANNER_CONNECTOR_AVG_KMH = 65;

function computePlannerSearchRadiusKm(timeBudgetMinutes: number): number {
  const safeMinutes = Number.isFinite(timeBudgetMinutes) ? Math.max(30, timeBudgetMinutes) : 240;
  // Rough max one-way travel if the ride itself takes minimal time (~half budget each way at ~75 km/h).
  const estimatedOneWayKm = Math.round(((safeMinutes / 2) / 60) * 75);
  return Math.min(250, Math.max(50, estimatedOneWayKm));
}

function matchesPlannerTerrain(route: RouteItem, pref: TerrainPreference): boolean {
  if (pref === 'any') return true;
  if (pref === 'paved') return route.surface === 'paved';
  if (pref === 'mixed') return route.surface === 'mixed' || (route.surface === 'paved' && route.tags.includes('dirt'));
  return route.surface === 'gravel' || (route.surface === 'mixed' && route.tags.includes('dirt'));
}

function bikeAllowsPlannerSurface(
  bike: { terrain: readonly string[] } | null,
  surface: RouteItem['surface'],
): boolean {
  if (!bike) return true;
  const tokens = bike.terrain.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  if (tokens.length === 0) return true;
  const allowsDirt = tokens.some((t) =>
    t.includes('dirt') || t.includes('gravel') || t.includes('trail') || t.includes('adv') || t.includes('dual') || t.includes('off'),
  );
  const allowsMixed = allowsDirt || tokens.some((t) => t.includes('mixed') || t.includes('tour'));
  const allowsPaved = tokens.some((t) =>
    t.includes('paved') || t.includes('street') || t.includes('road') || t.includes('sport') || t.includes('cruis') || t.includes('tour') || t.includes('adv') || t.includes('dual'),
  );
  if (surface === 'gravel') return allowsDirt;
  if (surface === 'mixed') return allowsMixed;
  if (surface === 'paved') return allowsPaved;
  return true;
}

function estimateLegMinutes(from: LatLng, to: LatLng): number {
  const airKm = haversineKm(from, to);
  if (!Number.isFinite(airKm) || airKm < 0.2) return 0;
  const roadKm = Math.round(airKm * PLANNER_ROAD_WINDING_FACTOR * 10) / 10;
  return Math.max(2, Math.round((roadKm / PLANNER_CONNECTOR_AVG_KMH) * 60));
}

function mergeRoutesById(primary: readonly RouteItem[], secondary: readonly RouteItem[]): RouteItem[] {
  const byId = new Map<string, RouteItem>();
  for (const item of [...primary, ...secondary]) {
    if (!item?.id) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      continue;
    }
    if (!prev.roadCache && item.roadCache) {
      byId.set(item.id, { ...prev, roadCache: item.roadCache });
    }
  }
  return Array.from(byId.values());
}

function selectPlannerCandidatesForHydration(params: {
  routes: readonly RouteItem[];
  origin: LatLng;
  timeBudgetMinutes: number;
  activeBike: { terrain: readonly string[] } | null;
  terrainPreference: TerrainPreference;
  roadPreference: RoadPreference;
  excludeRouteIds: readonly string[];
  variantOffset: number;
  maxCandidates: number;
}): RouteItem[] {
  const safeBudget = Number.isFinite(params.timeBudgetMinutes)
    ? Math.max(15, Math.min(1440, Math.round(params.timeBudgetMinutes)))
    : 0;
  if (safeBudget <= 0) return [];

  const matched = params.routes.filter((candidate) => {
    if (!candidate?.id || candidate.distanceKm <= 0 || candidate.durationMinutes <= 0) return false;
    if (!matchesPlannerTerrain(candidate, params.terrainPreference)) return false;
    if (!bikeAllowsPlannerSurface(params.activeBike, candidate.surface)) return false;
    const estTotal =
      estimateLegMinutes(params.origin, candidate.startPoint) +
      Math.round(candidate.durationMinutes) +
      estimateLegMinutes(candidate.endPoint, params.origin);
    return estTotal <= safeBudget;
  });
  if (matched.length === 0) return [];

  const scoreCandidate = (candidate: RouteItem): number => {
    let score = 0;
    if (params.roadPreference !== 'any') {
      const hit = params.roadPreference === 'backcountry'
        ? candidate.difficulty === 'Backcountry' || candidate.tags.includes('dirt') || candidate.surface === 'gravel'
        : candidate.tags.includes(params.roadPreference);
      score += hit ? 25 : -10;
    }
    score += Math.max(-5, Math.min(10, Math.round((candidate.baseUpvotes - candidate.baseDownvotes) / 10)));
    return score;
  };

  matched.sort(
    (a, b) =>
      scoreCandidate(b) - scoreCandidate(a) ||
      haversineKm(params.origin, a.startPoint) - haversineKm(params.origin, b.startPoint) ||
      a.id.localeCompare(b.id),
  );

  const excludedSet = new Set(params.excludeRouteIds);
  const freshPool = matched.filter((r) => !excludedSet.has(r.id));
  const activePool = freshPool.length > 0 ? freshPool : matched;
  const safeOffset = Math.max(0, Math.trunc(params.variantOffset)) % activePool.length;
  const rotated = [...activePool.slice(safeOffset), ...activePool.slice(0, safeOffset)];
  return rotated.slice(0, params.maxCandidates);
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function defaultDepartureLocalValue(): string {
  const d = new Date(Date.now() + 60 * 60_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

function playOffCourseTone(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = 660;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 300);
  } catch {
    // Ignore audio errors on restricted devices.
  }
}

interface VectorTrackMapProps {
  trackPoints: LatLng[];
  waypoints: LatLng[];
  stops: RouteStop[];
  userPos: LatLng | null;
  nearestPoint: LatLng | null;
}

function VectorTrackMap({ trackPoints, waypoints, stops, userPos, nearestPoint }: VectorTrackMapProps) {
  const allPts = [...trackPoints, ...waypoints, ...(userPos ? [userPos] : [])];
  if (allPts.length === 0) {
    return <p className="re-meta-muted">No vector coordinates available for this route.</p>;
  }

  let minLat = 90;
  let maxLat = -90;
  let minLng = 180;
  let maxLng = -180;
  for (const p of allPts) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const latSpan = Math.max(0.005, maxLat - minLat);
  const lngSpan = Math.max(0.005, maxLng - minLng);
  const pad = 28;
  const width = 600;
  const height = 280;
  const scaleX = (width - pad * 2) / lngSpan;
  const scaleY = (height - pad * 2) / latSpan;
  const scale = Math.min(scaleX, scaleY);
  const offsetX = (width - lngSpan * scale) / 2;
  const offsetY = (height - latSpan * scale) / 2;

  const project = (p: LatLng) => ({
    x: offsetX + (p.lng - minLng) * scale,
    y: height - (offsetY + (p.lat - minLat) * scale),
  });

  const polyline = trackPoints
    .map((p) => {
      const { x, y } = project(p);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const startPt = waypoints[0] ? project(waypoints[0]) : null;
  const endPt = waypoints.length > 1 ? project(waypoints[waypoints.length - 1]) : null;
  const riderPt = userPos ? project(userPos) : null;
  const targetPt = nearestPoint ? project(nearestPoint) : null;

  return (
    <svg
      className="rm-ride-map-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Offline vector route map (no external map tiles)"
    >
      <rect x="0" y="0" width={width} height={height} fill="#0a0a0a" />
      <text x="14" y="22" fill="#d4d4d4" fontSize="12" fontWeight="700">
        N ↑ · VECTOR TRACK (OFFLINE SAFE)
      </text>
      {polyline && (
        <polyline
          points={polyline}
          fill="none"
          stroke="#ffe14d"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {stops.map((s) => {
        const pt = project({ lat: s.lat, lng: s.lng });
        const fill = s.layer === 'fuel' ? '#ff9f0a' : '#64d2ff';
        return (
          <circle key={s.id} cx={pt.x} cy={pt.y} r="5" fill={fill} stroke="#000" strokeWidth="1.5">
            <title>{s.name}</title>
          </circle>
        );
      })}
      {startPt && (
        <circle cx={startPt.x} cy={startPt.y} r="8" fill="#30d158" stroke="#ffffff" strokeWidth="2">
          <title>Start</title>
        </circle>
      )}
      {endPt && (
        <circle cx={endPt.x} cy={endPt.y} r="8" fill="#ff453a" stroke="#ffffff" strokeWidth="2">
          <title>Finish</title>
        </circle>
      )}
      {riderPt && targetPt && (
        <line
          x1={riderPt.x}
          y1={riderPt.y}
          x2={targetPt.x}
          y2={targetPt.y}
          stroke="#ff453a"
          strokeWidth="2.5"
          strokeDasharray="6 4"
        />
      )}
      {riderPt && (
        <circle cx={riderPt.x} cy={riderPt.y} r="9" fill="#0a84ff" stroke="#ffffff" strokeWidth="3">
          <title>Your GPS position</title>
        </circle>
      )}
    </svg>
  );
}

export function RideExtras({
  offlineElevation,
  route,
  preferenceWaypoints,
  reversed = false,
  calculatedRoad,
  provenance,
  conditions,
  conditionsSupported,
  conditionsLoading,
  conditionsError,
}: RideExtrasProps) {
  const { state, activeLocation, distanceUnit, activeUser, notify } = useApp();
  const { activeBike } = useRiderPrefs();
  const planScopeId = activeUser?.id ?? 'guest';

  const forwardWaypoints = useMemo(
    () => (preferenceWaypoints ? [...preferenceWaypoints] : reversed ? [...route.waypoints].reverse() : route.waypoints),
    [preferenceWaypoints, route.waypoints, reversed],
  );
  const waypointsKey = route.waypoints
    .map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`)
    .join(';');
  const baseWaypointsKey = forwardWaypoints
    .map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`)
    .join(';');
  const routeBaseKey = `${route.id}::${baseWaypointsKey}`;
  const routeKey = `${route.id}::${waypointsKey}`;
  const rideKey = JSON.stringify([planScopeId, routeBaseKey]);
  const hasExternalRoadProp = calculatedRoad !== undefined;
  const forwardWaypointsRef = useRef(forwardWaypoints);
  forwardWaypointsRef.current = forwardWaypoints;

  const initialPrefsRef = useRef<RoutePreferences | null>(null);
  if (initialPrefsRef.current === null) {
    initialPrefsRef.current = readRoutePreferences(rideKey);
  }
  const initialPrefs = initialPrefsRef.current;
  const initialValidRangeKm = isValidManualRangeKm(initialPrefs.manualRangeKm)
    ? initialPrefs.manualRangeKm
    : null;
  const hasRestoredStopChoices =
    initialPrefs.addedIds.length > 0 || initialPrefs.dismissedIds.length > 0;
  const hasAnyRestoredPrefs =
    hasRestoredStopChoices || initialValidRangeKm !== null || initialPrefs.itineraryOnly;
  const lastSavedPrefsRef = useRef<Omit<RoutePreferences, 'reversed'>>({
    selectedLayers: initialPrefs.selectedLayers,
    itineraryOnly: initialPrefs.itineraryOnly,
    addedIds: initialPrefs.addedIds,
    addedLayers: initialPrefs.addedLayers,
    dismissedIds: initialPrefs.dismissedIds,
    manualRangeKm: initialValidRangeKm,
  });
  const autoFetchedRestoredRef = useRef(false);
  const [prefsSaveStatus, setPrefsSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle');

  const [activeTab, setActiveTab] = useState<ExtrasTab>('planner');
  const [cachedGeometry, setCachedGeometry] = useState<LatLng[] | null>(null);

  // RM-202 state
  const [originPreset, setOriginPreset] = useState<string>('Peoria, AZ');
  const [customOriginQuery, setCustomOriginQuery] = useState<string>('');
  const [timeBudgetMinutes, setTimeBudgetMinutes] = useState<number>(240);
  const [terrainPref, setTerrainPref] = useState<TerrainPreference>('any');
  const [roadPref, setRoadPref] = useState<RoadPreference>('any');
  const [variantOffset, setVariantOffset] = useState<number>(0);
  const [excludedPlanIds, setExcludedPlanIds] = useState<string[]>([]);
  const [planResult, setPlanResult] = useState<RidePlanResult | null>(null);
  const [planNotice, setPlanNotice] = useState<PlanNoticeState | null>(null);
  const [planLoading, setPlanLoading] = useState<boolean>(false);
  const planAbortRef = useRef<AbortController | null>(null);
  const alternativesCacheRef = useRef<Map<string, LocalAlternativesResult>>(new Map());
  const [savedPlans, setSavedPlans] = useState<SavedRidePlan[]>(() => loadSavedRidePlans(planScopeId));

  // RM-203 state
  const [selectedLayers, setSelectedLayers] = useState<StopLayer[]>(() => initialPrefs.selectedLayers);
  const [itineraryOnly, setItineraryOnly] = useState<boolean>(() => initialPrefs.itineraryOnly);
  const [corridorMapOpen, setCorridorMapOpen] = useState<boolean>(false);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [addedStopState, setAddedStopState] = useState<{
    key: string;
    ids: string[];
    layers: Record<string, StopLayer>;
  }>(() => ({ key: rideKey, ids: initialPrefs.addedIds, layers: initialPrefs.addedLayers }));
  const [dismissedStopState, setDismissedStopState] = useState<{
    key: string;
    ids: string[];
  }>(() => ({ key: rideKey, ids: initialPrefs.dismissedIds }));
  const corridorMapRef = useRef<HTMLDivElement | null>(null);
  const stopsDebounceRef = useRef<number | null>(null);
  const stopsGeneration = useRef(0);
  const weatherGeneration = useRef(0);
  const [stopsState, setStopsState] = useState<{
    result: StopsFetchResult;
    reversed: boolean;
    distanceKm: number;
    durationMinutes: number;
  } | null>(null);
  const stopsResult = useMemo<StopsFetchResult | null>(() => {
    if (!stopsState) return null;
    if (stopsState.reversed === reversed) return stopsState.result;
    return mirrorStopsResult(
      stopsState.result,
      stopsState.distanceKm,
      stopsState.durationMinutes,
    );
  }, [stopsState, reversed]);
  const [stopsLoading, setStopsLoading] = useState<boolean>(false);
  const [manualRangeKm, setManualRangeKm] = useState<number | null>(() => initialValidRangeKm);
  const [manualRangeInput, setManualRangeInput] = useState<string>(() =>
    initialValidRangeKm !== null ? rangeKmToDisplayValue(initialValidRangeKm, distanceUnit) : '',
  );
  const [manualRangeUnit, setManualRangeUnit] = useState<DistanceUnit>(distanceUnit);
  const [manualRangeBadInput, setManualRangeBadInput] = useState<boolean>(false);
  const [departureLocal, setDepartureLocal] = useState<string>(() => defaultDepartureLocalValue());
  const [weatherResult, setWeatherResult] = useState<RouteWeatherResult | null>(null);
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);

  // RM-301 state
  const [savedPacks, setSavedPacks] = useState<OfflineRoutePackage[]>(() => listOfflinePacks());
  const [storageSummary, setStorageSummary] = useState<OfflineStorageSummary>(() => getOfflineStorageSummary());
  const [browserEstimate, setBrowserEstimate] = useState<{ usageBytes: number; quotaBytes: number } | null>(null);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [offlineStopsScopeChoice, setOfflineStopsScopeChoice] = useState<{
    key: string;
    scope: OfflineStopsScope;
  } | null>(null);
  const [openRideKey, setOpenRideKey] = useState<string | null>(null);
  const rideModeOpen = openRideKey === rideKey;
  const [gpsActive, setGpsActive] = useState<boolean>(false);
  const [gpsPos, setGpsPos] = useState<LatLng | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsTimestamp, setGpsTimestamp] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [audioCues, setAudioCues] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const watchRef = useRef<{ geo: Geolocation; id: number | null } | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const lastAlertMsRef = useRef<number>(0);

  const displayedManualRangeInput =
    manualRangeUnit !== distanceUnit && manualRangeKm !== null && Number.isFinite(manualRangeKm)
      ? rangeKmToDisplayValue(manualRangeKm, distanceUnit)
      : manualRangeInput;

  useLayoutEffect(() => {
    if (manualRangeUnit === distanceUnit) return;
    if (manualRangeKm !== null && Number.isFinite(manualRangeKm)) {
      setManualRangeInput(rangeKmToDisplayValue(manualRangeKm, distanceUnit));
    }
    setManualRangeUnit(distanceUnit);
  }, [distanceUnit, manualRangeKm, manualRangeUnit]);

  useLayoutEffect(() => {
    alternativesCacheRef.current.clear();
    setSavedPlans(loadSavedRidePlans(planScopeId));
  }, [planScopeId]);

  const clearStopsDebounce = useCallback(() => {
    if (stopsDebounceRef.current !== null) {
      window.clearTimeout(stopsDebounceRef.current);
      stopsDebounceRef.current = null;
    }
  }, []);

  const resetStops = useCallback(() => {
    clearStopsDebounce();
    stopsGeneration.current++;
    setStopsState(null);
    setStopsLoading(false);
    setSelectedStopId(null);
  }, [clearStopsDebounce]);

  useEffect(() => clearStopsDebounce, [clearStopsDebounce]);

  const persistedManualRangeKm =
    !manualRangeBadInput && isValidManualRangeKm(manualRangeKm) ? manualRangeKm : null;

  useEffect(() => {
    const prev = lastSavedPrefsRef.current;
    const patch: Partial<RoutePreferences> = {};

    if (selectedLayers !== prev.selectedLayers) {
      patch.selectedLayers = selectedLayers;
    }
    if (itineraryOnly !== prev.itineraryOnly) {
      patch.itineraryOnly = itineraryOnly;
    }
    const currentAddedIds = addedStopState.key === rideKey ? addedStopState.ids : EMPTY_STOP_IDS;
    if (currentAddedIds !== prev.addedIds) {
      patch.addedIds = currentAddedIds;
    }
    const currentAddedLayers = addedStopState.key === rideKey ? addedStopState.layers : EMPTY_STOP_LAYERS;
    if (currentAddedLayers !== prev.addedLayers) {
      patch.addedLayers = currentAddedLayers;
    }
    const currentDismissedIds = dismissedStopState.key === rideKey ? dismissedStopState.ids : EMPTY_STOP_IDS;
    if (currentDismissedIds !== prev.dismissedIds) {
      patch.dismissedIds = currentDismissedIds;
    }
    if (persistedManualRangeKm !== prev.manualRangeKm) {
      patch.manualRangeKm = persistedManualRangeKm;
    }

    if (Object.keys(patch).length === 0) {
      setPrefsSaveStatus((status) => (status === 'error' ? 'idle' : status));
      return;
    }

    const ok = patchRoutePreferences(rideKey, patch);
    if (ok) {
      lastSavedPrefsRef.current = {
        selectedLayers: patch.selectedLayers ?? prev.selectedLayers,
        itineraryOnly: patch.itineraryOnly ?? prev.itineraryOnly,
        addedIds: patch.addedIds ?? prev.addedIds,
        addedLayers: patch.addedLayers ?? prev.addedLayers,
        dismissedIds: patch.dismissedIds ?? prev.dismissedIds,
        manualRangeKm: 'manualRangeKm' in patch ? persistedManualRangeKm : prev.manualRangeKm,
      };
    }
    setPrefsSaveStatus(ok ? 'saved' : 'error');
  }, [rideKey, selectedLayers, itineraryOnly, addedStopState, dismissedStopState, persistedManualRangeKm]);

  const resetWeather = useCallback(() => {
    weatherGeneration.current++;
    setWeatherResult(null);
    setWeatherLoading(false);
  }, []);

  useEffect(() => {
    setCachedGeometry(null);
    setOfflineError(null);
    // Avoid duplicate loadRouteRoadCache when RouteDetails already passes calculatedRoad.
    if (hasExternalRoadProp) {
      return undefined;
    }
    if (route.id && forwardWaypointsRef.current.length >= 2) {
      const controller = new AbortController();
      loadRouteRoadCache(route.id, forwardWaypointsRef.current, { signal: controller.signal })
        .then((cached) => {
          if (!controller.signal.aborted && cached?.geometry?.length) {
            setCachedGeometry(cached.geometry);
          }
        })
        .catch(() => {
          // Ignore cache miss cleanly.
        });
      return () => controller.abort();
    }
    return undefined;
  }, [route.id, baseWaypointsKey, hasExternalRoadProp]);

  useEffect(() => {
    void estimateNavigatorStorage().then((est) => {
      if (est) setBrowserEstimate(est);
    });
  }, [storageSummary.count]);

  const orientedCachedGeometry = useMemo(
    () => (reversed && cachedGeometry ? [...cachedGeometry].reverse() : cachedGeometry),
    [reversed, cachedGeometry],
  );

  const resolvedTrack = useMemo(
    () =>
      resolveOfflineTrackSource({
        route,
        provenance,
        calculatedRoad: hasExternalRoadProp ? calculatedRoad : null,
        cachedGeometry: hasExternalRoadProp ? null : orientedCachedGeometry,
      }),
    [route, provenance, hasExternalRoadProp, calculatedRoad, orientedCachedGeometry],
  );

  const effectiveTrackPoints = resolvedTrack.trackPoints;
  const trackKey = useMemo(() => JSON.stringify(effectiveTrackPoints), [effectiveTrackPoints]);
  const baseTrackKey = useMemo(
    () => JSON.stringify(reversed ? [...effectiveTrackPoints].reverse() : effectiveTrackPoints),
    [effectiveTrackPoints, reversed],
  );
  useLayoutEffect(() => {
    resetStops();
    return () => {
      stopsGeneration.current++;
    };
  }, [routeBaseKey, baseTrackKey, route.distanceKm, route.durationMinutes, resetStops]);
  useLayoutEffect(() => {
    resetWeather();
    return () => {
      weatherGeneration.current++;
    };
  }, [routeKey, trackKey, route.distanceKm, route.durationMinutes, reversed, resetWeather]);

  const conditionNowMs = useConditionClock(conditions);

  const publicPackConditions = useMemo(
    () => filterPublicConditionsForOfflinePack(conditions, conditionNowMs),
    [conditions, conditionNowMs],
  );

  const packConditionsMeta = useMemo(
    () =>
      resolveOfflineConditionsStatus({
        conditions,
        supported: conditionsSupported,
        loading: conditionsLoading,
        error: conditionsError,
      }),
    [conditions, conditionsSupported, conditionsLoading, conditionsError],
  );

  const resolvedOrigin = useMemo<{ label: string; coords: LatLng } | null>(() => {
    if (originPreset === 'active') {
      return activeLocation ? { label: activeLocation.label, coords: activeLocation.coords } : { label: 'Peoria, AZ', coords: { lat: 33.5806, lng: -112.2374 } };
    }
    if (originPreset === 'route-start') {
      return { label: `${normalizeDisplayText(route.shortTitle || route.title)} start`, coords: route.startPoint };
    }
    if (originPreset === 'custom') {
      return lookupLocalPlace(customOriginQuery);
    }
    return lookupLocalPlace(originPreset);
  }, [originPreset, activeLocation, route.shortTitle, route.title, route.startPoint, customOriginQuery]);

  // Unit changes only reformat results. Catalog hydration and fresh object identities
  // must not interrupt a request or reset the regeneration cycle.
  const loopInputsKey = JSON.stringify([
    planScopeId, routeKey, reversed, route.direction,
    originPreset, resolvedOrigin?.label, resolvedOrigin?.coords.lat, resolvedOrigin?.coords.lng,
    timeBudgetMinutes, terrainPref, roadPref,
    activeBike && [
      activeBike.id, activeBike.name, activeBike.rangeKm, activeBike.skill,
      [...activeBike.terrain].sort(),
    ],
  ]);

  useLayoutEffect(() => {
    setPlanResult(null);
    setPlanNotice(null);
    setVariantOffset(0);
    setExcludedPlanIds([]);
    setPlanLoading(false);
    return () => {
      planAbortRef.current?.abort();
      planAbortRef.current = null;
    };
  }, [loopInputsKey]);

  const handlePlanRide = useCallback(
    async (regenerate = false) => {
      if (!resolvedOrigin) {
        notify('Enter a valid city, Arizona ZIP code, or lat,lng starting point.');
        return;
      }
      planAbortRef.current?.abort();
      const controller = new AbortController();
      planAbortRef.current = controller;

      const nextOffset = regenerate ? variantOffset + 1 : 0;
      const nextExcluded = regenerate && planResult
        ? [...new Set([...excludedPlanIds, ...planResult.plans.map((p) => p.routeId)])]
        : [];

      setPlanLoading(true);
      setPlanNotice(null);
      try {
        let candidatePool: RouteItem[] = [];
        let notice: PlanNoticeState | null = null;

        if (live && db) {
          const client = db;
          const radiusKm = computePlannerSearchRadiusKm(timeBudgetMinutes);
          // Only push `paved` into the RPC because `mixed`/`gravel` can match `dirt`-tagged routes of another surface.
          const rpcSurface = terrainPref === 'paved' ? 'paved' : 'all';
          const cacheKey = `${resolvedOrigin.coords.lat.toFixed(3)},${resolvedOrigin.coords.lng.toFixed(3)}:${radiusKm}:${rpcSurface}`;

          let localResult = alternativesCacheRef.current.get(cacheKey);
          if (!localResult) {
            try {
              localResult = await loadLocalAlternativeRoutes(client, {
                origin: resolvedOrigin.coords,
                radiusKm,
                surface: rpcSurface,
                limit: PLANNER_ALTERNATIVES_LIMIT,
                signal: controller.signal,
              });
              if (controller.signal.aborted) return;
              if (localResult.source !== 'unavailable') {
                alternativesCacheRef.current.set(cacheKey, localResult);
              }
            } catch {
              if (controller.signal.aborted) return;
              localResult = { routes: [], source: 'unavailable', total: 0, truncated: false };
              notice = { kind: 'text', message: 'Could not load nearby catalog alternatives right now — planning from this route only.' };
            }
          }

          if (localResult.source === 'unavailable' && !notice) {
            notice = { kind: 'text', message: 'Nearby route search is unavailable on this backend — planning from this route only.' };
          } else if (localResult.truncated) {
            notice = { kind: 'truncated', shown: localResult.routes.length, total: localResult.total, radiusKm };
          }

          // Never rely on scoped `state.routes` as catalog in live mode.
          candidatePool = mergeRoutesById([route], localResult.routes);

          const toHydrate = selectPlannerCandidatesForHydration({
            routes: candidatePool,
            origin: resolvedOrigin.coords,
            timeBudgetMinutes,
            activeBike,
            terrainPreference: terrainPref,
            roadPreference: roadPref,
            excludeRouteIds: nextExcluded,
            variantOffset: nextOffset,
            maxCandidates: MAX_HYDRATED_ROAD_CACHE_CANDIDATES,
          });

          if (toHydrate.length > 0) {
            const hydrated = await hydrateRouteRoadCaches(client, toHydrate, {
              maxCandidates: MAX_HYDRATED_ROAD_CACHE_CANDIDATES,
              signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            const hydratedById = new Map(hydrated.map((item) => [item.id, item]));
            candidatePool = candidatePool.map((item) => hydratedById.get(item.id) ?? item);

            // Persist hydrated road caches in the origin cache so Regenerate skips redundant queries.
            if (localResult.source !== 'unavailable') {
              alternativesCacheRef.current.set(cacheKey, {
                ...localResult,
                routes: localResult.routes.map((item) => hydratedById.get(item.id) ?? item),
              });
            }
          }
        } else {
          candidatePool = state.routes;
        }

        const result = await planMyRideWithRouting(
          {
            origin: resolvedOrigin.coords,
            originLabel: resolvedOrigin.label,
            timeBudgetMinutes,
            activeBike,
            terrainPreference: terrainPref,
            roadPreference: roadPref,
            existingRoutes: candidatePool,
            excludeRouteIds: nextExcluded,
            variantOffset: nextOffset,
            maxResults: 3,
            distanceUnit,
          },
          { signal: controller.signal },
        );
        if (controller.signal.aborted || result.aborted) return;
        setVariantOffset(nextOffset);
        setExcludedPlanIds(result.exhaustedVariations ? [] : nextExcluded);
        setPlanNotice(notice);
        setPlanResult(result);
      } catch {
        if (controller.signal.aborted) return;
        setPlanNotice({ kind: 'text', message: 'Could not plan a loop right now. Please try again.' });
      } finally {
        if (planAbortRef.current === controller) {
          planAbortRef.current = null;
          setPlanLoading(false);
        }
      }
    },
    [resolvedOrigin, variantOffset, planResult, excludedPlanIds, timeBudgetMinutes, activeBike, terrainPref, roadPref, route, state.routes, distanceUnit, notify],
  );

  const handleExportReadyGpx = (plan: PlannedRideLoop) => {
    const exported = buildReadyPlannedLoopGpx(plan, distanceUnit);
    if (!exported.ok) {
      notify(exported.reasons[0] ?? 'This loop is not verified for ready GPX export.');
      return;
    }
    downloadTextFile(
      sanitizeGpxFilename(exported.filenameHint),
      exported.gpxXml,
      'application/gpx+xml;charset=utf-8',
    );
  };

  const handleSavePlannedLoop = (plan: PlannedRideLoop) => {
    const next = saveRidePlan(plan, planScopeId);
    setSavedPlans(next);
    notify(`Saved "${plan.title}" loop plan to this device.`);
  };

  const handleDeleteSavedPlan = (planId: string) => {
    setSavedPlans(removeSavedRidePlan(planId, planScopeId));
  };

  const handleClearSavedPlans = () => {
    clearSavedRidePlans(planScopeId);
    setSavedPlans([]);
    notify('Cleared saved ride plans on this device.');
  };

  const loadStopsForLayers = useCallback(
    async (layers: StopLayer[]) => {
      clearStopsDebounce();
      const generation = ++stopsGeneration.current;
      if (layers.length === 0) {
        setStopsState(null);
        setStopsLoading(false);
        return;
      }
      const fetchReversed = reversed;
      const fetchDistanceKm = route.distanceKm > 0 ? route.distanceKm : polylineDistanceKm(effectiveTrackPoints);
      const fetchDurationMinutes = route.durationMinutes;
      setStopsLoading(true);
      try {
        const res = await fetchRouteStops(
          effectiveTrackPoints,
          layers,
          route.distanceKm,
          route.durationMinutes,
        );
        if (stopsGeneration.current === generation) {
          setStopsState({
            result: res,
            reversed: fetchReversed,
            distanceKm: fetchDistanceKm,
            durationMinutes: fetchDurationMinutes,
          });
        }
      } catch {
        if (stopsGeneration.current === generation) {
          setStopsState({
            result: {
              status: 'unavailable',
              stops: [],
              fetchedAt: new Date().toISOString(),
              layersRequested: layers,
              error: 'Could not reach OpenStreetMap stop data right now.',
            },
            reversed: fetchReversed,
            distanceKm: fetchDistanceKm,
            durationMinutes: fetchDurationMinutes,
          });
        }
      } finally {
        if (stopsGeneration.current === generation) {
          setStopsLoading(false);
        }
      }
    },
    [clearStopsDebounce, effectiveTrackPoints, route.distanceKm, route.durationMinutes, reversed],
  );

  const toggleStopLayer = (layer: StopLayer) => {
    const nextLayers = selectedLayers.includes(layer)
      ? selectedLayers.filter((item) => item !== layer)
      : [...selectedLayers, layer];
    setSelectedLayers(nextLayers);
    setSelectedStopId(null);
    clearStopsDebounce();
    stopsGeneration.current++;

    if (nextLayers.length === 0) {
      setStopsState(null);
      setStopsLoading(false);
      return;
    }

    if (corridorMapOpen) {
      setStopsLoading(false);
      stopsDebounceRef.current = window.setTimeout(() => {
        stopsDebounceRef.current = null;
        void loadStopsForLayers(nextLayers);
      }, 250);
    } else {
      setStopsState(null);
      setStopsLoading(false);
    }
  };

  const handleLoadStops = async () => {
    await loadStopsForLayers(selectedLayers);
  };

  useEffect(() => {
    if (activeTab !== 'stops' && activeTab !== 'offline') return;
    if (autoFetchedRestoredRef.current) return;
    if (!hasRestoredStopChoices) return;
    if (selectedLayers.length === 0) return;
    autoFetchedRestoredRef.current = true;
    void loadStopsForLayers(selectedLayers);
  }, [activeTab, hasRestoredStopChoices, selectedLayers, loadStopsForLayers]);

  const layersAlreadyLoaded = (layers: readonly StopLayer[]): boolean => {
    if (layers.length === 0) return true;
    if (!stopsResult || stopsResult.status === 'unavailable') return false;
    return layers.every((layer) => stopsResult.layersRequested.includes(layer));
  };

  const handleToggleCorridorMap = () => {
    if (corridorMapOpen) {
      clearStopsDebounce();
      setCorridorMapOpen(false);
      return;
    }
    setCorridorMapOpen(true);
    if (selectedLayers.length > 0 && !stopsLoading && !layersAlreadyLoaded(selectedLayers)) {
      void loadStopsForLayers(selectedLayers);
    }
  };

  const handleShowStopOnMap = (id: string) => {
    // An explicit Show on map for an unchosen stop must reveal its marker.
    if (!itineraryIds.includes(id)) setItineraryOnly(false);
    setCorridorMapOpen(true);
    setSelectedStopId(id);
    window.setTimeout(() => {
      corridorMapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 0);
  };

  const handleLoadFuel = () => {
    const nextLayers: StopLayer[] = selectedLayers.includes('fuel')
      ? selectedLayers
      : ['fuel', ...selectedLayers];
    if (!selectedLayers.includes('fuel')) {
      setSelectedStopId(null);
      setSelectedLayers(nextLayers);
    }
    void loadStopsForLayers(nextLayers);
  };

  const manualRangeMinDisplay = distanceUnit === 'mi'
    ? Math.ceil((MANUAL_RANGE_MIN_KM / KM_PER_MILE) * 10) / 10
    : MANUAL_RANGE_MIN_KM;
  const manualRangeMaxDisplay = distanceUnit === 'mi'
    ? Math.floor((MANUAL_RANGE_MAX_KM / KM_PER_MILE) * 10) / 10
    : MANUAL_RANGE_MAX_KM;

  const formattedPlanNotice = useMemo<string | null>(() => {
    if (!planNotice) return null;
    if (planNotice.kind === 'truncated') {
      return `Showing matches from the closest ${planNotice.shown} of ${planNotice.total} routes within ${formatDistance(planNotice.radiusKm, distanceUnit, 0)}.`;
    }
    return planNotice.message;
  }, [planNotice, distanceUnit]);

  const formattedPlanResult = useMemo<RidePlanResult | null>(() => {
    if (!planResult) return null;
    return {
      ...planResult,
      plans: planResult.plans.map((plan) => reformatPlannedLoopForUnit(plan, distanceUnit)),
    };
  }, [planResult, distanceUnit]);

  const manualRangeValidationError = useMemo<string | null>(() => {
    const trimmed = displayedManualRangeInput.trim();
    if (manualRangeBadInput) {
      return `Enter a valid number between ${manualRangeMinDisplay} and ${manualRangeMaxDisplay.toLocaleString()} ${distanceUnit}.`;
    }
    if (!trimmed) return null;
    if (manualRangeKm === null || !Number.isFinite(manualRangeKm)) {
      return `Enter a valid number between ${manualRangeMinDisplay} and ${manualRangeMaxDisplay.toLocaleString()} ${distanceUnit}.`;
    }
    if (manualRangeKm < MANUAL_RANGE_MIN_KM || manualRangeKm > MANUAL_RANGE_MAX_KM) {
      return `Enter a range between ${manualRangeMinDisplay} and ${manualRangeMaxDisplay.toLocaleString()} ${distanceUnit}.`;
    }
    return null;
  }, [displayedManualRangeInput, manualRangeBadInput, manualRangeKm, manualRangeMinDisplay, manualRangeMaxDisplay, distanceUnit]);

  const handleManualRangeChange = (raw: string, isBadInput = false) => {
    setManualRangeBadInput(isBadInput);
    setManualRangeInput(raw);
    setManualRangeUnit(distanceUnit);
    const trimmed = raw.trim();
    if (isBadInput || !trimmed) {
      setManualRangeKm(null);
      return;
    }
    if (!STRICT_NUMBER_RE.test(trimmed)) {
      setManualRangeKm(null);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setManualRangeKm(null);
      return;
    }
    setManualRangeKm(distanceUnit === 'mi' ? parsed * KM_PER_MILE : parsed);
  };

  const hasManualRangeEntry = manualRangeBadInput || displayedManualRangeInput.trim().length > 0;
  const effectiveBikeRangeKm = useMemo<number | null>(() => {
    if (hasManualRangeEntry) {
      if (
        manualRangeKm !== null &&
        Number.isFinite(manualRangeKm) &&
        manualRangeKm >= MANUAL_RANGE_MIN_KM &&
        manualRangeKm <= MANUAL_RANGE_MAX_KM
      ) {
        return manualRangeKm;
      }
      return null;
    }
    if (activeBike && Number.isFinite(activeBike.rangeKm) && activeBike.rangeKm > 0) return activeBike.rangeKm;
    return null;
  }, [hasManualRangeEntry, manualRangeKm, activeBike]);

  const fuelDistanceDiscrepancy = useMemo(
    () =>
      checkFuelTrackDistanceDiscrepancy({
        storedDistanceKm: route.distanceKm,
        trackPoints: effectiveTrackPoints,
        trackSource: resolvedTrack.source,
      }),
    [route.distanceKm, effectiveTrackPoints, resolvedTrack.source],
  );

  const addedStopIds = useMemo<string[]>(
    () => (addedStopState.key === rideKey ? addedStopState.ids : []),
    [addedStopState, rideKey],
  );
  const addedStopLayers = useMemo<Record<string, StopLayer>>(
    () => (addedStopState.key === rideKey ? addedStopState.layers : {}),
    [addedStopState, rideKey],
  );
  const dismissedStopIds = useMemo<string[]>(
    () => (dismissedStopState.key === rideKey ? dismissedStopState.ids : []),
    [dismissedStopState, rideKey],
  );

  const enabledStops = useMemo<RouteStop[]>(() => {
    if (!stopsResult || stopsResult.stops.length === 0) return [];
    const active = new Set(selectedLayers);
    return stopsResult.stops.filter((s) => active.has(s.layer));
  }, [stopsResult, selectedLayers]);

  const dismissedStopIdSet = useMemo(() => new Set(dismissedStopIds), [dismissedStopIds]);

  const visibleStops = useMemo<RouteStop[]>(() => {
    if (enabledStops.length === 0) return [];
    return enabledStops.filter((s) => !dismissedStopIdSet.has(s.id));
  }, [enabledStops, dismissedStopIdSet]);

  const hiddenCount = useMemo<number>(() => {
    if (enabledStops.length === 0 || dismissedStopIdSet.size === 0) return 0;
    return enabledStops.filter((s) => dismissedStopIdSet.has(s.id)).length;
  }, [enabledStops, dismissedStopIdSet]);

  const selectedStops = useMemo<RouteStop[]>(() => {
    if (addedStopIds.length === 0 || visibleStops.length === 0) return [];
    const byId = new Map(visibleStops.map((s) => [s.id, s]));
    const picked: RouteStop[] = [];
    const seen = new Set<string>();
    for (const id of addedStopIds) {
      if (seen.has(id)) continue;
      const stop = byId.get(id);
      if (stop) {
        seen.add(id);
        picked.push(stop);
      }
    }
    return picked;
  }, [addedStopIds, visibleStops]);

  const itinerary = useMemo<CorridorItinerary>(
    () => buildCorridorItinerary(effectiveTrackPoints, route.waypoints, route.distanceKm, selectedStops),
    [effectiveTrackPoints, route.waypoints, route.distanceKm, selectedStops],
  );

  const itineraryIds = useMemo<string[]>(
    () => itinerary.rows.map((row) => row.stop.id),
    [itinerary.rows],
  );

  const availableStops = useMemo<RouteStop[]>(() => {
    if (visibleStops.length === 0) return [];
    const chosen = new Set(itineraryIds);
    return visibleStops.filter((s) => !chosen.has(s.id));
  }, [visibleStops, itineraryIds]);

  const { suspendedSelectedCount, suspendedLayerNames, missingSelectedIds } = useMemo(() => {
    const activeLayers = new Set(selectedLayers);
    const enabledById = new Map(enabledStops.map((s) => [s.id, s]));
    const suspendedLayers = new Set<StopLayer>();
    let suspendedCount = 0;
    const missing: string[] = [];

    for (const id of addedStopIds) {
      const knownLayer = addedStopLayers[id] ?? enabledById.get(id)?.layer;
      if (knownLayer && !activeLayers.has(knownLayer)) {
        suspendedCount += 1;
        suspendedLayers.add(knownLayer);
        continue;
      }
      if (
        !stopsLoading &&
        stopsResult &&
        (stopsResult.status === 'ok' || stopsResult.status === 'empty') &&
        knownLayer &&
        stopsResult.layersRequested.includes(knownLayer) &&
        !enabledById.has(id)
      ) {
        missing.push(id);
      }
    }

    return {
      suspendedSelectedCount: suspendedCount,
      suspendedLayerNames: Array.from(suspendedLayers).map((layer) => STOP_LAYER_META[layer].label),
      missingSelectedIds: missing,
    };
  }, [addedStopIds, addedStopLayers, selectedLayers, enabledStops, stopsLoading, stopsResult]);

  const hasValidTrack = useMemo(() => {
    if (effectiveTrackPoints.length < 2) return false;
    return effectiveTrackPoints.every(
      (p) =>
        p &&
        typeof p.lat === 'number' &&
        typeof p.lng === 'number' &&
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lng) &&
        Math.abs(p.lat) <= 90 &&
        Math.abs(p.lng) <= 180,
    );
  }, [effectiveTrackPoints]);

  const canExportItinerary =
    !stopsLoading &&
    missingSelectedIds.length === 0 &&
    hasValidTrack &&
    !fuelDistanceDiscrepancy;

  const handleAddStop = useCallback(
    (id: string) => {
      const stop = visibleStops.find((s) => s.id === id) ?? stopsResult?.stops.find((s) => s.id === id);
      setAddedStopState((prev) => {
        const baseIds = prev.key === rideKey ? prev.ids : [];
        const baseLayers = prev.key === rideKey ? prev.layers : {};
        const nextIds = baseIds.includes(id) ? baseIds : [...baseIds, id];
        const nextLayers = stop ? { ...baseLayers, [id]: stop.layer } : baseLayers;
        return { key: rideKey, ids: nextIds, layers: nextLayers };
      });
      setDismissedStopState((prev) => {
        const baseIds = prev.key === rideKey ? prev.ids : [];
        if (!baseIds.includes(id)) return prev.key === rideKey ? prev : { key: rideKey, ids: [] };
        return { key: rideKey, ids: baseIds.filter((item) => item !== id) };
      });
    },
    [rideKey, visibleStops, stopsResult],
  );

  const handleRemoveStop = useCallback(
    (id: string) => {
      setAddedStopState((prev) => {
        const baseIds = prev.key === rideKey ? prev.ids : [];
        const baseLayers = prev.key === rideKey ? prev.layers : {};
        const nextLayers = { ...baseLayers };
        delete nextLayers[id];
        return { key: rideKey, ids: baseIds.filter((item) => item !== id), layers: nextLayers };
      });
      setDismissedStopState((prev) => {
        const baseIds = prev.key === rideKey ? prev.ids : [];
        return { key: rideKey, ids: baseIds.includes(id) ? baseIds : [...baseIds, id] };
      });
      setSelectedStopId((prev) => (prev === id ? null : prev));
    },
    [rideKey],
  );

  const handleDismissStop = useCallback(
    (id: string) => {
      setAddedStopState((prev) => {
        const baseIds = prev.key === rideKey ? prev.ids : [];
        if (!baseIds.includes(id)) return prev.key === rideKey ? prev : { key: rideKey, ids: [], layers: {} };
        const baseLayers = prev.key === rideKey ? prev.layers : {};
        const nextLayers = { ...baseLayers };
        delete nextLayers[id];
        return { key: rideKey, ids: baseIds.filter((item) => item !== id), layers: nextLayers };
      });
      setDismissedStopState((prev) => {
        const baseIds = prev.key === rideKey ? prev.ids : [];
        return { key: rideKey, ids: baseIds.includes(id) ? baseIds : [...baseIds, id] };
      });
      setSelectedStopId((prev) => (prev === id ? null : prev));
    },
    [rideKey],
  );

  const handleRestoreStops = useCallback(() => {
    setDismissedStopState({ key: rideKey, ids: [] });
  }, [rideKey]);

  const handleClearItinerary = useCallback(() => {
    setAddedStopState({ key: rideKey, ids: [], layers: {} });
  }, [rideKey]);

  const handleAddAllStops = useCallback(() => {
    if (availableStops.length === 0) return;
    setAddedStopState((prev) => {
      const baseIds = prev.key === rideKey ? prev.ids : [];
      const baseLayers = prev.key === rideKey ? prev.layers : {};
      const nextIds = [...baseIds];
      const seen = new Set(baseIds);
      const nextLayers = { ...baseLayers };
      for (const stop of availableStops) {
        if (!seen.has(stop.id)) {
          seen.add(stop.id);
          nextIds.push(stop.id);
        }
        nextLayers[stop.id] = stop.layer;
      }
      return { key: rideKey, ids: nextIds, layers: nextLayers };
    });
  }, [rideKey, availableStops]);

  const fuelLoaded = Boolean(
    selectedLayers.includes('fuel') &&
    stopsResult &&
    stopsResult.layersRequested.includes('fuel') &&
    (stopsResult.status === 'ok' || stopsResult.status === 'empty'),
  );

  const fuelPlan = useMemo<FuelPlan>(
    () => planItineraryFuel(route.distanceKm, effectiveBikeRangeKm, visibleStops, fuelLoaded, itinerary),
    [route.distanceKm, effectiveBikeRangeKm, visibleStops, fuelLoaded, itinerary],
  );

  const recommendedStopIds = useMemo<string[]>(() => {
    if (fuelDistanceDiscrepancy || manualRangeValidationError) return [];
    if (fuelPlan.status !== 'refuel') return [];
    return fuelPlan.legs
      .map((leg) => leg.stop?.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  }, [fuelDistanceDiscrepancy, manualRangeValidationError, fuelPlan]);

  const missingRecommendedStopIds = useMemo<string[]>(() => {
    if (recommendedStopIds.length === 0) return [];
    const chosen = new Set(itineraryIds);
    const visibleIds = new Set(visibleStops.map((s) => s.id));
    const seen = new Set<string>();
    const missing: string[] = [];
    for (const id of recommendedStopIds) {
      if (chosen.has(id) || seen.has(id) || !visibleIds.has(id)) continue;
      seen.add(id);
      missing.push(id);
    }
    return missing;
  }, [recommendedStopIds, itineraryIds, visibleStops]);

  const handleAddRecommendedFuel = useCallback(() => {
    if (missingRecommendedStopIds.length === 0) return;
    const stopById = new Map(visibleStops.map((s) => [s.id, s]));
    setAddedStopState((prev) => {
      const baseIds = prev.key === rideKey ? prev.ids : [];
      const baseLayers = prev.key === rideKey ? prev.layers : {};
      const nextIds = [...baseIds];
      const seen = new Set(baseIds);
      const nextLayers = { ...baseLayers };
      for (const id of missingRecommendedStopIds) {
        if (!seen.has(id)) {
          seen.add(id);
          nextIds.push(id);
        }
        const stop = stopById.get(id);
        if (stop) {
          nextLayers[id] = stop.layer;
        }
      }
      return { key: rideKey, ids: nextIds, layers: nextLayers };
    });
    setDismissedStopState((prev) => {
      const baseIds = prev.key === rideKey ? prev.ids : [];
      const toAdd = new Set(missingRecommendedStopIds);
      if (!baseIds.some((id) => toAdd.has(id))) {
        return prev.key === rideKey ? prev : { key: rideKey, ids: [] };
      }
      return { key: rideKey, ids: baseIds.filter((id) => !toAdd.has(id)) };
    });
  }, [rideKey, missingRecommendedStopIds, visibleStops]);

  const departureIso = parseLocalDeparture(departureLocal);
  const handleLoadWeather = async () => {
    if (!departureIso) return;
    const generation = ++weatherGeneration.current;
    setWeatherLoading(true);
    try {
      const res = await fetchRouteWeather(
        effectiveTrackPoints,
        route.distanceKm,
        route.durationMinutes,
        departureIso,
      );
      if (weatherGeneration.current === generation) {
        setWeatherResult(res);
      }
    } finally {
      if (weatherGeneration.current === generation) {
        setWeatherLoading(false);
      }
    }
  };

  const [offlineStatus, setOfflineStatus] = useState<OfflineReadiness>('checking');
  const readinessRequest = useRef<AbortController | null>(null);
  const refreshReadiness = useCallback((repair = false) => {
    readinessRequest.current?.abort();
    const request = new AbortController();
    readinessRequest.current = request;
    setOfflineStatus('checking');
    void checkOfflineReadiness(offlineWorkerContainer(), request.signal, repair).then((status) => {
      if (!request.signal.aborted) setOfflineStatus(status);
    });
  }, []);

  useEffect(() => {
    if (activeTab !== 'offline') {
      setOfflineStatus('checking');
      return;
    }
    const workers = offlineWorkerContainer();
    const check = () => refreshReadiness();
    check();
    window.addEventListener('focus', check);
    workers?.addEventListener('controllerchange', check);
    return () => {
      window.removeEventListener('focus', check);
      workers?.removeEventListener('controllerchange', check);
      readinessRequest.current?.abort();
    };
  }, [activeTab, refreshReadiness]);

  const currentSavedPack = useMemo(
    () => savedPacks.find((p) => p.routeId === route.id) ?? null,
    [savedPacks, route.id],
  );

  const savedPackStops = useMemo<RouteStop[]>(
    () => (currentSavedPack && Array.isArray(currentSavedPack.stops) ? currentSavedPack.stops : []),
    [currentSavedPack],
  );

  const itineraryStops = useMemo<RouteStop[]>(
    () => itinerary.rows.map((row) => row.stop),
    [itinerary.rows],
  );

  const offlineStopsScope: OfflineStopsScope =
    offlineStopsScopeChoice?.key === rideKey
      ? offlineStopsScopeChoice.scope
      : addedStopIds.length > 0
        ? 'selected'
        : 'all';

  const offlineStopsScopeLabel =
    offlineStopsScope === 'selected'
      ? 'Your stops'
      : offlineStopsScope === 'all'
        ? 'All loaded stops'
        : 'No stops';

  const offlineStopsToSave = useMemo<RouteStop[]>(() => {
    if (offlineStopsScope === 'none') return [];
    if (offlineStopsScope === 'selected') return itineraryStops;
    return visibleStops;
  }, [offlineStopsScope, itineraryStops, visibleStops]);

  const unresolvedSelectedCount = useMemo(() => {
    if (addedStopIds.length === 0) return 0;
    const chosen = new Set(itineraryIds);
    return new Set(addedStopIds.filter((id) => !chosen.has(id))).size;
  }, [addedStopIds, itineraryIds]);

  const offlineSelectionGuard = useMemo<string | null>(() => {
    if (offlineStopsScope === 'none') return null;
    if (stopsLoading) {
      return 'Stops are still loading. Wait for them to finish or choose No stops.';
    }
    if (stopsResult?.status === 'unavailable') {
      return 'Stop data is unavailable. Retry stops or choose No stops.';
    }
    if (suspendedSelectedCount > 0) {
      return `${suspendedSelectedCount} selected stop${suspendedSelectedCount === 1 ? '' : 's'} hidden because ${suspendedLayerNames.join(', ')} ${suspendedLayerNames.length === 1 ? 'is' : 'are'} off. Turn ${suspendedLayerNames.length === 1 ? 'it' : 'them'} back on or choose No stops.`;
    }
    if (missingSelectedIds.length > 0) {
      return `${missingSelectedIds.length} selected stop${missingSelectedIds.length === 1 ? '' : 's'} missing from the latest refresh. Review selections or choose No stops.`;
    }
    if (unresolvedSelectedCount > 0) {
      return `${unresolvedSelectedCount} selected stop${unresolvedSelectedCount === 1 ? '' : 's'} not loaded yet. Load stops, review selections, or choose No stops.`;
    }
    if (offlineStopsScope === 'selected' && itineraryStops.length === 0) {
      return 'No stops are selected. Select stops or choose No stops.';
    }
    if (savedPackStops.length > 0 && offlineStopsToSave.length === 0) {
      return `${savedPackStops.length} stop${savedPackStops.length === 1 ? '' : 's'} already saved here. Load stops before updating or choose No stops to clear them.`;
    }
    return null;
  }, [
    offlineStopsScope,
    stopsLoading,
    stopsResult,
    suspendedSelectedCount,
    suspendedLayerNames,
    missingSelectedIds,
    unresolvedSelectedCount,
    itineraryStops.length,
    savedPackStops.length,
    offlineStopsToSave.length,
  ]);

  const packStopsMismatch = useMemo(() => {
    if (!currentSavedPack) return false;
    if (!Array.isArray(currentSavedPack.stops)) return true;
    if (currentSavedPack.stops.length !== offlineStopsToSave.length) return true;
    return currentSavedPack.stops.some((stop, idx) => !stop || stop.id !== offlineStopsToSave[idx]?.id);
  }, [currentSavedPack, offlineStopsToSave]);

  const showOfflineRetryStops =
    offlineStopsScope !== 'none' &&
    (stopsResult?.status === 'unavailable' ||
      stopsResult?.status === 'empty' ||
      (unresolvedSelectedCount > 0 && selectedLayers.length > 0));

  const showOfflineLoadStops =
    offlineStopsScope === 'all' &&
    !stopsResult &&
    selectedLayers.length > 0 &&
    !stopsLoading &&
    !showOfflineRetryStops;

  const showOfflineFixLayers =
    offlineStopsScope !== 'none' &&
    (Boolean(offlineSelectionGuard) ||
      suspendedSelectedCount > 0 ||
      missingSelectedIds.length > 0 ||
      selectedLayers.length === 0 ||
      stopsResult?.status === 'unavailable' ||
      stopsResult?.status === 'empty');

  const handleDownloadOfflinePack = () => {
    if (offlineSelectionGuard) {
      setOfflineError(offlineSelectionGuard);
      return;
    }
    setOfflineError(null);
    const freshConditions = filterPublicConditionsForOfflinePack(conditions, Date.now());
    const pack = buildOfflineRoutePackage({
      reversed,
      route: offlineElevation ? {
        ...route,
        elevationGainFt: offlineElevation.elevationGainFt,
        peakElevationFt: offlineElevation.peakElevationFt,
      } : route,
      terrainEstimate: offlineElevation?.terrainEstimate,
      directUsgsTerrain: offlineElevation?.directUsgsTerrain,
      terrainSource: offlineElevation?.terrainSource,
      provenance,
      trackPoints: effectiveTrackPoints,
      trackSource: resolvedTrack.source,
      stops: offlineStopsToSave,
      conditions: freshConditions,
      conditionsStatus: packConditionsMeta.status,
      conditionsNote: packConditionsMeta.note,
    });
    const saved = saveOfflinePack(pack);
    setStorageSummary(saved.summary);
    if (!saved.ok) {
      setOfflineError(saved.error ?? 'Could not save offline package.');
      return;
    }
    setSavedPacks(listOfflinePacks());
    refreshReadiness();
    notify(`Saved offline package for ${normalizeDisplayText(route.shortTitle || route.title)}${reversed ? ' (reversed)' : ''} (${formatBytes(saved.pack?.sizeBytes ?? 0)}).`);
  };

  const handleDeletePack = (routeId: string) => {
    const summary = deleteOfflinePack(routeId);
    setStorageSummary(summary);
    setSavedPacks(listOfflinePacks());
  };

  const handleClearAllPacks = () => {
    const summary = clearAllOfflinePacks();
    setStorageSummary(summary);
    setSavedPacks([]);
    notify('Cleared all offline route packages from this browser.');
  };

  const packDirectionMismatch = useMemo(
    () =>
      currentSavedPack
        ? (typeof currentSavedPack.savedReversed === 'boolean' && currentSavedPack.savedReversed !== reversed) ||
          isPackReversedRelativeToCurrent(currentSavedPack, route.waypoints, effectiveTrackPoints)
        : false,
    [currentSavedPack, route.waypoints, effectiveTrackPoints, reversed],
  );

  const newlyBlocked = packDirectionMismatch &&
    (route.direction === 'one_way' || provenance?.direction === 'one_way');

  const blockedSavedDirection = newlyBlocked || currentSavedPack?.blockedOneWay === true;
  const useSavedPack = Boolean(currentSavedPack && !packDirectionMismatch && !blockedSavedDirection);
  const [flagFailed, setFlagFailed] = useState(false);
  useEffect(() => {
    if (!newlyBlocked || !currentSavedPack || currentSavedPack.blockedOneWay) return;
    if (flagReversedOneWayPack(currentSavedPack)) {
      setSavedPacks(listOfflinePacks());
    } else {
      setFlagFailed(true);
    }
  }, [newlyBlocked, currentSavedPack]);

  const googleMapsAreaUrl = useMemo(
    () => (currentSavedPack ? offlineMapAreaUrl(currentSavedPack.trackPoints) : null),
    [currentSavedPack],
  );

  const stopGpsWatch = useCallback(() => {
    const watch = watchRef.current;
    watchRef.current = null;
    lastAlertMsRef.current = 0;
    setGpsActive(false);
    setGpsPos(null);
    setGpsAccuracy(null);
    setGpsTimestamp(null);
    setGpsError(null);
    if (watch && watch.id !== null) {
      try {
        watch.geo.clearWatch(watch.id);
      } catch {
        // Detached callbacks are ignored even if the provider fails to stop.
      }
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // Ignore release errors.
      }
      wakeLockRef.current = null;
    }
    setWakeLockActive(false);
  }, []);

  const startGpsWatch = useCallback(() => {
    stopGpsWatch();
    const fail = (code?: number) => {
      stopGpsWatch();
      setGpsError(
        code === 1
          ? 'Location permission denied. Enable location access in browser settings or use the downloaded GPX.'
          : 'GPS signal unavailable. Move to clearer sky view and tap Retry GPS.',
      );
    };
    try {
      const geo = typeof navigator !== 'undefined' && navigator.geolocation;
      if (!geo) {
        setGpsError('Geolocation is not supported on this device/browser.');
        return;
      }
      const watch = { geo, id: null as number | null };
      watchRef.current = watch;
      setGpsActive(true);
      let lastTimestamp = 0;
      const id = geo.watchPosition(
        ({ coords, timestamp }) => {
          if (watchRef.current !== watch) return;
          const now = Date.now();
          if (!coords || !Number.isFinite(coords.latitude) || Math.abs(coords.latitude) > 90
            || !Number.isFinite(coords.longitude) || Math.abs(coords.longitude) > 180
            || !Number.isFinite(coords.accuracy) || coords.accuracy < 0
            || !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > now) {
            fail();
            return;
          }
          if (timestamp < lastTimestamp) return;
          lastTimestamp = timestamp;
          setGpsPos({ lat: coords.latitude, lng: coords.longitude });
          setGpsAccuracy(coords.accuracy);
          setGpsTimestamp(timestamp);
          setNowTick(now);
        },
        (err) => {
          if (watchRef.current === watch) fail(err.code);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      );
      // An immediate error can detach the watch before registration returns.
      if (watchRef.current === watch) watch.id = id;
      else geo.clearWatch(id);
    } catch {
      fail();
    }
  }, [stopGpsWatch]);

  const toggleWakeLock = async () => {
    if (wakeLockActive) {
      await releaseWakeLock();
      return;
    }
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock?.request) {
      notify('Screen Wake Lock is not supported in this browser.');
      return;
    }
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
      setWakeLockActive(true);
    } catch {
      notify('Could not acquire Screen Wake Lock (check battery saver mode).');
    }
  };

  useLayoutEffect(() => {
    if (!rideModeOpen) {
      setOpenRideKey(null);
      return;
    }
    const timer = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => {
      window.clearInterval(timer);
      stopGpsWatch();
      void releaseWakeLock();
    };
  }, [rideModeOpen, stopGpsWatch, releaseWakeLock]);

  const rideTrack = useSavedPack && currentSavedPack ? currentSavedPack.trackPoints : effectiveTrackPoints;
  const rideWarning = useSavedPack && currentSavedPack ? currentSavedPack.trackWarning : resolvedTrack.trackWarning;
  const rideWaypoints = useSavedPack && currentSavedPack ? currentSavedPack.waypoints : route.waypoints;
  const rideStops = useSavedPack && currentSavedPack ? savedPackStops : offlineStopsToSave;

  const rideGuidance = useMemo(() => {
    if (!rideModeOpen) return null;
    const savedText =
      useSavedPack && currentSavedPack && typeof currentSavedPack.roadNotes === 'string'
        ? currentSavedPack.roadNotes.trim()
        : '';
    if (savedText) {
      return {
        heading: 'Saved road guidance',
        ...splitRideGuidance(savedText),
      };
    }
    const guidance = reviewedRoadGuidance(route);
    const returnNotice = !useSavedPack && !resolvedTrack.isFallback
      ? trackReturnNotice(rideTrack, guidance?.text, distanceUnit)
      : '';
    const liveText = [returnNotice, route.roadNotes, guidance?.text]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .join('\n\n')
      .trim();
    if (!liveText) return null;
    return {
      heading: 'Road guidance',
      ...splitRideGuidance(liveText),
    };
  }, [rideModeOpen, useSavedPack, currentSavedPack, route, rideTrack, resolvedTrack.isFallback, distanceUnit]);

  const rideProgress = useMemo(
    () =>
      evaluateRideProgress({
        position: gpsPos,
        accuracyMeters: gpsAccuracy,
        fixTimestampMs: gpsTimestamp,
        nowMs: nowTick,
        trackPoints: rideTrack,
        waypoints: rideWaypoints,
        offCourseThresholdMeters: DEFAULT_OFF_COURSE_METERS,
      }),
    [gpsPos, gpsAccuracy, gpsTimestamp, nowTick, rideTrack, rideWaypoints],
  );

  const showTelemetry = rideModeOpen && gpsActive && rideProgress.gpsStatus === 'ok';
  const offCourse = showTelemetry && rideProgress.isOffCourse;

  useEffect(() => {
    if (!audioCues || !offCourse) return;
    const now = Date.now();
    if (now - lastAlertMsRef.current < 15_000) return;
    lastAlertMsRef.current = now;
    playOffCourseTone();
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([180, 90, 180]);
      } catch {
        // Ignore vibrate failures.
      }
    }
  }, [audioCues, offCourse]);

  return (
    <section className="panel re-root" aria-label="Ride planning, stops, weather, and offline tools">
      <div className="re-header">
        <div className="re-title-group">
          <span className="re-eyebrow">Rider Toolkit</span>
          <h2 className="re-title">Plan, Fuel &amp; Offline Ride</h2>
        </div>
        <div className="re-bike-pill" title="Active motorcycle from Garage">
          <Bike size={14} aria-hidden="true" />
          {activeBike ? (
            <span>
              <strong>{activeBike.name}</strong> · {formatDistance(activeBike.rangeKm, distanceUnit, 0)} range · {activeBike.skill}
            </span>
          ) : (
            <span>No active bike — usable without a garage</span>
          )}
        </div>
      </div>

      <div className="re-tabs" role="tablist" aria-label="Ride toolkit sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'planner'}
          className={`re-tab${activeTab === 'planner' ? ' active' : ''}`}
          onClick={() => setActiveTab('planner')}
        >
          <Compass size={15} aria-hidden="true" />
          Plan my ride
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'stops'}
          className={`re-tab${activeTab === 'stops' ? ' active' : ''}`}
          onClick={() => setActiveTab('stops')}
        >
          <Fuel size={15} aria-hidden="true" />
          Fuel, stops &amp; weather
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'offline'}
          className={`re-tab${activeTab === 'offline' ? ' active' : ''}`}
          onClick={() => setActiveTab('offline')}
        >
          <WifiOff size={15} aria-hidden="true" />
          Offline &amp; Ride Mode
        </button>
      </div>

      {/* RM-202: Plan my ride */}
      {activeTab === 'planner' && (
        <div className="re-panel-body" role="tabpanel" aria-label="Plan my ride">
          <div className="re-form-grid">
            <div className="field">
              <label htmlFor="re-origin-select">Start location</label>
              <select
                id="re-origin-select"
                className="select"
                value={originPreset}
                onChange={(e) => setOriginPreset(e.target.value)}
              >
                {ORIGIN_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            {originPreset === 'custom' && (
              <div className="field">
                <label htmlFor="re-origin-custom">AZ city, ZIP, or lat,lng</label>
                <input
                  id="re-origin-custom"
                  type="text"
                  className="input"
                  value={customOriginQuery}
                  onChange={(e) => setCustomOriginQuery(e.target.value)}
                  placeholder="Peoria, AZ or 33.58,-112.24"
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="re-time-budget">Time budget</label>
              <select
                id="re-time-budget"
                className="select"
                value={timeBudgetMinutes}
                onChange={(e) => setTimeBudgetMinutes(Number(e.target.value))}
              >
                <option value={60}>1 hour</option>
                <option value={120}>2 hours</option>
                <option value={180}>3 hours</option>
                <option value={240}>4 hours</option>
                <option value={360}>6 hours</option>
                <option value={480}>8 hours</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="re-terrain-pref">Terrain</label>
              <select
                id="re-terrain-pref"
                className="select"
                value={terrainPref}
                onChange={(e) => setTerrainPref(e.target.value as TerrainPreference)}
              >
                <option value="any">Any terrain</option>
                <option value="paved">Paved only</option>
                <option value="mixed">Mixed</option>
                <option value="gravel">Gravel / dirt</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="re-road-pref">Road preference</label>
              <select
                id="re-road-pref"
                className="select"
                value={roadPref}
                onChange={(e) => setRoadPref(e.target.value as RoadPreference)}
              >
                <option value="any">Any style</option>
                <option value="scenic">Scenic</option>
                <option value="curves">Curves</option>
                <option value="backcountry">Backcountry</option>
                <option value="touring">Touring</option>
              </select>
            </div>
          </div>

          <div className="re-actions-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={planLoading}
              onClick={() => void handlePlanRide(false)}
            >
              <Compass size={14} aria-hidden="true" />
              {planLoading ? 'Routing connectors…' : 'Suggest up to 3 loops'}
            </button>
            <a href="/faq#plan-peoria-loop" target="_blank" rel="noopener noreferrer"
              className="btn btn-ghost btn-sm" aria-label="How loops work (opens in a new tab)">
              How loops work <ExternalLink size={14} aria-hidden="true" />
            </a>
            {planResult && planResult.eligibleCount > 1 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={planLoading}
                onClick={() => void handlePlanRide(true)}
              >
                <RefreshCw size={14} aria-hidden="true" />
                Regenerate
              </button>
            )}
            <span className="re-meta-muted">
              Routes outbound &amp; return connectors via OSRM when available. Straight-line fallbacks are never marked verified or exported as ready GPX.
            </span>
          </div>

          {formattedPlanNotice && (
            <div className="re-timestamp" role="status">
              {formattedPlanNotice}
            </div>
          )}

          {formattedPlanResult && formattedPlanResult.routingMessage && (
            formattedPlanResult.routingStatus === 'unavailable' || formattedPlanResult.routingStatus === 'partial' || formattedPlanResult.routingStatus === 'not_run' ? (
              <div className="notice notice-warn" role="status">
                <strong>
                  {formattedPlanResult.routingStatus === 'partial'
                    ? 'Partial road routing:'
                    : 'Road routing unavailable:'}
                </strong>{' '}
                {formattedPlanResult.routingMessage}
              </div>
            ) : (
              <div className="re-timestamp" role="status">
                {formattedPlanResult.routingMessage}
                {formattedPlanResult.routedAt ? ` · Checked ${new Date(formattedPlanResult.routedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}
              </div>
            )
          )}

          {formattedPlanResult && formattedPlanResult.noMatchReason && (
            <div className="notice notice-warn" role="status">
              <strong style={{ display: 'block', color: 'var(--ink)' }}>No matching loops found</strong>
              <span>{formattedPlanResult.noMatchReason}</span>
              {formattedPlanResult.closestOption && (
                <div style={{ marginTop: '0.35rem', fontSize: '0.8rem' }}>
                  Closest route: <strong>{formattedPlanResult.closestOption.title}</strong> ({formatDuration(formattedPlanResult.closestOption.totalMinutes)} · {formatDistance(formattedPlanResult.closestOption.totalDistanceKm, distanceUnit)}) — {formattedPlanResult.closestOption.reason}
                </div>
              )}
            </div>
          )}

          {formattedPlanResult && formattedPlanResult.exhaustedVariations && (
            <p className="re-meta-muted" role="status">
              You have cycled through all {formattedPlanResult.eligibleCount} matching loop(s) — showing top picks again.
            </p>
          )}

          {formattedPlanResult && formattedPlanResult.plans.length > 0 && (
            <div className="re-card-grid">
              {formattedPlanResult.plans.map((plan) => (
                <article key={plan.id} className="re-card">
                  <div className="re-card-head">
                    <div>
                      <h3 className="re-card-title">{normalizeDisplayText(plan.title)}</h3>
                      <div className="re-card-sub">
                        {normalizeDisplayText(plan.region)} · {plan.surface} · {plan.difficulty}
                      </div>
                    </div>
                    <span
                      className={`re-badge ${
                        plan.gpxReady ? 're-badge-ok' : 're-badge-warn'
                      }`}
                    >
                      {plan.gpxReady
                        ? plan.pathStatus === 'verified_track'
                          ? 'Verified + routed'
                          : 'Road + routed'
                        : plan.pathStatus === 'verified_track' || plan.pathStatus === 'saved_road'
                          ? 'Est. connectors'
                          : isTrailRoute(plan)
                            ? 'Unverified trail'
                            : 'Approx corridor'}
                    </span>
                  </div>

                  <div className="re-metrics">
                    <div>
                      <div className="re-metric-label">Total time</div>
                      <div className="re-metric-val">{formatDuration(plan.totalMinutes)}</div>
                    </div>
                    <div>
                      <div className="re-metric-label">Total dist</div>
                      <div className="re-metric-val">{formatDistance(plan.totalDistanceKm, distanceUnit, 0)}</div>
                    </div>
                    <div>
                      <div className="re-metric-label">
                        {plan.connectorProvider === 'OSRM'
                          ? 'Connectors (OSRM)'
                          : plan.connectorProvider === 'none'
                            ? 'Connectors'
                            : plan.connectorProvider === 'mixed'
                              ? 'Connectors (mixed)'
                              : 'Connectors (est.)'}
                      </div>
                      <div className="re-metric-val">{formatDistance(plan.outboundKm + plan.returnKm, distanceUnit, 0)}</div>
                    </div>
                  </div>

                  <div className="re-meta-muted tabular">
                    Out: {formatDistance(plan.outboundKm, distanceUnit)} ({formatDuration(plan.outboundMinutes)}, {plan.outboundConnectorStatus === 'routed' ? 'OSRM' : plan.outboundConnectorStatus === 'not_needed' ? 'none' : 'est.'}) · Ride: {formatDistance(plan.routeDistanceKm, distanceUnit)} ({formatDuration(plan.routeDurationMinutes)}) · Back: {formatDistance(plan.returnKm, distanceUnit)} ({formatDuration(plan.returnMinutes)}, {plan.returnConnectorStatus === 'routed' ? 'OSRM' : plan.returnConnectorStatus === 'not_needed' ? 'none' : 'est.'})
                  </div>

                  {plan.compatibilityNotes.length > 0 && (
                    <ul className="re-notes-list">
                      {plan.compatibilityNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  )}

                  {plan.warnings.length > 0 && (
                    <ul className="re-notes-list warn">
                      {plan.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  )}

                  <div className="re-actions-row">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSavePlannedLoop(plan)}>
                      <Save size={14} aria-hidden="true" />
                      Save plan
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={!plan.gpxReady}
                      title={
                        plan.gpxReady
                          ? 'Export ready GPX with routed connectors and verified/saved route geometry'
                          : plan.gpxBlockedReasons.join(' ')
                      }
                      onClick={() => handleExportReadyGpx(plan)}
                    >
                      <Download size={14} aria-hidden="true" />
                      {plan.gpxReady ? 'Ready GPX' : 'GPX blocked'}
                    </button>
                  </div>
                  {!plan.gpxReady && plan.gpxBlockedReasons.length > 0 && (
                    <p className="re-meta-muted">
                      Ready GPX blocked: {plan.gpxBlockedReasons[0]}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}

          {savedPlans.length > 0 && (
            <div className="re-subsection">
              <div className="re-actions-row" style={{ justifyContent: 'space-between' }}>
                <h3 className="re-subtitle">Saved loop plans ({savedPlans.length})</h3>
                <button type="button" className="btn btn-ghost btn-sm" onClick={handleClearSavedPlans}>
                  Clear saved plans
                </button>
              </div>
              {savedPlans.map((sp) => (
                <div key={sp.id} className="re-saved-row">
                  <div>
                    <strong>{normalizeDisplayText(sp.title)}</strong>{' '}
                    <span className="re-meta-muted">
                      from {sp.originLabel} · {formatDuration(sp.totalMinutes)} · {formatDistance(sp.totalDistanceKm, distanceUnit)}
                      {sp.gpxReady === true
                        ? ' · routed'
                        : sp.connectorsVerified === false
                          ? ' · est. connectors'
                          : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleDeleteSavedPlan(sp.id)}
                    aria-label={`Remove saved plan ${sp.title}`}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* RM-203: Fuel, stops & weather */}
      {activeTab === 'stops' && (
        <div className="re-panel-body" role="tabpanel" aria-label="Fuel, stops and weather">
          <div className="re-subsection" style={{ borderTop: 'none', paddingTop: 0 }}>
            <h3 className="re-subtitle">
              <MapPin size={15} aria-hidden="true" />
              Optional corridor layers
            </h3>
            <p
              className="re-meta-muted"
              role="status"
              aria-live="polite"
              style={prefsSaveStatus === 'error' ? { color: 'var(--accent)', margin: 0 } : { margin: 0 }}
            >
              {prefsSaveStatus === 'error'
                ? 'Not saved in this browser — storage unavailable. Changes apply for this session only.'
                : prefsSaveStatus === 'saved'
                  ? 'Saved in this browser.'
                  : hasAnyRestoredPrefs
                    ? 'Restored from this browser.'
                    : 'Stop choices autosave in this browser.'}
            </p>
            <div className="re-layer-toggles">
              {STOP_LAYERS.map((layer) => {
                const active = selectedLayers.includes(layer);
                return (
                  <button
                    key={layer}
                    type="button"
                    className={`re-layer-chip${active ? ' active' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleStopLayer(layer)}
                  >
                    {STOP_LAYER_META[layer].label}
                  </button>
                );
              })}
            </div>

            <div className="re-actions-row">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={stopsLoading || selectedLayers.length === 0}
                onClick={() => void handleLoadStops()}
              >
                {stopsLoading ? 'Loading stops…' : 'Load selected stops'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-expanded={corridorMapOpen}
                onClick={handleToggleCorridorMap}
              >
                <MapPin size={14} aria-hidden="true" />
                {corridorMapOpen ? 'Hide corridor map' : 'Show corridor map'}
              </button>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <label htmlFor="re-manual-range" className="re-meta-muted">
                  Override range ({distanceUnit}):
                </label>
                <input
                  id="re-manual-range"
                  type="number"
                  min={manualRangeMinDisplay}
                  max={manualRangeMaxDisplay}
                  step="any"
                  aria-invalid={manualRangeValidationError !== null}
                  className="input"
                  style={{ width: 96, padding: '0.35rem 0.5rem' }}
                  value={displayedManualRangeInput}
                  onChange={(e) => handleManualRangeChange(e.target.value, e.target.validity?.badInput === true)}
                  placeholder={activeBike ? rangeKmToDisplayValue(activeBike.rangeKm, distanceUnit) : (distanceUnit === 'mi' ? 'e.g. 150' : 'e.g. 240')}
                />
              </div>
            </div>
            {manualRangeValidationError ? (
              <p className="re-meta-muted" role="alert" style={{ color: 'var(--danger, #ff453a)', marginTop: '0.25rem' }}>
                {manualRangeValidationError}
              </p>
            ) : (
              initialValidRangeKm !== null &&
              isValidManualRangeKm(manualRangeKm) && (
                <p className="re-meta-muted" style={{ marginTop: '0.25rem' }}>
                  Restored range override applies instead of your bike range until cleared.
                </p>
              )
            )}

            {stopsResult && (
              <div className="re-timestamp">
                Stop data fetched: {new Date(stopsResult.fetchedAt).toLocaleString()} · Source: OpenStreetMap Overpass API
              </div>
            )}

            {stopsResult?.status === 'unavailable' && (
              <div className="notice notice-warn" role="status">
                <strong>Stop data unavailable:</strong> {stopsResult.error}
              </div>
            )}

            {corridorMapOpen && (
              <div ref={corridorMapRef}>
                <label className="re-actions-row" style={{ cursor: 'pointer', minHeight: '2.75rem' }}>
                  <input
                    type="checkbox"
                    checked={itineraryOnly}
                    onChange={event => {
                      setItineraryOnly(event.target.checked);
                      if (event.target.checked && selectedStopId && !itineraryIds.includes(selectedStopId)) {
                        setSelectedStopId(null);
                      }
                    }}
                  />
                  <span>Your stops only</span>
                </label>
                <CorridorMap
                  itineraryOnly={itineraryOnly}
                  track={effectiveTrackPoints}
                  stops={visibleStops}
                  layers={selectedLayers}
                  unit={distanceUnit}
                  selectedId={selectedStopId}
                  onSelect={setSelectedStopId}
                  recommendedIds={recommendedStopIds}
                  itineraryIds={itineraryIds}
                  onAdd={handleAddStop}
                  onRemove={handleRemoveStop}
                  loading={stopsLoading}
                  unavailable={stopsResult?.status === 'unavailable'}
                />
              </div>
            )}
          </div>

          <div className="re-subsection">
            {fuelDistanceDiscrepancy ? (
              <div className="notice notice-warn" role="alert">
                <strong>Fuel plan paused:</strong> Stored route distance (
                {formatDistance(fuelDistanceDiscrepancy.storedDistanceKm, distanceUnit, 1)}) does not match the{' '}
                {resolvedTrack.source === 'preserved_gpx' ? 'preserved GPX track' : 'saved road track'} (
                {formatDistance(fuelDistanceDiscrepancy.trackDistanceKm, distanceUnit, 1)}). Verify the actual track
                and confirm fuel stops and range before riding.
              </div>
            ) : manualRangeValidationError ? (
              <p className="notice notice-warn" role="alert">{manualRangeValidationError}</p>
            ) : (
              <>
                {itinerary.rows.length > 0 && (
                  <p className="re-meta-muted" role="status">
                    Includes {itinerary.rows.length} selected detour stop{itinerary.rows.length === 1 ? '' : 's'} (estimated total{' '}
                    {formatDistance(itinerary.totalKm, distanceUnit, 1)} with straight-line offsets).
                  </p>
                )}
                <FuelPlanPanel
                  plan={fuelPlan}
                  distanceKm={itinerary.totalKm}
                  rangeKm={effectiveBikeRangeKm}
                  unit={distanceUnit}
                  stops={itinerary.rows.length ? [] : visibleStops}
                  loaded={fuelLoaded}
                  loading={stopsLoading}
                  onShowStop={handleShowStopOnMap}
                  onLoadFuel={handleLoadFuel}
                />
              </>
            )}
          </div>

          {suspendedSelectedCount > 0 && (
            <div className="notice notice-warn" role="status">
              <strong>{suspendedSelectedCount} chosen stop{suspendedSelectedCount === 1 ? '' : 's'} suspended:</strong>{' '}
              Disabled layer{suspendedLayerNames.length === 1 ? '' : 's'} ({suspendedLayerNames.join(', ')}) are hidden and excluded from the trip. Re-enable to include.
            </div>
          )}

          {missingSelectedIds.length > 0 && !stopsLoading && (
            <div className="notice notice-warn" role="alert">
              <strong>{missingSelectedIds.length} previously selected stop{missingSelectedIds.length === 1 ? '' : 's'} missing:</strong>{' '}
              Not returned by the latest enabled stop refresh. Export is paused until you remove or clear them.
            </div>
          )}

          {(visibleStops.length > 0 || itinerary.rows.length > 0 || hiddenCount > 0) && (
            <div className="re-subsection">
              {missingRecommendedStopIds.length > 0 && (
                <div
                  className="notice notice-warn re-actions-row"
                  role="status"
                  style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}
                >
                  <span>
                    <strong>
                      {missingRecommendedStopIds.length} recommended fuel stop{missingRecommendedStopIds.length === 1 ? '' : 's'} not in itinerary.
                    </strong>{' '}
                    Add {missingRecommendedStopIds.length === 1 ? 'it' : 'them'} to include fuel stops in your Google Maps links and KML export.
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleAddRecommendedFuel}
                  >
                    <Fuel size={14} aria-hidden="true" />
                    {missingRecommendedStopIds.length === 1
                      ? 'Add recommended fuel stop'
                      : `Add ${missingRecommendedStopIds.length} recommended fuel stops`}
                  </button>
                </div>
              )}
              <CorridorItineraryPanel
                title={normalizeDisplayText(route.title)}
                track={effectiveTrackPoints}
                itinerary={itinerary}
                unit={distanceUnit}
                available={availableStops}
                hiddenCount={hiddenCount}
                onAdd={handleAddStop}
                onRemove={handleRemoveStop}
                onDismiss={handleDismissStop}
                onRestore={handleRestoreStops}
                onClear={handleClearItinerary}
                onShow={handleShowStopOnMap}
                onAddAll={handleAddAllStops}
                recommendedIds={recommendedStopIds}
                canExport={canExportItinerary}
              />
            </div>
          )}

          {stopsResult?.status === 'empty' && selectedLayers.length > 0 && (
            <p className="re-meta-muted" role="status">
              No mapped stops returned within {formatDistance(15, distanceUnit, 0)} of this corridor for the selected layers.
            </p>
          )}

          <div className="re-subsection">
            <h3 className="re-subtitle">
              <CloudSun size={15} aria-hidden="true" />
              Weather along ride (at ETA)
            </h3>
            <div className="re-actions-row">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                <label htmlFor="re-departure" className="re-meta-muted">
                  Departure:
                </label>
                <input
                  id="re-departure"
                  type="datetime-local"
                  className="input"
                  style={{ width: 'auto', padding: '0.35rem 0.5rem' }}
                  value={departureLocal}
                  required
                  aria-invalid={!departureIso}
                  onChange={(e) => {
                    resetWeather();
                    setDepartureLocal(e.target.value);
                  }}
                />
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={weatherLoading || !departureIso}
                onClick={() => void handleLoadWeather()}
              >
                {weatherLoading ? 'Loading forecast…' : 'Load forecast along ride'}
              </button>
            </div>

            {!departureIso && <p className="re-meta-muted" role="status">Enter a valid local departure date and time.</p>}
            {weatherResult && (
              <>
                <div className="re-timestamp">
                  Forecast fetched: {new Date(weatherResult.fetchedAt).toLocaleString()} · {weatherResult.sourceLabel}
                </div>
                {weatherResult.error && (
                  <div className="notice notice-warn" role="status">
                    {weatherResult.error}
                  </div>
                )}
                {!weatherResult.error && weatherResult.status === 'partial' && (
                  <div className="notice notice-warn" role="status">
                    Some checkpoints could not be loaded — check individual cards below.
                  </div>
                )}
                <div className="re-weather-grid">
                  {weatherResult.checkpoints.map((cp) => (
                    <div key={cp.index} className="re-weather-card">
                      <strong>{cp.label}</strong>
                      <div className="re-timestamp">
                        ETA: {new Date(cp.etaIso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {formatDistance(cp.distanceAlongKm, distanceUnit)}
                      </div>
                      {cp.status === 'ok' ? (
                        <>
                          <div className="re-weather-temp">{formatTemperature(cp.temperatureC, distanceUnit)}</div>
                          <div>{cp.summary}</div>
                          <div className="re-meta-muted tabular">
                            Wind: {formatWindSpeed(cp.windSpeedKmh, distanceUnit)} (gusts {formatWindSpeed(cp.windGustKmh, distanceUnit)}) · Precip: {cp.precipProbability ?? '—'}%
                          </div>
                          {cp.forecastTime && (
                            <div className="re-timestamp">Slot: {new Date(cp.forecastTime).toLocaleString()}</div>
                          )}
                        </>
                      ) : (
                        <div className="re-meta-muted">
                          Unavailable ({cp.reason ?? cp.summary})
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* RM-301: Offline downloads & Ride Mode */}
      {activeTab === 'offline' && (
        <div className="re-panel-body" role="tabpanel" aria-label="Offline downloads and Ride Mode">
          <p className="re-meta-muted">
            Save the track, GPX, chosen stops and dated notices in the same browser profile you will ride with. Avoid private tabs. Ride Mode shows a schematic map. Download street maps separately.
          </p>
          <div className="re-actions-row" style={{ alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: '0 1 16rem', minWidth: '12rem' }}>
              <label htmlFor="re-offline-stops-scope">Stops to save</label>
              <select
                id="re-offline-stops-scope"
                className="select"
                value={offlineStopsScope}
                onChange={(e) =>
                  setOfflineStopsScopeChoice({
                    key: rideKey,
                    scope: e.target.value as OfflineStopsScope,
                  })
                }
              >
                <option value="selected">Your stops ({itineraryStops.length})</option>
                <option value="all">All loaded stops ({visibleStops.length})</option>
                <option value="none">No stops</option>
              </select>
            </div>
            {(showOfflineLoadStops || showOfflineRetryStops || showOfflineFixLayers) && (
              <div className="re-actions-row">
                {showOfflineLoadStops && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void loadStopsForLayers(selectedLayers)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Load stops
                  </button>
                )}
                {showOfflineRetryStops && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={stopsLoading || selectedLayers.length === 0}
                    onClick={() => void loadStopsForLayers(selectedLayers)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    {stopsLoading ? 'Loading stops…' : 'Retry stops'}
                  </button>
                )}
                {showOfflineFixLayers && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveTab('stops')}
                  >
                    <MapPin size={14} aria-hidden="true" />
                    Manage stops &amp; layers
                  </button>
                )}
              </div>
            )}
          </div>
          {!offlineSelectionGuard && (
            <p className="re-meta-muted" role="status">
              {offlineStopsScope === 'selected'
                ? `Will save ${offlineStopsToSave.length} selected stop${offlineStopsToSave.length === 1 ? '' : 's'} in route order.`
                : offlineStopsScope === 'all'
                  ? `Will save ${offlineStopsToSave.length} loaded stop${offlineStopsToSave.length === 1 ? '' : 's'}.`
                  : 'Will save 0 stops.'}
            </p>
          )}
          <div className="re-actions-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={Boolean(offlineSelectionGuard)}
              onClick={handleDownloadOfflinePack}
            >
              <Download size={14} aria-hidden="true" />
              {currentSavedPack
                ? packDirectionMismatch
                  ? 'Update offline package (current direction)'
                  : 'Update offline package'
                : 'Download offline package'}
            </button>
            {currentSavedPack && googleMapsAreaUrl && (
              <a
                href={googleMapsAreaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
                style={{ borderColor: 'var(--course)', color: 'var(--ink)' }}
              >
                <ExternalLink size={14} aria-hidden="true" />
                Open area in Google Maps
              </a>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setOpenRideKey(rideKey)}
            >
              <Navigation size={14} aria-hidden="true" />
              Enter Ride Mode
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const pack = useSavedPack && currentSavedPack
                  ? currentSavedPack
                  : buildOfflineRoutePackage({
                      route,
                      provenance,
                      trackPoints: effectiveTrackPoints,
                      trackSource: resolvedTrack.source,
                      stops: offlineStopsToSave,
                      conditions: filterPublicConditionsForOfflinePack(conditions, Date.now()),
                      conditionsStatus: packConditionsMeta.status,
                      conditionsNote: packConditionsMeta.note,
                    });
                downloadTextFile(sanitizeGpxFilename(route.title), pack.gpxXml, 'application/gpx+xml;charset=utf-8');
              }}
            >
              <Download size={14} aria-hidden="true" />
              Export GPX
            </button>
          </div>

          {offlineSelectionGuard && (
            <div className="notice notice-warn" role="alert">
              <strong>Offline stop update paused.</strong> {offlineSelectionGuard}
            </div>
          )}

          {useSavedPack && !offlineSelectionGuard && packStopsMismatch && currentSavedPack && (
            <div className="notice notice-warn" role="status">
              <strong>Saved stops differ.</strong>{' '}
              {!Array.isArray(currentSavedPack.stops)
                ? 'Saved stop data could not be read. Update the package to refresh it.'
                : savedPackStops.length !== offlineStopsToSave.length
                  ? `Saved pack has ${savedPackStops.length}. ${offlineStopsScopeLabel} has ${offlineStopsToSave.length}. Update to apply changes.`
                  : `Saved stop list or order differs from ${offlineStopsScopeLabel}. Update to apply changes.`}
            </div>
          )}

          {blockedSavedDirection && flagFailed && (
            <p className="notice notice-warn" role="alert">
              Could not flag the old download in storage. Update or delete it before going offline.
            </p>
          )}
          {packDirectionMismatch && (
            <div className="notice notice-warn" role="status">
              <strong>Saved offline pack direction mismatch:</strong> The package saved in this browser is oriented for the{' '}
              {reversed ? 'forward' : 'reversed'} direction, while you are viewing the{' '}
              {reversed ? 'reversed' : 'forward'} route. Ride Mode and GPX export use the current{' '}
              {reversed ? 'reversed' : 'forward'} direction — update the offline package to save this direction.
            </div>
          )}

          {currentSavedPack && googleMapsAreaUrl && (
            <div
              className="notice"
              role="region"
              aria-label="Optional Google Maps offline area"
              style={{ display: 'grid', gap: '0.35rem', minWidth: 0, overflowWrap: 'anywhere' }}
            >
              <strong style={{ color: 'var(--ink)' }}>Optional street map in Google Maps</strong>
              <p className="re-meta-muted">
                In Google Maps, tap your profile picture → Offline maps → Select your own map. Cover the whole ride, including the approach and return, then tap Download.
              </p>
              <p className="re-meta-muted">
                Long rides may need overlapping areas. Availability varies by region. Keep the GPX for the exact track.
              </p>
            </div>
          )}

          <div className="re-actions-row">
            <div role="status" aria-atomic="true" style={{ flex: '1 1 16rem' }}>
              <strong>{offlineStatusText[offlineStatus]}</strong>
              {offlineStatus === 'ready' && (blockedSavedDirection
                ? ' This saved ride runs against the one-way direction. Update or delete it before going offline.'
                : currentSavedPack
                ? ' This ride is saved in this browser. Keep a separate GPX backup.'
                : ' Download this ride before leaving coverage.')}
              {offlineStatus === 'missing' && ' While online, choose Check again to restore the page. Keep a GPX backup.'}
              {offlineStatus === 'unsupported' && ' Export GPX before leaving coverage. Saved data alone cannot reopen this page offline.'}
              {['uncontrolled', 'timeout', 'unknown'].includes(offlineStatus) &&
                ' Reload while online and check again. Export GPX before leaving coverage.'}
            </div>
            {offlineStatus === 'ready' && currentSavedPack && !blockedSavedDirection && (
              <a
                href={`/offline.html#ride=${encodeURIComponent(currentSavedPack.routeId)}`}
                className="btn btn-secondary btn-sm"
              >
                <WifiOff size={14} aria-hidden="true" />
                Check saved ride
              </a>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => refreshReadiness(true)}>
              <RefreshCw size={14} aria-hidden="true" />
              Check again
            </button>
          </div>

          <div className="re-timestamp" role="status">
            Track source: <strong>{resolvedTrack.label}</strong> ({effectiveTrackPoints.length} pts)
            {' · '}
            {packConditionsMeta.status === 'unavailable'
              ? `Conditions unavailable: ${packConditionsMeta.note}`
              : packConditionsMeta.status === 'loading'
                ? 'Conditions loading — only route guidance notice included until loaded.'
                : packConditionsMeta.status === 'not_provided'
                  ? 'Conditions not provided — only route guidance notice included.'
                  : `${publicPackConditions.length} active public dated condition(s) ready to pack.`}
          </div>

          {resolvedTrack.trackWarning && (
            <div className="notice notice-warn" role="status">{resolvedTrack.trackWarning}</div>
          )}
          {offlineError && (
            <div className="notice notice-warn" role="alert">
              {offlineError}
            </div>
          )}

          <div className="re-subsection">
            <div className="re-actions-row" style={{ justifyContent: 'space-between' }}>
              <h3 className="re-subtitle">
                <HardDrive size={15} aria-hidden="true" />
                Offline storage ({storageSummary.count} pack{storageSummary.count === 1 ? '' : 's'})
              </h3>
              {storageSummary.count > 0 && (
                <button type="button" className="btn btn-danger btn-sm" onClick={handleClearAllPacks}>
                  Clear all packs
                </button>
              )}
            </div>
            <div className="re-storage-bar-wrap" aria-label="Offline storage usage">
              <div className="re-storage-bar-fill" style={{ width: `${storageSummary.percentUsed}%` }} />
            </div>
            <div className="re-timestamp">
              App pack storage: {formatBytes(storageSummary.totalBytes)} / {formatBytes(storageSummary.quotaBytes)} ({storageSummary.percentUsed}%)
              {browserEstimate && browserEstimate.quotaBytes > 0 && (
                <> · Device browser estimate: {formatBytes(browserEstimate.usageBytes)} / {formatBytes(browserEstimate.quotaBytes)}</>
              )}
            </div>

            {savedPacks.length > 0 ? (
              <ul className="re-pack-list">
                {savedPacks.map((pack) => (
                  <li key={pack.routeId} className="re-pack-row">
                    <div>
                      <strong>{normalizeDisplayText(pack.title)}</strong>
                      <div className="re-timestamp">
                        Saved {new Date(pack.downloadedAt).toLocaleString()} · {formatBytes(pack.sizeBytes)} · {pack.trackPoints.length} track pts ({pack.pathStatus.replace('_', ' ')}) · {Array.isArray(pack.stops) ? pack.stops.length : 0} stops · {pack.conditions.length} dated notice(s)
                        {pack.blockedOneWay && <span> · One-way restriction. Update or delete this download.</span>}
                        {pack.routeId === route.id && packDirectionMismatch && (
                          <span> · opposite direction ({reversed ? 'forward' : 'reversed'} saved)</span>
                        )}
                        {pack.trackWarning && <div className="notice notice-warn">{pack.trackWarning}</div>}
                        {pack.conditionsStatus === 'unavailable' && ' · public conditions unavailable'}
                        {pack.conditionsStatus === 'loading' && ' · public conditions were still loading'}
                        {pack.conditionsStatus === 'not_provided' && ' · public conditions not provided'}
                      </div>
                    </div>
                    <div className="re-actions-row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={pack.blockedOneWay || (pack.routeId === route.id && blockedSavedDirection)}
                        onClick={() => downloadTextFile(sanitizeGpxFilename(pack.title), pack.gpxXml, 'application/gpx+xml;charset=utf-8')}
                      >
                        GPX
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDeletePack(pack.routeId)}
                        aria-label={`Delete offline package for ${pack.title}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="re-meta-muted">
                No offline packages saved yet. Downloads are stored per browser profile and include the vector track, GPX, loaded stops, and dated public notices.
              </p>
            )}
          </div>

          <div className="notice" style={{ display: 'grid', gap: '0.45rem' }}>
            <strong style={{ color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <ShieldAlert size={15} aria-hidden="true" />
              Licensing &amp; platform limits
            </strong>
            <p className="re-meta-muted">{OFFLINE_LICENSE_NOTICE}</p>
            <ul className="re-notes-list">
              {OFFLINE_PLATFORM_LIMITS.map((limit, idx) => (
                <li key={idx}>{limit}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Full-screen High-Contrast Ride Mode Overlay */}
      {rideModeOpen && (
        <div className="rm-ride-overlay" role="dialog" aria-modal="true" aria-label={`Ride Mode: ${route.title}`}>
          <div className="rm-ride-topbar">
            <div>
              <h2 className="rm-ride-title">{normalizeDisplayText(route.title)}</h2>
              <div style={{ fontSize: '0.82rem', color: '#d4d4d4' }}>
                {useSavedPack && currentSavedPack
                  ? `Offline pack saved ${new Date(currentSavedPack.downloadedAt).toLocaleDateString()}`
                  : packDirectionMismatch
                    ? `Current ${reversed ? 'reversed' : 'forward'} direction (saved pack is opposite direction)`
                    : 'Live track (download offline pack before losing signal)'}
              </div>
            </div>
            <button type="button" className="rm-ride-btn danger" onClick={() => setOpenRideKey(null)}>
              <X size={18} aria-hidden="true" />
              Exit Ride Mode
            </button>
          </div>

          <div
            className={`rm-ride-banner ${
              offCourse
                ? 'offcourse'
                : rideProgress.gpsStatus === 'lost' || rideProgress.gpsStatus === 'stale' || rideProgress.gpsStatus === 'weak_accuracy' || gpsError
                  ? 'lost'
                  : 'oncourse'
            }`}
            role="status"
            aria-live="assertive"
          >
            {gpsError ? (
              <>
                <AlertTriangle size={18} aria-hidden="true" style={{ marginRight: 8, verticalAlign: 'middle' }} />
                {gpsError}
              </>
            ) : offCourse ? (
              <>
                <AlertTriangle size={18} aria-hidden="true" style={{ marginRight: 8, verticalAlign: 'middle' }} />
                OFF COURSE · {formatShortDistance(rideProgress.crossTrackMeters ?? 0, distanceUnit)} from track · Head {rideProgress.cardinalDirection} ({rideProgress.bearingToTrackDeg}°)
              </>
            ) : rideProgress.gpsStatus === 'lost' ? (
              gpsActive ? 'Waiting for GPS fix — stay stopped safely until signal locks.' : 'GPS paused — tap Start GPS to begin live off-course cues.'
            ) : rideProgress.gpsStatus === 'stale' || rideProgress.gpsStatus === 'weak_accuracy' ? (
              rideProgress.recoveryHint
            ) : (
              `ON COURSE · ${formatShortDistance(rideProgress.crossTrackMeters ?? 0, distanceUnit)} from track`
            )}
          </div>

          {rideGuidance && (
            <section
              className="rm-ride-guidance"
              aria-label={rideGuidance.heading}
            >
              <h3 className="rm-ride-guidance-heading">{rideGuidance.heading}</h3>
              <p className="rm-ride-guidance-text">{rideGuidance.preview}</p>
              {rideGuidance.remainder && (
                <details className="rm-ride-guidance-details">
                  <summary className="rm-ride-guidance-summary">More guidance</summary>
                  <p className="rm-ride-guidance-text">{rideGuidance.remainder}</p>
                </details>
              )}
            </section>
          )}

          <div className="rm-ride-stats">
            <div className="rm-ride-stat">
              <div className="rm-ride-stat-label">Off-track</div>
              <div className="rm-ride-stat-value">
                {showTelemetry && rideProgress.crossTrackMeters !== null ? formatShortDistance(rideProgress.crossTrackMeters, distanceUnit) : '—'}
              </div>
            </div>
            <div className="rm-ride-stat">
              <div className="rm-ride-stat-label">Return bearing</div>
              <div className="rm-ride-stat-value">
                {showTelemetry && rideProgress.cardinalDirection ? `${rideProgress.cardinalDirection} ${rideProgress.bearingToTrackDeg}°` : '—'}
              </div>
            </div>
            <div className="rm-ride-stat">
              <div className="rm-ride-stat-label">Next waypoint</div>
              <div className="rm-ride-stat-value">
                {showTelemetry && rideProgress.distanceToNextWaypointKm !== null ? formatDistance(rideProgress.distanceToNextWaypointKm, distanceUnit, 1) : '—'}
              </div>
            </div>
            <div className="rm-ride-stat">
              <div className="rm-ride-stat-label">GPS health</div>
              <div className="rm-ride-stat-value">
                {showTelemetry && gpsAccuracy !== null ? `±${formatShortDistance(gpsAccuracy, distanceUnit)}` : rideProgress.gpsStatus.toUpperCase()}
              </div>
            </div>
          </div>

          {rideWarning && <div className="notice notice-warn" role="status">{rideWarning}</div>}
          <div className="rm-ride-map-wrap">
            <VectorTrackMap
              trackPoints={rideTrack}
              waypoints={rideWaypoints}
              stops={rideStops}
              userPos={showTelemetry ? gpsPos : null}
              nearestPoint={offCourse ? rideProgress.nearestTrackPoint : null}
            />
          </div>

          <div className="rm-ride-controls">
            <button
              type="button"
              className="rm-ride-btn primary"
              onClick={gpsActive ? stopGpsWatch : startGpsWatch}
            >
              <Navigation size={18} aria-hidden="true" />
              {gpsActive ? 'Pause GPS' : 'Start / Retry GPS'}
            </button>
            <button
              type="button"
              className="rm-ride-btn"
              aria-pressed={audioCues}
              onClick={() => setAudioCues((prev) => !prev)}
            >
              {audioCues ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
              Audio cues: {audioCues ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className="rm-ride-btn"
              aria-pressed={wakeLockActive}
              onClick={() => void toggleWakeLock()}
            >
              Screen lock: {wakeLockActive ? 'AWAKE' : 'AUTO'}
            </button>
            <button
              type="button"
              className="rm-ride-btn"
              onClick={() => {
                const pack = useSavedPack && currentSavedPack
                  ? currentSavedPack
                  : buildOfflineRoutePackage({
                      route,
                      provenance,
                      trackPoints: effectiveTrackPoints,
                      trackSource: resolvedTrack.source,
                      stops: offlineStopsToSave,
                      conditions: filterPublicConditionsForOfflinePack(conditions, Date.now()),
                      conditionsStatus: packConditionsMeta.status,
                      conditionsNote: packConditionsMeta.note,
                    });
                downloadTextFile(sanitizeGpxFilename(route.title), pack.gpxXml, 'application/gpx+xml;charset=utf-8');
              }}
            >
              <Download size={18} aria-hidden="true" />
              Export GPX
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
