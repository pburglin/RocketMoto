import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  PUBLIC_CONDITION_COLUMNS,
  buildConditionRecord,
  clampTtlDays,
  isConditionExpired,
  isConditionFresh,
  partitionConditions,
  resolveInitialConditionStatus,
  summarizeRouteConditions,
  validateConditionPhotos,
} from '../src/lib/routeConditions.ts';

const NOW_ISO = '2026-12-24T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

test('resolveInitialConditionStatus enforces fail-closed moderation and protects official restrictions', () => {
  // Untrusted contributor always goes to pending_review
  assert.equal(
    resolveInitialConditionStatus('community_observation', { supported: true, isTrusted: false, isAdmin: false }),
    'pending_review',
  );
  // Trusted non-admin can publish community observations, CANNOT publish official restrictions directly
  assert.equal(
    resolveInitialConditionStatus('community_observation', { supported: true, isTrusted: true, isAdmin: false }),
    'active',
  );
  assert.equal(
    resolveInitialConditionStatus('official_restriction', { supported: true, isTrusted: true, isAdmin: false }),
    'pending_review',
  );
  // Only admin can publish official restrictions directly
  assert.equal(
    resolveInitialConditionStatus('official_restriction', { supported: true, isTrusted: true, isAdmin: true }),
    'active',
  );
});

test('validateConditionPhotos accepts safe HTTPS/data images and rejects javascript:/http:/blob:', () => {
  const photos = validateConditionPhotos([
    'https://example.com/washout.jpg',
    'http://insecure.example.com/bad.jpg',
    '/yarnell.webp',
    'javascript:alert(1)',
    'blob:https://rocketmoto.us/abc',
    'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  ]);
  assert.deepEqual(photos, [
    'https://example.com/washout.jpg',
    'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  ]);
});

test('buildConditionRecord validates official source references and TTL bounds', () => {
  // Official restriction without sourceRef or sourceUrl rejected
  const missingSource = buildConditionRecord(
    {
      routeId: 'r1',
      location: { lat: 34.0, lng: -112.0 },
      sourceType: 'official_restriction',
      category: 'closure',
      severity: 'closure',
      summary: 'Forest closure order',
      details: 'Closed for fire risk.',
    },
    { userId: 'admin-1', moderation: { supported: true, isTrusted: true, isAdmin: true } },
    { nowIso: NOW_ISO },
  );
  assert.equal(missingSource.ok, false);

  const official = buildConditionRecord(
    {
      routeId: 'r1',
      location: { lat: 34.0, lng: -112.0 },
      sourceType: 'official_restriction',
      category: 'closure',
      severity: 'closure',
      summary: 'Tonto NF Closure Order #24',
      details: 'Road gated at mile 3.',
      sourceRef: 'Tonto National Forest',
      ttlDays: 300, // clamped to 90
    },
    { userId: 'admin-1', moderation: { supported: true, isTrusted: true, isAdmin: true } },
    { id: 'c-official', nowIso: NOW_ISO },
  );
  assert.equal(official.ok, true);
  if (!official.ok) return;
  assert.equal(official.record.status, 'active');
  assert.equal(clampTtlDays('closure', 300), 90);
  assert.equal(clampTtlDays('closure', 0), 1);
});

test('partitionConditions and summarizeRouteConditions distinguish official, community, unknown, expired, and superseded', () => {
  // Empty -> unknown
  assert.equal(summarizeRouteConditions([], NOW_MS).overallStatus, 'unknown');

  const oldObs = buildConditionRecord(
    {
      routeId: 'r1',
      location: { lat: 34.01, lng: -112.01 },
      sourceType: 'community_observation',
      category: 'obstacle',
      severity: 'hazard',
      summary: 'Downed tree at MP 5',
      details: 'Blocking half the lane.',
      ttlDays: 7,
    },
    { userId: 'u1', moderation: { supported: true, isTrusted: true, isAdmin: false } },
    { id: 'c1', nowIso: '2026-12-23T12:00:00.000Z' },
  );
  assert.equal(oldObs.ok, true);
  if (!oldObs.ok) return;

  // Fresh correction supersedes c1
  const correction = buildConditionRecord(
    {
      routeId: 'r1',
      location: { lat: 34.01, lng: -112.01 },
      sourceType: 'community_observation',
      category: 'clear',
      severity: 'clear',
      summary: 'Downed tree cleared at MP 5',
      details: 'Crew removed the tree this morning.',
      supersedesId: 'c1',
      ttlDays: 7,
    },
    { userId: 'u2', moderation: { supported: true, isTrusted: true, isAdmin: false } },
    { id: 'c2', nowIso: NOW_ISO },
  );
  assert.equal(correction.ok, true);
  if (!correction.ok) return;

  // Expired report excluded from fresh active summary
  const expired = buildConditionRecord(
    {
      routeId: 'r1',
      location: { lat: 34.02, lng: -112.02 },
      sourceType: 'community_observation',
      category: 'weather',
      severity: 'caution',
      summary: 'Light snow last week',
      details: 'Should be expired.',
      ttlDays: 2,
    },
    { userId: 'u1', moderation: { supported: true, isTrusted: true, isAdmin: false } },
    { id: 'c3', nowIso: '2026-12-10T12:00:00.000Z' },
  );
  assert.equal(expired.ok, true);
  if (!expired.ok) return;
  assert.equal(isConditionExpired(expired.record, NOW_MS), true);
  assert.equal(isConditionFresh(expired.record, NOW_MS), false);

  const communitySummary = summarizeRouteConditions([oldObs.record, correction.record, expired.record], NOW_MS);
  assert.equal(communitySummary.overallStatus, 'community_observation');
  assert.equal(communitySummary.freshCount, 1); // only correction is active & unsuperseded
  assert.equal(communitySummary.expiredCount, 1);

  const part = partitionConditions([oldObs.record, correction.record, expired.record], NOW_MS);
  assert.equal(part.supersededIds.has('c1'), true);
  assert.equal(part.fresh[0].id, 'c2');
  assert.equal(part.history.length, 2);

  // Adding active official restriction promotes overall status to official_restriction
  const official = buildConditionRecord(
    {
      routeId: 'r1',
      location: { lat: 34.03, lng: -112.03 },
      sourceType: 'official_restriction',
      category: 'closure',
      severity: 'closure',
      summary: 'Official highway gate closure',
      details: 'Per ADOT 511.',
      sourceRef: 'ADOT 511',
      ttlDays: 14,
    },
    { userId: 'admin', moderation: { supported: true, isTrusted: true, isAdmin: true } },
    { id: 'c4', nowIso: NOW_ISO },
  );
  assert.equal(official.ok, true);
  if (!official.ok) return;

  const officialSummary = summarizeRouteConditions([oldObs.record, correction.record, official.record], NOW_MS);
  assert.equal(officialSummary.overallStatus, 'official_restriction');
  assert.equal(officialSummary.officialCount, 1);
  assert.equal(officialSummary.closureCount, 1);
});

test('conditions migration 20261224000300 exists with RLS/triggers and rollback lives outside migrations/', () => {
  const migrationPath = 'supabase/migrations/20261224000300_route_conditions.sql';
  const rollbackPath = 'supabase/rollbacks/20261224000300_route_conditions.rollback.sql';

  assert.equal(existsSync(migrationPath), true);
  assert.equal(existsSync(rollbackPath), true);

  const sql = readFileSync(migrationPath, 'utf8');
  assert.match(sql, /create table if not exists public\.route_conditions/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /official_restriction/);
  assert.match(sql, /community_observation/);
  assert.match(sql, /pending_review/);
  assert.match(sql, /route_conditions_actor_flags/);
  assert.match(sql, /moderate_route_condition/);
  assert.match(sql, /resolve_route_condition/);

  const rollbackSql = readFileSync(rollbackPath, 'utf8');
  assert.match(rollbackSql, /drop table if exists public\.route_conditions/i);
  assert.match(rollbackSql, /drop function if exists public\.list_pending_route_conditions\(integer\)/i);

  // Reviewer notes and reviewer IDs must NOT be readable via public/anon/authenticated SELECT,
  // and default table privileges (including UPDATE/DELETE) are revoked with no later UPDATE/DELETE grants.
  const revokeMatch = sql.match(/revoke all on table public\.route_conditions from public, anon, authenticated\s*;/i);
  assert.ok(revokeMatch, 'Expected REVOKE ALL ON TABLE public.route_conditions FROM public, anon, authenticated');
  const afterRevoke = sql.slice(revokeMatch.index + revokeMatch[0].length);
  assert.doesNotMatch(
    afterRevoke,
    /grant\s+[^;]*\b(?:update|delete)\b[^;]*\bon\s+(?:table\s+)?public\.route_conditions\b/i,
  );
  const grantMatch = sql.match(/grant select\s*\(([\s\S]*?)\)\s*on public\.route_conditions to anon, authenticated/i);
  assert.ok(grantMatch, 'Expected column-level SELECT grant on public.route_conditions');
  assert.doesNotMatch(grantMatch[1], /\bmoderation_note\b/i);
  assert.doesNotMatch(grantMatch[1], /\breviewed_by\b/i);
  assert.doesNotMatch(grantMatch[1], /\breviewed_at\b/i);

  // Admin-only pending review RPC includes reviewer fields and revokes public/anon execute
  assert.match(sql, /create or replace function public\.list_pending_route_conditions/i);
  assert.match(sql, /revoke execute on function public\.list_pending_route_conditions\(integer\) from public, anon/i);
});

test('public condition queries exclude reviewer fields and Moderation.tsx provides condition review workflow', () => {
  const publicCols = PUBLIC_CONDITION_COLUMNS.split(',').map((c) => c.trim());
  assert.equal(publicCols.includes('moderation_note'), false);
  assert.equal(publicCols.includes('reviewed_by'), false);
  assert.equal(publicCols.includes('reviewed_at'), false);
  assert.equal(publicCols.includes('summary'), true);
  assert.equal(publicCols.includes('status'), true);

  const backend = readFileSync('src/lib/routeConditionsBackend.ts', 'utf8');
  assert.match(backend, /\.select\(PUBLIC_CONDITION_COLUMNS\)/);
  assert.match(backend, /includeReviewerMeta:\s*false/);
  assert.match(backend, /list_pending_route_conditions/);
  assert.match(backend, /includeReviewerMeta:\s*true/);
  assert.doesNotMatch(backend, /\.select\(\s*'[^']*moderation_note/i);
  assert.doesNotMatch(backend, /\.select\(\s*'[^']*reviewed_by/i);

  const panel = readFileSync('src/components/RouteConditionsPanel.tsx', 'utf8');
  assert.match(panel, /moderation\.isAdmin && cond\.moderationNote/);

  const modPage = readFileSync('src/pages/Moderation.tsx', 'utf8');
  assert.match(modPage, /loadPendingRouteConditions/);
  assert.match(modPage, /moderateRouteConditionById/);
  assert.match(modPage, /Pending condition reports/);
  assert.match(modPage, /<ConditionPhotoGallery[^>]*urls=\{cond\.photoUrls\}[\s\S]{0,190}requireOptIn/);
  assert.match(modPage, /Reviewer note for condition/);
  assert.match(modPage, /handleModerateCondition\(cond,\s*'approve'\)/);
  assert.match(modPage, /handleModerateCondition\(cond,\s*'reject'\)/);
  assert.match(modPage, /handleModerateCondition\(cond,\s*'expire'\)/);
});
