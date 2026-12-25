-- Migration: 20261224000600_own_profile.sql
-- Purpose: RM-106 Owner-only private profile read RPC and column-level SELECT
--          restrictions on public.users.
--
-- Security model:
--   - Legacy v1 RLS policies on public.users permit SELECT using (true) so public
--     profile identities (author names, leaderboards, comments) remain readable.
--   - PostgreSQL RLS is row-level only; table-level SELECT exposes private fields
--     (location, theme, distance_unit) to everyone.
--   - This migration revokes table-level SELECT and any preexisting column-level
--     SELECT on private columns (location, theme, distance_unit) from public,
--     anon, and authenticated (leaving service_role untouched), grants
--     column-level SELECT on public identity columns only (id, username,
--     created_at, avatar_url), exposes private fields exclusively through the
--     owner-only SECURITY DEFINER RPC public.current_rider_profile(), and
--     conditionally replaces legacy public.get_top_authors(integer) if present
--     so it returns NULL for location without referencing location or network.
--
-- Dependencies: public.users (id, username, created_at, avatar_url, location,
--               theme, distance_unit) and auth.uid().
-- Rollback: supabase/rollbacks/20261224000600_own_profile.rollback.sql
--           (guarded rollback that intentionally preserves column-level privacy).

begin;

alter table public.users enable row level security;

-- Owner-only SECURITY DEFINER RPC returning the signed-in rider's own profile.
-- No arguments, no dynamic SQL, empty search_path, schema-qualified references.
create or replace function public.current_rider_profile()
returns table (
  id uuid,
  username text,
  created_at timestamptz,
  avatar_url text,
  location text,
  theme text,
  distance_unit text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id,
    u.username,
    u.created_at,
    u.avatar_url,
    u.location,
    u.theme,
    u.distance_unit
  from public.users u
  where auth.uid() is not null
    and u.id = auth.uid()
  limit 1;
$$;

revoke all on function public.current_rider_profile() from public, anon;
grant execute on function public.current_rider_profile() to authenticated;

-- Remove broad table-level and any preexisting private column-level SELECT
-- grants for public/anon/authenticated without changing service_role.
revoke select on table public.users from public, anon, authenticated;
revoke select (location, theme, distance_unit) on table public.users from public, anon, authenticated;

-- Preserve public readable identity columns only.
grant select (id, username, created_at, avatar_url) on table public.users to anon, authenticated;

-- If the legacy SECURITY DEFINER leaderboard function from 20250223043556 is
-- installed, replace it in place preserving its API and output types while
-- returning NULL for location with no location column reference or network I/O.
-- Blank installs skip 20250223043556 and safely skip this block.
do $$
begin
  if pg_catalog.to_regprocedure('public.get_top_authors(integer)') is not null then
    create or replace function public.get_top_authors(limit_count integer)
    returns table (
      id uuid,
      username text,
      avatar_url text,
      location text,
      routes_count bigint,
      created_at timestamptz
    )
    language sql
    stable
    security definer
    set search_path = ''
    as $fn$
      select
        u.id,
        u.username,
        u.avatar_url,
        null::text as location,
        count(r.id) as routes_count,
        u.created_at::timestamptz
      from public.users u
      left join public.routes r on u.id = r.created_by
      group by u.id, u.username, u.avatar_url, u.created_at
      order by routes_count desc
      limit limit_count;
    $fn$;
  end if;
end;
$$;

-- Guard owner-only UPDATE regardless of any permissive legacy UPDATE policy.
-- Authenticated riders may update only their own row and cannot reassign id.
revoke update on table public.users from public, anon;
drop policy if exists users_update_own_restrictive on public.users;
create policy users_update_own_restrictive
  on public.users
  as restrictive
  for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

notify pgrst, 'reload schema';

commit;
