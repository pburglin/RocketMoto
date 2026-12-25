#!/usr/bin/env node
/**
 * Disposable local Supabase Auth & RLS integration harness for RocketMoto v2
 * (RM-102, RM-106, RM-108, RM-302, RM-303).
 *
 * Safety guarantees:
 *   - Strictly pinned to http://127.0.0.1:54321 (no URL env var or CLI override).
 *   - Never accesses hosted services, .env files, or real rider data.
 *   - Reads LOCAL_ANON_KEY from the process environment only and rejects
 *     service_role / sb_secret_ keys without printing credentials or tokens.
 *   - Signs up two random synthetic *@example.test identities using real GoTrue
 *     auth.signUp() with random per-run passwords (never printed).
 *   - No destructive cleanup is performed because the target instance must be
 *     disposable.
 *
 * Usage:
 *   LOCAL_ANON_KEY="<local-anon-jwt-or-publishable-key>" node scripts/test-local-auth.mjs
 *
 * Prerequisites on the disposable http://127.0.0.1:54321 instance:
 *   - Migrations applied through 20261224000600_own_profile.sql.
 *   - GoTrue email confirmations disabled (auto-confirm enabled) so auth.signUp()
 *     returns a live session immediately.
 *   - At least one row in public.routes (or permission for Rider A to create one
 *     via save_stage) for the RM-303 passport_checkins FK check.
 */

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const LOCAL_SUPABASE_URL = 'http://127.0.0.1:54321';
const FORBIDDEN_GEOMETRY_KEYS = [
  'roadCache',
  'roadGeometry',
  'preservedTrack',
  'elevationProfile',
  'trackPoints',
];
const FORBIDDEN_LEADERBOARD_USER_KEYS = ['location', 'theme', 'distance_unit', 'email'];
const PRIVATE_USER_COLUMNS = ['location', 'theme', 'distance_unit'];
const PRIVATE_CONDITION_COLUMNS = ['moderation_note', 'reviewed_by', 'reviewed_at'];

function assertNoExtraArgs(argv) {
  if (argv.length > 0) {
    throw new Error(
      'This script accepts no CLI arguments; the endpoint is strictly fixed to http://127.0.0.1:54321.',
    );
  }
}

function readLocalAnonKey() {
  const key = process.env.LOCAL_ANON_KEY?.trim() ?? '';
  if (!key) {
    throw new Error(
      'Missing LOCAL_ANON_KEY environment variable. Set it to the disposable local anon/publishable key.',
    );
  }
  if (key.startsWith('sb_secret_')) {
    throw new Error('Refusing to run with an sb_secret_ key. Provide LOCAL_ANON_KEY only.');
  }
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload && payload.role === 'service_role') {
        throw new Error('Refusing to run with a service_role JWT. Provide LOCAL_ANON_KEY only.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Refusing to run')) {
        throw err;
      }
    }
  }
  return key;
}

function makeClient(anonKey) {
  return createClient(LOCAL_SUPABASE_URL, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    db: { schema: 'public' },
  });
}

function randomPassword() {
  return `Rm!${randomBytes(24).toString('base64url')}`;
}

function randomShareToken() {
  return randomBytes(32).toString('hex'); // 64 chars (schema requires 24..128)
}

function firstRow(data) {
  return Array.isArray(data) ? data[0] ?? null : data ?? null;
}

function assertPermissionOrRlsError(error, label) {
  assert.ok(error, `${label}: expected permission or RLS error`);
  const code = error.code ?? '';
  const msg = String(error.message ?? '').toLowerCase();
  const matched =
    code === '42501' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security') ||
    msg.includes('not allowed') ||
    msg.includes('insufficient privilege');
  assert.ok(matched, `${label}: unexpected error (${code || 'no-code'}: ${error.message})`);
}

function containsKeyDeep(value, forbiddenKeys) {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsKeyDeep(item, forbiddenKeys));
  }
  for (const [k, v] of Object.entries(value)) {
    if (forbiddenKeys.includes(k)) return true;
    if (containsKeyDeep(v, forbiddenKeys)) return true;
  }
  return false;
}

function containsStringDeep(value, needle) {
  if (typeof value === 'string') return value.includes(needle);
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsStringDeep(item, needle));
  }
  return Object.values(value).some((v) => containsStringDeep(v, needle));
}

function createReporter() {
  const results = [];
  async function check(name, fn) {
    const start = performance.now();
    try {
      const detail = await fn();
      const ms = Number((performance.now() - start).toFixed(1));
      results.push({ name, status: 'pass', ms, detail: detail ?? null });
      console.log(`PASS  ${name} (${ms} ms)${detail ? ` — ${detail}` : ''}`);
    } catch (err) {
      const ms = Number((performance.now() - start).toFixed(1));
      const message = err instanceof Error ? err.message : String(err);
      results.push({ name, status: 'fail', ms, error: message });
      console.log(`FAIL  ${name} (${ms} ms) — ${message}`);
    }
  }
  return { check, results };
}

async function signUpSyntheticRider(anonKey, label, nonce) {
  const client = makeClient(anonKey);
  const email = `${label}-${nonce}@example.test`;
  const password = randomPassword();
  const { data, error } = await client.auth.signUp({ email, password });
  assert.ifError(error);
  assert.ok(data.user?.id, `${label}: auth.signUp did not return a user id`);
  assert.ok(
    data.session,
    `${label}: auth.signUp did not return a session (ensure local GoTrue has email auto-confirm enabled)`,
  );
  return { client, id: data.user.id, label };
}

async function ensureSyntheticProfile(rider, profile) {
  const { error: insertError } = await rider.client.from('users').insert({
    id: rider.id,
    username: profile.username,
    location: profile.location,
    theme: profile.theme,
    distance_unit: profile.distance_unit,
  });

  if (insertError) {
    // Handle instances where an auth.users trigger auto-created the public.users row.
    if (insertError.code === '23505') {
      const { data: updated, error: updateError } = await rider.client
        .from('users')
        .update({
          username: profile.username,
          location: profile.location,
          theme: profile.theme,
          distance_unit: profile.distance_unit,
        })
        .eq('id', rider.id)
        .select('id');
      assert.ifError(updateError);
      assert.equal(updated?.length, 1, `${rider.label}: failed to update own synthetic profile`);
      return;
    }
    throw insertError;
  }
}

async function resolveRouteId(guest, riderA, nonce) {
  const { data: existing, error: readErr } = await guest.from('routes').select('id').limit(1);
  if (!readErr && Array.isArray(existing) && existing.length > 0 && existing[0]?.id) {
    return { routeId: existing[0].id, source: 'existing' };
  }

  // Fallback for a completely empty disposable database without moderation blocking inserts.
  const { data: createdId, error: createErr } = await riderA.client.rpc('save_stage', {
    p_id: null,
    p_data: {
      title: `Synthetic Local Check ${nonce}`,
      description: 'Disposable route for RM-303 passport isolation check',
      tags: ['synthetic'],
      distanceKm: 12,
      durationMinutes: 20,
      surface: 'paved',
      region: 'Test Region',
      waypoints: [
        { lat: 33.4484, lng: -112.074 },
        { lat: 33.4942, lng: -111.9261 },
      ],
    },
  });
  if (createErr || !createdId) {
    throw new Error(
      `No public route found and save_stage fallback failed (${createErr?.code || 'no-code'}: ${createErr?.message || 'empty id'}). Seed at least one public.routes row in the disposable DB.`,
    );
  }
  return { routeId: createdId, source: 'created' };
}

async function main() {
  assertNoExtraArgs(process.argv.slice(2));
  const anonKey = readLocalAnonKey();
  const nonce = randomBytes(6).toString('hex');
  const { check, results } = createReporter();

  console.log(`Target: ${LOCAL_SUPABASE_URL} (disposable local instance only)`);

  const guest = makeClient(anonKey);
  const riderA = await signUpSyntheticRider(anonKey, 'rider-a', nonce);
  const riderB = await signUpSyntheticRider(anonKey, 'rider-b', nonce);

  const profileA = {
    username: `synth_a_${nonce}`,
    location: '33.448400, -112.074000',
    theme: 'dark',
    distance_unit: 'mi',
  };
  const profileB = {
    username: `synth_b_${nonce}`,
    location: '32.222600, -110.974700',
    theme: 'light',
    distance_unit: 'km',
  };

  await check('RM-106 setup: create/update own public.users profiles for 2 auth identities', async () => {
    await ensureSyntheticProfile(riderA, profileA);
    await ensureSyntheticProfile(riderB, profileB);
    return '2 synthetic identities ready';
  });

  await check('RM-106 current_rider_profile: guest denied, owner reads/updates own, cross-rider isolated', async () => {
    const guestCall = await guest.rpc('current_rider_profile');
    assertPermissionOrRlsError(guestCall.error, 'guest current_rider_profile');

    const aRead = await riderA.client.rpc('current_rider_profile');
    assert.ifError(aRead.error);
    const aRow = firstRow(aRead.data);
    assert.ok(aRow, 'riderA current_rider_profile returned no row');
    assert.equal(aRow.id, riderA.id);
    assert.equal(aRow.username, profileA.username);
    assert.equal(aRow.location, profileA.location);
    assert.equal(aRow.theme, profileA.theme);
    assert.equal(aRow.distance_unit, profileA.distance_unit);

    const aUpdate = await riderA.client
      .from('users')
      .update({ theme: 'light', distance_unit: 'km' })
      .eq('id', riderA.id)
      .select('id');
    assert.ifError(aUpdate.error);
    assert.equal(aUpdate.data?.length, 1, 'riderA must be able to update own profile');

    const aVerify = await riderA.client.rpc('current_rider_profile');
    assert.ifError(aVerify.error);
    const aUpdated = firstRow(aVerify.data);
    assert.equal(aUpdated?.theme, 'light');
    assert.equal(aUpdated?.distance_unit, 'km');

    const bRead = await riderB.client.rpc('current_rider_profile');
    assert.ifError(bRead.error);
    const bRow = firstRow(bRead.data);
    assert.ok(bRow, 'riderB current_rider_profile returned no row');
    assert.equal(bRow.id, riderB.id);
    assert.equal(bRow.location, profileB.location);
    assert.notEqual(bRow.location, profileA.location);

    const bAttack = await riderB.client
      .from('users')
      .update({ theme: 'dark' })
      .eq('id', riderA.id)
      .select('id');
    if (!bAttack.error) {
      assert.equal(bAttack.data?.length ?? 0, 0, 'riderB must not update riderA profile');
    }

    const aAfterAttack = await riderA.client.rpc('current_rider_profile');
    assert.ifError(aAfterAttack.error);
    assert.equal(firstRow(aAfterAttack.data)?.theme, 'light', 'riderA theme must remain unchanged');
  });

  await check('RM-106 public identity & private column restrictions on public.users', async () => {
    const guestPub = await guest
      .from('users')
      .select('id, username, created_at, avatar_url')
      .in('id', [riderA.id, riderB.id]);
    assert.ifError(guestPub.error);
    assert.equal(guestPub.data?.length, 2, 'guest must read public identity columns for both riders');

    const authPub = await riderB.client
      .from('users')
      .select('id, username, created_at, avatar_url')
      .eq('id', riderA.id);
    assert.ifError(authPub.error);
    assert.equal(authPub.data?.length, 1, 'riderB must read riderA public identity columns');

    for (const col of [...PRIVATE_USER_COLUMNS, '*']) {
      const gRes = await guest.from('users').select(col).limit(1);
      assertPermissionOrRlsError(gRes.error, `guest users.select(${col})`);

      const bRes = await riderB.client.from('users').select(col).eq('id', riderA.id).limit(1);
      assertPermissionOrRlsError(bRes.error, `riderB users.select(${col})`);
    }

    const aDirectLoc = await riderA.client.from('users').select('location').eq('id', riderA.id).limit(1);
    assertPermissionOrRlsError(aDirectLoc.error, 'riderA direct users.select(location)');
  });

  await check('RM-102/105 rider_ride_queue owner-only RLS isolation', async () => {
    const gSelect = await guest.from('rider_ride_queue').select('user_id, items, revision').limit(1);
    assertPermissionOrRlsError(gSelect.error, 'guest rider_ride_queue SELECT');

    const gInsert = await guest.from('rider_ride_queue').insert({
      user_id: riderA.id,
      items: [],
      revision: 0,
    });
    assertPermissionOrRlsError(gInsert.error, 'guest rider_ride_queue INSERT');

    const initialItems = [`synth-route-${nonce}`];
    const aInsert = await riderA.client.from('rider_ride_queue').insert({
      user_id: riderA.id,
      items: initialItems,
      revision: 1,
    });
    assert.ifError(aInsert.error);

    const aRead = await riderA.client
      .from('rider_ride_queue')
      .select('user_id, items, revision')
      .eq('user_id', riderA.id)
      .single();
    assert.ifError(aRead.error);
    assert.deepEqual(aRead.data.items, initialItems);
    assert.equal(aRead.data.revision, 1);

    const updatedItems = [`synth-route-${nonce}-b`, `synth-route-${nonce}-a`];
    const aUpdate = await riderA.client
      .from('rider_ride_queue')
      .update({ items: updatedItems, revision: 2 })
      .eq('user_id', riderA.id)
      .select('revision');
    assert.ifError(aUpdate.error);
    assert.equal(aUpdate.data?.[0]?.revision, 2);

    const bRead = await riderB.client
      .from('rider_ride_queue')
      .select('user_id, items, revision')
      .eq('user_id', riderA.id);
    assert.ifError(bRead.error);
    assert.equal(bRead.data?.length ?? 0, 0, 'riderB must not read riderA queue');

    const bSpoofInsert = await riderB.client.from('rider_ride_queue').insert({
      user_id: riderA.id,
      items: ['spoofed'],
      revision: 99,
    });
    assertPermissionOrRlsError(bSpoofInsert.error, 'riderB spoofed rider_ride_queue INSERT');

    const bAttackUpdate = await riderB.client
      .from('rider_ride_queue')
      .update({ items: ['tampered'], revision: 99 })
      .eq('user_id', riderA.id)
      .select('user_id');
    if (!bAttackUpdate.error) {
      assert.equal(bAttackUpdate.data?.length ?? 0, 0, 'riderB must not update riderA queue');
    }
  });

  let tripId = null;
  const privateNoteMarker = `SYNTH_PRIVATE_NOTE_${nonce}`;

  await check('RM-302 rider_trips private CRUD and cross-rider isolation', async () => {
    const gSelect = await guest.from('rider_trips').select('id').limit(1);
    assertPermissionOrRlsError(gSelect.error, 'guest rider_trips SELECT');

    const aInsert = await riderA.client
      .from('rider_trips')
      .insert({
        owner_id: riderA.id,
        name: `Synthetic Trip ${nonce}`,
        days: [{ label: 'Day 1', privateNote: privateNoteMarker, private_note: privateNoteMarker }],
        tank_range_km: 240,
        reserve_buffer_km: 40,
        private_note: privateNoteMarker,
      })
      .select('id, owner_id, name, private_note')
      .single();
    assert.ifError(aInsert.error);
    assert.equal(aInsert.data.owner_id, riderA.id);
    assert.equal(aInsert.data.private_note, privateNoteMarker);
    tripId = aInsert.data.id;

    const bRead = await riderB.client.from('rider_trips').select('id, private_note').eq('id', tripId);
    assert.ifError(bRead.error);
    assert.equal(bRead.data?.length ?? 0, 0, 'riderB must not read riderA private trip');

    const bSpoofInsert = await riderB.client.from('rider_trips').insert({
      owner_id: riderA.id,
      name: 'Spoofed Trip',
      days: [],
      tank_range_km: 200,
      reserve_buffer_km: 30,
      private_note: '',
    });
    assertPermissionOrRlsError(bSpoofInsert.error, 'riderB spoofed rider_trips INSERT');

    const bUpdate = await riderB.client
      .from('rider_trips')
      .update({ name: 'Tampered' })
      .eq('id', tripId)
      .select('id');
    if (!bUpdate.error) {
      assert.equal(bUpdate.data?.length ?? 0, 0, 'riderB must not update riderA trip');
    }

    const bDelete = await riderB.client.from('rider_trips').delete().eq('id', tripId).select('id');
    if (!bDelete.error) {
      assert.equal(bDelete.data?.length ?? 0, 0, 'riderB must not delete riderA trip');
    }
  });

  await check('RM-302 trip share create, private-note stripping, read, and revoke', async () => {
    assert.ok(tripId, 'Requires riderA trip from prior step');
    const rawToken = randomShareToken();
    const snapshot = {
      name: `Synthetic Trip ${nonce}`,
      privateNote: privateNoteMarker,
      private_note: privateNoteMarker,
      days: [
        {
          label: 'Day 1',
          privateNote: privateNoteMarker,
          stops: [{ title: 'Start Point', private_note: privateNoteMarker }],
        },
      ],
    };

    const gCreate = await guest.rpc('create_trip_share', {
      p_trip_id: tripId,
      p_token: rawToken,
      p_snapshot: snapshot,
      p_include_private_notes: false,
    });
    assertPermissionOrRlsError(gCreate.error, 'guest create_trip_share');

    const bCreate = await riderB.client.rpc('create_trip_share', {
      p_trip_id: tripId,
      p_token: rawToken,
      p_snapshot: snapshot,
      p_include_private_notes: false,
    });
    assert.ok(bCreate.error, 'riderB must not create share for riderA trip');

    const aCreate = await riderA.client.rpc('create_trip_share', {
      p_trip_id: tripId,
      p_token: rawToken,
      p_snapshot: snapshot,
      p_include_private_notes: false,
    });
    assert.ifError(aCreate.error);
    const shareRow = firstRow(aCreate.data);
    assert.ok(shareRow?.id, 'create_trip_share must return share id');
    assert.equal(shareRow.trip_id, tripId);
    assert.equal(shareRow.include_private_notes, false);

    // Direct table access remains private.
    const gDirect = await guest.from('trip_shares').select('id').limit(1);
    assertPermissionOrRlsError(gDirect.error, 'guest trip_shares SELECT');
    const bDirect = await riderB.client.from('trip_shares').select('id').eq('id', shareRow.id);
    assert.ifError(bDirect.error);
    assert.equal(bDirect.data?.length ?? 0, 0, 'riderB must not read riderA trip_shares rows');

    // Guest and riderB can read shared snapshot via token; private notes & metadata are stripped.
    for (const [who, client] of [
      ['guest', guest],
      ['riderB', riderB.client],
    ]) {
      const readRes = await client.rpc('get_shared_trip', { p_token: rawToken });
      assert.ifError(readRes.error);
      const payload = readRes.data;
      assert.ok(payload && typeof payload === 'object', `${who}: expected shared trip payload`);
      assert.equal(payload.includePrivateNotes, false);
      assert.ok(!('owner_id' in payload), `${who}: owner_id must not be exposed`);
      assert.ok(!('token_hash' in payload), `${who}: token_hash must not be exposed`);
      assert.equal(
        containsKeyDeep(payload.snapshot, ['privateNote', 'private_note']),
        false,
        `${who}: privateNote/private_note keys must be stripped`,
      );
      assert.equal(
        containsStringDeep(payload.snapshot, privateNoteMarker),
        false,
        `${who}: private note marker text must be stripped`,
      );
    }

    // Guest and riderB cannot revoke riderA's share.
    const gRevoke = await guest.rpc('revoke_trip_share', { p_share_id: shareRow.id });
    assertPermissionOrRlsError(gRevoke.error, 'guest revoke_trip_share');

    const bRevoke = await riderB.client.rpc('revoke_trip_share', { p_share_id: shareRow.id });
    assert.ifError(bRevoke.error);
    assert.equal(bRevoke.data, false, 'riderB revoke_trip_share must return false');

    // Still readable after failed revoke attempt.
    const stillActive = await guest.rpc('get_shared_trip', { p_token: rawToken });
    assert.ifError(stillActive.error);
    assert.ok(stillActive.data, 'share must remain readable after unauthorized revoke attempt');

    // Owner revokes successfully; subsequent reads return null.
    const aRevoke = await riderA.client.rpc('revoke_trip_share', { p_share_id: shareRow.id });
    assert.ifError(aRevoke.error);
    assert.equal(aRevoke.data, true, 'riderA revoke_trip_share must return true');

    const afterRevokeGuest = await guest.rpc('get_shared_trip', { p_token: rawToken });
    assert.ifError(afterRevokeGuest.error);
    assert.equal(afterRevokeGuest.data, null, 'revoked share must return null for guest');

    const afterRevokeB = await riderB.client.rpc('get_shared_trip', { p_token: rawToken });
    assert.ifError(afterRevokeB.error);
    assert.equal(afterRevokeB.data, null, 'revoked share must return null for riderB');
  });

  await check('RM-303 passport_checkins isolation and moderation status guard', async () => {
    const gSelect = await guest.from('passport_checkins').select('id').limit(1);
    assertPermissionOrRlsError(gSelect.error, 'guest passport_checkins SELECT');

    const { routeId, source } = await resolveRouteId(guest, riderA, nonce);

    const selfApproveInsert = await riderA.client.from('passport_checkins').insert({
      user_id: riderA.id,
      route_id: routeId,
      accuracy_rating: 5,
      perceived_difficulty: 'Moderate',
      conditions_summary: 'Must be blocked by moderation trigger',
      visibility: 'private',
      moderation_status: 'approved',
    });
    assertPermissionOrRlsError(selfApproveInsert.error, 'riderA self-approved checkin INSERT');

    const checkinSummary = `SYNTH_CHECKIN_${nonce}`;
    const aInsert = await riderA.client
      .from('passport_checkins')
      .insert({
        user_id: riderA.id,
        route_id: routeId,
        accuracy_rating: 4,
        perceived_difficulty: 'Moderate',
        conditions_summary: checkinSummary,
        conditions_tags: ['clear'],
        visibility: 'private',
        moderation_status: 'not_submitted',
      })
      .select('id, user_id, route_id, conditions_summary, moderation_status')
      .single();
    assert.ifError(aInsert.error);
    assert.equal(aInsert.data.user_id, riderA.id);
    assert.equal(aInsert.data.moderation_status, 'not_submitted');
    const checkinId = aInsert.data.id;

    const selfApproveUpdate = await riderA.client
      .from('passport_checkins')
      .update({ moderation_status: 'approved' })
      .eq('id', checkinId);
    assertPermissionOrRlsError(selfApproveUpdate.error, 'riderA self-approved checkin UPDATE');

    const bRead = await riderB.client
      .from('passport_checkins')
      .select('id, conditions_summary')
      .eq('id', checkinId);
    assert.ifError(bRead.error);
    assert.equal(bRead.data?.length ?? 0, 0, 'riderB must not read riderA passport check-in');

    const bSpoofInsert = await riderB.client.from('passport_checkins').insert({
      user_id: riderA.id,
      route_id: routeId,
      accuracy_rating: 3,
      conditions_summary: 'Spoofed',
      visibility: 'private',
      moderation_status: 'not_submitted',
    });
    assertPermissionOrRlsError(bSpoofInsert.error, 'riderB spoofed passport_checkins INSERT');

    const bUpdate = await riderB.client
      .from('passport_checkins')
      .update({ conditions_summary: 'Tampered' })
      .eq('id', checkinId)
      .select('id');
    if (!bUpdate.error) {
      assert.equal(bUpdate.data?.length ?? 0, 0, 'riderB must not update riderA passport check-in');
    }

    const bDelete = await riderB.client.from('passport_checkins').delete().eq('id', checkinId).select('id');
    if (!bDelete.error) {
      assert.equal(bDelete.data?.length ?? 0, 0, 'riderB must not delete riderA passport check-in');
    }

    return `route source=${source}`;
  });

  await check('RM-108 route_conditions reviewer column restrictions', async () => {
    const guestSafe = await guest
      .from('route_conditions')
      .select('id, route_id, status, category, severity, reported_at, expires_at')
      .limit(1);
    assert.ifError(guestSafe.error);

    for (const col of [...PRIVATE_CONDITION_COLUMNS, '*']) {
      const gRes = await guest.from('route_conditions').select(col).limit(1);
      assertPermissionOrRlsError(gRes.error, `guest route_conditions.select(${col})`);
    }
  });

  await check('RM-102 guest Explore RPC payload shape and stripped geometry', async () => {
    const res = await guest.rpc('explore_routes_in_bounds', {
      p_limit: 5,
      p_offset: 0,
      p_include_map_pins: true,
      p_max_pins: 20,
    });
    assert.ifError(res.error);
    const payload = res.data;
    assert.ok(payload && typeof payload === 'object', 'expected JSON object from explore_routes_in_bounds');
    assert.ok(Array.isArray(payload.items), 'items must be an array');
    assert.equal(typeof payload.total, 'number');
    assert.equal(typeof payload.limit, 'number');
    assert.equal(typeof payload.offset, 'number');
    assert.equal(typeof payload.hasMore, 'boolean');
    assert.ok(Array.isArray(payload.pins), 'pins must be an array');
    assert.equal(typeof payload.pinsTruncated, 'boolean');
    assert.equal(
      containsKeyDeep(payload.items, FORBIDDEN_GEOMETRY_KEYS),
      false,
      'Explore items must not leak heavy/cached geometry fields',
    );
    return `total=${payload.total}, returned=${payload.items.length}`;
  });

  await check('RM-102/303 guest leaderboard RPCs payload shape and privacy', async () => {
    const routesRes = await guest.rpc('leaderboard_routes_page', { p_limit: 5, p_offset: 0 });
    assert.ifError(routesRes.error);
    const routesPayload = routesRes.data;
    assert.ok(Array.isArray(routesPayload?.items), 'leaderboard_routes_page items must be an array');
    assert.equal(typeof routesPayload.total, 'number');
    assert.equal(typeof routesPayload.hasMore, 'boolean');

    const contribRes = await guest.rpc('leaderboard_contributors_page', { p_limit: 5, p_offset: 0 });
    assert.ifError(contribRes.error);
    const contribPayload = contribRes.data;
    assert.ok(
      Array.isArray(contribPayload?.items),
      'leaderboard_contributors_page items must be an array',
    );
    assert.equal(typeof contribPayload.total, 'number');
    assert.equal(typeof contribPayload.activeContributorCount, 'number');
    assert.equal(typeof contribPayload.realCompletionCount, 'number');
    assert.equal(typeof contribPayload.hasMore, 'boolean');
    assert.equal(
      containsKeyDeep(contribPayload.items, FORBIDDEN_LEADERBOARD_USER_KEYS),
      false,
      'contributor leaderboard must not expose private user fields',
    );
    return `routes=${routesPayload.total}, contributors=${contribPayload.total}`;
  });

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
