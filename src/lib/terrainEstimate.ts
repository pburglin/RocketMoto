const TERRAIN_ESTIMATE_PREFIXES = ['Mapzen Terrain Tiles', 'USGS 3DEP'] as const;

export function isTerrainEstimate(source?: string | null): boolean {
  return typeof source === 'string' && TERRAIN_ESTIMATE_PREFIXES.some((prefix) => source.startsWith(prefix));
}
