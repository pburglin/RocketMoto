// Deterministic offline fresh SQL generator for EMPTY Supabase databases only.
// Usage:
//   node scripts/bootstrap-fresh.mjs                  # writes SQL to stdout
//   node scripts/bootstrap-fresh.mjs --out fresh.sql  # writes SQL to file
//   node scripts/bootstrap-fresh.mjs --list           # writes JSON manifest to stdout

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = path.resolve(SCRIPT_DIR, '..', 'supabase', 'migrations');

export const SKIPPED_MIGRATIONS = new Map([
  [
    '20250221022247_stark_pond.sql',
    'Superseded by 20250221054257_precious_mode.sql (conflicting get_routes_within_distance return type).',
  ],
  [
    '20250223043556_add_leaderboard_functions.sql',
    'Unused legacy leaderboard RPCs requiring the http extension and http_get().',
  ],
]);

export const POLICY_TRANSFORM_MIGRATIONS = new Set([
  '20250220014037_steep_shadow.sql',
  '20250220014530_dusty_bonus.sql',
]);

const INVALID_DROP_POLICY_RE =
  /^([ \t]*)ALTER[ \t]+TABLE[ \t]+((?:"[^"]+"|[a-zA-Z_][a-zA-Z0-9_]*)(?:\.(?:"[^"]+"|[a-zA-Z_][a-zA-Z0-9_]*))?)[ \t]+DROP[ \t]+POLICY[ \t]+IF[ \t]+EXISTS[ \t]+("[^"]+");/gim;

/**
 * Normalizes line endings to LF for deterministic output across platforms.
 */
export function normalizeNewlines(sql) {
  return sql.replace(/\r\n?/g, '\n');
}

/**
 * Deterministic ASCII code-unit sort (locale-independent).
 */
export function compareFilenames(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Converts invalid PostgreSQL syntax:
 *   ALTER TABLE t DROP POLICY IF EXISTS "name";
 * into valid syntax:
 *   DROP POLICY IF EXISTS "name" ON t;
 */
export function transformInvalidDropPolicy(sql) {
  let count = 0;
  const output = normalizeNewlines(sql).replace(
    INVALID_DROP_POLICY_RE,
    (_match, indent, tableName, policyName) => {
      count += 1;
      return `${indent}DROP POLICY IF EXISTS ${policyName} ON ${tableName};`;
    },
  );
  return { sql: output, count };
}

/**
 * Comments out standalone top-level `BEGIN;` and `COMMIT;` statements so all
 * migrations execute atomically inside the single outer bootstrap transaction.
 * Ignores occurrences inside comments, single-quoted strings, and dollar-quoted blocks.
 */
export function stripTopLevelTransactionStatements(sql) {
  const input = normalizeNewlines(sql);
  const len = input.length;
  let i = 0;
  let blockCommentDepth = 0;
  let inLineComment = false;
  let inSingleQuote = false;
  let dollarTag = null;
  let out = '';
  let strippedCount = 0;

  while (i < len) {
    const ch = input[i];
    const next = i + 1 < len ? input[i + 1] : '';

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      i += 1;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === '/' && next === '*') {
        blockCommentDepth += 1;
        out += '/*';
        i += 2;
      } else if (ch === '*' && next === '/') {
        blockCommentDepth -= 1;
        out += '*/';
        i += 2;
      } else {
        out += ch;
        i += 1;
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        out += "''";
        i += 2;
      } else {
        out += ch;
        if (ch === "'") inSingleQuote = false;
        i += 1;
      }
      continue;
    }

    if (dollarTag !== null) {
      if (input.startsWith(dollarTag, i)) {
        out += dollarTag;
        i += dollarTag.length;
        dollarTag = null;
      } else {
        out += ch;
        i += 1;
      }
      continue;
    }

    // Top-level lexical transitions
    if (ch === '-' && next === '-') {
      inLineComment = true;
      out += '--';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      blockCommentDepth = 1;
      out += '/*';
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '$') {
      const rest = input.slice(i);
      const tagMatch = rest.match(/^\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        out += dollarTag;
        i += dollarTag.length;
        continue;
      }
    }

    // Check standalone top-level BEGIN; or COMMIT; at the start of a line
    if (i === 0 || input[i - 1] === '\n') {
      const lineEnd = input.indexOf('\n', i);
      const line = lineEnd === -1 ? input.slice(i) : input.slice(i, lineEnd);
      const txMatch = line.match(/^([ \t]*)(BEGIN|COMMIT)[ \t]*;([ \t]*(?:--.*)?)?$/i);
      if (txMatch) {
        strippedCount += 1;
        out += `${txMatch[1]}-- [bootstrap-fresh] stripped inner ${txMatch[2].toUpperCase()};${txMatch[3] ?? ''}`;
        i += line.length;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return { sql: out, strippedCount };
}

/**
 * Discovers migration files in sorted filename order.
 */
export function discoverMigrations(migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  return readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort(compareFilenames);
}

const EMPTY_DB_GUARD_SQL = `-- Guard: refuse to run against any non-empty public schema or populated auth.users.
DO $$
DECLARE
  v_existing text;
  v_auth_user_count bigint;
BEGIN
  SELECT string_agg(quote_ident(n.nspname) || '.' || quote_ident(c.relname), ', ' ORDER BY c.relname)
    INTO v_existing
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_depend d
      WHERE d.classid = 'pg_catalog.pg_class'::regclass
        AND d.objid = c.oid
        AND d.deptype = 'e'
    );

  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'Refusing fresh bootstrap: public schema is not empty (found: %). Run only on an EMPTY Supabase database.', v_existing;
  END IF;

  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM auth.users' INTO v_auth_user_count;
    IF v_auth_user_count > 0 THEN
      RAISE EXCEPTION 'Refusing fresh bootstrap: auth.users already contains % row(s). Run only on an EMPTY Supabase database.', v_auth_user_count;
    END IF;
  END IF;
END $$;`;

const PREREQUISITES_SQL = `-- Prerequisites: Supabase auth schema/functions, standard roles, extensions, and search_path.
SET LOCAL search_path = public, extensions;

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$
DECLARE
  v_missing text[] := ARRAY[]::text[];
  v_role text;
BEGIN
  IF to_regnamespace('auth') IS NULL THEN
    v_missing := array_append(v_missing, 'schema auth');
  END IF;
  IF to_regclass('auth.users') IS NULL THEN
    v_missing := array_append(v_missing, 'table auth.users');
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    v_missing := array_append(v_missing, 'function auth.uid()');
  END IF;
  IF to_regprocedure('auth.role()') IS NULL THEN
    v_missing := array_append(v_missing, 'function auth.role()');
  END IF;

  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = v_role) THEN
      v_missing := array_append(v_missing, 'role ' || v_role);
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'postgis') THEN
    v_missing := array_append(v_missing, 'extension postgis');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'uuid-ossp') THEN
    v_missing := array_append(v_missing, 'extension uuid-ossp');
  END IF;

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Missing Supabase prerequisites for fresh bootstrap: %', array_to_string(v_missing, ', ');
  END IF;
END $$;

GRANT USAGE ON SCHEMA public, extensions TO anon, authenticated, service_role;`;

const V1_LEAST_PRIVILEGE_GRANTS_SQL = `-- Explicit least-privilege grants for v1 base tables (no implicit default privileges).
-- Required on blank PostgreSQL/Supabase databases that lack legacy default grants.
-- Preserves all existing RLS policies and never expands public access.
--
-- public.users privacy model (RM-106 / 20261224000600_own_profile.sql):
--   Existing RLS policy "Users can read all profiles" on public.users uses USING (true).
--   To prevent exposing other riders' private location/preferences, anon and authenticated
--   receive SELECT ONLY on public identity columns (id, username, created_at, avatar_url).
--   Private fields (location, theme, distance_unit) are read exclusively through the
--   owner-only SECURITY DEFINER RPC public.current_rider_profile().
--   service_role retains SELECT on public.users (including private columns).
--   All v2 tables (route_stages, rider_ride_queue, leaderboard_demo_riders,
--   route_road_cache, moderation_admins, trusted_contributors, pending_submissions,
--   route_conditions, rider_trips, trip_shares, passport_checkins) already declare
--   explicit REVOKE/GRANT statements in their own migrations.
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
    GRANT SELECT (id, username, created_at, avatar_url) ON TABLE public.users TO anon, authenticated;
    GRANT INSERT (id, username) ON TABLE public.users TO authenticated;
    GRANT UPDATE (location, theme, distance_unit) ON TABLE public.users TO authenticated;
    GRANT SELECT ON TABLE public.users TO service_role;
  END IF;

  IF to_regclass('public.routes') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.routes FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.routes TO anon, authenticated;
    GRANT INSERT, UPDATE, DELETE ON TABLE public.routes TO authenticated;
  END IF;

  IF to_regclass('public.route_tags') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.route_tags FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.route_tags TO anon, authenticated;
    GRANT INSERT, UPDATE, DELETE ON TABLE public.route_tags TO authenticated;
  END IF;

  IF to_regclass('public.route_ratings') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.route_ratings FROM PUBLIC, anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.route_ratings TO authenticated;
  END IF;

  IF to_regclass('public.route_comments') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.route_comments FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.route_comments TO anon, authenticated;
    GRANT INSERT, UPDATE ON TABLE public.route_comments TO authenticated;
  END IF;

  IF to_regclass('public.route_photos') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.route_photos FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.route_photos TO anon, authenticated;
    GRANT INSERT, UPDATE ON TABLE public.route_photos TO authenticated;
  END IF;

  IF to_regclass('public.completed_routes') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.completed_routes FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.completed_routes TO anon, authenticated;
    GRANT INSERT, DELETE ON TABLE public.completed_routes TO authenticated;
  END IF;

  IF to_regclass('public.route_bookmarks') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.route_bookmarks FROM PUBLIC, anon, authenticated;
    GRANT SELECT, INSERT, DELETE ON TABLE public.route_bookmarks TO authenticated;
  END IF;

  IF to_regclass('public.route_reports') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.route_reports FROM PUBLIC, anon, authenticated;
    GRANT SELECT, INSERT ON TABLE public.route_reports TO authenticated;
  END IF;
END $$;`;

const V2_COMPLETENESS_CHECK_SQL = `-- Post-apply assertion: confirm required blank-v2 tables, columns, policies, RLS, and RPCs exist.
DO $$
DECLARE
  v_table text;
  v_missing text[] := ARRAY[]::text[];
  v_photo_blob_type text;
  v_rls_enabled boolean;
  v_required_tables text[] := ARRAY[
    'users',
    'routes',
    'route_tags',
    'route_ratings',
    'route_comments',
    'route_photos',
    'completed_routes',
    'route_bookmarks',
    'route_reports',
    'route_stages',
    'rider_ride_queue',
    'route_road_cache',
    'moderation_admins',
    'trusted_contributors',
    'pending_submissions',
    'route_conditions',
    'rider_trips',
    'trip_shares',
    'passport_checkins'
  ];
  v_required_columns text[][] := ARRAY[
    ARRAY['users', 'location'],
    ARRAY['users', 'theme'],
    ARRAY['users', 'distance_unit'],
    ARRAY['routes', 'search_vector'],
    ARRAY['routes', 'upvotes'],
    ARRAY['routes', 'downvotes'],
    ARRAY['routes', 'updated_at'],
    ARRAY['route_ratings', 'rating_type'],
    ARRAY['route_ratings', 'updated_at'],
    ARRAY['route_photos', 'photo_url'],
    ARRAY['route_photos', 'photo_blob']
  ];
  v_pair text[];
  v_required_policies text[][] := ARRAY[
    ARRAY['users', 'create_own_profile'],
    ARRAY['users', 'users_update_own_restrictive'],
    ARRAY['routes', 'delete_own_route'],
    ARRAY['route_tags', 'route_tags_anon_select_public_routes']
  ];
  v_required_procs text[] := ARRAY[
    'public.increment_route_rating(uuid,boolean)',
    'public.decrement_route_rating(uuid,boolean)',
    'public.update_route_rating(uuid,boolean,boolean)',
    'public.save_stage(uuid,jsonb)',
    'public.vote_stage(uuid,boolean)',
    'public.delete_stage(uuid)',
    'public.route_activity_timestamps()',
    'public.current_rider_profile()',
    'public.explore_routes_page(text,text[],text,double precision,double precision,text,boolean,double precision,double precision,integer,integer)',
    'public.moderation_status()',
    'public.resolve_route_condition(uuid)',
    'public.moderate_route_condition(uuid,text,text)',
    'public.list_pending_route_conditions(integer)',
    'public.create_trip_share(uuid,text,jsonb,boolean,timestamptz)',
    'public.revoke_trip_share(uuid)',
    'public.get_shared_trip(text)'
  ];
  v_proc text;
BEGIN
  FOREACH v_table IN ARRAY v_required_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      v_missing := array_append(v_missing, 'table public.' || v_table);
    ELSE
      SELECT c.relrowsecurity INTO v_rls_enabled
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = v_table;
      IF NOT COALESCE(v_rls_enabled, false) THEN
        v_missing := array_append(v_missing, 'RLS enabled on public.' || v_table);
      END IF;
    END IF;
  END LOOP;

  FOREACH v_pair SLICE 1 IN ARRAY v_required_columns LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = v_pair[1]
        AND column_name = v_pair[2]
    ) THEN
      v_missing := array_append(v_missing, 'column public.' || v_pair[1] || '.' || v_pair[2]);
    END IF;
  END LOOP;

  SELECT data_type INTO v_photo_blob_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'route_photos'
    AND column_name = 'photo_blob';
  IF v_photo_blob_type IS DISTINCT FROM 'text' THEN
    v_missing := array_append(v_missing, 'public.route_photos.photo_blob as text (got ' || COALESCE(v_photo_blob_type, 'missing') || ')');
  END IF;

  FOREACH v_pair SLICE 1 IN ARRAY v_required_policies LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND tablename = v_pair[1]
        AND policyname = v_pair[2]
    ) THEN
      v_missing := array_append(v_missing, 'policy ' || v_pair[2] || ' on public.' || v_pair[1]);
    END IF;
  END LOOP;

  FOREACH v_proc IN ARRAY v_required_procs LOOP
    IF to_regprocedure(v_proc) IS NULL THEN
      v_missing := array_append(v_missing, 'function ' || v_proc);
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'route_ratings'
      AND t.tgname = 'update_route_rating_counts_trigger'
      AND NOT t.tgisinternal
  ) THEN
    v_missing := array_append(v_missing, 'absence of legacy trigger update_route_rating_counts_trigger');
  END IF;

  -- Verify explicit least-privilege v1 grants (no private user column exposure, no anon access to private tables).
  FOREACH v_table IN ARRAY ARRAY['routes', 'route_tags', 'route_comments', 'route_photos', 'completed_routes'] LOOP
    IF NOT pg_catalog.has_table_privilege('anon', 'public.' || v_table, 'SELECT') THEN
      v_missing := array_append(v_missing, 'anon SELECT on public.' || v_table);
    END IF;
    IF NOT pg_catalog.has_table_privilege('authenticated', 'public.' || v_table, 'SELECT') THEN
      v_missing := array_append(v_missing, 'authenticated SELECT on public.' || v_table);
    END IF;
  END LOOP;

  FOREACH v_table IN ARRAY ARRAY['route_ratings', 'route_bookmarks', 'route_reports'] LOOP
    IF pg_catalog.has_table_privilege('anon', 'public.' || v_table, 'SELECT') THEN
      v_missing := array_append(v_missing, 'revoked anon SELECT on public.' || v_table);
    END IF;
    IF NOT pg_catalog.has_table_privilege('authenticated', 'public.' || v_table, 'SELECT') THEN
      v_missing := array_append(v_missing, 'authenticated SELECT on public.' || v_table);
    END IF;
  END LOOP;

  IF NOT pg_catalog.has_column_privilege('anon', 'public.users', 'id', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('anon', 'public.users', 'username', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('anon', 'public.users', 'created_at', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('anon', 'public.users', 'avatar_url', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.users', 'avatar_url', 'SELECT') THEN
    v_missing := array_append(v_missing, 'anon/authenticated SELECT on public.users(id,username,created_at,avatar_url)');
  END IF;

  IF pg_catalog.has_column_privilege('anon', 'public.users', 'location', 'SELECT')
     OR pg_catalog.has_column_privilege('anon', 'public.users', 'theme', 'SELECT')
     OR pg_catalog.has_column_privilege('anon', 'public.users', 'distance_unit', 'SELECT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.users', 'location', 'SELECT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.users', 'theme', 'SELECT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.users', 'distance_unit', 'SELECT') THEN
    v_missing := array_append(v_missing, 'revoked SELECT on private public.users columns(location,theme,distance_unit)');
  END IF;

  IF NOT pg_catalog.has_table_privilege('service_role', 'public.users', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('service_role', 'public.users', 'location', 'SELECT') THEN
    v_missing := array_append(v_missing, 'service_role SELECT on public.users');
  END IF;

  IF to_regprocedure('public.current_rider_profile()') IS NOT NULL THEN
    IF pg_catalog.has_function_privilege('anon', 'public.current_rider_profile()', 'EXECUTE') THEN
      v_missing := array_append(v_missing, 'revoked anon EXECUTE on public.current_rider_profile()');
    END IF;
    IF NOT pg_catalog.has_function_privilege('authenticated', 'public.current_rider_profile()', 'EXECUTE') THEN
      v_missing := array_append(v_missing, 'authenticated EXECUTE on public.current_rider_profile()');
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname = 'current_rider_profile'
        AND p.prosecdef
        AND ('search_path=' = ANY(COALESCE(p.proconfig, ARRAY[]::text[]))
             OR 'search_path=""' = ANY(COALESCE(p.proconfig, ARRAY[]::text[])))
    ) THEN
      v_missing := array_append(v_missing, 'public.current_rider_profile() SECURITY DEFINER with empty search_path');
    END IF;
  END IF;

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Fresh bootstrap completeness check failed: %', array_to_string(v_missing, ', ');
  END IF;
END $$;`;

/**
 * Builds the deterministic single-transaction SQL script to bootstrap an EMPTY Supabase database.
 */
export function buildBootstrapSql(options = {}) {
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const files = discoverMigrations(migrationsDir);

  const applied = [];
  const skipped = [];
  const transformed = [];
  const sections = [];

  for (const file of files) {
    if (SKIPPED_MIGRATIONS.has(file)) {
      const reason = SKIPPED_MIGRATIONS.get(file);
      skipped.push({ file, reason });
      sections.push(`-- [skipped] ${file}: ${reason}`);
      continue;
    }

    const rawSql = readFileSync(path.join(migrationsDir, file), 'utf8');
    let body = normalizeNewlines(rawSql);

    if (POLICY_TRANSFORM_MIGRATIONS.has(file)) {
      const policyResult = transformInvalidDropPolicy(body);
      body = policyResult.sql;
      transformed.push({ file, count: policyResult.count });
    }

    const txResult = stripTopLevelTransactionStatements(body);
    body = txResult.sql.trimEnd();

    applied.push(file);

    const headerNotes = [];
    if (POLICY_TRANSFORM_MIGRATIONS.has(file)) {
      const info = transformed[transformed.length - 1];
      headerNotes.push(`transformed ${info.count} DROP POLICY statement(s)`);
    }
    if (txResult.strippedCount > 0) {
      headerNotes.push(`stripped ${txResult.strippedCount} inner transaction statement(s)`);
    }
    const suffix = headerNotes.length > 0 ? ` (${headerNotes.join('; ')})` : '';

    sections.push(
      [
        `-- >>> migration: ${file}${suffix}`,
        'SET LOCAL search_path = public, extensions;',
        body,
        `-- <<< migration: ${file}`,
      ].join('\n'),
    );
  }

  const headerLines = [
    '-- ============================================================================',
    '-- RocketMoto v2 Fresh Database Bootstrap SQL',
    '-- Generated offline by scripts/bootstrap-fresh.mjs (deterministic output)',
    '-- Target: EMPTY Supabase PostgreSQL databases ONLY.',
    '-- Do NOT run on an existing or populated database.',
    `-- Applied migrations: ${applied.length} | Skipped: ${skipped.length} | Policy-transformed: ${transformed.length}`,
    '-- ============================================================================',
  ];

  const sql = [
    headerLines.join('\n'),
    '',
    'BEGIN;',
    '',
    EMPTY_DB_GUARD_SQL,
    '',
    PREREQUISITES_SQL,
    '',
    ...sections.flatMap((section) => [section, '']),
    V1_LEAST_PRIVILEGE_GRANTS_SQL,
    '',
    V2_COMPLETENESS_CHECK_SQL,
    '',
    "NOTIFY pgrst, 'reload schema';",
    '',
    'COMMIT;',
    '',
  ].join('\n');

  return { sql, applied, skipped, transformed };
}

function parseCliArgs(argv) {
  let outPath = null;
  let listOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') {
      const value = argv[i + 1];
      if (!value) throw new Error('Missing file path after --out');
      outPath = value;
      i += 1;
    } else if (arg === '--list') {
      listOnly = true;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true, outPath: null, listOnly: false };
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { help: false, outPath, listOnly };
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      'Usage: node scripts/bootstrap-fresh.mjs [--out <file>] [--list]\n' +
        'Generates a deterministic single-transaction SQL bootstrap script for EMPTY Supabase databases.\n',
    );
    return;
  }

  const result = buildBootstrapSql();
  if (args.listOnly) {
    process.stdout.write(
      `${JSON.stringify(
        {
          applied: result.applied,
          skipped: result.skipped,
          transformed: result.transformed,
        },
        null,
        2,
      )}\n`,
    );
    return;
  }

  if (args.outPath) {
    writeFileSync(args.outPath, result.sql, 'utf8');
    process.stderr.write(
      `Wrote ${result.sql.length} bytes (${result.applied.length} applied, ${result.skipped.length} skipped, ${result.transformed.length} transformed) to ${args.outPath}\n`,
    );
    return;
  }

  process.stdout.write(result.sql);
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
