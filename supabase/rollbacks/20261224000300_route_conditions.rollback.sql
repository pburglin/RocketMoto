-- Rollback script for supabase/migrations/20261224000300_route_conditions.sql
-- Kept intentionally outside supabase/migrations/ so it is never auto-applied.
--
-- SAFETY POLICY (EMPTY-DB SCHEMA ROLLBACK ONLY):
--   - This script is safe ONLY when public.route_conditions is absent or empty.
--   - Before executing ANY drop statement, it locks public.route_conditions in
--     ACCESS EXCLUSIVE mode (blocking concurrent inserts during the check),
--     sets row_security = off transaction-locally (fail-closed if the caller
--     lacks RLS bypass), and aborts the entire transaction if any row exists.
--   - For POPULATED databases, use an APP-ONLY rollback: redeploy the previous
--     Netlify/application build and leave public.route_conditions, its policies,
--     triggers, RPCs, and rider data intact. Older app revisions ignore this
--     additive migration without error.
--   - Only after an explicit backup, archival/export, and written sign-off to
--     retire the feature should rows be deleted separately before re-running.

begin;

-- Guard: lock and verify new table is empty BEFORE any DROP statements execute.
do $$
declare
  v_has_rows boolean := false;
  v_prev_rls text := pg_catalog.current_setting('row_security', true);
begin
  if pg_catalog.to_regclass('public.route_conditions') is not null then
    lock table public.route_conditions in access exclusive mode;
    perform pg_catalog.set_config('row_security', 'off', true);
    execute 'select exists (select 1 from public.route_conditions limit 1)' into v_has_rows;
    if v_prev_rls is not null then
      perform pg_catalog.set_config('row_security', v_prev_rls, true);
    end if;

    if v_has_rows then
      raise exception using
        errcode = 'P0001',
        message = 'Aborting rollback of 20261224000300_route_conditions before any drops: public.route_conditions contains user data. Use app-only rollback for populated databases (leave additive schema and rows intact).';
    end if;
  end if;
end;
$$;

drop function if exists public.list_pending_route_conditions(integer);
drop function if exists public.moderate_route_condition(uuid, text, text);
drop function if exists public.resolve_route_condition(uuid);

do $$
begin
  if pg_catalog.to_regclass('public.route_conditions') is not null then
    drop trigger if exists trg_route_conditions_write on public.route_conditions;
    drop policy if exists route_conditions_insert_own on public.route_conditions;
    drop policy if exists route_conditions_read_public on public.route_conditions;
  end if;
end;
$$;

drop function if exists public.enforce_route_conditions_write();
drop function if exists public.route_conditions_photos_valid(jsonb);

-- No CASCADE: abort if unexpected dependent objects reference this table.
drop table if exists public.route_conditions;

drop function if exists public.route_conditions_is_admin();
drop function if exists public.route_conditions_actor_flags();

notify pgrst, 'reload schema';
commit;
