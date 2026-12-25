import type { DistanceUnit, LatLng, RouteItem } from '../types.ts';

export interface GazetteerPlace {
  label: string;
  zips: string[];
  aliases: string[];
  coords: LatLng;
}

export const ARIZONA_PLACES: GazetteerPlace[] = [
  {
    label: 'Phoenix, AZ',
    zips: ['85001', '85003', '85004', '85006', '85007', '85008', '85009', '85012', '85013', '85014', '85015', '85016', '85018', '85020', '85021', '85022', '85023', '85024', '85027', '85028', '85029', '85032', '85034', '85040', '85044', '85050', '85051', '85053', '85054', '85085', '85086'],
    aliases: ['phoenix', 'phx', 'downtown phoenix'],
    coords: { lat: 33.4484, lng: -112.074 },
  },
  {
    label: 'Peoria, AZ',
    zips: ['85345', '85381', '85382', '85383'],
    aliases: ['peoria'],
    coords: { lat: 33.5806, lng: -112.2374 },
  },
  {
    label: 'Glendale, AZ',
    zips: ['85301', '85302', '85303', '85304', '85305', '85306', '85307', '85308', '85310'],
    aliases: ['glendale'],
    coords: { lat: 33.5387, lng: -112.186 },
  },
  {
    label: 'Surprise, AZ',
    zips: ['85374', '85378', '85379', '85387', '85388'],
    aliases: ['surprise'],
    coords: { lat: 33.6292, lng: -112.3679 },
  },
  {
    label: 'Scottsdale, AZ',
    zips: ['85250', '85251', '85254', '85255', '85257', '85258', '85259', '85260', '85262', '85266'],
    aliases: ['scottsdale'],
    coords: { lat: 33.4942, lng: -111.9261 },
  },
  {
    label: 'Cave Creek, AZ',
    zips: ['85331'],
    aliases: ['cave creek'],
    coords: { lat: 33.8334, lng: -111.9507 },
  },
  {
    label: 'Carefree, AZ',
    zips: ['85377'],
    aliases: ['carefree'],
    coords: { lat: 33.8223, lng: -111.9182 },
  },
  {
    label: 'Wickenburg, AZ',
    zips: ['85390'],
    aliases: ['wickenburg'],
    coords: { lat: 33.9686, lng: -112.7296 },
  },
  {
    label: 'Congress, AZ',
    zips: ['85332'],
    aliases: ['congress'],
    coords: { lat: 34.1625, lng: -112.8513 },
  },
  {
    label: 'Yarnell, AZ',
    zips: ['85362'],
    aliases: ['yarnell', 'yarnell hill'],
    coords: { lat: 34.2226, lng: -112.7478 },
  },
  {
    label: 'Morristown, AZ',
    zips: ['85342'],
    aliases: ['morristown'],
    coords: { lat: 33.8565, lng: -112.6238 },
  },
  {
    label: 'Lake Pleasant, AZ',
    zips: [],
    aliases: ['lake pleasant'],
    coords: { lat: 33.8548, lng: -112.2735 },
  },
  {
    label: 'Bartlett Lake, AZ',
    zips: [],
    aliases: ['bartlett', 'bartlett lake'],
    coords: { lat: 33.8168, lng: -111.6301 },
  },
  {
    label: 'Prescott, AZ',
    zips: ['86301', '86303', '86305'],
    aliases: ['prescott'],
    coords: { lat: 34.54, lng: -112.4685 },
  },
  {
    label: 'Prescott Valley, AZ',
    zips: ['86314', '86315'],
    aliases: ['prescott valley'],
    coords: { lat: 34.61, lng: -112.3157 },
  },
  {
    label: 'Jerome, AZ',
    zips: ['86331'],
    aliases: ['jerome', 'mingus mountain'],
    coords: { lat: 34.7489, lng: -112.1138 },
  },
  {
    label: 'Cottonwood, AZ',
    zips: ['86326'],
    aliases: ['cottonwood', 'clarkdale', '86324'],
    coords: { lat: 34.7392, lng: -112.0099 },
  },
  {
    label: 'Sedona, AZ',
    zips: ['86336', '86351'],
    aliases: ['sedona', 'oak creek', 'oak creek canyon'],
    coords: { lat: 34.8697, lng: -111.761 },
  },
  {
    label: 'Flagstaff, AZ',
    zips: ['86001', '86004', '86005'],
    aliases: ['flagstaff'],
    coords: { lat: 35.1983, lng: -111.6513 },
  },
  {
    label: 'Payson, AZ',
    zips: ['85541'],
    aliases: ['payson'],
    coords: { lat: 34.2309, lng: -111.3251 },
  },
  {
    label: 'Pine, AZ',
    zips: ['85544'],
    aliases: ['pine', 'strawberry'],
    coords: { lat: 34.3845, lng: -111.4551 },
  },
  {
    label: 'Mesa, AZ',
    zips: ['85201', '85202', '85203', '85204', '85205', '85206', '85207', '85208', '85209', '85210', '85212', '85213', '85215'],
    aliases: ['mesa'],
    coords: { lat: 33.4152, lng: -111.8315 },
  },
  {
    label: 'Apache Junction, AZ',
    zips: ['85119', '85120'],
    aliases: ['apache junction', 'tortilla flat'],
    coords: { lat: 33.415, lng: -111.5496 },
  },
  {
    label: 'Tempe, AZ',
    zips: ['85281', '85282', '85283', '85284'],
    aliases: ['tempe'],
    coords: { lat: 33.4255, lng: -111.94 },
  },
  {
    label: 'Chandler, AZ',
    zips: ['85224', '85225', '85226', '85248', '85249', '85286'],
    aliases: ['chandler'],
    coords: { lat: 33.3062, lng: -111.8413 },
  },
  {
    label: 'Fountain Hills, AZ',
    zips: ['85268'],
    aliases: ['fountain hills', 'fort mcdowell'],
    coords: { lat: 33.6042, lng: -111.7257 },
  },
  {
    label: 'Globe, AZ',
    zips: ['85501'],
    aliases: ['globe', 'miami', '85539'],
    coords: { lat: 33.3942, lng: -110.7865 },
  },
  {
    label: 'Tucson, AZ',
    zips: ['85701', '85704', '85705', '85710', '85711', '85712', '85716', '85718', '85719', '85745', '85750'],
    aliases: ['tucson', 'mt lemmon', 'mount lemmon', 'summerhaven'],
    coords: { lat: 32.2226, lng: -110.9747 },
  },
  {
    label: 'Show Low, AZ',
    zips: ['85901'],
    aliases: ['show low', 'pinetop', 'alpine', '85920'],
    coords: { lat: 34.2542, lng: -110.0298 },
  },
  {
    label: 'Bisbee, AZ',
    zips: ['85603'],
    aliases: ['bisbee', 'sierra vista', '85635', 'tombstone'],
    coords: { lat: 31.4482, lng: -109.9284 },
  },
];

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function polylineDistanceKm(points: LatLng[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineKm(points[i - 1], points[i]);
  }
  return total;
}

export function estimateDurationMinutes(distanceKm: number, surface: 'paved' | 'mixed' | 'gravel' | 'unknown'): number {
  const avgKmh = surface === 'paved' ? 56 : surface === 'mixed' ? 40 : 28;
  return Math.max(15, Math.round((distanceKm / avgKmh) * 60));
}

export function parseCoordString(input: string): LatLng | null {
  const match = input.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number.parseFloat(match[1]);
  const lng = Number.parseFloat(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  return { lat, lng };
}

function normalizePlaceQuery(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/,\s*(az|arizona)\s*$/i, '')
    .replace(/\s+/g, ' ');
}

/**
 * Exact-match local Arizona gazetteer lookup (no loose substring matches).
 * Avoids false hits such as single digit "8" resolving to Phoenix.
 */
export function lookupLocalPlace(query: string): { label: string; coords: LatLng } | null {
  const directCoords = parseCoordString(query);
  if (directCoords) {
    return {
      label: `${directCoords.lat.toFixed(4)}, ${directCoords.lng.toFixed(4)}`,
      coords: directCoords,
    };
  }

  const trimmed = query.trim();
  if (!trimmed) return null;

  // Exact 5-digit US ZIP code match
  if (/^\d{5}$/.test(trimmed)) {
    for (const place of ARIZONA_PLACES) {
      if (place.zips.includes(trimmed)) {
        return { label: `${place.label} (${trimmed})`, coords: place.coords };
      }
    }
    return null;
  }

  // Exact normalized city / landmark alias match
  const normalized = normalizePlaceQuery(trimmed);
  if (normalized.length < 3) return null;

  for (const place of ARIZONA_PLACES) {
    const labelBase = normalizePlaceQuery(place.label);
    if (labelBase === normalized || place.aliases.includes(normalized)) {
      return { label: place.label, coords: place.coords };
    }
  }

  return null;
}

const GEOCODE_CACHE = new Map<string, { label: string; coords: LatLng; source: 'online' } | null>();
const GEOCODE_MIN_INTERVAL_MS = 1100;
let lastGeocodeTimestamp = 0;
let geocodeQueue: Promise<void> = Promise.resolve();

function getGeocoderEndpoint(): string {
  const configured =
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GEOCODER_URL;
  return configured && configured.trim()
    ? configured.trim()
    : 'https://nominatim.openstreetmap.org/search';
}

export function clearGeocodeCache(): void {
  GEOCODE_CACHE.clear();
}

/**
 * Explicit submit-only address lookup: checks local coords/gazetteer first,
 * then queues a serialized Nominatim request (<= 1 req/s, cached, 8s timeout).
 * Respects OpenStreetMap Nominatim usage policy; never call on keystroke.
 */
export async function lookupAddressOnline(
  query: string,
  options: { fetchImpl?: typeof fetch; endpoint?: string; timeoutMs?: number; minIntervalMs?: number } = {},
): Promise<{ label: string; coords: LatLng; source: 'local' | 'online' } | null> {
  const local = lookupLocalPlace(query);
  if (local) {
    return { ...local, source: 'local' };
  }

  const trimmed = query.trim();
  if (trimmed.length < 3) return null;

  const cacheKey = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (GEOCODE_CACHE.has(cacheKey)) {
    return GEOCODE_CACHE.get(cacheKey) ?? null;
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') return null;

  const minInterval = options.minIntervalMs ?? GEOCODE_MIN_INTERVAL_MS;
  const timeoutMs = options.timeoutMs ?? 8000;
  const endpoint = options.endpoint ?? getGeocoderEndpoint();

  const runRequest = async (): Promise<{ label: string; coords: LatLng; source: 'online' } | null> => {
    const elapsed = Date.now() - lastGeocodeTimestamp;
    if (lastGeocodeTimestamp > 0 && elapsed < minInterval) {
      await new Promise((resolve) => setTimeout(resolve, minInterval - elapsed));
    }
    lastGeocodeTimestamp = Date.now();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const url = new URL(endpoint);
      url.searchParams.set('q', trimmed);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('limit', '1');
      url.searchParams.set('countrycodes', 'us');

      const res = await fetchFn(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;

      const data = (await res.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
      if (!Array.isArray(data) || data.length === 0) {
        GEOCODE_CACHE.set(cacheKey, null);
        return null;
      }

      const lat = Number.parseFloat(data[0].lat);
      const lng = Number.parseFloat(data[0].lon);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return null;

      const shortLabel = data[0].display_name
        ? data[0].display_name.split(',').slice(0, 2).join(',').trim()
        : `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

      const result = {
        label: shortLabel,
        coords: { lat, lng },
        source: 'online' as const,
      };
      GEOCODE_CACHE.set(cacheKey, result);
      return result;
    } catch {
      // Offline, timed out, or blocked: fall back cleanly without poisoning cache
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  let result: { label: string; coords: LatLng; source: 'online' } | null = null;
  geocodeQueue = geocodeQueue.then(async () => {
    result = await runRequest();
  });
  await geocodeQueue;
  return result;
}

export function nextStageNumber(routes: Pick<RouteItem, 'stageNumber'>[]): string {
  const maxNum = routes.reduce((max, r) => {
    const parsed = Number.parseInt(r.stageNumber, 10);
    return Number.isFinite(parsed) && parsed > max ? parsed : max;
  }, 0);
  return String(maxNum + 1).padStart(2, '0');
}

export const KM_PER_MILE = 1.609344;

export function kmToMiles(km: number): number {
  return km / KM_PER_MILE;
}

export function milesToKm(mi: number): number {
  return mi * KM_PER_MILE;
}

export function formatDistance(km: number, unit: DistanceUnit, decimals = 1): string {
  if (unit === 'mi') {
    return `${kmToMiles(km).toFixed(decimals)} mi`;
  }
  return `${km.toFixed(decimals)} km`;
}

export function formatElevation(feet: number, unit: DistanceUnit): string {
  if (unit === 'km') {
    return `${Math.round(feet * 0.3048).toLocaleString()} m`;
  }
  return `${Math.round(feet).toLocaleString()} ft`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h <= 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatDateShort(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso));
}

export function formatCoord(point: LatLng): string {
  const latDir = point.lat >= 0 ? 'N' : 'S';
  const lngDir = point.lng >= 0 ? 'E' : 'W';
  return `${Math.abs(point.lat).toFixed(4)}°${latDir}, ${Math.abs(point.lng).toFixed(4)}°${lngDir}`;
}

export function buildGoogleDirectionsUrl(waypoints: LatLng[], origin?: LatLng | null): string {
  if (waypoints.length === 0) return 'https://www.google.com/maps';
  const start = origin ? `${origin.lat},${origin.lng}` : `${waypoints[0].lat},${waypoints[0].lng}`;
  const destination = waypoints[waypoints.length - 1];
  const intermediate = origin ? waypoints.slice(0, -1) : waypoints.slice(1, -1);
  const sampled = sampleWaypoints(intermediate, 9);
  const params = new URLSearchParams({
    api: '1',
    origin: start,
    destination: `${destination.lat},${destination.lng}`,
    travelmode: 'driving',
  });
  if (sampled.length > 0) {
    params.set('waypoints', sampled.map((p) => `${p.lat},${p.lng}`).join('|'));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function sampleWaypoints(points: LatLng[], max: number): LatLng[] {
  if (points.length <= max) return points;
  const result: LatLng[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i += 1) {
    result.push(points[Math.round(i * step)]);
  }
  return result;
}
