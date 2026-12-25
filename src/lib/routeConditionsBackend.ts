import { db, live } from './backend';
import {
  PUBLIC_CONDITION_COLUMNS,
  buildConditionRecord,
  validateConditionPhotos,
  type ConditionCategory,
  type ConditionDraftInput,
  type ConditionLifecycleStatus,
  type ConditionSeverity,
  type ConditionSourceType,
  type RouteCondition,
} from './routeConditions';
import type { ModerationStatus } from './moderation';

export interface LoadConditionsResult {
  conditions: RouteCondition[];
  supported: boolean;
  error: string | null;
}

export interface SaveConditionResult {
  ok: boolean;
  condition?: RouteCondition;
  error?: string;
}

const MISSING_SCHEMA_CODES = new Set(['42P01', '42883', 'PGRST202', 'PGRST205']);

// Strictly in-memory demo store (never localStorage). Cleared automatically on reload.
const demoConditionsStore = new Map<string, RouteCondition[]>();

export function resetDemoConditionsStore(): void {
  demoConditionsStore.clear();
}

function getDemoRouteList(routeId: string): RouteCondition[] {
  return [...(demoConditionsStore.get(routeId) ?? [])];
}

function putDemoCondition(record: RouteCondition): void {
  const existing = demoConditionsStore.get(record.routeId) ?? [];
  demoConditionsStore.set(record.routeId, [record, ...existing.filter((c) => c.id !== record.id)]);
}

function mapConditionRow(
  row: Record<string, unknown>,
  options: { includeReviewerMeta?: boolean } = {},
): RouteCondition | null {
  const id = typeof row.id === 'string' ? row.id : '';
  const routeId = typeof row.route_id === 'string' ? row.route_id : '';
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  if (!id || !routeId || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const sourceType: ConditionSourceType =
    row.source_type === 'official_restriction' ? 'official_restriction' : 'community_observation';
  const statusRaw = row.status;
  const status: ConditionLifecycleStatus =
    statusRaw === 'active' ||
    statusRaw === 'expired' ||
    statusRaw === 'resolved' ||
    statusRaw === 'pending_review' ||
    statusRaw === 'rejected'
      ? statusRaw
      : 'pending_review';
  const severityRaw = row.severity;
  const severity: ConditionSeverity =
    severityRaw === 'closure' ||
    severityRaw === 'hazard' ||
    severityRaw === 'caution' ||
    severityRaw === 'clear' ||
    severityRaw === 'info'
      ? severityRaw
      : 'caution';
  const categoryRaw = row.category;
  const category: ConditionCategory =
    categoryRaw === 'closure' ||
    categoryRaw === 'washout' ||
    categoryRaw === 'obstacle' ||
    categoryRaw === 'surface' ||
    categoryRaw === 'weather' ||
    categoryRaw === 'water_crossing' ||
    categoryRaw === 'construction' ||
    categoryRaw === 'wildlife' ||
    categoryRaw === 'clear' ||
    categoryRaw === 'other'
      ? categoryRaw
      : 'other';

  const photoUrlsRaw = Array.isArray(row.photo_urls)
    ? row.photo_urls.filter((u): u is string => typeof u === 'string')
    : [];

  return {
    id,
    routeId,
    lat,
    lng,
    sourceType,
    category,
    severity,
    summary: typeof row.summary === 'string' ? row.summary : '',
    details: typeof row.details === 'string' ? row.details : '',
    sourceRef: typeof row.source_ref === 'string' && row.source_ref.trim() ? row.source_ref : null,
    sourceUrl: typeof row.source_url === 'string' && row.source_url.trim() ? row.source_url : null,
    photoUrls: validateConditionPhotos(photoUrlsRaw, { allowDataUrl: true }),
    reportedAt: typeof row.reported_at === 'string' ? row.reported_at : '',
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : '',
    status,
    supersedesId: typeof row.supersedes_id === 'string' ? row.supersedes_id : null,
    moderationNote:
      options.includeReviewerMeta && typeof row.moderation_note === 'string' && row.moderation_note.trim()
        ? row.moderation_note
        : null,
    createdBy: typeof row.created_by === 'string' ? row.created_by : '',
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : '',
  };
}

export async function loadRouteConditions(
  routeId: string,
  options: { signal?: AbortSignal } = {},
): Promise<LoadConditionsResult> {
  if (!routeId) return { conditions: [], supported: true, error: null };
  if (!live || !db) {
    return {
      conditions: getDemoRouteList(routeId),
      supported: true,
      error: null,
    };
  }
  if (options.signal?.aborted) {
    return { conditions: [], supported: true, error: null };
  }

  try {
    const { data, error } = await db
      .from('route_conditions')
      .select(PUBLIC_CONDITION_COLUMNS)
      .eq('route_id', routeId)
      .order('reported_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(101);

    if (options.signal?.aborted) return { conditions: [], supported: true, error: null };
    if (error) {
      if (MISSING_SCHEMA_CODES.has(error.code ?? '')) {
        return { conditions: [], supported: false, error: null };
      }
      return { conditions: [], supported: true, error: error.message };
    }

    const rows = (data as Record<string, unknown>[] | null) ?? [];
    const list = rows.slice(0, 100)
      .map((row) => mapConditionRow(row, { includeReviewerMeta: false }))
      .filter((c): c is RouteCondition => c !== null);

    return {
      conditions: list,
      supported: true,
      error: rows.length > 100
        ? 'Only the latest 100 reports are shown. Earlier closures may still apply. Check agency notices.'
        : null,
    };
  } catch (e) {
    return {
      conditions: [],
      supported: true,
      error: e instanceof Error ? e.message : 'Unable to load current conditions.',
    };
  }
}

export async function submitRouteCondition(
  input: ConditionDraftInput,
  actor: { userId: string; moderation: ModerationStatus },
): Promise<SaveConditionResult> {
  const built = buildConditionRecord(input, actor);
  if (!built.ok) return built;
  const draft = built.record;

  if (!live || !db) {
    if (draft.supersedesId) {
      const target = getDemoRouteList(draft.routeId).find((c) => c.id === draft.supersedesId);
      if (!target) {
        return { ok: false, error: 'Correction target must be an existing condition on the same route.' };
      }
      if (
        draft.sourceType === 'community_observation' &&
        target.sourceType === 'official_restriction'
      ) {
        return { ok: false, error: 'Community observations cannot supersede official restrictions.' };
      }
    }
    putDemoCondition(draft);
    return { ok: true, condition: draft };
  }

  try {
    const session = (await db.auth.getSession()).data.session;
    if (!session?.user || session.user.id !== actor.userId) {
      return { ok: false, error: 'Sign in again to submit a condition report.' };
    }

    if (draft.supersedesId) {
      const { data: targetRow, error: targetError } = await db
        .from('route_conditions')
        .select('id,route_id,source_type')
        .eq('id', draft.supersedesId)
        .maybeSingle();
      if (targetError) {
        if (MISSING_SCHEMA_CODES.has(targetError.code ?? '')) {
          return { ok: false, error: 'Conditions database migration (20261224000300) is not applied yet.' };
        }
        return { ok: false, error: targetError.message };
      }
      const target = targetRow as { id?: unknown; route_id?: unknown; source_type?: unknown } | null;
      if (!target || target.route_id !== draft.routeId) {
        return { ok: false, error: 'Correction target must be an existing condition on the same route.' };
      }
      if (
        draft.sourceType === 'community_observation' &&
        target.source_type === 'official_restriction'
      ) {
        return { ok: false, error: 'Community observations cannot supersede official restrictions.' };
      }
    }

    const { data, error } = await db
      .from('route_conditions')
      .insert({
        route_id: draft.routeId,
        lat: draft.lat,
        lng: draft.lng,
        source_type: draft.sourceType,
        category: draft.category,
        severity: draft.severity,
        summary: draft.summary,
        details: draft.details,
        source_ref: draft.sourceRef,
        source_url: draft.sourceUrl,
        photo_urls: draft.photoUrls,
        reported_at: draft.reportedAt,
        expires_at: draft.expiresAt,
        status: draft.status,
        supersedes_id: draft.supersedesId,
        created_by: actor.userId,
      })
      .select(PUBLIC_CONDITION_COLUMNS)
      .single();

    if (error) {
      if (MISSING_SCHEMA_CODES.has(error.code ?? '')) {
        return { ok: false, error: 'Conditions database migration (20261224000300) is not applied yet.' };
      }
      return { ok: false, error: error.message };
    }

    const mapped = mapConditionRow(data as Record<string, unknown>, { includeReviewerMeta: false });
    if (!mapped) {
      return { ok: false, error: 'Condition saved but could not be read back.' };
    }
    return { ok: true, condition: mapped };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Unable to save condition report.',
    };
  }
}

export async function loadPendingRouteConditions(
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<LoadConditionsResult> {
  const safeLimit = Math.min(200, Math.max(1, Math.trunc(options.limit ?? 50)));
  if (!live || !db) {
    const pending: RouteCondition[] = [];
    for (const list of demoConditionsStore.values()) {
      for (const item of list) {
        if (item.status === 'pending_review') pending.push(item);
      }
    }
    pending.sort((a, b) => Date.parse(a.reportedAt) - Date.parse(b.reportedAt));
    return { conditions: pending.slice(0, safeLimit), supported: true, error: null };
  }
  if (options.signal?.aborted) {
    return { conditions: [], supported: true, error: null };
  }

  try {
    const { data, error } = await db.rpc('list_pending_route_conditions', {
      p_limit: safeLimit,
    });
    if (options.signal?.aborted) return { conditions: [], supported: true, error: null };
    if (error) {
      if (MISSING_SCHEMA_CODES.has(error.code ?? '')) {
        return { conditions: [], supported: false, error: null };
      }
      return { conditions: [], supported: true, error: error.message };
    }

    const list = ((data as Record<string, unknown>[]) ?? [])
      .map((row) => mapConditionRow(row, { includeReviewerMeta: true }))
      .filter((c): c is RouteCondition => c !== null);

    return { conditions: list, supported: true, error: null };
  } catch (e) {
    return {
      conditions: [],
      supported: true,
      error: e instanceof Error ? e.message : 'Unable to load pending condition reports.',
    };
  }
}

export async function resolveRouteConditionById(
  conditionId: string,
  routeId: string,
  actorUserId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!live || !db) {
    const list = getDemoRouteList(routeId);
    const target = list.find((c) => c.id === conditionId);
    if (!target) return { ok: false, error: 'Condition not found.' };
    if (target.createdBy !== actorUserId) {
      return { ok: false, error: 'Only the reporter can resolve this demo condition.' };
    }
    putDemoCondition({ ...target, status: 'resolved', updatedAt: new Date().toISOString() });
    return { ok: true };
  }

  try {
    const { error } = await db.rpc('resolve_route_condition', { p_id: conditionId });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Unable to resolve condition.' };
  }
}

export async function moderateRouteConditionById(
  conditionId: string,
  routeId: string,
  decision: 'approve' | 'reject' | 'expire',
  note = '',
): Promise<{ ok: boolean; error?: string }> {
  if (!live || !db) {
    const list = getDemoRouteList(routeId);
    const target = list.find((c) => c.id === conditionId);
    if (!target) return { ok: false, error: 'Condition not found.' };
    const status: ConditionLifecycleStatus =
      decision === 'approve' ? 'active' : decision === 'reject' ? 'rejected' : 'expired';
    putDemoCondition({
      ...target,
      status,
      moderationNote: note.trim() || null,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true };
  }

  try {
    const { error } = await db.rpc('moderate_route_condition', {
      p_id: conditionId,
      p_decision: decision,
      p_note: note.trim(),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Moderation action failed.' };
  }
}
