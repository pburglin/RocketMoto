#!/usr/bin/env node
// Generate only. No database connection, credentials, implicit owner or execution mode.
// node scripts/build-catalog-import.mjs --input docs/catalog/nevadasr225.json --report /tmp/validated.json --owner <uuid> --out /tmp/review.sql
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { auditDecodedPath } from './catalog-reconcile.mjs';
import { decodePolyline5, haversineMeters } from './catalog-corridors.mjs';
import { parseCommonsUploadUrl, sanitizeWikimediaFileUrl, sanitizeLicenseUrl } from './commons-credits.mjs';
import { reviewTerrainProfile } from './catalog-terrain.mjs';
import { buildElevationStats } from '../src/lib/rideBriefing.ts';
import { isTerrainEstimate } from '../src/lib/terrainEstimate.ts';

import { DOMESTIC_CODES } from './catalog-us-states.mjs';

const PHOTO_MINIMUM = {
  ...Object.fromEntries(DOMESTIC_CODES.map(code => [code, 2])),
  FR: 1, GB: 1, NL: 1, MA: 1, TR: 1, CN: 1, ID: 1,
};

const SURFACE_BREAKDOWN_KEYS = new Set(['paved', 'gravel', 'dirt', 'unpaved', 'mixed', 'unknown']);
const TECHNICAL_SECTION_KEYS = new Set(['id', 'label', 'description', 'milepost', 'difficulty']);
const TECHNICAL_SECTION_DIFFICULTIES = new Set(['Moderate', 'Technical', 'Backcountry']);

function check(condition, field) {
  if (!condition) throw new Error(`Invalid ${field}`);
}

function text(value, field) {
  check(typeof value === 'string' && value.trim() && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value), field);
  return value.trim();
}

function point(value) {
  check(Number.isFinite(value?.lat) && Math.abs(value.lat) <= 90 &&
    Number.isFinite(value.lng) && Math.abs(value.lng) <= 180, 'waypoint');
  return { lat: value.lat, lng: value.lng };
}

function samePoint(a, b) {
  return a.lat === b.lat && a.lng === b.lng;
}

function source(value) {
  const raw = text(value, 'source');
  const url = new URL(raw);
  check(url.protocol === 'https:' && !url.username && !url.password, 'source URL');
  return raw;
}

export function reviewedRow(row) {
  check(row && typeof row === 'object' && !Array.isArray(row), 'route');
  if (row.publicationHold != null) throw new Error('Publication blocked by publicationHold');
  const title = text(row.title, 'title');
  const description = text(row.description, 'description');
  const start = point(row.start);
  const end = point(row.end);
  const { distanceKm, durationMinutes, roadCache } = row;
  check(Number.isFinite(distanceKm) && distanceKm > 0 && Number.isSafeInteger(durationMinutes) &&
    durationMinutes > 0 && durationMinutes <= 2147483647, 'route metrics');
  check(roadCache?.distanceKm === distanceKm && roadCache.durationMinutes === durationMinutes, 'cache metrics');

  const details = {};
  for (const field of ['shortTitle', 'subtitle', 'region', 'highway', 'state', 'surface', 'difficulty',
    'roadNotes', 'distanceVerifiedBy', 'startName', 'endName']) {
    details[field] = text(row.details?.[field], `details.${field}`);
  }
  if (row.details.direction !== undefined) {
    check(['one_way', 'loop', 'out_and_back', 'either'].includes(row.details.direction), 'details.direction');
    details.direction = row.details.direction;
  }
  check(Object.hasOwn(PHOTO_MINIMUM, details.state) && details.state === row.state, 'state');
  check(Array.isArray(row.details.sources) && row.details.sources.length, 'sources');
  details.sources = row.details.sources.map(source);
  const { surfaceBreakdown, surfaceSourceUrl } = row.details;
  if (surfaceBreakdown !== undefined || surfaceSourceUrl !== undefined) {
    check(
      surfaceBreakdown && typeof surfaceBreakdown === 'object' && !Array.isArray(surfaceBreakdown),
      'surface breakdown',
    );
    details.surfaceSourceUrl = source(surfaceSourceUrl);
    check(details.sources.includes(details.surfaceSourceUrl), 'surface source membership');
    const normalized = {};
    let total = 0;
    for (const [key, value] of Object.entries(surfaceBreakdown)) {
      check(SURFACE_BREAKDOWN_KEYS.has(key), 'surface breakdown key');
      check(Number.isFinite(value) && value >= 0 && value <= 100, 'surface breakdown percentage');
      normalized[key] = value === 0 ? 0 : value;
      total += value;
    }
    check(Object.keys(normalized).length > 0 && Math.abs(total - 100) <= 1e-6, 'surface breakdown total');
    if (details.surface.toLowerCase() === 'paved') {
      check(
        normalized.paved === 100 && Object.entries(normalized).every(([key, value]) => key === 'paved' || value === 0),
        'surface breakdown paved mismatch',
      );
    }
    details.surfaceBreakdown = normalized;
  }
  const { technicalSections, technicalSourceUrl } = row.details;
  if (technicalSections !== undefined || technicalSourceUrl !== undefined) {
    check(
      Array.isArray(technicalSections) && technicalSections.length >= 1 && technicalSections.length <= 12,
      'technical sections',
    );
    details.technicalSourceUrl = source(technicalSourceUrl);
    check(details.sources.includes(details.technicalSourceUrl), 'technical source membership');
    const seenIds = new Set();
    const normalizedSections = [];
    for (let i = 0; i < technicalSections.length; i++) {
      const entry = technicalSections[i];
      check(entry && typeof entry === 'object' && !Array.isArray(entry), 'technical section');
      for (const key of Object.keys(entry)) {
        check(TECHNICAL_SECTION_KEYS.has(key), 'technical section key');
      }
      const id = text(entry.id, 'technical section id');
      check(id.length <= 64, 'technical section id length');
      const idKey = id.toLowerCase();
      check(!seenIds.has(idKey), 'technical section id duplicate');
      seenIds.add(idKey);
      const label = text(entry.label, 'technical section label');
      check(label.length <= 120, 'technical section label length');
      const description = text(entry.description, 'technical section description');
      check(description.length <= 500, 'technical section description length');
      const section = { id, label, description };
      if (entry.milepost !== undefined) {
        const milepost = text(entry.milepost, 'technical section milepost');
        check(milepost.length <= 60, 'technical section milepost length');
        section.milepost = milepost;
      }
      if (entry.difficulty !== undefined) {
        check(TECHNICAL_SECTION_DIFFICULTIES.has(entry.difficulty), 'technical section difficulty');
        section.difficulty = entry.difficulty;
      }
      normalizedSections.push(section);
    }
    details.technicalSections = normalizedSections;
  }
  const { elevationProfile, elevationSource, elevationSourceUrl } = row.details;
  if (elevationProfile !== undefined || elevationSource !== undefined || elevationSourceUrl !== undefined) {
    check(Array.isArray(elevationProfile) && elevationProfile.length >= 2, 'elevation profile');
    details.elevationSource = text(elevationSource, 'elevation source');
    details.elevationSourceUrl = source(elevationSourceUrl);
    check(details.sources.includes(details.elevationSourceUrl), 'elevation source membership');
    details.elevationProfile = elevationProfile.map((sample, i) => {
      const km = sample?.distanceKm;
      check(Number.isFinite(km) && Number.isFinite(sample?.elevationFt), 'elevation sample');
      check(i === 0 ? km === 0 : km > elevationProfile[i - 1].distanceKm, 'elevation distance order');
      return { distanceKm: km, elevationFt: sample.elevationFt };
    });
    check(details.elevationProfile.at(-1).distanceKm === distanceKm, 'elevation profile length');
    if (isTerrainEstimate(details.elevationSource)) {
      const review = reviewTerrainProfile(details.elevationProfile, distanceKm);
      check(review.ok, 'terrain profile ' + review.reason);
      check(details.elevationSource.length <= 160, 'terrain attribution length');
    }
    const stats = buildElevationStats(details.elevationProfile);
    check(stats && Number.isFinite(stats.gainFt), 'elevation stats');
    if (stats.gainFt > 0) details.elevationGainFt = stats.gainFt;
    if (Number.isFinite(stats.maxFt) && stats.maxFt > 0) details.peakElevationFt = stats.maxFt;
  }
  check(Array.isArray(row.details.waypoints) && row.details.waypoints.length >= 2, 'waypoints');
  const stops = row.details.waypoints.map(point);
  check(samePoint(stops[0], start) && samePoint(stops.at(-1), end), 'waypoint endpoints');
  if (row.via !== undefined) {
    check(Array.isArray(row.via) && row.via.length === stops.length - 2 &&
      row.via.every((p, i) => samePoint(point(p), stops[i + 1])), 'via');
  }
  details.waypoints = stops;

  const polyline = roadCache.polyline;
  const path = decodePolyline5(polyline);
  const audit = auditDecodedPath({ decodedGeometry: path, waypoints: stops });
  check(!audit.needsReview && audit.matchedDirection === 'forward', `geometry or waypoint order (${audit.flags.join(', ')})`);
  let lengthKm = 0;
  for (let i = 1; i < path.length; i++) lengthKm += haversineMeters(path[i - 1], path[i]) / 1000;
  // Allow for routing engine and spherical distance differences and rounded kilometres.
  check(lengthKm > 0 && Math.abs(lengthKm - distanceKm) <= Math.max(0.01, distanceKm * 0.02), 'geometry distance');

  check(Array.isArray(row.tags) && row.tags.length, 'tags');
  const tags = row.tags.map(tag => text(tag, 'tag').toLowerCase());
  check(new Set(tags).size === tags.length && tags.every(tag => /^[a-z0-9]+(?:[ -][a-z0-9]+)*$/.test(tag)), 'tags');

  check(Array.isArray(row.photos) && row.photos.length >= PHOTO_MINIMUM[row.state], 'photos');
  const seen = new Set();
  const photos = row.photos.map((photo, order) => {
    const url = text(photo?.url, 'photo URL');
    const caption = text(photo.caption, 'photo caption');
    const file = parseCommonsUploadUrl(url);
    check(file.ok && !seen.has(file.fileKey) && photo.order === order, 'photo URL, duplicate or order');
    seen.add(file.fileKey);
    if (photo.sourcePage != null) check(sanitizeWikimediaFileUrl(photo.sourcePage) === file.sourceUrl, 'photo source');
    if (photo.attribution != null) check(caption.includes(text(photo.attribution, 'author')), 'caption author');
    if (photo.license != null) check(caption.includes(text(photo.license, 'license')), 'caption license');
    if (photo.licenseUrl != null) {
      const license = sanitizeLicenseUrl(photo.licenseUrl);
      check(license && caption.includes(license.replace(/\/$/, '')), 'caption license link');
    }
    return { url, caption, order };
  });
  // Never spread user input into stored stage metadata or import ownership fields.
  return { title, description, start, end, distanceKm, durationMinutes, tags, details, photos,
    roadCache: { polyline, distanceKm, durationMinutes } };
}

export function buildCatalogImport(input, owner) {
  check(typeof owner === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner), 'owner UUID');
  check(Array.isArray(input) && input.length > 0, 'reviewed route array');
  const rows = input.map((row, i) => {
    try { return reviewedRow(row); }
    catch (err) { throw new Error(`Row ${i + 1}: ${err.message}`); }
  });
  // Escape every dollar in the JSON layer so neither SQL dollar delimiter can occur in data.
  const payload = JSON.stringify(rows, null, 2).replaceAll('$', '\\u0024');
  const sql = `-- RocketMoto reviewed catalog import. Verify the owner and payload before execution.
-- Insert only. Duplicate titles or endpoint pairs within 100 m in either direction are skipped.
begin;
set local search_path = pg_catalog, public, extensions, pg_temp;
set local lock_timeout = '5s';
lock table public.routes in share row exclusive mode;

do $rm_import$
declare
  v_owner constant uuid := '${owner}'::uuid;
  v_payload constant jsonb := $rm_data$${payload}$rm_data$::jsonb;
  item jsonb;
  route_key uuid;
  first_point geometry(Point, 4326);
  last_point geometry(Point, 4326);
  inserted integer := 0;
  skipped integer := 0;
  tags_added integer := 0;
  photos_added integer := 0;
  affected integer;
begin
  if not exists (select 1 from public.users where id = v_owner) then
    raise exception 'Catalog owner does not exist';
  end if;
  for item in select value from jsonb_array_elements(v_payload) loop
    first_point := st_setsrid(st_makepoint((item#>>'{start,lng}')::float8, (item#>>'{start,lat}')::float8), 4326);
    last_point := st_setsrid(st_makepoint((item#>>'{end,lng}')::float8, (item#>>'{end,lat}')::float8), 4326);
    if exists (
      select 1 from public.routes r
      where lower(btrim(r.title)) = lower(btrim(item->>'title'))
         or (st_dwithin(r.start_point::geography, first_point::geography, 100)
             and st_dwithin(r.end_point::geography, last_point::geography, 100))
         or (st_dwithin(r.start_point::geography, last_point::geography, 100)
             and st_dwithin(r.end_point::geography, first_point::geography, 100))
    ) then
      skipped := skipped + 1;
      continue;
    end if;

    insert into public.routes (title, description, start_point, end_point, distance, duration, created_by)
    values (item->>'title', item->>'description', first_point, last_point,
            (item->>'distanceKm')::numeric, make_interval(mins => (item->>'durationMinutes')::integer), v_owner)
    returning id into route_key;

    insert into public.route_tags (route_id, tag)
    select route_key, value from jsonb_array_elements_text(item->'tags');
    get diagnostics affected = row_count;
    tags_added := tags_added + affected;

    insert into public.route_stages (route_id, details) values (route_key, item->'details');
    insert into public.route_road_cache (route_id, waypoints, polyline, distance_km, duration_minutes)
    values (route_key, item#>'{details,waypoints}', item#>>'{roadCache,polyline}',
            (item->>'distanceKm')::numeric, (item->>'durationMinutes')::integer);

    insert into public.route_photos (route_id, photo_url, caption, "order")
    select route_key, value->>'url', value->>'caption', (value->>'order')::integer
    from jsonb_array_elements(item->'photos');
    get diagnostics affected = row_count;
    photos_added := photos_added + affected;
    inserted := inserted + 1;
  end loop;
  raise notice 'inserted=%, skipped_duplicates=%, stages=%, road_cache=%, photos=%, tags=%',
    inserted, skipped, inserted, inserted, photos_added, tags_added;
end;
$rm_import$;

commit;
`;
  return { sql, counts: {
    routes: rows.length, photos: rows.reduce((n, row) => n + row.photos.length, 0),
    tags: rows.reduce((n, row) => n + row.tags.length, 0),
  } };
}

function photoKey(title) {
  return text(title, 'Commons title').replace(/^File:/i, '').trim().replace(/\s+/g, '_');
}

// The digest binds this report to the parsed batch. It does not authenticate the report.
export function verifyCatalogReport(input, report) {
  check(Array.isArray(input) && input.length > 0, 'reviewed route array');
  check(report?.mode === 'live_public_checks' && report.liveFlags?.liveOsrm === true &&
    report.liveFlags?.liveCommons === true, 'report live checks');
  check(report.existingIndexSummary?.hasCompleteLiveIndex === true, 'report live index');
  const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  check(report.inputSha256 === digest, 'report input digest');
  check(report.totalCandidates === input.length && Array.isArray(report.results) &&
    report.results.length === input.length, 'report candidate count');

  for (const [i, row] of input.entries()) {
    const result = report.results[i];
    const label = `report row ${i + 1}`;
    check(result && row && result.title === row.title && result.state === row.state, `${label} identity`);
    check(result.status === 'ready' && Array.isArray(result.warnings) && !result.warnings.length &&
      Array.isArray(result.blockers) && !result.blockers.length, `${label} readiness`);
    const osrm = result.osrmCheck;
    check(osrm?.ok === true && result.polyline === row.roadCache?.polyline &&
      osrm.distanceKm === row.distanceKm && osrm.durationMinutes === (row.timing ? row.timing.osrmMinutes : row.durationMinutes),
      `${label} OSRM geometry or metrics`);

    if (row.timing) {
      const timing = result.timingCheck;
      check(row.surface === 'paved' && row.timing.provider === 'valhalla' &&
        report.liveFlags.liveValhalla === true && Number.isSafeInteger(osrm.durationMinutes) &&
        osrm.durationMinutes >= 2 * row.durationMinutes &&
        row.distanceKm * 60 / osrm.durationMinutes < 30 &&
        row.distanceKm * 60 / row.durationMinutes <= 110 &&
        timing?.durationMinutes === row.durationMinutes &&
        Number.isFinite(timing.distanceKm) && Math.abs(timing.distanceKm - row.distanceKm) <= row.distanceKm * 0.01 &&
        Number.isFinite(timing.maxOffsetMeters) && timing.maxOffsetMeters >= 0 && timing.maxOffsetMeters <= 10 &&
        timing.pointCount === decodePolyline5(result.polyline).length &&
        row.details.distanceVerifiedBy.includes('Valhalla'), `${label} independent timing`);
    }

    const photos = result.commonsChecks;
    check(Array.isArray(row.photos) && Array.isArray(photos) && photos.length === row.photos.length &&
      photos.every(photo => photo?.ok === true), `${label} Commons checks`);
    const remaining = new Set(photos.map(photo => photoKey(photo.title)));
    for (const photo of row.photos) {
      const parsed = parseCommonsUploadUrl(photo?.url);
      check(parsed.ok && remaining.delete(parsed.fileKey) &&
        (photo.title === undefined || photoKey(photo.title) === parsed.fileKey), `${label} Commons title`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: {
      input: { type: 'string' }, report: { type: 'string' }, owner: { type: 'string' }, out: { type: 'string' },
    } });
    if (!values.input || !values.report || !values.owner || !values.out?.endsWith('.sql')) {
      throw new Error('Usage: node scripts/build-catalog-import.mjs --input reviewed.json --report validated.json --owner UUID --out review.sql');
    }
    const input = JSON.parse(readFileSync(values.input, 'utf8'));
    verifyCatalogReport(input, JSON.parse(readFileSync(values.report, 'utf8')));
    const { sql, counts } = buildCatalogImport(input, values.owner);
    writeFileSync(values.out, sql, { flag: 'wx', mode: 0o600 });
    console.log('Generated SQL only. Candidate counts:', counts);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
