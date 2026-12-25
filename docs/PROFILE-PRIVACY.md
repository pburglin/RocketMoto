# Profile Privacy (RM-106)

## Background

Legacy v1 RLS policies on `public.users` allow `SELECT USING (true)` so public
profile identities remain readable for route attribution, comments, and
leaderboards. Because PostgreSQL RLS filters rows rather than columns, any
table-level `SELECT` grant on `public.users` exposes private rider columns
(`location`, `theme`, `distance_unit`) to guests and other authenticated riders.

## Changes

### Database migration: `supabase/migrations/20261224000600_own_profile.sql`

- Enables RLS on `public.users`.
- Adds `public.current_rider_profile()`:
  - No arguments.
  - `SECURITY DEFINER`, `STABLE`, `LANGUAGE sql`, `SET search_path = ''`.
  - No dynamic SQL; all object references are schema-qualified.
  - Filters strictly by `auth.uid() is not null and u.id = auth.uid()`.
  - Returns `id`, `username`, `created_at`, `avatar_url`, `location`, `theme`,
    and `distance_unit` for the calling rider only.
  - `REVOKE ALL ... FROM public, anon; GRANT EXECUTE ... TO authenticated;`.
- Removes broad table-level `SELECT` grants **and** any preexisting
  column-level `SELECT (location, theme, distance_unit)` grants on
  `public.users` from `public`, `anon`, and `authenticated` without modifying
  `service_role`.
- Grants column-level `SELECT (id, username, created_at, avatar_url)` on
  `public.users` to `anon` and `authenticated`.
- Conditionally replaces legacy `public.get_top_authors(integer)` (from
  `20250223043556_add_leaderboard_functions.sql`) when present via
  `pg_catalog.to_regprocedure('public.get_top_authors(integer)') IS NOT NULL`:
  - Preserves the exact signature and return table columns/types (`id uuid`,
    `username text`, `avatar_url text`, `location text`, `routes_count bigint`,
    `created_at timestamptz`).
  - Returns `NULL::text` for `location` with no reference to `users.location`,
    `get_city_country_from_location()`, or `http_get()`.
  - Uses `LANGUAGE sql`, `STABLE`, `SECURITY DEFINER`, `SET search_path = ''`,
    and schema-qualified `public.users` / `public.routes` references.
  - Skipped cleanly on blank installs where `20250223043556` is not applied.
- Revokes `UPDATE` from `public` and `anon` and adds a restrictive owner-only
  `UPDATE` policy (`users_update_own_restrictive`:
  `USING (id = auth.uid()) WITH CHECK (id = auth.uid())`).

### Client: `src/lib/repository.ts`

- Both owner profile reads (`loadOwnProfile` and `loadState`) call
  `public.current_rider_profile()` via `fetchOwnProfileRow()`.
- Verifies that any returned `id` matches the authenticated `user.id`.
- Falls back to a direct `public.users` select **only** when
  `current_rider_profile()` is missing (`42883`, `PGRST202`, or a matching
  function-not-found message) to support existing v1 databases during rollout.
- Never falls back on `42501` (permission denied), network, or server errors.
- No service key or new secret is required.

### Fresh database installer ordering

`scripts/bootstrap-fresh.mjs` discovers all `supabase/migrations/*.sql` files in
sorted filename order. `20261224000600_own_profile.sql` sorts after all earlier
migrations, so no subsequent migration in the fresh installer can re-grant
table-level `SELECT` or re-expose private columns on `public.users`.

## Deployment sequence (legacy compatibility)

1. **Deploy the updated v2 client first** (or together in a maintenance window).
   Against a database that does not yet have `20261224000600_own_profile.sql`,
   the client detects the missing RPC (`42883` / `PGRST202`) and uses the narrow
   legacy fallback.
2. **Apply `supabase/migrations/20261224000600_own_profile.sql`.**
   Once applied, the updated client immediately switches to
   `public.current_rider_profile()` and private columns are no longer directly
   selectable by `public`, `anon`, or `authenticated`.
3. **Verify on staging before production** using the disposable test script and
   two real authenticated accounts plus a guest session.

> **Compatibility note:** Existing older v2 clients that directly select
> `location`, `theme`, or `distance_unit` from `public.users` will receive
> `42501` (permission denied) once `20261224000600_own_profile.sql` is applied.
> Roll out the updated client before enforcing the column-level revokes on
> production.

## Guarded rollback: `supabase/rollbacks/20261224000600_own_profile.rollback.sql`

- Kept outside `supabase/migrations/` so migration runners never execute it
  automatically.
- Requires `SET LOCAL rocketmoto.allow_own_profile_rollback = 'on';` before
  dropping `public.current_rider_profile()` or `users_update_own_restrictive`.
- **Intentionally preserves privacy:** it does **not** re-grant table-level
  `SELECT` on `public.users` or re-expose `location`, `theme`, or
  `distance_unit`.
- For populated production databases, prefer an application-only rollback while
  leaving this migration intact.

## Verification

- **Unit tests:** `node --test tests/ownProfilePrivacy.test.ts` (or `npm test`).
- **Disposable SQL test:** `scripts/test-own-profile.sql` runs inside a single
  rolled-back transaction and checks metadata grants, guest access, owner RPC
  and update behavior, and unrelated-rider isolation.
- **Full suite (run independently):** `npm run typecheck`, `npm test`,
  `npm run build`.
