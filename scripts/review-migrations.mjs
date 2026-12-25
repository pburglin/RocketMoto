#!/usr/bin/env node
/**
 * Disposable PostgreSQL (PGlite) verification harness for additive migrations:
 *   - 20261224000200_explore_bounds_and_clusters.sql (+ rollback)
 *   - 20261224000300_route_conditions.sql (+ rollback, tested without and with 20261224000100 moderation)
 *   - 20261224000400_trips_and_passport.sql (+ rollback)
 *
 * Scope & safety:
 *   - Runs strictly against in-memory disposable PGlite WASM instances.
 *   - Never reads .env, credentials, or rider records; makes zero network calls or git/live DB writes.
 *   - Reuses the migration-loading convention from scripts/test-migration.mjs and resolves
 *     @electric-sql/pglite (and @electric-sql/pglite-postgis with --postgis) from RM_PGLITE_DIR
 *     (a node_modules directory), an optional positional path, or
 *     /tmp/rocketmoto-review/node_modules.
 *
 * Usage:
 *   node scripts/review-migrations.mjs [pglite-module-or-dir] [--postgis] [--json <out.json>] [--skip-bench]
 *   RM_PGLITE_DIR=/path/to/node_modules node scripts/review-migrations.mjs --postgis
 *
 * PostGIS & GoTrue stand-in limitations (documented in stdout and JSON output):
 *   1. `auth.uid()` reads `nullif(current_setting('app.rider', true), '')::uuid` instead of GoTrue JWT claims
 *      (in both stand-in and --postgis modes).
 *   2. In default stand-in mode, `extensions.geometry` and `extensions.geography` are PostgreSQL domains
 *      over built-in `point`, and an in-memory SQL rewrite strips `CREATE EXTENSION IF NOT EXISTS postgis;`
 *      and maps `geometry(Point, 4326)` -> `geometry` and `geometry(Polygon, 4326)` -> `box`.
 *   3. In --postgis mode, real `postgis` extension is installed in schema `extensions` via
 *      `@electric-sql/pglite-postgis`, all repo migrations execute verbatim with zero SQL rewrites,
 *      and only synthetic test fixture `point(x, y)` calls use `public.testpoint(lng, lat)`.
 *   4. In default stand-in mode, `extensions.&& (point, box)` delegates to PostgreSQL `point <@ box`
 *      and is NOT bound to `point_ops`, so EXPLAIN plans will NOT prove PostGIS R-tree GiST scans.
 *      Use --postgis to verify real PostGIS GiST index plans.
 *   5. In default stand-in mode, `extensions.st_distance` / `st_dwithin` use spherical Haversine
 *      (R = 6371008.8 m) rather than WGS84 spheroid calculations.
 *   6. Benchmark timings reflect single-threaded WASM PGlite, not hosted Supabase/PostgreSQL latency.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const DEFAULT_NODE_MODULES_DIR = '/tmp/rocketmoto-review/node_modules';
const DEFAULT_PGLITE_PATH = join(DEFAULT_NODE_MODULES_DIR, '@electric-sql', 'pglite', 'dist', 'index.js');
const MIGRATIONS_DIR = 'supabase/migrations';
const ROLLBACKS_DIR = 'supabase/rollbacks';

const RIDER_A = '00000000-0000-4000-8000-000000000001';
const RIDER_B = '00000000-0000-4000-8000-000000000002';
const RIDER_TRUSTED = '00000000-0000-4000-8000-000000000003';
const RIDER_ADMIN = '00000000-0000-4000-8000-000000000004';

const TUCSON_CENTER = { lat: 32.2226, lng: -110.9747 };
const TUCSON_BOUNDS = { south: 31.95, west: -111.35, north: 32.55, east: -110.55 };

const STANDINS_DOC = [
  'GoTrue: auth.uid() reads nullif(current_setting(\'app.rider\', true), \'\')::uuid instead of JWT claims.',
  'PostGIS types: extensions.geometry and extensions.geography are domains over PostgreSQL built-in point.',
  'In-memory DDL rewrite only: strips CREATE EXTENSION IF NOT EXISTS postgis; maps geometry(Point, 4326) -> geometry; maps geometry(Polygon, 4326) -> box.',
  'Spatial operator: extensions.&& (point, box) wraps built-in point <@ box; NOT bound to point_ops GiST opclass, so PostGIS R-tree index-scan verification requires --postgis.',
  'Distance: extensions.st_distance / st_dwithin use spherical Haversine (R = 6371008.8 m) rather than WGS84 spheroid.',
  'SRID/topology: no SRID enforcement, antimeridian geography splitting, or polygon validation.',
  'Benchmark: synthetic 10k timings reflect single-threaded WASM PGlite, not hosted PostgreSQL/Supabase latency.',
];

const POSTGIS_MODE_DOC = [
  'GoTrue: auth.uid() reads nullif(current_setting(\'app.rider\', true), \'\')::uuid instead of JWT claims.',
  'PostGIS: real extension postgis installed in schema extensions via @electric-sql/pglite-postgis.',
  'Migrations: executed verbatim with zero SQL rewrites.',
  'Fixtures: synthetic test route inserts use public.testpoint(lng, lat) defined as ST_SetSRID(ST_MakePoint(lng, lat), 4326).',
  'Benchmark: synthetic 10k timings reflect single-threaded WASM PGlite, not hosted PostgreSQL/Supabase latency.',
];

const SAFE_CONDITION_COLUMNS_LIST = [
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
  'updated_at',
];
const SAFE_CONDITION_COLUMNS = SAFE_CONDITION_COLUMNS_LIST.join(', ');
const PRIVATE_CONDITION_COLUMNS = ['moderation_note', 'reviewed_by', 'reviewed_at'];

const CAVEATS_FOR_REVIEW = [
  'passport_checkins is strictly owner-only by RLS and enforces trg_passport_checkins_moderation_guard so authenticated/anon callers cannot set moderation_status to approved or rejected.',
  'route_conditions_actor_flags() is SECURITY DEFINER and bridges to public.moderation_status() when installed; without 20261224000100 it fails closed to (false, false).',
];

function parseArgs(argv) {
  const envNodeModulesDir = process.env.RM_PGLITE_DIR?.trim() || null;
  let pglitePath = envNodeModulesDir
    ? join(envNodeModulesDir, '@electric-sql', 'pglite', 'dist', 'index.js')
    : DEFAULT_PGLITE_PATH;
  let jsonOut = null;
  let skipBench = false;
  let usePostgis = false;
  let positionalSeen = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--skip-bench') {
      skipBench = true;
    } else if (arg === '--postgis') {
      usePostgis = true;
    } else if (arg === '--json') {
      const next = argv[i + 1];
      if (!next) throw new Error('Expected file path after --json');
      jsonOut = next;
      i += 1;
    } else if (arg.startsWith('--json=')) {
      jsonOut = arg.slice('--json='.length);
      if (!jsonOut) throw new Error('Expected file path after --json=');
    } else if (!positionalSeen && !arg.startsWith('-')) {
      pglitePath = arg;
      positionalSeen = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { pglitePath, envNodeModulesDir, jsonOut, skipBench, usePostgis };
}

function readPackageVersion(entryPath) {
  try {
    const pkgPath = resolve(dirname(entryPath), '..', 'package.json');
    if (!existsSync(pkgPath)) return null;
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

function resolvePGliteEntry(rawPath) {
  const resolved = resolve(rawPath);
  if (existsSync(resolved) && statSync(resolved).isDirectory()) {
    const directPkg = join(resolved, 'dist', 'index.js');
    if (existsSync(directPkg)) {
      return { entry: directPkg, nodeModulesDir: null };
    }
    const nestedPkg = join(resolved, '@electric-sql', 'pglite', 'dist', 'index.js');
    if (existsSync(nestedPkg)) {
      return { entry: nestedPkg, nodeModulesDir: resolved };
    }
    throw new Error(
      `PGlite directory does not contain dist/index.js or @electric-sql/pglite/dist/index.js: ${resolved}`,
    );
  }
  if (!existsSync(resolved)) {
    throw new Error(
      `PGlite module not found: ${resolved}. Set RM_PGLITE_DIR to a node_modules directory containing @electric-sql/pglite.`,
    );
  }
  return { entry: resolved, nodeModulesDir: null };
}

async function loadPGliteRuntime({ pglitePath, envNodeModulesDir, usePostgis }) {
  const { entry: resolvedEntry, nodeModulesDir: detectedNodeModulesDir } = resolvePGliteEntry(pglitePath);
  const mod = await import(pathToFileURL(resolvedEntry).href);
  if (typeof mod.PGlite !== 'function') {
    throw new Error(`Module does not export PGlite constructor: ${resolvedEntry}`);
  }
  const pgliteVersion = readPackageVersion(resolvedEntry);

  let postgis = null;
  let postgisEntry = null;
  let postgisExtensionVersion = null;

  if (usePostgis) {
    const candidateDirs = [];
    if (envNodeModulesDir) candidateDirs.push(resolve(envNodeModulesDir));
    if (detectedNodeModulesDir) candidateDirs.push(detectedNodeModulesDir);
    const derivedFromEntry = resolve(dirname(resolvedEntry), '..', '..', '..');
    candidateDirs.push(derivedFromEntry);
    candidateDirs.push(DEFAULT_NODE_MODULES_DIR);

    for (const dir of candidateDirs) {
      const candidate = join(dir, '@electric-sql', 'pglite-postgis', 'dist', 'index.js');
      if (existsSync(candidate)) {
        postgisEntry = candidate;
        break;
      }
    }
    if (!postgisEntry) {
      throw new Error(
        `Could not find @electric-sql/pglite-postgis/dist/index.js for --postgis. Set RM_PGLITE_DIR to a node_modules directory containing @electric-sql/pglite and @electric-sql/pglite-postgis.`,
      );
    }
    const postgisMod = await import(pathToFileURL(postgisEntry).href);
    if (!postgisMod.postgis) {
      throw new Error(`Module does not export postgis extension: ${postgisEntry}`);
    }
    postgis = postgisMod.postgis;
    postgisExtensionVersion = readPackageVersion(postgisEntry);
  }

  return {
    PGlite: mod.PGlite,
    postgis,
    usePostgis,
    pgliteEntry: resolvedEntry,
    postgisEntry,
    pgliteVersion,
    postgisExtensionVersion,
  };
}

function readMigration(suffix) {
  const files = readdirSync(MIGRATIONS_DIR);
  const match = files.find((f) => f.endsWith(`${suffix}.sql`));
  if (!match) {
    throw new Error(`Migration ending with "${suffix}.sql" not found in ${MIGRATIONS_DIR}`);
  }
  return readFileSync(join(MIGRATIONS_DIR, match), 'utf8');
}

function readRollback(filename) {
  const full = join(ROLLBACKS_DIR, filename);
  if (!existsSync(full)) {
    throw new Error(`Rollback file not found: ${full}`);
  }
  return readFileSync(full, 'utf8');
}

function rewriteForPglite(sqlText) {
  return sqlText
    .replace('CREATE EXTENSION IF NOT EXISTS postgis;', '')
    .replaceAll('geometry(Point, 4326)', 'geometry')
    .replaceAll('geometry(Polygon, 4326)', 'box');
}

function prepareMigration(runtime, sqlText) {
  return runtime.usePostgis ? sqlText : rewriteForPglite(sqlText);
}

function fixturePointFn(runtime) {
  return runtime.usePostgis ? 'public.testpoint' : 'point';
}

function inspectExplainPlan(planRoot) {
  const planPath = [];
  let indexName = null;
  let indexNodeType = null;

  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node['Node Type'] === 'string') {
      planPath.push(node['Node Type']);
    }
    if (!indexName && typeof node['Index Name'] === 'string') {
      indexName = node['Index Name'];
      indexNodeType = typeof node['Node Type'] === 'string' ? node['Node Type'] : null;
    }
    if (Array.isArray(node.Plans)) {
      for (const child of node.Plans) {
        walk(child);
      }
    }
  };
  walk(planRoot);

  return {
    nodeType: planRoot?.['Node Type'] ?? null,
    planPath: planPath.join(' -> '),
    indexName,
    indexNodeType,
    usesGistIndex: indexName === 'routes_start_point_gist_idx',
  };
}

const AUTH_STANDINS_SQL = `
  create role anon;
  create role authenticated;

  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('app.rider', true), '')::uuid
  $$;
`;

const REAL_POSTGIS_SETUP_SQL = `
  create schema extensions;
  grant usage on schema extensions to anon, authenticated;
  create extension postgis schema extensions;
  grant execute on all functions in schema extensions to anon, authenticated;
  set search_path = public, extensions;

  create function public.testpoint(lng float8, lat float8)
  returns extensions.geometry language sql immutable strict as $$
    select extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)
  $$;
`;

const POSTGIS_STANDINS_SQL = `
  create schema extensions;
  grant usage on schema extensions to anon, authenticated;

  create domain extensions.geometry as point;
  create domain extensions.geography as point;

  create function extensions.st_makepoint(lng float8, lat float8)
  returns point language sql immutable strict as $$
    select point(lng, lat)
  $$;

  create function extensions.st_setsrid(p point, srid int)
  returns point language sql immutable strict as $$
    select p
  $$;

  create function extensions.st_x(p point)
  returns double precision language sql immutable strict as $$
    select p[0]
  $$;

  create function extensions.st_y(p point)
  returns double precision language sql immutable strict as $$
    select p[1]
  $$;

  create function extensions.st_asgeojson(p point)
  returns text language sql immutable strict as $$
    select jsonb_build_object(
      'type', 'Point',
      'coordinates', jsonb_build_array(p[0], p[1])
    )::text
  $$;

  create function extensions.st_makeenvelope(xmin float8, ymin float8, xmax float8, ymax float8, srid int default 4326)
  returns box language sql immutable strict as $$
    select box(point(xmin, ymin), point(xmax, ymax))
  $$;

  create function extensions.rm_point_intersects_box(p point, b box)
  returns boolean language sql immutable strict as $$
    select p <@ b
  $$;

  create operator extensions.&& (
    leftarg = point,
    rightarg = box,
    function = extensions.rm_point_intersects_box
  );

  -- Spherical Haversine distance in meters (stand-in for WGS84 spheroid).
  create function extensions.st_distance(a extensions.geography, b extensions.geography)
  returns double precision language sql immutable strict as $$
    select 2.0 * 6371008.8 * asin(least(1.0, sqrt(
      power(sin(radians((b[1] - a[1]) / 2.0)), 2) +
      cos(radians(a[1])) * cos(radians(b[1])) *
      power(sin(radians((b[0] - a[0]) / 2.0)), 2)
    )))
  $$;

  create function extensions.st_dwithin(a extensions.geography, b extensions.geography, dist_m double precision)
  returns boolean language sql immutable strict as $$
    select extensions.st_distance(a, b) <= dist_m
  $$;

  grant execute on all functions in schema extensions to anon, authenticated;
  set search_path = public, extensions;
`;

function createHarness(db) {
  const run = (sql) => db.exec(sql);
  const query = (sql, params = []) => db.query(sql, params);
  const first = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const all = async (sql, params = []) => (await db.query(sql, params)).rows;
  const setSuper = () => run("reset role; select set_config('app.rider', '', false);");
  const setAnon = () => run("reset role; select set_config('app.rider', '', false); set role anon;");
  const setRider = (id) => {
    assert.match(id, /^[0-9a-f-]{36}$/i, 'Invalid test rider UUID');
    return run(`reset role; select set_config('app.rider', '${id}', false); set role authenticated;`);
  };
  return { db, run, query, first, all, setSuper, setAnon, setRider };
}

function withSuperReset(h, fn) {
  return async () => {
    let hasError = false;
    try {
      return await fn();
    } catch (err) {
      hasError = true;
      throw err;
    } finally {
      if (hasError) {
        await h.setSuper().catch(() => {});
      } else {
        await h.setSuper();
      }
    }
  };
}

async function expectGuardedRollback(h, rollbackSql, messagePattern, label) {
  let caught = null;
  try {
    await h.run(rollbackSql);
  } catch (err) {
    caught = err;
    // Exit PostgreSQL 25P02 aborted-transaction state left by the BEGIN...RAISE rollback guard.
    await h.run('rollback;').catch(() => {});
  }
  assert.ok(caught, `${label}: expected guarded rollback to refuse populated table`);
  const msg = caught instanceof Error ? caught.message : String(caught);
  assert.match(msg, messagePattern, `${label}: unexpected rollback refusal message: ${msg}`);
  if (caught && typeof caught === 'object' && 'code' in caught && caught.code !== undefined) {
    assert.equal(caught.code, 'P0001', `${label}: expected SQLSTATE P0001`);
  }
}

async function assertReviewerPrivacyDenied(h, label) {
  await assert.rejects(
    () => h.query(`select * from public.route_conditions`),
    /permission denied/,
    `${label}: SELECT * on route_conditions must be denied`,
  );
  for (const col of PRIVATE_CONDITION_COLUMNS) {
    await assert.rejects(
      () => h.query(`select ${col} from public.route_conditions`),
      /permission denied/,
      `${label}: SELECT ${col} on route_conditions must be denied`,
    );
  }
}

async function initBaseDb(runtime, options = {}) {
  const {
    withExplorePage = true,
    withModeration = false,
    withPreexistingIndex = false,
    seedRoutes = true,
  } = options;

  const db = runtime.usePostgis
    ? new runtime.PGlite({ extensions: { postgis: runtime.postgis } })
    : new runtime.PGlite();
  const h = createHarness(db);
  const pt = fixturePointFn(runtime);

  try {
    await h.run(AUTH_STANDINS_SQL);
    await h.run(runtime.usePostgis ? REAL_POSTGIS_SETUP_SQL : POSTGIS_STANDINS_SQL);
    await h.run(prepareMigration(runtime, readMigration('noisy_bread')));
    await h.run(readMigration('dark_poetry'));
    await h.run(readMigration('add_route_rating_functions'));

    // Mirror scripts/test-migration.mjs companion v1 tables when not created by noisy_bread.
    await h.run(`
      create table if not exists public.completed_routes(
        id uuid primary key default gen_random_uuid(),
        route_id uuid references public.routes(id) on delete cascade,
        user_id uuid references public.users(id) on delete cascade,
        completed_at timestamptz default now()
      );
      create table if not exists public.route_bookmarks(
        id uuid primary key default gen_random_uuid(),
        route_id uuid references public.routes(id) on delete cascade,
        user_id uuid references public.users(id) on delete cascade,
        created_at timestamptz default now()
      );
      create table if not exists public.route_photos(
        id uuid primary key default gen_random_uuid(),
        route_id uuid references public.routes(id) on delete cascade,
        created_at timestamptz default now()
      );
      create table if not exists public.route_comments(
        id uuid primary key default gen_random_uuid(),
        route_id uuid references public.routes(id) on delete cascade,
        user_id uuid references public.users(id) on delete cascade,
        content text not null default '',
        created_at timestamptz default now()
      );
      create table if not exists public.route_road_cache(
        route_id uuid primary key references public.routes(id) on delete cascade,
        waypoints jsonb not null default '[]'::jsonb,
        polyline text not null default '',
        distance_km numeric not null default 0,
        duration_minutes integer not null default 0
      );
      alter table public.route_road_cache enable row level security;

      grant select on all tables in schema public to anon;
      grant select, insert, delete, update on all tables in schema public to authenticated;

      do $$
      begin
        if not exists (
          select 1 from pg_policies
          where schemaname = 'public' and tablename = 'routes' and policyname = 'public_read'
        ) then
          create policy public_read on public.routes for select using (true);
        end if;
      end $$;

      insert into public.users(id, username) values
        ('${RIDER_A}', 'rider_a'),
        ('${RIDER_B}', 'rider_b'),
        ('${RIDER_TRUSTED}', 'rider_trusted'),
        ('${RIDER_ADMIN}', 'rider_admin');
    `);

    await h.run(readMigration('v2_stages'));
    await h.run(readMigration('route_activity'));

    if (withExplorePage) {
      await h.run(prepareMigration(runtime, readMigration('20261223000400_explore_page')));
    }

    if (withPreexistingIndex) {
      await h.run(`
        create index routes_created_at_id_idx
          on public.routes (created_at desc nulls last, id asc);
        comment on index public.routes_created_at_id_idx is 'preexisting_v1_index';
      `);
    }

    if (withModeration) {
      await h.run(readMigration('20261224000100_first_contribution_moderation'));
      await h.run(`
        insert into public.moderation_admins(user_id) values ('${RIDER_ADMIN}');
        insert into public.trusted_contributors(user_id, approved_by) values ('${RIDER_TRUSTED}', '${RIDER_ADMIN}');
      `);
    }

    if (seedRoutes) {
      const legacy = await h.first(`
        insert into public.routes(title, description, start_point, end_point, distance, duration, created_by, upvotes, downvotes, created_at)
        values (
          'Legacy Canyon',
          'Pre-upgrade v1 route',
          ${pt}(-110.90, 32.24),
          ${pt}(-110.80, 32.30),
          45,
          interval '1 hour',
          '${RIDER_A}',
          5,
          1,
          '2025-01-01T00:00:00Z'
        )
        returning id
      `);
      h.legacyRouteId = legacy.id;
    }

    return h;
  } catch (err) {
    await db.close();
    throw err;
  }
}

async function callExploreBounds(h, args = {}) {
  const row = await h.first(
    `select public.explore_routes_in_bounds(
      p_query => $1::text,
      p_tags => $2::text[],
      p_surface => $3::text,
      p_max_from_km => $4::double precision,
      p_max_length_km => $5::double precision,
      p_sort => $6::text,
      p_hide_completed => $7::boolean,
      p_origin_lat => $8::double precision,
      p_origin_lng => $9::double precision,
      p_south => $10::double precision,
      p_west => $11::double precision,
      p_north => $12::double precision,
      p_east => $13::double precision,
      p_limit => $14::integer,
      p_offset => $15::integer,
      p_include_map_pins => $16::boolean,
      p_max_pins => $17::integer
    ) as payload`,
    [
      args.query ?? null,
      args.tags ?? null,
      args.surface ?? null,
      args.maxFromKm ?? null,
      args.maxLengthKm ?? null,
      args.sort ?? 'distance',
      args.hideCompleted ?? false,
      args.originLat ?? null,
      args.originLng ?? null,
      args.south ?? null,
      args.west ?? null,
      args.north ?? null,
      args.east ?? null,
      args.limit ?? 20,
      args.offset ?? 0,
      args.includeMapPins ?? true,
      args.maxPins ?? 400,
    ],
  );
  return row.payload;
}

function createReporter() {
  const results = [];
  let currentSuite = 'General';

  return {
    suite(name) {
      currentSuite = name;
      console.log(`\n== ${name} ==`);
    },
    async check(name, fn) {
      const start = performance.now();
      try {
        const detail = await fn();
        const ms = Number((performance.now() - start).toFixed(1));
        results.push({ suite: currentSuite, name, status: 'pass', ms, detail: detail ?? null });
        const suffix = detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : '';
        console.log(`  PASS  ${name} (${ms} ms)${suffix}`);
      } catch (err) {
        const ms = Number((performance.now() - start).toFixed(1));
        const message = err instanceof Error ? err.message : String(err);
        results.push({ suite: currentSuite, name, status: 'fail', ms, error: message });
        console.log(`  FAIL  ${name} (${ms} ms) — ${message}`);
      }
    },
    summary() {
      const passed = results.filter((r) => r.status === 'pass').length;
      const failed = results.filter((r) => r.status === 'fail').length;
      return { total: results.length, passed, failed, results };
    },
  };
}

async function runSuiteExplore00200(runtime, rep) {
  rep.suite('Suite A · 20261224000200_explore_bounds_and_clusters');
  const h = await initBaseDb(runtime, {
    withExplorePage: true,
    withModeration: false,
    withPreexistingIndex: true,
  });

  const sql00200 = prepareMigration(runtime, readMigration('20261224000200_explore_bounds_and_clusters'));
  const rb00200 = readRollback('20261224000200_explore_bounds_and_clusters.rollback.sql');
  const pt = fixturePointFn(runtime);

  const ids = { legacy: h.legacyRouteId };

  try {
    await rep.check('applies cleanly and is idempotent while preserving preexisting index comment', async () => {
      await h.run(sql00200);
      await h.run(sql00200);
      const preexisting = await h.first(`
        select obj_description(to_regclass('public.routes_created_at_id_idx'), 'pg_class') as comment
      `);
      assert.equal(preexisting.comment, 'preexisting_v1_index');

      const ownedNames = [
        'routes_start_point_gist_idx',
        'routes_distance_id_idx',
        'routes_score_id_idx',
        'route_tags_route_lower_tag_idx',
        'completed_routes_user_route_idx',
        'route_bookmarks_user_route_idx',
        'route_ratings_user_route_idx',
      ];
      for (const idx of ownedNames) {
        const row = await h.first(`select obj_description(to_regclass('public.${idx}'), 'pg_class') as comment`);
        assert.equal(row.comment, 'owned_by:20261224000200_explore_bounds_and_clusters', `Missing ownership comment on ${idx}`);
      }
      return `${ownedNames.length} owned indexes stamped; preexisting index preserved`;
    });

    await rep.check('security invoker, search_path, and legacy explore_routes_page remain intact', async () => {
      const meta = await h.first(`
        select p.prosecdef, p.proconfig,
               has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
               has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'explore_routes_in_bounds'
      `);
      assert.equal(meta.prosecdef, false, 'explore_routes_in_bounds must be SECURITY INVOKER');
      assert.ok(meta.proconfig?.includes('search_path=public, extensions, pg_temp'));
      assert.equal(meta.anon_exec, true);
      assert.equal(meta.auth_exec, true);

      const legacyPage = await h.first(`select public.explore_routes_page() as payload`);
      assert.equal(legacyPage.payload.total, 1);
      assert.equal(legacyPage.payload.items[0].id, ids.legacy);
    });

    await rep.check('seed multi-region, antimeridian, tag, surface, tie, and roadCache fixtures', async () => {
      const insertRoute = async (opts) => {
        const row = await h.first(
          `insert into public.routes(title, description, start_point, end_point, distance, duration, created_by, upvotes, downvotes, created_at)
           values ($1, $2, ${pt}($3, $4), ${pt}($5, $6), $7, interval '45 minutes', $8, $9, $10, $11::timestamptz)
           returning id`,
          [
            opts.title,
            opts.desc ?? null,
            opts.lng,
            opts.lat,
            opts.lng + 0.05,
            opts.lat + 0.05,
            opts.distance,
            RIDER_A,
            opts.up ?? 0,
            opts.down ?? 0,
            opts.createdAt,
          ],
        );
        if (opts.details) {
          await h.query(
            `insert into public.route_stages(route_id, details) values ($1, $2::jsonb)`,
            [row.id, JSON.stringify(opts.details)],
          );
        }
        for (const tag of opts.tags ?? []) {
          await h.query(
            `insert into public.route_tags(route_id, tag) values ($1, $2)`,
            [row.id, tag],
          );
        }
        return row.id;
      };

      ids.mtLemmon = await insertRoute({
        title: 'Catalina Highway',
        desc: 'Mt Lemmon paved climb',
        lat: 32.30, lng: -110.74, distance: 43, up: 18, down: 1,
        createdAt: '2025-05-01T00:00:00Z',
        tags: ['curves', 'mountain'],
        details: {
          surface: 'paved',
          region: 'Tucson',
          subtitle: 'Sky Island ascent',
          roadCache: { polyline: 'strip-me-cache' },
          roadGeometry: { coords: [1, 2, 3] },
        },
      });
      ids.redington = await insertRoute({
        title: 'Redington Pass',
        desc: 'Gravel backcountry climb',
        lat: 32.25, lng: -110.68, distance: 32, up: 12, down: 2,
        createdAt: '2025-05-02T00:00:00Z',
        tags: ['gravel', 'mountain', 'curves'],
        details: { surface: 'gravel', region: 'Tucson', subtitle: 'Dirt desert pass' },
      });
      ids.flagstaff = await insertRoute({
        title: 'Snowbowl Road',
        desc: 'Northern AZ climb',
        lat: 35.30, lng: -111.68, distance: 32, up: 12, down: 2,
        createdAt: '2025-05-02T00:00:00Z',
        tags: ['mountain'],
        details: { surface: 'paved', region: 'Flagstaff' },
      });
      ids.fijiEast = await insertRoute({
        title: 'Dateline East',
        desc: 'East of 180',
        lat: 0.5, lng: 175.0, distance: 15, up: 1, down: 0,
        createdAt: '2025-03-01T00:00:00Z',
        details: { surface: 'mixed', region: 'Pacific' },
      });
      ids.fijiWest = await insertRoute({
        title: 'Dateline West',
        desc: 'West of -180',
        lat: -0.5, lng: -175.0, distance: 15, up: 1, down: 0,
        createdAt: '2025-03-02T00:00:00Z',
        details: { surface: 'mixed', region: 'Pacific' },
      });

      // Rider A state only (completed Redington, bookmarked Catalina, upvoted Catalina)
      await h.query(`insert into public.completed_routes(route_id, user_id) values ($1, $2)`, [ids.redington, RIDER_A]);
      await h.query(`insert into public.route_bookmarks(route_id, user_id) values ($1, $2)`, [ids.mtLemmon, RIDER_A]);
      await h.query(
        `insert into public.route_ratings(route_id, user_id, rating, rating_type) values ($1, $2, true, 'up')`,
        [ids.mtLemmon, RIDER_A],
      );
      return '6 total routes seeded';
    });

    await rep.check('anon and 2-rider state isolation + hide_completed + stripped roadCache/roadGeometry', withSuperReset(h, async () => {
      await h.setAnon();
      const anonRes = await callExploreBounds(h, {
        ...TUCSON_BOUNDS,
        originLat: TUCSON_CENTER.lat,
        originLng: TUCSON_CENTER.lng,
        hideCompleted: true,
        sort: 'distance',
      });
      assert.equal(anonRes.total, 3);
      for (const item of anonRes.items) {
        assert.equal(item.is_completed, false);
        assert.equal(item.is_bookmarked, false);
        assert.equal(item.user_vote, 0);
        assert.equal('roadCache' in item.details, false);
        assert.equal('roadGeometry' in item.details, false);
      }

      await h.setRider(RIDER_A);
      const aAll = await callExploreBounds(h, { ...TUCSON_BOUNDS, sort: 'popularity' });
      const aCatalina = aAll.items.find((x) => x.id === ids.mtLemmon);
      const aRedington = aAll.items.find((x) => x.id === ids.redington);
      assert.equal(aCatalina.is_bookmarked, true);
      assert.equal(aCatalina.user_vote, 1);
      assert.equal(aRedington.is_completed, true);

      const aHide = await callExploreBounds(h, { ...TUCSON_BOUNDS, hideCompleted: true });
      assert.equal(aHide.total, 2);
      assert.equal(aHide.items.some((x) => x.id === ids.redington), false);

      await h.setRider(RIDER_B);
      const bHide = await callExploreBounds(h, { ...TUCSON_BOUNDS, hideCompleted: true });
      assert.equal(bHide.total, 3, 'Rider A completions must not hide routes for Rider B');
      for (const item of bHide.items) {
        assert.equal(item.is_completed, false);
        assert.equal(item.is_bookmarked, false);
        assert.equal(item.user_vote, 0);
      }
    }));

    await rep.check('filters (tags match-all, surface, query, radius, maxLength), antimeridian, and tie-breaks', withSuperReset(h, async () => {
      await h.setAnon();
      const tagRes = await callExploreBounds(h, { tags: [' Curves ', 'MOUNTAIN', ''], surface: 'paved' });
      const tagIds = tagRes.items.map((x) => x.id);
      if (tagIds.length !== 1 || tagIds[0] !== ids.mtLemmon) {
        const anonTagCount = (await h.first(`select count(*)::int as n from public.route_tags`)).n;
        await h.setRider(RIDER_A);
        const authTagCount = (await h.first(`select count(*)::int as n from public.route_tags`)).n;
        const authTagRes = await callExploreBounds(h, { tags: [' Curves ', 'MOUNTAIN', ''], surface: 'paved' });
        await h.setSuper();
        const rlsRow = await h.first(`select relrowsecurity from pg_class where oid = 'public.route_tags'::regclass`);
        const policies = await h.all(`select policyname, cmd, roles, qual from pg_policies where schemaname = 'public' and tablename = 'route_tags'`);
        assert.deepEqual(
          tagIds,
          [ids.mtLemmon],
          `tags+surface filter failed as anon (anonTagCount=${anonTagCount}, authTagCount=${authTagCount}, authTagIds=${JSON.stringify(authTagRes.items.map((x) => x.id))}, routeTagsRls=${rlsRow.relrowsecurity}, policies=${JSON.stringify(policies)})`,
        );
      }

      const queryTag = await callExploreBounds(h, { query: 'sky island' });
      assert.deepEqual(queryTag.items.map((x) => x.id), [ids.mtLemmon], 'query subtitle filter failed');

      const queryLegacyNull = await callExploreBounds(h, { query: 'legacy' });
      assert.deepEqual(queryLegacyNull.items.map((x) => x.id), [ids.legacy], 'query legacy (null route_stages) filter failed');

      const radius = await callExploreBounds(h, {
        originLat: TUCSON_CENTER.lat,
        originLng: TUCSON_CENTER.lng,
        maxFromKm: 50,
      });
      assert.equal(radius.total, 3, 'radius filter should return 3 Tucson routes');
      assert.equal(radius.items.some((x) => x.id === ids.flagstaff), false, 'radius filter must exclude Flagstaff');

      const maxLen = await callExploreBounds(h, { maxLengthKm: 20, sort: 'routeDistance' });
      assert.equal(maxLen.total, 2, 'maxLengthKm filter should return 2 routes');

      // Antimeridian crossing box (west > east)
      const dl = await callExploreBounds(h, { south: -10, west: 170, north: 10, east: -170 });
      assert.equal(dl.total, 2, 'antimeridian crossing bounds should return 2 routes');
      assert.deepEqual(new Set(dl.items.map((x) => x.id)), new Set([ids.fijiEast, ids.fijiWest]));

      // Ties between Redington and Flagstaff must tie-break by id ASC for routeDistance, popularity, and newest
      const expectedTied = [ids.redington, ids.flagstaff].sort();
      for (const sort of ['routeDistance', 'popularity', 'newest']) {
        const tied = await callExploreBounds(h, { sort });
        const tiedPair = tied.items.filter((x) => x.id === ids.redington || x.id === ids.flagstaff).map((x) => x.id);
        assert.deepEqual(tiedPair, expectedTied, `${sort} tie-break must order by id ASC`);
      }
    }));

    await rep.check('pagination prevents double-offset page_rank and preserves global stage_number + pin capping', withSuperReset(h, async () => {
      await h.setAnon();
      const p1 = await callExploreBounds(h, { sort: 'routeDistance', limit: 2, offset: 0, includeMapPins: true, maxPins: 3 });
      const p2 = await callExploreBounds(h, { sort: 'routeDistance', limit: 2, offset: 2, includeMapPins: false });
      const p3 = await callExploreBounds(h, { sort: 'routeDistance', limit: 2, offset: 4, includeMapPins: false });

      assert.equal(p1.total, 6);
      assert.equal(p1.hasMore, true);
      assert.equal(p1.pins.length, 3);
      assert.equal(p1.pinsTruncated, true);
      assert.deepEqual(p1.pins.map((x) => x.id), [...p1.items, p2.items[0]].map((x) => x.id), 'pins order must match deterministic sort order');
      assert.deepEqual(p1.items.map((x) => x.page_rank), [1, 2]);
      assert.deepEqual(p2.items.map((x) => x.page_rank), [3, 4], 'page_rank must not be double-offset');
      assert.deepEqual(p3.items.map((x) => x.page_rank), [5, 6]);
      assert.equal(p2.pins.length, 0);
      assert.equal(p2.pinsTruncated, false);
      assert.equal(p3.hasMore, false);

      const allIds = [...p1.items, ...p2.items, ...p3.items].map((x) => x.id);
      assert.equal(new Set(allIds).size, 6, 'Pagination must return zero duplicate IDs');

      // Verify stage_number matches global created_at DESC, id ASC rank even when sorted by routeDistance.
      const globalOrder = (await h.all(`select id from public.routes order by created_at desc nulls last, id asc`)).map((r) => r.id);
      for (const item of [...p1.items, ...p2.items, ...p3.items]) {
        assert.equal(item.stage_number, globalOrder.indexOf(item.id) + 1);
      }

      // Limit clamping
      const clamped = await callExploreBounds(h, { limit: 999, maxPins: 5000, includeMapPins: true });
      assert.equal(clamped.limit, 50);
    }));

    await rep.check('rollback drops only owned objects, preserves preexisting index & explore_routes_page, and re-applies cleanly', async () => {
      await h.run(rb00200);

      const rpcGone = await h.first(`select to_regprocedure('public.explore_routes_in_bounds(text,text[],text,double precision,double precision,text,boolean,double precision,double precision,double precision,double precision,double precision,double precision,integer,integer,boolean,integer)') as fn`);
      assert.equal(rpcGone.fn, null);

      const preexisting = await h.first(`
        select to_regclass('public.routes_created_at_id_idx') as rel,
               obj_description(to_regclass('public.routes_created_at_id_idx'), 'pg_class') as comment
      `);
      assert.ok(preexisting.rel, 'Preexisting index MUST survive rollback');
      assert.equal(preexisting.comment, 'preexisting_v1_index');

      for (const idx of [
        'routes_start_point_gist_idx',
        'routes_distance_id_idx',
        'routes_score_id_idx',
        'route_tags_route_lower_tag_idx',
        'completed_routes_user_route_idx',
        'route_bookmarks_user_route_idx',
        'route_ratings_user_route_idx',
      ]) {
        const dropped = await h.first(`select to_regclass('public.${idx}') as rel`);
        assert.equal(dropped.rel, null, `Owned index ${idx} should be dropped on rollback`);
      }

      assert.equal((await h.first(`select count(*)::int as n from public.routes`)).n, 6);
      assert.equal((await h.first(`select public.explore_routes_page() as payload`)).payload.total, 6);

      // Re-apply after rollback must succeed
      await h.run(sql00200);
      assert.equal((await callExploreBounds(h, { limit: 10 })).total, 6);
    });
  } finally {
    await h.db.close();
  }
}

async function runSuiteConditions00300FailClosed(runtime, rep) {
  rep.suite('Suite B · 20261224000300_route_conditions (fail-closed without moderation migration)');
  const h = await initBaseDb(runtime, { withExplorePage: true, withModeration: false });
  const sql00300 = readMigration('20261224000300_route_conditions');
  const rb00300 = readRollback('20261224000300_route_conditions.rollback.sql');
  const routeId = h.legacyRouteId;
  let insertedConditionId = null;

  try {
    await rep.check('applies cleanly and is idempotent without moderation schema', async () => {
      await h.run(sql00300);
      await h.run(sql00300);
      const rls = await h.first(`select relrowsecurity from pg_class where oid = 'public.route_conditions'::regclass`);
      assert.equal(rls.relrowsecurity, true);
    });

    await rep.check('fails closed when moderation_status() is absent: forces pending_review and hides from anon & Rider B', withSuperReset(h, async () => {
      await h.setRider(RIDER_A);
      // Direct INSERT ... RETURNING private reviewer fields must be denied
      for (const col of PRIVATE_CONDITION_COLUMNS) {
        await assert.rejects(
          () => h.query(
            `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, details, source_ref, expires_at, status, created_by)
             values ($1, 32.25, -110.85, 'official_restriction', 'closure', 'closure', 'Privacy test', 'Should fail', 'USFS-99', now() + interval '7 days', 'active', $2)
             returning ${col}`,
            [routeId, RIDER_A],
          ),
          /permission denied/,
          `Rider A: INSERT ... RETURNING ${col} must be denied`,
        );
      }

      const inserted = await h.first(
        `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, details, source_ref, expires_at, status, created_by)
         values ($1, 32.25, -110.85, 'official_restriction', 'closure', 'closure', 'Road washed out', 'Unverified insert', 'USFS-99', now() + interval '7 days', 'active', $2)
         returning id, status, created_by`,
        [routeId, RIDER_B], // spoofed created_by must be overwritten to RIDER_A
      );
      assert.equal(inserted.status, 'pending_review');
      assert.equal(inserted.created_by, RIDER_A, 'Trigger must overwrite spoofed created_by');
      insertedConditionId = inserted.id;

      // Author can see own pending row via explicit safe column list, never private reviewer columns
      const authorRows = await h.all(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions`);
      assert.equal(authorRows.length, 1);
      assert.equal(authorRows[0].id, inserted.id);
      for (const col of PRIVATE_CONDITION_COLUMNS) {
        assert.equal(col in authorRows[0], false, `Safe query must omit ${col}`);
      }
      await assertReviewerPrivacyDenied(h, 'Rider A (author)');

      // Admin RPCs fail closed for both Rider A and Rider B
      await assert.rejects(
        () => h.query(`select public.moderate_route_condition($1::uuid, 'approve', 'nope')`, [inserted.id]),
        /Admin moderation access required/,
      );
      await assert.rejects(
        () => h.query(`select * from public.list_pending_route_conditions(50)`),
        /Admin moderation access required/,
      );
      await assert.rejects(
        () => h.query(`select public.resolve_route_condition($1::uuid)`, [inserted.id]),
        /Only active conditions can be resolved/,
      );

      // Rider B sees 0 rows and cannot read private reviewer fields or admin pending queue
      await h.setRider(RIDER_B);
      assert.equal((await h.all(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions`)).length, 0);
      assert.equal((await h.first(`select public.route_conditions_is_admin() as a`)).a, false);
      await assertReviewerPrivacyDenied(h, 'Rider B');
      await assert.rejects(
        () => h.query(`select * from public.list_pending_route_conditions(50)`),
        /Admin moderation access required/,
      );

      // Anon sees 0 rows and cannot write, read private reviewer columns, or call restricted RPCs
      await h.setAnon();
      assert.equal((await h.all(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions`)).length, 0);
      assert.equal((await h.first(`select public.route_conditions_is_admin() as a`)).a, false);
      await assertReviewerPrivacyDenied(h, 'anon');
      await assert.rejects(
        () => h.query(
          `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, expires_at, created_by)
           values ($1, 32.2, -110.9, 'community_observation', 'obstacle', 'caution', 'Anon try', now() + interval '3 days', $2)`,
          [routeId, RIDER_A],
        ),
        /permission denied/,
      );
      await assert.rejects(
        () => h.query(`select * from public.route_conditions_actor_flags()`),
        /permission denied/,
      );
      await assert.rejects(
        () => h.query(`select public.resolve_route_condition($1::uuid)`, [inserted.id]),
        /permission denied/,
      );
      await assert.rejects(
        () => h.query(`select public.moderate_route_condition($1::uuid, 'approve', '')`, [inserted.id]),
        /permission denied/,
      );
      await assert.rejects(
        () => h.query(`select * from public.list_pending_route_conditions(50)`),
        /permission denied/,
      );

      // Verify private reviewer metadata persisted as null (checked as superuser)
      await h.setSuper();
      const stored = await h.first(
        `select status, created_by, reviewed_by, reviewed_at, moderation_note from public.route_conditions where id = $1`,
        [inserted.id],
      );
      assert.equal(stored.status, 'pending_review');
      assert.equal(stored.created_by, RIDER_A);
      assert.equal(stored.reviewed_by, null);
      assert.equal(stored.reviewed_at, null);
      assert.equal(stored.moderation_note, null);
    }));

    await rep.check('guarded rollback refuses populated route_conditions, rolls back cleanly, and preserves rows', async () => {
      assert.ok(insertedConditionId, 'Expected populated condition row before testing guarded rollback');
      await expectGuardedRollback(
        h,
        rb00300,
        /Aborting rollback of 20261224000300_route_conditions before any drops: public\.route_conditions contains user data\./,
        'rb00300 populated',
      );

      // Verify transaction rolled back cleanly and all objects + rows remain intact
      assert.ok((await h.first(`select to_regclass('public.route_conditions') as t`)).t);
      const preserved = await h.first(
        `select id, status, created_by, summary from public.route_conditions where id = $1`,
        [insertedConditionId],
      );
      assert.ok(preserved, 'Condition row must be preserved after refused rollback');
      assert.equal(preserved.status, 'pending_review');
      assert.equal(preserved.created_by, RIDER_A);
      assert.equal(preserved.summary, 'Road washed out');
      assert.equal((await h.first(`select count(*)::int as n from public.route_conditions`)).n, 1);

      for (const sig of [
        'public.route_conditions_actor_flags()',
        'public.route_conditions_is_admin()',
        'public.moderate_route_condition(uuid,text,text)',
        'public.resolve_route_condition(uuid)',
        'public.list_pending_route_conditions(integer)',
        'public.enforce_route_conditions_write()',
        'public.route_conditions_photos_valid(jsonb)',
      ]) {
        assert.ok((await h.first(`select to_regprocedure($1) as f`, [sig])).f, `${sig} must survive refused rollback`);
      }
      const trg = await h.first(`
        select 1 as ok
        from pg_trigger
        where tgrelid = 'public.route_conditions'::regclass
          and tgname = 'trg_route_conditions_write'
          and not tgisinternal
      `);
      assert.ok(trg, 'trg_route_conditions_write must survive refused rollback');
      assert.equal((await h.first(`select count(*)::int as n from public.routes`)).n, 1);
    });

    await rep.check('empty rollback drops all 00300 objects cleanly in fresh disposable PGlite and preserves routes', async () => {
      const hEmpty = await initBaseDb(runtime, { withExplorePage: true, withModeration: false });
      try {
        await hEmpty.run(sql00300);
        assert.equal((await hEmpty.first(`select count(*)::int as n from public.route_conditions`)).n, 0);

        await hEmpty.run(rb00300);
        assert.equal((await hEmpty.first(`select to_regclass('public.route_conditions') as t`)).t, null);
        for (const sig of [
          'public.route_conditions_actor_flags()',
          'public.route_conditions_is_admin()',
          'public.moderate_route_condition(uuid,text,text)',
          'public.resolve_route_condition(uuid)',
          'public.list_pending_route_conditions(integer)',
          'public.enforce_route_conditions_write()',
          'public.route_conditions_photos_valid(jsonb)',
        ]) {
          assert.equal((await hEmpty.first(`select to_regprocedure($1) as f`, [sig])).f, null, `${sig} must be dropped on empty rollback`);
        }
        assert.equal((await hEmpty.first(`select count(*)::int as n from public.routes`)).n, 1);
      } finally {
        await hEmpty.db.close();
      }
    });
  } finally {
    await h.db.close();
  }
}

async function runSuiteConditions00300WithModeration(runtime, rep) {
  rep.suite('Suite C · 20261224000300_route_conditions (with 20261224000100 moderation)');
  const h = await initBaseDb(runtime, { withExplorePage: false, withModeration: true });
  const sql00300 = readMigration('20261224000300_route_conditions');
  const pt = fixturePointFn(runtime);
  const routeId = h.legacyRouteId;
  let otherRouteId;

  try {
    await h.run(sql00300);
    otherRouteId = (await h.first(`
      insert into public.routes(title, start_point, end_point, distance, duration, created_by)
      values ('Other Route', ${pt}(-111.0, 32.3), ${pt}(-111.1, 32.4), 20, interval '30 minutes', '${RIDER_ADMIN}')
      returning id
    `)).id;

    let untrustedPendingId;
    let trustedActiveId;
    let trustedOfficialPendingId;
    let adminOfficialActiveId;

    await rep.check('enforces source, expiry window, photo URI, and same-route supersedes checks', withSuperReset(h, async () => {
      await h.setRider(RIDER_A);

      // Official restriction requires source_ref or source_url
      await assert.rejects(
        () => h.query(
          `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, expires_at, created_by)
           values ($1, 32.2, -110.9, 'official_restriction', 'closure', 'closure', 'No source', now() + interval '5 days', $2)`,
          [routeId, RIDER_A],
        ),
        /route_conditions_official_source/,
      );

      // Expiry must be > reported_at and <= 90 days
      await assert.rejects(
        () => h.query(
          `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, expires_at, created_by)
           values ($1, 32.2, -110.9, 'community_observation', 'obstacle', 'caution', 'Too long TTL', now() + interval '91 days', $2)`,
          [routeId, RIDER_A],
        ),
        /route_conditions_expiry_window/,
      );

      // Reject unsafe photo URIs (SVG, javascript:, http://)
      for (const badUri of [
        'javascript:alert(1)',
        'http://example.com/photo.jpg',
        'data:image/svg+xml;base64,PHN2Zz4=',
      ]) {
        await assert.rejects(
          () => h.query(
            `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, photo_urls, expires_at, created_by)
             values ($1, 32.2, -110.9, 'community_observation', 'obstacle', 'caution', 'Bad photo', $2::jsonb, now() + interval '5 days', $3)`,
            [routeId, JSON.stringify([badUri]), RIDER_A],
          ),
          /Invalid photo_urls/,
        );
      }

      // Accept valid HTTPS + PNG data URI
      untrustedPendingId = (await h.first(
        `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, photo_urls, expires_at, status, created_by)
         values ($1, 32.25, -110.88, 'community_observation', 'washout', 'hazard', 'Gravel washout at mile 4', $2::jsonb, now() + interval '7 days', 'active', $3)
         returning id, status`,
        [routeId, JSON.stringify(['https://example.com/washout.jpg', 'data:image/png;base64,iVBORw0KGgo=']), RIDER_A],
      ));
      assert.equal(untrustedPendingId.status, 'pending_review');
      untrustedPendingId = untrustedPendingId.id;

      // Cross-route supersedes_id rejected
      await assert.rejects(
        () => h.query(
          `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, supersedes_id, expires_at, created_by)
           values ($1, 32.3, -111.0, 'community_observation', 'clear', 'clear', 'Cross route', $2::uuid, now() + interval '5 days', $3)`,
          [otherRouteId, untrustedPendingId, RIDER_A],
        ),
        /same route/,
      );

      // Same-route supersedes_id allowed
      const correction = await h.first(
        `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, supersedes_id, expires_at, created_by)
         values ($1, 32.25, -110.88, 'community_observation', 'washout', 'caution', 'Updated smaller washout', $2::uuid, now() + interval '7 days', $3)
         returning id, supersedes_id`,
        [routeId, untrustedPendingId, RIDER_A],
      );
      assert.equal(correction.supersedes_id, untrustedPendingId);
    }));

    await rep.check('enforces trusted vs admin publishing rules and blocks direct UPDATE/DELETE', withSuperReset(h, async () => {
      await h.setRider(RIDER_TRUSTED);
      const tComm = await h.first(
        `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, expires_at, status, created_by)
         values ($1, 32.26, -110.87, 'community_observation', 'obstacle', 'caution', 'Downed branch mile 7', now() + interval '5 days', 'active', $2)
         returning id, status`,
        [routeId, RIDER_TRUSTED],
      );
      assert.equal(tComm.status, 'active');
      trustedActiveId = tComm.id;

      // Trusted non-admin cannot self-publish official_restriction as active
      const tOff = await h.first(
        `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, source_ref, expires_at, status, created_by)
         values ($1, 32.26, -110.86, 'official_restriction', 'closure', 'closure', 'Claimed closure', 'ADOT-1', now() + interval '5 days', 'active', $2)
         returning id, status`,
        [routeId, RIDER_TRUSTED],
      );
      assert.equal(tOff.status, 'pending_review');
      trustedOfficialPendingId = tOff.id;

      // Trusted non-admin inserting 'resolved' is forced to pending_review
      const tRes = await h.first(
        `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, expires_at, status, created_by)
         values ($1, 32.26, -110.85, 'community_observation', 'clear', 'clear', 'Forced review status', now() + interval '5 days', 'resolved', $2)
         returning status`,
        [routeId, RIDER_TRUSTED],
      );
      assert.equal(tRes.status, 'pending_review');

      // Direct UPDATE/DELETE denied even for author and admin
      await assert.rejects(() => h.query(`update public.route_conditions set summary = 'hacked' where id = $1`, [trustedActiveId]), /permission denied/);
      await assert.rejects(() => h.query(`delete from public.route_conditions where id = $1`, [trustedActiveId]), /permission denied/);

      await h.setRider(RIDER_ADMIN);
      const aOff = await h.first(
        `insert into public.route_conditions(route_id, lat, lng, source_type, category, severity, summary, source_url, expires_at, status, created_by)
         values ($1, 32.27, -110.85, 'official_restriction', 'closure', 'closure', 'Official fire closure', 'https://azdot.gov/closure/1', now() + interval '14 days', 'active', $2)
         returning id, status`,
        [routeId, RIDER_ADMIN],
      );
      assert.equal(aOff.status, 'active');
      adminOfficialActiveId = aOff.id;

      await assert.rejects(() => h.query(`update public.route_conditions set status = 'active' where id = $1`, [trustedOfficialPendingId]), /permission denied/);
      await assert.rejects(() => h.query(`delete from public.route_conditions where id = $1`, [adminOfficialActiveId]), /permission denied/);
    }));

    await rep.check('moderation approve/reject/expire + author resolve + visibility isolation', withSuperReset(h, async () => {
      // Before approval, anon sees only the 2 active rows (trusted community + admin official)
      await h.setAnon();
      assert.equal((await h.all(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions`)).length, 2);
      await assertReviewerPrivacyDenied(h, 'anon');
      await assert.rejects(
        () => h.query(`select * from public.list_pending_route_conditions(50)`),
        /permission denied/,
      );

      // Non-admins cannot call list_pending_route_conditions or read reviewer columns
      for (const [label, riderId] of [['Rider A', RIDER_A], ['Rider B', RIDER_B]]) {
        await h.setRider(riderId);
        await assertReviewerPrivacyDenied(h, label);
        await assert.rejects(
          () => h.query(`select * from public.list_pending_route_conditions(50)`),
          /Admin moderation access required/,
        );
      }

      // Admin sees all rows via explicit safe columns, reads reviewer metadata via admin-only RPC,
      // and is still denied direct table SELECT of private reviewer columns.
      await h.setRider(RIDER_ADMIN);
      assert.ok((await h.all(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions`)).length >= 5);
      await assertReviewerPrivacyDenied(h, 'Rider Admin (direct table SELECT)');
      const pendingQueue = await h.all(`select * from public.list_pending_route_conditions(50)`);
      const pendingIds = pendingQueue.map((r) => r.id);
      assert.equal(pendingIds.includes(untrustedPendingId), true);
      assert.equal(pendingIds.includes(trustedOfficialPendingId), true);
      assert.equal(pendingIds.includes(adminOfficialActiveId), false);
      assert.equal('moderation_note' in pendingQueue[0], true);
      assert.equal('reviewed_by' in pendingQueue[0], true);
      assert.equal('reviewed_at' in pendingQueue[0], true);

      await assert.rejects(
        () => h.query(`select public.moderate_route_condition($1::uuid, 'delete', '')`, [untrustedPendingId]),
        /Invalid moderation decision/,
      );
      await h.query(`select public.moderate_route_condition($1::uuid, 'approve', 'Verified photo')`, [untrustedPendingId]);
      await h.query(`select public.moderate_route_condition($1::uuid, 'reject', 'Needs link')`, [trustedOfficialPendingId]);
      await h.query(`select public.moderate_route_condition($1::uuid, 'expire', 'Reopened')`, [adminOfficialActiveId]);

      const approvedPublic = await h.first(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions where id = $1`, [untrustedPendingId]);
      assert.equal(approvedPublic.status, 'active');
      for (const col of PRIVATE_CONDITION_COLUMNS) {
        assert.equal(col in approvedPublic, false, `Safe query must omit ${col}`);
      }
      const remainingPendingIds = (await h.all(`select id from public.list_pending_route_conditions(50)`)).map((r) => r.id);
      assert.equal(remainingPendingIds.includes(untrustedPendingId), false);
      assert.equal(remainingPendingIds.includes(trustedOfficialPendingId), false);
      assert.equal(remainingPendingIds.includes(adminOfficialActiveId), false);

      // Rider B cannot resolve Rider A's active condition
      await h.setRider(RIDER_B);
      await assert.rejects(
        () => h.query(`select public.resolve_route_condition($1::uuid)`, [untrustedPendingId]),
        /Not authorized to resolve/,
      );
      // Rider B sees active + expired (3 rows), never pending_review or rejected
      const bStatuses = (await h.all(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions`)).map((r) => r.status);
      assert.equal(bStatuses.includes('rejected'), false);
      assert.equal(bStatuses.includes('pending_review'), false);
      assert.equal(bStatuses.filter((s) => s === 'active').length, 2);
      assert.equal(bStatuses.filter((s) => s === 'expired').length, 1);

      // Author A resolves own active condition; double-resolve fails
      await h.setRider(RIDER_A);
      await h.query(`select public.resolve_route_condition($1::uuid)`, [untrustedPendingId]);
      await assert.rejects(
        () => h.query(`select public.resolve_route_condition($1::uuid)`, [untrustedPendingId]),
        /Only active conditions can be resolved/,
      );

      // Anon sees resolved, active, expired — still never pending_review or rejected
      await h.setAnon();
      const anonStatuses = (await h.all(`select ${SAFE_CONDITION_COLUMNS} from public.route_conditions`)).map((r) => r.status);
      assert.equal(anonStatuses.includes('rejected'), false);
      assert.equal(anonStatuses.includes('pending_review'), false);
      assert.equal(anonStatuses.includes('resolved'), true);
      assert.equal(anonStatuses.includes('expired'), true);
      assert.equal(anonStatuses.includes('active'), true);

      // Verify stored reviewer metadata as superuser
      await h.setSuper();
      const approved = await h.first(`select status, reviewed_by, reviewed_at, moderation_note from public.route_conditions where id = $1`, [untrustedPendingId]);
      assert.equal(approved.status, 'resolved');
      assert.equal(approved.reviewed_by, RIDER_ADMIN);
      assert.ok(approved.reviewed_at);
      assert.equal(approved.moderation_note, 'Verified photo');

      const rejected = await h.first(`select status, reviewed_by, reviewed_at, moderation_note from public.route_conditions where id = $1`, [trustedOfficialPendingId]);
      assert.equal(rejected.status, 'rejected');
      assert.equal(rejected.reviewed_by, RIDER_ADMIN);
      assert.ok(rejected.reviewed_at);
      assert.equal(rejected.moderation_note, 'Needs link');

      const expired = await h.first(`select status, reviewed_by, reviewed_at, moderation_note from public.route_conditions where id = $1`, [adminOfficialActiveId]);
      assert.equal(expired.status, 'expired');
      assert.equal(expired.reviewed_by, RIDER_ADMIN);
      assert.ok(expired.reviewed_at);
      assert.equal(expired.moderation_note, 'Reopened');
    }));
  } finally {
    await h.db.close();
  }
}

async function runSuiteTripsPassport00400(runtime, rep) {
  rep.suite('Suite D · 20261224000400_trips_and_passport');
  const h = await initBaseDb(runtime, { withExplorePage: true, withModeration: false });
  const sql00400 = readMigration('20261224000400_trips_and_passport');
  const rb00400 = readRollback('20261224000400_trips_and_passport.rollback.sql');
  const routeId = h.legacyRouteId;

  const rawTokenScrubbed = 'rm-review-trip-share-token-scrubbed-01';
  const rawTokenWithNotes = 'rm-review-trip-share-token-withnotes-2';
  const rawTokenExpired = 'rm-review-trip-share-token-expired-003';
  const expectedScrubbedHash = createHash('sha256').update(rawTokenScrubbed, 'utf8').digest('hex');

  try {
    await rep.check('applies cleanly and is idempotent with RLS enabled on all 3 tables', async () => {
      await h.run(sql00400);
      await h.run(sql00400);
      for (const tbl of ['rider_trips', 'trip_shares', 'passport_checkins']) {
        const rls = await h.first(`select relrowsecurity from pg_class where oid = 'public.${tbl}'::regclass`);
        assert.equal(rls.relrowsecurity, true, `${tbl} must enable RLS`);
      }
    });

    await rep.check('anon is denied direct access to all 3 private tables and owner RPCs', withSuperReset(h, async () => {
      await h.setAnon();
      for (const tbl of ['rider_trips', 'trip_shares', 'passport_checkins']) {
        await assert.rejects(() => h.query(`select * from public.${tbl}`), /permission denied/);
      }
      await assert.rejects(
        () => h.query(`select * from public.create_trip_share($1::uuid, $2::text, '{}'::jsonb, false, null)`, [routeId, rawTokenScrubbed]),
        /permission denied/,
      );
      await assert.rejects(
        () => h.query(`select public.revoke_trip_share($1::uuid)`, [routeId]),
        /permission denied/,
      );
      await assert.rejects(
        () => h.query(`select public.strip_private_notes_jsonb('{}'::jsonb)`),
        /permission denied/,
      );
    }));

    await rep.check('rider_trips ownership, reserve < range check, updated_at trigger, and 2-rider isolation', withSuperReset(h, async () => {
      await h.setRider(RIDER_A);
      await assert.rejects(
        () => h.query(
          `insert into public.rider_trips(owner_id, name, tank_range_km, reserve_buffer_km)
           values ($1, 'Invalid Range', 100, 100)`,
          [RIDER_A],
        ),
        /rider_trips_reserve_lt_range/,
      );
      await assert.rejects(
        () => h.query(
          `insert into public.rider_trips(owner_id, name) values ($1, 'Spoof B')`,
          [RIDER_B],
        ),
        /row-level security/,
      );

      const trip = await h.first(
        `insert into public.rider_trips(owner_id, name, days, tank_range_km, reserve_buffer_km, private_note)
         values ($1, 'Two-Day Mogollon', '[{"dayNumber":1,"privateNote":"gate code 1234"}]'::jsonb, 260, 40, 'meet at secret diner')
         returning id, created_at, updated_at`,
        [RIDER_A],
      );
      await h.query(`update public.rider_trips set name = 'Two-Day Mogollon v2' where id = $1`, [trip.id]);
      const bumped = await h.first(`select updated_at from public.rider_trips where id = $1`, [trip.id]);
      assert.ok(new Date(bumped.updated_at) >= new Date(trip.updated_at));

      // Rider B cannot see, update, or delete Rider A's trip
      await h.setRider(RIDER_B);
      assert.equal((await h.first(`select count(*)::int as n from public.rider_trips`)).n, 0);
      const upd = await h.query(`update public.rider_trips set name = 'Hijacked' where id = $1 returning id`, [trip.id]);
      assert.equal(upd.rows.length, 0);
      const del = await h.query(`delete from public.rider_trips where id = $1 returning id`, [trip.id]);
      assert.equal(del.rows.length, 0);

      // Rider B cannot create a share on Rider A's trip
      await assert.rejects(
        () => h.query(
          `select * from public.create_trip_share($1::uuid, $2::text, '{"name":"Hijack"}'::jsonb, false, null)`,
          [trip.id, rawTokenScrubbed],
        ),
        /Trip not found or not owned/,
      );

      await h.setRider(RIDER_A);
      const snapshot = {
        name: 'Two-Day Mogollon v2',
        privateNote: 'top-level secret',
        private_note: 'snake secret',
        days: [
          {
            dayNumber: 1,
            title: 'Day 1',
            privateNote: 'day secret',
            rides: [{ routeId, reversed: false, privateNote: 'ride secret' }],
            stops: [{ kind: 'lodging', label: 'Camp', private_note: 'lock code 999' }],
          },
        ],
      };

      // Reject short token
      await assert.rejects(
        () => h.query(
          `select * from public.create_trip_share($1::uuid, 'too-short', $2::jsonb, false, null)`,
          [trip.id, JSON.stringify(snapshot)],
        ),
        /Invalid share token length/,
      );

      const scrubbedShare = await h.first(
        `select * from public.create_trip_share($1::uuid, $2::text, $3::jsonb, false, now() + interval '1 day')`,
        [trip.id, rawTokenScrubbed, JSON.stringify(snapshot)],
      );
      const optedInShare = await h.first(
        `select * from public.create_trip_share($1::uuid, $2::text, $3::jsonb, true, null)`,
        [trip.id, rawTokenWithNotes, JSON.stringify(snapshot)],
      );
      await h.first(
        `select * from public.create_trip_share($1::uuid, $2::text, $3::jsonb, false, now() - interval '1 minute')`,
        [trip.id, rawTokenExpired, JSON.stringify(snapshot)],
      );

      // Verify token stored strictly as SHA-256 hex (never raw token)
      const storedRow = await h.first(`select token_hash, snapshot::text as snap_text from public.trip_shares where id = $1`, [scrubbedShare.id]);
      assert.equal(storedRow.token_hash, expectedScrubbedHash);
      assert.equal(storedRow.snap_text.includes('secret'), false, 'privateNote/private_note must be stripped at storage time');
      assert.equal(storedRow.snap_text.includes('lock code'), false);

      // Unrelated Rider B and anon can read valid unrevoked share WITHOUT owner_id/token_hash/private notes
      for (const switchRole of [() => h.setAnon(), () => h.setRider(RIDER_B)]) {
        await switchRole();
        const got = (await h.first(`select public.get_shared_trip($1::text) as p`, [rawTokenScrubbed])).p;
        assert.ok(got);
        assert.deepEqual(Object.keys(got).sort(), ['createdAt', 'expiresAt', 'includePrivateNotes', 'snapshot']);
        assert.equal(got.includePrivateNotes, false);
        assert.equal(JSON.stringify(got.snapshot).includes('secret'), false);
        assert.equal(JSON.stringify(got.snapshot).includes('lock code'), false);
        assert.equal(got.snapshot.name, 'Two-Day Mogollon v2');

        // Opt-in share includes private notes when owner explicitly requested it
        const gotNotes = (await h.first(`select public.get_shared_trip($1::text) as p`, [rawTokenWithNotes])).p;
        assert.equal(gotNotes.includePrivateNotes, true);
        assert.equal(gotNotes.snapshot.privateNote, 'top-level secret');

        // Expired share and short token return null
        assert.equal((await h.first(`select public.get_shared_trip($1::text) as p`, [rawTokenExpired])).p, null);
        assert.equal((await h.first(`select public.get_shared_trip('short') as p`)).p, null);
      }

      // Rider B cannot see trip_shares rows or revoke Rider A's share
      await h.setRider(RIDER_B);
      assert.equal((await h.first(`select count(*)::int as n from public.trip_shares`)).n, 0);
      assert.equal((await h.first(`select public.revoke_trip_share($1::uuid) as ok`, [scrubbedShare.id])).ok, false);

      // Owner A revokes share; subsequent fetches return null for anon, Rider B, and Rider A
      await h.setRider(RIDER_A);
      assert.equal((await h.first(`select public.revoke_trip_share($1::uuid) as ok`, [scrubbedShare.id])).ok, true);
      assert.equal((await h.first(`select public.revoke_trip_share($1::uuid) as ok`, [scrubbedShare.id])).ok, false);

      for (const switchRole of [() => h.setAnon(), () => h.setRider(RIDER_B), () => h.setRider(RIDER_A)]) {
        await switchRole();
        assert.equal((await h.first(`select public.get_shared_trip($1::text) as p`, [rawTokenScrubbed])).p, null);
      }

      // Deleting rider_trips cascades trip_shares
      await h.setRider(RIDER_A);
      await h.query(`delete from public.rider_trips where id = $1`, [trip.id]);
      assert.equal((await h.first(`select count(*)::int as n from public.trip_shares`)).n, 0);
      assert.equal((await h.first(`select public.get_shared_trip($1::text) as p`, [rawTokenWithNotes])).p, null);
    }));

    await rep.check('passport_checkins constraints, defaults, updated_at trigger, and 2-rider isolation', withSuperReset(h, async () => {
      await h.setRider(RIDER_A);
      await assert.rejects(
        () => h.query(
          `insert into public.passport_checkins(user_id, route_id, accuracy_rating) values ($1, $2, 6)`,
          [RIDER_A, routeId],
        ),
        /accuracy_rating/,
      );
      await assert.rejects(
        () => h.query(
          `insert into public.passport_checkins(user_id, route_id, photo_url) values ($1, $2, 'javascript:alert(1)')`,
          [RIDER_A, routeId],
        ),
        /photo_url/,
      );
      await assert.rejects(
        () => h.query(
          `insert into public.passport_checkins(user_id, route_id, photo_url) values ($1, $2, 'data:image/svg+xml;base64,PHN2Zz4=')`,
          [RIDER_A, routeId],
        ),
        /photo_url/,
      );
      await assert.rejects(
        () => h.query(
          `insert into public.passport_checkins(user_id, route_id, conditions_summary) values ($1, $2, 'spoof')`,
          [RIDER_B, routeId],
        ),
        /row-level security/,
      );

      const chk = await h.first(
        `insert into public.passport_checkins(user_id, route_id, accuracy_rating, perceived_difficulty, conditions_summary, photo_url)
         values ($1, $2, 5, 'Technical', 'Loose gravel on switchbacks', 'https://example.com/ride.webp')
         returning id, visibility, moderation_status`,
        [RIDER_A, routeId],
      );
      assert.equal(chk.visibility, 'private');
      assert.equal(chk.moderation_status, 'not_submitted');

      await h.setRider(RIDER_B);
      assert.equal((await h.first(`select count(*)::int as n from public.passport_checkins`)).n, 0);
      assert.equal((await h.query(`update public.passport_checkins set conditions_summary = 'hack' where id = $1 returning id`, [chk.id])).rows.length, 0);
      assert.equal((await h.query(`delete from public.passport_checkins where id = $1 returning id`, [chk.id])).rows.length, 0);

      await h.setRider(RIDER_A);
      await h.query(`delete from public.passport_checkins where id = $1`, [chk.id]);
      assert.equal((await h.first(`select count(*)::int as n from public.passport_checkins`)).n, 0);
    }));

    await rep.check('passport_checkins moderation guard blocks riders from setting approved/rejected', async () => {
      const hGuard = await initBaseDb(runtime, { withExplorePage: true, withModeration: false });
      try {
        await hGuard.run(sql00400);
        const guardRouteId = hGuard.legacyRouteId;

        const fnMeta = await hGuard.first(`
          select p.prosecdef, p.proconfig
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'enforce_passport_checkins_moderation'
        `);
        assert.ok(fnMeta, 'Missing enforce_passport_checkins_moderation function');
        assert.equal(fnMeta.prosecdef, false, 'enforce_passport_checkins_moderation must be SECURITY INVOKER');
        assert.ok(
          Array.isArray(fnMeta.proconfig) && fnMeta.proconfig.some((c) => c === 'search_path=""' || c === 'search_path='),
          `enforce_passport_checkins_moderation must pin empty search_path (got ${JSON.stringify(fnMeta.proconfig)})`,
        );

        const trg = await hGuard.first(`
          select 1 as ok
          from pg_trigger
          where tgrelid = 'public.passport_checkins'::regclass
            and tgname = 'trg_passport_checkins_moderation_guard'
            and not tgisinternal
        `);
        assert.ok(trg, 'Missing trg_passport_checkins_moderation_guard trigger');

        const assertDenied42501 = async (promise, label) => {
          let caught = null;
          try {
            await promise;
          } catch (err) {
            caught = err;
          }
          assert.ok(caught, `${label}: expected moderation guard to reject`);
          assert.match(
            caught instanceof Error ? caught.message : String(caught),
            /Riders cannot set passport_checkins moderation_status to approved or rejected/,
          );
          if (caught && typeof caught === 'object' && 'code' in caught && caught.code !== undefined) {
            assert.equal(caught.code, '42501', `${label}: expected SQLSTATE 42501`);
          }
        };

        await hGuard.setRider(RIDER_A);
        for (const forbidden of ['approved', 'rejected']) {
          await assertDenied42501(
            hGuard.query(
              `insert into public.passport_checkins(user_id, route_id, moderation_status) values ($1, $2, $3)`,
              [RIDER_A, guardRouteId, forbidden],
            ),
            `INSERT ${forbidden}`,
          );
        }

        const row = await hGuard.first(
          `insert into public.passport_checkins(user_id, route_id, conditions_summary, moderation_status)
           values ($1, $2, 'Initial draft', 'not_submitted')
           returning id, moderation_status`,
          [RIDER_A, guardRouteId],
        );
        assert.equal(row.moderation_status, 'not_submitted');

        const submitted = await hGuard.first(
          `update public.passport_checkins set moderation_status = 'pending' where id = $1 returning moderation_status`,
          [row.id],
        );
        assert.equal(submitted.moderation_status, 'pending');

        for (const forbidden of ['approved', 'rejected']) {
          await assertDenied42501(
            hGuard.query(
              `update public.passport_checkins set moderation_status = $1 where id = $2`,
              [forbidden, row.id],
            ),
            `UPDATE pending -> ${forbidden}`,
          );
        }

        // Privileged backend role can still transition moderation_status to approved
        await hGuard.setSuper();
        const approved = await hGuard.first(
          `update public.passport_checkins set moderation_status = 'approved' where id = $1 returning moderation_status`,
          [row.id],
        );
        assert.equal(approved.moderation_status, 'approved');

        // Owner can still update non-moderation fields without changing moderation_status
        await hGuard.setRider(RIDER_A);
        const edited = await hGuard.first(
          `update public.passport_checkins set conditions_summary = 'Updated note' where id = $1 returning moderation_status, conditions_summary`,
          [row.id],
        );
        assert.equal(edited.moderation_status, 'approved');
        assert.equal(edited.conditions_summary, 'Updated note');

        // Owner still cannot transition approved -> rejected
        await assertDenied42501(
          hGuard.query(
            `update public.passport_checkins set moderation_status = 'rejected' where id = $1`,
            [row.id],
          ),
          'UPDATE approved -> rejected',
        );
      } finally {
        await hGuard.db.close();
      }
    });

    await rep.check('guarded rollback refuses populated 00400 tables, rolls back cleanly, and preserves rows', async () => {
      const hPop = await initBaseDb(runtime, { withExplorePage: true, withModeration: false });
      try {
        await hPop.run(sql00400);
        const popRouteId = hPop.legacyRouteId;

        // First: only passport_checkins populated
        await hPop.setRider(RIDER_A);
        const chk = await hPop.first(
          `insert into public.passport_checkins(user_id, route_id, conditions_summary)
           values ($1, $2, 'Preserve me')
           returning id`,
          [RIDER_A, popRouteId],
        );
        await hPop.setSuper();

        await expectGuardedRollback(
          hPop,
          rb00400,
          /Aborting rollback of 20261224000400_trips_and_passport before any drops: user data exists in public\.passport_checkins\./,
          'rb00400 passport_checkins populated',
        );
        assert.equal((await hPop.first(`select count(*)::int as n from public.passport_checkins`)).n, 1);
        assert.equal((await hPop.first(`select conditions_summary from public.passport_checkins where id = $1`, [chk.id])).conditions_summary, 'Preserve me');

        // Second: all three 00400 tables populated
        await hPop.setRider(RIDER_A);
        const trip = await hPop.first(
          `insert into public.rider_trips(owner_id, name, tank_range_km, reserve_buffer_km, private_note)
           values ($1, 'Preserve Trip', 240, 40, 'hidden note')
           returning id`,
          [RIDER_A],
        );
        const share = await hPop.first(
          `select * from public.create_trip_share($1::uuid, $2::text, $3::jsonb, false, now() + interval '1 day')`,
          [trip.id, rawTokenScrubbed, JSON.stringify({ name: 'Preserve Trip', privateNote: 'hidden note' })],
        );
        await hPop.setSuper();

        await expectGuardedRollback(
          hPop,
          rb00400,
          /Aborting rollback of 20261224000400_trips_and_passport before any drops: user data exists in public\.rider_trips, public\.trip_shares, public\.passport_checkins\./,
          'rb00400 all tables populated',
        );

        assert.equal((await hPop.first(`select count(*)::int as n from public.rider_trips`)).n, 1);
        assert.equal((await hPop.first(`select count(*)::int as n from public.trip_shares`)).n, 1);
        assert.equal((await hPop.first(`select count(*)::int as n from public.passport_checkins`)).n, 1);
        assert.equal((await hPop.first(`select name from public.rider_trips where id = $1`, [trip.id])).name, 'Preserve Trip');
        assert.ok((await hPop.first(`select id from public.trip_shares where id = $1`, [share.id])).id);
        assert.equal((await hPop.first(`select conditions_summary from public.passport_checkins where id = $1`, [chk.id])).conditions_summary, 'Preserve me');

        for (const sig of [
          'public.get_shared_trip(text)',
          'public.create_trip_share(uuid,text,jsonb,boolean,timestamptz)',
          'public.revoke_trip_share(uuid)',
          'public.strip_private_notes_jsonb(jsonb)',
          'public.enforce_passport_checkins_moderation()',
          'public.set_rm302_303_updated_at()',
        ]) {
          assert.ok((await hPop.first(`select to_regprocedure($1) as f`, [sig])).f, `${sig} must survive refused rollback`);
        }

        await hPop.setAnon();
        const shared = (await hPop.first(`select public.get_shared_trip($1::text) as p`, [rawTokenScrubbed])).p;
        assert.equal(shared?.snapshot?.name, 'Preserve Trip');
        assert.equal(JSON.stringify(shared.snapshot).includes('hidden note'), false);
      } finally {
        await hPop.db.close();
      }
    });

    await rep.check('empty rollback drops all 00400 objects cleanly in disposable PGlite and preserves routes + explore_routes_page', async () => {
      for (const tbl of ['passport_checkins', 'trip_shares', 'rider_trips']) {
        assert.equal((await h.first(`select count(*)::int as n from public.${tbl}`)).n, 0, `Expected ${tbl} to be empty before empty rollback`);
      }
      await h.run(rb00400);
      for (const tbl of ['passport_checkins', 'trip_shares', 'rider_trips']) {
        assert.equal((await h.first(`select to_regclass('public.${tbl}') as t`)).t, null);
      }
      assert.equal((await h.first(`select to_regprocedure('public.get_shared_trip(text)') as f`)).f, null);
      assert.equal((await h.first(`select to_regprocedure('public.create_trip_share(uuid,text,jsonb,boolean,timestamptz)') as f`)).f, null);
      assert.equal((await h.first(`select to_regprocedure('public.revoke_trip_share(uuid)') as f`)).f, null);
      assert.equal((await h.first(`select to_regprocedure('public.strip_private_notes_jsonb(jsonb)') as f`)).f, null);
      assert.equal((await h.first(`select to_regprocedure('public.enforce_passport_checkins_moderation()') as f`)).f, null);
      assert.equal((await h.first(`select to_regprocedure('public.set_rm302_303_updated_at()') as f`)).f, null);
      assert.equal((await h.first(`select count(*)::int as n from public.routes`)).n, 1);
      assert.equal((await h.first(`select public.explore_routes_page() as payload`)).payload.total, 1);
    });
  } finally {
    await h.db.close();
  }
}

async function runSuiteCombinedUpgradeRollback(runtime, rep) {
  rep.suite('Suite E · Combined 00200 + 00300 + 00400 upgrade, idempotency, security audit & reverse rollback');
  const h = await initBaseDb(runtime, {
    withExplorePage: true,
    withModeration: true,
    withPreexistingIndex: true,
  });

  const sql00200 = prepareMigration(runtime, readMigration('20261224000200_explore_bounds_and_clusters'));
  const sql00300 = readMigration('20261224000300_route_conditions');
  const sql00400 = readMigration('20261224000400_trips_and_passport');
  const rb00200 = readRollback('20261224000200_explore_bounds_and_clusters.rollback.sql');
  const rb00300 = readRollback('20261224000300_route_conditions.rollback.sql');
  const rb00400 = readRollback('20261224000400_trips_and_passport.rollback.sql');

  try {
    await rep.check('applies 00200 -> 00300 -> 00400 and re-applies cleanly', async () => {
      await h.run(sql00200);
      await h.run(sql00300);
      await h.run(sql00400);
      await h.run(sql00200);
      await h.run(sql00300);
      await h.run(sql00400);
      return 'double-apply succeeded';
    });

    await rep.check('all SECURITY DEFINER functions pin empty search_path and privileged grants match contract', async () => {
      const definerFns = [
        'route_conditions_actor_flags',
        'route_conditions_is_admin',
        'enforce_route_conditions_write',
        'resolve_route_condition',
        'moderate_route_condition',
        'list_pending_route_conditions',
        'create_trip_share',
        'revoke_trip_share',
        'get_shared_trip',
      ];
      for (const name of definerFns) {
        const row = await h.first(
          `select p.prosecdef, p.proconfig
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = $1`,
          [name],
        );
        assert.ok(row, `Missing function ${name}`);
        assert.equal(row.prosecdef, true, `${name} expected SECURITY DEFINER`);
        assert.ok(
          Array.isArray(row.proconfig) && row.proconfig.some((c) => c === 'search_path=""' || c === 'search_path='),
          `${name} must pin empty search_path (got ${JSON.stringify(row.proconfig)})`,
        );
      }

      // Verify 00300 RPC execute grants
      for (const sig of [
        'public.resolve_route_condition(uuid)',
        'public.moderate_route_condition(uuid, text, text)',
        'public.list_pending_route_conditions(integer)',
      ]) {
        const grants = await h.first(
          `select has_function_privilege('anon', $1, 'EXECUTE') as anon_exec,
                  has_function_privilege('authenticated', $1, 'EXECUTE') as auth_exec`,
          [sig],
        );
        assert.equal(grants.anon_exec, false, `${sig} must NOT be executable by anon`);
        assert.equal(grants.auth_exec, true, `${sig} must be executable by authenticated`);
      }

      // Verify 00300 column-level SELECT and table write restrictions
      for (const role of ['anon', 'authenticated']) {
        const tbl = await h.first(
          `select has_table_privilege($1, 'public.route_conditions', 'SELECT') as can_select_all,
                  has_table_privilege($1, 'public.route_conditions', 'UPDATE') as can_update,
                  has_table_privilege($1, 'public.route_conditions', 'DELETE') as can_delete`,
          [role],
        );
        assert.equal(tbl.can_select_all, false, `${role} must NOT have table-level SELECT on route_conditions`);
        assert.equal(tbl.can_update, false, `${role} must NOT have UPDATE on route_conditions`);
        assert.equal(tbl.can_delete, false, `${role} must NOT have DELETE on route_conditions`);

        for (const col of SAFE_CONDITION_COLUMNS_LIST) {
          const p = await h.first(
            `select has_column_privilege($1, 'public.route_conditions', $2, 'SELECT') as ok`,
            [role, col],
          );
          assert.equal(p.ok, true, `${role} must have SELECT on safe column route_conditions.${col}`);
        }
        for (const col of PRIVATE_CONDITION_COLUMNS) {
          const p = await h.first(
            `select has_column_privilege($1, 'public.route_conditions', $2, 'SELECT') as ok`,
            [role, col],
          );
          assert.equal(p.ok, false, `${role} must NOT have SELECT on private column route_conditions.${col}`);
        }
      }
      return `${definerFns.length} SECURITY DEFINER functions and 00300 column grants verified`;
    });

    await rep.check('reverse rollback 00400 -> 00300 -> 00200 leaves v1/v2/moderation/explore_page/preexisting index intact', async () => {
      await h.run(rb00400);
      await h.run(rb00300);
      await h.run(rb00200);

      assert.equal((await h.first(`select count(*)::int as n from public.routes`)).n, 1);
      assert.ok((await h.first(`select to_regclass('public.routes_created_at_id_idx') as rel`)).rel);
      assert.ok((await h.first(`select to_regclass('public.moderation_admins') as rel`)).rel);
      assert.equal((await h.first(`select public.explore_routes_page() as payload`)).payload.total, 1);

      // Re-apply full stack after reverse rollback
      await h.run(sql00200);
      await h.run(sql00300);
      await h.run(sql00400);
      assert.equal((await callExploreBounds(h, { limit: 10 })).total, 1);
    });
  } finally {
    await h.db.close();
  }
}

async function runBenchmark10k(runtime, rep) {
  const modeLabel = runtime.usePostgis ? 'real PostGIS' : 'PGlite WASM stand-in';
  rep.suite(`Suite F · Synthetic 10,000-route discovery benchmark (${modeLabel})`);
  const h = await initBaseDb(runtime, {
    withExplorePage: true,
    withModeration: false,
    seedRoutes: false,
  });

  const sql00200 = prepareMigration(runtime, readMigration('20261224000200_explore_bounds_and_clusters'));
  const pt = fixturePointFn(runtime);
  let metrics = null;

  try {
    await h.run(sql00200);
    let postgisLibVersion = null;
    if (runtime.usePostgis) {
      postgisLibVersion = (await h.first(`select extensions.postgis_lib_version() as v`)).v;
    }

    await rep.check('seed 10,000 deterministic routes + stages (with ~2 KB roadCache) + tags + rider state', async () => {
      const t0 = performance.now();
      const dummyPoly = 'a'.repeat(1800);
      await h.run(`
        insert into public.routes(id, title, description, start_point, end_point, distance, duration, created_by, upvotes, downvotes, created_at)
        select
          ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
          case when i < 600 then 'Tucson Stage ' || i else 'Catalog Stage ' || i end,
          case when i < 600 then 'Synthetic Tucson corridor ' || i else 'Synthetic regional route ' || i end,
          case
            when i < 600 then ${pt}(
              -111.25 + ((i / 30) / 20.0) * 0.60,
              32.00 + ((i % 30) / 30.0) * 0.45
            )
            when i = 9998 then ${pt}(175.0, 0.5)
            when i = 9999 then ${pt}(-175.0, -0.5)
            else ${pt}(
              -114.5 + (((i - 600) / 100) / 94.0) * 5.0,
              33.1 + (((i - 600) % 100) / 100.0) * 3.0
            )
          end,
          ${pt}(-111.0, 33.5),
          20 + (i % 90),
          make_interval(mins => 30 + (i % 120)),
          '${RIDER_A}'::uuid,
          (i % 40),
          (i % 5),
          '2025-01-01T00:00:00Z'::timestamptz + (i || ' minutes')::interval
        from generate_series(0, 9999) as s(i);

        insert into public.route_stages(route_id, details)
        select
          ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
          jsonb_build_object(
            'surface', case when i % 3 = 0 then 'gravel' when i % 3 = 1 then 'mixed' else 'paved' end,
            'region', case when i < 600 then 'Tucson' else 'Northern AZ' end,
            'subtitle', 'Desert canyon stage',
            'roadCache', jsonb_build_object('polyline', '${dummyPoly}')
          )
        from generate_series(0, 9999) as s(i);

        insert into public.route_tags(route_id, tag)
        select
          ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
          case when i % 2 = 0 then 'curves' else 'mountain' end
        from generate_series(0, 9999) as s(i);

        insert into public.completed_routes(route_id, user_id)
        select ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, '${RIDER_A}'::uuid
        from generate_series(0, 99) as s(i);

        insert into public.route_bookmarks(route_id, user_id)
        select ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, '${RIDER_A}'::uuid
        from generate_series(100, 149) as s(i);

        analyze public.routes;
        analyze public.route_stages;
        analyze public.route_tags;
      `);
      const seedMs = Number((performance.now() - t0).toFixed(1));
      assert.equal((await h.first(`select count(*)::int as n from public.routes`)).n, 10000);
      return `seeded in ${seedMs} ms`;
    });

    await rep.check('bounded Tucson pages 1-3, filtered query, global cap, payload size, and zero duplicates', withSuperReset(h, async () => {
      await h.setRider(RIDER_A);

      const t1 = performance.now();
      const p1 = await callExploreBounds(h, {
        ...TUCSON_BOUNDS,
        originLat: TUCSON_CENTER.lat,
        originLng: TUCSON_CENTER.lng,
        sort: 'distance',
        limit: 20,
        offset: 0,
        includeMapPins: true,
        maxPins: 400,
      });
      const p1Ms = Number((performance.now() - t1).toFixed(1));

      const t2 = performance.now();
      const p2 = await callExploreBounds(h, {
        ...TUCSON_BOUNDS,
        originLat: TUCSON_CENTER.lat,
        originLng: TUCSON_CENTER.lng,
        sort: 'distance',
        limit: 20,
        offset: 20,
        includeMapPins: false,
      });
      const p2Ms = Number((performance.now() - t2).toFixed(1));

      const p3 = await callExploreBounds(h, {
        ...TUCSON_BOUNDS,
        originLat: TUCSON_CENTER.lat,
        originLng: TUCSON_CENTER.lng,
        sort: 'distance',
        limit: 20,
        offset: 40,
        includeMapPins: false,
      });

      const tFilt = performance.now();
      const filt = await callExploreBounds(h, {
        ...TUCSON_BOUNDS,
        originLat: TUCSON_CENTER.lat,
        originLng: TUCSON_CENTER.lng,
        surface: 'gravel',
        tags: ['curves'],
        maxFromKm: 50,
        sort: 'distance',
        limit: 20,
        offset: 0,
        includeMapPins: true,
        maxPins: 400,
      });
      const filtMs = Number((performance.now() - tFilt).toFixed(1));

      const tGlob = performance.now();
      const glob = await callExploreBounds(h, {
        sort: 'newest',
        limit: 20,
        offset: 0,
        includeMapPins: true,
        maxPins: 400,
      });
      const globMs = Number((performance.now() - tGlob).toFixed(1));

      assert.equal(p1.total, 600);
      assert.equal(p1.items.length, 20);
      assert.equal(p1.pins.length, 400);
      assert.equal(p1.pinsTruncated, true);
      assert.equal(p1.hasMore, true);
      assert.equal(p2.pins.length, 0);
      assert.equal(p3.pins.length, 0);
      assert.equal(glob.total, 10000);
      assert.equal(glob.pins.length, 400);
      assert.equal(glob.pinsTruncated, true);

      const merged = [...p1.items, ...p2.items, ...p3.items];
      assert.equal(new Set(merged.map((x) => x.id)).size, 60, 'Expected 60 unique Tucson IDs across pages 1-3');
      assert.deepEqual(merged.map((x) => x.page_rank), Array.from({ length: 60 }, (_, idx) => idx + 1));

      for (const item of [...merged, ...glob.items]) {
        assert.equal('roadCache' in item.details, false, 'roadCache must be stripped from payload');
        assert.equal('roadGeometry' in item.details, false, 'roadGeometry must be stripped from payload');
      }

      const p1Bytes = Buffer.byteLength(JSON.stringify(p1), 'utf8');
      const p2Bytes = Buffer.byteLength(JSON.stringify(p2), 'utf8');
      const globBytes = Buffer.byteLength(JSON.stringify(glob), 'utf8');
      const rawStageBytes = (await h.first(`select pg_catalog.sum(pg_catalog.octet_length(details::text))::bigint as b from public.route_stages`)).b;

      const explainRow = await h.first(`
        explain (format json)
        select id from public.routes
        where start_point::geometry && extensions.st_makeenvelope(${TUCSON_BOUNDS.west}, ${TUCSON_BOUNDS.south}, ${TUCSON_BOUNDS.east}, ${TUCSON_BOUNDS.north}, 4326)
      `);
      const planRoot = explainRow['QUERY PLAN'][0].Plan;
      const planInfo = inspectExplainPlan(planRoot);

      metrics = {
        spatialEngine: runtime.usePostgis ? 'postgis' : 'standin',
        ...(runtime.usePostgis ? { postgisLibVersion } : {}),
        tucsonPage1Ms: p1Ms,
        tucsonPage2Ms: p2Ms,
        tucsonFilteredMs: filtMs,
        tucsonFilteredTotal: filt.total,
        globalPage1Ms: globMs,
        tucsonPage1Bytes: p1Bytes,
        tucsonPage2Bytes: p2Bytes,
        globalPage1Bytes: globBytes,
        raw10kStageJsonBytes: Number(rawStageBytes),
        page1VsRawStagePct: Number(((p1Bytes / Number(rawStageBytes)) * 100).toFixed(3)),
        explainNodeType: planInfo.nodeType,
        explainPlanPath: planInfo.planPath,
        explainIndexName: planInfo.indexName,
        explainUsesGistIndex: planInfo.usesGistIndex,
        explainNote: runtime.usePostgis
          ? (planInfo.usesGistIndex
            ? `Real PostGIS bounds query used ${planInfo.indexName} (${planInfo.planPath}).`
            : `Real PostGIS bounds query did not use routes_start_point_gist_idx (${planInfo.planPath}).`)
          : 'Stand-in extensions.&& is not bound to point_ops; re-run with --postgis to verify GiST index scans.',
        ...(runtime.usePostgis
          ? {}
          : {
            standinExplainNodeType: planInfo.nodeType,
            standinExplainNote: 'Stand-in extensions.&& is not bound to point_ops; verify GiST index scan on real PostGIS in staging.',
          }),
      };

      if (runtime.usePostgis) {
        assert.ok(
          planInfo.usesGistIndex,
          `Expected real PostGIS bounds query to use routes_start_point_gist_idx, got: ${planInfo.planPath}${planInfo.indexName ? ` (index: ${planInfo.indexName})` : ''}`,
        );
      }
      assert.ok(p1Bytes < Number(rawStageBytes) * 0.02, `Expected page 1 (${p1Bytes} B) < 2% of raw 10k stage JSON (${rawStageBytes} B)`);
      return metrics;
    }));
  } finally {
    await h.db.close();
  }
  return metrics;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const runtime = await loadPGliteRuntime(args);
  const modeNotes = runtime.usePostgis ? POSTGIS_MODE_DOC : STANDINS_DOC;
  const versionTag = runtime.pgliteVersion ? ` v${runtime.pgliteVersion}` : '';
  const postgisTag = runtime.usePostgis
    ? `, PostGIS extension: ${runtime.postgisEntry}${runtime.postgisExtensionVersion ? ` v${runtime.postgisExtensionVersion}` : ''}`
    : '';

  console.log(`RocketMoto additive migration review (mode: ${runtime.usePostgis ? 'postgis' : 'standin'}, PGlite: ${runtime.pgliteEntry}${versionTag}${postgisTag})`);
  console.log(runtime.usePostgis ? 'PostGIS mode notes:' : 'PostGIS & GoTrue stand-in limitations:');
  for (const line of modeNotes) {
    console.log(`  - ${line}`);
  }

  const rep = createReporter();
  let benchmarkMetrics = null;

  await runSuiteExplore00200(runtime, rep);
  await runSuiteConditions00300FailClosed(runtime, rep);
  await runSuiteConditions00300WithModeration(runtime, rep);
  await runSuiteTripsPassport00400(runtime, rep);
  await runSuiteCombinedUpgradeRollback(runtime, rep);
  if (!args.skipBench) {
    benchmarkMetrics = await runBenchmark10k(runtime, rep);
  }

  const summary = rep.summary();
  console.log(`\nSummary: ${summary.passed}/${summary.total} passed, ${summary.failed} failed.`);
  console.log('Review caveats:');
  for (const note of CAVEATS_FOR_REVIEW) {
    console.log(`  - ${note}`);
  }

  if (args.jsonOut) {
    const payload = {
      generatedAt: new Date().toISOString(),
      mode: runtime.usePostgis ? 'postgis' : 'standin',
      pgliteEntry: runtime.pgliteEntry,
      pgliteVersion: runtime.pgliteVersion,
      ...(runtime.usePostgis
        ? {
          postgisExtensionEntry: runtime.postgisEntry,
          postgisExtensionVersion: runtime.postgisExtensionVersion,
          postgisLibVersion: benchmarkMetrics?.postgisLibVersion ?? null,
          notes: POSTGIS_MODE_DOC,
        }
        : {
          standins: STANDINS_DOC,
        }),
      caveats: CAVEATS_FOR_REVIEW,
      benchmark: benchmarkMetrics,
      summary: {
        total: summary.total,
        passed: summary.passed,
        failed: summary.failed,
      },
      checks: summary.results,
    };
    writeFileSync(args.jsonOut, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`Wrote JSON report to ${args.jsonOut}`);
  }

  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`Fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
