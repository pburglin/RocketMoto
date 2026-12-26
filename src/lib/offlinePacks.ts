import { IGN_ELEVATION_SOURCE } from './terrainEstimate.ts';
import { trackReturnNotice } from './trackReturnNotice.ts';
import { reviewedRoadGuidance } from './roadGuidance.ts';
import { haversineKm } from './geo.ts';
import {
  decodeValidatedRouteRoadCache,
  isTrackContinuousWithRoute,
  sanitizeLatLngArray,
  savedTrackWarning,
  type OfflineConditionsStatus,
  type OfflineTrackSourceKind,
} from './offlinePackInputs.ts';
import {
  assessRouteConfidence,
  isValidLatLng,
  isValidTrack,
  normalizeVerificationDate,
  type RouteProvenanceMeta,
} from './routeConfidence.ts';
import {
  extractListedTechSourceHostname,
  formatTechnicalSectionsForGpx,
  getTechnicalDescriptionLimit,
  MAX_TECHNICAL_SECTION_NOTES,
  sanitizeTechDisplayText,
  TECHNICAL_LABEL_MAX_LENGTH,
  TECHNICAL_MILEPOST_MAX_LENGTH,
} from './technicalNotes.ts';
import { buildGpxTrackXml, isTrailRoute, ONE_WAY_ROUTE_WARNING } from './trailFidelity.ts';
import type { PathStatus, StorageLike } from './ridePlanner.ts';
import type { RouteStop } from './stopsWeather.ts';
import type { LatLng, RouteItem } from '../types.ts';

export interface OfflineConditionItem {
  id: string;
  label: string;
  details: string;
  source: 'official' | 'community' | 'route_note';
  reportedAt: string;
  expiresAt?: string;
  startKm?: number;
  endKm?: number;
}

export interface OfflineRoutePackage {
  /** A newer one-way restriction conflicts with this exact downloaded track. */
  blockedOneWay?: boolean;
  savedReversed?: boolean;
  schemaVersion: 1;
  routeId: string;
  title: string;
  region: string;
  surface: RouteItem['surface'];
  difficulty: RouteItem['difficulty'];
  distanceKm: number;
  durationMinutes: number;
  terrainEstimate?: boolean;
  directUsgsTerrain?: boolean;
  terrainSource?: string;
  elevationGainFt: number;
  peakElevationFt: number;
  roadNotes: string;
  pathStatus: PathStatus;
  trackSource?: OfflineTrackSourceKind;
  trackWarning?: string;
  alignmentChecked?: boolean;
  verifiedAt?: string;
  trackPoints: LatLng[];
  waypoints: LatLng[];
  gpxXml: string;
  stops: RouteStop[];
  conditions: OfflineConditionItem[];
  conditionsStatus?: OfflineConditionsStatus;
  conditionsNote?: string;
  licenseNotice: string;
  downloadedAt: string;
  sizeBytes: number;
}

export interface OfflineStorageSummary {
  count: number;
  totalBytes: number;
  quotaBytes: number;
  percentUsed: number;
}

export interface SaveOfflinePackResult {
  ok: boolean;
  pack?: OfflineRoutePackage;
  error?: string;
  summary: OfflineStorageSummary;
}

export type GpsHealthStatus = 'idle' | 'ok' | 'weak_accuracy' | 'stale' | 'lost';

export interface RideProgressEstimate {
  gpsStatus: GpsHealthStatus;
  isOffCourse: boolean;
  crossTrackKm: number | null;
  crossTrackMeters: number | null;
  nearestTrackPoint: LatLng | null;
  bearingToTrackDeg: number | null;
  cardinalDirection: string | null;
  nextWaypointIndex: number;
  distanceToNextWaypointKm: number | null;
  progressPercent: number;
  recoveryHint: string | null;
}

export const OFFLINE_PACKS_INDEX_KEY = 'rocketmoto-offline-packs-index-v1';
export const OFFLINE_PACK_KEY_PREFIX = 'rocketmoto-offline-pack-v1:';
export const OFFLINE_QUOTA_BYTES = 4 * 1024 * 1024; // 4 MB safe localStorage soft cap
export const MAX_SINGLE_PACK_BYTES = 1 * 1024 * 1024; // 1 MB per route package
export const DEFAULT_OFF_COURSE_METERS = 120;
export const GPS_STALE_MS = 30_000;
export const GPS_WEAK_ACCURACY_METERS = 150;
const WORLD_TERRAIN_SOURCE_PREFIX = 'Mapzen Terrain Tiles · estimate ·';
const TERRAIN_SOURCE_MAX_CHARS = 360;

function normalizeTerrainSource(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === IGN_ELEVATION_SOURCE) return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith(WORLD_TERRAIN_SOURCE_PREFIX)) return undefined;
  return trimmed.slice(0, TERRAIN_SOURCE_MAX_CHARS);
}

export const OFFLINE_LICENSE_NOTICE =
  'Packaged vector track, waypoints, GPX, stops, and dated public conditions. OpenStreetMap data © OpenStreetMap contributors (ODbL). Bulk raster tile caching from tile.openstreetmap.org is intentionally disabled to comply with OSM tile usage policy. Private rider notes and account credentials are never stored in offline packages.';

export const OFFLINE_PLATFORM_LIMITS: readonly string[] = [
  'Vector schematic map only — RocketMoto does not bulk-cache raster tiles from tile.openstreetmap.org.',
  'Browser storage is best-effort: iOS Safari may evict site data after extended inactivity or low storage.',
  'Background GPS tracking is throttled when the screen locks or the app is backgrounded in mobile browsers.',
  'Screen Wake Lock is optional and depends on OS/browser support and battery-saver mode.',
  'Always export the GPX track to a dedicated GPS app/device and verify official closures before remote rides.',
];

function utf8Bytes(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length;
}

function sanitizeTechnicalSectionBounds(
  section: unknown,
  maxDistanceKm: number,
): { startKm: number; endKm: number } | null {
  if (!section || typeof section !== 'object') return null;
  if (typeof maxDistanceKm !== 'number' || !Number.isFinite(maxDistanceKm) || maxDistanceKm <= 0) {
    return null;
  }
  const candidate = section as { startKm?: unknown; endKm?: unknown };
  const { startKm, endKm } = candidate;
  if (typeof startKm !== 'number' || typeof endKm !== 'number') return null;
  if (!Number.isFinite(startKm) || !Number.isFinite(endKm)) return null;
  if (startKm < 0 || startKm >= endKm || endKm > maxDistanceKm) return null;
  return { startKm, endKm };
}

function buildTechnicalSectionNotes(
  route: RouteItem,
  provenance: RouteProvenanceMeta | null | undefined,
  reportedAt: string,
): OfflineConditionItem[] {
  const sections = provenance?.technicalSections;
  if (!Array.isArray(sections) || sections.length === 0) return [];
  const sourceHost = extractListedTechSourceHostname(provenance);
  const notes: OfflineConditionItem[] = [];
  for (const section of sections) {
    if (notes.length >= MAX_TECHNICAL_SECTION_NOTES) break;
    if (!section || typeof section !== 'object') continue;
    const label = sanitizeTechDisplayText(section.label, TECHNICAL_LABEL_MAX_LENGTH);
    if (!label) continue;
    const milepost = sanitizeTechDisplayText(section.milepost, TECHNICAL_MILEPOST_MAX_LENGTH);
    const descriptionLimit = getTechnicalDescriptionLimit(sourceHost);
    const description = sanitizeTechDisplayText(section.description, descriptionLimit);
    const details = [
      milepost ? `Milepost: ${milepost}` : '',
      description,
      sourceHost ? `Source: ${sourceHost}` : '',
    ]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 500);
    const bounds = sanitizeTechnicalSectionBounds(section, route.distanceKm);
    notes.push({
      id: `tech-${route.id}-${notes.length + 1}`,
      label,
      details,
      source: 'route_note',
      reportedAt,
      ...(bounds ? { startKm: bounds.startKm, endKm: bounds.endKm } : {}),
    });
  }
  return notes;
}

export function buildOfflineRoutePackage(params: {
  reversed?: boolean;
  terrainEstimate?: boolean;
  directUsgsTerrain?: boolean;
  terrainSource?: string;
  route: RouteItem;
  provenance?: RouteProvenanceMeta | null;
  trackPoints?: LatLng[] | null;
  trackSource?: OfflineTrackSourceKind;
  stops?: readonly RouteStop[];
  conditions?: readonly OfflineConditionItem[];
  conditionsStatus?: OfflineConditionsStatus;
  conditionsNote?: string;
  downloadedAt?: string;
}): OfflineRoutePackage {
  const { route, stops = [], conditions = [] } = params;
  const downloadedAt = params.downloadedAt ?? new Date().toISOString();
  const downloadedAtMs = Number.isFinite(Date.parse(downloadedAt)) ? Date.parse(downloadedAt) : Date.now();

  const waypoints = sanitizeLatLngArray(route.waypoints.length ? route.waypoints : [route.startPoint, route.endPoint]);
  const fallbackTrack = waypoints.length >= 2
    ? waypoints
    : sanitizeLatLngArray([route.startPoint, route.endPoint]);
  const validPassedTrack = sanitizeLatLngArray(params.trackPoints);
  const validatedRoadCache = decodeValidatedRouteRoadCache(route);

  let resolvedTrack: LatLng[] = fallbackTrack;
  let effectiveSource: OfflineTrackSourceKind = 'waypoints_fallback';

  if (params.trackSource === 'preserved_gpx' && validPassedTrack.length >= 2) {
    resolvedTrack = validPassedTrack;
    effectiveSource = 'preserved_gpx';
  } else if (
    params.trackSource === 'saved_road' &&
    validPassedTrack.length >= 2 &&
    isTrackContinuousWithRoute(validPassedTrack, route)
  ) {
    resolvedTrack = validPassedTrack;
    effectiveSource = 'saved_road';
  } else if (params.trackSource !== 'waypoints_fallback' && validatedRoadCache) {
    resolvedTrack = validatedRoadCache;
    effectiveSource = 'saved_road';
  }

  const trackWarning = effectiveSource === 'saved_road' ? savedTrackWarning(route, resolvedTrack) : undefined;
  const trail = isTrailRoute(route);
  const confidenceProvenance: RouteProvenanceMeta = {
    ...(params.provenance ?? {}),
    verifiedAt: params.provenance ? params.provenance.verifiedAt : route.verifiedAt,
  };
  const importedFromGpx = Boolean(params.provenance?.importedFromGpx || route.importedFromGpx);
  const routeConfidence =
    effectiveSource === 'saved_road' && !trackWarning && trail && !importedFromGpx
      ? assessRouteConfidence(route, resolvedTrack, confidenceProvenance)
      : null;
  const verifiedAt = routeConfidence?.isExplicitlyVerified ? routeConfidence.verifiedAt : null;
  // Sparse fallback is never marked verified or saved_road.
  // A road verification flag cannot attest to a separately imported GPX.
  const pathStatus: PathStatus = trackWarning || effectiveSource !== 'saved_road'
    ? 'approximate_corridor'
    : !trail ? 'saved_road'
    : routeConfidence?.isExplicitlyVerified && verifiedAt ? 'verified_track' : 'approximate_corridor';
  const warning = effectiveSource === 'preserved_gpx'
    ? '[Imported GPX — unverified path]'
    : effectiveSource === 'waypoints_fallback' && !trail
      ? '[Waypoint estimate — unverified path]'
      : '';
  const isOneWay = route.direction === 'one_way' || params.provenance?.direction === 'one_way';
  const oneWayNotice = isOneWay ? ONE_WAY_ROUTE_WARNING : '';
  const gpxOneWay =
    isOneWay &&
    !route.description?.includes(ONE_WAY_ROUTE_WARNING) &&
    !trackWarning?.includes(ONE_WAY_ROUTE_WARNING)
      ? ONE_WAY_ROUTE_WARNING
      : '';
  const guidance = reviewedRoadGuidance(route);
  const returnNotice = effectiveSource === 'waypoints_fallback' ? '' : trackReturnNotice(resolvedTrack, guidance?.text);
  const withoutReturnNotice = (text: string) => returnNotice ? text?.replaceAll(returnNotice, '').trim() : text;
  const roadNotes = guidance ? [route.roadNotes, guidance.text].filter(Boolean).join('\n\n') : route.roadNotes;
  const gpxGuidance = guidance && !route.description?.includes(guidance.text) ? guidance.text : '';
  const technicalGpx = formatTechnicalSectionsForGpx(params.provenance);
  const gpxTechnical = technicalGpx && !route.description?.includes(technicalGpx) ? technicalGpx : '';
  const gpxXml = buildGpxTrackXml(
    { ...route, description: [returnNotice, trackWarning, gpxOneWay, gpxGuidance, withoutReturnNotice(route.description), gpxTechnical, warning].filter(Boolean).join(' ') },
    resolvedTrack,
    waypoints,
    { isEstimate: trail && pathStatus === 'approximate_corridor' && !warning && !trackWarning },
  );

  // Strip any unexpected fields from public stops/conditions to prevent leaking private data.
  const sanitizedStops: RouteStop[] = stops.map((s) => ({
    id: String(s.id),
    layer: s.layer,
    name: String(s.name).slice(0, 120),
    lat: s.lat,
    lng: s.lng,
    distanceAlongKm: s.distanceAlongKm,
    offsetFromRouteKm: s.offsetFromRouteKm,
    etaMinutes: s.etaMinutes,
    source: 'openstreetmap',
    fetchedAt: s.fetchedAt,
    ...(s.brand ? { brand: String(s.brand).slice(0, 80) } : {}),
    ...(s.openingHours ? { openingHours: String(s.openingHours).slice(0, 120) } : {}),
  }));

  const allowedSources = new Set<OfflineConditionItem['source']>(['official', 'community', 'route_note']);
  const sanitizedExternalConditions: OfflineConditionItem[] = [];
  for (const c of conditions) {
    if (!c || !allowedSources.has(c.source)) continue;
    const reportedMs = Date.parse(c.reportedAt);
    if (!Number.isFinite(reportedMs)) continue;
    if (c.expiresAt !== undefined) {
      const expiresMs = Date.parse(c.expiresAt);
      if (!Number.isFinite(expiresMs) || expiresMs <= downloadedAtMs) continue;
    }
    const label = typeof c.label === 'string' ? c.label.trim().slice(0, 100) : '';
    const details = typeof c.details === 'string' ? c.details.trim().slice(0, 500) : '';
    if (!label && !details) continue;
    sanitizedExternalConditions.push({
      id: String(c.id),
      label,
      details,
      source: c.source,
      reportedAt: c.reportedAt,
      ...(c.expiresAt ? { expiresAt: c.expiresAt } : {}),
    });
  }

  const noteTimestamp = route.updatedAt ?? route.createdAt ?? downloadedAt;
  const technicalConditions = buildTechnicalSectionNotes(route, params.provenance, noteTimestamp);
  const sanitizedConditions: OfflineConditionItem[] = [
    ...(isOneWay
      ? [{
          id: `one-way-${route.id}`,
          label: 'One-way route',
          details: oneWayNotice,
          source: 'route_note' as const,
          reportedAt: noteTimestamp,
        }]
      : []),
    ...(route.roadNotes?.trim()
      ? [{
          id: `note-${route.id}`,
          label: 'Route guidance notice',
          details: route.roadNotes.trim().slice(0, 600),
          source: 'route_note' as const,
          reportedAt: noteTimestamp,
        }]
      : []),
    ...(guidance ? [{
      id: `guidance-${route.id}`,
      label: 'Road surface and restrictions',
      details: guidance.text,
      source: 'route_note' as const,
      reportedAt: guidance.reviewedAt,
    }] : []),
    ...technicalConditions,
    ...sanitizedExternalConditions,
  ];

  const terrainSource = params.terrainEstimate && !params.directUsgsTerrain
    ? normalizeTerrainSource(params.terrainSource)
    : undefined;

  const basePack: OfflineRoutePackage = {
    savedReversed: params.reversed === true,
    schemaVersion: 1,
    routeId: route.id,
    title: route.title,
    region: route.region,
    surface: route.surface,
    difficulty: route.difficulty,
    distanceKm: route.distanceKm,
    durationMinutes: route.durationMinutes,
    ...(params.terrainEstimate ? { terrainEstimate: true } : {}),
    ...(params.terrainEstimate && params.directUsgsTerrain ? { directUsgsTerrain: true } : {}),
    ...(terrainSource ? { terrainSource } : {}),
    elevationGainFt: route.elevationGainFt,
    peakElevationFt: route.peakElevationFt,
    roadNotes: returnNotice ? [returnNotice, withoutReturnNotice(roadNotes)].filter(Boolean).join('\n\n') : roadNotes,
    pathStatus,
    trackSource: effectiveSource,
    alignmentChecked: effectiveSource === 'saved_road',
    ...(pathStatus === 'verified_track' && verifiedAt ? { verifiedAt } : {}),
    trackWarning,
    trackPoints: resolvedTrack,
    waypoints,
    gpxXml,
    stops: sanitizedStops,
    conditions: sanitizedConditions,
    ...(params.conditionsStatus ? { conditionsStatus: params.conditionsStatus } : {}),
    ...(params.conditionsNote ? { conditionsNote: params.conditionsNote.slice(0, 240) } : {}),
    licenseNotice: OFFLINE_LICENSE_NOTICE,
    downloadedAt,
    sizeBytes: 0,
  };

  basePack.sizeBytes = utf8Bytes(JSON.stringify(basePack));
  return basePack;
}

interface PackIndexEntry {
  routeId: string;
  title: string;
  region: string;
  distanceKm: number;
  durationMinutes: number;
  pathStatus: PathStatus;
  downloadedAt: string;
  sizeBytes: number;
}

function readIndex(storage?: StorageLike): PackIndexEntry[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return [];
  try {
    const raw = target.getItem(OFFLINE_PACKS_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e): e is PackIndexEntry => Boolean(e && typeof e === 'object' && typeof (e as PackIndexEntry).routeId === 'string'));
  } catch {
    return [];
  }
}

function writeIndex(entries: PackIndexEntry[], storage?: StorageLike): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  target.setItem(OFFLINE_PACKS_INDEX_KEY, JSON.stringify(entries));
}

export function listOfflinePacks(storage?: StorageLike): OfflineRoutePackage[] {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return [];
  const index = readIndex(target);
  const packs: OfflineRoutePackage[] = [];
  for (const entry of index) {
    const pack = getOfflinePack(entry.routeId, target);
    if (pack) packs.push(pack);
  }
  return packs;
}

export function getOfflinePack(routeId: string, storage?: StorageLike): OfflineRoutePackage | null {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target || !routeId) return null;
  try {
    const raw = target.getItem(`${OFFLINE_PACK_KEY_PREFIX}${routeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineRoutePackage>;
    if (parsed.schemaVersion !== 1 || parsed.routeId !== routeId || !isValidTrack(parsed.trackPoints)) {
      return null;
    }
    const pack = parsed as OfflineRoutePackage;
    // Older downloads have no alignment result. Recheck in memory without changing stored geometry.
    if (!pack.alignmentChecked && (pack.pathStatus === 'verified_track' || pack.pathStatus === 'saved_road')) {
      const points = pack.waypoints;
      const warning = isValidTrack(points) && pack.trackSource === 'saved_road'
        ? savedTrackWarning({ waypoints: points, startPoint: points[0], endPoint: points[points.length - 1] }, pack.trackPoints)
        : 'Waypoint alignment unchecked. Update this offline package before riding.';
      if (warning) {
        pack.trackWarning = warning;
        pack.gpxXml = buildGpxTrackXml({ ...pack, tags: [], description: warning }, pack.trackPoints, isValidTrack(points) ? points : []);
      }
    }
    if (pack.trackWarning) pack.pathStatus = 'approximate_corridor';
    if (pack.pathStatus === 'verified_track' && !normalizeVerificationDate(pack.verifiedAt)) {
      pack.pathStatus = 'approximate_corridor';
      delete pack.verifiedAt;
    }
    const normalizedTerrainSource = pack.terrainEstimate === true && pack.directUsgsTerrain !== true
      ? normalizeTerrainSource(pack.terrainSource)
      : undefined;
    if (normalizedTerrainSource) {
      pack.terrainSource = normalizedTerrainSource;
    } else {
      delete pack.terrainSource;
    }
    return pack;
  } catch {
    return null;
  }
}

export function getOfflineStorageSummary(storage?: StorageLike): OfflineStorageSummary {
  const index = readIndex(storage);
  const totalBytes = index.reduce((sum, e) => sum + (Number.isFinite(e.sizeBytes) ? e.sizeBytes : 0), 0);
  return {
    count: index.length,
    totalBytes,
    quotaBytes: OFFLINE_QUOTA_BYTES,
    percentUsed: Math.min(100, Math.round((totalBytes / OFFLINE_QUOTA_BYTES) * 100)),
  };
}

// Preserve the original download and index. Never flag a replacement saved by another tab.
export function flagReversedOneWayPack(pack: OfflineRoutePackage, storage?: StorageLike): boolean {
  try {
    const target = storage ?? window.localStorage;
    const key = OFFLINE_PACK_KEY_PREFIX + pack.routeId;
    const raw = target.getItem(key);
    if (!raw) return false;
    const current = JSON.parse(raw) as OfflineRoutePackage;
    if (current.schemaVersion !== 1 || current.routeId !== pack.routeId ||
        current.downloadedAt !== pack.downloadedAt ||
        JSON.stringify(current.trackPoints) !== JSON.stringify(pack.trackPoints)) return false;
    if (!current.blockedOneWay) target.setItem(key, JSON.stringify({ ...current, blockedOneWay: true }));
    return true;
  } catch {
    return false;
  }
}

export function saveOfflinePack(pack: OfflineRoutePackage, storage?: StorageLike): SaveOfflinePackResult {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) {
    return {
      ok: false,
      error: 'Device storage is unavailable in this environment.',
      summary: getOfflineStorageSummary(target),
    };
  }

  const serialized = JSON.stringify(pack);
  const byteSize = utf8Bytes(serialized);
  if (byteSize > MAX_SINGLE_PACK_BYTES) {
    return {
      ok: false,
      error: `Offline package (${formatBytes(byteSize)}) exceeds the ${formatBytes(MAX_SINGLE_PACK_BYTES)} per-route safety cap.`,
      summary: getOfflineStorageSummary(target),
    };
  }

  const existingIndex = readIndex(target).filter((e) => e.routeId !== pack.routeId);
  const existingBytes = existingIndex.reduce((sum, e) => sum + e.sizeBytes, 0);
  if (existingBytes + byteSize > OFFLINE_QUOTA_BYTES) {
    return {
      ok: false,
      error: `Not enough offline storage (${formatBytes(existingBytes + byteSize)} needed of ${formatBytes(OFFLINE_QUOTA_BYTES)} cap). Delete older packs first.`,
      summary: getOfflineStorageSummary(target),
    };
  }

  const storedPack: OfflineRoutePackage = { ...pack, sizeBytes: byteSize };
  const nextEntry: PackIndexEntry = {
    routeId: pack.routeId,
    title: pack.title,
    region: pack.region,
    distanceKm: pack.distanceKm,
    durationMinutes: pack.durationMinutes,
    pathStatus: pack.pathStatus,
    downloadedAt: pack.downloadedAt,
    sizeBytes: byteSize,
  };

  try {
    target.setItem(`${OFFLINE_PACK_KEY_PREFIX}${pack.routeId}`, JSON.stringify(storedPack));
    writeIndex([nextEntry, ...existingIndex], target);
    return {
      ok: true,
      pack: storedPack,
      summary: getOfflineStorageSummary(target),
    };
  } catch {
    return {
      ok: false,
      error: 'Device storage quota exceeded. Remove saved packages and try again.',
      summary: getOfflineStorageSummary(target),
    };
  }
}

export function deleteOfflinePack(routeId: string, storage?: StorageLike): OfflineStorageSummary {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return getOfflineStorageSummary(target);
  try {
    target.removeItem(`${OFFLINE_PACK_KEY_PREFIX}${routeId}`);
    const next = readIndex(target).filter((e) => e.routeId !== routeId);
    writeIndex(next, target);
  } catch {
    // Ignore storage removal errors.
  }
  return getOfflineStorageSummary(target);
}

export function clearAllOfflinePacks(storage?: StorageLike): OfflineStorageSummary {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return getOfflineStorageSummary(target);
  const index = readIndex(target);
  for (const entry of index) {
    try {
      target.removeItem(`${OFFLINE_PACK_KEY_PREFIX}${entry.routeId}`);
    } catch {
      // Ignore individual errors.
    }
  }
  try {
    target.removeItem(OFFLINE_PACKS_INDEX_KEY);
  } catch {
    // Ignore.
  }
  // Best-effort clear explicit service-worker pack cache if present.
  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
    try {
      navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_OFFLINE_PACKS' });
    } catch {
      // Ignore messaging failures.
    }
  }
  return getOfflineStorageSummary(target);
}

export async function estimateNavigatorStorage(): Promise<{ usageBytes: number; quotaBytes: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return {
      usageBytes: typeof est.usage === 'number' ? est.usage : 0,
      quotaBytes: typeof est.quota === 'number' ? est.quota : 0,
    };
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function bearingDegrees(from: LatLng, to: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function compassHeadingLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const norm = ((deg % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8];
}

export function closestPointOnSegment(point: LatLng, a: LatLng, b: LatLng): { nearest: LatLng; distanceKm: number } {
  const meanLatRad = ((a.lat + b.lat + point.lat) / 3) * (Math.PI / 180);
  const cosLat = Math.max(0.01, Math.cos(meanLatRad));
  const ax = a.lng * cosLat;
  const ay = a.lat;
  const bx = b.lng * cosLat;
  const by = b.lat;
  const px = point.lng * cosLat;
  const py = point.lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return { nearest: a, distanceKm: haversineKm(point, a) };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const nearest: LatLng = {
    lat: a.lat + (b.lat - a.lat) * t,
    lng: a.lng + (b.lng - a.lng) * t,
  };
  return { nearest, distanceKm: haversineKm(point, nearest) };
}

function clearedProgressEstimate(
  gpsStatus: GpsHealthStatus,
  recoveryHint: string | null,
): RideProgressEstimate {
  return {
    gpsStatus,
    isOffCourse: false,
    crossTrackKm: null,
    crossTrackMeters: null,
    nearestTrackPoint: null,
    bearingToTrackDeg: null,
    cardinalDirection: null,
    nextWaypointIndex: 0,
    distanceToNextWaypointKm: null,
    progressPercent: 0,
    recoveryHint,
  };
}

export function evaluateRideProgress(params: {
  position: LatLng | null;
  accuracyMeters?: number | null;
  fixTimestampMs?: number | null;
  nowMs?: number;
  trackPoints: readonly LatLng[];
  waypoints: readonly LatLng[];
  offCourseThresholdMeters?: number;
}): RideProgressEstimate {
  const {
    position,
    accuracyMeters = null,
    fixTimestampMs = null,
    nowMs = Date.now(),
    trackPoints,
    waypoints,
    offCourseThresholdMeters = DEFAULT_OFF_COURSE_METERS,
  } = params;

  const activeWaypoints = waypoints.length > 0 ? waypoints : trackPoints;
  const hasInvalidAccuracy =
    accuracyMeters !== null &&
    (typeof accuracyMeters !== 'number' || !Number.isFinite(accuracyMeters) || accuracyMeters < 0);
  const hasInvalidTimestamp =
    fixTimestampMs !== null &&
    (typeof fixTimestampMs !== 'number' || !Number.isFinite(fixTimestampMs) || fixTimestampMs > nowMs);

  if (!isValidLatLng(position) || hasInvalidAccuracy || hasInvalidTimestamp) {
    return clearedProgressEstimate(
      'lost',
      'GPS signal unavailable. Stay stopped in a safe spot, check Location permissions, or follow your downloaded GPX/landmarks.',
    );
  }

  let gpsStatus: GpsHealthStatus = 'ok';
  let recoveryHint: string | null = null;
  if (fixTimestampMs !== null && nowMs - fixTimestampMs > GPS_STALE_MS) {
    gpsStatus = 'stale';
    recoveryHint = 'GPS fix is over 30 seconds old — position may lag. Move to clearer sky view or tap Retry GPS.';
  } else if (accuracyMeters !== null && accuracyMeters > GPS_WEAK_ACCURACY_METERS) {
    gpsStatus = 'weak_accuracy';
    recoveryHint = 'GPS accuracy is weak. Move to a clearer sky view if safe — off-course cues may be noisy in canyons or tree cover.';
  }

  if (gpsStatus !== 'ok') {
    return clearedProgressEstimate(gpsStatus, recoveryHint);
  }

  if (trackPoints.length === 0) {
    return clearedProgressEstimate(gpsStatus, 'No track points loaded for this ride.');
  }

  let bestNearest: LatLng = trackPoints[0];
  let bestDistKm = haversineKm(position, trackPoints[0]);
  let bestSegIdx = 0;

  for (let i = 1; i < trackPoints.length; i += 1) {
    const res = closestPointOnSegment(position, trackPoints[i - 1], trackPoints[i]);
    if (res.distanceKm < bestDistKm) {
      bestDistKm = res.distanceKm;
      bestNearest = res.nearest;
      bestSegIdx = i;
    }
  }

  const crossTrackMeters = Math.round(bestDistKm * 1000);
  // Only flag off-course when GPS fix is fresh enough to trust.
  const isOffCourse = gpsStatus === 'ok' && crossTrackMeters > offCourseThresholdMeters;
  const bearingToTrackDeg = Math.round(bearingDegrees(position, bestNearest));
  const cardinalDirection = compassHeadingLabel(bearingToTrackDeg);

  // Progress along track by segment index
  const progressPercent = trackPoints.length > 1
    ? Math.max(0, Math.min(100, Math.round((bestSegIdx / (trackPoints.length - 1)) * 100)))
    : 0;

  // Pick next waypoint ahead of current progress
  let nextWaypointIndex = 0;
  let nearestWpDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < activeWaypoints.length; i += 1) {
    const d = haversineKm(position, activeWaypoints[i]);
    if (d < nearestWpDist) {
      nearestWpDist = d;
      nextWaypointIndex = Math.min(activeWaypoints.length - 1, i + 1);
    }
  }
  const distanceToNextWaypointKm = activeWaypoints[nextWaypointIndex]
    ? Math.round(haversineKm(position, activeWaypoints[nextWaypointIndex]) * 10) / 10
    : null;

  return {
    gpsStatus,
    isOffCourse,
    crossTrackKm: Math.round(bestDistKm * 100) / 100,
    crossTrackMeters,
    nearestTrackPoint: bestNearest,
    bearingToTrackDeg,
    cardinalDirection,
    nextWaypointIndex,
    distanceToNextWaypointKm,
    progressPercent,
    recoveryHint,
  };
}
