import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessRouteConfidence,
  buildRouteDownload,
  type RouteProvenanceMeta,
} from '../src/lib/routeConfidence.ts';
import { buildOfflineRoutePackage } from '../src/lib/offlinePacks.ts';
import { ONE_WAY_ROUTE_WARNING } from '../src/lib/trailFidelity.ts';
import type { LatLng, RouteItem } from '../src/types.ts';

const CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function extractMetadataDesc(gpx: string): string {
  const match = gpx.match(/<metadata>[\s\S]*?<desc>([\s\S]*?)<\/desc>[\s\S]*?<\/metadata>/);
  assert.ok(match, 'expected GPX metadata <desc> element');
  return match[1];
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractPoints(gpx: string, tag: 'trkpt' | 'wpt'): Array<{ lat: string; lon: string }> {
  const re = new RegExp(`<${tag}\\s+lat="([^"]+)"\\s+lon="([^"]+)"`, 'g');
  const points: Array<{ lat: string; lon: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(gpx)) !== null) {
    points.push({ lat: match[1], lon: match[2] });
  }
  return points;
}

function expectedCoords(points: LatLng[]): Array<{ lat: string; lon: string }> {
  return points.map((pt) => ({ lat: pt.lat.toFixed(6), lon: pt.lng.toFixed(6) }));
}

function makeRoute(overrides: Partial<RouteItem> = {}): RouteItem {
  const waypoints: LatLng[] = overrides.waypoints ?? [
    { lat: 52.16742, lng: 5.90466 },
    { lat: 52.245951, lng: 5.751929 },
    { lat: 52.36498, lng: 5.7846 },
  ];
  return {
    id: 'test-tech-route',
    stageNumber: '01',
    title: 'Technical Warning Test Route',
    shortTitle: 'Tech Test Route',
    subtitle: 'Regression fixture',
    region: 'Test Region',
    description: 'Scenic paved approach with posted lane rules.',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 300,
    peakElevationFt: 800,
    distanceKm: 25,
    durationMinutes: 30,
    waypoints,
    startPoint: waypoints[0],
    endPoint: waypoints[waypoints.length - 1],
    heroImage: '/placeholder.webp',
    heroObjectPosition: '50% 50%',
    tags: ['street', 'scenic'],
    createdBy: 'public-author',
    createdAt: '2026-12-25T00:00:00Z',
    updatedAt: '2026-12-25T00:00:00Z',
    baseUpvotes: 1,
    baseDownvotes: 0,
    ...overrides,
  };
}

const VELUWE_WAYPOINTS: LatLng[] = [
  { lat: 52.16742, lng: 5.90466 },
  { lat: 52.199538, lng: 5.701231 },
  { lat: 52.36498, lng: 5.7846 },
];

const VELUWE_ROAD: LatLng[] = [
  { lat: 52.16742, lng: 5.90466 },
  { lat: 52.18512, lng: 5.80123 },
  { lat: 52.199538, lng: 5.701231 },
  { lat: 52.28104, lng: 5.75211 },
  { lat: 52.36498, lng: 5.7846 },
];

const VELUWE_PRESERVED: LatLng[] = [
  { lat: 52.16742, lng: 5.90466 },
  { lat: 52.21001, lng: 5.72002 },
  { lat: 52.30003, lng: 5.77004 },
  { lat: 52.36498, lng: 5.7846 },
];

const VELUWE_TECH_URL = 'https://api.pdok.nl/rws/nationaal-wegenbestand-wegen/ogc/v1/collections/wegvakken';
const VELUWE_PROVENANCE: RouteProvenanceMeta = {
  sources: [
    'https://www.gelderland.nl/wegwerkzaamheden/n310',
    VELUWE_TECH_URL,
  ],
  technicalSourceUrl: VELUWE_TECH_URL,
  technicalSections: [
    {
      id: 'elspeet-nunspeterweg',
      label: 'One-way section in Elspeet',
      description:
        'The saved track follows Nunspeterweg north from Stakenbergweg. Southbound traffic takes a different path through Elspeet. Follow posted signs and avoid tracing the reversed GPX through this section.',
    },
  ],
};

const D559_WAYPOINTS: LatLng[] = [
  { lat: 43.414728, lng: 6.804668 },
  { lat: 43.441204, lng: 6.898635 },
  { lat: 43.475254, lng: 6.92938 },
];

const D559_ROAD: LatLng[] = [
  { lat: 43.414728, lng: 6.804668 },
  { lat: 43.42811, lng: 6.86122 },
  { lat: 43.441204, lng: 6.898635 },
  { lat: 43.461448, lng: 6.921457 },
  { lat: 43.475254, lng: 6.92938 },
];

const D559_TECH_URL = 'https://www.data.gouv.fr/datasets/bd-topo-r';
const D559_PROVENANCE: RouteProvenanceMeta = {
  sources: [
    'https://var.fr/info-routes',
    D559_TECH_URL,
  ],
  technicalSourceUrl: D559_TECH_URL,
  technicalSections: [
    {
      id: 'agay-boulevard-de-la-plage-divided-carriageways',
      label: 'Agay divided carriageways',
      description:
        'Boulevard de la Plage splits into divided carriageways through Agay. Follow posted lane directions and do not follow a reversed GPX track onto the opposing carriageway.',
    },
  ],
};

test('RM-107/301: buildRouteDownload includes Dutch Veluwe technical warning and preserves saved road points', () => {
  const route = makeRoute({
    id: 'veluwe-draft',
    title: 'Veluwe via Otterlo and Elspeet',
    waypoints: VELUWE_WAYPOINTS,
  });
  const assessment = assessRouteConfidence(route, VELUWE_ROAD, VELUWE_PROVENANCE);
  const gpx = buildRouteDownload(route, VELUWE_ROAD, null, assessment, VELUWE_PROVENANCE);
  const desc = decodeXml(extractMetadataDesc(gpx));

  assert.ok(desc.includes('One-way section in Elspeet'));
  assert.ok(desc.includes('Nunspeterweg north from Stakenbergweg'));
  assert.ok(desc.includes('api.pdok.nl'));
  assert.ok(desc.includes(route.description));
  assert.deepEqual(extractPoints(gpx, 'trkpt'), expectedCoords(VELUWE_ROAD));
  assert.deepEqual(extractPoints(gpx, 'wpt'), expectedCoords(VELUWE_WAYPOINTS));
});

test('RM-107/301: Dutch Veluwe preserved and fallback GPX exports retain technical warnings without changing points', () => {
  const route = makeRoute({
    id: 'veluwe-draft',
    title: 'Veluwe via Otterlo and Elspeet',
    waypoints: VELUWE_WAYPOINTS,
  });

  // buildRouteDownload — preserved original track
  const preservedAssessment = assessRouteConfidence(route, VELUWE_ROAD, {
    ...VELUWE_PROVENANCE,
    preservedTrack: VELUWE_PRESERVED,
  });
  const preservedGpx = buildRouteDownload(
    route,
    VELUWE_ROAD,
    VELUWE_PRESERVED,
    preservedAssessment,
    VELUWE_PROVENANCE,
  );
  const preservedDesc = decodeXml(extractMetadataDesc(preservedGpx));
  assert.ok(preservedDesc.includes('One-way section in Elspeet'));
  assert.ok(preservedDesc.includes('Nunspeterweg north from Stakenbergweg'));
  assert.ok(preservedDesc.includes('api.pdok.nl'));
  assert.deepEqual(extractPoints(preservedGpx, 'trkpt'), expectedCoords(VELUWE_PRESERVED));
  assert.deepEqual(extractPoints(preservedGpx, 'wpt'), expectedCoords(VELUWE_WAYPOINTS));

  // buildRouteDownload — fallback waypoints with no road or original track
  const fallbackAssessment = assessRouteConfidence(route, null, VELUWE_PROVENANCE);
  const fallbackGpx = buildRouteDownload(route, null, null, fallbackAssessment, VELUWE_PROVENANCE);
  const fallbackDesc = decodeXml(extractMetadataDesc(fallbackGpx));
  assert.ok(fallbackDesc.includes('One-way section in Elspeet'));
  assert.ok(fallbackDesc.includes('api.pdok.nl'));
  assert.match(fallbackDesc, /estimate/i);
  assert.deepEqual(extractPoints(fallbackGpx, 'trkpt'), expectedCoords(VELUWE_WAYPOINTS));
  assert.deepEqual(extractPoints(fallbackGpx, 'wpt'), expectedCoords(VELUWE_WAYPOINTS));

  // buildOfflineRoutePackage — saved_road, preserved_gpx, waypoints_fallback
  const offlineSaved = buildOfflineRoutePackage({
    route,
    provenance: VELUWE_PROVENANCE,
    trackPoints: VELUWE_ROAD,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  const offlineSavedDesc = decodeXml(extractMetadataDesc(offlineSaved.gpxXml));
  assert.ok(offlineSavedDesc.includes('One-way section in Elspeet'));
  assert.ok(offlineSavedDesc.includes('api.pdok.nl'));
  assert.deepEqual(extractPoints(offlineSaved.gpxXml, 'trkpt'), expectedCoords(VELUWE_ROAD));

  const offlinePreserved = buildOfflineRoutePackage({
    route,
    provenance: VELUWE_PROVENANCE,
    trackPoints: VELUWE_PRESERVED,
    trackSource: 'preserved_gpx',
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  const offlinePreservedDesc = decodeXml(extractMetadataDesc(offlinePreserved.gpxXml));
  assert.ok(offlinePreservedDesc.includes('One-way section in Elspeet'));
  assert.ok(offlinePreservedDesc.includes('api.pdok.nl'));
  assert.deepEqual(extractPoints(offlinePreserved.gpxXml, 'trkpt'), expectedCoords(VELUWE_PRESERVED));

  const offlineFallback = buildOfflineRoutePackage({
    route,
    provenance: VELUWE_PROVENANCE,
    trackPoints: null,
    trackSource: 'waypoints_fallback',
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  const offlineFallbackDesc = decodeXml(extractMetadataDesc(offlineFallback.gpxXml));
  assert.ok(offlineFallbackDesc.includes('One-way section in Elspeet'));
  assert.ok(offlineFallbackDesc.includes('api.pdok.nl'));
  assert.match(offlineFallbackDesc, /estimate/i);
  assert.deepEqual(extractPoints(offlineFallback.gpxXml, 'trkpt'), expectedCoords(VELUWE_WAYPOINTS));
});

test('RM-107/301: French D559 draft carries technical warning in direct and offline GPX exports', () => {
  const route = makeRoute({
    id: 'fr-d559-draft',
    title: 'Corniche d’Or de l’Estérel',
    waypoints: D559_WAYPOINTS,
  });
  const assessment = assessRouteConfidence(route, D559_ROAD, D559_PROVENANCE);
  const directGpx = buildRouteDownload(route, D559_ROAD, null, assessment, D559_PROVENANCE);
  const directDesc = decodeXml(extractMetadataDesc(directGpx));

  assert.ok(directDesc.includes('Agay divided carriageways'));
  assert.ok(directDesc.includes('divided carriageways through Agay'));
  assert.ok(directDesc.includes('www.data.gouv.fr'));
  assert.deepEqual(extractPoints(directGpx, 'trkpt'), expectedCoords(D559_ROAD));

  const offlinePack = buildOfflineRoutePackage({
    route,
    provenance: D559_PROVENANCE,
    trackPoints: D559_ROAD,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  const offlineDesc = decodeXml(extractMetadataDesc(offlinePack.gpxXml));
  assert.ok(offlineDesc.includes('Agay divided carriageways'));
  assert.ok(offlineDesc.includes('divided carriageways through Agay'));
  assert.ok(offlineDesc.includes('www.data.gouv.fr'));
  assert.deepEqual(extractPoints(offlinePack.gpxXml, 'trkpt'), expectedCoords(D559_ROAD));
});

test('RM-107/301: milepost and safe listed hostname included without leaking query strings, fragments, credentials or unlisted hosts', () => {
  const route = makeRoute({ id: 'host-safety-route', waypoints: VELUWE_WAYPOINTS });
  const assessment = assessRouteConfidence(route, VELUWE_ROAD, {});

  const listedWithQuery = 'https://roads.example.org/advisories/section?token=secret123&apiKey=xyz#internal';
  const queryProv: RouteProvenanceMeta = {
    sources: [listedWithQuery],
    technicalSourceUrl: listedWithQuery,
    technicalSections: [
      {
        id: 'mp-check',
        label: 'Narrow canyon bridge',
        milepost: 'MP 12.4-14.8',
        description: 'Single-lane bridge on blind bend.',
      },
    ],
  };

  for (const gpx of [
    buildRouteDownload(route, VELUWE_ROAD, null, assessment, queryProv),
    buildOfflineRoutePackage({
      route,
      provenance: queryProv,
      trackPoints: VELUWE_ROAD,
      trackSource: 'saved_road',
      downloadedAt: '2026-12-25T10:00:00Z',
    }).gpxXml,
  ]) {
    const desc = decodeXml(extractMetadataDesc(gpx));
    assert.ok(desc.includes('Narrow canyon bridge'));
    assert.ok(desc.includes('MP 12.4-14.8'));
    assert.ok(desc.includes('Single-lane bridge on blind bend.'));
    assert.ok(desc.includes('roads.example.org'));
    assert.equal(desc.includes('token='), false);
    assert.equal(desc.includes('secret123'), false);
    assert.equal(desc.includes('apiKey='), false);
    assert.equal(desc.includes('#internal'), false);
  }

  const credUrl = 'https://rider:supersecret@cred.example.org/private?key=abc';
  const credProv: RouteProvenanceMeta = {
    sources: [credUrl],
    technicalSourceUrl: credUrl,
    technicalSections: [
      { id: 'cred-sec', label: 'Rockfall zone', description: 'Watch for loose stone.' },
    ],
  };
  for (const gpx of [
    buildRouteDownload(route, VELUWE_ROAD, null, assessment, credProv),
    buildOfflineRoutePackage({
      route,
      provenance: credProv,
      trackPoints: VELUWE_ROAD,
      trackSource: 'saved_road',
      downloadedAt: '2026-12-25T10:00:00Z',
    }).gpxXml,
  ]) {
    const desc = decodeXml(extractMetadataDesc(gpx));
    assert.ok(desc.includes('Rockfall zone'));
    assert.equal(desc.includes('supersecret'), false);
    assert.equal(desc.includes('rider:'), false);
    assert.equal(desc.includes('cred.example.org'), false);
    assert.equal(desc.includes('key=abc'), false);
  }

  const unlistedProv: RouteProvenanceMeta = {
    sources: ['https://allowed.example.org/other'],
    technicalSourceUrl: 'https://unlisted.example.org/tech',
    technicalSections: [
      { id: 'unlisted-sec', label: 'Gravel transition', description: 'Pavement ends sharply.' },
    ],
  };
  for (const gpx of [
    buildRouteDownload(route, VELUWE_ROAD, null, assessment, unlistedProv),
    buildOfflineRoutePackage({
      route,
      provenance: unlistedProv,
      trackPoints: VELUWE_ROAD,
      trackSource: 'saved_road',
      downloadedAt: '2026-12-25T10:00:00Z',
    }).gpxXml,
  ]) {
    const desc = decodeXml(extractMetadataDesc(gpx));
    assert.ok(desc.includes('Gravel transition'));
    assert.equal(desc.includes('unlisted.example.org'), false);
  }

  const httpUrl = 'http://insecure.example.org/tech';
  const httpProv: RouteProvenanceMeta = {
    sources: [httpUrl],
    technicalSourceUrl: httpUrl,
    technicalSections: [
      { id: 'http-sec', label: 'Loose shoulder', description: 'Soft edge near culvert.' },
    ],
  };
  for (const gpx of [
    buildRouteDownload(route, VELUWE_ROAD, null, assessment, httpProv),
    buildOfflineRoutePackage({
      route,
      provenance: httpProv,
      trackPoints: VELUWE_ROAD,
      trackSource: 'saved_road',
      downloadedAt: '2026-12-25T10:00:00Z',
    }).gpxXml,
  ]) {
    const desc = decodeXml(extractMetadataDesc(gpx));
    assert.ok(desc.includes('Loose shoulder'));
    assert.equal(desc.includes('insecure.example.org'), false);
  }
});

test('RM-107/301: technical warnings escape XML, strip control characters, and omit inline URLs and private metadata', () => {
  const route = makeRoute({ id: 'escape-private-route', waypoints: VELUWE_WAYPOINTS });
  const assessment = assessRouteConfidence(route, VELUWE_ROAD, {});

  const prov = {
    sources: ['https://safe.example.net/roads'],
    technicalSourceUrl: 'https://safe.example.net/roads',
    verificationNote: 'PRIVATE_VERIFICATION_NOTE_XYZ',
    originalFilename: 'private-rider-track.gpx',
    privateNote: 'PRIVATE_RIDER_NOTE_123',
    riderEmail: 'rider@private.example',
    technicalSections: [
      {
        id: 'sec-escape',
        label: 'Hairpin <script>&"bad"\'\u0000\u0007\u001b\u007f',
        milepost: 'MP <1> & "2"\u0008',
        description: 'Steep drop & loose "gravel" see https://leak.example.com/a?secret=nope\u000b\u000c\u001f ahead.',
        privateNote: 'SECTION_PRIVATE_SECRET',
        password: 'SECTION_PASSWORD_SECRET',
      },
    ],
  } as unknown as RouteProvenanceMeta;

  for (const gpx of [
    buildRouteDownload(route, VELUWE_ROAD, null, assessment, prov),
    buildOfflineRoutePackage({
      route,
      provenance: prov,
      trackPoints: VELUWE_ROAD,
      trackSource: 'saved_road',
      downloadedAt: '2026-12-25T10:00:00Z',
    }).gpxXml,
  ]) {
    const rawDesc = extractMetadataDesc(gpx);
    assert.equal(rawDesc.includes('<script>'), false);
    assert.equal(rawDesc.includes('<1>'), false);
    assert.ok(rawDesc.includes('&lt;script&gt;'));
    assert.ok(rawDesc.includes('&amp;'));
    assert.equal(CONTROL_CHAR_RE.test(rawDesc), false);
    assert.equal(gpx.includes('secret=nope'), false);
    assert.equal(gpx.includes('leak.example.com'), false);
    assert.equal(gpx.includes('PRIVATE_VERIFICATION_NOTE_XYZ'), false);
    assert.equal(gpx.includes('private-rider-track.gpx'), false);
    assert.equal(gpx.includes('PRIVATE_RIDER_NOTE_123'), false);
    assert.equal(gpx.includes('rider@private.example'), false);
    assert.equal(gpx.includes('SECTION_PRIVATE_SECRET'), false);
    assert.equal(gpx.includes('SECTION_PASSWORD_SECRET'), false);

    const decoded = decodeXml(rawDesc);
    assert.ok(decoded.includes('Hairpin'));
    assert.ok(decoded.includes('Steep drop'));
    assert.ok(decoded.includes('safe.example.net'));
  }
});

test('RM-107/301: one-way and estimate warnings remain present alongside technical warnings', () => {
  const trailRoute = makeRoute({
    id: 'one-way-trail-tech',
    title: 'One-way gravel spur',
    surface: 'gravel',
    tags: ['gravel', 'dirt'],
    difficulty: 'Technical',
    direction: 'one_way',
    waypoints: VELUWE_WAYPOINTS,
  });

  const prov: RouteProvenanceMeta = {
    direction: 'one_way',
    sources: [VELUWE_TECH_URL],
    technicalSourceUrl: VELUWE_TECH_URL,
    technicalSections: [
      {
        id: 'one-way-bend',
        label: 'Blind switchback',
        milepost: 'MP 3.2',
        description: 'Steep one-way climb with loose cobbles.',
      },
    ],
  };

  // Direct download (saved road, unverified trail)
  const directAssessment = assessRouteConfidence(trailRoute, VELUWE_ROAD, prov);
  const directGpx = buildRouteDownload(trailRoute, VELUWE_ROAD, null, directAssessment, prov);
  const directDesc = decodeXml(extractMetadataDesc(directGpx));
  assert.ok(directDesc.includes(ONE_WAY_ROUTE_WARNING));
  assert.match(directDesc, /estimate/i);
  assert.ok(directDesc.includes('Blind switchback'));
  assert.ok(directDesc.includes('MP 3.2'));
  assert.ok(directDesc.includes('api.pdok.nl'));
  assert.deepEqual(extractPoints(directGpx, 'trkpt'), expectedCoords(VELUWE_ROAD));

  // Direct download (preserved track with saved-road mismatch warning)
  const mismatchAssessment = {
    ...directAssessment,
    trackWarning: 'Saved track mismatch. Missed waypoint 2.',
  };
  const preservedGpx = buildRouteDownload(
    trailRoute,
    VELUWE_ROAD,
    VELUWE_PRESERVED,
    mismatchAssessment,
    prov,
  );
  const preservedDesc = decodeXml(extractMetadataDesc(preservedGpx));
  assert.ok(preservedDesc.includes(ONE_WAY_ROUTE_WARNING));
  assert.ok(preservedDesc.includes('Saved track mismatch.'));
  assert.ok(preservedDesc.includes('Blind switchback'));
  assert.deepEqual(extractPoints(preservedGpx, 'trkpt'), expectedCoords(VELUWE_PRESERVED));

  // Offline package (fallback waypoints, one-way trail)
  const offlineFallback = buildOfflineRoutePackage({
    route: trailRoute,
    provenance: prov,
    trackPoints: null,
    trackSource: 'waypoints_fallback',
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  const offlineDesc = decodeXml(extractMetadataDesc(offlineFallback.gpxXml));
  assert.ok(offlineDesc.includes(ONE_WAY_ROUTE_WARNING));
  assert.match(offlineDesc, /estimate/i);
  assert.ok(offlineDesc.includes('Blind switchback'));
  assert.ok(offlineDesc.includes('MP 3.2'));
  assert.ok(offlineDesc.includes('api.pdok.nl'));
  assert.deepEqual(extractPoints(offlineFallback.gpxXml, 'trkpt'), expectedCoords(VELUWE_WAYPOINTS));
});
