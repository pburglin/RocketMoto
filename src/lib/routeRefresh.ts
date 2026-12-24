const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MissingRouteLookupStatus = 'idle' | 'loading' | 'found' | 'error' | 'not_found';
export type EnsureRouteResult = 'found' | 'not_found' | 'stale';

export function isValidRouteId(id: string | undefined | null): id is string {
  return typeof id === 'string' && UUID_RE.test(id.trim());
}

export function makeRouteRefreshKey(navigationKey: string | undefined, routeId: string): string {
  return `${navigationKey || 'default'}:${routeId.trim().toLowerCase()}`;
}

interface LookupEntry {
  status: MissingRouteLookupStatus;
  promise: Promise<EnsureRouteResult> | null;
  generation: number;
}

/**
 * Per-(navigationKey, routeId) lookup manager safe under React StrictMode replay.
 * Mount -> cleanup -> remount reattaches to the same shared promise instead of
 * invalidating it and hanging forever. Retries explicitly clear the key first.
 */
export function createMissingRouteLookupManager() {
  const entries = new Map<string, LookupEntry>();
  let generation = 0;

  return {
    getStatus(navigationKey: string | undefined, routeId: string): MissingRouteLookupStatus {
      const key = makeRouteRefreshKey(navigationKey, routeId);
      return entries.get(key)?.status ?? 'idle';
    },

    clear(navigationKey: string | undefined, routeId: string): void {
      const key = makeRouteRefreshKey(navigationKey, routeId);
      entries.delete(key);
    },

    /**
     * Subscribes to the lookup for (navigationKey, routeId).
     * Reuses an existing in-flight or settled entry; starts `runner()` only once per key.
     * Returns an unsubscribe function that prevents stale callbacks without cancelling
     * the shared promise for StrictMode remounts.
     */
    run(
      navigationKey: string | undefined,
      routeId: string,
      runner: () => Promise<EnsureRouteResult>,
      onStatus: (status: MissingRouteLookupStatus) => void,
    ): () => void {
      const key = makeRouteRefreshKey(navigationKey, routeId);
      let subscribed = true;
      const emit = (status: MissingRouteLookupStatus) => {
        if (subscribed) onStatus(status);
      };

      const existing = entries.get(key);
      if (existing) {
        emit(existing.status);
        if (existing.status === 'loading' && existing.promise) {
          existing.promise
            .then((result) => {
              if (entries.get(key)?.generation !== existing.generation) return;
              emit(result === 'stale' ? 'error' : result);
            })
            .catch(() => {
              if (entries.get(key)?.generation !== existing.generation) return;
              emit('error');
            });
        }
        return () => {
          subscribed = false;
        };
      }

      const myGen = ++generation;
      const entry: LookupEntry = {
        status: 'loading',
        promise: null,
        generation: myGen,
      };
      entries.set(key, entry);
      emit('loading');

      const promise = Promise.resolve().then(runner);
      entry.promise = promise;

      promise
        .then((result) => {
          if (entries.get(key)?.generation !== myGen) return;
          const settledStatus: MissingRouteLookupStatus = result === 'stale' ? 'error' : result;
          entry.status = settledStatus;
          entry.promise = null;
          emit(settledStatus);
        })
        .catch(() => {
          if (entries.get(key)?.generation !== myGen) return;
          entry.status = 'error';
          entry.promise = null;
          emit('error');
        });

      return () => {
        subscribed = false;
      };
    },
  };
}
