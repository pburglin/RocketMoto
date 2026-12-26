// Independent driving time for reviewed paved routes with anomalously slow OSRM estimates.
import { decodePolyline5, decodePolyline6 } from '../src/lib/polyline.ts';
import { haversineMeters } from './catalog-corridors.mjs';

function requireTiming(condition, message) {
  if (!condition) throw new Error('Valhalla timing: ' + message);
}

function checkSummary(s) {
  requireTiming(Number.isFinite(s?.length) && s.length > 0 && Number.isFinite(s.time) && s.time > 0,
    'invalid distance or time');
  requireTiming(s.has_time_restrictions === false && s.has_ferry === false && s.has_toll === false,
    'access review required');
}

export function checkValhallaTiming(trip, waypoints, polyline, distanceKm) {
  requireTiming(trip?.status === 0 && trip.units === 'kilometers' && Array.isArray(trip.legs) &&
    waypoints.length >= 2 && trip.legs.length === waypoints.length - 1, 'invalid trip or leg count');
  checkSummary(trip.summary);
  const road = decodePolyline5(polyline);
  let pointCount = 0;
  let maxOffsetMeters = 0;
  let length = 0;
  let time = 0;
  for (const [i, leg] of trip.legs.entries()) {
    checkSummary(leg.summary);
    length += leg.summary.length;
    time += leg.summary.time;
    const points = decodePolyline6(leg.shape);
    requireTiming(points.length >= 2 && haversineMeters(points[0], waypoints[i]) <= 15 &&
      haversineMeters(points.at(-1), waypoints[i + 1]) <= 15, 'leg endpoints');
    // Each break is the end of one leg and the start of the next.
    if (i) pointCount--;
    for (const point of points) {
      requireTiming(pointCount < road.length, 'extra vertex');
      maxOffsetMeters = Math.max(maxOffsetMeters, haversineMeters(point, road[pointCount++]));
      requireTiming(maxOffsetMeters <= 10, 'route geometry mismatch');
    }
  }
  requireTiming(pointCount === road.length, 'missing vertices');
  requireTiming(Math.abs(length - trip.summary.length) <= trip.legs.length * 0.001 &&
    Math.abs(time - trip.summary.time) <= 1 && Number.isFinite(distanceKm) && distanceKm > 0 &&
    Math.abs(trip.summary.length - distanceKm) <= distanceKm * 0.01, 'distance or leg totals');
  const durationMinutes = Math.round(trip.summary.time / 60);
  requireTiming(durationMinutes > 0, 'invalid rounded time');
  return { durationMinutes, distanceKm: trip.summary.length, pointCount, maxOffsetMeters };
}

export async function fetchValhallaTiming(waypoints, polyline, distanceKm, fetchImpl = fetch) {
  const locations = waypoints.map(({ lat, lng }) => ({ lon: lng, lat, type: 'break' }));
  const query = JSON.stringify({ locations, costing: 'auto', units: 'kilometers', shape_format: 'polyline6' });
  const response = await fetchImpl('https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(query), {
    headers: { Accept: 'application/json', 'User-Agent': 'RocketMoto/1.0 (https://rocketmoto.us)',
      'X-Client-Id': 'rocketmoto.us-catalog-review' },
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  requireTiming(response.ok, 'HTTP ' + response.status);
  return checkValhallaTiming((await response.json()).trip, waypoints, polyline, distanceKm);
}
