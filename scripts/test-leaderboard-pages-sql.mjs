// Isolated PostGIS integration test for 20261224000500_leaderboard_pages.sql.
// Usage:
//   PGLITE_MODULE=<path-to-@electric-sql/pglite> \
//   POSTGIS_MODULE=<path-to-@electric-sql/pglite-postgis> \
//   node scripts/test-leaderboard-pages-sql.mjs
//
// Expects a disposable in-memory PGlite instance with PostGIS (never touches live DBs).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const migrationSql = readFileSync(
  path.join(repoRoot, 'supabase/migrations/20261224000500_leaderboard_pages.sql'),
  'utf8',
);
const rollbackSql = readFileSync(
  path.join(repoRoot, 'supabase/rollbacks/20261224000500_leaderboard_pages.sql'),
  'utf8',
);

async function createDb() {
  const pgliteMod = process.env.PGLITE_MODULE || '@electric-sql/pglite';
  const postgisMod = process.env.POSTGIS_MODULE || '@electric-sql/pglite-postgis';
  const { PGlite } = await import(pgliteMod);
  let extensions = {};
  try {
    const pg = await import(postgisMod);
    if (pg.postgis) extensions = { postgis: pg.postgis };
  } catch {
    // Allow running with spatial stand-ins only when PostGIS package is unavailable.
  }
  return new PGlite({ extensions });
}

async function main() {
  const db = await createDb();
  let passed = 0;
  const check = async (label, fn) => {
    await fn();
    passed += 1;
    console.log(`PASS ${label}`);
  };

  try {
    await db.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
      END $$;

      CREATE TABLE public.users (
        id uuid PRIMARY KEY,
        username text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        location text,
        theme text NOT NULL DEFAULT 'dark',
        distance_unit text NOT NULL DEFAULT 'mi',
        email text
      );

      CREATE TABLE public.routes (
        id uuid PRIMARY KEY,
        title text NOT NULL,
        distance double precision NOT NULL DEFAULT 0,
        created_by uuid NOT NULL REFERENCES public.users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        upvotes integer NOT NULL DEFAULT 0,
        downvotes integer NOT NULL DEFAULT 0
      );

      CREATE TABLE public.route_stages (
        route_id uuid PRIMARY KEY REFERENCES public.routes(id) ON DELETE CASCADE,
        details jsonb NOT NULL DEFAULT '{}'::jsonb
      );

      CREATE TABLE public.completed_routes (
        id uuid PRIMARY KEY,
        route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        completed_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE public.route_comments (
        id uuid PRIMARY KEY,
        route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        content text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.route_stages ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.completed_routes ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.route_comments ENABLE ROW LEVEL SECURITY;

      CREATE POLICY users_public_read ON public.users FOR SELECT TO anon, authenticated USING (true);
      CREATE POLICY routes_public_read ON public.routes FOR SELECT TO anon, authenticated USING (true);
      CREATE POLICY stages_public_read ON public.route_stages FOR SELECT TO anon, authenticated USING (true);
      CREATE POLICY completions_public_read ON public.completed_routes FOR SELECT TO anon, authenticated USING (true);
      CREATE POLICY comments_public_read ON public.route_comments FOR SELECT TO anon, authenticated USING (true);

      GRANT USAGE ON SCHEMA public TO anon, authenticated;
      GRANT SELECT (id, username, created_at) ON public.users TO anon, authenticated;
      GRANT SELECT ON public.routes, public.route_stages, public.completed_routes, public.route_comments TO anon, authenticated;
    `);

    // Seed 3 riders (private columns populated to prove RPC never leaks them).
    const u1 = '00000000-0000-0000-0000-000000000001';
    const u2 = '00000000-0000-0000-0000-000000000002';
    const u3 = '00000000-0000-0000-0000-000000000003';
    await db.exec(`
      INSERT INTO public.users (id, username, location, email, theme, distance_unit) VALUES
        ('${u1}', 'AlphaRider', '33.4484,-112.0740', 'alpha@example.invalid', 'dark', 'mi'),
        ('${u2}', 'BravoRider', '32.2226,-110.9747', 'bravo@example.invalid', 'light', 'km'),
        ('${u3}', 'QuietRider', '34.0000,-111.0000', 'quiet@example.invalid', 'dark', 'mi');
    `);

    // Seed 12 routes for pagination and deterministic tie-breaking.
    const routeValues = [];
    const stageValues = [];
    for (let i = 1; i <= 12; i += 1) {
      const id = `10000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
      const owner = i <= 7 ? u1 : u2;
      const title = i === 2 ? 'Alpha Tie' : i === 3 ? 'alpha tie' : `Route ${String(i).padStart(2, '0')}`;
      const upvotes = i === 1 ? 20 : i <= 3 ? 10 : 12 - i;
      const downvotes = i === 1 ? 2 : i === 2 ? 5 : i === 3 ? 5 : 0;
      routeValues.push(`('${id}', '${title}', ${10 + i}, '${owner}', ${upvotes}, ${downvotes})`);
      stageValues.push(`('${id}', '{"region":"Arizona","roadCache":{"polyline":"secret"}}'::jsonb)`);
    }
    await db.exec(`
      INSERT INTO public.routes (id, title, distance, created_by, upvotes, downvotes) VALUES
        ${routeValues.join(',')};
      INSERT INTO public.route_stages (route_id, details) VALUES
        ${stageValues.join(',')};
      INSERT INTO public.completed_routes (id, route_id, user_id) VALUES
        ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '${u1}'),
        ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '${u2}');
      INSERT INTO public.route_comments (id, route_id, user_id, content) VALUES
        ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '${u2}', 'Great road');
    `);

    await check('apply migration', async () => {
      await db.exec(migrationSql);
    });

    await check('functions are SECURITY INVOKER and enforce anon column grants', async () => {
      const meta = await db.query(`
        SELECT proname, prosecdef
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND proname IN ('leaderboard_routes_page', 'leaderboard_contributors_page')
        ORDER BY proname;
      `);
      assert.equal(meta.rows.length, 2);
      for (const row of meta.rows) {
        assert.equal(row.prosecdef, false, `${row.proname} must be SECURITY INVOKER`);
      }
    });

    await check('anon leaderboard_routes_page paginates deterministically without heavy fields', async () => {
      await db.exec('SET ROLE anon;');
      const p1Res = await db.query(`SELECT public.leaderboard_routes_page(10, 0, NULL) AS payload;`);
      const p2Res = await db.query(`SELECT public.leaderboard_routes_page(10, 10, NULL) AS payload;`);
      await db.exec('RESET ROLE;');

      const p1 = p1Res.rows[0].payload;
      const p2 = p2Res.rows[0].payload;
      assert.equal(p1.total, 12);
      assert.equal(p1.items.length, 10);
      assert.equal(p1.hasMore, true);
      assert.equal(p1.items[0].score, 18);
      assert.equal(p1.items[0].completion_count, 2);
      assert.equal(p1.items[0].region, 'Arizona');
      assert.equal('roadCache' in p1.items[0], false);

      assert.equal(p2.items.length, 2);
      assert.equal(p2.hasMore, false);
    });

    await check('anon leaderboard_routes_page filters by contributor and handles unknown IDs', async () => {
      await db.exec('SET ROLE anon;');
      const known = await db.query(`SELECT public.leaderboard_routes_page(10, 0, '${u2}') AS payload;`);
      const unknown = await db.query(`SELECT public.leaderboard_routes_page(10, 0, 'not-a-uuid') AS payload;`);
      await db.exec('RESET ROLE;');

      assert.equal(known.rows[0].payload.total, 5);
      assert.equal(known.rows[0].payload.contributor.username, 'BravoRider');
      assert.equal(known.rows[0].payload.contributor.location, undefined);
      assert.equal(known.rows[0].payload.contributor.email, undefined);

      assert.equal(unknown.rows[0].payload.total, 0);
      assert.equal(unknown.rows[0].payload.contributor, null);
    });

    await check('anon leaderboard_contributors_page returns accurate counts and no private user fields', async () => {
      await db.exec('SET ROLE anon;');
      const res = await db.query(`SELECT public.leaderboard_contributors_page(2, 0) AS payload;`);
      const page2 = await db.query(`SELECT public.leaderboard_contributors_page(2, 2) AS payload;`);
      await db.exec('RESET ROLE;');

      const p1 = res.rows[0].payload;
      assert.equal(p1.total, 3);
      assert.equal(p1.activeContributorCount, 2);
      assert.equal(p1.realCompletionCount, 2);
      assert.equal(p1.items.length, 2);
      assert.equal(p1.hasMore, true);
      assert.equal(p1.items[0].username, 'AlphaRider');
      assert.equal(p1.items[0].routes_created, 7);
      assert.equal(p1.items[0].completions, 1);
      assert.equal(p1.items[0].notes, 0);
      assert.equal(p1.items[1].username, 'BravoRider');
      assert.equal(p1.items[1].routes_created, 5);
      assert.equal(p1.items[1].completions, 1);
      assert.equal(p1.items[1].notes, 1);

      for (const item of p1.items) {
        assert.equal('email' in item, false);
        assert.equal('location' in item, false);
        assert.equal('theme' in item, false);
        assert.equal('distance_unit' in item, false);
      }

      assert.equal(page2.rows[0].payload.items.length, 1);
      assert.equal(page2.rows[0].payload.items[0].username, 'QuietRider');
      assert.equal(page2.rows[0].payload.hasMore, false);
    });

    await check('limit is clamped to 50 and offset clamped to >= 0', async () => {
      await db.exec('SET ROLE anon;');
      const res = await db.query(`SELECT public.leaderboard_routes_page(999, -10, NULL) AS payload;`);
      await db.exec('RESET ROLE;');
      assert.equal(res.rows[0].payload.limit, 50);
      assert.equal(res.rows[0].payload.offset, 0);
    });

    await check('rollback cleanly removes both RPCs', async () => {
      await db.exec(rollbackSql);
      const meta = await db.query(`
        SELECT proname
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND proname IN ('leaderboard_routes_page', 'leaderboard_contributors_page');
      `);
      assert.equal(meta.rows.length, 0);
    });

    console.log(`ALL ${passed} leaderboard SQL checks passed.`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
