import { normalizePhotoSource } from './artwork.ts';

export interface CoverPhotoEntry {
  url: string | null;
  caption: string;
  candidates?: string[];
}

type FetchCoverFn = (routeId: string) => Promise<CoverPhotoEntry | null>;

const MAX_CONCURRENT = 3;
const cache = new Map<string, CoverPhotoEntry | null>();
const inFlight = new Map<string, Promise<CoverPhotoEntry | null>>();
const queue: Array<() => void> = [];
let activeCount = 0;

function drainQueue() {
  while (activeCount < MAX_CONCURRENT && queue.length > 0) {
    const start = queue.shift();
    if (!start) break;
    activeCount += 1;
    start();
  }
}

export function getCachedCoverPhoto(routeId: string): CoverPhotoEntry | null | undefined {
  return cache.get(routeId);
}

export function setCachedCoverPhoto(routeId: string, entry: CoverPhotoEntry | null): void {
  const normalizedCandidates = (entry?.candidates ?? [])
    .map((u) => normalizePhotoSource(u))
    .filter((u): u is string => Boolean(u));
  const primary = entry?.url ? normalizePhotoSource(entry.url) : normalizedCandidates[0] ?? null;
  if (!primary) {
    cache.set(routeId, null);
    return;
  }
  const all = normalizedCandidates.length > 0
    ? [primary, ...normalizedCandidates.filter((u) => u !== primary)]
    : [primary];
  cache.set(routeId, { url: primary, caption: entry?.caption ?? '', candidates: all });
}

export function invalidateCoverPhoto(routeId: string): void {
  cache.delete(routeId);
  inFlight.delete(routeId);
}

export function resetCoverPhotoCache(): void {
  cache.clear();
  inFlight.clear();
  queue.length = 0;
}

/**
 * Bounded, deduplicated, in-memory cover photo loader (max 3 concurrent requests).
 * Transient errors are not permanently cached so subsequent views can retry.
 */
export function loadCoverPhotoBounded(
  routeId: string,
  fetcher: FetchCoverFn,
): Promise<CoverPhotoEntry | null> {
  if (cache.has(routeId)) {
    return Promise.resolve(cache.get(routeId) ?? null);
  }
  const existing = inFlight.get(routeId);
  if (existing) return existing;

  const promise = new Promise<CoverPhotoEntry | null>((resolve) => {
    const execute = async () => {
      try {
        const result = await fetcher(routeId);
        const normalizedCandidates = (result?.candidates ?? [])
          .map((u) => normalizePhotoSource(u))
          .filter((u): u is string => Boolean(u));
        const safeUrl = result?.url ? normalizePhotoSource(result.url) : normalizedCandidates[0] ?? null;
        const all = safeUrl
          ? [safeUrl, ...normalizedCandidates.filter((u) => u !== safeUrl)]
          : [];
        const entry = safeUrl ? { url: safeUrl, caption: result?.caption ?? '', candidates: all } : null;
        cache.set(routeId, entry);
        resolve(entry);
      } catch {
        // Do not poison the cache on transient network errors
        resolve(null);
      } finally {
        inFlight.delete(routeId);
        activeCount = Math.max(0, activeCount - 1);
        drainQueue();
      }
    };
    queue.push(execute);
    drainQueue();
  });

  inFlight.set(routeId, promise);
  return promise;
}
