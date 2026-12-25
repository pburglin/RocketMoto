import { db, live } from './backend';
import { extractRouteProvenance, type RouteProvenanceMeta } from './routeConfidence';

/**
 * Lazily reads provenance/briefing metadata from `public.route_stages.details`
 * for a single route by ID. Avoids editing shared repository.ts / AppStore.tsx.
 * Returns {} on missing schema, missing row, abort, or error.
 */
export async function loadRouteProvenanceMeta(
  routeId: string,
  options: { signal?: AbortSignal; localFallback?: unknown } = {},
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
    if (options.signal?.aborted || error || !data) {
      return extractRouteProvenance(options.localFallback);
    }
    const details = (data as { details?: unknown }).details;
    return extractRouteProvenance(details);
  } catch {
    return extractRouteProvenance(options.localFallback);
  }
}
