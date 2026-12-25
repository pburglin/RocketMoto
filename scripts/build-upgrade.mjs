// Deterministic offline upgrade SQL generator for existing RocketMoto v2 schema version 7 ONLY.
// Applies exact migrations 20261224000200 through 20261224000600 in order inside a single
// atomic transaction written to stdout.
//
// Usage:
//   node scripts/build-upgrade.mjs > upgrade-v7-to-v12.sql

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = path.resolve(SCRIPT_DIR, '..', 'supabase', 'migrations');

export const UPGRADE_MIGRATIONS = Object.freeze([
  '20261224000200_explore_bounds_and_clusters.sql',
  '20261224000300_route_conditions.sql',
  '20261224000400_trips_and_passport.sql',
  '20261224000500_leaderboard_pages.sql',
  '20261224000600_own_profile.sql',
]);

/**
 * Normalizes line endings to LF for deterministic output across platforms.
 */
export function normalizeNewlines(sql) {
  return sql.replace(/\r\n?/g, '\n');
}

/**
 * Checks whether a SQL slice contains only whitespace and comments.
 */
function isOnlyWhitespaceOrComments(slice) {
  const len = slice.length;
  let i = 0;

  while (i < len) {
    const ch = slice[i];
    const next = i + 1 < len ? slice[i + 1] : '';

    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i += 1;
      continue;
    }

    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && slice[i] !== '\n') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < len && depth > 0) {
        if (slice[i] === '/' && i + 1 < len && slice[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (slice[i] === '*' && i + 1 < len && slice[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      if (depth !== 0) return false;
      continue;
    }

    return false;
  }

  return true;
}

/**
 * Scans SQL at top level (ignoring comments, single-quoted strings, and dollar-quoted blocks)
 * and locates standalone `BEGIN;` / `COMMIT;` statements.
 */
function findTopLevelTransactionLines(input) {
  const len = input.length;
  const matches = [];
  let i = 0;
  let blockCommentDepth = 0;
  let inLineComment = false;
  let inSingleQuote = false;
  let dollarTag = null;

  while (i < len) {
    const ch = input[i];
    const next = i + 1 < len ? input[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      i += 1;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === '/' && next === '*') {
        blockCommentDepth += 1;
        i += 2;
      } else if (ch === '*' && next === '/') {
        blockCommentDepth -= 1;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 2;
      } else {
        if (ch === "'") inSingleQuote = false;
        i += 1;
      }
      continue;
    }

    if (dollarTag !== null) {
      if (input.startsWith(dollarTag, i)) {
        i += dollarTag.length;
        dollarTag = null;
      } else {
        i += 1;
      }
      continue;
    }

    // Check standalone top-level BEGIN; or COMMIT; at the start of a line
    if (i === 0 || input[i - 1] === '\n') {
      const lineEnd = input.indexOf('\n', i);
      const end = lineEnd === -1 ? len : lineEnd;
      const line = input.slice(i, end);
      const txMatch = line.match(/^([ \t]*)(BEGIN|COMMIT)[ \t]*;([ \t]*(?:--.*)?)?$/i);
      if (txMatch) {
        matches.push({
          start: i,
          end,
          indent: txMatch[1],
          keyword: txMatch[2].toUpperCase(),
          trailing: txMatch[3] ?? '',
        });
        i = end;
        continue;
      }
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      blockCommentDepth = 1;
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      i += 1;
      continue;
    }
    if (ch === '$') {
      const rest = input.slice(i);
      const tagMatch = rest.match(/^\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        i += dollarTag.length;
        continue;
      }
    }

    i += 1;
  }

  return matches;
}

/**
 * Strips ONLY a migration's outer top-level BEGIN; / COMMIT; pair.
 * Throws on unmatched transaction statements, executable SQL outside the outer pair,
 * or unexpected extra top-level BEGIN; / COMMIT; statements inside the migration.
 */
export function stripOuterTransactionPair(sql, fileLabel = 'migration') {
  const input = normalizeNewlines(sql);
  const txLines = findTopLevelTransactionLines(input);

  if (txLines.length === 0) {
    return { sql: input, strippedOuterPair: false, strippedCount: 0 };
  }

  if (txLines.length !== 2) {
    throw new Error(
      `Expected either no transaction wrapper or a single outer BEGIN;/COMMIT; pair in ${fileLabel}, found ${txLines.length} top-level transaction statement(s).`,
    );
  }

  const [first, second] = txLines;
  if (first.keyword !== 'BEGIN' || second.keyword !== 'COMMIT') {
    throw new Error(
      `Expected outer BEGIN;/COMMIT; pair in ${fileLabel}, found ${first.keyword}; ... ${second.keyword};.`,
    );
  }

  if (!isOnlyWhitespaceOrComments(input.slice(0, first.start))) {
    throw new Error(`Unexpected SQL before outer BEGIN; in ${fileLabel}.`);
  }
  if (!isOnlyWhitespaceOrComments(input.slice(second.end))) {
    throw new Error(`Unexpected SQL after outer COMMIT; in ${fileLabel}.`);
  }

  const output =
    input.slice(0, first.start) +
    `${first.indent}-- [build-upgrade] stripped outer BEGIN;${first.trailing}` +
    input.slice(first.end, second.start) +
    `${second.indent}-- [build-upgrade] stripped outer COMMIT;${second.trailing}` +
    input.slice(second.end);

  return { sql: output, strippedOuterPair: true, strippedCount: 2 };
}

const PRECONDITION_GUARDS_SQL = `-- Preconditions: existing RocketMoto v2 schema version 7 ONLY, PostGIS, moderation,
-- and NO partial or prior install of versions 8-12 (20261224000200-20261224000600).
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public, extensions;

DO $$
DECLARE
  v_missing text[] := ARRAY[]::text[];
  v_present text[] := ARRAY[]::text[];
  v_role text;
  v_table text;
  v_pair text[];
  v_proc text;
  v_fn text;
  v_owner_comment constant text := 'owned_by:20261224000200_explore_bounds_and_clusters';
  v_required_prior_tables text[] := ARRAY[
    'users',
    'routes',
    'route_tags',
    'route_ratings',
    'route_comments',
    'route_photos',
    'completed_routes',
    'route_bookmarks',
    'route_stages',
    'rider_ride_queue',
    'route_road_cache'
  ];
  v_required_prior_columns text[][] := ARRAY[
    ARRAY['users', 'id'],
    ARRAY['users', 'username'],
    ARRAY['users', 'created_at'],
    ARRAY['users', 'avatar_url'],
    ARRAY['users', 'location'],
    ARRAY['users', 'theme'],
    ARRAY['users', 'distance_unit'],
    ARRAY['routes', 'id'],
    ARRAY['routes', 'title'],
    ARRAY['routes', 'description'],
    ARRAY['routes', 'start_point'],
    ARRAY['routes', 'end_point'],
    ARRAY['routes', 'distance'],
    ARRAY['routes', 'duration'],
    ARRAY['routes', 'created_by'],
    ARRAY['routes', 'created_at'],
    ARRAY['routes', 'updated_at'],
    ARRAY['routes', 'upvotes'],
    ARRAY['routes', 'downvotes'],
    ARRAY['route_ratings', 'updated_at']
  ];
  v_required_prior_procs text[] := ARRAY[
    'public.save_stage(uuid,jsonb)',
    'public.route_activity_timestamps()',
    'public.explore_routes_page(text,text[],text,double precision,double precision,text,boolean,double precision,double precision,integer,integer)'
  ];
  v_required_moderation_tables text[] := ARRAY[
    'moderation_admins',
    'trusted_contributors',
    'pending_submissions'
  ];
  v_required_moderation_procs text[] := ARRAY[
    'public.is_moderation_admin()',
    'public.is_trusted_contributor(uuid)',
    'public.moderation_status()',
    'public.submit_pending_contribution(text,uuid,jsonb)',
    'public.review_pending_submission(uuid,text,text)'
  ];
  v_required_postgis_procs text[] := ARRAY[
    'st_makepoint',
    'st_setsrid',
    'st_makeenvelope',
    'st_distance',
    'st_dwithin',
    'st_asgeojson',
    'st_x',
    'st_y'
  ];
  v_new_tables text[] := ARRAY[
    'route_conditions',
    'rider_trips',
    'trip_shares',
    'passport_checkins'
  ];
  v_new_procs text[] := ARRAY[
    'public.explore_routes_in_bounds(text,text[],text,double precision,double precision,text,boolean,double precision,double precision,double precision,double precision,double precision,double precision,integer,integer,boolean,integer)',
    'public.route_conditions_actor_flags()',
    'public.route_conditions_is_admin()',
    'public.route_conditions_photos_valid(jsonb)',
    'public.enforce_route_conditions_write()',
    'public.resolve_route_condition(uuid)',
    'public.moderate_route_condition(uuid,text,text)',
    'public.list_pending_route_conditions(integer)',
    'public.strip_private_notes_jsonb(jsonb)',
    'public.create_trip_share(uuid,text,jsonb,boolean,timestamptz)',
    'public.revoke_trip_share(uuid)',
    'public.get_shared_trip(text)',
    'public.set_rm302_303_updated_at()',
    'public.enforce_passport_checkins_moderation()',
    'public.leaderboard_routes_page(integer,integer,text)',
    'public.leaderboard_contributors_page(integer,integer)',
    'public.current_rider_profile()'
  ];
  v_new_policies text[][] := ARRAY[
    ARRAY['route_tags', 'route_tags_anon_select_public_routes'],
    ARRAY['users', 'users_update_own_restrictive']
  ];
  v_owned_00200_indexes text[] := ARRAY[
    'routes_start_point_gist_idx',
    'routes_created_at_id_idx',
    'routes_distance_id_idx',
    'routes_score_id_idx',
    'route_tags_route_lower_tag_idx',
    'completed_routes_user_route_idx',
    'route_bookmarks_user_route_idx',
    'route_ratings_user_route_idx'
  ];
BEGIN
  -- 1. Roles & Supabase Auth prerequisites
  IF to_regnamespace('auth') IS NULL THEN
    v_missing := array_append(v_missing, 'schema auth');
  END IF;
  IF to_regclass('auth.users') IS NULL THEN
    v_missing := array_append(v_missing, 'table auth.users');
  END IF;
  IF to_regprocedure('auth.uid()') IS NULL THEN
    v_missing := array_append(v_missing, 'function auth.uid()');
  END IF;
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = v_role) THEN
      v_missing := array_append(v_missing, 'role ' || v_role);
    END IF;
  END LOOP;

  -- 2. Prior v1 + v2 schema through version 6 (20261223000400_explore_page)
  FOREACH v_table IN ARRAY v_required_prior_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      v_missing := array_append(v_missing, 'table public.' || v_table);
    END IF;
  END LOOP;

  FOREACH v_pair SLICE 1 IN ARRAY v_required_prior_columns LOOP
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

  FOREACH v_proc IN ARRAY v_required_prior_procs LOOP
    IF to_regprocedure(v_proc) IS NULL THEN
      v_missing := array_append(v_missing, 'function ' || v_proc);
    END IF;
  END LOOP;

  -- 3. PostGIS extension and required spatial functions
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'postgis') THEN
    v_missing := array_append(v_missing, 'extension postgis');
  END IF;
  IF to_regtype('geometry') IS NULL THEN
    v_missing := array_append(v_missing, 'type geometry (in search_path public, extensions)');
  END IF;
  IF to_regtype('geography') IS NULL THEN
    v_missing := array_append(v_missing, 'type geography (in search_path public, extensions)');
  END IF;
  FOREACH v_fn IN ARRAY v_required_postgis_procs LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname IN ('public', 'extensions')
        AND p.proname = v_fn
    ) THEN
      v_missing := array_append(v_missing, 'PostGIS function ' || v_fn);
    END IF;
  END LOOP;

  -- 4. Moderation (version 7 / 20261224000100_first_contribution_moderation)
  FOREACH v_table IN ARRAY v_required_moderation_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      v_missing := array_append(v_missing, 'moderation table public.' || v_table);
    END IF;
  END LOOP;
  FOREACH v_proc IN ARRAY v_required_moderation_procs LOOP
    IF to_regprocedure(v_proc) IS NULL THEN
      v_missing := array_append(v_missing, 'moderation function ' || v_proc);
    END IF;
  END LOOP;

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Refusing v7->v12 upgrade: missing required prerequisite(s): %', array_to_string(v_missing, ', ');
  END IF;

  -- 5. Refuse partial or already-applied installs of versions 8-12 (20261224000200-20261224000600)
  FOREACH v_table IN ARRAY v_new_tables LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      v_present := array_append(v_present, 'table public.' || v_table);
    END IF;
  END LOOP;

  FOREACH v_proc IN ARRAY v_new_procs LOOP
    IF to_regprocedure(v_proc) IS NOT NULL THEN
      v_present := array_append(v_present, 'function ' || v_proc);
    END IF;
  END LOOP;

  FOREACH v_pair SLICE 1 IN ARRAY v_new_policies LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND tablename = v_pair[1]
        AND policyname = v_pair[2]
    ) THEN
      v_present := array_append(v_present, 'policy ' || v_pair[2] || ' on public.' || v_pair[1]);
    END IF;
  END LOOP;

  FOREACH v_table IN ARRAY v_owned_00200_indexes LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL
       AND obj_description(to_regclass('public.' || v_table), 'pg_class') = v_owner_comment THEN
      v_present := array_append(v_present, 'owned index public.' || v_table);
    END IF;
  END LOOP;

  IF array_length(v_present, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Refusing v7->v12 upgrade: partial or prior install detected (found: %)', array_to_string(v_present, ', ');
  END IF;
END $$;`;

const POSTCONDITION_ASSERTIONS_SQL = `-- Postconditions: assert all upgraded objects, RLS, policies, triggers, and grants.
DO $$
DECLARE
  v_errors text[] := ARRAY[]::text[];
  v_table text;
  v_rls_enabled boolean;
  v_pair text[];
  v_proc text;
  v_col text;
  v_rls_tables text[] := ARRAY[
    'users',
    'route_conditions',
    'rider_trips',
    'trip_shares',
    'passport_checkins'
  ];
  v_required_policies text[][] := ARRAY[
    ARRAY['route_tags', 'route_tags_anon_select_public_routes'],
    ARRAY['route_conditions', 'route_conditions_read_public'],
    ARRAY['route_conditions', 'route_conditions_insert_own'],
    ARRAY['rider_trips', 'rider_trips_owner_select'],
    ARRAY['rider_trips', 'rider_trips_owner_insert'],
    ARRAY['rider_trips', 'rider_trips_owner_update'],
    ARRAY['rider_trips', 'rider_trips_owner_delete'],
    ARRAY['trip_shares', 'trip_shares_owner_select'],
    ARRAY['trip_shares', 'trip_shares_owner_insert'],
    ARRAY['trip_shares', 'trip_shares_owner_update'],
    ARRAY['trip_shares', 'trip_shares_owner_delete'],
    ARRAY['passport_checkins', 'passport_checkins_owner_select'],
    ARRAY['passport_checkins', 'passport_checkins_owner_insert'],
    ARRAY['passport_checkins', 'passport_checkins_owner_update'],
    ARRAY['passport_checkins', 'passport_checkins_owner_delete'],
    ARRAY['users', 'users_update_own_restrictive']
  ];
  v_required_triggers text[][] := ARRAY[
    ARRAY['route_conditions', 'trg_route_conditions_write'],
    ARRAY['rider_trips', 'trg_rider_trips_updated_at'],
    ARRAY['passport_checkins', 'trg_passport_checkins_updated_at'],
    ARRAY['passport_checkins', 'trg_passport_checkins_moderation_guard']
  ];
  v_required_procs text[] := ARRAY[
    'public.explore_routes_in_bounds(text,text[],text,double precision,double precision,text,boolean,double precision,double precision,double precision,double precision,double precision,double precision,integer,integer,boolean,integer)',
    'public.route_conditions_actor_flags()',
    'public.route_conditions_is_admin()',
    'public.route_conditions_photos_valid(jsonb)',
    'public.enforce_route_conditions_write()',
    'public.resolve_route_condition(uuid)',
    'public.moderate_route_condition(uuid,text,text)',
    'public.list_pending_route_conditions(integer)',
    'public.strip_private_notes_jsonb(jsonb)',
    'public.create_trip_share(uuid,text,jsonb,boolean,timestamptz)',
    'public.revoke_trip_share(uuid)',
    'public.get_shared_trip(text)',
    'public.set_rm302_303_updated_at()',
    'public.enforce_passport_checkins_moderation()',
    'public.leaderboard_routes_page(integer,integer,text)',
    'public.leaderboard_contributors_page(integer,integer)',
    'public.current_rider_profile()'
  ];
  v_invoker_procs text[] := ARRAY[
    'public.explore_routes_in_bounds(text,text[],text,double precision,double precision,text,boolean,double precision,double precision,double precision,double precision,double precision,double precision,integer,integer,boolean,integer)',
    'public.leaderboard_routes_page(integer,integer,text)',
    'public.leaderboard_contributors_page(integer,integer)'
  ];
  v_public_exec_procs text[] := ARRAY[
    'public.explore_routes_in_bounds(text,text[],text,double precision,double precision,text,boolean,double precision,double precision,double precision,double precision,double precision,double precision,integer,integer,boolean,integer)',
    'public.get_shared_trip(text)',
    'public.leaderboard_routes_page(integer,integer,text)',
    'public.leaderboard_contributors_page(integer,integer)'
  ];
  v_auth_only_exec_procs text[] := ARRAY[
    'public.route_conditions_actor_flags()',
    'public.resolve_route_condition(uuid)',
    'public.moderate_route_condition(uuid,text,text)',
    'public.list_pending_route_conditions(integer)',
    'public.create_trip_share(uuid,text,jsonb,boolean,timestamptz)',
    'public.revoke_trip_share(uuid)',
    'public.current_rider_profile()'
  ];
  v_private_owner_tables text[] := ARRAY[
    'rider_trips',
    'trip_shares',
    'passport_checkins'
  ];
  v_safe_condition_cols text[] := ARRAY[
    'id',
    'route_id',
    'lat',
    'lng',
    'source_type',
    'category',
    'severity',
    'summary',
    'details',
    'source_ref',
    'source_url',
    'photo_urls',
    'reported_at',
    'expires_at',
    'status',
    'supersedes_id',
    'created_by',
    'created_at',
    'updated_at'
  ];
  v_private_condition_cols text[] := ARRAY[
    'moderation_note',
    'reviewed_by',
    'reviewed_at'
  ];
BEGIN
  -- 1. Required tables exist with RLS enabled
  FOREACH v_table IN ARRAY v_rls_tables LOOP
    IF to_regclass('public.' || v_table) IS NULL THEN
      v_errors := array_append(v_errors, 'missing table public.' || v_table);
    ELSE
      SELECT c.relrowsecurity INTO v_rls_enabled
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = v_table;
      IF NOT COALESCE(v_rls_enabled, false) THEN
        v_errors := array_append(v_errors, 'RLS disabled on public.' || v_table);
      END IF;
    END IF;
  END LOOP;

  -- 2. Required policies exist (and users_update_own_restrictive is RESTRICTIVE)
  FOREACH v_pair SLICE 1 IN ARRAY v_required_policies LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_policies
      WHERE schemaname = 'public'
        AND tablename = v_pair[1]
        AND policyname = v_pair[2]
    ) THEN
      v_errors := array_append(v_errors, 'missing policy ' || v_pair[2] || ' on public.' || v_pair[1]);
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'users'
      AND policyname = 'users_update_own_restrictive'
      AND permissive = 'RESTRICTIVE'
  ) THEN
    v_errors := array_append(v_errors, 'policy users_update_own_restrictive must be RESTRICTIVE');
  END IF;

  -- 3. Required triggers exist
  FOREACH v_pair SLICE 1 IN ARRAY v_required_triggers LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_trigger t
      JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = v_pair[1]
        AND t.tgname = v_pair[2]
        AND NOT t.tgisinternal
    ) THEN
      v_errors := array_append(v_errors, 'missing trigger ' || v_pair[2] || ' on public.' || v_pair[1]);
    END IF;
  END LOOP;

  -- 4. Required functions exist and security attributes match
  FOREACH v_proc IN ARRAY v_required_procs LOOP
    IF to_regprocedure(v_proc) IS NULL THEN
      v_errors := array_append(v_errors, 'missing function ' || v_proc);
    END IF;
  END LOOP;

  FOREACH v_proc IN ARRAY v_invoker_procs LOOP
    IF to_regprocedure(v_proc) IS NOT NULL AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc p
      WHERE p.oid = to_regprocedure(v_proc)
        AND p.prosecdef
    ) THEN
      v_errors := array_append(v_errors, v_proc || ' must be SECURITY INVOKER');
    END IF;
  END LOOP;

  IF to_regprocedure('public.current_rider_profile()') IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    WHERE p.oid = to_regprocedure('public.current_rider_profile()')
      AND p.prosecdef
      AND ('search_path=' = ANY(COALESCE(p.proconfig, ARRAY[]::text[]))
           OR 'search_path=""' = ANY(COALESCE(p.proconfig, ARRAY[]::text[])))
  ) THEN
    v_errors := array_append(v_errors, 'public.current_rider_profile() must be SECURITY DEFINER with empty search_path');
  END IF;

  IF to_regprocedure('public.get_top_authors(integer)') IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    WHERE p.oid = to_regprocedure('public.get_top_authors(integer)')
      AND p.prosecdef
      AND ('search_path=' = ANY(COALESCE(p.proconfig, ARRAY[]::text[]))
           OR 'search_path=""' = ANY(COALESCE(p.proconfig, ARRAY[]::text[])))
  ) THEN
    v_errors := array_append(v_errors, 'public.get_top_authors(integer) must be SECURITY DEFINER with empty search_path');
  END IF;

  -- 5. Function execute grants
  FOREACH v_proc IN ARRAY v_public_exec_procs LOOP
    IF to_regprocedure(v_proc) IS NOT NULL THEN
      IF NOT pg_catalog.has_function_privilege('anon', v_proc, 'EXECUTE') THEN
        v_errors := array_append(v_errors, 'missing anon EXECUTE on ' || v_proc);
      END IF;
      IF NOT pg_catalog.has_function_privilege('authenticated', v_proc, 'EXECUTE') THEN
        v_errors := array_append(v_errors, 'missing authenticated EXECUTE on ' || v_proc);
      END IF;
    END IF;
  END LOOP;

  FOREACH v_proc IN ARRAY v_auth_only_exec_procs LOOP
    IF to_regprocedure(v_proc) IS NOT NULL THEN
      IF pg_catalog.has_function_privilege('anon', v_proc, 'EXECUTE') THEN
        v_errors := array_append(v_errors, 'anon must NOT have EXECUTE on ' || v_proc);
      END IF;
      IF NOT pg_catalog.has_function_privilege('authenticated', v_proc, 'EXECUTE') THEN
        v_errors := array_append(v_errors, 'missing authenticated EXECUTE on ' || v_proc);
      END IF;
    END IF;
  END LOOP;

  IF to_regprocedure('public.strip_private_notes_jsonb(jsonb)') IS NOT NULL
     AND pg_catalog.has_function_privilege('anon', 'public.strip_private_notes_jsonb(jsonb)', 'EXECUTE') THEN
    v_errors := array_append(v_errors, 'anon must NOT have EXECUTE on public.strip_private_notes_jsonb(jsonb)');
  END IF;

  -- 6. Table & column grants (route_conditions)
  FOREACH v_col IN ARRAY v_safe_condition_cols LOOP
    IF NOT pg_catalog.has_column_privilege('anon', 'public.route_conditions', v_col, 'SELECT')
       OR NOT pg_catalog.has_column_privilege('authenticated', 'public.route_conditions', v_col, 'SELECT') THEN
      v_errors := array_append(v_errors, 'missing SELECT on public.route_conditions.' || v_col);
    END IF;
  END LOOP;

  FOREACH v_col IN ARRAY v_private_condition_cols LOOP
    IF pg_catalog.has_column_privilege('anon', 'public.route_conditions', v_col, 'SELECT')
       OR pg_catalog.has_column_privilege('authenticated', 'public.route_conditions', v_col, 'SELECT') THEN
      v_errors := array_append(v_errors, 'private column exposed: public.route_conditions.' || v_col);
    END IF;
  END LOOP;

  IF pg_catalog.has_table_privilege('anon', 'public.route_conditions', 'INSERT')
     OR pg_catalog.has_table_privilege('anon', 'public.route_conditions', 'UPDATE')
     OR pg_catalog.has_table_privilege('anon', 'public.route_conditions', 'DELETE') THEN
    v_errors := array_append(v_errors, 'anon must NOT write public.route_conditions');
  END IF;
  IF NOT pg_catalog.has_table_privilege('authenticated', 'public.route_conditions', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.route_conditions', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.route_conditions', 'DELETE') THEN
    v_errors := array_append(v_errors, 'authenticated must have INSERT only on public.route_conditions');
  END IF;

  -- 7. Table grants (rider_trips, trip_shares, passport_checkins)
  FOREACH v_table IN ARRAY v_private_owner_tables LOOP
    IF pg_catalog.has_table_privilege('anon', 'public.' || v_table, 'SELECT')
       OR pg_catalog.has_table_privilege('anon', 'public.' || v_table, 'INSERT')
       OR pg_catalog.has_table_privilege('anon', 'public.' || v_table, 'UPDATE')
       OR pg_catalog.has_table_privilege('anon', 'public.' || v_table, 'DELETE') THEN
      v_errors := array_append(v_errors, 'anon must NOT access public.' || v_table);
    END IF;
    IF NOT pg_catalog.has_table_privilege('authenticated', 'public.' || v_table, 'SELECT')
       OR NOT pg_catalog.has_table_privilege('authenticated', 'public.' || v_table, 'INSERT')
       OR NOT pg_catalog.has_table_privilege('authenticated', 'public.' || v_table, 'UPDATE')
       OR NOT pg_catalog.has_table_privilege('authenticated', 'public.' || v_table, 'DELETE') THEN
      v_errors := array_append(v_errors, 'missing authenticated CRUD on public.' || v_table);
    END IF;
  END LOOP;

  -- 8. Column-level privacy grants on public.users (RM-106 / 20261224000600)
  FOREACH v_col IN ARRAY ARRAY['id', 'username', 'created_at', 'avatar_url'] LOOP
    IF NOT pg_catalog.has_column_privilege('anon', 'public.users', v_col, 'SELECT')
       OR NOT pg_catalog.has_column_privilege('authenticated', 'public.users', v_col, 'SELECT') THEN
      v_errors := array_append(v_errors, 'missing anon/authenticated SELECT on public.users.' || v_col);
    END IF;
  END LOOP;

  FOREACH v_col IN ARRAY ARRAY['location', 'theme', 'distance_unit'] LOOP
    IF pg_catalog.has_column_privilege('anon', 'public.users', v_col, 'SELECT')
       OR pg_catalog.has_column_privilege('authenticated', 'public.users', v_col, 'SELECT') THEN
      v_errors := array_append(v_errors, 'private column exposed: public.users.' || v_col);
    END IF;
  END LOOP;

  IF pg_catalog.has_table_privilege('anon', 'public.users', 'UPDATE') THEN
    v_errors := array_append(v_errors, 'anon must NOT UPDATE public.users');
  END IF;

  IF NOT pg_catalog.has_table_privilege('service_role', 'public.users', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('service_role', 'public.users', 'location', 'SELECT') THEN
    v_errors := array_append(v_errors, 'service_role must retain SELECT on public.users');
  END IF;

  IF array_length(v_errors, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Upgrade postcondition check failed: %', array_to_string(v_errors, ', ');
  END IF;
END $$;`;

/**
 * Builds the deterministic single-transaction upgrade SQL from v2 schema version 7
 * through version 12 using exact migrations 20261224000200-20261224000600.
 */
export function buildUpgradeSql(options = {}) {
  const migrationsDir = options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const applied = [];
  const stripped = [];
  const sections = [];

  for (const file of UPGRADE_MIGRATIONS) {
    const rawSql = readFileSync(path.join(migrationsDir, file), 'utf8');
    const txResult = stripOuterTransactionPair(rawSql, file);
    const body = txResult.sql.trimEnd();

    applied.push(file);
    stripped.push({
      file,
      strippedOuterPair: txResult.strippedOuterPair,
      strippedCount: txResult.strippedCount,
    });

    const suffix = txResult.strippedOuterPair
      ? ' (stripped outer BEGIN/COMMIT pair)'
      : ' (no outer BEGIN/COMMIT wrapper)';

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
    '-- RocketMoto v2 Upgrade SQL (schema version 7 -> version 12)',
    '-- Generated offline by scripts/build-upgrade.mjs (deterministic output)',
    '-- Target: Existing RocketMoto v2 databases at schema version 7 ONLY',
    '--         (20261222000100 through 20261224000100 already installed).',
    '-- Scope: Applies exact migrations 20261224000200 through 20261224000600.',
    '-- Safety: Single atomic transaction, lock timeout, strict preconditions,',
    '--         no partial installs, postcondition assertions, schema reload.',
    '-- ============================================================================',
  ];

  const sql = [
    headerLines.join('\n'),
    '',
    'BEGIN;',
    '',
    PRECONDITION_GUARDS_SQL,
    '',
    ...sections.flatMap((section) => [section, '']),
    POSTCONDITION_ASSERTIONS_SQL,
    '',
    "NOTIFY pgrst, 'reload schema';",
    '',
    'COMMIT;',
    '',
  ].join('\n');

  return { sql, applied, stripped };
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    process.stdout.write(
      'Usage: node scripts/build-upgrade.mjs\n' +
        'Writes a deterministic single-transaction upgrade SQL script (v7 -> v12) to stdout.\n',
    );
    return;
  }
  if (args.length > 0) {
    throw new Error(`Unknown argument(s): ${args.join(' ')}`);
  }

  const { sql } = buildUpgradeSql();
  process.stdout.write(sql);
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
