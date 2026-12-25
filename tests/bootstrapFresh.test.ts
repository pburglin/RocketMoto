import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  POLICY_TRANSFORM_MIGRATIONS,
  SKIPPED_MIGRATIONS,
  buildBootstrapSql,
  stripTopLevelTransactionStatements,
  transformInvalidDropPolicy,
} from '../scripts/bootstrap-fresh.mjs';

test('transformInvalidDropPolicy converts invalid ALTER TABLE DROP POLICY syntax', () => {
  const input = [
    'ALTER TABLE routes DROP POLICY IF EXISTS "Routes are viewable by everyone";',
    '  alter table public.users drop policy if exists "Users can read all profiles";',
    'DROP POLICY IF EXISTS "Already valid" ON route_tags;',
  ].join('\r\n');

  const result = transformInvalidDropPolicy(input);
  assert.equal(result.count, 2);
  assert.equal(
    result.sql,
    [
      'DROP POLICY IF EXISTS "Routes are viewable by everyone" ON routes;',
      '  DROP POLICY IF EXISTS "Users can read all profiles" ON public.users;',
      'DROP POLICY IF EXISTS "Already valid" ON route_tags;',
    ].join('\n'),
  );
});

test('stripTopLevelTransactionStatements strips only standalone top-level BEGIN/COMMIT', () => {
  const input = [
    'begin;',
    'create table example(id int);',
    'do $$',
    'begin',
    '  perform 1;',
    'end $$;',
    "select 'begin;';",
    '/* nested /* comment',
    'commit;',
    '*/ still comment */',
    'commit; -- end migration',
  ].join('\n');

  const result = stripTopLevelTransactionStatements(input);
  assert.equal(result.strippedCount, 2);
  assert.match(result.sql, /^-- \[bootstrap-fresh\] stripped inner BEGIN;$/m);
  assert.match(result.sql, /^-- \[bootstrap-fresh\] stripped inner COMMIT; -- end migration$/m);
  assert.match(result.sql, /do \$\$\nbegin\n  perform 1;\nend \$\$;/);
  assert.match(result.sql, /select 'begin;';/);
  assert.match(result.sql, /\/\* nested \/\* comment\ncommit;\n\*\/ still comment \*\//);
});

test('buildBootstrapSql is deterministic and produces valid single-transaction output', () => {
  const first = buildBootstrapSql();
  const second = buildBootstrapSql();

  assert.equal(first.sql, second.sql);
  assert.deepEqual(first.applied, second.applied);
  assert.deepEqual(first.skipped, second.skipped);
  assert.deepEqual(first.transformed, second.transformed);

  // Skips exactly stark_pond and add_leaderboard_functions
  assert.deepEqual(
    first.skipped.map((entry) => entry.file),
    [...SKIPPED_MIGRATIONS.keys()],
  );
  assert.ok(!first.applied.includes('20250221022247_stark_pond.sql'));
  assert.ok(!first.applied.includes('20250223043556_add_leaderboard_functions.sql'));
  assert.ok(!first.sql.includes("http_get('https://nominatim"));
  assert.ok(!first.sql.includes('CREATE EXTENSION IF NOT EXISTS http;'));

  // Transforms only steep_shadow and dusty_bonus
  assert.deepEqual(
    first.transformed.map((entry) => entry.file),
    [...POLICY_TRANSFORM_MIGRATIONS],
  );
  const steep = first.transformed.find((t) => t.file === '20250220014037_steep_shadow.sql');
  const dusty = first.transformed.find((t) => t.file === '20250220014530_dusty_bonus.sql');
  assert.equal(steep?.count, 7);
  assert.equal(dusty?.count, 6);
  assert.doesNotMatch(first.sql, /ALTER\s+TABLE\s+\S+\s+DROP\s+POLICY\s+IF\s+EXISTS/i);

  // Outer transaction wraps guard -> prerequisites -> migrations -> v1 grants -> completeness check
  const beginIndex = first.sql.indexOf('\nBEGIN;\n');
  const guardIndex = first.sql.indexOf('Refusing fresh bootstrap: public schema is not empty');
  const prereqIndex = first.sql.indexOf('Missing Supabase prerequisites for fresh bootstrap');
  const firstMigrationIndex = first.sql.indexOf('-- >>> migration: 20250218035541_noisy_bread.sql');
  const grantsIndex = first.sql.indexOf('Explicit least-privilege grants for v1 base tables');
  const completenessIndex = first.sql.indexOf('Fresh bootstrap completeness check failed');
  const commitIndex = first.sql.lastIndexOf('\nCOMMIT;\n');

  assert.ok(beginIndex > 0, 'outer BEGIN must exist');
  assert.ok(guardIndex > beginIndex, 'empty-DB guard must run after BEGIN');
  assert.ok(prereqIndex > guardIndex, 'prerequisites check must run after empty-DB guard');
  assert.ok(firstMigrationIndex > prereqIndex, 'migrations must run after prerequisites');
  assert.ok(grantsIndex > firstMigrationIndex, 'v1 least-privilege grants must run after migrations');
  assert.ok(completenessIndex > grantsIndex, 'completeness check must run after v1 grants');
  assert.ok(commitIndex > completenessIndex, 'outer COMMIT must run last');

  // Guard checks both public schema emptiness and auth.users row count
  assert.match(first.sql, /auth\.users/);
  assert.match(first.sql, /auth\.uid\(\)/);
  assert.match(first.sql, /auth\.role\(\)/);
  assert.match(first.sql, /'anon',\s*'authenticated',\s*'service_role'/);
  assert.match(first.sql, /CREATE EXTENSION IF NOT EXISTS postgis;/);
  assert.match(first.sql, /CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/);
  assert.match(first.sql, /SET LOCAL search_path = public, extensions;/);

  // Completeness check verifies verified function signatures and photo_blob as text
  assert.match(
    first.sql,
    /public\.explore_routes_page\(text,text\[\],text,double precision,double precision,text,boolean,double precision,double precision,integer,integer\)/,
  );
  assert.match(
    first.sql,
    /public\.create_trip_share\(uuid,text,jsonb,boolean,timestamptz\)/,
  );
  assert.match(first.sql, /public\.route_photos\.photo_blob as text/);
  assert.match(first.sql, /update_route_rating_counts_trigger/);

  // No uncommented standalone top-level BEGIN; or COMMIT; between outer BEGIN and COMMIT
  const innerSql = first.sql.slice(beginIndex + '\nBEGIN;\n'.length, commitIndex);
  assert.doesNotMatch(innerSql, /^[ \t]*(?:BEGIN|COMMIT)[ \t]*;/im);
});

test('buildBootstrapSql emits explicit least-privilege v1 grants without default privileges or private user reads', () => {
  const { sql } = buildBootstrapSql();
  const grantsStart = sql.indexOf('Explicit least-privilege grants for v1 base tables');
  const grantsEnd = sql.indexOf('-- Post-apply assertion:');
  assert.ok(grantsStart > 0 && grantsEnd > grantsStart, 'grants block must precede completeness check');
  const grantsBlock = sql.slice(grantsStart, grantsEnd);

  // Never rely on implicit default privileges.
  assert.doesNotMatch(sql, /ALTER\s+DEFAULT\s+PRIVILEGES/i);
  assert.doesNotMatch(grantsBlock, /GRANT\s+ALL\b/i);
  assert.doesNotMatch(grantsBlock, /ALL\s+TABLES\s+IN\s+SCHEMA/i);

  // public.users: revoke all from PUBLIC/anon/authenticated, expose only public identity columns
  // (including avatar_url) for SELECT, owner insert/update columns only, preserve service_role SELECT.
  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.users FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT \(id, username, created_at, avatar_url\) ON TABLE public\.users TO anon, authenticated;/);
  assert.match(grantsBlock, /GRANT INSERT \(id, username\) ON TABLE public\.users TO authenticated;/);
  assert.match(grantsBlock, /GRANT UPDATE \(location, theme, distance_unit\) ON TABLE public\.users TO authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT ON TABLE public\.users TO service_role;/);
  assert.doesNotMatch(grantsBlock, /GRANT SELECT\s+ON TABLE public\.users\s+TO\s+(PUBLIC|anon|authenticated)\b/i);
  assert.doesNotMatch(grantsBlock, /GRANT SELECT \([^)]*(location|theme|distance_unit)[^)]*\) ON TABLE public\.users/i);

  // Completeness check validates 00600 current_rider_profile RPC, policy, avatar_url, and service_role SELECT.
  assert.match(sql, /ARRAY\['users', 'users_update_own_restrictive'\]/);
  assert.match(sql, /'public\.current_rider_profile\(\)'/);
  assert.match(sql, /anon\/authenticated SELECT on public\.users\(id,username,created_at,avatar_url\)/);
  assert.match(sql, /service_role SELECT on public\.users/);
  assert.match(sql, /revoked anon EXECUTE on public\.current_rider_profile\(\)/);
  assert.match(sql, /authenticated EXECUTE on public\.current_rider_profile\(\)/);
  assert.match(sql, /SECURITY DEFINER with empty search_path/);

  // Publicly readable v1 catalog/activity tables under invoker RLS.
  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.routes FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT ON TABLE public\.routes TO anon, authenticated;/);
  assert.match(grantsBlock, /GRANT INSERT, UPDATE, DELETE ON TABLE public\.routes TO authenticated;/);

  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.route_tags FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT ON TABLE public\.route_tags TO anon, authenticated;/);
  assert.match(grantsBlock, /GRANT INSERT, UPDATE, DELETE ON TABLE public\.route_tags TO authenticated;/);

  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.route_comments FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT ON TABLE public\.route_comments TO anon, authenticated;/);
  assert.match(grantsBlock, /GRANT INSERT, UPDATE ON TABLE public\.route_comments TO authenticated;/);

  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.route_photos FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT ON TABLE public\.route_photos TO anon, authenticated;/);
  assert.match(grantsBlock, /GRANT INSERT, UPDATE ON TABLE public\.route_photos TO authenticated;/);

  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.completed_routes FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT ON TABLE public\.completed_routes TO anon, authenticated;/);
  assert.match(grantsBlock, /GRANT INSERT, DELETE ON TABLE public\.completed_routes TO authenticated;/);

  // Private/per-rider v1 tables: zero anon grants.
  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.route_ratings FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.route_ratings TO authenticated;/);

  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.route_bookmarks FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT, INSERT, DELETE ON TABLE public\.route_bookmarks TO authenticated;/);

  assert.match(grantsBlock, /REVOKE ALL ON TABLE public\.route_reports FROM PUBLIC, anon, authenticated;/);
  assert.match(grantsBlock, /GRANT SELECT, INSERT ON TABLE public\.route_reports TO authenticated;/);

  // Completeness check verifies column/table privilege boundaries.
  assert.match(sql, /revoked SELECT on private public\.users columns\(location,theme,distance_unit\)/);
  assert.match(sql, /revoked anon SELECT on public\./);
});

test('buildBootstrapSql discovers upcoming migrations dynamically and scopes transforms strictly', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rm-bootstrap-fresh-'));
  try {
    writeFileSync(
      path.join(dir, '20250220014037_steep_shadow.sql'),
      'ALTER TABLE routes DROP POLICY IF EXISTS "A";\n',
      'utf8',
    );
    writeFileSync(
      path.join(dir, '20250220999999_other_file.sql'),
      'ALTER TABLE routes DROP POLICY IF EXISTS "LeaveMeAlone";\n',
      'utf8',
    );
    writeFileSync(
      path.join(dir, '20250221022247_stark_pond.sql'),
      'SELECT 1;\n',
      'utf8',
    );
    writeFileSync(
      path.join(dir, '20261224000400_trips_and_passport.sql'),
      'BEGIN;\nSELECT 2;\nCOMMIT;\n',
      'utf8',
    );
    writeFileSync(
      path.join(dir, '20261224000500_leaderboard_pages.sql'),
      'BEGIN;\nCREATE FUNCTION public.leaderboard_pages_stub() RETURNS void LANGUAGE sql AS $$ SELECT; $$;\nCOMMIT;\n',
      'utf8',
    );

    const result = buildBootstrapSql({ migrationsDir: dir });

    assert.deepEqual(result.applied, [
      '20250220014037_steep_shadow.sql',
      '20250220999999_other_file.sql',
      '20261224000400_trips_and_passport.sql',
      '20261224000500_leaderboard_pages.sql',
    ]);
    assert.deepEqual(
      result.skipped.map((entry) => entry.file),
      ['20250221022247_stark_pond.sql'],
    );
    assert.deepEqual(result.transformed, [
      { file: '20250220014037_steep_shadow.sql', count: 1 },
    ]);

    // steep_shadow was transformed; other_file was NOT transformed
    assert.ok(result.sql.includes('DROP POLICY IF EXISTS "A" ON routes;'));
    assert.ok(result.sql.includes('ALTER TABLE routes DROP POLICY IF EXISTS "LeaveMeAlone";'));
    assert.ok(result.sql.includes('-- >>> migration: 20261224000500_leaderboard_pages.sql'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
