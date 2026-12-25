import type { SupabaseClient } from '@supabase/supabase-js';
import {
  LEADERBOARD_PAGE_SIZE,
  type ContributorRow,
  type LeaderboardDemoRider,
} from './leaderboards.ts';
import {
  SYNTHETIC_RETIRE_ACTIVE_CONTRIBUTORS,
  SYNTHETIC_RETIRE_TOTAL_COMPLETIONS,
  SYNTHETIC_SOFT_START_ACTIVE_CONTRIBUTORS,
  SYNTHETIC_TARGET_BOARD_SIZE,
  type SyntheticPolicyOptions,
  type SyntheticRankingStatus,
} from './leaderboardPolicy.ts';

export const LEADERBOARD_PAGE_MAX_LIMIT = 50;
export const LEADERBOARD_DEMO_MAX_ROWS = 50;

export function isLeaderboardsRoute(pathname: string): boolean {
  return /^\/leaderboards\/?$/.test(pathname);
}

export function clampLeaderboardLimit(limit?: number): number {
  const raw = typeof limit === 'number' && Number.isFinite(limit)
    ? Math.trunc(limit)
    : LEADERBOARD_PAGE_SIZE;
  return Math.min(Math.max(raw || LEADERBOARD_PAGE_SIZE, 1), LEADERBOARD_PAGE_MAX_LIMIT);
}

export function clampLeaderboardOffset(offset?: number): number {
  if (typeof offset !== 'number' || !Number.isFinite(offset)) return 0;
  return Math.max(Math.trunc(offset), 0);
}

export function isMissingLeaderboardRpcError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && ['42883', '42P01', 'PGRST202', 'PGRST205'].includes(code);
}

export interface LeaderboardRouteSummary {
  id: string;
  title: string;
  region: string;
  distanceKm: number;
  upvotes: number;
  downvotes: number;
  score: number;
  completionCount: number;
}

export interface LeaderboardContributorIdentity {
  id: string;
  username: string;
  createdAt: string;
}

export interface LeaderboardContributorSummary {
  id: string;
  username: string;
  createdAt: string;
  routesCreated: number;
  completions: number;
  notes: number;
}

export interface LeaderboardRoutesPageResult {
  status: 'ok' | 'unavailable';
  items: LeaderboardRouteSummary[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  contributor: LeaderboardContributorIdentity | null;
}

export interface LeaderboardContributorsPageResult {
  status: 'ok' | 'unavailable';
  items: LeaderboardContributorSummary[];
  total: number;
  activeContributorCount: number;
  realCompletionCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

function toFiniteNumber(raw: unknown, fallback = 0): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? num : fallback;
}

function mapRouteSummary(raw: unknown): LeaderboardRouteSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  if (!id) return null;
  const upvotes = Math.trunc(toFiniteNumber(row.upvotes));
  const downvotes = Math.trunc(toFiniteNumber(row.downvotes));
  const score = row.score !== undefined ? Math.trunc(toFiniteNumber(row.score)) : upvotes - downvotes;
  return {
    id,
    title: typeof row.title === 'string' ? row.title : '',
    region: typeof row.region === 'string' ? row.region : '',
    distanceKm: toFiniteNumber(row.distance_km),
    upvotes,
    downvotes,
    score,
    completionCount: Math.max(0, Math.trunc(toFiniteNumber(row.completion_count))),
  };
}

function mapContributorIdentity(raw: unknown): LeaderboardContributorIdentity | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const username = typeof row.username === 'string' ? row.username.trim() : '';
  if (!id || !username) return null;
  return {
    id,
    username,
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
  };
}

function mapContributorSummary(raw: unknown): LeaderboardContributorSummary | null {
  const identity = mapContributorIdentity(raw);
  if (!identity) return null;
  const row = raw as Record<string, unknown>;
  return {
    ...identity,
    routesCreated: Math.max(0, Math.trunc(toFiniteNumber(row.routes_created))),
    completions: Math.max(0, Math.trunc(toFiniteNumber(row.completions))),
    notes: Math.max(0, Math.trunc(toFiniteNumber(row.notes))),
  };
}

export function dedupeLeaderboardItems<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  if (incoming.length === 0) return [...existing];
  const seen = new Set(existing.map((item) => item.id));
  const out = [...existing];
  for (const item of incoming) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/**
 * Loads a bounded page of public top routes (or a specific contributor's routes)
 * via `leaderboard_routes_page`. Returns `status: 'unavailable'` when the migration
 * is missing and never falls back to unbounded table scans.
 */
export async function loadLeaderboardRoutesPage(
  client: SupabaseClient,
  options?: {
    limit?: number;
    offset?: number;
    contributorId?: string | null;
    signal?: AbortSignal;
  },
): Promise<LeaderboardRoutesPageResult> {
  const limit = clampLeaderboardLimit(options?.limit);
  const offset = clampLeaderboardOffset(options?.offset);
  const contributorId = options?.contributorId?.trim() || null;

  if (options?.signal?.aborted) {
    return {
      status: 'unavailable',
      items: [],
      total: 0,
      limit,
      offset,
      hasMore: false,
      contributor: null,
    };
  }

  const { data, error } = await client.rpc('leaderboard_routes_page', {
    p_limit: limit,
    p_offset: offset,
    p_contributor_id: contributorId,
  });

  if (error) {
    if (isMissingLeaderboardRpcError(error)) {
      return {
        status: 'unavailable',
        items: [],
        total: 0,
        limit,
        offset,
        hasMore: false,
        contributor: null,
      };
    }
    throw Object.assign(new Error(error.message), { code: error.code });
  }

  const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items = rawItems
    .map(mapRouteSummary)
    .filter((item): item is LeaderboardRouteSummary => item !== null);
  const total = Math.max(0, Math.trunc(toFiniteNumber(payload.total, items.length)));
  const returnedLimit = clampLeaderboardLimit(toFiniteNumber(payload.limit, limit));
  const returnedOffset = clampLeaderboardOffset(toFiniteNumber(payload.offset, offset));
  const hasMore = typeof payload.hasMore === 'boolean'
    ? payload.hasMore
    : returnedOffset + items.length < total;

  return {
    status: 'ok',
    items,
    total,
    limit: returnedLimit,
    offset: returnedOffset,
    hasMore,
    contributor: mapContributorIdentity(payload.contributor),
  };
}

/**
 * Loads a bounded page of public contributor aggregate counts via
 * `leaderboard_contributors_page`. Returns `status: 'unavailable'` when the
 * migration is missing and never falls back to unbounded table scans.
 */
export async function loadLeaderboardContributorsPage(
  client: SupabaseClient,
  options?: {
    limit?: number;
    offset?: number;
    signal?: AbortSignal;
  },
): Promise<LeaderboardContributorsPageResult> {
  const limit = clampLeaderboardLimit(options?.limit);
  const offset = clampLeaderboardOffset(options?.offset);

  if (options?.signal?.aborted) {
    return {
      status: 'unavailable',
      items: [],
      total: 0,
      activeContributorCount: 0,
      realCompletionCount: 0,
      limit,
      offset,
      hasMore: false,
    };
  }

  const { data, error } = await client.rpc('leaderboard_contributors_page', {
    p_limit: limit,
    p_offset: offset,
  });

  if (error) {
    if (isMissingLeaderboardRpcError(error)) {
      return {
        status: 'unavailable',
        items: [],
        total: 0,
        activeContributorCount: 0,
        realCompletionCount: 0,
        limit,
        offset,
        hasMore: false,
      };
    }
    throw Object.assign(new Error(error.message), { code: error.code });
  }

  const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items = rawItems
    .map(mapContributorSummary)
    .filter((item): item is LeaderboardContributorSummary => item !== null);
  const total = Math.max(0, Math.trunc(toFiniteNumber(payload.total, items.length)));
  const activeContributorCount = Math.max(
    0,
    Math.trunc(toFiniteNumber(payload.activeContributorCount, 0)),
  );
  const realCompletionCount = Math.max(
    0,
    Math.trunc(toFiniteNumber(payload.realCompletionCount, 0)),
  );
  const returnedLimit = clampLeaderboardLimit(toFiniteNumber(payload.limit, limit));
  const returnedOffset = clampLeaderboardOffset(toFiniteNumber(payload.offset, offset));
  const hasMore = typeof payload.hasMore === 'boolean'
    ? payload.hasMore
    : returnedOffset + items.length < total;

  return {
    status: 'ok',
    items,
    total,
    activeContributorCount,
    realCompletionCount,
    limit: returnedLimit,
    offset: returnedOffset,
    hasMore,
  };
}

/**
 * Bounded fetch for optional leaderboard-only demo placeholder riders.
 */
export async function loadBoundedLeaderboardDemoRiders(
  client: SupabaseClient,
  options?: { limit?: number; signal?: AbortSignal },
): Promise<LeaderboardDemoRider[]> {
  if (options?.signal?.aborted) return [];
  const limit = Math.min(
    Math.max(Math.trunc(options?.limit ?? LEADERBOARD_DEMO_MAX_ROWS) || LEADERBOARD_DEMO_MAX_ROWS, 1),
    LEADERBOARD_DEMO_MAX_ROWS,
  );
  try {
    const { data, error } = await client
      .from('leaderboard_demo_riders')
      .select('position,username')
      .order('position', { ascending: true })
      .limit(limit);
    if (error || !Array.isArray(data)) return [];
    return (data as Record<string, unknown>[])
      .filter(
        (row): row is { position: number; username: string } =>
          typeof row?.position === 'number' &&
          Number.isFinite(row.position) &&
          typeof row?.username === 'string' &&
          row.username.trim().length > 0,
      )
      .map((row) => ({ position: row.position, username: row.username.trim() }));
  } catch {
    return [];
  }
}

export interface PagedSyntheticPolicyResult {
  status: SyntheticRankingStatus;
  activeContributorCount: number;
  realRiderCount: number;
  realCompletionCount: number;
  syntheticAvailableCount: number;
  syntheticShownCount: number;
  syntheticRetiredCount: number;
  demoRows: Extract<ContributorRow, { kind: 'demo' }>[];
  explanation: string;
}

/**
 * Applies the RM-303 synthetic retirement policy using server-reported global
 * totals so paginated views preserve exact retirement thresholds and never show
 * placeholder demo rows before the final page of genuine riders.
 */
export function evaluatePagedSyntheticPolicy(
  params: {
    loadedRealUsernames: readonly string[];
    realRiderCount: number;
    activeContributorCount: number;
    realCompletionCount: number;
    hasMoreReal: boolean;
    demoRiders: readonly LeaderboardDemoRider[];
  },
  options?: SyntheticPolicyOptions,
): PagedSyntheticPolicyResult {
  const softStart = options?.softStartActiveContributors ?? SYNTHETIC_SOFT_START_ACTIVE_CONTRIBUTORS;
  const retireContributors = options?.retireActiveContributors ?? SYNTHETIC_RETIRE_ACTIVE_CONTRIBUTORS;
  const retireCompletions = options?.retireTotalCompletions ?? SYNTHETIC_RETIRE_TOTAL_COMPLETIONS;
  const targetBoardSize = options?.targetBoardSize ?? SYNTHETIC_TARGET_BOARD_SIZE;

  const { realRiderCount, activeContributorCount, realCompletionCount, hasMoreReal } = params;
  const taken = new Set(params.loadedRealUsernames.map((u) => u.trim().toLowerCase()).filter(Boolean));
  const candidateDemoRows: Extract<ContributorRow, { kind: 'demo' }>[] = [];

  for (const demo of [...params.demoRiders].sort((a, b) => a.position - b.position)) {
    const clean = demo.username.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (taken.has(key)) continue;
    taken.add(key);
    candidateDemoRows.push({
      kind: 'demo',
      id: `demo-${demo.position}-${key}`,
      position: demo.position,
      username: clean,
      routesCreated: 0,
      completions: 0,
      notes: 0,
    });
  }

  const syntheticAvailableCount = candidateDemoRows.length;
  const shouldRetireCompletely =
    activeContributorCount >= retireContributors ||
    realCompletionCount >= retireCompletions;

  if (syntheticAvailableCount === 0) {
    return {
      status: 'retired',
      activeContributorCount,
      realRiderCount,
      realCompletionCount,
      syntheticAvailableCount: 0,
      syntheticShownCount: 0,
      syntheticRetiredCount: 0,
      demoRows: [],
      explanation: 'Showing genuine community riders only.',
    };
  }

  if (shouldRetireCompletely) {
    return {
      status: 'retired',
      activeContributorCount,
      realRiderCount,
      realCompletionCount,
      syntheticAvailableCount,
      syntheticShownCount: 0,
      syntheticRetiredCount: syntheticAvailableCount,
      demoRows: [],
      explanation:
        `Synthetic placeholder riders have been retired (${activeContributorCount} active riders, ${realCompletionCount} completed rides).`,
    };
  }

  if (activeContributorCount >= softStart || realRiderCount >= targetBoardSize) {
    const remainingSlots = Math.max(0, targetBoardSize - realRiderCount);
    const keptDemoRows = remainingSlots > 0 ? candidateDemoRows.slice(0, remainingSlots) : [];
    const retiredCount = syntheticAvailableCount - keptDemoRows.length;
    const status: SyntheticRankingStatus = keptDemoRows.length === 0 ? 'retired' : 'phasing_out';
    return {
      status,
      activeContributorCount,
      realRiderCount,
      realCompletionCount,
      syntheticAvailableCount,
      syntheticShownCount: hasMoreReal ? 0 : keptDemoRows.length,
      syntheticRetiredCount: retiredCount,
      demoRows: hasMoreReal ? [] : keptDemoRows,
      explanation:
        status === 'retired'
          ? 'Synthetic placeholder riders have been retired as real riders filled the leaderboard.'
          : `Demo placeholder riders are phasing out as genuine participation grows (${activeContributorCount}/${retireContributors} active riders).`,
    };
  }

  return {
    status: 'seeding',
    activeContributorCount,
    realRiderCount,
    realCompletionCount,
    syntheticAvailableCount,
    syntheticShownCount: hasMoreReal ? 0 : syntheticAvailableCount,
    syntheticRetiredCount: 0,
    demoRows: hasMoreReal ? [] : candidateDemoRows,
    explanation:
      `Placeholder demo rows are clearly labeled and automatically retire at ${retireContributors} active riders or ${retireCompletions} real completions.`,
  };
}
