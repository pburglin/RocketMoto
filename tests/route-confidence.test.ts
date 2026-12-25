import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_PRESERVED_TRACK_POINTS,
  assessRouteConfidence,
  buildRouteDownload,
  detectNavigationDeviations,
  extractRouteProvenance,
  formatCorrectionReportDetails,
  isLoopTrack,
  normalizeIsoDate,
  normalizeVerificationDate,
  parseGpxXml,
  pointToPolylineDistanceKm,
  sampleShapingWaypoints,
} from '../src/lib/routeConfidence.ts';
import { buildRideBriefing } from '../src/lib/rideBriefing.ts';
import { readRoute } from '../src/lib/legacy.ts';
import { ONE_WAY_ROUTE_WARNING } from '../src/lib/trailFidelity.ts';
import type { LatLng } from '../src/types.ts';

function linePoints(count: number, latStep = 0.01, lngStep = 0): LatLng[] {
  return Array.from({ length: count }, (_, i) => ({
    lat: Number((34.0 + i * latStep).toFixed(6)),
    lng: Number((-112.0 + i * lngStep).toFixed(6)),
  }));
}

function squareLoop(): LatLng[] {
  // ~4.5 km x ~4.5 km closed loop returning to start
  return [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -112.0 },
    { lat: 34.04, lng: -112.0 },
    { lat: 34.04, lng: -111.96 },
    { lat: 34.02, lng: -111.96 },
    { lat: 34.0, lng: -111.96 },
    { lat: 34.0, lng: -112.0 },
  ];
}

test('assessRouteConfidence never infers verification from a cached road path alone', () => {
  const cachedRoad = linePoints(6);

  // Paved route with cached OSRM path but trailVerified unset -> calculated_route, NOT verified
  const pavedCached = assessRouteConfidence(
    {
      surface: 'paved',
      tags: ['curves'],
      difficulty: 'Moderate',
      trailVerified: false,
      waypoints: [cachedRoad[0], cachedRoad[5]],
      createdAt: '2025-01-01T00:00:00Z',
    },
    cachedRoad,
  );
  assert.equal(pavedCached.tier, 'calculated_route');
  assert.equal(pavedCached.isExplicitlyVerified, false);
  assert.equal(pavedCached.verifiedAt, null);

  // Paved route with trailVerified=true AND matched geometry AND NO verifiedAt date -> NOT verified
  const pavedMissingDate = assessRouteConfidence(
    {
      surface: 'paved',
      tags: ['curves'],
      difficulty: 'Moderate',
      trailVerified: true,
      waypoints: [cachedRoad[0], cachedRoad[5]],
      createdAt: '2025-01-01T00:00:00Z',
    },
    cachedRoad,
    {},
  );
  assert.equal(pavedMissingDate.tier, 'calculated_route');
  assert.equal(pavedMissingDate.isExplicitlyVerified, false);

  // Paved route with trailVerified=true AND matched geometry AND invalid verifiedAt -> NOT verified
  const pavedInvalidDate = assessRouteConfidence(
    {
      surface: 'paved',
      tags: ['curves'],
      difficulty: 'Moderate',
      trailVerified: true,
      waypoints: [cachedRoad[0], cachedRoad[5]],
      createdAt: '2025-01-01T00:00:00Z',
    },
    cachedRoad,
    { verifiedAt: 'not-a-date' },
  );
  assert.equal(pavedInvalidDate.tier, 'calculated_route');
  assert.equal(pavedInvalidDate.isExplicitlyVerified, false);
  assert.equal(pavedInvalidDate.verifiedAt, null);

  // Trail route with trailVerified=true AND loaded matching geometry -> verified_track
  const trailVerified = assessRouteConfidence(
    {
      surface: 'gravel',
      tags: ['dirt'],
      difficulty: 'Backcountry',
      trailVerified: true,
      waypoints: [cachedRoad[0], cachedRoad[5]],
      createdAt: '2025-01-01T00:00:00Z',
    },
    cachedRoad,
    { verifiedAt: '2025-11-15T12:00:00Z', provenanceSource: 'USFS MVUM' },
  );
  assert.equal(trailVerified.tier, 'verified_track');
  assert.equal(trailVerified.isExplicitlyVerified, true);
  assert.equal(trailVerified.verifiedAt, '2025-11-15T12:00:00.000Z');
  assert.equal(trailVerified.sourceLabel, 'USFS MVUM');

  // Trail route with trailVerified=true BUT no loaded geometry -> insufficient_evidence
  const trailNoGeom = assessRouteConfidence(
    {
      surface: 'gravel',
      tags: ['dirt'],
      difficulty: 'Backcountry',
      trailVerified: true,
      waypoints: [cachedRoad[0], cachedRoad[5]],
      createdAt: '2025-01-01T00:00:00Z',
    },
    null,
  );
  assert.equal(trailNoGeom.tier, 'insufficient_evidence');
  assert.equal(trailNoGeom.isExplicitlyVerified, false);
});

test('extractRouteProvenance rejects invalid URLs, invalid dates, and bad surface breakdown sums', () => {
  const clean = extractRouteProvenance({
    verifiedAt: 'not-a-date',
    provenanceUrl: 'javascript:alert(1)',
    provenanceSource: 'Field GPS',
    surfaceBreakdown: { paved: 60, gravel: 10 }, // sums to 70, invalid
    technicalSections: [{ label: '' }, { label: 'Rocky shelf', milepost: 'MP 4.2' }],
  });
  assert.equal(clean.verifiedAt, null);
  assert.equal(clean.provenanceUrl, null);
  assert.equal(clean.provenanceSource, 'Field GPS');
  assert.equal(clean.surfaceBreakdown, null);
  assert.equal(clean.technicalSections?.length, 1);
  assert.equal(clean.technicalSections?.[0].label, 'Rocky shelf');
});

test('parseGpxXml preserves ordered track points, loop closure, XML entities, and elevation profile', () => {
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Test">
  <metadata><name>Rim &amp; Creek Loop</name><desc>Forest loop &lt;ADV&gt;</desc></metadata>
  <trk><name>Rim &amp; Creek Loop</name><trkseg>
    <trkpt lat="34.0000" lon="-112.0000"><ele>1000</ele></trkpt>
    <trkpt lat="34.0200" lon="-112.0000"><ele>1200</ele></trkpt>
    <trkpt lat="34.0200" lon="-111.9800"><ele>1350</ele></trkpt>
    <trkpt lat="34.0000" lon="-111.9800"><ele>1100</ele></trkpt>
    <trkpt lat="34.0000" lon="-112.0000"><ele>1000</ele></trkpt>
  </trkseg></trk>
</gpx>`;

  const parsed = parseGpxXml(gpx);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.equal(parsed.name, 'Rim & Creek Loop');
  assert.equal(parsed.description, 'Forest loop <ADV>');
  assert.equal(parsed.trackPoints.length, 5);
  assert.equal(parsed.isLoop, true);
  assert.equal(parsed.hasElevationData, true);
  assert.ok(parsed.elevationGainFt > 1000);
  assert.ok(parsed.peakElevationFt > 4400);
  assert.equal(parsed.elevationProfile.length, 5);
  // First and last points preserved identically
  assert.deepEqual(parsed.shapingWaypoints[0], parsed.trackPoints[0]);
  assert.deepEqual(parsed.shapingWaypoints[parsed.shapingWaypoints.length - 1], parsed.trackPoints[4]);

  // Empty and malformed GPX fail cleanly
  assert.equal(parseGpxXml('').ok, false);
  assert.equal(parseGpxXml('<xml></xml>').ok, false);
  assert.equal(parseGpxXml('<gpx><trkpt lat="34" lon="-112"/></gpx>').ok, false);
});

test('detectNavigationDeviations catches a trail bypass with matching endpoints', () => {
  const referenceTrail = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -112.01 },
    { lat: 34.04, lng: -112.02 },
    { lat: 34.06, lng: -112.01 },
    { lat: 34.08, lng: -112.0 },
  ];
  // Candidate starts and ends at exact same points, but bypasses west onto a straight highway
  const bypassedHighway = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -112.05 },
    { lat: 34.04, lng: -112.06 },
    { lat: 34.06, lng: -112.05 },
    { lat: 34.08, lng: -112.0 },
  ];

  const report = detectNavigationDeviations(referenceTrail, bypassedHighway);
  assert.equal(report.hasDeviation, true);
  assert.equal(report.bypassDetected, true);
  assert.equal(report.loopDetected, false);
  assert.ok(report.maxDeviationKm > 2.0, `Expected >2 km deviation, got ${report.maxDeviationKm}`);
  assert.ok(report.segments.length >= 1);
  assert.match(report.summary, /Trail bypass detected/i);
});

test('detectNavigationDeviations handles loops cleanly and flags a dropped loop leg', () => {
  const fullLoop = squareLoop();
  assert.equal(isLoopTrack(fullLoop), true);

  // Comparing a loop against itself reports zero deviation
  const aligned = detectNavigationDeviations(fullLoop, fullLoop);
  assert.equal(aligned.loopDetected, true);
  assert.equal(aligned.hasDeviation, false);
  assert.equal(aligned.bypassDetected, false);

  // Candidate starts and ends at start/finish of loop, skipping the entire eastern leg
  const truncatedLoop = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -112.0 },
    { lat: 34.04, lng: -112.0 },
    { lat: 34.0, lng: -112.0 },
  ];
  const bypassReport = detectNavigationDeviations(fullLoop, truncatedLoop);
  assert.equal(bypassReport.loopDetected, true);
  assert.equal(bypassReport.hasDeviation, true);
  assert.equal(bypassReport.bypassDetected, true);
  assert.ok(bypassReport.maxDeviationKm > 3.0);
  assert.match(bypassReport.summary, /Loop \/ trail bypass detected/i);
});

test('sampleShapingWaypoints preserves endpoints and formatCorrectionReportDetails summarizes pins', () => {
  const dense = linePoints(40, 0.005);
  const sampled = sampleShapingWaypoints(dense, 10);
  assert.equal(sampled.length, 10);
  assert.deepEqual(sampled[0], dense[0]);
  assert.deepEqual(sampled[9], dense[39]);

  const text = formatCorrectionReportDetails({
    note: 'Route actually stays on dirt east of ridge.',
    proposedPoints: sampled.slice(0, 3),
    deviation: detectNavigationDeviations(dense, sampled.slice(0, 3)),
  });
  assert.match(text, /Map-based track correction proposal/);
  assert.match(text, /Proposed points \(3\)/);
  assert.match(text, /Deviation check:/);
});

test('parseGpxXml rejects 5000+ point imports, track breaks, and invalid coordinates without silent truncation', () => {
  const makeTrkPt = (i: number) =>
    `<trkpt lat="${(34 + i * 0.0001).toFixed(6)}" lon="${(-112 - i * 0.0001).toFixed(6)}"><ele>${1000 + (i % 50)}</ele></trkpt>`;

  // Exactly MAX_PRESERVED_TRACK_POINTS (5000) succeeds with zero truncation
  const maxPtsBody = Array.from({ length: MAX_PRESERVED_TRACK_POINTS }, (_, i) => makeTrkPt(i)).join('');
  const exactMaxXml = `<gpx version="1.1"><trk><trkseg>${maxPtsBody}</trkseg></trk></gpx>`;
  const exactRes = parseGpxXml(exactMaxXml);
  assert.equal(exactRes.ok, true);
  if (exactRes.ok) {
    assert.equal(exactRes.trackPoints.length, MAX_PRESERVED_TRACK_POINTS);
    assert.equal(exactRes.sourcePointCount, MAX_PRESERVED_TRACK_POINTS);
  }

  // MAX_PRESERVED_TRACK_POINTS + 1 (5001) is rejected clearly instead of truncated
  const overMaxBody = `${maxPtsBody}${makeTrkPt(MAX_PRESERVED_TRACK_POINTS)}`;
  const overMaxRes = parseGpxXml(`<gpx version="1.1"><trk><trkseg>${overMaxBody}</trkseg></trk></gpx>`);
  assert.equal(overMaxRes.ok, false);
  if (!overMaxRes.ok) {
    assert.match(overMaxRes.error, /5,001/);
    assert.match(overMaxRes.error, /not silently truncated/i);
  }

  // Multiple non-empty <trkseg> blocks rejected (track break)
  const multiSeg = `<gpx version="1.1"><trk><trkseg>
    <trkpt lat="34.0" lon="-112.0"/><trkpt lat="34.01" lon="-112.0"/>
  </trkseg><trkseg>
    <trkpt lat="34.05" lon="-112.05"/><trkpt lat="34.06" lon="-112.05"/>
  </trkseg></trk></gpx>`;
  const multiSegRes = parseGpxXml(multiSeg);
  assert.equal(multiSegRes.ok, false);
  if (!multiSegRes.ok) {
    assert.match(multiSegRes.error, /2 separate track segments/i);
  }

  // Multiple non-empty <trk> blocks rejected
  const multiTrk = `<gpx version="1.1">
    <trk><trkseg><trkpt lat="34.0" lon="-112.0"/><trkpt lat="34.01" lon="-112.0"/></trkseg></trk>
    <trk><trkseg><trkpt lat="34.05" lon="-112.05"/><trkpt lat="34.06" lon="-112.05"/></trkseg></trk>
  </gpx>`;
  const multiTrkRes = parseGpxXml(multiTrk);
  assert.equal(multiTrkRes.ok, false);
  if (!multiTrkRes.ok) {
    assert.match(multiTrkRes.error, /2 separate tracks/i);
  }

  // Multiple non-empty <rte> blocks rejected when no <trk> is present
  const multiRte = `<gpx version="1.1">
    <rte><rtept lat="34.0" lon="-112.0"/><rtept lat="34.01" lon="-112.0"/></rte>
    <rte><rtept lat="34.05" lon="-112.05"/><rtept lat="34.06" lon="-112.05"/></rte>
  </gpx>`;
  const multiRteRes = parseGpxXml(multiRte);
  assert.equal(multiRteRes.ok, false);
  if (!multiRteRes.ok) {
    assert.match(multiRteRes.error, /2 separate <rte> routes/i);
  }

  // Self-closing empty <trkseg /> before a single valid <trkseg> does not false-positive
  const emptySelfClosing = `<gpx version="1.1"><trk><trkseg /><trkseg>
    <trkpt lat="34.0" lon="-112.0"/><trkpt lat="34.02" lon="-112.0"/>
  </trkseg></trk></gpx>`;
  assert.equal(parseGpxXml(emptySelfClosing).ok, true);

  // Invalid coordinate inside track rejected instead of silently dropped
  const badCoord = `<gpx version="1.1"><trk><trkseg>
    <trkpt lat="34.0" lon="-112.0"/>
    <trkpt lat="999" lon="-112.0"/>
    <trkpt lat="34.02" lon="-112.0"/>
  </trkseg></trk></gpx>`;
  const badCoordRes = parseGpxXml(badCoord);
  assert.equal(badCoordRes.ok, false);
  if (!badCoordRes.ok) {
    assert.match(badCoordRes.error, /1 invalid or unreadable <trkpt>/i);
  }

  // Unrelated POI <wpt> tags must not replace track endpoints in shapingWaypoints
  const poiGpx = `<gpx version="1.1">
    <wpt lat="35.0" lon="-111.0"><name>Water Cache</name></wpt>
    <wpt lat="35.1" lon="-111.1"><name>Camp</name></wpt>
    <trk><trkseg>
      <trkpt lat="34.0" lon="-112.0"/>
      <trkpt lat="34.02" lon="-112.0"/>
      <trkpt lat="34.04" lon="-112.0"/>
    </trkseg></trk>
  </gpx>`;
  const poiRes = parseGpxXml(poiGpx);
  assert.equal(poiRes.ok, true);
  if (poiRes.ok) {
    assert.deepEqual(poiRes.shapingWaypoints[0], { lat: 34.0, lng: -112.0 });
    assert.deepEqual(poiRes.shapingWaypoints[poiRes.shapingWaypoints.length - 1], { lat: 34.04, lng: -112.0 });
  }
});

test('route provenance and briefing metadata survive save_stage save+reload round-trip and RouteEditor guards GPX errors', () => {
  const track = squareLoop();
  const shaping = sampleShapingWaypoints(track, 6);
  const savePayload = {
    title: 'Preserved Loop',
    description: 'Full metadata round-trip test.',
    tags: ['dirt', 'scenic'],
    distanceKm: 18.2,
    durationMinutes: 45,
    startPoint: shaping[0],
    endPoint: shaping[shaping.length - 1],
    waypoints: shaping,
    shortTitle: 'Preserved Loop',
    subtitle: 'Tested loop',
    region: 'Yavapai County',
    roadNotes: 'Check closures.',
    surface: 'gravel' as const,
    difficulty: 'Backcountry' as const,
    elevationGainFt: 1450,
    peakElevationFt: 5600,
    heroImage: '/yarnell.webp',
    hasCustomArtwork: false,
    heroObjectPosition: '60% 40%',
    trailVerified: true,
    verifiedAt: '2026-11-15T12:00:00Z',
    verificationNote: 'Matched USFS field track',
    provenanceSource: 'USFS MVUM',
    provenanceUrl: 'https://www.fs.usda.gov/example',
    importedFromGpx: true,
    importedAt: '2026-11-14T08:30:00Z',
    originalFilename: 'preserved-loop.gpx',
    preservedTrack: track,
    elevationProfile: [
      { distanceKm: 0, elevationFt: 4200 },
      { distanceKm: 9, elevationFt: 5600 },
      { distanceKm: 18.2, elevationFt: 4200 },
    ],
    surfaceBreakdown: { gravel: 70, dirt: 30 },
    direction: 'loop' as const,
    technicalSections: [{ id: 'sec-1', label: 'Basalt shelf', milepost: 'MP 4.5' }],
  };

  // Mirror save_stage strip expression from 20261222000100_v2_stages.sql
  const {
    title,
    description,
    tags,
    distanceKm,
    durationMinutes,
    startPoint,
    endPoint,
    ...detailsJson
  } = savePayload;
  const serializedDetails = JSON.parse(JSON.stringify(detailsJson)) as Record<string, unknown>;

  const dbRow = {
    id: 'route-roundtrip',
    title,
    description,
    created_by: 'u-author',
    created_at: '2026-11-14T08:30:00Z',
    start_point: { type: 'Point', coordinates: [startPoint.lng, startPoint.lat] },
    end_point: { type: 'Point', coordinates: [endPoint.lng, endPoint.lat] },
    distance: distanceKm,
    duration: `00:${durationMinutes}:00`,
    upvotes: 0,
    downvotes: 0,
    route_tags: tags.map((tag) => ({ tag })),
  };

  const reloadedRoute = readRoute(dbRow, 0, serializedDetails);
  const reloadedMeta = extractRouteProvenance(serializedDetails);
  const briefing = buildRideBriefing(reloadedRoute, { provenance: reloadedMeta });
  const confidence = assessRouteConfidence(reloadedRoute, track, reloadedMeta);

  assert.equal(reloadedRoute.trailVerified, true);
  assert.equal(reloadedRoute.elevationGainFt, 1450);
  assert.equal(reloadedRoute.peakElevationFt, 5600);
  assert.equal(reloadedMeta.verifiedAt, '2026-11-15T12:00:00.000Z');
  assert.equal(reloadedMeta.verificationNote, 'Matched USFS field track');
  assert.equal(reloadedMeta.provenanceSource, 'USFS MVUM');
  assert.equal(reloadedMeta.provenanceUrl, 'https://www.fs.usda.gov/example');
  assert.equal(reloadedMeta.importedFromGpx, true);
  assert.equal(reloadedMeta.importedAt, '2026-11-14T08:30:00.000Z');
  assert.equal(reloadedMeta.originalFilename, 'preserved-loop.gpx');
  assert.deepEqual(reloadedMeta.preservedTrack, track);
  assert.equal(reloadedMeta.elevationProfile?.length, 3);
  assert.deepEqual(reloadedMeta.surfaceBreakdown, { gravel: 70, dirt: 30 });
  assert.equal(reloadedMeta.direction, 'loop');
  assert.equal(reloadedMeta.technicalSections?.[0].label, 'Basalt shelf');
  assert.equal(briefing.coverage.presentCount, 10);
  assert.equal(confidence.tier, 'verified_track');

  // Verify RouteEditor enforces GPX error save guard and preserves verificationNote / heroObjectPosition
  const editor = readFileSync('src/pages/RouteEditor.tsx', 'utf8');
  assert.match(editor, /if \(gpxError\)/);
  assert.match(editor, /file\.size > MAX_GPX_BYTES/);
  assert.match(editor, /\.\.\.provenancePayload\.details/);
  assert.match(editor, /existing\?\.heroObjectPosition \|\| '75% 60%'/);
  assert.match(editor, /Route was not modified\./);
  assert.match(editor, /Dismiss/);
});

test('RM-101: malformed preserved and calculated tracks cannot bridge invalid coordinates', () => {
  const waypoints = [{ lat: 34, lng: -112 }, { lat: 35, lng: -112 }];
  const broken = [waypoints[0], { lat: 34.5, lng: NaN }, waypoints[1]];
  assert.equal(extractRouteProvenance({ preservedTrack: broken }).preservedTrack, null);
  const assessment = assessRouteConfidence({
    surface: 'gravel', tags: ['dirt'], difficulty: 'Backcountry', trailVerified: true,
    waypoints, createdAt: '2026-01-01',
  }, broken, { preservedTrack: broken });
  assert.equal(assessment.tier, 'insufficient_evidence');
  assert.equal(assessment.preservedTrackPointCount, 0);
});

test('a bypass revokes paved and trail verification and flags only the saved track download', () => {
  const road = linePoints(5);
  const original = squareLoop();
  for (const surface of ['paved', 'gravel'] as const) {
    const route = {
      title: 'Test', description: 'Ridge & pass', tags: [], surface, difficulty: 'Moderate' as const,
      trailVerified: true, createdAt: '2025-01-01',
      waypoints: [road[0], { ...road[2], lng: -111.99 }, road[4]],
    };
    const assessment = assessRouteConfidence(route, road, { verifiedAt: '2025-01-02' });
    assert.equal(assessment.tier, 'insufficient_evidence');
    assert.equal(assessment.isExplicitlyVerified, false);
    assert.equal(assessment.verifiedAt, null);
    assert.match(assessment.trackWarning!, /Missed waypoint 2.*9[0-9]{2} m/);
    const saved = parseGpxXml(buildRouteDownload(route, road, null, assessment));
    assert.ok(saved.ok);
    assert.deepEqual(saved.trackPoints, road);
    assert.match(saved.description!, /Saved track mismatch.*Missed waypoint 2/);
    const imported = parseGpxXml(buildRouteDownload(route, road, original, assessment));
    assert.ok(imported.ok);
    assert.deepEqual(imported.trackPoints, original);
    assert.match(imported.description!, /Saved road comparison warning.*does not affect this preserved original GPX import/i);
    assert.match(imported.description!, /Saved track mismatch.*Missed waypoint 2/);
    assert.ok(imported.description!.includes(route.description));
    const importedOneWay = parseGpxXml(
      buildRouteDownload(
        { ...route, direction: 'one_way' as const },
        road,
        original,
        assessment,
        { direction: 'one_way' },
      ),
    );
    assert.ok(importedOneWay.ok);
    assert.deepEqual(importedOneWay.trackPoints, original);
    assert.equal(importedOneWay.description!.split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
    assert.match(importedOneWay.description!, /Saved road comparison warning.*does not affect this preserved original GPX import/i);
    assert.ok(importedOneWay.description!.includes(route.description));
    const fallback = parseGpxXml(buildRouteDownload(route, null, null, assessRouteConfidence(route, null)));
    assert.ok(fallback.ok);
    assert.match(fallback.description!, /Estimate only/);
    assert.deepEqual(fallback.trackPoints, route.waypoints);
  }
});

test('detail actions wait for both track sources and exclude previous navigation results', () => {
  const details = readFileSync('src/pages/RouteDetails.tsx', 'utf8');
  assert.match(details, /trackKey = JSON\.stringify\(\[location.key, route\?\.id, route\?\.title, route\?\.direction, route\?\.updatedAt, route\?\.waypoints\]/);
  assert.match(details, /trackReady = loadedTrack\?\.key === trackKey/);
  assert.match(details, /const provenancePromise = loadRouteProvenanceMeta\(current\.id, \{\s*signal,\s*localFallback: current,\s*throwOnError: true,/);
  assert.match(details, /Promise\.all\(\[\s+loadRouteRoadCache\(current\.id, current\.waypoints, \{ signal \}\)\.catch\(\(\) => null\),\s+provenancePromise,\s+\]\)\.then/);
  assert.match(details, /if \(signal\.aborted \|\| trackReqIdRef\.current !== reqId\) return;/);
  assert.match(details, /if \(!provenanceResult\.ok\) \{\s*setLoadedTrack\(null\);\s*setTrackLoadError\(/);
  assert.match(details, /trackReady \? \(\s+<RideBriefingPanel/);
  assert.match(details, /trackReady \? \(\s+<RideExtras/);
});

test('elevation attribution links only an explicitly listed HTTPS source and never verifies the track', () => {
  const route = {
    distanceKm: 1, durationMinutes: 5, surface: 'paved' as const, difficulty: 'Moderate' as const,
    elevationGainFt: 0, peakElevationFt: 0, waypoints: linePoints(2), tags: [], createdAt: '2025-01-01',
  };
  const url = 'https://example.org/elevation';
  const details = {
    elevationProfile: [{ distanceKm: 0, elevationFt: 300 }, { distanceKm: 1, elevationFt: 400 }],
    elevationSource: '  Terrain survey  ', elevationSourceUrl: url, sources: ['https://example.org/road', url],
  };
  const provenance = extractRouteProvenance(details);
  const profile = buildRideBriefing(route, { provenance }).elevationProfile;
  assert.equal(profile?.elevationSource, 'Terrain survey');
  assert.equal(profile?.elevationSourceUrl, url);
  assert.equal(assessRouteConfidence(route, route.waypoints, provenance).isExplicitlyVerified, false);
  for (const override of [
    { sources: [] }, { elevationSourceUrl: undefined },
    ...['http://example.org', 'javascript:alert(1)', 'https://user@example.org'].map(value =>
      ({ elevationSourceUrl: value, sources: [value] })),
  ]) {
    const fallback = extractRouteProvenance({ ...details, ...override });
    const stats = buildRideBriefing(route, { provenance: fallback }).elevationProfile;
    assert.equal(stats?.elevationSource, 'Terrain survey');
    assert.equal(stats?.elevationSourceUrl, null);
  }
  assert.equal(buildRideBriefing(route, { provenance: { ...provenance, elevationProfile: null } }).elevationProfile, null);
});

test('RM-107: buildRouteDownload adds one-way warning on all paths for route or provenance one_way without duplicates', () => {
  const road = linePoints(5);
  const original = squareLoop();
  const baseRoute = {
    title: 'Cactus Forest Drive',
    description: 'Scenic park loop.',
    tags: ['scenic' as const],
    surface: 'paved' as const,
    difficulty: 'Easy' as const,
    trailVerified: false,
    createdAt: '2026-01-01',
    waypoints: [road[0], road[2], road[4]],
  };
  const countWarning = (text: string) =>
    text.split(ONE_WAY_ROUTE_WARNING).length - 1;

  for (const source of [
    { label: 'route', route: { ...baseRoute, direction: 'one_way' as const }, prov: undefined },
    { label: 'provenance', route: baseRoute, prov: { direction: 'one_way' as const } },
  ]) {
    const savedAssessment = assessRouteConfidence(source.route, road);
    const savedGpx = parseGpxXml(buildRouteDownload(source.route, road, null, savedAssessment, source.prov));
    assert.ok(savedGpx.ok, source.label);
    assert.equal(countWarning(savedGpx.description ?? ''), 1, `${source.label} saved road`);
    assert.deepEqual(savedGpx.trackPoints, road);

    const originalGpx = parseGpxXml(buildRouteDownload(source.route, road, original, savedAssessment, source.prov));
    assert.ok(originalGpx.ok, source.label);
    assert.equal(countWarning(originalGpx.description ?? ''), 1, `${source.label} preserved original`);
    assert.deepEqual(originalGpx.trackPoints, original);

    const fallbackAssessment = assessRouteConfidence(source.route, null);
    const fallbackGpx = parseGpxXml(buildRouteDownload(source.route, null, null, fallbackAssessment, source.prov));
    assert.ok(fallbackGpx.ok, source.label);
    assert.equal(countWarning(fallbackGpx.description ?? ''), 1, `${source.label} fallback`);
    assert.match(fallbackGpx.description ?? '', /Estimate only/);
    assert.deepEqual(fallbackGpx.trackPoints, source.route.waypoints);
  }

  // Duplicate prevention when route description already carries the warning
  const alreadyWarned = {
    ...baseRoute,
    direction: 'one_way' as const,
    description: `${ONE_WAY_ROUTE_WARNING} Scenic park loop.`,
  };
  const dedupedGpx = parseGpxXml(
    buildRouteDownload(alreadyWarned, road, original, assessRouteConfidence(alreadyWarned, road), { direction: 'one_way' }),
  );
  assert.ok(dedupedGpx.ok);
  assert.equal(countWarning(dedupedGpx.description ?? ''), 1);

  // Two-way route omits the warning
  const twoWay = { ...baseRoute, direction: 'out_and_back' as const };
  const twoWayGpx = parseGpxXml(
    buildRouteDownload(twoWay, road, original, assessRouteConfidence(twoWay, road), { direction: 'either' }),
  );
  assert.ok(twoWayGpx.ok);
  assert.equal(countWarning(twoWayGpx.description ?? ''), 0);
});

test('RM-101: preserved GPX divergence revokes verification despite matching waypoints and keeps original GPX', () => {
  // Endpoints and middle shaping waypoint match the calculated road,
  // but preserved GPX takes a different canyon between waypoints.
  const road: LatLng[] = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -112.0 },
    { lat: 34.04, lng: -112.0 },
    { lat: 34.06, lng: -112.0 },
    { lat: 34.08, lng: -112.0 },
  ];
  const preservedGpx: LatLng[] = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -112.03 },
    { lat: 34.04, lng: -112.0 },
    { lat: 34.06, lng: -112.03 },
    { lat: 34.08, lng: -112.0 },
  ];
  const waypoints = [road[0], road[2], road[4]];

  for (const surface of ['paved', 'gravel'] as const) {
    const route = {
      title: 'Canyon Bypass Test',
      description: 'Preserved GPX differs from calculated road.',
      tags: surface === 'gravel' ? ['dirt' as const] : [],
      surface,
      difficulty: 'Moderate' as const,
      trailVerified: true,
      createdAt: '2025-01-01',
      waypoints,
    };
    const assessment = assessRouteConfidence(route, road, {
      verifiedAt: '2025-11-15T12:00:00Z',
      importedFromGpx: true,
      originalFilename: 'canyon.gpx',
      preservedTrack: preservedGpx,
    });
    assert.equal(assessment.tier, 'insufficient_evidence');
    assert.equal(assessment.badgeLabel, 'Track mismatch');
    assert.equal(assessment.isExplicitlyVerified, false);
    assert.equal(assessment.verifiedAt, null);
    assert.equal(assessment.hasImportedGpx, true);
    assert.equal(assessment.preservedTrackPointCount, preservedGpx.length);
    assert.equal(assessment.originalFilename, 'canyon.gpx');
    assert.match(assessment.trackWarning ?? '', /Saved track mismatch\./);
    assert.match(assessment.trackWarning ?? '', /bypass/i);

    const downloaded = parseGpxXml(buildRouteDownload(route, road, preservedGpx, assessment));
    assert.ok(downloaded.ok);
    assert.deepEqual(downloaded.trackPoints, preservedGpx);
    assert.match(downloaded.description ?? '', /Saved road comparison warning.*does not affect this preserved original GPX import/i);
    assert.match(downloaded.description ?? '', /bypass/i);
    assert.ok((downloaded.description ?? '').includes(route.description));
  }
});

test('RM-101: dropped loop leg in road revokes verification despite matching waypoints', () => {
  const fullLoop = squareLoop();
  const truncatedRoad: LatLng[] = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.02, lng: -112.0 },
    { lat: 34.04, lng: -112.0 },
    { lat: 34.0, lng: -112.0 },
  ];
  const waypoints = [fullLoop[0], fullLoop[2], fullLoop[6]];
  const route = {
    title: 'Loop Leg Check',
    description: 'Road omits eastern loop leg.',
    tags: ['dirt' as const],
    surface: 'gravel' as const,
    difficulty: 'Backcountry' as const,
    trailVerified: true,
    createdAt: '2025-01-01',
    waypoints,
  };
  const assessment = assessRouteConfidence(route, truncatedRoad, {
    verifiedAt: '2025-11-15T12:00:00Z',
    importedFromGpx: true,
    preservedTrack: fullLoop,
  });
  assert.equal(assessment.tier, 'insufficient_evidence');
  assert.equal(assessment.badgeLabel, 'Track mismatch');
  assert.equal(assessment.isExplicitlyVerified, false);
  assert.equal(assessment.verifiedAt, null);
  assert.equal(assessment.preservedTrackPointCount, fullLoop.length);
  assert.match(assessment.trackWarning ?? '', /Loop \/ trail bypass detected/i);

  const downloaded = parseGpxXml(buildRouteDownload(route, truncatedRoad, fullLoop, assessment));
  assert.ok(downloaded.ok);
  assert.deepEqual(downloaded.trackPoints, fullLoop);
  assert.match(downloaded.description ?? '', /Saved road comparison warning.*does not affect this preserved original GPX import/i);
  assert.match(downloaded.description ?? '', /Loop \/ trail bypass detected/i);
  assert.ok((downloaded.description ?? '').includes(route.description));
});

test('RM-101: importedFromGpx without preservedTrack never claims verified and explains missing original', () => {
  const road = linePoints(5);
  for (const surface of ['paved', 'gravel'] as const) {
    const route = {
      surface,
      tags: surface === 'gravel' ? ['dirt' as const] : [],
      difficulty: surface === 'gravel' ? ('Backcountry' as const) : ('Moderate' as const),
      trailVerified: true,
      waypoints: [road[0], road[4]],
      createdAt: '2025-01-01T00:00:00Z',
    };
    const withRoad = assessRouteConfidence(route, road, {
      importedFromGpx: true,
      verifiedAt: '2025-11-15T12:00:00Z',
      originalFilename: 'lost.gpx',
      preservedTrack: null,
    });
    assert.notEqual(withRoad.tier, 'verified_track');
    assert.notEqual(withRoad.badgeLabel, 'Verified track');
    assert.equal(withRoad.isExplicitlyVerified, false);
    assert.equal(withRoad.verifiedAt, null);
    assert.equal(withRoad.preservedTrackPointCount, 0);
    assert.match(withRoad.headline, /missing/i);
    assert.match(withRoad.detail, /original imported track is missing/i);

    const withoutRoad = assessRouteConfidence(route, null, {
      importedFromGpx: true,
      verifiedAt: '2025-11-15T12:00:00Z',
      preservedTrack: null,
    });
    assert.equal(withoutRoad.tier, 'insufficient_evidence');
    assert.equal(withoutRoad.isExplicitlyVerified, false);
    assert.match(withoutRoad.headline, /missing/i);
    assert.match(withoutRoad.detail, /original imported track is missing/i);
    assert.doesNotMatch(withoutRoad.detail, /points are preserved/i);
  }
});

test('RM-107: verification requires explicit valid nonfuture date on every surface and guards bad calendar dates', () => {
  const road = linePoints(5);
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const invalidDates = [
    undefined,
    null,
    '',
    'not-a-date',
    '2025-02-29',
    '2025-02-30T12:00:00Z',
    '2025-04-31T00:00:00Z',
    '2025-13-01',
    '2025-00-10',
    '2025-11-15T25:00:00Z',
    '2099-01-01T00:00:00Z',
    futureDate,
  ];

  for (const surface of ['paved', 'mixed', 'gravel'] as const) {
    const route = {
      surface,
      tags: surface === 'gravel' ? ['dirt' as const] : [],
      difficulty: surface === 'gravel' ? ('Backcountry' as const) : ('Moderate' as const),
      trailVerified: true,
      waypoints: [road[0], road[4]],
      createdAt: '2025-01-01T00:00:00Z',
    };
    for (const badVerifiedAt of invalidDates) {
      const assessment = assessRouteConfidence(route, road, { verifiedAt: badVerifiedAt });
      assert.equal(assessment.isExplicitlyVerified, false, `${surface} should reject ${String(badVerifiedAt)}`);
      assert.equal(assessment.tier, 'calculated_route', `${surface} should stay calculated for ${String(badVerifiedAt)}`);
      assert.equal(assessment.verifiedAt, null, `${surface} should clear verifiedAt for ${String(badVerifiedAt)}`);
    }

    const validLeap = assessRouteConfidence(route, road, { verifiedAt: '2024-02-29' });
    assert.equal(validLeap.tier, 'verified_track', `${surface} should accept valid leap date`);
    assert.equal(validLeap.isExplicitlyVerified, true);
    assert.equal(validLeap.verifiedAt, '2024-02-29T00:00:00.000Z');
  }

  // Bad calendar dates are rejected in verifiedAt without breaking other metadata dates
  const parsedProv = extractRouteProvenance({
    verifiedAt: '2025-02-29',
    importedAt: '2025-02-29',
  });
  assert.equal(parsedProv.verifiedAt, null);
  assert.equal(parsedProv.importedAt, normalizeIsoDate('2025-02-29'));

  const nowMs = Date.parse('2026-12-25T12:00:00.000Z');
  assert.equal(normalizeVerificationDate('2026-12-25T12:00:00.000Z', nowMs), '2026-12-25T12:00:00.000Z');
  assert.equal(normalizeVerificationDate('2026-12-25T12:00:00.001Z', nowMs), null);
});

test('detectNavigationDeviations short-circuits identical tracks and matches exact distance with spatial culling', () => {
  const longTrack = linePoints(500, 0.001, 0.0005);
  const copyTrack = longTrack.map((p) => ({ ...p }));
  const sameReport = detectNavigationDeviations(longTrack, copyTrack);
  assert.equal(sameReport.hasDeviation, false);
  assert.equal(sameReport.maxDeviationKm, 0);
  assert.equal(sameReport.distanceDeltaKm, 0);
  assert.deepEqual(sameReport.segments, []);

  // Introduce a single mid-track detour spike and verify exact distance matches brute force
  const spiked = longTrack.map((p, i) => (i === 250 ? { lat: p.lat, lng: p.lng + 0.02 } : { ...p }));
  const spikeReport = detectNavigationDeviations(longTrack, spiked);
  const bruteForceMax = Math.max(
    ...spiked.map((pt) => pointToPolylineDistanceKm(pt, longTrack)),
    ...longTrack.map((pt) => pointToPolylineDistanceKm(pt, spiked)),
  );
  assert.equal(spikeReport.hasDeviation, true);
  assert.equal(spikeReport.maxDeviationKm, Number(bruteForceMax.toFixed(3)));
  assert.equal(spikeReport.segments.length, 1);
  assert.equal(spikeReport.segments[0].startIndex, 250);
  assert.equal(spikeReport.segments[0].endIndex, 250);
});
