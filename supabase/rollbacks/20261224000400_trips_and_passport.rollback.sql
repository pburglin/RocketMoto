-- Rollback for supabase/migrations/20261224000400_trips_and_passport.sql
-- Kept intentionally outside supabase/migrations/ so it is never auto-applied.
--
-- SAFETY POLICY (EMPTY-DB SCHEMA ROLLBACK ONLY):
--   - This script is safe ONLY when public.rider_trips, public.trip_shares,
--     and public.passport_checkins are all absent or empty.
--   - Before executing ANY drop statement, it locks all existing new tables in
--     ACCESS EXCLUSIVE mode (parent-to-child FK order to avoid deadlocks and
--     block concurrent inserts during the check), sets row_security = off
--     transaction-locally (fail-closed if the caller lacks RLS bypass), and
--     aborts the entire transaction if ANY of the three tables contains a row.
--   - For POPULATED databases, use an APP-ONLY rollback: redeploy the previous
--     Netlify/application build and leave public.rider_trips, public.trip_shares,
--     public.passport_checkins, their policies, triggers, RPCs, and rider data
--     intact. Older app revisions ignore this additive migration without error.
--   - Only after an explicit backup, archival/export, and written sign-off to
--     retire these features should rows be deleted separately before re-running.

begin;

-- Guard: lock and verify ALL new tables are empty BEFORE any DROP statements execute.
do $$
declare
  v_tables text[] := array[
    'rider_trips',
    'trip_shares',
    'passport_checkins'
  ];
  v_tbl text;
  v_has_rows boolean;
  v_non_empty text[] := array[]::text[];
  v_prev_rls text := pg_catalog.current_setting('row_security', true);
begin
  -- First pass: acquire ACCESS EXCLUSIVE locks in deterministic parent-to-child order.
  foreach v_tbl in array v_tables loop
    if pg_catalog.to_regclass('public.' || v_tbl) is not null then
      execute format('lock table public.%I in access exclusive mode', v_tbl);
    end if;
  end loop;

  perform pg_catalog.set_config('row_security', 'off', true);

  -- Second pass: check every existing new table before raising so operators see all blockers.
  foreach v_tbl in array v_tables loop
    if pg_catalog.to_regclass('public.' || v_tbl) is not null then
      execute format('select exists (select 1 from public.%I limit 1)', v_tbl) into v_has_rows;
      if v_has_rows then
        v_non_empty := array_append(v_non_empty, 'public.' || v_tbl);
      end if;
    end if;
  end loop;

  if v_prev_rls is not null then
    perform pg_catalog.set_config('row_security', v_prev_rls, true);
  end if;

  if coalesce(array_length(v_non_empty, 1), 0) > 0 then
    raise exception using
      errcode = 'P0001',
      message = format(
        'Aborting rollback of 20261224000400_trips_and_passport before any drops: user data exists in %s. Use app-only rollback for populated databases (leave additive schema and rows intact).',
        array_to_string(v_non_empty, ', ')
      );
  end if;
end;
$$;

do $$
begin
  if pg_catalog.to_regclass('public.passport_checkins') is not null then
    drop trigger if exists trg_passport_checkins_moderation_guard on public.passport_checkins;
    drop trigger if exists trg_passport_checkins_updated_at on public.passport_checkins;
  end if;
  if pg_catalog.to_regclass('public.rider_trips') is not null then
    drop trigger if exists trg_rider_trips_updated_at on public.rider_trips;
  end if;
end;
$$;

drop function if exists public.enforce_passport_checkins_moderation();
drop function if exists public.set_rm302_303_updated_at();

drop function if exists public.get_shared_trip(text);
drop function if exists public.revoke_trip_share(uuid);
drop function if exists public.create_trip_share(uuid, text, jsonb, boolean, timestamptz);
drop function if exists public.strip_private_notes_jsonb(jsonb);

-- Drop child-to-parent without CASCADE so unexpected dependencies abort cleanly.
drop table if exists public.passport_checkins;
drop table if exists public.trip_shares;
drop table if exists public.rider_trips;

notify pgrst, 'reload schema';
commit;
