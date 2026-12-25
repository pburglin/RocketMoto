import { EXPLORE_PAGE_SIZE } from './explore.ts';
import type { StorageLike } from './explorePreferences.ts';

export const EXPLORE_SCROLL_KEY_PREFIX = 'rocketmoto:explore-scroll:v1:';
export const MAX_RESTORED_EXPLORE_ITEMS = 200;
export const MAX_SELECTED_LINK_INDEX = 20;
export const MAX_CARD_OFFSET_PX = 10000;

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
  anchorOffset?: number;
  cardViewportY?: number;
  cardListOffset?: number;
}

export interface DeepExploreWindowPlan {
  anchorOffset: number;
  prevOffset: number | null;
  maxRequests: number;
}

export interface DeepSlicePage<T> {
  items: T[];
  total: number;
  hasMore: boolean;
}

export interface DeepSliceResult<T, P extends DeepSlicePage<T>> {
  items: T[];
  baseOffset: number;
  nextOffset: number;
  hasMore: boolean;
  total: number;
  requestCount: number;
  targetPage: P;
  prevPage: P | null;
  nextPage: P | null;
  fellBackToStart: boolean;
  aborted: boolean;
}

export function alignExplorePageOffset(index: number, pageSize = EXPLORE_PAGE_SIZE): number {
  const safeSize = Math.max(1, Math.trunc(pageSize));
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.floor(Math.trunc(index) / safeSize) * safeSize;
}

export function isDeepExploreSnapshot(snapshot: ExploreScrollSnapshot | null | undefined): boolean {
  return Boolean(
    snapshot &&
    typeof snapshot.anchorOffset === 'number' &&
    Number.isInteger(snapshot.anchorOffset) &&
    snapshot.anchorOffset >= MAX_RESTORED_EXPLORE_ITEMS,
  );
}

export function planDeepExploreWindow(
  anchorOffset: number,
  pageSize = EXPLORE_PAGE_SIZE,
): DeepExploreWindowPlan {
  const safeSize = Math.max(1, Math.trunc(pageSize));
  const aligned = alignExplorePageOffset(anchorOffset, safeSize);
  const prevOffset = aligned >= safeSize ? aligned - safeSize : null;
  return {
    anchorOffset: aligned,
    prevOffset,
    maxRequests: prevOffset !== null ? 3 : 2,
  };
}

export function prependUniqueExploreItems<T>(
  existing: T[],
  incoming: T[],
  getId: (item: T) => string,
): T[] {
  if (incoming.length === 0) return existing;
  const seen = new Set<string>(existing.map(getId));
  const fresh: T[] = [];
  for (const item of incoming) {
    const id = getId(item);
    if (!seen.has(id)) {
      seen.add(id);
      fresh.push(item);
    }
  }
  return fresh.length > 0 ? [...fresh, ...existing] : existing;
}

export async function restoreDeepExploreSlice<T, P extends DeepSlicePage<T>>(
  anchorOffset: number,
  fetchPage: (offset: number, includeMapPins: boolean) => Promise<P>,
  getId: (item: T) => string,
  options?: { pageSize?: number; shouldContinue?: () => boolean },
): Promise<DeepSliceResult<T, P>> {
  const pageSize = options?.pageSize ?? EXPLORE_PAGE_SIZE;
  const shouldContinue = options?.shouldContinue ?? (() => true);
  const plan = planDeepExploreWindow(anchorOffset, pageSize);

  const targetPage = await fetchPage(plan.anchorOffset, true);
  let requestCount = 1;
  const aborted = (): DeepSliceResult<T, P> => ({
    items: [], baseOffset: plan.anchorOffset, nextOffset: plan.anchorOffset,
    hasMore: false, total: targetPage.total, requestCount, targetPage,
    prevPage: null, nextPage: null, fellBackToStart: false, aborted: true,
  });
  if (!shouldContinue()) return aborted();

  // If the catalog shrank past the saved anchor offset, fall back cleanly to page 0.
  if (targetPage.items.length === 0 && plan.anchorOffset > 0) {
    const startPage = await fetchPage(0, true);
    requestCount += 1;
    return {
      items: startPage.items,
      baseOffset: 0,
      nextOffset: startPage.items.length,
      hasMore: startPage.hasMore,
      total: startPage.total,
      requestCount,
      targetPage: startPage,
      prevPage: null,
      nextPage: null,
      fellBackToStart: true,
      aborted: !shouldContinue(),
    };
  }

  let prevPage: P | null = null;
  if (plan.prevOffset !== null && shouldContinue()) {
    prevPage = await fetchPage(plan.prevOffset, false);
    requestCount += 1;
  }
  if (!shouldContinue()) return aborted();

  let nextPage: P | null = null;
  const afterTargetOffset = plan.anchorOffset + targetPage.items.length;
  if (
    targetPage.hasMore &&
    targetPage.items.length > 0 &&
    requestCount < plan.maxRequests &&
    shouldContinue()
  ) {
    nextPage = await fetchPage(afterTargetOffset, false);
    requestCount += 1;
  }
  if (!shouldContinue()) return aborted();

  const ordered = [
    ...(prevPage ? prevPage.items : []),
    ...targetPage.items,
    ...(nextPage ? nextPage.items : []),
  ];
  const seen = new Set<string>();
  const items: T[] = [];
  for (const item of ordered) {
    const id = getId(item);
    if (!seen.has(id)) {
      seen.add(id);
      items.push(item);
    }
  }

  const baseOffset =
    prevPage && prevPage.items.length > 0 && plan.prevOffset !== null
      ? plan.prevOffset
      : plan.anchorOffset;
  const nextOffset = afterTargetOffset + (nextPage ? nextPage.items.length : 0);
  const hasMore = nextPage ? nextPage.hasMore : targetPage.hasMore;
  const total = nextPage ? nextPage.total : targetPage.total;

  return {
    items,
    baseOffset,
    nextOffset,
    hasMore,
    total,
    requestCount,
    targetPage,
    prevPage,
    nextPage,
    fellBackToStart: false,
    aborted: false,
  };
}

function normalizeAnchorOffset(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value > 2147483500 || value < MAX_RESTORED_EXPLORE_ITEMS) {
    return undefined;
  }
  return alignExplorePageOffset(value, EXPLORE_PAGE_SIZE);
}

function normalizeViewportOffset(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  if (Math.abs(rounded) > MAX_CARD_OFFSET_PX) return undefined;
  return rounded;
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
    const anchorOffset = normalizeAnchorOffset(parsed.anchorOffset);
    const cardViewportY = anchorOffset !== undefined ? normalizeViewportOffset(parsed.cardViewportY) : undefined;
    const cardListOffset = anchorOffset !== undefined ? normalizeViewportOffset(parsed.cardListOffset) : undefined;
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
    if (anchorOffset !== undefined) {
      snapshot.anchorOffset = anchorOffset;
      if (cardViewportY !== undefined) {
        snapshot.cardViewportY = cardViewportY;
      }
      if (cardListOffset !== undefined) {
        snapshot.cardListOffset = cardListOffset;
      }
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
    const anchorOffset = normalizeAnchorOffset(snapshot.anchorOffset);
    const cardViewportY = anchorOffset !== undefined ? normalizeViewportOffset(snapshot.cardViewportY) : undefined;
    const cardListOffset = anchorOffset !== undefined ? normalizeViewportOffset(snapshot.cardListOffset) : undefined;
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
    if (anchorOffset !== undefined) {
      clean.anchorOffset = anchorOffset;
      if (cardViewportY !== undefined) {
        clean.cardViewportY = cardViewportY;
      }
      if (cardListOffset !== undefined) {
        clean.cardListOffset = cardListOffset;
      }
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
