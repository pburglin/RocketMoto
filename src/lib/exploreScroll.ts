import { EXPLORE_PAGE_SIZE } from './explore.ts';
import type { StorageLike } from './explorePreferences.ts';

export const EXPLORE_SCROLL_KEY_PREFIX = 'rocketmoto:explore-scroll:v1:';
export const MAX_RESTORED_EXPLORE_ITEMS = 200;
export const MAX_SELECTED_LINK_INDEX = 20;

export type ExploreSheetSnap = 'collapsed' | 'half' | 'expanded';

const VALID_SHEET_SNAPS = new Set<ExploreSheetSnap>(['collapsed', 'half', 'expanded']);

export interface ExploreScrollSnapshot {
  filterKey: string;
  scrollY: number;
  listScrollTop?: number;
  sheetSnap?: ExploreSheetSnap;
  loadedCount: number;
  selectedRouteId?: string | null;
  selectedLinkIndex?: number | null;
}

function normalizeSheetSnap(value: unknown): ExploreSheetSnap | undefined {
  return typeof value === 'string' && VALID_SHEET_SNAPS.has(value as ExploreSheetSnap)
    ? (value as ExploreSheetSnap)
    : undefined;
}

function normalizeSelectedLinkIndex(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined;
  if (value < 0 || value > MAX_SELECTED_LINK_INDEX) return undefined;
  return value;
}

export function getExploreScrollKey(userId: string | null | undefined): string {
  const scope = typeof userId === 'string' && userId.trim().length > 0
    ? `user:${userId.trim()}`
    : 'guest';
  return `${EXPLORE_SCROLL_KEY_PREFIX}${scope}`;
}

export function getSafeSessionStorage(provided?: StorageLike | null): StorageLike | null {
  if (provided !== undefined) return provided;
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadExploreScrollSnapshot(
  userId: string | null | undefined,
  storage?: StorageLike | null,
): ExploreScrollSnapshot | null {
  const store = getSafeSessionStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(getExploreScrollKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExploreScrollSnapshot> | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.filterKey !== 'string') {
      return null;
    }
    const scrollY = Number(parsed.scrollY);
    const loadedCount = Number(parsed.loadedCount);
    if (!Number.isFinite(scrollY) || scrollY < 0 || !Number.isFinite(loadedCount) || loadedCount < 1) {
      return null;
    }
    const rawListScrollTop = parsed.listScrollTop === undefined ? 0 : Number(parsed.listScrollTop);
    const listScrollTop = Number.isFinite(rawListScrollTop) && rawListScrollTop > 0
      ? Math.round(rawListScrollTop)
      : 0;
    const sheetSnap = normalizeSheetSnap(parsed.sheetSnap);
    const selectedRouteId =
      typeof parsed.selectedRouteId === 'string' && parsed.selectedRouteId.trim().length > 0
        ? parsed.selectedRouteId.trim()
        : null;
    const selectedLinkIndex = normalizeSelectedLinkIndex(parsed.selectedLinkIndex);
    const snapshot: ExploreScrollSnapshot = {
      filterKey: parsed.filterKey,
      scrollY: Math.round(scrollY),
      loadedCount: Math.min(Math.max(Math.trunc(loadedCount), EXPLORE_PAGE_SIZE), MAX_RESTORED_EXPLORE_ITEMS),
    };
    if (listScrollTop > 0) {
      snapshot.listScrollTop = listScrollTop;
    }
    if (sheetSnap !== undefined) {
      snapshot.sheetSnap = sheetSnap;
    }
    if (selectedRouteId !== null) {
      snapshot.selectedRouteId = selectedRouteId;
    }
    if (selectedLinkIndex !== undefined) {
      snapshot.selectedLinkIndex = selectedLinkIndex;
    }
    return snapshot;
  } catch {
    return null;
  }
}

export function saveExploreScrollSnapshot(
  userId: string | null | undefined,
  snapshot: ExploreScrollSnapshot,
  storage?: StorageLike | null,
): void {
  const store = getSafeSessionStorage(storage);
  if (!store) return;
  try {
    const rawListScrollTop = snapshot.listScrollTop === undefined ? 0 : Number(snapshot.listScrollTop);
    const listScrollTop = Number.isFinite(rawListScrollTop) && rawListScrollTop > 0
      ? Math.round(rawListScrollTop)
      : 0;
    const sheetSnap = normalizeSheetSnap(snapshot.sheetSnap);
    const selectedRouteId =
      typeof snapshot.selectedRouteId === 'string' && snapshot.selectedRouteId.trim().length > 0
        ? snapshot.selectedRouteId.trim()
        : null;
    const selectedLinkIndex = normalizeSelectedLinkIndex(snapshot.selectedLinkIndex);
    const clean: ExploreScrollSnapshot = {
      filterKey: snapshot.filterKey,
      scrollY: Math.max(0, Math.round(Number(snapshot.scrollY) || 0)),
      loadedCount: Math.min(
        Math.max(Math.trunc(Number(snapshot.loadedCount) || EXPLORE_PAGE_SIZE), EXPLORE_PAGE_SIZE),
        MAX_RESTORED_EXPLORE_ITEMS,
      ),
    };
    if (listScrollTop > 0) {
      clean.listScrollTop = listScrollTop;
    }
    if (sheetSnap !== undefined) {
      clean.sheetSnap = sheetSnap;
    }
    if (selectedRouteId !== null) {
      clean.selectedRouteId = selectedRouteId;
    }
    if (selectedLinkIndex !== undefined) {
      clean.selectedLinkIndex = selectedLinkIndex;
    }
    store.setItem(getExploreScrollKey(userId), JSON.stringify(clean));
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

export function clearExploreScrollSnapshot(
  userId: string | null | undefined,
  storage?: StorageLike | null,
): void {
  const store = getSafeSessionStorage(storage);
  if (!store) return;
  try {
    store.removeItem(getExploreScrollKey(userId));
  } catch {
    // Ignore storage errors.
  }
}
