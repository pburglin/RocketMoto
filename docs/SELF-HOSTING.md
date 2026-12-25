# Self-Hosting RocketMoto v2

This guide covers reproducible self-hosting for RocketMoto v2 using the actual SQL migrations, build scripts, and environment variables in this repository. All examples use placeholders; never commit real project URLs, keys, user UUIDs, or private rider data.

For a shorter overview of upgrading an existing v1 Supabase + Netlify deployment, see [README.md](../README.md#supabase-and-netlify-rollout).

## 1. Runtime and build requirements

- **Node.js 24** and `npm ci` (repository root is the checkout root).
- **Frontend stack:** React 19, TypeScript, Vite 8, Leaflet, and `@supabase/supabase-js`.
- **Database:** PostgreSQL with **PostGIS** and Supabase GoTrue (`auth.users`, `auth.uid()`), plus PostgREST (`rest/v1`).
- **PostgreSQL version note:** `20261224000400_trips_and_passport.sql` uses built-in `pg_catalog.sha256` (no `pgcrypto` extension required).

## 2. Environment variables

Configure these in Netlify (or your build environment) and in local `.env` files (never commit `.env`):

| Variable | Required? | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Required for live backend | HTTPS Supabase project URL. |
| `VITE_SUPABASE_ANON_KEY` | Required for live backend | Public Supabase `anon` JWT or `sb_publishable_...` key. **Never** use a `service_role` or secret key. |
| `VITE_LOCAL_DEMO` | Required only for compiled offline demo | Set to `true` **only** when both Supabase variables are omitted for a production/preview demo build (`npm run build` / `npm run preview`). |
| `VITE_GEOCODER_URL` | Optional | Custom Nominatim-compatible geocoding endpoint. Defaults to `https://nominatim.openstreetmap.org/search`. Only called on explicit submit, serialized to ≤1 request per 1.1 seconds, cached in memory, with an 8-second timeout. |

Configuration rules enforced by `src/lib/backend.ts` and `scripts/check-production.mjs`:

- In **development** (`npm run dev`), omitting both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` runs the isolated in-memory demo automatically.
- Setting only one of `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` triggers an invalid-configuration screen.
- In a **production build** (`import.meta.env.PROD`), omitting both Supabase variables without `VITE_LOCAL_DEMO=true` also triggers the invalid-configuration screen.
- No LLM, email-sending, or image-generation keys are used by the frontend build.
- Road routing uses the public OSRM demo server (`https://router.project-osrm.org/route/v1/driving/...`) in `src/lib/routing.ts` (currently hardcoded, no environment variable override).
- `index.html` includes an async third-party analytics script (`https://rocketwebmetrics.netlify.app/rocket-metrics.js`) and Google Fonts (`Barlow Condensed` and `Barlow`). Self-hosters should review and remove or replace the analytics tag if not wanted.

## 3. Fresh database bootstrap (`scripts/bootstrap-fresh.mjs`)

For a **completely EMPTY Supabase PostgreSQL database only**, generate a deterministic, single-transaction bootstrap SQL script offline:

```bash
node scripts/bootstrap-fresh.mjs --out /tmp/rocketmoto-fresh.sql
node scripts/bootstrap-fresh.mjs --list   # JSON manifest of applied, skipped, and transformed files
```

What `scripts/bootstrap-fresh.mjs` does (without modifying any historical migration file):

1. **Guards against existing databases before any mutation:** Aborts immediately inside the outer `BEGIN; ... COMMIT;` transaction if the `public` schema contains any non-extension table, view, materialized view, sequence, or foreign table, or if `auth.users` already has rows.
2. **Verifies Supabase prerequisites:** Sets `search_path = public, extensions`, ensures `postgis` and `uuid-ossp` extensions are enabled, and verifies `auth.users`, `auth.uid()`, `auth.role()`, and roles `anon`, `authenticated`, and `service_role` exist.
3. **Dynamically discovers `supabase/migrations/*.sql` in sorted filename order** (through `20261224000600_own_profile.sql`).
4. **Applies the verified historical compatibility recipe:**
   - **Transforms** invalid `ALTER TABLE <table> DROP POLICY IF EXISTS "<name>";` syntax into `DROP POLICY IF EXISTS "<name>" ON <table>;` in `20250220014037_steep_shadow.sql` (7 statements) and `20250220014530_dusty_bonus.sql` (6 statements) **only**.
   - **Skips** `20250221022247_stark_pond.sql` (superseded by `20250221054257_precious_mode.sql`).
   - **Skips** `20250223043556_add_leaderboard_functions.sql` (unused legacy RPCs requiring `http` extension / `http_get()`).
   - **Applies** all remaining migrations inside the single outer transaction (stripping standalone top-level inner `BEGIN;`/`COMMIT;` lines so failures roll back atomically).
5. **Verifies blank-v2 completeness before `COMMIT;`:** Asserts required v1 and v2 tables have RLS enabled, key columns exist (including `route_photos.photo_blob` as `text`), key policies and RPCs exist, and `update_route_rating_counts_trigger` is absent.

**Maintenance rules:**

- **Never** run the generated bootstrap SQL on an existing or populated database. For upgrades, apply only pending forward migrations in version order.
- Preserve historical files in `supabase/migrations/` unchanged; add new migrations with newer timestamp prefixes and re-run `node scripts/bootstrap-fresh.mjs`.
- Note: `20261223000100_rider_ride_queue.sql` references `auth.users(id)`, whereas the other v2 tables reference `public.users(id)`. Standard Supabase provides `auth.users`; ensure every authenticated rider also has a matching `public.users` row (supported by the `create_own_profile` policy added in `20261222000100_v2_stages.sql`).
- Legacy `route_tags` anonymous read policy: `20261224000200_explore_bounds_and_clusters.sql` adds a scoped `anon` `SELECT` policy (`route_tags_anon_select_public_routes`) only for publicly readable routes.
- Netlify does **not** run SQL migrations. Apply generated SQL or forward migrations manually against staging first, then production.
- Review public access to v1 `public.users.location` before inviting riders.
- Rollback coverage gap: Only `20261224000200`, `20261224000300`, `20261224000400`, `20261224000500` and `20261224000600` have dedicated scripts in `supabase/rollbacks/`. `20261224000100` contains rollback SQL in its header comment. Earlier v2 migrations (`20261222000100`–`20261223000400`) have no standalone rollback file.

## 4. v2 migration order and dependencies

Apply these **12 migrations in exact version order** on top of the complete v1 schema:

| # | Migration file | Required dependencies | What it adds / changes | Rollback option |
|---|---|---|---|---|
| 1 | `supabase/migrations/20261222000100_v2_stages.sql` | Complete v1 schema, PostGIS, 3 rating RPCs, `update_route_rating_counts_trigger` absent | `route_stages`, `create_own_profile` policy, `delete_own_route` policy, `save_stage`, `vote_stage`, `delete_stage`. | App-only rollback (leave additive table intact). |
| 2 | `supabase/migrations/20261222000200_route_activity.sql` | `routes`, `route_ratings`, `route_comments`, `completed_routes`, `route_bookmarks`, `route_photos` | Adds `updated_at` columns and triggers on `routes` and `route_ratings`; adds `route_activity_timestamps()` RPC (aggregate timestamps only, no private identities). App falls back compatibly if omitted, **but** migrations 6, 7, and 8 require `routes.updated_at`. | App-only rollback. |
| 3 | `supabase/migrations/20261223000100_rider_ride_queue.sql` | `auth.users` | `rider_ride_queue` with owner-only RLS for private ordered My List queues (CAS `revision`). | App-only rollback. |
| 4 | `supabase/migrations/20261223000200_leaderboard_demo_riders.sql` | Standalone | `leaderboard_demo_riders` read-only table seeded with 8 placeholder usernames. Safe to omit if unused; client falls back to `[]`. | App-only rollback. |
| 5 | `supabase/migrations/20261223000300_route_road_cache.sql` | Migration 1 (`20261222000100_v2_stages.sql`) | `route_road_cache` table + RLS; replaces `save_stage(uuid, jsonb)` to atomically persist or clear cached road polylines. | App-only rollback. |
| 6 | `supabase/migrations/20261223000400_explore_page.sql` | Migrations 1 (`route_stages`) & 2 (`routes.updated_at`), PostGIS, `route_tags`, `completed_routes`, `route_bookmarks`, `route_ratings` | `explore_routes_page` (`security invoker`) paginated Explore RPC. Retained for legacy fallback compatibility. | App-only rollback. |
| 7 | `supabase/migrations/20261224000100_first_contribution_moderation.sql` | Migrations 1 (`route_stages`), 2 (`routes.updated_at`), 5 (`route_road_cache`), plus `route_photos` (`photo_url`, `photo_blob`, `caption`, `"order"`) & `route_comments` | `moderation_admins`, `trusted_contributors`, `pending_submissions`, restrictive RLS bypass guards across writable public tables, `is_moderation_admin()`, `is_trusted_contributor()`, `moderation_status()`, `submit_pending_contribution()`, `review_pending_submission()`. | Reversible rollback SQL in migration header comment (only if intentionally retiring moderation). |
| 8 | `supabase/migrations/20261224000200_explore_bounds_and_clusters.sql` | Migrations 1 (`route_stages`) & 2 (`routes.updated_at`), PostGIS, `route_tags`, `completed_routes`, `route_bookmarks`, `route_ratings` | Spatial GiST and filter indexes (stamped with ownership comments), scoped `anon` `route_tags` SELECT policy, and `explore_routes_in_bounds` (`security invoker`) bounded map/list RPC. Leaves `explore_routes_page` untouched. | `supabase/rollbacks/20261224000200_explore_bounds_and_clusters.rollback.sql` (drops only owned RPC, policy, and indexes). |
| 9 | `supabase/migrations/20261224000300_route_conditions.sql` | `routes`, `users`. Runtime bridge to `moderation_status()` from migration 7 (fails closed to `isAdmin=false, isTrusted=false` if absent) | `route_conditions` with column-level SELECT (hiding `moderation_note`, `reviewed_by`, `reviewed_at` from public/non-admins), write trigger, `resolve_route_condition`, `moderate_route_condition`, `list_pending_route_conditions`. | `supabase/rollbacks/20261224000300_route_conditions.rollback.sql` (empty-DB only; aborts if rows exist). |
| 10 | `supabase/migrations/20261224000400_trips_and_passport.sql` | `users`, `routes`, built-in `pg_catalog.sha256` | `rider_trips`, `trip_shares` (SHA-256 hashed tokens, private notes stripped by default), `create_trip_share`, `revoke_trip_share`, `get_shared_trip`, `passport_checkins` with moderation status guard trigger. | `supabase/rollbacks/20261224000400_trips_and_passport.rollback.sql` (empty-DB only; aborts if rows exist). |
| 11 | `supabase/migrations/20261224000500_leaderboard_pages.sql` | `routes`, `route_stages`, `completed_routes`, `users`, `route_comments` | `leaderboard_routes_page` and `leaderboard_contributors_page` (`SECURITY INVOKER`) bounded, paginated public leaderboard RPCs without private user fields. | `supabase/rollbacks/20261224000500_leaderboard_pages.sql` (revokes execute and drops both RPCs). |
| 12 | `supabase/migrations/20261224000600_own_profile.sql` | v1 users and Supabase Auth | Restricts direct reads to public identity fields. Signed-in riders read private settings via `current_rider_profile()`. | `supabase/rollbacks/20261224000600_own_profile.rollback.sql` preserves privacy restrictions. |

For a deployment with migrations 1–7 already installed, verify the migration history and apply only missing versions 8–12 in order. Test the updated client before restricting direct reads. Older clients that select private fields directly may lose access to profile settings.

## 5. Bootstrapping the first reviewer (`moderation_admins`)

`20261224000100_first_contribution_moderation.sql` performs **no** automatic trust seeding and creates **no** default admin account.

1. Apply migration 7 (`20261224000100_first_contribution_moderation.sql`).
2. Have the intended first reviewer register an account in the app, confirm their email, and finish creating their `public.users` profile.
3. Look up that user's UUID in the Supabase Auth dashboard (or via an admin SQL query) and insert it into `public.moderation_admins`:

```sql
insert into public.moderation_admins (user_id)
values ('<ADMIN_USER_UUID>');
```

4. Sign in as that account and open `/admin/moderation`.
   - Approving a contributor's first item in `pending_submissions` publishes it and grants account-level trust in `trusted_contributors`.
   - Rejecting does not grant trust.
   - Official restriction reports in `route_conditions` always require admin approval or submission.
   - Riders with pending items can view them at `/submissions`.

## 6. Auth redirects, local demo, and Netlify deployment

### Supabase Auth configuration

- Set your site URL and redirect URLs in Supabase Auth to match your deployed origin (and preview/local origins you test with).
- Confirm email delivery works for registration confirmations.
- Auth sessions use the `sb-auth-token` storage key (`src/lib/backend.ts`) for v1 compatibility.

### Local development and compiled demo

Available npm scripts from `package.json`:

```bash
npm ci             # install dependencies
npm run dev        # dev server on http://127.0.0.1:4187 (omit Supabase vars for in-memory demo)
npm run typecheck  # TypeScript strict check
npm test           # Node test runner for tests/*.test.ts (includes leaderboardScope.test.ts)
npm run build      # production bundle in dist/
npm run preview    # serve dist/ on http://127.0.0.1:4187
```

- **Local dev demo:** omit both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then run `npm run dev`.
- **Compiled offline demo:** omit both Supabase variables, set `VITE_LOCAL_DEMO=true`, then run `npm run build` and `npm run preview`.
- Demo state stays strictly in memory for the session (no `localStorage` for app data).

### Netlify build contexts (`netlify.toml`)

- **Default / preview contexts:**
  `npm run typecheck && npm test && npm run build` (publishes `dist`).
- **Production context:**
  `node scripts/check-production.mjs && npm run typecheck && npm test && npm run build`

What `scripts/check-production.mjs` checks (and does **not** check):

- Verifies `VITE_SUPABASE_URL` uses HTTPS and `VITE_SUPABASE_ANON_KEY` is an `anon` or `sb_publishable_` key.
- Uses guest HEAD requests for route and condition columns, bounded Explore, a random shared-trip token, both leaderboard pages and public profile columns. Requires individual access denials for location, theme, distance unit, trip private notes, shared snapshots and passport photo URLs.
- Returns no rider rows. These checks sample the release contract through migration 12. They cannot apply migrations, certify a schema version or validate signed-in RLS policies.

### Service worker and offline fallback

- Production builds register `public/sw.js`, which removes retired versioned v1 caches and serves `/offline.html` as a network-first navigation fallback.
- `sw.js` does not cache runtime HTML, API responses, Supabase auth, raster map tiles, or photos.
- Saved offline Ride Mode packages are managed from the app and viewable from `/offline.html` (vector schematic tracks, stops, dated conditions, GPX export, and opt-in GPS). Browser storage is best-effort and may be cleared by the OS.

### Disposable migration smoke test

You can run the repository's local PostgreSQL compatibility script if you have a local PGlite ESM module:

```bash
node scripts/test-migration.mjs <path-to-local-pglite-esm-entry>
RM_PGLITE_DIR=<path-to-node_modules-containing-@electric-sql> node scripts/review-migrations.mjs --postgis
```

`scripts/test-migration.mjs` uses stand-ins for PostGIS point functions, `auth.uid()`, and missing v1 tables (`completed_routes`, `route_bookmarks`, `route_photos`). `scripts/review-migrations.mjs --postgis` runs migrations verbatim against real PostGIS via `@electric-sql/pglite-postgis` (defaulting to stand-ins without `--postgis`), while `auth.uid()` remains a local stand-in. Neither script replaces testing on a real PostGIS staging project with authentication.

### Verify the offline release

Vite embeds the SHA-256 of the exact offline page in the built worker. Publish the complete build directory together. Avoid HTML rewriting and script injection on these two files. A failed update leaves the prior working fallback in place. A first installation needs a successful online visit.

Run `node scripts/check-offline-release.mjs` after building. After promotion, run `node scripts/check-offline-release.mjs --origin https://rocketmoto.us` from the same checkout. Both files must match, including the worker revision. An earlier release will fail this comparison. Check DNS, deployment status and any response transformations before diagnosing a cache issue.

On the Offline & Ride Mode tab, check that the offline page is ready and the specific ride is saved. Browser storage can evict these separately. If the page is missing, choose **Check again** while online to fetch and validate it. If the service is inactive, reload online first. Keep a separate GPX backup.

To verify a physical iPhone, save the route in a regular Safari tab. Use the same browser profile throughout. Automation, private tabs, home-screen apps and other profiles can have separate storage. Choose **Check saved ride** and confirm the route, direction, stops and track before leaving coverage. This preview reads the stored package while online. It cannot prove that the service worker will reopen offline.

For an airplane-mode check, stay parked. When calls and data can safely be interrupted, turn on Airplane Mode, turn off Wi-Fi and reload the same Safari tab. Open Ride Mode, check the track and restore connectivity promptly. Keep GPS off unless testing it separately. A reload does not test a cold launch after quitting Safari.

Run `node scripts/test-offline-restart.cjs` with Chrome installed and Playwright on NODE_PATH to simulate an interrupted update, stop the local preview and launch a fresh browser process offline using the saved test profile. Set `RM_WEBKIT=1` to run the same checks with Playwright WebKit installed. Both engines check interrupted updates, service worker recovery, GPS loss and retry at mobile and desktop widths. These tests use simulated positions. Repeat airplane-mode and GPS checks on physical supported devices.

## 7. Backup and rollback

### Before every production promotion

1. Take a full backup of the production Supabase database.
2. Record the verified git commit and the previous Netlify production deploy ID.
3. Restore the backup into an isolated staging project with real PostGIS and authentication.
4. Apply pending migrations in version order on staging and run release checks (guest deep links, login/signup/sign-out, profile units, legacy photos, two-account isolation, moderation admin/non-admin boundaries, trip share revocation, offline reopen).
5. Confirm production build checks pass, then promote.

### Compare restored data before migration

Use [compare-restore.sql](../scripts/compare-restore.sql) on the source snapshot and its isolated restore before starting application traffic. Keep both databases quiescent and use matching PostgreSQL and extension versions with a role able to read all rows. A changing source can produce false differences. For a live source use a consistent snapshot shared with the backup or compare against a frozen reference copy. The comparison reads entire tables and sorts row checksums. Plan for the load.

With local PostgreSQL service definitions and a private temporary directory, run the following from the repository root. Keep credentials out of arguments and reports.

```sh
(
  set -eu
  umask 077
  work=$(mktemp -d)
  for service in frozen_reference isolated_restore
  do
    PGSERVICE="$service" psql -X -qAt -f scripts/compare-restore.sql > "$work/$service"
  done
  cmp "$work/frozen_reference" "$work/isolated_restore"
)
```

Keep the comparison files private and dispose of them after verification. A mismatch requires investigation before migration. This compares table data, policies and RLS flags for public, auth and storage, plus public routine definitions. For anon and authenticated it also compares effective permissions and grant options on public relations, columns, routines and sequences, plus schema privileges for public, auth, storage and extensions. Both roles must exist. Compare matching PostgreSQL major versions. It does not verify sequence positions, role membership graphs, future default grants, external storage objects, archive authenticity or working authentication.

For staging on the Supabase PostgreSQL 15.8.1.038 image, check the owner of `spatial_ref_sys` before restoring. The image creates this PostGIS 3.3.7 table under `supabase_admin`. An offline test with a custom-format archive failed while copying the extension data as the ordinary local database owner. Restore into a new empty staging database using the authorized local extension owner with `pg_restore --exit-on-error`. Discard partial test restores. Keep the extension data in the archive and avoid changing production grants.

Investigate extension table and column differences separately. A local restore recreated the PostGIS geography_columns, geometry_columns and spatial_ref_sys objects with fewer direct permissions than the source. Compare information_schema.table_privileges and column_privileges, then confirm extension ownership through pg_depend. Do not automatically grant broader access to make a checksum match. Run the application checks separately.

### Rollback policy

- **Application-only rollback (default for populated databases):**
  Restore the previous Netlify deploy and leave all additive tables, policies, triggers, RPCs, and rider data intact. Older frontend revisions ignore additive schema without error.
- **Database rollback scripts (empty databases only for data tables):**
  Rollback scripts are intentionally kept outside `supabase/migrations/` in `supabase/rollbacks/` so migration runners never execute them on apply:
  - `supabase/rollbacks/20261224000200_explore_bounds_and_clusters.rollback.sql` — drops only `explore_routes_in_bounds`, the scoped `anon` `route_tags` policy, and indexes carrying the `owned_by:20261224000200_explore_bounds_and_clusters` comment. Preserves `explore_routes_page` and preexisting objects.
  - `supabase/rollbacks/20261224000300_route_conditions.rollback.sql` — acquires an `ACCESS EXCLUSIVE` lock, checks with `row_security = off`, and **aborts before dropping anything** if `public.route_conditions` contains any rows.
  - `supabase/rollbacks/20261224000400_trips_and_passport.rollback.sql` — acquires `ACCESS EXCLUSIVE` locks in parent-to-child order, checks with `row_security = off`, and **aborts before dropping anything** if `rider_trips`, `trip_shares`, or `passport_checkins` contain any rows.
  - `supabase/rollbacks/20261224000500_leaderboard_pages.sql` — revokes execute grants and drops `leaderboard_routes_page` and `leaderboard_contributors_page`.
- **Never drop populated tables.** Only after an explicit backup, export/archive, and written sign-off to retire a feature should rows be removed separately before running an empty-DB rollback script.
