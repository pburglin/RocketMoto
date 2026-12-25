import { normalizeVerificationDate } from './routeConfidence.ts';
import type {
  ConditionCategory,
  ConditionSeverity,
  ConditionSourceType,
} from './routeConditions.ts';

export const MAX_TRACKED_DIGEST_ROUTES = 200;
export const DIGEST_QUERY_CHUNK_SIZE = 50;
export const DIGEST_CONDITIONS_CHUNK_LIMIT = 100;

/**
 * Explicit allow-list of public, non-sensitive route_conditions columns.
 * Intentionally excludes moderation_note, reviewed_by, reviewed_at, created_by,
 * details, photo_urls, source_ref, source_url, and free-text summary.
 */
export const DIGEST_SAFE_CONDITION_COLUMNS =
  'id,route_id,source_type,category,severity,reported_at,expires_at,status,supersedes_id';

/**
 * Explicit scalar JSONB projection for real track-change evidence in route_stages.
 * Avoids downloading preservedTrack/elevationProfile geometry or unrelated fields.
 */
export const DIGEST_SAFE_TRACK_COLUMNS =
  'route_id,verified_at:details->>verifiedAt,imported_at:details->>importedAt,imported_from_gpx:details->>importedFromGpx,trail_verified:details->>trailVerified';

const MISSING_SCHEMA_CODES = new Set([
  '42P01',
  '42883',
  '42703',
  'PGRST202',
  'PGRST204',
  'PGRST205',
]);

export const PUBLIC_SUPERSESSION_STATUSES = ['active', 'resolved', 'expired'] as const;
const ALLOWED_SUPERSESSION_STATUS_SET = new Set<string>(PUBLIC_SUPERSESSION_STATUSES);

const ALLOWED_SOURCE_TYPES = new Set<ConditionSourceType>([
  'official_restriction',
  'community_observation',
]);

const ALLOWED_CATEGORIES = new Set<ConditionCategory>([
  'closure',
  'washout',
  'obstacle',
  'surface',
  'weather',
  'water_crossing',
  'construction',
  'wildlife',
  'clear',
  'other',
]);

const ALLOWED_SEVERITIES = new Set<ConditionSeverity>([
  'closure',
  'hazard',
  'caution',
  'clear',
  'info',
]);

export interface PublicDigestCondition {
  id: string;
  routeId: string;
  sourceType: ConditionSourceType;
  category: ConditionCategory;
  severity: ConditionSeverity;
  reportedAt: string;
  expiresAt: string;
  supersedesId: string | null;
}

export interface PublicDigestSupersessionRecord {
  id: string;
  routeId: string;
  sourceType: ConditionSourceType;
  status: (typeof PUBLIC_SUPERSESSION_STATUSES)[number];
  reportedAt: string;
  expiresAt: string;
  supersedesId: string;
}

export interface PublicTrackEvidence {
  routeId: string;
  kind: 'verified_track' | 'gpx_import';
  occurredAt: string;
}

export type DigestSourceStatus =
  | 'ok'
  | 'unavailable'
  | 'error'
  | 'auth_mismatch'
  | 'aborted'
  | 'demo';

export interface LoadDigestSourcesResult {
  conditions: PublicDigestCondition[];
  trackEvidence: PublicTrackEvidence[];
  conditionsStatus: DigestSourceStatus;
  trackStatus: DigestSourceStatus;
  trackedCountRequested: number;
  trackedCountQueried: number;
  truncated: boolean;
  error: string | null;
}

interface QueryResult {
  data: unknown;
  error: { message?: string; code?: string } | null;
}

interface DigestQueryBuilder extends PromiseLike<QueryResult> {
  select: (columns: string) => DigestQueryBuilder;
  in: (column: string, values: string[]) => DigestQueryBuilder;
  eq: (column: string, value: string) => DigestQueryBuilder;
  gt: (column: string, value: string) => DigestQueryBuilder;
  order: (column: string, opts?: { ascending?: boolean }) => DigestQueryBuilder;
  limit: (count: number) => DigestQueryBuilder;
}

export interface DigestQueryClient {
  auth: {
    getSession: () => Promise<{
      data: { session: { user?: { id?: string | null } | null } | null };
      error?: { message?: string } | null;
    }>;
  };
  from: (table: string) => DigestQueryBuilder;
}

function parseIsoMs(raw: unknown): number {
  if (typeof raw !== 'string') return Number.NaN;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return Number.NaN;
  return Date.parse(trimmed);
}

function isTrueFlag(raw: unknown): boolean {
  return raw === true || raw === 'true';
}

export function normalizeTrackedRouteIds(
  rawIds: string[],
  maxIds = MAX_TRACKED_DIGEST_ROUTES,
): { ids: string[]; totalUnique: number; truncated: boolean } {
  const safeMax = Math.min(Math.max(Math.trunc(maxIds), 1), MAX_TRACKED_DIGEST_ROUTES);
  const seen = new Set<string>();
  const all: string[] = [];
  for (const id of rawIds) {
    if (typeof id !== 'string') continue;
    const trimmed = id.trim();
    if (!trimmed || trimmed.length > 120 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    all.push(trimmed);
  }
  return {
    ids: all.slice(0, safeMax),
    totalUnique: all.length,
    truncated: all.length > safeMax,
  };
}

/**
 * Strictly validates and allow-lists a single route_conditions row for public digest use.
 * Fails closed on pending/rejected/expired/resolved rows, unknown enums, or untracked routes.
 * Drops moderation_note, details, created_by, reviewed_by, reviewed_at, photo_urls, and summary.
 */
export function sanitizePublicDigestConditionRow(
  raw: unknown,
  trackedSet: Set<string>,
  nowMs: number,
): PublicDigestCondition | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;

  if (row.status !== 'active') return null;

  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const routeId = typeof row.route_id === 'string' ? row.route_id.trim() : '';
  if (!id || !routeId || !trackedSet.has(routeId)) return null;

  const expiresMs = parseIsoMs(row.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return null;

  const reportedMs = parseIsoMs(row.reported_at);
  if (!Number.isFinite(reportedMs) || reportedMs <= 0 || reportedMs > nowMs) return null;

  const sourceType = row.source_type;
  const category = row.category;
  const severity = row.severity;
  if (
    typeof sourceType !== 'string' ||
    !ALLOWED_SOURCE_TYPES.has(sourceType as ConditionSourceType) ||
    typeof category !== 'string' ||
    !ALLOWED_CATEGORIES.has(category as ConditionCategory) ||
    typeof severity !== 'string' ||
    !ALLOWED_SEVERITIES.has(severity as ConditionSeverity)
  ) {
    return null;
  }

  const supersedesId =
    typeof row.supersedes_id === 'string' && row.supersedes_id.trim()
      ? row.supersedes_id.trim()
      : null;

  return {
    id,
    routeId,
    sourceType: sourceType as ConditionSourceType,
    category: category as ConditionCategory,
    severity: severity as ConditionSeverity,
    reportedAt: new Date(reportedMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    supersedesId,
  };
}

/**
 * Strictly validates a secondary public route_conditions row fetched solely
 * to determine whether an active condition has been superseded by a newer
 * public correction (active, resolved, or expired).
 * Never emits pending_review, rejected, future-dated, or cross-target rows.
 */
export function sanitizePublicDigestSupersessionRow(
  raw: unknown,
  trackedSet: Set<string>,
  activeIdSet: Set<string>,
  nowMs: number,
): PublicDigestSupersessionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;

  if (typeof row.status !== 'string' || !ALLOWED_SUPERSESSION_STATUS_SET.has(row.status)) {
    return null;
  }

  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const routeId = typeof row.route_id === 'string' ? row.route_id.trim() : '';
  const supersedesId = typeof row.supersedes_id === 'string' ? row.supersedes_id.trim() : '';
  if (!id || !routeId || !supersedesId || id === supersedesId) return null;
  if (!trackedSet.has(routeId) || !activeIdSet.has(supersedesId)) return null;

  const reportedMs = parseIsoMs(row.reported_at);
  if (!Number.isFinite(reportedMs) || reportedMs <= 0 || reportedMs > nowMs) return null;

  const expiresMs = parseIsoMs(row.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= 0) return null;

  const sourceType = row.source_type;
  if (
    typeof sourceType !== 'string' ||
    !ALLOWED_SOURCE_TYPES.has(sourceType as ConditionSourceType)
  ) {
    return null;
  }

  return {
    id,
    routeId,
    sourceType: sourceType as ConditionSourceType,
    status: row.status as PublicDigestSupersessionRecord['status'],
    reportedAt: new Date(reportedMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    supersedesId,
  };
}

interface SupersessionCandidate {
  id: string;
  routeId: string;
  sourceType: ConditionSourceType;
  reportedMs: number;
  supersedesId: string;
}

/**
 * Filters public digest conditions so only active, non-expired, non-future,
 * unsuperseded conditions are returned.
 *
 * A correction record suppresses a target condition only when:
 * - Same routeId and target id === supersedesId (and id !== supersedesId)
 * - Public status in ('active', 'resolved', 'expired'); never pending/rejected
 * - Valid reportedAt <= nowMs (no future timestamps)
 * - Strictly newer reportedAt than the target condition
 * - Community observations never suppress official restrictions
 */
export function filterUnsupersededDigestConditions(
  conditions: PublicDigestCondition[],
  options?: {
    nowMs?: number;
    supersedingRecords?: PublicDigestSupersessionRecord[];
  },
): PublicDigestCondition[] {
  const nowMs = options?.nowMs ?? Date.now();
  const supersedingByTarget = new Map<string, SupersessionCandidate[]>();

  const registerSuperseder = (candidate: SupersessionCandidate) => {
    const key = `${candidate.routeId}:${candidate.supersedesId}`;
    const list = supersedingByTarget.get(key);
    if (list) {
      list.push(candidate);
    } else {
      supersedingByTarget.set(key, [candidate]);
    }
  };

  for (const cond of conditions) {
    if (!cond?.id || !cond.routeId || !cond.supersedesId) continue;
    const id = cond.id.trim();
    const routeId = cond.routeId.trim();
    const supersedesId = cond.supersedesId.trim();
    if (!id || !routeId || !supersedesId || id === supersedesId) continue;

    const runtimeStatus = (cond as { status?: unknown }).status;
    if (
      runtimeStatus !== undefined &&
      (typeof runtimeStatus !== 'string' || !ALLOWED_SUPERSESSION_STATUS_SET.has(runtimeStatus))
    ) {
      continue;
    }

    if (!ALLOWED_SOURCE_TYPES.has(cond.sourceType)) continue;
    const reportedMs = parseIsoMs(cond.reportedAt);
    if (!Number.isFinite(reportedMs) || reportedMs <= 0 || reportedMs > nowMs) continue;

    registerSuperseder({
      id,
      routeId,
      sourceType: cond.sourceType,
      reportedMs,
      supersedesId,
    });
  }

  for (const rec of options?.supersedingRecords ?? []) {
    if (!rec?.id || !rec.routeId || !rec.supersedesId) continue;
    const id = rec.id.trim();
    const routeId = rec.routeId.trim();
    const supersedesId = rec.supersedesId.trim();
    if (!id || !routeId || !supersedesId || id === supersedesId) continue;
    if (!ALLOWED_SUPERSESSION_STATUS_SET.has(rec.status)) continue;
    if (!ALLOWED_SOURCE_TYPES.has(rec.sourceType)) continue;
    const reportedMs = parseIsoMs(rec.reportedAt);
    if (!Number.isFinite(reportedMs) || reportedMs <= 0 || reportedMs > nowMs) continue;

    registerSuperseder({
      id,
      routeId,
      sourceType: rec.sourceType,
      reportedMs,
      supersedesId,
    });
  }

  const seenIds = new Set<string>();
  const out: PublicDigestCondition[] = [];
  for (const cond of conditions) {
    if (!cond?.id || !cond.routeId) continue;
    const id = cond.id.trim();
    const routeId = cond.routeId.trim();
    if (!id || !routeId) continue;

    const runtimeStatus = (cond as { status?: unknown }).status;
    if (runtimeStatus !== undefined && runtimeStatus !== 'active') continue;
    if (!ALLOWED_SOURCE_TYPES.has(cond.sourceType)) continue;

    const reportedMs = parseIsoMs(cond.reportedAt);
    if (!Number.isFinite(reportedMs) || reportedMs <= 0 || reportedMs > nowMs) continue;

    const expiresMs = parseIsoMs(cond.expiresAt);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) continue;

    const key = `${routeId}:${id}`;
    if (seenIds.has(key)) continue;

    const candidates = supersedingByTarget.get(key);
    const isSuperseded = Boolean(
      candidates?.some((sup) => {
        if (sup.id === id) return false;
        if (sup.reportedMs <= reportedMs) return false;
        if (
          cond.sourceType === 'official_restriction' &&
          sup.sourceType !== 'official_restriction'
        ) {
          return false;
        }
        return true;
      }),
    );
    if (isSuperseded) continue;

    seenIds.add(key);
    out.push(cond);
  }
  return out;
}

/**
 * Extracts only real track/geometry evidence from route_stages projection rows.
 * Never treats generic route saves (updatedAt) as track changes.
 * Strictly validates verification and import timestamps against rollover calendar
 * dates, out-of-range times, and future values via normalizeVerificationDate.
 */
export function sanitizePublicTrackEvidenceRow(
  raw: unknown,
  trackedSet: Set<string>,
  nowMs = Date.now(),
): PublicTrackEvidence[] {
  if (!raw || typeof raw !== 'object') return [];
  const row = raw as Record<string, unknown>;
  const routeId = typeof row.route_id === 'string' ? row.route_id.trim() : '';
  if (!routeId || !trackedSet.has(routeId)) return [];

  const out: PublicTrackEvidence[] = [];

  const verifiedIso = isTrueFlag(row.trail_verified)
    ? normalizeVerificationDate(row.verified_at, nowMs)
    : null;
  if (verifiedIso) {
    out.push({
      routeId,
      kind: 'verified_track',
      occurredAt: verifiedIso,
    });
  }

  const importedIso = isTrueFlag(row.imported_from_gpx)
    ? normalizeVerificationDate(row.imported_at, nowMs)
    : null;
  if (importedIso) {
    out.push({
      routeId,
      kind: 'gpx_import',
      occurredAt: importedIso,
    });
  }

  return out;
}

function emptyFailClosed(
  status: DigestSourceStatus,
  trackedCountRequested: number,
  trackedCountQueried: number,
  truncated: boolean,
  error: string | null = null,
): LoadDigestSourcesResult {
  return {
    conditions: [],
    trackEvidence: [],
    conditionsStatus: status,
    trackStatus: status,
    trackedCountRequested,
    trackedCountQueried,
    truncated,
    error,
  };
}

async function verifySessionUser(
  client: DigestQueryClient,
  expectedUserId: string,
): Promise<boolean> {
  try {
    const res = await client.auth.getSession();
    if (res?.error) return false;
    const currentId = res?.data?.session?.user?.id ?? null;
    return Boolean(currentId && currentId === expectedUserId);
  } catch {
    return false;
  }
}

/**
 * Loads public digest sources using bounded chunked queries for tracked IDs only:
 * 1. Approved active non-expired public.route_conditions (safe columns only).
 * 2. Real track verification / GPX import evidence from public.route_stages.
 *
 * Fail-closed guarantees:
 * - Pre- and post-query session checks abort and discard data on account change.
 * - Missing tables/columns return empty arrays with status='unavailable'.
 * - Query errors return empty arrays with status='error'.
 * - Never reads or falls back to private route_reports.
 */
export async function loadSavedRideDigestSources(
  client: DigestQueryClient,
  input: {
    expectedUserId: string;
    trackedRouteIds: string[];
    signal?: AbortSignal;
    nowMs?: number;
    maxTrackedIds?: number;
  },
): Promise<LoadDigestSourcesResult> {
  const expectedUserId = input.expectedUserId.trim();
  const normalized = normalizeTrackedRouteIds(
    input.trackedRouteIds,
    input.maxTrackedIds ?? MAX_TRACKED_DIGEST_ROUTES,
  );

  if (!expectedUserId) {
    return emptyFailClosed('auth_mismatch', normalized.totalUnique, 0, normalized.truncated);
  }
  if (input.signal?.aborted) {
    return emptyFailClosed('aborted', normalized.totalUnique, 0, normalized.truncated);
  }
  if (normalized.ids.length === 0) {
    return emptyFailClosed('ok', 0, 0, false);
  }

  const preSessionOk = await verifySessionUser(client, expectedUserId);
  if (input.signal?.aborted) {
    return emptyFailClosed('aborted', normalized.totalUnique, 0, normalized.truncated);
  }
  if (!preSessionOk) {
    return emptyFailClosed(
      'auth_mismatch',
      normalized.totalUnique,
      0,
      normalized.truncated,
      'Active session changed before loading saved ride updates.',
    );
  }

  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const trackedSet = new Set(normalized.ids);

  const chunks: string[][] = [];
  for (let i = 0; i < normalized.ids.length; i += DIGEST_QUERY_CHUNK_SIZE) {
    chunks.push(normalized.ids.slice(i, i + DIGEST_QUERY_CHUNK_SIZE));
  }

  let conditionsStatus: DigestSourceStatus = 'ok';
  let trackStatus: DigestSourceStatus = 'ok';
  let conditionsError: string | null = null;
  let trackError: string | null = null;
  const rawConditions: PublicDigestCondition[] = [];
  const rawTrackEvidence: PublicTrackEvidence[] = [];

  for (const chunk of chunks) {
    if (input.signal?.aborted) {
      return emptyFailClosed('aborted', normalized.totalUnique, 0, normalized.truncated);
    }

    if (conditionsStatus === 'ok') {
      try {
        const res = await client
          .from('route_conditions')
          .select(DIGEST_SAFE_CONDITION_COLUMNS)
          .in('route_id', chunk)
          .eq('status', 'active')
          .gt('expires_at', nowIso)
          .order('reported_at', { ascending: false })
          .limit(DIGEST_CONDITIONS_CHUNK_LIMIT);

        if (res.error) {
          if (MISSING_SCHEMA_CODES.has(res.error.code ?? '')) {
            conditionsStatus = 'unavailable';
            rawConditions.length = 0;
          } else {
            conditionsStatus = 'error';
            conditionsError = 'Unable to load public condition updates right now.';
            rawConditions.length = 0;
          }
        } else if (!Array.isArray(res.data)) {
          conditionsStatus = 'error';
          conditionsError = 'Unable to load public condition updates right now.';
          rawConditions.length = 0;
        } else if (res.data.length >= DIGEST_CONDITIONS_CHUNK_LIMIT) {
          conditionsStatus = 'error';
          conditionsError = 'Unable to verify complete public condition updates right now.';
          rawConditions.length = 0;
        } else {
          for (const row of res.data) {
            const clean = sanitizePublicDigestConditionRow(row, trackedSet, nowMs);
            if (clean) rawConditions.push(clean);
          }
        }
      } catch {
        conditionsStatus = 'error';
        conditionsError = 'Unable to load public condition updates right now.';
        rawConditions.length = 0;
      }
    }

    if (trackStatus === 'ok') {
      try {
        const res = await client
          .from('route_stages')
          .select(DIGEST_SAFE_TRACK_COLUMNS)
          .in('route_id', chunk)
          .limit(DIGEST_QUERY_CHUNK_SIZE);

        if (res.error) {
          if (MISSING_SCHEMA_CODES.has(res.error.code ?? '')) {
            trackStatus = 'unavailable';
            rawTrackEvidence.length = 0;
          } else {
            trackStatus = 'error';
            trackError = 'Unable to check track update evidence right now.';
            rawTrackEvidence.length = 0;
          }
        } else if (Array.isArray(res.data)) {
          for (const row of res.data) {
            rawTrackEvidence.push(...sanitizePublicTrackEvidenceRow(row, trackedSet, nowMs));
          }
        }
      } catch {
        trackStatus = 'error';
        trackError = 'Unable to check track update evidence right now.';
        rawTrackEvidence.length = 0;
      }
    }
  }

  const supersedingRecords: PublicDigestSupersessionRecord[] = [];
  if (conditionsStatus === 'ok' && rawConditions.length > 0) {
    const activeIdSet = new Set<string>();
    const activeIds: string[] = [];
    for (const cond of rawConditions) {
      if (!activeIdSet.has(cond.id)) {
        activeIdSet.add(cond.id);
        activeIds.push(cond.id);
      }
    }

    for (let i = 0; i < activeIds.length; i += DIGEST_QUERY_CHUNK_SIZE) {
      if (input.signal?.aborted) {
        return emptyFailClosed('aborted', normalized.totalUnique, 0, normalized.truncated);
      }
      if (conditionsStatus !== 'ok') break;

      const idChunk = activeIds.slice(i, i + DIGEST_QUERY_CHUNK_SIZE);
      try {
        const res = await client
          .from('route_conditions')
          .select(DIGEST_SAFE_CONDITION_COLUMNS)
          .in('supersedes_id', idChunk)
          .in('status', [...PUBLIC_SUPERSESSION_STATUSES])
          .order('reported_at', { ascending: false })
          .limit(DIGEST_CONDITIONS_CHUNK_LIMIT);

        if (res.error) {
          if (MISSING_SCHEMA_CODES.has(res.error.code ?? '')) {
            conditionsStatus = 'unavailable';
          } else {
            conditionsStatus = 'error';
            conditionsError = 'Unable to load public condition updates right now.';
          }
          rawConditions.length = 0;
          supersedingRecords.length = 0;
          break;
        }
        if (!Array.isArray(res.data)) {
          conditionsStatus = 'error';
          conditionsError = 'Unable to load public condition updates right now.';
          rawConditions.length = 0;
          supersedingRecords.length = 0;
          break;
        }
        if (res.data.length >= DIGEST_CONDITIONS_CHUNK_LIMIT) {
          conditionsStatus = 'error';
          conditionsError = 'Unable to verify complete public condition updates right now.';
          rawConditions.length = 0;
          supersedingRecords.length = 0;
          break;
        }
        for (const row of res.data) {
          const clean = sanitizePublicDigestSupersessionRow(row, trackedSet, activeIdSet, nowMs);
          if (clean) supersedingRecords.push(clean);
        }
      } catch {
        conditionsStatus = 'error';
        conditionsError = 'Unable to load public condition updates right now.';
        rawConditions.length = 0;
        supersedingRecords.length = 0;
        break;
      }
    }
  }

  if (input.signal?.aborted) {
    return emptyFailClosed('aborted', normalized.totalUnique, 0, normalized.truncated);
  }

  const postSessionOk = await verifySessionUser(client, expectedUserId);
  if (input.signal?.aborted) {
    return emptyFailClosed('aborted', normalized.totalUnique, 0, normalized.truncated);
  }
  if (!postSessionOk) {
    return emptyFailClosed(
      'auth_mismatch',
      normalized.totalUnique,
      0,
      normalized.truncated,
      'Active session changed; discarded stale saved ride updates.',
    );
  }

  const dedupedTrack = new Map<string, PublicTrackEvidence>();
  for (const ev of rawTrackEvidence) {
    const key = `${ev.routeId}:${ev.kind}:${ev.occurredAt.slice(0, 16)}`;
    if (!dedupedTrack.has(key)) dedupedTrack.set(key, ev);
  }

  return {
    conditions:
      conditionsStatus === 'ok'
        ? filterUnsupersededDigestConditions(rawConditions, { nowMs, supersedingRecords })
        : [],
    trackEvidence: trackStatus === 'ok' ? Array.from(dedupedTrack.values()) : [],
    conditionsStatus,
    trackStatus,
    trackedCountRequested: normalized.totalUnique,
    trackedCountQueried: normalized.ids.length,
    truncated: normalized.truncated,
    error: conditionsError ?? trackError,
  };
}
