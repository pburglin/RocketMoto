import { formatDistance, haversineKm, kmToMiles, polylineDistanceKm } from './geo.ts';
import type { OfflineTrackSourceKind } from './offlinePackInputs.ts';
import { isValidLatLng } from './routeConfidence.ts';
import type { DistanceUnit, LatLng } from '../types.ts';

export type StopLayer = 'fuel' | 'rest' | 'services' | 'viewpoints';

export interface RouteStop {
  id: string;
  layer: StopLayer;
  name: string;
  lat: number;
  lng: number;
  distanceAlongKm: number;
  offsetFromRouteKm: number;
  etaMinutes: number;
  source: 'openstreetmap';
  fetchedAt: string;
  brand?: string;
  openingHours?: string;
}

export interface StopsFetchResult {
  status: 'ok' | 'empty' | 'unavailable';
  stops: RouteStop[];
  fetchedAt: string;
  layersRequested: StopLayer[];
  error: string | null;
}

export interface FuelGapSegment {
  fromLabel: string;
  toLabel: string;
  distanceKm: number;
  status: 'ok' | 'reserve_warning' | 'gap_exceeds_range';
  message: string;
}

export interface FuelGapAnalysis {
  status: 'no_range' | 'unknown_stops' | 'ok' | 'warning' | 'critical';
  nominalRangeKm: number | null;
  usableRangeKm: number | null;
  reserveFactor: number;
  maxGapKm: number;
  segments: FuelGapSegment[];
  suggestions: string[];
}

export interface FuelDistanceDiscrepancy {
  storedDistanceKm: number;
  trackDistanceKm: number;
  deltaKm: number;
  relativeDiff: number;
}

/**
 * Compares positive stored route distance against the polyline distance of a
 * saved road or preserved GPX track. Never flags waypoint fallbacks. Uses the
 * same thresholds as ride briefing: difference exceeds both 1 km and 10% of
 * the stored distance.
 */
export function checkFuelTrackDistanceDiscrepancy(params: {
  storedDistanceKm: number;
  trackPoints: readonly LatLng[];
  trackSource: OfflineTrackSourceKind;
}): FuelDistanceDiscrepancy | null {
  const { storedDistanceKm, trackPoints, trackSource } = params;
  if (trackSource !== 'saved_road' && trackSource !== 'preserved_gpx') {
    return null;
  }
  if (!Number.isFinite(storedDistanceKm) || storedDistanceKm <= 0) {
    return null;
  }
  if (!Array.isArray(trackPoints) || trackPoints.length < 2) {
    return null;
  }
  const trackDistanceKm = polylineDistanceKm([...trackPoints]);
  if (!Number.isFinite(trackDistanceKm) || trackDistanceKm <= 0) {
    return null;
  }
  const deltaKm = Math.abs(trackDistanceKm - storedDistanceKm);
  const relativeDiff = deltaKm / storedDistanceKm;
  if (deltaKm > 1.0 && relativeDiff > 0.1) {
    return {
      storedDistanceKm,
      trackDistanceKm,
      deltaKm,
      relativeDiff,
    };
  }
  return null;
}

export interface WeatherCheckpointInput {
  index: number;
  label: string;
  point: LatLng;
  distanceAlongKm: number;
  etaIso: string;
}

export interface WeatherCheckpointForecast extends WeatherCheckpointInput {
  status: 'ok' | 'unavailable';
  forecastTime: string | null;
  temperatureC: number | null;
  windSpeedKmh: number | null;
  windGustKmh: number | null;
  precipProbability: number | null;
  weatherCode: number | null;
  summary: string;
  reason?: string;
}

export interface RouteWeatherResult {
  status: 'ok' | 'partial' | 'unavailable';
  checkpoints: WeatherCheckpointForecast[];
  fetchedAt: string;
  sourceLabel: string;
  error: string | null;
}

export const USABLE_FUEL_RANGE_FACTOR = 0.8;
const MAX_CORRIDOR_OFFSET_KM = 15;
const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';
const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

export const STOP_LAYER_META: Record<StopLayer, { label: string; description: string }> = {
  fuel: { label: 'Fuel', description: 'Gas stations along the corridor' },
  rest: { label: 'Rest', description: 'Rest areas, water, restrooms & picnic sites' },
  services: { label: 'Services', description: 'Cafés, food, moto shops & medical' },
  viewpoints: { label: 'Viewpoints', description: 'Scenic overlooks & summits' },
};

const WEATHER_CODE_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Heavy showers',
  82: 'Violent showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm w/ hail',
  99: 'Severe thunderstorm',
};

export function describeWeatherCode(code: number | null): string {
  if (code === null || !Number.isFinite(code)) return 'Unknown conditions';
  return WEATHER_CODE_LABELS[code] ?? `Weather code ${code}`;
}

function computeBoundingBox(points: readonly LatLng[], padKm = MAX_CORRIDOR_OFFSET_KM): { south: number; west: number; north: number; east: number } | null {
  if (points.length === 0) return null;
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const p of points) {
    if (!isValidLatLng(p)) continue;
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lng < west) west = p.lng;
    if (p.lng > east) east = p.lng;
  }
  if (south > north || west > east) return null;
  const safePadKm = Number.isFinite(padKm) && padKm > 0 ? padKm : 0;
  const kmPerDegLat = (Math.PI * 6371) / 180;
  const padLat = safePadKm / kmPerDegLat;
  const clampedSouth = Math.max(-90, south - padLat);
  const clampedNorth = Math.min(90, north + padLat);
  // Longitude degrees shrink by cos(latitude); pad using the highest absolute
  // latitude in the padded box so every corridor point keeps at least padKm.
  const maxAbsLat = Math.min(Math.max(Math.abs(clampedSouth), Math.abs(clampedNorth)), 89);
  const cosLat = Math.cos((maxAbsLat * Math.PI) / 180);
  const padLng = cosLat > 1e-6 ? safePadKm / (kmPerDegLat * cosLat) : 180;
  const clampedWest = Math.max(-180, west - padLng);
  const clampedEast = Math.min(180, east + padLng);
  return {
    south: Number(Math.max(-90, Math.floor(clampedSouth * 10000) / 10000).toFixed(4)),
    west: Number(Math.max(-180, Math.floor(clampedWest * 10000) / 10000).toFixed(4)),
    north: Number(Math.min(90, Math.ceil(clampedNorth * 10000) / 10000).toFixed(4)),
    east: Number(Math.min(180, Math.ceil(clampedEast * 10000) / 10000).toFixed(4)),
  };
}

export function buildOverpassQuery(points: readonly LatLng[], layers: readonly StopLayer[]): string | null {
  const uniqueLayers = [...new Set(layers)];
  if (uniqueLayers.length === 0) return null;
  const bbox = computeBoundingBox(points);
  if (!bbox) return null;
  const bb = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  const blocks: string[] = [];

  for (const layer of uniqueLayers) {
    const clauses: string[] = [];
    if (layer === 'fuel') {
      clauses.push(`node["amenity"="fuel"](${bb});`);
      clauses.push(`way["amenity"="fuel"](${bb});`);
    } else if (layer === 'rest') {
      clauses.push(`node["highway"="rest_area"](${bb});`);
      clauses.push(`node["amenity"="toilets"](${bb});`);
      clauses.push(`node["amenity"="drinking_water"](${bb});`);
      clauses.push(`node["tourism"="picnic_site"](${bb});`);
    } else if (layer === 'services') {
      clauses.push(`node["shop"="motorcycle"](${bb});`);
      clauses.push(`node["shop"="motorcycle_repair"](${bb});`);
      clauses.push(`node["amenity"="cafe"](${bb});`);
      clauses.push(`node["amenity"="restaurant"](${bb});`);
      clauses.push(`node["amenity"="hospital"](${bb});`);
      clauses.push(`node["amenity"="pharmacy"](${bb});`);
    } else if (layer === 'viewpoints') {
      clauses.push(`node["tourism"="viewpoint"](${bb});`);
      clauses.push(`node["natural"="peak"](${bb});`);
    }
    if (clauses.length > 0) {
      // Independent union + limit per layer so dense layers cannot crowd out fuel.
      blocks.push(`(${clauses.join('')});out center 120;`);
    }
  }

  if (blocks.length === 0) return null;
  return `[out:json][timeout:12];${blocks.join('')}`;
}

function classifyOsmTags(tags: Record<string, string | undefined>): StopLayer | null {
  if (tags.amenity === 'fuel') return 'fuel';
  if (tags.highway === 'rest_area' || tags.amenity === 'toilets' || tags.amenity === 'drinking_water' || tags.tourism === 'picnic_site') return 'rest';
  if (tags.shop === 'motorcycle' || tags.shop === 'motorcycle_repair' || tags.amenity === 'cafe' || tags.amenity === 'restaurant' || tags.amenity === 'hospital' || tags.amenity === 'pharmacy') return 'services';
  if (tags.tourism === 'viewpoint' || tags.natural === 'peak') return 'viewpoints';
  return null;
}

function defaultStopName(layer: StopLayer, tags: Record<string, string | undefined>): string {
  const name = tags.name?.trim();
  if (name) return name;
  const brand = tags.brand?.trim();
  if (brand) return `${brand} (${STOP_LAYER_META[layer].label})`;
  const operator = tags.operator?.trim();
  if (operator) return `${operator} (${STOP_LAYER_META[layer].label})`;
  if (layer === 'fuel') return 'Fuel station';
  if (tags.highway === 'rest_area') return 'Rest area';
  if (tags.amenity === 'drinking_water') return 'Drinking water';
  if (tags.amenity === 'toilets') return 'Restroom';
  if (tags.tourism === 'picnic_site') return 'Picnic / rest area';
  if (tags.shop === 'motorcycle_repair') return 'Motorcycle repair';
  if (tags.shop === 'motorcycle') return 'Motorcycle shop';
  if (tags.amenity === 'cafe') return 'Café';
  if (tags.amenity === 'restaurant') return 'Restaurant';
  if (tags.amenity === 'hospital') return 'Medical / hospital';
  if (tags.amenity === 'pharmacy') return 'Pharmacy';
  if (tags.tourism === 'viewpoint') return 'Scenic viewpoint';
  if (tags.natural === 'peak') return 'Summit / peak';
  return STOP_LAYER_META[layer].label;
}

function wrapLongitude(degrees: number): number {
  return degrees > 180 ? degrees - 360 : degrees < -180 ? degrees + 360 : degrees;
}

function interpolateSegment(a: LatLng, b: LatLng, fraction: number): LatLng {
  if (fraction <= 0) return a;
  if (fraction >= 1) return b;
  return {
    lat: a.lat + (b.lat - a.lat) * fraction,
    lng: wrapLongitude(a.lng + wrapLongitude(b.lng - a.lng) * fraction),
  };
}

// Use a local tangent plane for each road segment. Center longitude on the
// segment so the nearest endpoint stays correct on either side of the dateline.
function closestSegmentFraction(stop: LatLng, a: LatLng, b: LatLng): number {
  const delta = wrapLongitude(b.lng - a.lng);
  const middle = wrapLongitude(a.lng + delta / 2);
  const scale = Math.cos((a.lat + b.lat) * Math.PI / 360);
  const dx = delta * scale;
  const dy = b.lat - a.lat;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return 0;
  const x = (wrapLongitude(stop.lng - middle) + delta / 2) * scale;
  const y = stop.lat - a.lat;
  return Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared));
}

export function projectStopOntoRoute(
  stopPoint: LatLng,
  routePoints: readonly LatLng[],
  totalDistanceKm: number,
  totalDurationMinutes: number,
): { distanceAlongKm: number; offsetFromRouteKm: number; etaMinutes: number } {
  if (routePoints.length === 0) {
    return { distanceAlongKm: 0, offsetFromRouteKm: 0, etaMinutes: 0 };
  }
  let bestDistKm = haversineKm(stopPoint, routePoints[0]);
  let bestAlongKm = 0;
  let polyLen = 0;
  for (let i = 1; i < routePoints.length; i++) {
    const a = routePoints[i - 1];
    const b = routePoints[i];
    const length = haversineKm(a, b);
    const fraction = closestSegmentFraction(stopPoint, a, b);
    const offset = haversineKm(stopPoint, interpolateSegment(a, b, fraction));
    if (offset < bestDistKm) {
      bestDistKm = offset;
      bestAlongKm = polyLen + length * fraction;
    }
    polyLen += length;
  }

  const frac = polyLen > 0 ? bestAlongKm / polyLen : 0;
  const effectiveDistKm = totalDistanceKm > 0 ? totalDistanceKm : polyLen;
  return {
    distanceAlongKm: frac * effectiveDistKm,
    offsetFromRouteKm: bestDistKm,
    etaMinutes: Math.max(0, Math.round(frac * totalDurationMinutes)),
  };
}

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string | undefined>;
}

export async function fetchRouteStops(
  routePoints: readonly LatLng[],
  layers: readonly StopLayer[],
  routeDistanceKm: number,
  routeDurationMinutes: number,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; maxOffsetKm?: number; nowIso?: string } = {},
): Promise<StopsFetchResult> {
  const fetchedAt = options.nowIso ?? new Date().toISOString();
  const layersRequested = [...new Set(layers)];

  if (layersRequested.length === 0) {
    return { status: 'empty', stops: [], fetchedAt, layersRequested, error: null };
  }

  const query = buildOverpassQuery(routePoints, layersRequested);
  if (!query) {
    return {
      status: 'unavailable',
      stops: [],
      fetchedAt,
      layersRequested,
      error: 'Route coordinates are unavailable for stop lookup.',
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return {
      status: 'unavailable',
      stops: [],
      fetchedAt,
      layersRequested,
      error: 'Network fetch is unavailable in this environment.',
    };
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 12000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const maxOffsetKm = options.maxOffsetKm ?? MAX_CORRIDOR_OFFSET_KM;

  try {
    const res = await fetchFn(OVERPASS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        status: 'unavailable',
        stops: [],
        fetchedAt,
        layersRequested,
        error: `Stop data service returned HTTP ${res.status}. Try again later or check Google Maps.`,
      };
    }

    const payload = (await res.json()) as { elements?: OverpassElement[]; remark?: string };
    // Overpass may return partial elements alongside a runtime error.
    if (typeof payload.remark === 'string' && payload.remark.trim()) {
      return {
        status: 'unavailable',
        stops: [],
        fetchedAt,
        layersRequested,
        error: `Stop data service reported an error (${payload.remark.trim().slice(0, 120)}). Try again later or check Google Maps.`,
      };
    }
    if (!Array.isArray(payload.elements)) {
      return {
        status: 'unavailable',
        stops: [],
        fetchedAt,
        layersRequested,
        error: 'Stop data service returned an unexpected response. Try again later or check Google Maps.',
      };
    }
    const elements = payload.elements;
    const seen = new Set<string>();
    const stops: RouteStop[] = [];

    for (const el of elements) {
      if (!el || typeof el !== 'object') continue;
      const tags = el.tags ?? {};
      if (typeof tags !== 'object' || Object.values(tags).some(value => typeof value !== 'string')) continue;
      const layer = classifyOsmTags(tags);
      if (!layer || !layersRequested.includes(layer)) continue;

      if (layer === 'fuel') {
        const restricted = ['access', 'motorcycle', 'motor_vehicle', 'vehicle']
          .some((key) => /^(no|private|permit|military)$/i.test(tags[key]?.trim() ?? ''));
        const inactive = ['disused', 'abandoned', 'closed', 'ruins', 'razed', 'demolished', 'proposed', 'construction']
          .some((key) =>
            /^(yes|true|1|fuel)$/i.test(tags[key]?.trim() ?? '') ||
            tags[`${key}:amenity`]?.trim().toLowerCase() === 'fuel') ||
          tags['was:amenity']?.trim().toLowerCase() === 'fuel' ||
          /^(closed|non_operational|abandoned|disused)$/i.test(tags.operational_status?.trim() ?? '') ||
          /^(closed|off)$/i.test(tags.opening_hours?.trim() ?? '');
        if (restricted || inactive) continue;
      }

      const { lat, lon: lng } = el.lat === undefined && el.lon === undefined && el.center ? el.center : el;
      if (typeof lat !== 'number' || !Number.isFinite(lat) || Math.abs(lat) > 90 ||
          typeof lng !== 'number' || !Number.isFinite(lng) || Math.abs(lng) > 180) continue;

      const id = `${el.type ?? 'node'}-${el.id ?? `${lat.toFixed(4)}-${lng.toFixed(4)}`}`;
      if (seen.has(id)) continue;
      seen.add(id);

      const proj = projectStopOntoRoute({ lat, lng }, routePoints, routeDistanceKm, routeDurationMinutes);
      if (proj.offsetFromRouteKm > maxOffsetKm) continue;

      const brand = tags.brand?.trim() || tags.operator?.trim() || undefined;
      stops.push({
        id,
        layer,
        name: defaultStopName(layer, tags),
        lat,
        lng,
        distanceAlongKm: proj.distanceAlongKm,
        offsetFromRouteKm: proj.offsetFromRouteKm,
        etaMinutes: proj.etaMinutes,
        source: 'openstreetmap',
        fetchedAt,
        brand,
        openingHours: tags.opening_hours,
      });
    }

    stops.sort((a, b) => a.distanceAlongKm - b.distanceAlongKm || a.offsetFromRouteKm - b.offsetFromRouteKm);

    return {
      status: stops.length > 0 ? 'ok' : 'empty',
      stops,
      fetchedAt,
      layersRequested,
      error: null,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      status: 'unavailable',
      stops: [],
      fetchedAt,
      layersRequested,
      error: isAbort
        ? 'Stop lookup timed out. Check connection or use the external map search fallback.'
        : 'Could not reach OpenStreetMap stop data (offline or blocked).',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildFuelSearchFallbackUrl(points: readonly LatLng[]): string {
  if (points.length === 0) return 'https://www.google.com/maps/search/gas+station/';
  const mid = points[Math.floor(points.length / 2)];
  return `https://www.google.com/maps/search/gas+station/@${mid.lat.toFixed(4)},${mid.lng.toFixed(4)},11z`;
}

export function analyzeFuelGaps(params: {
  routeDistanceKm: number;
  stops: readonly RouteStop[];
  fuelStopsLoaded: boolean;
  bikeRangeKm: number | null;
  bikeName?: string | null;
  distanceUnit?: DistanceUnit;
}): FuelGapAnalysis {
  const { routeDistanceKm, stops, fuelStopsLoaded, bikeRangeKm, bikeName } = params;
  const unit: DistanceUnit = params.distanceUnit === 'mi' ? 'mi' : 'km';
  const safeDist = Math.max(0, Number.isFinite(routeDistanceKm) ? routeDistanceKm : 0);
  const validRange = typeof bikeRangeKm === 'number' && Number.isFinite(bikeRangeKm) && bikeRangeKm > 0 ? bikeRangeKm : null;
  const usableRangeKm = validRange !== null ? validRange * USABLE_FUEL_RANGE_FACTOR : null;
  const labelBike = bikeName ? bikeName : 'your bike';

  if (validRange === null || usableRangeKm === null) {
    return {
      status: 'no_range',
      nominalRangeKm: null,
      usableRangeKm: null,
      reserveFactor: USABLE_FUEL_RANGE_FACTOR,
      maxGapKm: safeDist,
      segments: [],
      suggestions: [
        'Select an active motorcycle in your Garage or enter a tank range above to flag fuel gaps.',
      ],
    };
  }

  const fuelStops = stops
    .filter((s) => s?.layer === 'fuel' && isValidLatLng(s) &&
      typeof s.name === 'string' && s.name.trim() &&
      Number.isFinite(s.distanceAlongKm) && s.distanceAlongKm >= 0 && s.distanceAlongKm <= safeDist &&
      Number.isFinite(s.offsetFromRouteKm) && s.offsetFromRouteKm >= 0)
    .sort((a, b) => a.distanceAlongKm - b.distanceAlongKm);

  if (!fuelStopsLoaded && fuelStops.length === 0) {
    const exceedsSingleTank = safeDist > validRange;
    const exceedsUsable = safeDist > usableRangeKm;
    return {
      status: exceedsSingleTank ? 'critical' : exceedsUsable ? 'warning' : 'unknown_stops',
      nominalRangeKm: validRange,
      usableRangeKm,
      reserveFactor: USABLE_FUEL_RANGE_FACTOR,
      maxGapKm: safeDist,
      segments: [
        {
          fromLabel: 'Start',
          toLabel: 'Finish',
          distanceKm: safeDist,
          status: exceedsSingleTank ? 'gap_exceeds_range' : exceedsUsable ? 'reserve_warning' : 'ok',
          message: exceedsSingleTank
            ? `Route exceeds the full tank range of ${labelBike}. Load the Fuel layer and confirm a refueling stop.`
            : exceedsUsable
            ? `Route (${formatDistance(safeDist, unit, 1)}) exceeds 80% usable range (${formatDistance(usableRangeKm, unit, 1)}) on ${labelBike}. Load the Fuel layer to verify stations.`
            : `Route fits within ${formatDistance(usableRangeKm, unit, 1)} usable range if starting with a full tank. Load Fuel stops to confirm.`,
        },
      ],
      suggestions: exceedsUsable
        ? [
            'Enable the Fuel layer to locate gas stations along the corridor.',
            `Plan to refuel before ${formatDistance(usableRangeKm, unit, 0)} (leaves a 20% safety reserve).`,
          ]
        : ['Start with a full tank and load the Fuel layer if riding beyond this route.'],
    };
  }

  // Build ordered checkpoints: Start -> fuel stops -> Finish
  const chain = [
    { label: 'Start', distKm: 0, offsetKm: 0 },
    ...fuelStops.map(s => ({ label: s.name.trim(), distKm: s.distanceAlongKm, offsetKm: s.offsetFromRouteKm })),
    { label: 'Finish', distKm: safeDist, offsetKm: 0 },
  ];

  const segments: FuelGapSegment[] = [];
  let maxGapKm = 0;
  let hasWarning = false;
  let hasCritical = false;

  for (let i = 1; i < chain.length; i += 1) {
    // Each tank covers the return from the previous pump and the approach to the next.
    const from = chain[i - 1];
    const to = chain[i];
    const gap = (to.distKm - from.distKm) + from.offsetKm + to.offsetKm;
    if (gap > maxGapKm) maxGapKm = gap;

    let status: FuelGapSegment['status'] = 'ok';
    let message = `${formatDistance(gap, unit, 1)} — within usable range.`;

    if (gap > validRange) {
      status = 'gap_exceeds_range';
      hasCritical = true;
      message = `${formatDistance(gap, unit, 1)} exceeds full tank range (${formatDistance(validRange, unit, 0)}) of ${labelBike}.`;
    } else if (gap > usableRangeKm) {
      status = 'reserve_warning';
      hasWarning = true;
      message = `${formatDistance(gap, unit, 1)} dips into your 20% reserve (usable: ${formatDistance(usableRangeKm, unit, 0)}).`;
    }

    segments.push({
      fromLabel: chain[i - 1].label,
      toLabel: chain[i].label,
      distanceKm: gap,
      status,
      message,
    });
  }

  const suggestions: string[] = [];
  if (hasCritical) {
    suggestions.push(`Carry auxiliary fuel or detour off-route before ${formatDistance(usableRangeKm, unit, 0)} from the last confirmed station.`);
    suggestions.push(`Out-and-back turnaround option: turn around at ${formatDistance(usableRangeKm / 2, unit, 0)} if no fuel is confirmed ahead.`);
    suggestions.push('Verify station hours — remote desert/mountain stations may be closed or cash-only.');
  } else if (hasWarning) {
    suggestions.push('Top off completely before entering the highlighted reserve segment.');
    suggestions.push('Check the Services layer for nearby towns with alternate fuel detours.');
  } else if (fuelStops.length === 0) {
    suggestions.push(`No fuel stations loaded inside the corridor, but total distance (${formatDistance(safeDist, unit, 1)}) fits within usable range on a full tank.`);
  } else {
    suggestions.push(`Estimated fuel gaps fit within ${labelBike}'s ${formatDistance(usableRangeKm, unit, 0)} usable range.`);
  }

  return {
    status: hasCritical ? 'critical' : hasWarning ? 'warning' : 'ok',
    nominalRangeKm: validRange,
    usableRangeKm,
    reserveFactor: USABLE_FUEL_RANGE_FACTOR,
    maxGapKm,
    segments,
    suggestions,
  };
}

/** Reject dates the browser would silently roll forward, including skipped DST hours. */
export function parseLocalDeparture(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  const local = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16) === value ? parsed.toISOString() : null;
}

export function computeCheckpoints(
  points: readonly LatLng[],
  totalDistanceKm: number,
  totalDurationMinutes: number,
  departureIso: string,
  maxPoints = 4,
): WeatherCheckpointInput[] {
  if (points.length === 0) return [];
  const startMs = Date.parse(departureIso);
  const baseMs = Number.isFinite(startMs) ? startMs : Date.now();
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + haversineKm(points[i - 1], points[i]));
  }
  const length = cumulative[points.length - 1];
  const count = length === 0 ? 1 : Math.max(2, Math.min(Math.trunc(maxPoints), 4));
  const effectiveDist = totalDistanceKm > 0 ? totalDistanceKm : length;
  const effectiveDuration = Math.max(0, totalDurationMinutes);

  const out: WeatherCheckpointInput[] = [];
  let end = 1;
  for (let i = 0; i < count; i += 1) {
    const frac = count === 1 ? 0 : i / (count - 1);
    let point = frac === 1 ? points[points.length - 1] : points[0];
    if (frac > 0 && frac < 1) {
      const target = length * frac;
      while (cumulative[end] < target) end++;
      const span = cumulative[end] - cumulative[end - 1];
      point = interpolateSegment(points[end - 1], points[end], (target - cumulative[end - 1]) / span);
    }
    const label = i === 0 ? 'Start' : i === count - 1 ? 'Finish' : `Checkpoint ${Math.round(frac * 100)}%`;
    out.push({
      index: i,
      label,
      point,
      distanceAlongKm: Math.round(effectiveDist * frac * 10) / 10,
      etaIso: new Date(baseMs + frac * effectiveDuration * 60_000).toISOString(),
    });
  }
  return out;
}

interface OpenMeteoHourlyPayload {
  error?: boolean;
  reason?: string;
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
    wind_gusts_10m?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    weather_code?: Array<number | null>;
  };
}

function matchClosestHourSlot(times: readonly string[], targetIso: string): number {
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs) || times.length === 0) return -1;
  let bestIdx = -1;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let i = 0; i < times.length; i += 1) {
    // Open-Meteo returns ISO timestamps in GMT when timezone=UTC is requested.
    const raw = times[i].endsWith('Z') ? times[i] : `${times[i]}Z`;
    const slotMs = Date.parse(raw);
    if (!Number.isFinite(slotMs)) continue;
    const diff = Math.abs(slotMs - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  // Reject forecasts more than 3 hours away from the checkpoint ETA (e.g. out-of-horizon).
  if (bestDiff > 3 * 3600_000) return -1;
  return bestIdx;
}

export async function fetchRouteWeather(
  points: readonly LatLng[],
  totalDistanceKm: number,
  totalDurationMinutes: number,
  departureIso: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; nowIso?: string } = {},
): Promise<RouteWeatherResult> {
  const fetchedAt = options.nowIso ?? new Date().toISOString();
  const checkpoints = computeCheckpoints(points, totalDistanceKm, totalDurationMinutes, departureIso, 4);

  if (checkpoints.length === 0) {
    return {
      status: 'unavailable',
      checkpoints: [],
      fetchedAt,
      sourceLabel: 'Open-Meteo (CC BY 4.0)',
      error: 'No route coordinates available for weather lookup.',
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return {
      status: 'unavailable',
      checkpoints: checkpoints.map((cp) => ({
        ...cp,
        status: 'unavailable',
        forecastTime: null,
        temperatureC: null,
        windSpeedKmh: null,
        windGustKmh: null,
        precipProbability: null,
        weatherCode: null,
        summary: 'Unavailable',
        reason: 'Fetch unavailable',
      })),
      fetchedAt,
      sourceLabel: 'Open-Meteo (CC BY 4.0)',
      error: 'Weather fetch is unavailable in this environment.',
    };
  }

  const timeoutMs = options.timeoutMs ?? 10000;
  const results: WeatherCheckpointForecast[] = [];

  for (const cp of checkpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = new URL(OPEN_METEO_ENDPOINT);
      url.searchParams.set('latitude', cp.point.lat.toFixed(4));
      url.searchParams.set('longitude', cp.point.lng.toFixed(4));
      url.searchParams.set('hourly', 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m');
      url.searchParams.set('timezone', 'UTC');
      url.searchParams.set('forecast_days', '7');

      const res = await fetchFn(url.toString(), { signal: controller.signal });
      if (!res.ok) {
        results.push({
          ...cp,
          status: 'unavailable',
          forecastTime: null,
          temperatureC: null,
          windSpeedKmh: null,
          windGustKmh: null,
          precipProbability: null,
          weatherCode: null,
          summary: 'Unavailable',
          reason: `HTTP ${res.status}`,
        });
        continue;
      }

      const data = (await res.json()) as OpenMeteoHourlyPayload;
      if (data.error === true) {
        results.push({
          ...cp,
          status: 'unavailable',
          forecastTime: null,
          temperatureC: null,
          windSpeedKmh: null,
          windGustKmh: null,
          precipProbability: null,
          weatherCode: null,
          summary: 'Unavailable',
          reason: data.reason?.trim() || 'Weather service reported an error.',
        });
        continue;
      }
      const hourly = data.hourly;
      if (!Array.isArray(hourly?.time) || hourly.time.length === 0) {
        results.push({
          ...cp,
          status: 'unavailable',
          forecastTime: null,
          temperatureC: null,
          windSpeedKmh: null,
          windGustKmh: null,
          precipProbability: null,
          weatherCode: null,
          summary: 'Unavailable',
          reason: 'Weather service returned no hourly forecast data.',
        });
        continue;
      }
      const times = hourly.time;
      const idx = matchClosestHourSlot(times, cp.etaIso);
      if (idx < 0) {
        results.push({
          ...cp,
          status: 'unavailable',
          forecastTime: null,
          temperatureC: null,
          windSpeedKmh: null,
          windGustKmh: null,
          precipProbability: null,
          weatherCode: null,
          summary: 'Out of forecast horizon',
          reason: 'Departure time is outside the 7-day forecast window.',
        });
        continue;
      }

      const temperatureC = hourly.temperature_2m?.[idx] ?? null;
      const windSpeedKmh = hourly.wind_speed_10m?.[idx] ?? null;
      const windGustKmh = hourly.wind_gusts_10m?.[idx] ?? null;
      const precipProbability = hourly.precipitation_probability?.[idx] ?? null;
      const weatherCode = hourly.weather_code?.[idx] ?? null;
      if (
        temperatureC === null &&
        windSpeedKmh === null &&
        precipProbability === null &&
        weatherCode === null
      ) {
        results.push({
          ...cp,
          status: 'unavailable',
          forecastTime: null,
          temperatureC: null,
          windSpeedKmh: null,
          windGustKmh: null,
          precipProbability: null,
          weatherCode: null,
          summary: 'Unavailable',
          reason: 'No forecast values returned for this arrival time.',
        });
        continue;
      }

      const rawTime = times[idx];
      results.push({
        ...cp,
        status: 'ok',
        forecastTime: rawTime.endsWith('Z') ? rawTime : `${rawTime}Z`,
        temperatureC,
        windSpeedKmh,
        windGustKmh,
        precipProbability,
        weatherCode,
        summary: describeWeatherCode(weatherCode),
      });
    } catch {
      results.push({
        ...cp,
        status: 'unavailable',
        forecastTime: null,
        temperatureC: null,
        windSpeedKmh: null,
        windGustKmh: null,
        precipProbability: null,
        weatherCode: null,
        summary: 'Unavailable',
        reason: 'Offline or request timed out',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  const okCount = results.filter((r) => r.status === 'ok').length;
  const status: RouteWeatherResult['status'] =
    okCount === results.length ? 'ok' : okCount > 0 ? 'partial' : 'unavailable';

  return {
    status,
    checkpoints: results,
    fetchedAt,
    sourceLabel: 'Open-Meteo (CC BY 4.0)',
    error: status === 'unavailable' ? 'Weather forecasts are unavailable right now (offline, blocked, or out of range).' : null,
  };
}

export function formatTemperature(tempC: number | null, unit: 'mi' | 'km'): string {
  if (tempC === null || !Number.isFinite(tempC)) return '—';
  if (unit === 'mi') {
    return `${Math.round((tempC * 9) / 5 + 32)}°F`;
  }
  return `${Math.round(tempC)}°C`;
}

export function formatWindSpeed(kmh: number | null, unit: 'mi' | 'km'): string {
  if (kmh === null || !Number.isFinite(kmh)) return '—';
  if (unit === 'mi') {
    return `${Math.round(kmToMiles(kmh))} mph`;
  }
  return `${Math.round(kmh)} km/h`;
}
