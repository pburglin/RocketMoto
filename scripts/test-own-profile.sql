-- Disposable test script for RM-106: 20261224000600_own_profile.sql
-- Run ONLY against a disposable staging or local PostgreSQL/PGlite database
-- after applying supabase/migrations/20261224000600_own_profile.sql.
-- Everything executes inside a single transaction that rolls back at the end.

begin;

-- Seed two synthetic riders (assumes public.users and auth.uid() exist).
insert into public.users (id, username, avatar_url, location, theme, distance_unit)
values
  ('00000000-0000-4000-8000-000000000101', 'owner_rider', 'https://example.invalid/owner.png', '33.448400, -112.074000', 'dark', 'mi'),
  ('00000000-0000-4000-8000-000000000102', 'other_rider', 'https://example.invalid/other.png', '32.222600, -110.974700', 'light', 'km')
on conflict (id) do nothing;

-- Helper: test GoTrue claim emulation (Supabase uses request.jwt.claim.sub;
-- local PGlite stand-in uses app.rider).
-- Both are set so the script runs cleanly in either environment.

-- 1. Metadata assertions for current_rider_profile() and grants.
do $$
declare
  v_prosecdef boolean;
  v_proconfig text[];
  v_proargtypes oidvector;
  v_anon_exec boolean;
  v_auth_exec boolean;
  v_anon_loc boolean;
  v_auth_loc boolean;
  v_anon_id boolean;
  v_auth_id boolean;
  v_auth_avatar boolean;
  v_service_loc boolean;
begin
  select p.prosecdef, p.proconfig, p.proargtypes,
         pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE'),
         pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    into v_prosecdef, v_proconfig, v_proargtypes, v_anon_exec, v_auth_exec
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'current_rider_profile';

  if not coalesce(v_prosecdef, false) then
    raise exception 'FAIL: current_rider_profile() must be SECURITY DEFINER';
  end if;
  if coalesce(array_length(v_proargtypes, 1), 0) <> 0 then
    raise exception 'FAIL: current_rider_profile() must accept no arguments';
  end if;
  if not ('search_path=' = any(coalesce(v_proconfig, array[]::text[])))
     and not ('search_path=""' = any(coalesce(v_proconfig, array[]::text[]))) then
    raise exception 'FAIL: current_rider_profile() must set empty search_path (got %)', v_proconfig;
  end if;
  if v_anon_exec then
    raise exception 'FAIL: anon must not have EXECUTE on current_rider_profile()';
  end if;
  if not v_auth_exec then
    raise exception 'FAIL: authenticated must have EXECUTE on current_rider_profile()';
  end if;

  select
    pg_catalog.has_column_privilege('anon', 'public.users', 'location', 'SELECT'),
    pg_catalog.has_column_privilege('authenticated', 'public.users', 'location', 'SELECT'),
    pg_catalog.has_column_privilege('anon', 'public.users', 'id', 'SELECT'),
    pg_catalog.has_column_privilege('authenticated', 'public.users', 'id', 'SELECT'),
    pg_catalog.has_column_privilege('authenticated', 'public.users', 'avatar_url', 'SELECT')
    into v_anon_loc, v_auth_loc, v_anon_id, v_auth_id, v_auth_avatar;

  if v_anon_loc or v_auth_loc then
    raise exception 'FAIL: anon/authenticated must not have SELECT on public.users.location';
  end if;
  if not (v_anon_id and v_auth_id and v_auth_avatar) then
    raise exception 'FAIL: anon/authenticated must keep SELECT on public identity columns';
  end if;

  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    select pg_catalog.has_column_privilege('service_role', 'public.users', 'location', 'SELECT')
      into v_service_loc;
    if not v_service_loc then
      raise exception 'FAIL: service_role must retain SELECT on public.users.location';
    end if;
  end if;
end;
$$;

-- 2. GUEST (anon): can read public columns only; denied private columns and RPC.
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('app.rider', '', true);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from (
    select id, username, created_at, avatar_url
    from public.users
    where id in ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102')
  ) t;
  if v_count <> 2 then
    raise exception 'FAIL: guest expected 2 public profile rows, got %', v_count;
  end if;

  begin
    perform location from public.users limit 1;
    raise exception 'FAIL: guest must not read public.users.location';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from public.users limit 1;
    raise exception 'FAIL: guest must not run SELECT * on public.users';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from public.current_rider_profile();
    raise exception 'FAIL: guest must not execute current_rider_profile()';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- 3. OWNER (authenticated as rider 101): RPC returns ONLY rider 101's private fields;
--    direct SELECT of private columns is denied; owner UPDATE succeeds.
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
select set_config('app.rider', '00000000-0000-4000-8000-000000000101', true);
set local role authenticated;

do $$
declare
  v_row record;
  v_count integer;
begin
  select count(*) into v_count from public.current_rider_profile();
  if v_count <> 1 then
    raise exception 'FAIL: owner RPC expected 1 row, got %', v_count;
  end if;

  select * into v_row from public.current_rider_profile();
  if v_row.id <> '00000000-0000-4000-8000-000000000101'
     or v_row.location <> '33.448400, -112.074000'
     or v_row.theme <> 'dark'
     or v_row.distance_unit <> 'mi' then
    raise exception 'FAIL: owner RPC returned unexpected profile data';
  end if;

  -- Direct private column reads must fail even for owner.
  begin
    perform theme from public.users where id = '00000000-0000-4000-8000-000000000101';
    raise exception 'FAIL: authenticated owner must not SELECT theme directly';
  exception when insufficient_privilege then null;
  end;

  begin
    perform distance_unit from public.users where id = '00000000-0000-4000-8000-000000000101';
    raise exception 'FAIL: authenticated owner must not SELECT distance_unit directly';
  exception when insufficient_privilege then null;
  end;

  -- Owner update with RETURNING id succeeds (matches saveProfile in repository.ts).
  update public.users
  set theme = 'light', distance_unit = 'km'
  where id = '00000000-0000-4000-8000-000000000101';

  select * into v_row from public.current_rider_profile();
  if v_row.theme <> 'light' or v_row.distance_unit <> 'km' then
    raise exception 'FAIL: owner update was not visible via current_rider_profile()';
  end if;
end;
$$;

-- 4. UNRELATED RIDER (authenticated as rider 102): RPC returns ONLY rider 102;
--    cannot read rider 101's private columns or update rider 101's row.
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000102', true);
select set_config('app.rider', '00000000-0000-4000-8000-000000000102', true);
set local role authenticated;

do $$
declare
  v_row record;
  v_updated integer;
begin
  select * into v_row from public.current_rider_profile();
  if v_row.id <> '00000000-0000-4000-8000-000000000102' then
    raise exception 'FAIL: unrelated rider RPC returned wrong user id %', v_row.id;
  end if;

  -- Public identity of rider 101 remains readable.
  if not exists (
    select 1 from public.users
    where id = '00000000-0000-4000-8000-000000000101' and username = 'owner_rider'
  ) then
    raise exception 'FAIL: unrelated rider must still read public identity columns';
  end if;

  begin
    perform location from public.users where id = '00000000-0000-4000-8000-000000000101';
    raise exception 'FAIL: unrelated rider must not read rider 101 location';
  exception when insufficient_privilege then null;
  end;

  update public.users
  set theme = 'dark'
  where id = '00000000-0000-4000-8000-000000000101';
  get diagnostics v_updated = row_count;
  if v_updated <> 0 then
    raise exception 'FAIL: unrelated rider updated % row(s) owned by rider 101', v_updated;
  end if;
end;
$$;

rollback;
