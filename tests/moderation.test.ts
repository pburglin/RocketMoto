import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  formatSubmissionKindLabel,
  loadAdminPendingQueue,
  loadModerationStatus,
  loadMySubmissions,
  reviewPendingSubmission,
  submitPendingContribution,
} from '../src/lib/moderation.ts';

test('moderation migration enforces RLS isolation, restrictive bypass guards, transactional review, and no trust seeding', () => {
  const sql = readFileSync('supabase/migrations/20261224000100_first_contribution_moderation.sql', 'utf8');

  // Reversible rollback documentation present
  assert.match(sql, /Reversible rollback SQL/i);

  // Private tables with RLS enabled and no anon access
  for (const tbl of ['moderation_admins', 'trusted_contributors', 'pending_submissions']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${tbl}`, 'i'));
    assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security`, 'i'));
    assert.match(sql, new RegExp(`revoke all on table public\\.${tbl} from public, anon, authenticated`, 'i'));
  }

  // Only author + admin can SELECT pending_submissions
  assert.match(sql, /author_id = auth\.uid\(\) or public\.is_moderation_admin\(\)/i);

  // Zero invalid pg_catalog.coalesce / pg_catalog.trim calls
  assert.doesNotMatch(sql, /pg_catalog\.coalesce\s*\(/i);
  assert.doesNotMatch(sql, /pg_catalog\.trim\s*\(/i);
  assert.match(sql, /pg_catalog\.btrim\s*\(/i);

  // Restrictive RLS policies block direct REST & save_stage bypasses on all writable public tables
  for (const policyName of [
    'mod_restrict_routes_insert',
    'mod_restrict_routes_update',
    'mod_restrict_route_tags_insert',
    'mod_restrict_route_tags_update',
    'mod_restrict_route_tags_delete',
    'mod_restrict_route_stages_insert',
    'mod_restrict_route_stages_update',
    'mod_restrict_route_stages_delete',
    'mod_restrict_route_road_cache_insert',
    'mod_restrict_route_road_cache_update',
    'mod_restrict_route_road_cache_delete',
    'mod_restrict_route_photos_insert',
    'mod_restrict_route_photos_update',
    'mod_restrict_route_comments_insert',
    'mod_restrict_route_comments_update',
  ]) {
    assert.match(sql, new RegExp(`create policy ${policyName}[\\s\\S]*?as restrictive`, 'i'));
  }

  // is_trusted_contributor restricted to self or admin
  assert.match(sql, /p_user_id = auth\.uid\(\) or public\.is_moderation_admin\(\)/i);

  // Never seeds trust automatically — only ONE insert into trusted_contributors (inside approve path)
  const trustInserts = sql.match(/insert into public\.trusted_contributors/gi) ?? [];
  assert.equal(trustInserts.length, 1);

  // Submit RPC forces auth.uid(), enforces queue/size limits, strict raster-only blobs, and sanitizes schema
  assert.match(sql, /v_author uuid := auth\.uid\(\)/i);
  assert.match(sql, /v_pending_count >= 20/);
  assert.match(sql, /data:image\/\(png\|jpe\?g\|gif\|webp\|avif\);base64,/);
  assert.match(sql, /base_updated_at/i);

  // Review RPC checks admin, rejects NULL decision, locks row FOR UPDATE, blocks stale edits, preserves author_id
  assert.match(sql, /if not public\.is_moderation_admin\(\) then/i);
  assert.match(sql, /if p_decision is null or p_decision not in \('approve', 'reject'\) then/i);
  assert.match(sql, /v_current_route_updated_at is distinct from v_sub\.base_updated_at/i);
  assert.match(sql, /for update;/i);
  assert.match(sql, /if v_sub\.status <> 'pending' then/i);
  assert.match(sql, /v_sub\.author_id/i);
  assert.match(sql, /'trustGranted', false/i);
  assert.match(sql, /'trustGranted', true/i);

  // Revoke public/anon on all moderation functions
  assert.match(sql, /revoke execute on function public\.submit_pending_contribution[\s\S]*from public, anon/i);
  assert.match(sql, /revoke execute on function public\.review_pending_submission[\s\S]*from public, anon/i);
  assert.match(sql, /revoke execute on function public\.is_moderation_admin\(\) from public, anon/i);
  assert.match(sql, /revoke execute on function public\.is_trusted_contributor\(uuid\) from public, anon/i);
});

test('moderation client helpers invoke expected RPCs and queries cleanly', async () => {
  const rpcCalls: Array<{ name: string; args?: Record<string, unknown> }> = [];
  const fakeClient = {
    rpc(name: string, args?: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      if (name === 'moderation_status') {
        return Promise.resolve({ data: { isAdmin: true, isTrusted: true }, error: null });
      }
      if (name === 'submit_pending_contribution') {
        return Promise.resolve({ data: { id: 'sub-1', status: 'pending', kind: 'comment' }, error: null });
      }
      if (name === 'review_pending_submission') {
        return Promise.resolve({ data: { id: 'sub-1', status: 'approved', publishedId: 'c-1', trustGranted: true }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
    from(table: string) {
      assert.equal(table, 'pending_submissions');
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        limit() {
          return Promise.resolve({
            data: [
              {
                id: 'sub-1',
                author_id: 'u-1',
                kind: 'comment',
                target_route_id: 'r-1',
                payload: { content: 'Great canyon road' },
                status: 'pending',
                review_note: '',
                reviewed_by: null,
                reviewed_at: null,
                published_id: null,
                created_at: '2026-12-24T00:00:00Z',
              },
            ],
            error: null,
          });
        },
      };
    },
  };

  const status = await loadModerationStatus(fakeClient as never);
  assert.deepEqual(status, { isAdmin: true, isTrusted: true, supported: true });

  const missingClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'not found' } });
    },
  };
  assert.deepEqual(await loadModerationStatus(missingClient as never), {
    isAdmin: false,
    isTrusted: true,
    supported: false,
  });

  const sub = await submitPendingContribution(fakeClient as never, {
    kind: 'comment',
    targetRouteId: 'r-1',
    payload: { content: 'Great canyon road' },
  });
  assert.deepEqual(sub, { id: 'sub-1', status: 'pending', kind: 'comment' });

  const mine = await loadMySubmissions(fakeClient as never, 'u-1');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].authorId, 'u-1');

  const queue = await loadAdminPendingQueue(fakeClient as never);
  assert.equal(queue.length, 1);

  const review = await reviewPendingSubmission(fakeClient as never, 'sub-1', 'approve', 'Looks good');
  assert.deepEqual(review, { id: 'sub-1', status: 'approved', publishedId: 'c-1', trustGranted: true });

  assert.equal(formatSubmissionKindLabel('route_create'), 'New route');
  assert.equal(formatSubmissionKindLabel('route_edit'), 'Route edit');
  assert.equal(formatSubmissionKindLabel('photo'), 'Photo / Video');
  assert.equal(formatSubmissionKindLabel('comment'), 'Rider note');
});

test('UI and AppStore wire moderation fail-closed, menu links, and pending redirects', () => {
  const topBar = readFileSync('src/components/TopBar.tsx', 'utf8');
  assert.match(topBar, /\/submissions/);
  assert.match(topBar, /moderation\.isAdmin/);
  assert.match(topBar, /\/admin\/moderation/);

  const app = readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /path="\/submissions"/);
  assert.match(app, /path="\/admin\/moderation"/);

  const store = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.match(store, /submitPendingContribution/);
  assert.match(store, /requiresModeration = moderation\.supported && !moderation\.isTrusted/);
  // Fail closed on moderation status read error and immediately invalidate on user switch
  assert.match(store, /moderationTokenRef/);
  assert.match(store, /isAdmin: false, isTrusted: false, supported: true/);

  const modPage = readFileSync('src/pages/Moderation.tsx', 'utf8');
  assert.match(modPage, /requireOptInMedia=\{mode === 'admin'\}/);
  assert.match(modPage, /Load preview/);
  assert.match(modPage, /<RouteMap/);
  assert.match(modPage, /Preview stops on map/);

  const editor = readFileSync('src/pages/RouteEditor.tsx', 'utf8');
  assert.match(editor, /created\.id === 'pending' \? '\/submissions'/);
  assert.match(editor, /First-contribution review/);
});
