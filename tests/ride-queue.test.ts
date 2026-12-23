import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  addToQueue,
  clearQueueItemNote,
  loadRiderRideQueue,
  moveQueueItem,
  normalizeQueueItems,
  removeFromQueue,
  saveRiderRideQueueCas,
  updateQueueItemNote,
  type RideQueueClientRow,
  type RideQueueDbClient,
  type RideQueueItem,
} from '../src/lib/rideQueue.ts';

test('rider_ride_queue migration enforces one row per user, cascade, owner-only RLS, and revokes anon/public', () => {
  const sql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261223000100_rider_ride_queue.sql'),
    'utf8',
  );
  assert.ok(sql.includes('create table if not exists public.rider_ride_queue'));
  assert.ok(sql.includes('user_id uuid primary key references auth.users(id) on delete cascade'));
  assert.ok(sql.includes("items jsonb not null default '[]'::jsonb"));
  assert.ok(sql.includes("jsonb_typeof(items) = 'array'"));
  assert.ok(sql.includes('revision integer not null default 0 check (revision >= 0)'));
  assert.ok(sql.includes('alter table public.rider_ride_queue enable row level security'));
  assert.ok(sql.includes('revoke all on table public.rider_ride_queue from public, anon, authenticated'));
  assert.ok(sql.includes('grant select, insert, update on table public.rider_ride_queue to authenticated'));
  assert.equal(/grant[^;]*delete/i.test(sql), false);
  assert.ok(sql.includes('for select'));
  assert.ok(sql.includes('for insert'));
  assert.ok(sql.includes('for update'));
  assert.ok(sql.includes('auth.uid() = user_id'));
  assert.equal(/to\s+(anon|public)\b/i.test(sql), false);
});

test('queue helpers avoid duplicates, reorder up/down/top, manage notes, and remove cleanly', () => {
  const normalized = normalizeQueueItems([
    { routeId: 'r1', note: 'First' },
    { routeId: 'r1', note: 'Duplicate ignored' },
    { routeId: ' ', note: 'Empty id ignored' },
    { routeId: 'r2', note: 123 },
    null,
    { routeId: 'r3', note: 'Third' },
  ]);
  assert.deepEqual(normalized, [
    { routeId: 'r1', note: 'First' },
    { routeId: 'r2', note: '' },
    { routeId: 'r3', note: 'Third' },
  ]);

  const dup = addToQueue(normalized, 'r2');
  assert.equal(dup.added, false);
  assert.deepEqual(dup.items, normalized);

  const added = addToQueue(normalized, 'r4');
  assert.equal(added.added, true);
  assert.equal(added.items.length, 4);

  const movedTop = moveQueueItem(added.items, 'r3', 'top');
  assert.deepEqual(movedTop.map((i) => i.routeId), ['r3', 'r1', 'r2', 'r4']);

  const movedDown = moveQueueItem(movedTop, 'r3', 'down');
  assert.deepEqual(movedDown.map((i) => i.routeId), ['r1', 'r3', 'r2', 'r4']);

  const movedUp = moveQueueItem(movedDown, 'r2', 'up');
  assert.deepEqual(movedUp.map((i) => i.routeId), ['r1', 'r2', 'r3', 'r4']);

  // Boundary no-ops return same reference
  assert.equal(moveQueueItem(movedUp, 'r1', 'up'), movedUp);
  assert.equal(moveQueueItem(movedUp, 'r1', 'top'), movedUp);
  assert.equal(moveQueueItem(movedUp, 'r4', 'down'), movedUp);

  const noted = updateQueueItemNote(movedUp, 'r2', '  Meet at 7am  ');
  assert.equal(noted.find((i) => i.routeId === 'r2')?.note, 'Meet at 7am');

  const cleared = clearQueueItemNote(noted, 'r2');
  assert.equal(cleared.find((i) => i.routeId === 'r2')?.note, '');

  const removed = removeFromQueue(cleared, 'r3');
  assert.deepEqual(removed.map((i) => i.routeId), ['r1', 'r2', 'r4']);
});

test('CAS save handles initial insert, concurrent update conflict, insert race, and errors', async () => {
  let row: RideQueueClientRow | null = null;
  let forceInsertRace = false;
  let forceError = false;

  const client: RideQueueDbClient = {
    async loadRow() {
      if (forceError) return { data: null, error: { message: 'network down' } };
      return { data: row, error: null };
    },
    async insertRow(_userId, items: RideQueueItem[], revision: number) {
      if (forceInsertRace) {
        row = { items: [{ routeId: 'other-tab', note: '' }], revision: 1, updated_at: '2026-12-23T00:00:00Z' };
        return { data: null, error: { message: 'duplicate key', code: '23505' } };
      }
      row = { items, revision, updated_at: '2026-12-23T00:00:01Z' };
      return { data: row, error: null };
    },
    async updateRowCas(_userId, items: RideQueueItem[], expectedRevision: number, nextRevision: number) {
      if (forceError) return { data: null, error: { message: 'write failed' } };
      if (!row || row.revision !== expectedRevision) {
        return { data: null, error: null };
      }
      row = { items, revision: nextRevision, updated_at: '2026-12-23T00:00:02Z' };
      return { data: row, error: null };
    },
  };

  // Initial insert race returns conflict + latest server row
  forceInsertRace = true;
  const raceRes = await saveRiderRideQueueCas(client, 'u1', [{ routeId: 'r1', note: '' }], 0);
  assert.equal(raceRes.ok, false);
  if (!raceRes.ok && raceRes.conflict) {
    assert.equal(raceRes.latest.revision, 1);
    assert.deepEqual(raceRes.latest.items, [{ routeId: 'other-tab', note: '' }]);
  }

  // Fresh insert works when no row exists
  forceInsertRace = false;
  row = null;
  const created = await saveRiderRideQueueCas(client, 'u1', [{ routeId: 'r1', note: 'hi' }], 0);
  assert.equal(created.ok, true);
  if (created.ok) assert.equal(created.queue.revision, 1);

  // Stale revision update triggers conflict and returns latest row
  row = { items: [{ routeId: 'r9', note: 'newer' }], revision: 3, updated_at: '2026-12-23T00:00:03Z' };
  const conflict = await saveRiderRideQueueCas(client, 'u1', [{ routeId: 'r1', note: 'stale' }], 1);
  assert.equal(conflict.ok, false);
  if (!conflict.ok && conflict.conflict) {
    assert.equal(conflict.latest.revision, 3);
    assert.deepEqual(conflict.latest.items, [{ routeId: 'r9', note: 'newer' }]);
  }

  // Matching revision succeeds
  const updated = await saveRiderRideQueueCas(client, 'u1', [{ routeId: 'r9', note: 'updated' }], 3);
  assert.equal(updated.ok, true);
  if (updated.ok) assert.equal(updated.queue.revision, 4);

  // DB error surfaces cleanly without claiming conflict
  forceError = true;
  const errRes = await saveRiderRideQueueCas(client, 'u1', [{ routeId: 'r9', note: '' }], 4);
  assert.equal(errRes.ok, false);
  if (!errRes.ok) assert.equal(errRes.conflict, false);

  const loadErr = await loadRiderRideQueue(client, 'u1');
  assert.equal(loadErr.ok, false);
});

test('My list avoids browser persistence and wires TopBar, RouteDetails, and MyList states', () => {
  const ctx = fs.readFileSync(path.resolve(process.cwd(), 'src/context/RideQueueContext.tsx'), 'utf8');
  assert.equal(ctx.includes('localStorage'), false);
  assert.equal(ctx.includes('sessionStorage'), false);
  assert.ok(ctx.includes("key={userId ?? 'guest'}"));
  assert.ok(ctx.includes('if (loading || !loaded)'));
  assert.ok(ctx.includes('canMutate'));

  const topBar = fs.readFileSync(path.resolve(process.cwd(), 'src/components/TopBar.tsx'), 'utf8');
  assert.ok(topBar.includes('to="/my-list"'));
  assert.ok(topBar.includes('My list'));

  const details = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/RouteDetails.tsx'), 'utf8');
  assert.ok(details.includes('Add to My list'));
  assert.ok(details.includes('In My list'));
  assert.ok(details.includes('queueLoading'));
  assert.ok(details.includes('queueCanMutate'));

  const page = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/MyList.tsx'), 'utf8');
  assert.ok(page.includes('Unavailable route'));
  assert.ok(page.includes('Remove route &amp; note?'));
  assert.ok(page.includes('Move ${displayTitle} to top'));
  assert.ok(page.includes('controlsDisabled'));
});
