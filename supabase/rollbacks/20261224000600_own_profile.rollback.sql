-- Rollback script for supabase/migrations/20261224000600_own_profile.sql
-- Kept intentionally outside supabase/migrations/ so it is never auto-applied.
--
-- PRIVACY-PRESERVING GUARDED ROLLBACK:
--   - This script NEVER re-grants table-level SELECT or private column access
--     (location, theme, distance_unit) on public.users to public, anon, or
--     authenticated.
--   - Dropping public.current_rider_profile() breaks v2 clients that depend on
--     the RPC after this migration is applied. For populated databases, prefer
--     an application-only rollback (leaving this migration intact).
--   - To intentionally remove the RPC and restrictive policy while keeping
--     column-level privacy enforced, explicitly set:
--       SET LOCAL rocketmoto.allow_own_profile_rollback = 'on';
--     inside the transaction before running this script.

begin;

do $$
begin
  if coalesce(pg_catalog.current_setting('rocketmoto.allow_own_profile_rollback', true), '') <> 'on' then
    raise exception using
      errcode = 'P0001',
      message = 'Aborting rollback of 20261224000600_own_profile: set rocketmoto.allow_own_profile_rollback = ''on'' only after confirming no live clients depend on public.current_rider_profile(). Privacy restrictions are preserved.';
  end if;
end;
$$;

revoke execute on function public.current_rider_profile() from public, anon, authenticated;
drop function if exists public.current_rider_profile();

drop policy if exists users_update_own_restrictive on public.users;

-- Explicitly re-assert privacy so rolling back never re-exposes private columns.
alter table public.users enable row level security;
revoke select on table public.users from public, anon, authenticated;
grant select (id, username, created_at, avatar_url) on table public.users to anon, authenticated;

notify pgrst, 'reload schema';

commit;
