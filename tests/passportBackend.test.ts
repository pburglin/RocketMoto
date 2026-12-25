import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  canSubmitCheckinToModeration,
  deleteOwnerPassportCheckin,
  describeCheckinShareStatus,
  formatPassportSaveFeedback,
  loadOwnerPassportCheckins,
  saveOwnerPassportCheckin,
} from '../src/lib/passportBackend.ts';
import type { PassportCheckin, PassportCheckinInput } from '../src/lib/passport.ts';
import type { ModerationStatus } from '../src/lib/moderation.ts';

function makeCheckin(
  overrides: Partial<PassportCheckin> & { id: string; userId: string; routeId: string },
): PassportCheckin {
  return {
    completionId: 'comp-1',
    accuracyRating: 4,
    perceivedDifficulty: 'Moderate',
    conditionsSummary: 'Dry pavement',
    conditionsTags: ['dry'],
    photoUrl: null,
    visibility: 'private',
    moderationStatus: 'not_submitted',
    pendingSubmissionId: null,
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T10:00:00Z',
    ...overrides,
  };
}

function makeInput(overrides: Partial<PassportCheckinInput> = {}): PassportCheckinInput {
  return {
    accuracyRating: 5,
    perceivedDifficulty: 'Technical',
    conditionsSummary: 'Washout near mile 4',
    conditionsTags: ['washout'],
    photoUrl: null,
    visibility: 'private',
    ...overrides,
  };
}

const UNTRUSTED_MOD: ModerationStatus = { isAdmin: false, isTrusted: false, supported: true };
const TRUSTED_MOD: ModerationStatus = { isAdmin: false, isTrusted: true, supported: true };
const UNSUPPORTED_MOD: ModerationStatus = { isAdmin: false, isTrusted: true, supported: false };

interface FakeDbOptions {
  loadResult?: { data: unknown; error: { code?: string; message?: string } | null };
  saveResult?: { data: unknown; error: { code?: string; message?: string } | null };
  deleteResult?: { error: { code?: string; message?: string } | null };
  rpcHandler?: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

function createFakeSupabase(opts: FakeDbOptions = {}) {
  const filters: Array<{ op: string; table: string; column: string; value: unknown }> = [];
  const mutations: Array<{ op: 'insert' | 'update' | 'delete'; table: string; payload?: unknown }> = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

  const client = {
    rpc(name: string, args: Record<string, unknown> = {}) {
      rpcCalls.push({ name, args });
      if (opts.rpcHandler) return opts.rpcHandler(name, args);
      return Promise.resolve({ data: null, error: null });
    },
    from(table: string) {
      return {
        select() {
          const query = {
            eq(column: string, value: unknown) {
              filters.push({ op: 'select', table, column, value });
              return query;
            },
            order() {
              return Promise.resolve(opts.loadResult ?? { data: [], error: null });
            },
          };
          return query;
        },
        insert(payload: Record<string, unknown>) {
          mutations.push({ op: 'insert', table, payload });
          return {
            select() {
              return {
                single() {
                  if (opts.saveResult) return Promise.resolve(opts.saveResult);
                  return Promise.resolve({
                    data: {
                      id: 'chk-new',
                      created_at: '2026-12-24T12:00:00Z',
                      updated_at: '2026-12-24T12:00:00Z',
                      ...payload,
                    },
                    error: null,
                  });
                },
              };
            },
          };
        },
        update(payload: Record<string, unknown>) {
          mutations.push({ op: 'update', table, payload });
          const query = {
            eq(column: string, value: unknown) {
              filters.push({ op: 'update', table, column, value });
              return query;
            },
            select() {
              return {
                single() {
                  if (opts.saveResult) return Promise.resolve(opts.saveResult);
                  return Promise.resolve({
                    data: {
                      id: 'chk-existing',
                      created_at: '2026-12-20T12:00:00Z',
                      updated_at: '2026-12-24T12:00:00Z',
                      ...payload,
                    },
                    error: null,
                  });
                },
              };
            },
          };
          return query;
        },
        delete() {
          mutations.push({ op: 'delete', table });
          let eqCount = 0;
          const query = {
            eq(column: string, value: unknown) {
              filters.push({ op: 'delete', table, column, value });
              eqCount += 1;
              if (eqCount >= 2) {
                return Promise.resolve(opts.deleteResult ?? { error: null });
              }
              return query;
            },
          };
          return query;
        },
      };
    },
  } as unknown as SupabaseClient;

  return { client, filters, mutations, rpcCalls };
}

test('loadOwnerPassportCheckins scopes by user_id and distinguishes missing schema from live errors', async () => {
  const noClient = await loadOwnerPassportCheckins(null, 'rider-a');
  assert.deepEqual(noClient, { supported: false, checkins: [] });

  const missingSchema = createFakeSupabase({
    loadResult: { data: null, error: { code: '42P01', message: 'relation does not exist' } },
  });
  const missingRes = await loadOwnerPassportCheckins(missingSchema.client, 'rider-a');
  assert.equal(missingRes.supported, false);
  assert.deepEqual(missingRes.checkins, []);

  const liveError = createFakeSupabase({
    loadResult: { data: null, error: { code: '42501', message: 'permission denied' } },
  });
  const errRes = await loadOwnerPassportCheckins(liveError.client, 'rider-a');
  assert.equal(errRes.supported, true);
  assert.equal(errRes.error, 'permission denied');
  assert.deepEqual(errRes.checkins, []);

  const okDb = createFakeSupabase({
    loadResult: {
      data: [
        {
          id: 'chk-1',
          user_id: 'rider-a',
          route_id: 'route-1',
          completion_id: 'comp-1',
          accuracy_rating: 5,
          perceived_difficulty: 'Technical',
          conditions_summary: 'Loose gravel',
          conditions_tags: ['gravel_loose', 'invalid_tag'],
          photo_url: null,
          visibility: 'private',
          moderation_status: 'pending',
          pending_submission_id: 'sub-1',
          created_at: '2026-12-20T00:00:00Z',
          updated_at: '2026-12-21T00:00:00Z',
        },
      ],
      error: null,
    },
  });
  const okRes = await loadOwnerPassportCheckins(okDb.client, 'rider-a');
  assert.equal(okRes.supported, true);
  assert.equal(okRes.checkins.length, 1);
  assert.deepEqual(okRes.checkins[0].conditionsTags, ['gravel_loose']);
  assert.equal(okRes.checkins[0].pendingSubmissionId, 'sub-1');
  assert.deepEqual(okDb.filters, [
    { op: 'select', table: 'passport_checkins', column: 'user_id', value: 'rider-a' },
  ]);
});

test('saveOwnerPassportCheckin keeps records private and requires explicit consent before moderation', async () => {
  const noClient = await saveOwnerPassportCheckin({
    client: null,
    userId: 'rider-a',
    routeId: 'route-1',
    completionId: 'comp-1',
    existingId: null,
    input: makeInput(),
    moderation: UNTRUSTED_MOD,
    shareViaModeration: true,
  });
  assert.equal(noClient.ok, false);
  assert.equal(noClient.supported, false);

  // Even if caller passes visibility: 'public', without shareViaModeration no RPC fires and record stays private
  const privateDb = createFakeSupabase();
  const privateRes = await saveOwnerPassportCheckin({
    client: privateDb.client,
    userId: 'rider-a',
    routeId: 'route-1',
    completionId: 'comp-1',
    existingId: null,
    input: makeInput({ visibility: 'public' }),
    moderation: UNTRUSTED_MOD,
    shareViaModeration: false,
  });
  assert.equal(privateRes.ok, true);
  assert.equal(privateDb.rpcCalls.length, 0);
  if (privateRes.ok) {
    assert.equal(privateRes.queuedForModeration, false);
    assert.equal(privateRes.checkin.visibility, 'private');
    assert.equal(privateRes.checkin.moderationStatus, 'not_submitted');
    assert.equal(privateRes.checkin.pendingSubmissionId, null);
  }
  const inserted = privateDb.mutations[0].payload as Record<string, unknown>;
  assert.equal(inserted.visibility, 'private');
  assert.equal(inserted.moderation_status, 'not_submitted');
  assert.equal(inserted.pending_submission_id, null);
});

test('saveOwnerPassportCheckin queues consent-backed copies, validates photo URLs, and reports partial failures', async () => {
  // Rejects non-HTTPS photo URL before queuing anything
  const httpPhotoDb = createFakeSupabase();
  const httpRes = await saveOwnerPassportCheckin({
    client: httpPhotoDb.client,
    userId: 'rider-a',
    routeId: 'route-1',
    completionId: 'comp-1',
    existingId: null,
    input: makeInput({ photoUrl: 'http://example.com/photo.jpg' }),
    moderation: UNTRUSTED_MOD,
    shareViaModeration: true,
  });
  assert.equal(httpRes.ok, false);
  assert.equal(httpRes.supported, true);
  assert.equal(httpPhotoDb.rpcCalls.length, 0);
  assert.equal(httpPhotoDb.mutations.length, 0);

  // Queues comment + photo and links commentSubmissionId
  let seq = 0;
  const bothDb = createFakeSupabase({
    rpcHandler: async (name) => {
      assert.equal(name, 'submit_pending_contribution');
      seq += 1;
      return { data: { id: `sub-${seq}` }, error: null };
    },
  });
  const bothRes = await saveOwnerPassportCheckin({
    client: bothDb.client,
    userId: 'rider-a',
    routeId: 'route-1',
    completionId: 'comp-1',
    existingId: 'chk-existing',
    input: makeInput({ photoUrl: 'https://example.com/trail.jpg' }),
    moderation: UNTRUSTED_MOD,
    shareViaModeration: true,
  });
  assert.equal(bothRes.ok, true);
  assert.equal(bothDb.rpcCalls.length, 2);
  assert.deepEqual(bothDb.filters, [
    { op: 'update', table: 'passport_checkins', column: 'id', value: 'chk-existing' },
    { op: 'update', table: 'passport_checkins', column: 'user_id', value: 'rider-a' },
  ]);
  if (bothRes.ok) {
    assert.equal(bothRes.queuedForModeration, true);
    assert.equal(bothRes.commentSubmissionId, 'sub-1');
    assert.equal(bothRes.photoSubmissionId, 'sub-2');
    assert.equal(bothRes.checkin.visibility, 'private');
    assert.equal(bothRes.checkin.moderationStatus, 'pending');
    assert.equal(bothRes.checkin.pendingSubmissionId, 'sub-1');
  }

  // Partial failure: note queues, photo RPC fails -> returns shareWarning
  const partialDb = createFakeSupabase({
    rpcHandler: async (_name, args) => {
      if (args.p_kind === 'photo') {
        return { data: null, error: { message: 'Photo queue full' } };
      }
      return { data: { id: 'sub-comment-1' }, error: null };
    },
  });
  const partialRes = await saveOwnerPassportCheckin({
    client: partialDb.client,
    userId: 'rider-a',
    routeId: 'route-1',
    completionId: 'comp-1',
    existingId: null,
    input: makeInput({ photoUrl: 'https://example.com/trail.jpg' }),
    moderation: UNTRUSTED_MOD,
    shareViaModeration: true,
  });
  assert.equal(partialRes.ok, true);
  if (partialRes.ok) {
    assert.equal(partialRes.queuedForModeration, true);
    assert.equal(partialRes.commentSubmissionId, 'sub-comment-1');
    assert.equal(partialRes.photoSubmissionId, null);
    assert.match(partialRes.shareWarning ?? '', /Photo queue full/);
  }

  // Trusted rider skips moderation RPC
  const trustedDb = createFakeSupabase();
  const trustedRes = await saveOwnerPassportCheckin({
    client: trustedDb.client,
    userId: 'rider-a',
    routeId: 'route-1',
    completionId: 'comp-1',
    existingId: null,
    input: makeInput(),
    moderation: TRUSTED_MOD,
    shareViaModeration: true,
  });
  assert.equal(trustedRes.ok, true);
  assert.equal(trustedDb.rpcCalls.length, 0);
  if (trustedRes.ok) {
    assert.equal(trustedRes.shareSkippedReason, 'trusted_use_route_tools');
    assert.equal(trustedRes.queuedForModeration, false);
  }

  // DB failure after queuing moderation copy reports honest caveat
  const dbFailAfterQueue = createFakeSupabase({
    rpcHandler: async () => ({ data: { id: 'sub-9' }, error: null }),
    saveResult: { data: null, error: { code: '50000', message: 'write failed' } },
  });
  const failRes = await saveOwnerPassportCheckin({
    client: dbFailAfterQueue.client,
    userId: 'rider-a',
    routeId: 'route-1',
    completionId: 'comp-1',
    existingId: null,
    input: makeInput(),
    moderation: UNTRUSTED_MOD,
    shareViaModeration: true,
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.supported, true);
  assert.match(failRes.error, /queued for moderation/i);
  assert.match(failRes.error, /write failed/);
});

test('deleteOwnerPassportCheckin scopes by id and user_id and reports errors honestly', async () => {
  const noClient = await deleteOwnerPassportCheckin(null, 'rider-a', 'chk-1');
  assert.deepEqual(noClient, { ok: false, supported: false });

  const okDb = createFakeSupabase();
  const okRes = await deleteOwnerPassportCheckin(okDb.client, 'rider-a', 'chk-1');
  assert.deepEqual(okRes, { ok: true, supported: true });
  assert.deepEqual(okDb.filters, [
    { op: 'delete', table: 'passport_checkins', column: 'id', value: 'chk-1' },
    { op: 'delete', table: 'passport_checkins', column: 'user_id', value: 'rider-a' },
  ]);

  const errDb = createFakeSupabase({
    deleteResult: { error: { code: '42501', message: 'delete denied' } },
  });
  const errRes = await deleteOwnerPassportCheckin(errDb.client, 'rider-a', 'chk-1');
  assert.deepEqual(errRes, { ok: false, supported: true, error: 'delete denied' });

  const missingDb = createFakeSupabase({
    deleteResult: { error: { code: 'PGRST205', message: 'missing table' } },
  });
  const missingRes = await deleteOwnerPassportCheckin(missingDb.client, 'rider-a', 'chk-1');
  assert.deepEqual(missingRes, { ok: false, supported: false });
});

test('consent, share status, and feedback helpers never claim public approval for private or unbacked rows', () => {
  assert.equal(canSubmitCheckinToModeration(UNTRUSTED_MOD, true), true);
  assert.equal(canSubmitCheckinToModeration(UNTRUSTED_MOD, false), false);
  assert.equal(canSubmitCheckinToModeration(TRUSTED_MOD, true), false);
  assert.equal(canSubmitCheckinToModeration(UNSUPPORTED_MOD, true), false);

  // Private check-in with no submission shows no share badge
  assert.equal(
    describeCheckinShareStatus(
      makeCheckin({ id: '1', userId: 'u1', routeId: 'r1', visibility: 'private', moderationStatus: 'not_submitted' }),
    ),
    null,
  );

  // Legacy self-set approved row without pendingSubmissionId must NOT show approved
  assert.deepEqual(
    describeCheckinShareStatus(
      makeCheckin({
        id: '2',
        userId: 'u1',
        routeId: 'r1',
        visibility: 'public',
        moderationStatus: 'approved',
        pendingSubmissionId: null,
      }),
    ),
    { label: 'Not published', tone: 'muted' },
  );

  // Private check-in backed by a real pendingSubmissionId shows accurate copy status
  assert.deepEqual(
    describeCheckinShareStatus(
      makeCheckin({
        id: '3',
        userId: 'u1',
        routeId: 'r1',
        visibility: 'private',
        moderationStatus: 'pending',
        pendingSubmissionId: 'sub-1',
      }),
    ),
    { label: 'Copy pending review', tone: 'pending' },
  );
  assert.deepEqual(
    describeCheckinShareStatus(
      makeCheckin({
        id: '4',
        userId: 'u1',
        routeId: 'r1',
        visibility: 'private',
        moderationStatus: 'approved',
        pendingSubmissionId: 'sub-1',
      }),
    ),
    { label: 'Shared copy approved', tone: 'ok' },
  );
  assert.deepEqual(
    describeCheckinShareStatus(
      makeCheckin({
        id: '5',
        userId: 'u1',
        routeId: 'r1',
        visibility: 'private',
        moderationStatus: 'rejected',
        pendingSubmissionId: 'sub-1',
      }),
    ),
    { label: 'Shared copy rejected', tone: 'muted' },
  );

  // Feedback strings never falsely say "saved and shared" or "approved"
  const samples = [
    formatPassportSaveFeedback(
      { queuedForModeration: false, commentSubmissionId: null, photoSubmissionId: null, shareSkippedReason: null },
      false,
    ),
    formatPassportSaveFeedback(
      { queuedForModeration: false, commentSubmissionId: null, photoSubmissionId: null, shareSkippedReason: 'trusted_use_route_tools' },
      true,
    ),
    formatPassportSaveFeedback(
      { queuedForModeration: false, commentSubmissionId: null, photoSubmissionId: null, shareSkippedReason: 'moderation_unsupported' },
      true,
    ),
    formatPassportSaveFeedback(
      { queuedForModeration: false, commentSubmissionId: null, photoSubmissionId: null, shareSkippedReason: 'nothing_to_share' },
      true,
    ),
    formatPassportSaveFeedback(
      { queuedForModeration: true, commentSubmissionId: 's1', photoSubmissionId: null, shareSkippedReason: null },
      true,
    ),
    formatPassportSaveFeedback(
      {
        queuedForModeration: true,
        commentSubmissionId: 's1',
        photoSubmissionId: null,
        shareSkippedReason: null,
        shareWarning: 'Photo failed',
      },
      true,
    ),
  ];
  for (const s of samples) {
    assert.doesNotMatch(s.toast, /saved and shared|public approved/i);
  }
  assert.equal(samples[5].warning, 'Photo failed');
});

test('Passport.tsx passes db client, wires consent/status helpers, prevents live fallback, and isolates accounts', () => {
  const src = readFileSync('src/pages/Passport.tsx', 'utf8');
  const sql = readFileSync('supabase/migrations/20261224000400_trips_and_passport.sql', 'utf8');

  // Passes Supabase db client to load, save, and delete
  assert.match(src, /import\s*\{\s*db,\s*live\s*\}\s*from\s*'\.\.\/lib\/backend'/);
  assert.match(src, /loadOwnerPassportCheckins\(db,\s*actingUserId\)/);
  assert.match(src, /saveOwnerPassportCheckin\(\{\s*client:\s*db,/);
  assert.match(src, /deleteOwnerPassportCheckin\(db,\s*actingUserId,\s*removedCheckin\.id\)/);

  // Uses consent, status, and feedback helpers from passportBackend
  assert.match(src, /canSubmitCheckinToModeration\(moderation,\s*liveBackendReady\)/);
  assert.match(src, /describeCheckinShareStatus\(checkin\)/);
  assert.match(src, /formatPassportSaveFeedback\(res,\s*requestedShare\)/);

  // No misleading visibility/public approval copy
  assert.doesNotMatch(src, /Check-in saved and shared\./);
  assert.doesNotMatch(src, /Public approved/);
  assert.doesNotMatch(src, /Submit publicly for moderation/);
  assert.doesNotMatch(src, /kept in memory for this session until migration/i);

  // Explicit opt-in consent checkbox, unchecked by default (typed or inferred false)
  assert.match(
    src,
    /const\s+\[\s*shareViaModeration\s*,\s*setShareViaModeration\s*\]\s*=\s*useState(?:<\s*boolean\s*>)?\(\s*false\s*\)/,
  );
  assert.match(src, /type="checkbox"/);

  // Cross-account session epoch guard protects async save/undo/restore
  assert.match(src, /sessionEpochRef/);
  assert.match(src, /activeUserIdRef/);
  assert.match(src, /isCurrentSession\(actingEpoch,\s*actingUserId\)/);

  // Live undo and restore check real outcomes before claiming success
  assert.match(src, /if \(!delRes\.ok\)/);
  assert.match(src, /if \(removedOk === false\)/);
  assert.match(src, /if \(restoredOk === false\)/);

  // Server-side moderation guard trigger blocks riders from setting approved/rejected
  assert.match(sql, /create or replace function public\.enforce_passport_checkins_moderation\(\)/i);
  assert.match(sql, /create trigger trg_passport_checkins_moderation_guard/i);
  assert.match(sql, /new\.moderation_status in \('approved', 'rejected'\)/i);
});
