import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildOfflineRoutePackage } from '../src/lib/offlinePacks.ts';
import type { RouteItem } from '../src/types.ts';

const script = readFileSync('public/offline.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1];
class Element {
  children: Element[] = [];
  textContent = '';
  className = '';
  style = {};
  addEventListener() {}
  setAttribute() {}
  appendChild(child: Element) { this.children.push(child); }
  text(): string { return [this.textContent, ...this.children.map(child => child.text())].join(' '); }
}

function renderCard(conditions: unknown[], conditionsStatus = 'loaded') {
  const storage = new Map([
    ['rocketmoto-offline-packs-index-v1', JSON.stringify([{ routeId: 'rim' }])],
    ['rocketmoto-offline-pack-v1:rim', JSON.stringify({
      routeId: 'rim', schemaVersion: 1, conditions, conditionsStatus,
      trackPoints: [{ lat: 35, lng: -112 }, { lat: 35.1, lng: -112 }],
    })],
  ]);
  const list = new Element();
  runInNewContext(script, {
    window: { localStorage: { getItem: (key: string) => storage.get(key) } },
    document: {
      getElementById: (id: string) => id === 'offline-packs-container' ? list : new Element(),
      createElement: () => new Element(), createElementNS: () => new Element(),
    },
  });
  assert.equal(list.children.length, 1, list.textContent);
  return list.children[0];
}

const guidance = {
  id: 'guidance-rim', source: 'route_note', reportedAt: '2026-12-25T04:29:49Z',
  details: 'North Rim closed to vehicles for winter.',
};
const generic = { ...guidance, id: 'note-rim', details: 'Scenic route.' };
const expired = { ...generic, source: 'official', id: 'report', expiresAt: '2000-01-01T00:00:00Z' };

test('RM-301: saved cards show dated guidance independently of public notices and warning badges', () => {
  for (const [status, badge, extra] of [
    ['unavailable', 'Conditions unavailable', []],
    ['loading', 'Conditions incomplete', []],
    ['loaded', 'Conditions expired', [expired]],
    ['loaded', 'Saved public conditions', []],
    ['not_provided', 'Conditions status unknown', []],
  ] as const) {
    const card = renderCard([generic, guidance, ...extra], status);
    assert.ok(card.text().includes(badge));
    assert.match(card.text(), /Road guidance reviewed 2026-12-25 \(UTC\). North Rim closed/);
    assert.equal(card.text().split(guidance.details).length, 2);
  }
});

test('RM-301: guidance first appears once and malformed or mismatched items cannot impersonate reviewed guidance', () => {
  const dated = { ...guidance, details: 'Reviewed December 25, 2026 (UTC). ' + guidance.details };
  const card = renderCard([dated, dated]);
  assert.equal(card.text().split(guidance.details).length, 2);
  assert.equal(card.text().match(/reviewed/gi)?.length, 1);
  for (const override of [{ source: 'official' }, { source: undefined }, { source: 'other' },
    { id: 'guidance-other' }, { id: ['guidance-rim'] }, { reportedAt: 'bad' }]) {
    assert.doesNotMatch(renderCard([generic, { ...guidance, ...override }]).text(), /North Rim closed/);
  }
});

test('RM-003/301: only resolved tracks lead offline notes and GPX with one return notice in either direction', () => {
  const spur = Array.from({ length: 8 }, (_, i) => ({ lat: 35 + i * 0.002, lng: -112 }));
  const track = [
    { lat: 35, lng: -112.004 }, ...spur, ...spur.slice(0, -1).reverse(), { lat: 35, lng: -111.996 },
  ];
  for (const trackPoints of [track, [...track].reverse()]) {
    const route: RouteItem = {
      id: 'spur', stageNumber: '01', title: 'Spur', shortTitle: 'Spur', subtitle: '', region: 'Arizona',
      description: 'Scenic ride.', roadNotes: 'Watch for gravel.', surface: 'paved', difficulty: 'Technical',
      elevationGainFt: 100, peakElevationFt: 5000, distanceKm: 3.8, durationMinutes: 10,
      waypoints: trackPoints, startPoint: trackPoints[0], endPoint: trackPoints[trackPoints.length - 1],
      heroImage: '', heroObjectPosition: '', tags: [], createdBy: 'public-author',
      createdAt: '2026-01-01T00:00:00Z', baseUpvotes: 0, baseDownvotes: 0,
    };
    for (const trackSource of ['saved_road', 'preserved_gpx'] as const) {
      const pack = buildOfflineRoutePackage({ route, trackPoints, trackSource });
      assert.equal(pack.trackSource, trackSource);
      assert.match(pack.roadNotes, /^This track doubles back/);
      assert.ok(pack.roadNotes.endsWith(route.roadNotes));
      assert.match(pack.gpxXml, /<desc>This track doubles back/);
      assert.ok(pack.gpxXml.includes(route.description));
      const repeated = buildOfflineRoutePackage({
        route: { ...route, roadNotes: pack.roadNotes, description: pack.roadNotes },
        trackPoints, trackSource,
      });
      assert.equal(repeated.roadNotes, pack.roadNotes);
      assert.equal(repeated.gpxXml.match(/This track doubles back/g)?.length, 1);
    }
    const fallback = buildOfflineRoutePackage({ route, trackPoints, trackSource: 'waypoints_fallback' });
    assert.equal(fallback.roadNotes, route.roadNotes);
    assert.doesNotMatch(fallback.gpxXml, /This track doubles back/);
  }
});
