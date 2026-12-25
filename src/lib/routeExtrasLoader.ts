import { db, live } from './backend';
import { extractRouteProvenance, type RouteProvenanceMeta } from './routeConfidence';

/**
 * Lazily reads provenance/briefing metadata from `public.route_stages.details`
 * for a single route by ID. Avoids editing shared repository.ts / AppStore.tsx.
 * Returns {} on missing schema, missing row, abort, or error unless
 * `throwOnError` is set (in which case live query errors propagate while
 * missing rows and local/demo fallback behavior are preserved).
 */
export async function loadRouteProvenanceMeta(
  routeId: string,
  options: { signal?: AbortSignal; localFallback?: unknown; throwOnError?: boolean } = {},
): Promise<RouteProvenanceMeta> {
  if (!routeId) return {};
  if (!live || !db) {
    return extractRouteProvenance(options.localFallback);
  }
  if (options.signal?.aborted) return {};

  try {
    const { data, error } = await db
      .from('route_stages')
      .select('details')
      .eq('route_id', routeId)
      .maybeSingle();
    if (options.signal?.aborted) return {};
    if (error) {
      if (options.throwOnError) {
        throw Object.assign(
          new Error(error.message || 'Failed to load route provenance metadata.'),
          { code: error.code },
        );
      }
      return extractRouteProvenance(options.localFallback);
    }
    if (!data) {
      return extractRouteProvenance(options.localFallback);
    }
    const details = (data as { details?: unknown }).details;
    return extractRouteProvenance(details);
  } catch (err) {
    if (options.signal?.aborted) return {};
    if (options.throwOnError) throw err;
    return extractRouteProvenance(options.localFallback);
  }
}
