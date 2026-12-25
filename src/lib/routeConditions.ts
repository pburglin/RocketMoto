import { normalizePhotoSource } from './artwork.ts';
import { isValidLatLng, sanitizeHttpsUrl } from './routeConfidence.ts';
import type { ModerationStatus } from './moderation.ts';
import type { LatLng } from '../types.ts';

export type ConditionSourceType = 'official_restriction' | 'community_observation';
export type ConditionOverallStatus = ConditionSourceType | 'unknown';
export type ConditionSeverity = 'closure' | 'hazard' | 'caution' | 'clear' | 'info';
export type ConditionCategory =
  | 'closure'
  | 'washout'
  | 'obstacle'
  | 'surface'
  | 'weather'
  | 'water_crossing'
  | 'construction'
  | 'wildlife'
  | 'clear'
  | 'other';
export type ConditionLifecycleStatus =
  | 'active'
  | 'expired'
  | 'resolved'
  | 'pending_review'
  | 'rejected';

export interface RouteCondition {
  id: string;
  routeId: string;
  lat: number;
  lng: number;
  sourceType: ConditionSourceType;
  category: ConditionCategory;
  severity: ConditionSeverity;
  summary: string;
  details: string;
  sourceRef: string | null;
  sourceUrl: string | null;
  photoUrls: string[];
  reportedAt: string;
  expiresAt: string;
  status: ConditionLifecycleStatus;
  supersedesId: string | null;
  moderationNote: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConditionSummary {
  overallStatus: ConditionOverallStatus;
  label: string;
  freshCount: number;
  officialCount: number;
  communityCount: number;
  closureCount: number;
  hazardCount: number;
  expiredCount: number;
  pendingCount: number;
  latestReportedAt: string | null;
}

export interface ConditionDraftInput {
  routeId: string;
  location: LatLng;
  sourceType: ConditionSourceType;
  category: ConditionCategory;
  severity: ConditionSeverity;
  summary: string;
  details: string;
  sourceRef?: string;
  sourceUrl?: string;
  photoUrls?: string[];
  ttlDays?: number;
  supersedesId?: string | null;
}

export type ConditionSupersessionRecord = Pick<
  RouteCondition,
  'id' | 'routeId' | 'sourceType' | 'status' | 'reportedAt' | 'supersedesId' | 'expiresAt'
>;

export const DEFAULT_CONDITION_TTL_DAYS: Record<ConditionCategory, number> = {
  closure: 14,
  washout: 14,
  obstacle: 7,
  surface: 14,
  weather: 3,
  water_crossing: 3,
  construction: 30,
  wildlife: 2,
  clear: 7,
  other: 7,
};

export const MIN_CONDITION_TTL_DAYS = 1;
export const MAX_CONDITION_TTL_DAYS = 90;
export const MAX_CONDITION_PHOTOS = 5;

/**
 * Publicly readable columns on public.route_conditions.
 * Deliberately excludes private reviewer metadata (moderation_note, reviewed_by, reviewed_at).
 */
export const PUBLIC_CONDITION_COLUMNS =
  'id,route_id,lat,lng,source_type,category,severity,summary,details,source_ref,source_url,photo_urls,reported_at,expires_at,status,supersedes_id,created_by,created_at,updated_at';

export const CONDITION_CATEGORY_LABELS: Record<ConditionCategory, string> = {
  closure: 'Closure',
  washout: 'Washout',
  obstacle: 'Obstacle / debris',
  surface: 'Surface change',
  weather: 'Weather / snow / ice',
  water_crossing: 'Water crossing',
  construction: 'Construction',
  wildlife: 'Wildlife',
  clear: 'Clear / open',
  other: 'Other',
};

export const CONDITION_SEVERITY_LABELS: Record<ConditionSeverity, string> = {
  closure: 'Closed',
  hazard: 'Hazard',
  caution: 'Caution',
  clear: 'Clear',
  info: 'Info',
};

export function clampTtlDays(category: ConditionCategory, rawDays?: number): number {
  const fallback = DEFAULT_CONDITION_TTL_DAYS[category] ?? 7;
  if (typeof rawDays !== 'number' || !Number.isFinite(rawDays)) return fallback;
  return Math.min(MAX_CONDITION_TTL_DAYS, Math.max(MIN_CONDITION_TTL_DAYS, Math.round(rawDays)));
}

export function validateConditionPhotos(rawUrls: string[] | undefined, options: { allowDataUrl?: boolean } = {}): string[] {
  if (!Array.isArray(rawUrls)) return [];
  const allowDataUrl = options.allowDataUrl ?? true;
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const raw of rawUrls) {
    const normalized = normalizePhotoSource(raw);
    if (!normalized || !/^(?:https:\/\/|data:image\/)/i.test(normalized)) continue;
    // Reject ephemeral blob: URLs for persisted condition records
    if (normalized.startsWith('blob:')) continue;
    if (normalized.startsWith('data:') && !allowDataUrl) continue;
    if (normalized.startsWith('http://')) continue; // HTTPS only for external condition photos
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    valid.push(normalized);
    if (valid.length >= MAX_CONDITION_PHOTOS) break;
  }
  return valid;
}

/**
 * Determines the initial lifecycle status for a new condition report or correction.
 * - Untrusted contributors ALWAYS go to pending_review.
 * - Non-admins claiming official_restriction ALWAYS go to pending_review so no
 *   rider can spoof an official agency closure.
 */
export function resolveInitialConditionStatus(
  sourceType: ConditionSourceType,
  moderation: ModerationStatus,
): ConditionLifecycleStatus {
  if (moderation.supported && !moderation.isTrusted) {
    return 'pending_review';
  }
  if (sourceType === 'official_restriction' && !moderation.isAdmin) {
    return 'pending_review';
  }
  return 'active';
}

function parseTimestampMs(iso: string | null | undefined): number | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function compareReportedAtDesc(a: string, b: string): number {
  const aMs = parseTimestampMs(a);
  const bMs = parseTimestampMs(b);
  if (aMs === null && bMs === null) return 0;
  if (aMs === null) return 1;
  if (bMs === null) return -1;
  return bMs - aMs;
}

export function isConditionExpired(condition: Pick<RouteCondition, 'expiresAt' | 'status'>, nowMs = Date.now()): boolean {
  if (condition.status === 'expired') return true;
  const expMs = parseTimestampMs(condition.expiresAt);
  if (expMs === null) return true;
  return expMs <= nowMs;
}

export function isConditionFresh(
  condition: Pick<RouteCondition, 'status' | 'reportedAt' | 'expiresAt' | 'lat' | 'lng'>,
  nowMs = Date.now(),
): boolean {
  if (condition.status !== 'active') return false;
  if (!isValidLatLng({ lat: condition.lat, lng: condition.lng })) return false;
  const reportedMs = parseTimestampMs(condition.reportedAt);
  if (reportedMs === null || reportedMs > nowMs) return false;
  return !isConditionExpired(condition, nowMs);
}

/**
 * Computes condition IDs permanently superseded by an approved correction
 * (active, resolved, or expired) on the same route.
 * - Pending, rejected, future-dated, and invalid-timestamp records never suppress.
 * - Expired approved corrections continue suppressing their older target so old reports never revive.
 * - Community observations never suppress official restrictions.
 */
export function getSupersededConditionIds(
  conditions: ConditionSupersessionRecord[],
  nowMs = Date.now(),
): Set<string> {
  const byId = new Map<string, ConditionSupersessionRecord>();
  for (const c of conditions) {
    if (c.id) byId.set(c.id, c);
  }

  const supersededIds = new Set<string>();
  for (const c of conditions) {
    if (!c.supersedesId || c.supersedesId === c.id) continue;
    if (c.status !== 'active' && c.status !== 'resolved' && c.status !== 'expired') continue;

    const target = byId.get(c.supersedesId);
    if (!target) continue;
    if (!c.routeId || !target.routeId || c.routeId !== target.routeId) continue;

    if (
      c.sourceType === 'community_observation' &&
      target.sourceType === 'official_restriction'
    ) {
      continue;
    }

    const correctionReportedMs = parseTimestampMs(c.reportedAt);
    const targetReportedMs = parseTimestampMs(target.reportedAt);
    if (correctionReportedMs === null || correctionReportedMs > nowMs) continue;
    if (targetReportedMs === null || correctionReportedMs <= targetReportedMs) continue;

    const correctionExpiresMs = parseTimestampMs(c.expiresAt);
    if (correctionExpiresMs === null || correctionExpiresMs < correctionReportedMs) continue;

    supersededIds.add(target.id);
  }

  return supersededIds;
}

/**
 * Partitions condition records into active fresh reports (excluding entries
 * superseded by a newer approved correction), superseded entries,
 * expired/resolved history, and pending/rejected moderation items.
 */
export function partitionConditions(
  conditions: RouteCondition[],
  nowMs = Date.now(),
  viewerUserId: string | null = null,
  isAdmin = false,
): {
  fresh: RouteCondition[];
  supersededIds: Set<string>;
  history: RouteCondition[];
  pending: RouteCondition[];
} {
  const supersededIds = getSupersededConditionIds(conditions, nowMs);

  const fresh: RouteCondition[] = [];
  const history: RouteCondition[] = [];
  const pending: RouteCondition[] = [];

  const sorted = [...conditions].sort((a, b) => compareReportedAtDesc(a.reportedAt, b.reportedAt));

  for (const c of sorted) {
    if (c.status === 'pending_review' || c.status === 'rejected') {
      if (isAdmin || (viewerUserId && c.createdBy === viewerUserId)) {
        pending.push(c);
      }
      continue;
    }

    if (supersededIds.has(c.id)) {
      history.push(c);
      continue;
    }

    if (isConditionFresh(c, nowMs)) {
      fresh.push(c);
    } else {
      history.push(c);
    }
  }

  // Sort fresh: official restrictions first, then closures/hazards, then newest
  const severityRank: Record<ConditionSeverity, number> = {
    closure: 0,
    hazard: 1,
    caution: 2,
    info: 3,
    clear: 4,
  };
  fresh.sort((a, b) => {
    if (a.sourceType !== b.sourceType) {
      return a.sourceType === 'official_restriction' ? -1 : 1;
    }
    const sevDiff = severityRank[a.severity] - severityRank[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return compareReportedAtDesc(a.reportedAt, b.reportedAt);
  });

  return { fresh, supersededIds, history, pending };
}

export function summarizeRouteConditions(
  conditions: RouteCondition[],
  nowMs = Date.now(),
): ConditionSummary {
  const { fresh, history, pending } = partitionConditions(conditions, nowMs);
  const officialCount = fresh.filter((c) => c.sourceType === 'official_restriction').length;
  const communityCount = fresh.filter((c) => c.sourceType === 'community_observation').length;
  const closureCount = fresh.filter((c) => c.severity === 'closure').length;
  const hazardCount = fresh.filter((c) => c.severity === 'hazard').length;
  const expiredCount = history.filter((c) => isConditionExpired(c, nowMs)).length;

  let overallStatus: ConditionOverallStatus = 'unknown';
  let label = 'Status unknown (no fresh reports)';
  if (officialCount > 0) {
    overallStatus = 'official_restriction';
    label = closureCount > 0
      ? `Official restriction active (${officialCount})`
      : `Official notice active (${officialCount})`;
  } else if (communityCount > 0) {
    overallStatus = 'community_observation';
    label = `${communityCount} fresh rider observation${communityCount === 1 ? '' : 's'}`;
  }

  const latestReportedAt = fresh.length > 0
    ? fresh.reduce((latest, c) => (Date.parse(c.reportedAt) > Date.parse(latest) ? c.reportedAt : latest), fresh[0].reportedAt)
    : null;

  return {
    overallStatus,
    label,
    freshCount: fresh.length,
    officialCount,
    communityCount,
    closureCount,
    hazardCount,
    expiredCount,
    pendingCount: pending.length,
    latestReportedAt,
  };
}

export function buildConditionRecord(
  input: ConditionDraftInput,
  actor: { userId: string; moderation: ModerationStatus },
  options: { id?: string; nowIso?: string } = {},
): { ok: true; record: RouteCondition } | { ok: false; error: string } {
  const summary = input.summary.trim();
  if (summary.length < 3 || summary.length > 140) {
    return { ok: false, error: 'Summary must be between 3 and 140 characters.' };
  }
  if (!isValidLatLng(input.location)) {
    return { ok: false, error: 'Select a valid map coordinate for this condition report.' };
  }
  const sourceRef = input.sourceRef?.trim() ? input.sourceRef.trim().slice(0, 160) : null;
  const sourceUrl = input.sourceUrl?.trim() ? sanitizeHttpsUrl(input.sourceUrl) : null;
  if (input.sourceUrl?.trim() && !sourceUrl) {
    return { ok: false, error: 'Source link must be a valid HTTPS URL.' };
  }
  if (input.sourceType === 'official_restriction' && !sourceRef && !sourceUrl) {
    return {
      ok: false,
      error: 'Official restrictions require an agency or land-manager reference (or HTTPS source link).',
    };
  }

  const nowIso = options.nowIso ?? new Date().toISOString();
  const ttlDays = clampTtlDays(input.category, input.ttlDays);
  const expiresAt = new Date(Date.parse(nowIso) + ttlDays * 86_400_000).toISOString();
  const photoUrls = validateConditionPhotos(input.photoUrls, { allowDataUrl: true });
  const status = resolveInitialConditionStatus(input.sourceType, actor.moderation);

  const supersedesId =
    typeof input.supersedesId === 'string' && input.supersedesId.trim()
      ? input.supersedesId.trim()
      : null;

  const record: RouteCondition = {
    id: options.id ?? `cond-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    routeId: input.routeId,
    lat: Number(input.location.lat.toFixed(6)),
    lng: Number(input.location.lng.toFixed(6)),
    sourceType: input.sourceType,
    category: input.category,
    severity: input.severity,
    summary,
    details: input.details.trim().slice(0, 1000),
    sourceRef,
    sourceUrl,
    photoUrls,
    reportedAt: nowIso,
    expiresAt,
    status,
    supersedesId,
    moderationNote: null,
    createdBy: actor.userId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { ok: true, record };
}

export function formatConditionAge(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Unknown date';
  const diffMin = Math.max(0, Math.round((nowMs - ts) / 60_000));
  if (diffMin < 2) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  const diffDays = Math.round(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatConditionExpiry(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Expiry unknown';
  const diffMs = ts - nowMs;
  if (diffMs <= 0) return 'Expired';
  const diffHr = Math.round(diffMs / 3_600_000);
  if (diffHr < 24) return `Expires in ${Math.max(1, diffHr)}h`;
  const diffDays = Math.ceil(diffMs / 86_400_000);
  return `Expires in ${diffDays}d`;
}
