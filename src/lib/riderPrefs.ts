import type { RouteTag, SurfaceType } from '../types.ts';

export const RIDER_PREFS_VERSION = 1;
export const RIDER_PREFS_METADATA_KEY = 'rmPrivatePrefs';
export const MAX_GARAGE_BIKES = 12;
export const MAX_DISMISSED_ROUTES = 100;
export const MAX_MUTED_ROUTES = 100;
export const MAX_READ_DIGEST_EVENTS = 250;
export const MIN_BIKE_RANGE_KM = 15;
export const MAX_BIKE_RANGE_KM = 1500;

export const BIKE_SKILL_LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'] as const;
export type BikeSkillLevel = (typeof BIKE_SKILL_LEVELS)[number];

export const BIKE_TERRAIN_OPTIONS = [
  'paved',
  'mixed',
  'gravel',
  'dirt',
  'curves',
  'mountain',
  'desert',
  'forest',
  'touring',
  'street',
  'water',
] as const;
export type BikeTerrainOption = (typeof BIKE_TERRAIN_OPTIONS)[number];

const ALLOWED_SKILLS = new Set<string>(BIKE_SKILL_LEVELS);
const ALLOWED_TERRAINS = new Set<string>(BIKE_TERRAIN_OPTIONS);
const ALLOWED_SURFACES = new Set<string>(['paved', 'mixed', 'gravel']);
const ALLOWED_TAGS = new Set<string>([
  'scenic',
  'curves',
  'mountain',
  'coastal',
  'desert',
  'forest',
  'street',
  'dirt',
  'touring',
  'water',
]);

export interface GarageBike {
  id: string;
  name: string;
  rangeKm: number;
  terrain: string[];
  skill: BikeSkillLevel;
}

export interface DismissedSignalHint {
  routeId: string;
  surface?: Exclude<SurfaceType, 'unknown'>;
  tags: RouteTag[];
  dismissedAt: string;
}

export interface DigestPrefs {
  enabled: boolean;
  mutedRouteIds: string[];
  readEventIds: string[];
  lastCheckedAt: string | null;
}

export interface RiderPrivatePrefs {
  version: typeof RIDER_PREFS_VERSION;
  personalizationEnabled: boolean;
  dismissedRouteIds: string[];
  dismissedSignals: DismissedSignalHint[];
  garage: {
    bikes: GarageBike[];
    activeBikeId: string | null;
  };
  digest: DigestPrefs;
  updatedAt: string | null;
}

export interface AuthSessionLike {
  user?: {
    id?: string | null;
    user_metadata?: Record<string, unknown> | null;
  } | null;
}

export interface RiderPrefsAuthClient {
  getSession: () => Promise<{
    data: { session: AuthSessionLike | null };
    error?: { message?: string } | null;
  }>;
  updateUser: (attrs: {
    data: Record<string, unknown>;
  }) => Promise<{ data: { user: AuthSessionLike['user'] | null } | null; error: { message?: string } | null }>;
}

export type RiderPrefsAuthResult =
  | { ok: true; prefs: RiderPrivatePrefs }
  | { ok: false; reason: 'auth_mismatch' | 'signed_out' | 'error'; error: string };

export interface RiderPrefsMutationResult {
  ok: boolean;
  error?: string;
}

export interface RiderPrefsViewState {
  prefs: RiderPrivatePrefs;
  loaded: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
}

export interface RiderPrefsControllerOptions {
  isLive: () => boolean;
  getAuthClient: () => RiderPrefsAuthClient | null;
  nowIso?: () => string;
}

interface RiderPrefsControllerState {
  liveUserId: string | null;
  livePrefs: RiderPrivatePrefs;
  liveLoaded: boolean;
  liveLoading: boolean;
  liveSaving: boolean;
  liveError: string | null;
  liveErrorReason: 'auth_mismatch' | 'signed_out' | 'error' | null;
  demoPrefsByUser: Record<string, RiderPrivatePrefs>;
}

function freezePrefs(prefs: RiderPrivatePrefs): RiderPrivatePrefs {
  Object.freeze(prefs.dismissedRouteIds);
  Object.freeze(prefs.dismissedSignals);
  Object.freeze(prefs.garage.bikes);
  Object.freeze(prefs.garage);
  Object.freeze(prefs.digest.mutedRouteIds);
  Object.freeze(prefs.digest.readEventIds);
  Object.freeze(prefs.digest);
  return Object.freeze(prefs);
}

const FROZEN_DEFAULT_PREFS: RiderPrivatePrefs = freezePrefs({
  version: RIDER_PREFS_VERSION,
  personalizationEnabled: true,
  dismissedRouteIds: [],
  dismissedSignals: [],
  garage: {
    bikes: [],
    activeBikeId: null,
  },
  digest: {
    enabled: false,
    mutedRouteIds: [],
    readEventIds: [],
    lastCheckedAt: null,
  },
  updatedAt: null,
});

export function createDefaultRiderPrefs(): RiderPrivatePrefs {
  return {
    version: RIDER_PREFS_VERSION,
    personalizationEnabled: true,
    dismissedRouteIds: [],
    dismissedSignals: [],
    garage: {
      bikes: [],
      activeBikeId: null,
    },
    digest: {
      enabled: false,
      mutedRouteIds: [],
      readEventIds: [],
      lastCheckedAt: null,
    },
    updatedAt: null,
  };
}

function sanitizeIdList(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed || trimmed.length > 120 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxLen) break;
  }
  return out;
}

function sanitizeIsoTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? trimmed : null;
}

export function sanitizeBikeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
}

export function sanitizeBikeRangeKm(raw: unknown): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  if (num < MIN_BIKE_RANGE_KM || num > MAX_BIKE_RANGE_KM) return null;
  return Math.round(num * 10) / 10;
}

export function sanitizeBikeTerrain(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const token = entry.trim().toLowerCase();
    if (!token || !ALLOWED_TERRAINS.has(token) || seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

export function sanitizeBikeSkill(raw: unknown): BikeSkillLevel {
  if (typeof raw === 'string' && ALLOWED_SKILLS.has(raw.trim())) {
    return raw.trim() as BikeSkillLevel;
  }
  return 'Intermediate';
}

export function sanitizeGarageBike(raw: unknown): GarageBike | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
  const name = sanitizeBikeName(obj.name);
  const rangeKm = sanitizeBikeRangeKm(obj.rangeKm);
  if (!id || !name || rangeKm === null) return null;
  return {
    id,
    name,
    rangeKm,
    terrain: sanitizeBikeTerrain(obj.terrain),
    skill: sanitizeBikeSkill(obj.skill),
  };
}

function sanitizeDismissedSignals(raw: unknown): DismissedSignalHint[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: DismissedSignalHint[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const routeId = typeof obj.routeId === 'string' ? obj.routeId.trim().slice(0, 120) : '';
    if (!routeId || seen.has(routeId)) continue;
    seen.add(routeId);
    const surface =
      typeof obj.surface === 'string' && ALLOWED_SURFACES.has(obj.surface)
        ? (obj.surface as Exclude<SurfaceType, 'unknown'>)
        : undefined;
    const rawTags = Array.isArray(obj.tags) ? obj.tags : [];
    const tags = Array.from(
      new Set(
        rawTags
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.trim().toLowerCase())
          .filter((t): t is RouteTag => ALLOWED_TAGS.has(t)),
      ),
    ).slice(0, 6);
    const dismissedAt = sanitizeIsoTimestamp(obj.dismissedAt) ?? new Date(0).toISOString();
    out.push({
      routeId,
      ...(surface ? { surface } : {}),
      tags,
      dismissedAt,
    });
    if (out.length >= MAX_DISMISSED_ROUTES) break;
  }
  return out;
}

/**
 * Strictly allow-lists private rider preferences.
 * Never copies tokens, emails, raw user_metadata, route notes, or private comments.
 */
export function sanitizeRiderPrivatePrefs(raw: unknown): RiderPrivatePrefs {
  const defaults = createDefaultRiderPrefs();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const rawGarage = obj.garage && typeof obj.garage === 'object'
    ? (obj.garage as Record<string, unknown>)
    : null;
  const bikes: GarageBike[] = [];
  const seenBikeIds = new Set<string>();
  if (rawGarage && Array.isArray(rawGarage.bikes)) {
    for (const entry of rawGarage.bikes) {
      const clean = sanitizeGarageBike(entry);
      if (!clean || seenBikeIds.has(clean.id)) continue;
      seenBikeIds.add(clean.id);
      bikes.push(clean);
      if (bikes.length >= MAX_GARAGE_BIKES) break;
    }
  }
  const requestedActiveBikeId =
    rawGarage && typeof rawGarage.activeBikeId === 'string'
      ? rawGarage.activeBikeId.trim()
      : null;
  const activeBikeId =
    requestedActiveBikeId && seenBikeIds.has(requestedActiveBikeId)
      ? requestedActiveBikeId
      : bikes.length > 0
        ? bikes[0].id
        : null;

  const rawDigest = obj.digest && typeof obj.digest === 'object'
    ? (obj.digest as Record<string, unknown>)
    : null;

  const dismissedRouteIds = sanitizeIdList(obj.dismissedRouteIds, MAX_DISMISSED_ROUTES);
  const dismissedSet = new Set(dismissedRouteIds);
  const dismissedSignals = sanitizeDismissedSignals(obj.dismissedSignals)
    .filter((hint) => dismissedSet.has(hint.routeId));

  return {
    version: RIDER_PREFS_VERSION,
    personalizationEnabled:
      typeof obj.personalizationEnabled === 'boolean'
        ? obj.personalizationEnabled
        : defaults.personalizationEnabled,
    dismissedRouteIds,
    dismissedSignals,
    garage: {
      bikes,
      activeBikeId,
    },
    digest: {
      enabled: rawDigest ? Boolean(rawDigest.enabled) : false,
      mutedRouteIds: rawDigest ? sanitizeIdList(rawDigest.mutedRouteIds, MAX_MUTED_ROUTES) : [],
      readEventIds: rawDigest ? sanitizeIdList(rawDigest.readEventIds, MAX_READ_DIGEST_EVENTS) : [],
      lastCheckedAt: rawDigest ? sanitizeIsoTimestamp(rawDigest.lastCheckedAt) : null,
    },
    updatedAt: sanitizeIsoTimestamp(obj.updatedAt),
  };
}

export function getActiveGarageBike(prefs: RiderPrivatePrefs): GarageBike | null {
  if (!prefs.garage.bikes.length) return null;
  if (prefs.garage.activeBikeId) {
    const match = prefs.garage.bikes.find((b) => b.id === prefs.garage.activeBikeId);
    if (match) return match;
  }
  return prefs.garage.bikes[0] ?? null;
}

export function resetSuggestionPrefs(prefs: RiderPrivatePrefs, nowIso = new Date().toISOString()): RiderPrivatePrefs {
  return {
    ...prefs,
    personalizationEnabled: true,
    dismissedRouteIds: [],
    dismissedSignals: [],
    updatedAt: nowIso,
  };
}

/**
 * Loads private rider preferences strictly from the verified signed-in user's
 * Supabase auth metadata. Rejects mismatched sessions without reading stale data.
 */
export async function loadRiderPrivatePrefsFromAuth(
  client: RiderPrefsAuthClient,
  expectedUserId: string,
): Promise<RiderPrefsAuthResult> {
  const cleanExpected = expectedUserId.trim();
  if (!cleanExpected) {
    return { ok: false, reason: 'signed_out', error: 'Sign in required.' };
  }
  try {
    const sessionRes = await client.getSession();
    if (sessionRes?.error) {
      return {
        ok: false,
        reason: 'error',
        error: sessionRes.error.message || 'Unable to verify active session.',
      };
    }
    const sessionUser = sessionRes.data.session?.user;
    if (!sessionUser?.id) {
      return { ok: false, reason: 'signed_out', error: 'No active session.' };
    }
    if (sessionUser.id !== cleanExpected) {
      return { ok: false, reason: 'auth_mismatch', error: 'Active session changed.' };
    }
    const raw = sessionUser.user_metadata?.[RIDER_PREFS_METADATA_KEY];
    return { ok: true, prefs: sanitizeRiderPrivatePrefs(raw) };
  } catch (err) {
    return {
      ok: false,
      reason: 'error',
      error: err instanceof Error ? err.message : 'Unable to load rider preferences.',
    };
  }
}

/**
 * Persists sanitized private rider preferences to Supabase auth metadata under a
 * single namespaced key, guarded by an exact user ID check before and after write.
 * Never copies tokens, emails, notes, or unrelated user_metadata fields.
 */
export async function saveRiderPrivatePrefsToAuth(
  client: RiderPrefsAuthClient,
  expectedUserId: string,
  nextPrefs: RiderPrivatePrefs,
  options?: { nowIso?: string },
): Promise<RiderPrefsAuthResult> {
  const cleanExpected = expectedUserId.trim();
  if (!cleanExpected) {
    return { ok: false, reason: 'signed_out', error: 'Sign in required.' };
  }
  try {
    const preSession = await client.getSession();
    if (preSession?.error) {
      return {
        ok: false,
        reason: 'error',
        error: preSession.error.message || 'Unable to verify active session.',
      };
    }
    const preUserId = preSession.data.session?.user?.id ?? null;
    if (!preUserId) {
      return { ok: false, reason: 'signed_out', error: 'No active session.' };
    }
    if (preUserId !== cleanExpected) {
      return { ok: false, reason: 'auth_mismatch', error: 'Account switched; preference save aborted.' };
    }

    const sanitized = sanitizeRiderPrivatePrefs({
      ...nextPrefs,
      updatedAt: options?.nowIso ?? new Date().toISOString(),
    });

    const res = await client.updateUser({
      data: {
        [RIDER_PREFS_METADATA_KEY]: sanitized,
      },
    });
    if (res?.error) {
      return {
        ok: false,
        reason: 'error',
        error: res.error.message || 'Could not save preferences.',
      };
    }

    const updateUserId = res?.data?.user?.id ?? null;
    if (updateUserId && updateUserId !== cleanExpected) {
      return { ok: false, reason: 'auth_mismatch', error: 'Account switched during save.' };
    }

    // Re-verify active session after updateUser in case the session signed out
    // or switched while the write was in flight (even if updateUser echoed the old user ID).
    const postSession = await client.getSession();
    if (postSession?.error) {
      return {
        ok: false,
        reason: 'error',
        error: postSession.error.message || 'Unable to verify active session after save.',
      };
    }
    const postUserId = postSession.data.session?.user?.id ?? null;
    if (!postUserId) {
      return { ok: false, reason: 'signed_out', error: 'Session ended during save.' };
    }
    if (postUserId !== cleanExpected) {
      return { ok: false, reason: 'auth_mismatch', error: 'Account switched during save.' };
    }

    const serverMeta = res?.data?.user?.user_metadata?.[RIDER_PREFS_METADATA_KEY];
    return {
      ok: true,
      prefs: serverMeta !== undefined ? sanitizeRiderPrivatePrefs(serverMeta) : sanitized,
    };
  } catch (err) {
    return {
      ok: false,
      reason: 'error',
      error: err instanceof Error ? err.message : 'Unable to save rider preferences.',
    };
  }
}

/**
 * Stateful controller for private per-rider preferences shared by useRiderPrefs.
 *
 * Isolation & consistency invariants:
 * - Never exposes a previous user's prefs, errors, or saving state after account switch.
 * - Live mutations fail closed until the active user's prefs have loaded cleanly.
 * - Live mutations are serialized per scope so rapid updates never drop earlier writes.
 * - Stale in-flight loads cannot overwrite newer committed saves, and account switches
 *   or auth_mismatch/signed_out errors invalidate all queued/in-flight work immediately.
 * - Demo mode stays strictly in memory keyed by rider ID.
 */
export function createRiderPrefsController(options: RiderPrefsControllerOptions) {
  const getNowIso = options.nowIso ?? (() => new Date().toISOString());
  const listeners = new Set<() => void>();

  let state: RiderPrefsControllerState = {
    liveUserId: null,
    livePrefs: FROZEN_DEFAULT_PREFS,
    liveLoaded: true,
    liveLoading: false,
    liveSaving: false,
    liveError: null,
    liveErrorReason: null,
    demoPrefsByUser: {},
  };

  let scopeSeq = 0;
  let loadSeq = 0;
  let saveSeq = 0;
  let committedSaveSeq = 0;
  let inFlightSaveCount = 0;
  let saveChain: Promise<void> = Promise.resolve();

  function emit() {
    for (const listener of listeners) {
      listener();
    }
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function ensureLiveScope(userId: string | null): boolean {
    if (state.liveUserId === userId) return false;
    scopeSeq += 1;
    loadSeq += 1;
    saveSeq += 1;
    inFlightSaveCount = 0;
    saveChain = Promise.resolve();
    state = {
      ...state,
      liveUserId: userId,
      livePrefs: FROZEN_DEFAULT_PREFS,
      liveLoaded: !userId,
      liveLoading: Boolean(userId),
      liveSaving: false,
      liveError: null,
      liveErrorReason: null,
    };
    return true;
  }

  function failClosedLiveScope(
    userId: string,
    error: string,
    reason: 'auth_mismatch' | 'signed_out',
  ) {
    if (state.liveUserId !== userId) return;
    scopeSeq += 1;
    loadSeq += 1;
    saveSeq += 1;
    inFlightSaveCount = 0;
    saveChain = Promise.resolve();
    state = {
      ...state,
      livePrefs: FROZEN_DEFAULT_PREFS,
      liveLoaded: false,
      liveLoading: false,
      liveSaving: false,
      liveError: error,
      liveErrorReason: reason,
    };
    emit();
  }

  async function loadFor(userId: string | null): Promise<void> {
    if (!options.isLive()) return;
    const cleanUserId = userId?.trim() || null;
    if (!cleanUserId) {
      if (ensureLiveScope(null)) emit();
      return;
    }

    const changedScope = ensureLiveScope(cleanUserId);
    const adapter = options.getAuthClient();
    if (!adapter) {
      state = {
        ...state,
        livePrefs: FROZEN_DEFAULT_PREFS,
        liveLoaded: false,
        liveLoading: false,
        liveSaving: false,
        liveError: 'Authentication backend unavailable.',
        liveErrorReason: 'error',
      };
      emit();
      return;
    }

    const seq = ++loadSeq;
    const startScopeSeq = scopeSeq;
    const startCommittedSaveSeq = committedSaveSeq;
    if (changedScope || !state.liveLoading || state.liveError !== null) {
      state = {
        ...state,
        liveLoading: true,
        liveError: null,
        liveErrorReason: null,
      };
      emit();
    }

    const res = await loadRiderPrivatePrefsFromAuth(adapter, cleanUserId);
    if (
      startScopeSeq !== scopeSeq ||
      seq !== loadSeq ||
      state.liveUserId !== cleanUserId
    ) {
      return;
    }
    if (startCommittedSaveSeq !== committedSaveSeq) {
      if (state.liveLoading) {
        state = { ...state, liveLoading: false };
        emit();
      }
      return;
    }

    if (res.ok) {
      state = {
        ...state,
        livePrefs: freezePrefs(sanitizeRiderPrivatePrefs(res.prefs)),
        liveLoaded: true,
        liveLoading: false,
        liveError: null,
        liveErrorReason: null,
      };
      emit();
      return;
    }

    if (res.reason === 'auth_mismatch' || res.reason === 'signed_out') {
      failClosedLiveScope(cleanUserId, res.error, res.reason);
      return;
    }

    state = {
      ...state,
      livePrefs: FROZEN_DEFAULT_PREFS,
      liveLoaded: false,
      liveLoading: false,
      liveError: res.error,
      liveErrorReason: 'error',
    };
    emit();
  }

  function syncUser(userId: string | null): void {
    if (!options.isLive()) return;
    const cleanUserId = userId?.trim() || null;
    if (!cleanUserId) {
      if (ensureLiveScope(null)) emit();
      return;
    }
    if (state.liveUserId !== cleanUserId) {
      void loadFor(cleanUserId);
      return;
    }
    if (
      !state.liveLoaded &&
      !state.liveLoading &&
      state.liveErrorReason !== 'auth_mismatch' &&
      state.liveErrorReason !== 'signed_out'
    ) {
      void loadFor(cleanUserId);
    }
  }

  function getViewFor(userId: string | null): RiderPrefsViewState {
    const cleanUserId = userId?.trim() || null;
    if (!cleanUserId) {
      return {
        prefs: FROZEN_DEFAULT_PREFS,
        loaded: true,
        loading: false,
        saving: false,
        error: null,
      };
    }
    if (!options.isLive()) {
      return {
        prefs: state.demoPrefsByUser[cleanUserId] ?? FROZEN_DEFAULT_PREFS,
        loaded: true,
        loading: false,
        saving: false,
        error: null,
      };
    }
    if (state.liveUserId !== cleanUserId) {
      return {
        prefs: FROZEN_DEFAULT_PREFS,
        loaded: false,
        loading: true,
        saving: false,
        error: null,
      };
    }
    return {
      prefs: state.livePrefs,
      loaded: state.liveLoaded,
      loading: state.liveLoading,
      saving: state.liveSaving,
      error: state.liveError,
    };
  }

  async function commitPrefs(
    userId: string | null,
    updater: (prev: RiderPrivatePrefs) => RiderPrivatePrefs,
  ): Promise<RiderPrefsMutationResult> {
    const cleanUserId = userId?.trim() || null;
    if (!cleanUserId) {
      return { ok: false, error: 'Sign in to save personal preferences.' };
    }

    if (!options.isLive()) {
      const prev = state.demoPrefsByUser[cleanUserId] ?? FROZEN_DEFAULT_PREFS;
      const next = freezePrefs(
        sanitizeRiderPrivatePrefs({
          ...updater(prev),
          updatedAt: getNowIso(),
        }),
      );
      state = {
        ...state,
        demoPrefsByUser: {
          ...state.demoPrefsByUser,
          [cleanUserId]: next,
        },
      };
      emit();
      return { ok: true };
    }

    const adapter = options.getAuthClient();
    if (!adapter) {
      return { ok: false, error: 'Authentication backend unavailable.' };
    }

    if (state.liveUserId !== cleanUserId || !state.liveLoaded || state.liveLoading) {
      return {
        ok: false,
        error:
          state.liveUserId !== cleanUserId || state.liveLoading
            ? 'Preferences are still loading — please wait.'
            : 'Reload preferences before making changes.',
      };
    }

    const startScopeSeq = scopeSeq;
    inFlightSaveCount += 1;
    if (!state.liveSaving || state.liveError !== null) {
      state = { ...state, liveSaving: true, liveError: null, liveErrorReason: null };
      emit();
    }

    const runSave = async (): Promise<RiderPrefsMutationResult> => {
      if (startScopeSeq !== scopeSeq || state.liveUserId !== cleanUserId) {
        return { ok: false, error: 'Account changed before save finished.' };
      }
      if (!state.liveLoaded || state.liveLoading) {
        return {
          ok: false,
          error: state.liveLoading
            ? 'Preferences are still loading — please wait.'
            : 'Reload preferences before making changes.',
        };
      }

      const nowIso = getNowIso();
      const prev = state.livePrefs;
      const next = sanitizeRiderPrivatePrefs({
        ...updater(prev),
        updatedAt: nowIso,
      });

      const seq = ++saveSeq;
      const res = await saveRiderPrivatePrefsToAuth(adapter, cleanUserId, next, {
        nowIso,
      });

      if (startScopeSeq !== scopeSeq || state.liveUserId !== cleanUserId) {
        return { ok: false, error: 'Account changed before save finished.' };
      }
      if (seq !== saveSeq) {
        return { ok: false, error: 'Superseded by a newer preference update.' };
      }

      if (res.ok) {
        committedSaveSeq += 1;
        loadSeq += 1;
        state = {
          ...state,
          livePrefs: freezePrefs(sanitizeRiderPrivatePrefs(res.prefs)),
          liveLoaded: true,
          liveLoading: false,
          liveError: null,
          liveErrorReason: null,
        };
        return { ok: true };
      }

      if (res.reason === 'auth_mismatch' || res.reason === 'signed_out') {
        failClosedLiveScope(cleanUserId, res.error, res.reason);
        return { ok: false, error: res.error };
      }

      state = {
        ...state,
        liveError: res.error,
        liveErrorReason: 'error',
      };
      return { ok: false, error: res.error };
    };

    const task = saveChain.then(runSave, runSave);
    saveChain = task.then(
      () => undefined,
      () => undefined,
    );

    try {
      return await task;
    } finally {
      if (startScopeSeq === scopeSeq && state.liveUserId === cleanUserId) {
        inFlightSaveCount = Math.max(0, inFlightSaveCount - 1);
        const nextSaving = inFlightSaveCount > 0;
        if (state.liveSaving !== nextSaving) {
          state = { ...state, liveSaving: nextSaving };
        }
        emit();
      }
    }
  }

  return {
    subscribe,
    syncUser,
    loadFor,
    getViewFor,
    commitPrefs,
  };
}
