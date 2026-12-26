// RM-004: query only the official trail layer, never a URL supplied by a draft.
import { reviewMvumTrack, reviewMvumRoadLink } from './mvum-track.mjs';

export const MVUM_LAYER = 'https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer/2';

export function mvumQuery(identity) {
  const { id, adminorg, rte_cn } = identity ?? {};
  if (typeof id !== 'string' || !/^[A-Z0-9.-]{1,24}$/.test(id) ||
      typeof adminorg !== 'string' || !/^\d{6}$/.test(adminorg) ||
      typeof rte_cn !== 'string' || !/^\d{1,24}(?:\.\d{1,12})?$/.test(rte_cn)) {
    throw new Error('Invalid Forest Service trail identity');
  }
  const url = new URL(MVUM_LAYER + '/query');
  url.search = new URLSearchParams({
    where: `id='${id}' AND adminorg='${adminorg}' AND rte_cn='${rte_cn}'`,
    outFields: '*', returnGeometry: 'true', outSR: '4326', f: 'json',
  }).toString();
  return url;
}

async function getLayer(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'RocketMotoTrailReview/1.0 (https://rocketmoto.us)' },
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('MVUM HTTP ' + response.status);
  return response.json();
}

export async function fetchMvumRoadLink({ trail, road }, fetchImpl = fetch) {
  const trailUrl = mvumQuery(trail);
  const roadUrl = mvumQuery(road);
  roadUrl.pathname = roadUrl.pathname.replace('/2/query', '/1/query');
  const trailData = await getLayer(trailUrl, fetchImpl);
  const roadData = await getLayer(roadUrl, fetchImpl);
  return {
    ...reviewMvumRoadLink(trailData, roadData, trail, road),
    sources: [trailUrl.href, roadUrl.href],
  };
}

export async function fetchMvumTrack(identity, fetchImpl = fetch) {
  const url = mvumQuery(identity);
  const track = reviewMvumTrack(await getLayer(url, fetchImpl), identity);
  return { ...track, source: url.href };
}

// A designation is distinct from a field inspection or current opening.
// A separate access review must establish staging and any connectors.
export async function compareMvumCandidate(row, fetchImpl = fetch) {
  const track = await fetchMvumTrack(row.mvum, fetchImpl);
  if (row.roadCache?.polyline !== track.polyline || row.distanceKm !== track.distanceKm) {
    throw new Error('Trail differs from Forest Service geometry or distance');
  }
  if (!row.sources?.includes(track.source)) throw new Error('Missing exact Forest Service source');
  const matches = (p, q) => p?.lat === q.lat && p?.lng === q.lng;
  if (!matches(row.start, track.points[0]) || !matches(row.end, track.points.at(-1))) {
    throw new Error('Trail endpoints differ from official vertices');
  }
  return {
    ok: true, source: track.source, distanceKm: track.distanceKm,
    endpointGapM: track.endpointGapM, maxGapM: track.maxGapM,
    pointCount: track.points.length, polyline: track.polyline,
  };
}

export async function reviewTrails(identities, fetchImpl = fetch) {
  if (!Array.isArray(identities) || !identities.length) throw new Error('Expected trail identities');
  const urls = identities.map(identity => mvumQuery(identity).href);
  if (new Set(urls).size !== urls.length) throw new Error('Duplicate trail identity');
  const reports = [];
  for (const identity of identities) {
    if (reports.length) await new Promise(resolve => setTimeout(resolve, 1500));
    const { points, ...track } = await fetchMvumTrack(identity, fetchImpl);
    reports.push({
      status: 'needs_review', mvum: identity, ...track,
      start: points[0], end: points.at(-1), pointCount: points.length,
    });
  }
  return reports;
}

if (import.meta.main) {
  const { readFile } = await import('node:fs/promises');
  const [, , flag, input] = process.argv;
  if (!['--live', '--road-link'].includes(flag) || !input || process.argv.length !== 4) {
    throw new Error('Usage: node scripts/catalog-mvum.mjs --live identities.json | --road-link pair.json');
  }
  const data = JSON.parse(await readFile(input, 'utf8'));
  const reports = flag === '--road-link' ? await fetchMvumRoadLink(data) : await reviewTrails(data);
  console.log(JSON.stringify(reports, null, 2));
}
