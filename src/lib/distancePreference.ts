import type { DistanceUnit } from '../types.ts';

export const EFFECTIVE_DISTANCE_UNIT_KEY = 'rocketmoto.distanceUnit.v1';
export const GUEST_DISTANCE_UNIT_KEY = 'rocketmoto.guestDistanceUnit.v1';
export const REGION_UNIT_ENDPOINT = '/distance-region';
export const REGION_FETCH_TIMEOUT_MS = 1200;

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface ResolveRegionalUnitOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  endpoint?: string;
  language?: string | null;
  cache?: boolean;
}

let cachedRegionalUnit: DistanceUnit | null = null;
let inFlightRegionalPromise: Promise<DistanceUnit> | null = null;

export function isDistanceUnit(value: unknown): value is DistanceUnit {
  return value === 'mi' || value === 'km';
}

export function parseDistanceUnit(value: unknown): DistanceUnit | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'mi' || normalized === 'km') return normalized;
  return null;
}

/**
 * Fallback locale heuristic: only an explicit US region subtag (e.g. en-US, es-US,
 * en-Latn-US) defaults to miles; bare language tags like "en" or non-US regions
 * default to kilometers.
 */
export function inferDistanceUnitFromLocale(language?: string | null): DistanceUnit {
  if (typeof language !== 'string') return 'km';
  const parts = language.trim().replace(/_/g, '-').split('-').filter(Boolean);
  if (parts.length < 2) return 'km';

  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.length === 1) break;
    if (part.length === 4 && /^[a-z]{4}$/i.test(part)) continue;
    if (part.length === 2 && /^[a-z]{2}$/i.test(part)) {
      return part.toUpperCase() === 'US' ? 'mi' : 'km';
    }
    break;
  }
  return 'km';
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readStorage(storage: StorageLike | null | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(storage: StorageLike | null | undefined, key: string, value: string): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function readGuestDistanceUnit(storage: StorageLike | null = getDefaultStorage()): DistanceUnit | null {
  return parseDistanceUnit(readStorage(storage, GUEST_DISTANCE_UNIT_KEY));
}

export function writeGuestDistanceUnit(
  unit: DistanceUnit,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  return writeStorage(storage, GUEST_DISTANCE_UNIT_KEY, unit);
}

export function readEffectiveDistanceUnit(storage: StorageLike | null = getDefaultStorage()): DistanceUnit | null {
  return parseDistanceUnit(readStorage(storage, EFFECTIVE_DISTANCE_UNIT_KEY));
}

export function writeEffectiveDistanceUnit(
  unit: DistanceUnit,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  return writeStorage(storage, EFFECTIVE_DISTANCE_UNIT_KEY, unit);
}

export function getRegionalDistanceUnit(): DistanceUnit {
  if (cachedRegionalUnit !== null) return cachedRegionalUnit;
  const language = typeof navigator !== 'undefined' ? navigator.language : undefined;
  return inferDistanceUnitFromLocale(language);
}

export function getPreferredGuestOrRegionalUnit(
  storage: StorageLike | null = getDefaultStorage(),
): DistanceUnit {
  return readGuestDistanceUnit(storage) ?? getRegionalDistanceUnit();
}

export function resolveEffectiveDistanceUnit(options: {
  activeUserUnit?: DistanceUnit | null;
  guestChoice?: DistanceUnit | null;
  regionalDefault?: DistanceUnit;
}): DistanceUnit {
  if (isDistanceUnit(options.activeUserUnit)) return options.activeUserUnit;
  if (isDistanceUnit(options.guestChoice)) return options.guestChoice;
  if (isDistanceUnit(options.regionalDefault)) return options.regionalDefault;
  return getRegionalDistanceUnit();
}

export function resetRegionalDistanceUnitCache(): void {
  cachedRegionalUnit = null;
  inFlightRegionalPromise = null;
}

async function fetchRegionalDistanceUnit(options: ResolveRegionalUnitOptions): Promise<DistanceUnit> {
  const language =
    options.language !== undefined
      ? options.language
      : typeof navigator !== 'undefined'
        ? navigator.language
        : undefined;
  const fallback = inferDistanceUnitFromLocale(language);
  const fetchFn = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (typeof fetchFn !== 'function') return fallback;

  const endpoint = options.endpoint ?? REGION_UNIT_ENDPOINT;
  const timeoutMs = options.timeoutMs ?? REGION_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));

  try {
    const res = await fetchFn(endpoint, {
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res || !res.ok) return fallback;
    const text = await res.text();
    return parseDistanceUnit(text) ?? fallback;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export function resolveRegionalDistanceUnit(
  options: ResolveRegionalUnitOptions = {},
): Promise<DistanceUnit> {
  const useCache = options.cache ?? true;
  if (useCache && cachedRegionalUnit !== null) {
    return Promise.resolve(cachedRegionalUnit);
  }
  if (useCache && inFlightRegionalPromise) {
    return inFlightRegionalPromise;
  }

  const promise = fetchRegionalDistanceUnit(options).then((unit) => {
    if (useCache) {
      cachedRegionalUnit = unit;
      inFlightRegionalPromise = null;
    }
    return unit;
  });

  if (useCache) {
    inFlightRegionalPromise = promise;
  }
  return promise;
}
