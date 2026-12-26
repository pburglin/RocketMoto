export const IGN_ELEVATION_SOURCE = '© IGN BD TOPO · road elevation estimate · December 2026';
const TERRAIN_ESTIMATE_PREFIXES = ['Mapzen Terrain Tiles', 'USGS 3DEP'] as const;

export function isTerrainEstimate(source?: string | null): boolean {
  return source === IGN_ELEVATION_SOURCE
    || (typeof source === 'string' && TERRAIN_ESTIMATE_PREFIXES.some((prefix) => source.startsWith(prefix)));
}
