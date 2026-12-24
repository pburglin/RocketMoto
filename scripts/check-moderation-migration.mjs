#!/usr/bin/env node
/**
 * Local static & rollback verification script for the first-contribution moderation migration.
 * Checks valid PostgreSQL catalog usage, RLS guards, raster-only media validation,
 * stale-edit protection, and completeness of the documented rollback statements.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MIGRATION_PATH = 'supabase/migrations/20261224000100_first_contribution_moderation.sql';
const sql = readFileSync(MIGRATION_PATH, 'utf8');

// 1. Forbidden invalid pg_catalog calls (SQL grammar constructs, not pg_catalog functions)
assert.doesNotMatch(sql, /pg_catalog\.coalesce\s*\(/i, 'Use COALESCE(...), not pg_catalog.coalesce');
assert.doesNotMatch(sql, /pg_catalog\.greatest\s*\(/i, 'Use GREATEST(...), not pg_catalog.greatest');
assert.doesNotMatch(sql, /pg_catalog\.least\s*\(/i, 'Use LEAST(...), not pg_catalog.least');
assert.doesNotMatch(sql, /pg_catalog\.trim\s*\(/i, 'Use pg_catalog.btrim(...), not pg_catalog.trim');
assert.match(sql, /pg_catalog\.btrim\s*\(/i, 'Expected pg_catalog.btrim');

// 2. NULL decision guard
assert.match(sql, /p_decision is null or p_decision not in \('approve', 'reject'\)/i);

// 3. route_photos restrictive UPDATE policy alongside INSERT
assert.match(sql, /create policy mod_restrict_route_photos_insert/i);
assert.match(sql, /create policy mod_restrict_route_photos_update/i);

// 4. is_trusted_contributor restricted to self or admin
assert.match(sql, /p_user_id = auth\.uid\(\) or public\.is_moderation_admin\(\)/i);

// 5. Queue/size limits & strict raster-only blob regex
assert.match(sql, /v_pending_count >= 20/);
assert.match(sql, /data:image\/\(png\|jpe\?g\|gif\|webp\|avif\);base64,/);

// 6. Stale queued edit protection via base_updated_at
assert.match(sql, /base_updated_at timestamptz/i);
assert.match(sql, /v_current_route_updated_at is distinct from v_sub\.base_updated_at/i);

// 7. Every created restrictive policy & table & function has a rollback DROP statement
const header = sql.split('begin;')[0];
const createdPolicies = Array.from(sql.matchAll(/create policy (mod_restrict_[a-z0-9_]+)\s+on public\.([a-z0-9_]+)/gi));
assert.ok(createdPolicies.length >= 15, `Expected >= 15 restrictive policies, found ${createdPolicies.length}`);
for (const [, policy, table] of createdPolicies) {
  assert.match(
    header,
    new RegExp(`drop policy if exists ${policy} on public\\.${table};`, 'i'),
    `Missing rollback DROP for policy ${policy} on public.${table}`,
  );
}
for (const tbl of ['pending_submissions', 'trusted_contributors', 'moderation_admins']) {
  assert.match(header, new RegExp(`drop table if exists public\\.${tbl};`, 'i'), `Missing rollback DROP for table ${tbl}`);
}
for (const fn of ['review_pending_submission', 'submit_pending_contribution', 'moderation_status', 'is_trusted_contributor', 'is_moderation_admin']) {
  assert.match(header, new RegExp(`drop function if exists public\\.${fn}`, 'i'), `Missing rollback DROP for function ${fn}`);
}

console.log(`Moderation migration check passed: ${createdPolicies.length} restrictive policies, all rollback statements verified.`);
