import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { readRoute, minutes } from '../src/lib/legacy.ts';
import { loadState, photosFor, saveProfile } from '../src/lib/repository.ts';

const ride = {
  id: '11111111-1111-4111-8111-111111111111', created_by: 'owner', created_at: '2025-02-01',
  title: 'Loop', description: null, start_point: { type: 'Point', coordinates: [-112, 33] },
  end_point: JSON.stringify({ type: 'Point', coordinates: [-113, 34] }), distance: '54.3', duration: '01:20:00',
  route_tags: [{ tag: 'unlisted v1 tag' }], upvotes: 8, downvotes: 1,
};
test('v1 geometry, interval, units, opaque tags and IDs survive import', () => {
  const r = readRoute(ride, 0);
  assert.equal(r.id, ride.id);
  assert.deepEqual(r.waypoints, [{ lat: 33, lng: -112 }, { lat: 34, lng: -113 }]);
  assert.equal(r.distanceKm, 54.3);
  assert.equal(r.durationMinutes, 80);
  assert.equal(minutes('1 day 02:30:00'), 1590);
  assert.deepEqual(r.tags, ['unlisted v1 tag']);
  assert.equal(r.surface, 'unknown');
  assert.throws(() => readRoute({ ...ride, start_point: { coordinates: [33, -112] } }, 0));
});
test('use ordered v2 stops only while v1 endpoints agree', () => {
  const waypoints = [{ lat: 33, lng: -112 }, { lat: 33.5, lng: -112.3 }, { lat: 34, lng: -113 }];
  assert.deepEqual(readRoute(ride, 0, { waypoints }).waypoints, waypoints);
  const moved = { ...ride, end_point: { coordinates: [-110, 35] } };
  assert.deepEqual(readRoute(moved, 0, { waypoints }).waypoints, [waypoints[0], { lat: 35, lng: -110 }]);
});
function mock(authenticated: boolean) {
  const requests: string[] = [];
  const records = {
    routes: [ride], route_stages: [], users: [{ id: 'owner', username: 'Pat' }, { id: 'second', username: 'Sam' }],
    route_ratings: [{ route_id: ride.id, rating: true, rating_type: 'down' }],
    route_bookmarks: [{ route_id: ride.id }], completed_routes: [], route_comments: [], route_reports: [],
    route_photos: [{ id: 'p', photo_blob: 'data:image/jpeg;base64,AA==', order: 1 }, { id: 'q', photo_url: 'https://example.org/image', order: 0 }],
  };
  const client = createClient('https://fixture.invalid', 'public-test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split('/').pop() as keyof typeof records;
        requests.push(table);
        const params = url.searchParams;
        if (init?.method === 'PATCH') {
          assert.equal(params.get('id'), 'eq.owner');
          assert.deepEqual(JSON.parse(String(init.body)), { theme: 'dark', distance_unit: 'mi', location: '33.000000, -112.000000' });
          return Response.json({ id: 'owner' });
        }
        if (url.pathname.includes('/rpc/current_rider_profile')) {
          if (!authenticated) {
            return Response.json({ code: 'PGRST202', message: 'Missing function' }, { status: 404 });
          }
          return Response.json([{
            id: 'owner',
            username: 'Pat',
            created_at: '2025-02-01T00:00:00Z',
            avatar_url: null,
            location: '33.0, -112.0',
            distance_unit: 'km',
            theme: 'light',
          }]);
        }
        if (url.pathname.includes('/rpc/route_activity_timestamps')) {
          return authenticated
            ? Response.json([{ route_id: ride.id, last_activity_at: ride.created_at, last_activity_kind: 'created', has_photos: true }])
            : Response.json({ code: 'PGRST202', message: 'Missing function' }, { status: 404 });
        }
        if (table === 'route_stages' && !authenticated) return Response.json({ code: 'PGRST205', message: 'Missing extension' }, { status: 404 });
        if (['route_ratings', 'route_bookmarks', 'route_reports'].includes(table)) assert.equal(params.get('user_id'), 'eq.owner');
        if (table === 'users' && params.get('id')) {
          assert.equal(params.get('id'), 'eq.owner');
          return Response.json([{ location: '33.0, -112.0', distance_unit: 'km', theme: 'light' }]);
        }
        if (table === 'route_photos') assert.equal(params.get('route_id'), 'eq.' + ride.id);
        const list = records[table];
        const offset = Number(params.get('offset') ?? 0);
        return Response.json(list.slice(offset, offset + 1), { headers: { 'Content-Range': offset + '-' + offset + '/' + list.length } });
      }
    },
  });
  return { client, requests };
}
test('guest with original schema reads rides without account queries or demo seeds', async () => {
  const { client, requests } = mock(false);
  const s = await loadState(client, null);
  assert.equal(s.stageSupport, false);
  assert.equal(s.users.length, 2);
  assert.deepEqual(s.routes.map(r => r.id), [ride.id]);
  assert.ok(!requests.some(t => ['route_bookmarks', 'route_reports', 'route_photos', 'route_ratings', 'current_rider_profile'].includes(t)));
});
test('authenticated Supabase queries respect rider scope, profile settings and v1 photo formats', async () => {
  const { client, requests } = mock(true);
  const s = await loadState(client, { id: 'owner', user_metadata: {} });
  assert.ok(requests.includes('current_rider_profile'));
  assert.equal(s.stageSupport, true);
  assert.deepEqual(s.users[0].homeCoords, { lat: 33, lng: -112 });
  assert.equal(s.users[1].homeCoords, null);
  assert.equal(s.users[0].distanceUnit, 'km');
  assert.equal(s.ratings[0].value, -1);
  assert.equal(s.routes[0].baseUpvotes, 8);
  assert.deepEqual(s.bookmarks.owner, [ride.id]);
  assert.deepEqual((await photosFor(client, ride.id)).map(p => p.id), ['q', 'p']);
  await saveProfile(client, 'owner', { theme: 'dark', distanceUnit: 'mi', homeCoords: { lat: 33, lng: -112 } });
});
