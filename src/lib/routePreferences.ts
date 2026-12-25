import type { StopLayer } from './stopsWeather.ts';

export interface RoutePreferences {
  reversed: boolean;
  selectedLayers: StopLayer[];
  itineraryOnly: boolean;
  addedIds: string[];
  addedLayers: Record<string, StopLayer>;
  dismissedIds: string[];
  manualRangeKm: number | null;
}

const KEY_PREFIX = 'rocketmoto.routePrefs.v1:';
const DEFAULT_SELECTED_LAYERS: readonly StopLayer[] = ['fuel', 'rest'];
const VALID_STOP_LAYERS = new Set<StopLayer>(['fuel', 'rest', 'services', 'viewpoints']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_ID_LENGTH = 160;
const MAX_SCOPE_LENGTH = 128;
const MIN_MANUAL_RANGE_KM = 20;
const MAX_MANUAL_RANGE_KM = 1200;

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStopLayer(value: unknown): value is StopLayer {
  return typeof value === 'string' && VALID_STOP_LAYERS.has(value as StopLayer);
}

function isSafeId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= MAX_ID_LENGTH && !FORBIDDEN_KEYS.has(trimmed);
}

function sanitizeIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (!isSafeId(item)) continue;
    const trimmed = item.trim();
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function sanitizeSelectedLayers(value: unknown): StopLayer[] {
  if (!Array.isArray(value)) return [...DEFAULT_SELECTED_LAYERS];
  const seen = new Set<StopLayer>();
  const out: StopLayer[] = [];
  for (const item of value) {
    if (!isStopLayer(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function sanitizeAddedLayers(value: unknown): Record<string, StopLayer> {
  const out: Record<string, StopLayer> = {};
  if (!isPlainObject(value)) return out;
  for (const key of Object.keys(value)) {
    if (!isSafeId(key)) continue;
    const layer = value[key];
    if (!isStopLayer(layer)) continue;
    out[key.trim()] = layer;
  }
  return out;
}

function sanitizeManualRangeKm(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < MIN_MANUAL_RANGE_KM || value > MAX_MANUAL_RANGE_KM) return null;
  return value;
}

function defaultRoutePreferences(): RoutePreferences {
  return {
    reversed: false,
    selectedLayers: [...DEFAULT_SELECTED_LAYERS],
    itineraryOnly: false,
    addedIds: [],
    addedLayers: {},
    dismissedIds: [],
    manualRangeKm: null,
  };
}

function sanitizeRoutePreferences(raw: unknown): RoutePreferences {
  if (!isPlainObject(raw)) return defaultRoutePreferences();
  return {
    reversed: typeof raw.reversed === 'boolean' ? raw.reversed : false,
    selectedLayers: hasOwn(raw, 'selectedLayers')
      ? sanitizeSelectedLayers(raw.selectedLayers)
      : [...DEFAULT_SELECTED_LAYERS],
    itineraryOnly: typeof raw.itineraryOnly === 'boolean' ? raw.itineraryOnly : false,
    addedIds: hasOwn(raw, 'addedIds') ? sanitizeIdList(raw.addedIds) : [],
    addedLayers: hasOwn(raw, 'addedLayers') ? sanitizeAddedLayers(raw.addedLayers) : {},
    dismissedIds: hasOwn(raw, 'dismissedIds') ? sanitizeIdList(raw.dismissedIds) : [],
    manualRangeKm: hasOwn(raw, 'manualRangeKm') ? sanitizeManualRangeKm(raw.manualRangeKm) : null,
  };
}

function checksumHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function buildStorageKey(rideKey: string): string | null {
  if (typeof rideKey !== 'string' || rideKey.trim().length === 0) return null;

  try {
    const parsed: unknown = JSON.parse(rideKey);
    if (Array.isArray(parsed) && parsed.length === 2 && typeof parsed[1] === 'string') {
      const rawUser = typeof parsed[0] === 'string' && parsed[0].trim().length > 0
        ? parsed[0].trim().slice(0, MAX_SCOPE_LENGTH)
        : 'guest';
      const routePart = parsed[1];
      const sepIndex = routePart.indexOf('::');
      const routeId = (sepIndex >= 0 ? routePart.slice(0, sepIndex) : routePart)
        .trim()
        .slice(0, MAX_SCOPE_LENGTH);
      const waypointsPart = sepIndex >= 0 ? routePart.slice(sepIndex + 2) : '';
      const wpChecksum = checksumHex(waypointsPart);
      return `${KEY_PREFIX}u=${encodeURIComponent(rawUser)}:r=${encodeURIComponent(routeId)}:w=${wpChecksum}`;
    }
  } catch {
    // Non-JSON rideKey falls back to hashed key so raw coordinates never leak.
  }

  return `${KEY_PREFIX}k=${checksumHex(rideKey)}`;
}

function resolveStorage(storage?: Storage): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readStoredPreferences(
  target: Storage,
  key: string,
): { ok: true; value: RoutePreferences } | { ok: false } {
  let raw: string | null;
  try {
    raw = target.getItem(key);
  } catch {
    return { ok: false };
  }

  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: true, value: defaultRoutePreferences() };
  }

  try {
    return { ok: true, value: sanitizeRoutePreferences(JSON.parse(raw)) };
  } catch {
    return { ok: true, value: defaultRoutePreferences() };
  }
}

export function readRoutePreferences(rideKey: string, storage?: Storage): RoutePreferences {
  const key = buildStorageKey(rideKey);
  const target = resolveStorage(storage);
  if (!key || !target) return defaultRoutePreferences();
  const loaded = readStoredPreferences(target, key);
  return loaded.ok ? loaded.value : defaultRoutePreferences();
}

export function patchRoutePreferences(
  rideKey: string,
  patch: Partial<RoutePreferences>,
  storage?: Storage,
): boolean {
  const key = buildStorageKey(rideKey);
  const target = resolveStorage(storage);
  if (!key || !target || !isPlainObject(patch)) return false;

  const loaded = readStoredPreferences(target, key);
  if (!loaded.ok) return false;
  const current = loaded.value;
  const next: RoutePreferences = {
    reversed:
      hasOwn(patch, 'reversed') && typeof patch.reversed === 'boolean'
        ? patch.reversed
        : current.reversed,
    selectedLayers:
      hasOwn(patch, 'selectedLayers') && Array.isArray(patch.selectedLayers)
        ? sanitizeSelectedLayers(patch.selectedLayers)
        : current.selectedLayers,
    itineraryOnly:
      hasOwn(patch, 'itineraryOnly') && typeof patch.itineraryOnly === 'boolean'
        ? patch.itineraryOnly
        : current.itineraryOnly,
    addedIds:
      hasOwn(patch, 'addedIds') && Array.isArray(patch.addedIds)
        ? sanitizeIdList(patch.addedIds)
        : current.addedIds,
    addedLayers:
      hasOwn(patch, 'addedLayers') && isPlainObject(patch.addedLayers)
        ? sanitizeAddedLayers(patch.addedLayers)
        : current.addedLayers,
    dismissedIds:
      hasOwn(patch, 'dismissedIds') && Array.isArray(patch.dismissedIds)
        ? sanitizeIdList(patch.dismissedIds)
        : current.dismissedIds,
    manualRangeKm:
      hasOwn(patch, 'manualRangeKm') && patch.manualRangeKm !== undefined
        ? sanitizeManualRangeKm(patch.manualRangeKm)
        : current.manualRangeKm,
  };

  try {
    target.setItem(key, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}
