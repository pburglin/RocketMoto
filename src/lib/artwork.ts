import type { RouteItem, RouteTag, SurfaceType } from '../types.ts';

export const ALLOWED_ILLUSTRATIONS = [
  '/yarnell.webp',
  '/bartlett.webp',
  '/gravel.webp',
  '/castle.webp',
  '/pines.webp',
  '/mingus.webp',
  '/apache.webp',
  '/lemmon.webp',
  '/beeline.webp',
] as const;

export const ART_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Yarnell Sunset Switchbacks (Paved)', value: '/yarnell.webp' },
  { label: 'Bartlett Desert Lake (Water / Scenic)', value: '/bartlett.webp' },
  { label: 'Seven Springs / Gravel Wash (Dirt / Dual-sport)', value: '/gravel.webp' },
  { label: 'Castle Hot Springs Canyon (Gravel / Backcountry)', value: '/castle.webp' },
  { label: 'Oak Creek Pines (Forest / Scenic)', value: '/pines.webp' },
  { label: 'Mingus Mountain (Mountain / Curves)', value: '/mingus.webp' },
  { label: 'Apache Trail (Canyon / Water)', value: '/apache.webp' },
  { label: 'Mount Lemmon (High Mountain / Forest)', value: '/lemmon.webp' },
  { label: 'Beeline Rim Run (Touring / Highway)', value: '/beeline.webp' },
];

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;
const SAFE_HTTP_RE = /^https?:\/\/\S+$/i;
const SAFE_BLOB_RE = /^blob:(?:https?:\/\/[^\s]+|null\/\S+|\S+)$/i;
const SAFE_LOCAL_IMAGE_RE = /^\/[a-z0-9_-]+\.(?:webp|png|jpe?g|gif|avif)$/i;

export function isSafeImageUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return (
    SAFE_HTTP_RE.test(trimmed) ||
    SAFE_DATA_IMAGE_RE.test(trimmed) ||
    SAFE_BLOB_RE.test(trimmed) ||
    SAFE_LOCAL_IMAGE_RE.test(trimmed)
  );
}

/**
 * Normalizes a photo_blob or photo_url string from legacy Supabase rows or uploads.
 * Handles http(s), data:image base64 URIs, blob: URLs, local public images,
 * and raw base64 image payloads by detecting common image magic prefixes.
 */
export function normalizePhotoSource(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isSafeImageUrl(trimmed)) return trimmed;

  // Fallback for raw base64 blobs stored without data: prefix in legacy rows
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length >= 24 && /^[a-z0-9+/=]+$/i.test(compact)) {
    if (compact.startsWith('/9j/')) return `data:image/jpeg;base64,${compact}`;
    if (compact.startsWith('iVBOR')) return `data:image/png;base64,${compact}`;
    if (compact.startsWith('R0lGOD')) return `data:image/gif;base64,${compact}`;
    if (compact.startsWith('UklGR')) return `data:image/webp;base64,${compact}`;
  }

  return null;
}

export function isAllowedIllustration(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return (ALLOWED_ILLUSTRATIONS as readonly string[]).includes(value.trim());
}

export interface RouteIllustrationInput {
  surface?: SurfaceType | string | null;
  difficulty?: RouteItem['difficulty'] | string | null;
  tags?: readonly (RouteTag | string)[];
  title?: string;
  subtitle?: string;
  description?: string;
  region?: string;
}

const DIRT_KEYWORD_RE = /\b(dirt|trail|dual[- ]?sport|adv|adventure|off[- ]?road|gravel|unpaved|wash|forest road|fr[- ]?\d+|single[- ]?track|two[- ]?track|backcountry|jeep|4x4)\b/i;
const CANYON_KEYWORD_RE = /\b(canyon|hot springs?|arroyo|foothills?|castle|gorge|mesa)\b/i;
const WATER_KEYWORD_RE = /\b(lake|reservoir|river|creek|water|dam|marina|coastal|coast|ocean|beach|shore|bay|falls)\b/i;
const FOREST_KEYWORD_RE = /\b(forest|pine|pines|ponderosa|woods|woodland|oak creek|rim|mogollon)\b/i;
const MOUNTAIN_KEYWORD_RE = /\b(mountain|mtn|mt\.?|summit|peak|pass|alpine|elevation|lemmon|mingus|jerome|sky island)\b/i;
const CURVES_KEYWORD_RE = /\b(curve|curves|curvy|twisty|twisties|switchback|hairpin|sweepers?|serpentine|bends)\b/i;
const TOURING_KEYWORD_RE = /\b(tour|touring|highway|interstate|connector|beeline|long distance|cruis|open road|scenic byway)\b/i;

/**
 * Picks the best matching illustration from public/*.webp based on surface, tags,
 * difficulty, and route copy — separating dirt/trail/dual-sport from paved street
 * and matching scenery (water, forest, mountain, canyon, touring).
 */
export function pickRouteIllustration(input: RouteIllustrationInput): string {
  const surface = String(input.surface ?? '').toLowerCase();
  const difficulty = String(input.difficulty ?? '').toLowerCase();
  const tagSet = new Set((input.tags ?? []).map((t) => String(t).toLowerCase()));
  const text = `${input.title ?? ''} ${input.subtitle ?? ''} ${input.description ?? ''} ${input.region ?? ''}`;

  const isDirt =
    surface === 'gravel' ||
    surface === 'mixed' ||
    tagSet.has('dirt') ||
    tagSet.has('dual-sport') ||
    tagSet.has('trail') ||
    tagSet.has('offroad') ||
    tagSet.has('gravel') ||
    difficulty === 'backcountry' ||
    DIRT_KEYWORD_RE.test(text);

  const isStreet = surface === 'paved' || tagSet.has('street');
  const hasWater = tagSet.has('water') || tagSet.has('coastal') || WATER_KEYWORD_RE.test(text);
  const hasForest = tagSet.has('forest') || FOREST_KEYWORD_RE.test(text);
  const hasMountain = tagSet.has('mountain') || MOUNTAIN_KEYWORD_RE.test(text);
  const hasCurves = tagSet.has('curves') || CURVES_KEYWORD_RE.test(text);
  const hasTouring = tagSet.has('touring') || TOURING_KEYWORD_RE.test(text);
  const hasDesert = tagSet.has('desert') || /\b(desert|saguaro|sonoran|mesa|cactus)\b/i.test(text);
  const hasCanyon = CANYON_KEYWORD_RE.test(text);

  // Dirt / trail / dual-sport routes should never default to a paved street shot
  if (isDirt && !isStreet) {
    if (hasCanyon || (hasDesert && !hasWater && !hasForest)) return '/castle.webp';
    return '/gravel.webp';
  }
  if (surface === 'gravel' || (surface === 'mixed' && tagSet.has('dirt'))) {
    return hasCanyon ? '/castle.webp' : '/gravel.webp';
  }

  // Water & canyon scenery
  if (hasWater && (hasCanyon || (hasMountain && hasDesert))) return '/apache.webp';
  if (hasWater) return '/bartlett.webp';

  // High mountain & forest scenery
  if (hasMountain && hasForest && !hasCurves) return '/lemmon.webp';
  if (hasForest && hasCurves && !hasMountain) return '/pines.webp';
  if (hasMountain && hasCurves) return '/mingus.webp';
  if (hasForest) return '/pines.webp';
  if (hasMountain) return '/lemmon.webp';

  // Touring / open highway vs desert switchbacks
  if (hasTouring && !hasCurves) return '/beeline.webp';
  if (isDirt && hasDesert) return '/castle.webp';
  if (isDirt) return '/gravel.webp';

  // Paved / street / scenic desert curves default
  if (hasTouring && !hasDesert) return '/beeline.webp';
  return '/yarnell.webp';
}

/**
 * Resolves the fallback illustration for a route: preserves explicit valid custom
 * artwork choice, otherwise picks the best illustration by surface/tags/scenery.
 */
export function resolveFallbackIllustration(route: {
  heroImage?: string | null;
  hasCustomArtwork?: boolean;
} & RouteIllustrationInput): string {
  if (route.hasCustomArtwork && isAllowedIllustration(route.heroImage)) {
    return route.heroImage.trim();
  }
  if (isAllowedIllustration(route.heroImage) && route.heroImage !== '/yarnell.webp') {
    return route.heroImage.trim();
  }
  const picked = pickRouteIllustration(route);
  if (route.heroImage === '/yarnell.webp' && picked !== '/yarnell.webp') {
    return route.hasCustomArtwork ? '/yarnell.webp' : picked;
  }
  return isAllowedIllustration(route.heroImage) ? route.heroImage.trim() : picked;
}

export function normalizeSurface(raw: unknown): SurfaceType {
  if (typeof raw !== 'string') return 'unknown';
  const v = raw.trim().toLowerCase();
  if (v === 'paved' || v === 'mixed' || v === 'gravel') return v;
  return 'unknown';
}

export function normalizeDifficulty(raw: unknown): RouteItem['difficulty'] {
  if (typeof raw !== 'string') return 'Unknown';
  const v = raw.trim().toLowerCase();
  if (v === 'easy') return 'Easy';
  if (v === 'moderate') return 'Moderate';
  if (v === 'technical') return 'Technical';
  if (v === 'backcountry') return 'Backcountry';
  return 'Unknown';
}

export function formatSurfaceLabel(surface?: string | null): string | null {
  const norm = normalizeSurface(surface);
  if (norm === 'unknown') return null;
  if (norm === 'paved') return 'Paved';
  if (norm === 'mixed') return 'Mixed';
  return 'Gravel';
}

export function formatDifficultyLabel(difficulty?: string | null): string | null {
  const norm = normalizeDifficulty(difficulty);
  if (norm === 'Unknown') return null;
  return norm;
}

/**
 * Formats surface / difficulty / region metadata without UNKNOWN labels or dangling separators.
 */
export function formatRouteMeta(parts: Array<string | null | undefined>): string {
  return parts
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter((p) => p.length > 0 && p.toLowerCase() !== 'unknown')
    .join(' · ');
}

export function formatSurfaceDifficulty(surface?: string | null, difficulty?: string | null): string {
  return formatRouteMeta([formatSurfaceLabel(surface), formatDifficultyLabel(difficulty)]);
}

/**
 * Normalizes U+00A0 nonbreaking spaces to ordinary spaces at render time so
 * copy wraps cleanly on word boundaries without mutating stored data.
 */
export function normalizeDisplayText(value?: string | null): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\u00A0/g, ' ');
}
