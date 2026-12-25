-- Migration: 20261224000300_route_conditions.sql
-- Purpose: RM-108 Current conditions (dated, geolocated obstacle/closure reports
--          with optional photos, expiry, corrections, and fail-closed moderation).
-- Dependencies: 20261222000100_v2_stages.sql (public.routes).
--               Integrates with public.moderation_status() when installed;
--               fails closed (isAdmin=false, isTrusted=false) if absent.
-- Rollback: supabase/rollbacks/20261224000300_route_conditions.rollback.sql

begin;

create table if not exists public.route_conditions (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.routes(id) on delete cascade,
  lat double precision not null check (lat >= -90 and lat <= 90),
  lng double precision not null check (lng >= -180 and lng <= 180),
  source_type text not null check (source_type in ('official_restriction', 'community_observation')),
  category text not null check (
    category in (
      'closure',
      'washout',
      'obstacle',
      'surface',
      'weather',
      'water_crossing',
      'construction',
      'wildlife',
      'clear',
      'other'
    )
  ),
  severity text not null check (severity in ('closure', 'hazard', 'caution', 'clear', 'info')),
  summary text not null check (char_length(btrim(summary)) between 3 and 140),
  details text not null default '' check (char_length(details) <= 1000),
  source_ref text check (source_ref is null or char_length(source_ref) <= 160),
  source_url text check (source_url is null or source_url ~* '^https://\S+$'),
  photo_urls jsonb not null default '[]'::jsonb
    check (jsonb_typeof(photo_urls) = 'array' and jsonb_array_length(photo_urls) <= 5),
  reported_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'pending_review'
    check (status in ('active', 'expired', 'resolved', 'pending_review', 'rejected')),
  supersedes_id uuid references public.route_conditions(id) on delete set null,
  moderation_note text check (moderation_note is null or char_length(moderation_note) <= 400),
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  created_by uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint route_conditions_expiry_window check (
    expires_at > reported_at and expires_at <= reported_at + interval '90 days'
  ),
  constraint route_conditions_official_source check (
    source_type <> 'official_restriction'
    or (source_ref is not null and btrim(source_ref) <> '')
    or source_url is not null
  )
);

create index if not exists idx_route_conditions_route_status_exp
  on public.route_conditions (route_id, status, expires_at desc);

create index if not exists idx_route_conditions_author_created
  on public.route_conditions (created_by, created_at desc);

create index if not exists idx_route_conditions_supersedes
  on public.route_conditions (supersedes_id)
  where supersedes_id is not null;

-- Safe fail-closed moderation bridge using the existing moderation_status() RPC when available.
create or replace function public.route_conditions_actor_flags()
returns table(is_admin boolean, is_trusted boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status jsonb;
begin
  if auth.uid() is null then
    return query select false, false;
    return;
  end if;

  if pg_catalog.to_regprocedure('public.moderation_status()') is not null then
    execute 'select to_jsonb(public.moderation_status())' into v_status;
    return query select
      coalesce((v_status ->> 'isAdmin')::boolean, false),
      coalesce((v_status ->> 'isTrusted')::boolean, false);
    return;
  end if;

  -- Fail closed when moderation schema is absent: require review rather than assuming trust.
  return query select false, false;
exception
  when others then
    return query select false, false;
end;
$$;

revoke execute on function public.route_conditions_actor_flags() from public, anon;
grant execute on function public.route_conditions_actor_flags() to authenticated;

create or replace function public.route_conditions_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then false
    else coalesce((select f.is_admin from public.route_conditions_actor_flags() f limit 1), false)
  end;
$$;

revoke execute on function public.route_conditions_is_admin() from public;
grant execute on function public.route_conditions_is_admin() to anon, authenticated;

-- Enforce safe photo URLs (HTTPS or base64 data:image only, no javascript:/http:/blob:).
create or replace function public.route_conditions_photos_valid(p_photos jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_elem jsonb;
  v_url text;
begin
  if jsonb_typeof(p_photos) <> 'array' or jsonb_array_length(p_photos) > 5 then
    return false;
  end if;
  for v_elem in select * from jsonb_array_elements(p_photos) loop
    if jsonb_typeof(v_elem) <> 'string' then
      return false;
    end if;
    v_url := v_elem #>> '{}';
    if not (
      v_url ~* '^https://\S+$'
      or v_url ~* '^data:image/(png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$'
    ) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- Trigger enforces ownership, safe photos, and fail-closed moderation rules on write.
create or replace function public.enforce_route_conditions_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_admin boolean := false;
  v_is_trusted boolean := false;
  v_supersedes_route uuid;
begin
  if not public.route_conditions_photos_valid(new.photo_urls) then
    raise exception 'Invalid photo_urls: only up to 5 HTTPS or base64 image URIs are allowed';
  end if;

  if new.supersedes_id is not null then
    select rc.route_id into v_supersedes_route
    from public.route_conditions rc
    where rc.id = new.supersedes_id;
    if v_supersedes_route is null or v_supersedes_route <> new.route_id then
      raise exception 'supersedes_id must reference a condition on the same route';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if auth.uid() is null then
      raise exception 'Sign in to report route conditions';
    end if;
    new.created_by := auth.uid();
    new.created_at := pg_catalog.now();
    new.updated_at := pg_catalog.now();
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.moderation_note := null;

    select f.is_admin, f.is_trusted into v_is_admin, v_is_trusted
    from public.route_conditions_actor_flags() f
    limit 1;

    -- Fail-closed moderation:
    -- 1. Untrusted authors always enter pending_review.
    -- 2. Non-admins cannot self-publish official_restriction as active.
    if not coalesce(v_is_trusted, false) then
      new.status := 'pending_review';
    elsif new.source_type = 'official_restriction' and not coalesce(v_is_admin, false) then
      new.status := 'pending_review';
    elsif new.status not in ('active', 'pending_review') then
      new.status := 'pending_review';
    end if;
    return new;
  end if;

  -- UPDATE guards
  if new.created_by <> old.created_by or new.route_id <> old.route_id then
    raise exception 'Condition ownership and route cannot be reassigned';
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists trg_route_conditions_write on public.route_conditions;
create trigger trg_route_conditions_write
before insert or update on public.route_conditions
for each row execute function public.enforce_route_conditions_write();

-- Row Level Security
alter table public.route_conditions enable row level security;

-- Revoke all default table grants (including Supabase default anon INSERT and TRUNCATE)
-- before granting only the intended columns and privileges.
-- Column-level SELECT prevents public/anon and non-admin riders from reading
-- private reviewer fields (moderation_note, reviewed_by, reviewed_at).
revoke all on table public.route_conditions from public, anon, authenticated;
grant select (
  id,
  route_id,
  lat,
  lng,
  source_type,
  category,
  severity,
  summary,
  details,
  source_ref,
  source_url,
  photo_urls,
  reported_at,
  expires_at,
  status,
  supersedes_id,
  created_by,
  created_at,
  updated_at
) on public.route_conditions to anon, authenticated;
grant insert on public.route_conditions to authenticated;
-- Direct updates/deletes/truncates are intentionally withheld (mutations go through RPCs).

drop policy if exists route_conditions_read_public on public.route_conditions;
create policy route_conditions_read_public on public.route_conditions
for select
using (
  exists (select 1 from public.routes r where r.id = route_id)
  and (
    status in ('active', 'expired', 'resolved')
    or (auth.uid() is not null and created_by = auth.uid())
    or public.route_conditions_is_admin()
  )
);

drop policy if exists route_conditions_insert_own on public.route_conditions;
create policy route_conditions_insert_own on public.route_conditions
for insert
to authenticated
with check (
  created_by = auth.uid()
  and exists (select 1 from public.routes r where r.id = route_id)
);

-- RPC: Author or admin resolves an active condition
create or replace function public.resolve_route_condition(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.route_conditions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;
  select * into v_row from public.route_conditions where id = p_id for update;
  if not found then
    raise exception 'Condition not found';
  end if;
  if v_row.created_by <> auth.uid() and not public.route_conditions_is_admin() then
    raise exception 'Not authorized to resolve this condition';
  end if;
  if v_row.status <> 'active' then
    raise exception 'Only active conditions can be resolved';
  end if;
  update public.route_conditions
  set status = 'resolved', updated_at = pg_catalog.now()
  where id = p_id;
end;
$$;

-- RPC: Admin moderates a pending or active condition
create or replace function public.moderate_route_condition(
  p_id uuid,
  p_decision text,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next_status text;
begin
  if not public.route_conditions_is_admin() then
    raise exception 'Admin moderation access required';
  end if;
  if p_decision = 'approve' then
    v_next_status := 'active';
  elsif p_decision = 'reject' then
    v_next_status := 'rejected';
  elsif p_decision = 'expire' then
    v_next_status := 'expired';
  else
    raise exception 'Invalid moderation decision: %', p_decision;
  end if;

  update public.route_conditions
  set
    status = v_next_status,
    moderation_note = nullif(btrim(left(coalesce(p_note, ''), 400)), ''),
    reviewed_by = auth.uid(),
    reviewed_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where id = p_id;

  if not found then
    raise exception 'Condition not found';
  end if;
end;
$$;

-- RPC: Admin-only pending review queue (includes reviewer metadata)
create or replace function public.list_pending_route_conditions(p_limit integer default 50)
returns table (
  id uuid,
  route_id uuid,
  lat double precision,
  lng double precision,
  source_type text,
  category text,
  severity text,
  summary text,
  details text,
  source_ref text,
  source_url text,
  photo_urls jsonb,
  reported_at timestamptz,
  expires_at timestamptz,
  status text,
  supersedes_id uuid,
  moderation_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_by uuid,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not public.route_conditions_is_admin() then
    raise exception 'Admin moderation access required';
  end if;

  return query
  select
    rc.id,
    rc.route_id,
    rc.lat,
    rc.lng,
    rc.source_type,
    rc.category,
    rc.severity,
    rc.summary,
    rc.details,
    rc.source_ref,
    rc.source_url,
    rc.photo_urls,
    rc.reported_at,
    rc.expires_at,
    rc.status,
    rc.supersedes_id,
    rc.moderation_note,
    rc.reviewed_by,
    rc.reviewed_at,
    rc.created_by,
    rc.created_at,
    rc.updated_at
  from public.route_conditions rc
  where rc.status = 'pending_review'
  order by rc.reported_at asc, rc.id asc
  limit v_limit;
end;
$$;

revoke execute on function public.resolve_route_condition(uuid) from public, anon;
grant execute on function public.resolve_route_condition(uuid) to authenticated;

revoke execute on function public.moderate_route_condition(uuid, text, text) from public, anon;
grant execute on function public.moderate_route_condition(uuid, text, text) to authenticated;

revoke execute on function public.list_pending_route_conditions(integer) from public, anon;
grant execute on function public.list_pending_route_conditions(integer) to authenticated;

notify pgrst, 'reload schema';
commit;
