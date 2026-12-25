-- RM-302 (My List trip planner + revocable share links) and RM-303 (Riding Passport check-ins)
-- Additive migration. Preserves all v1 and v2 tables, policies, and rider data.
-- Private trip notes and private passport check-ins are owner-only by RLS.
-- Shared trip tokens are stored strictly as SHA-256 hex digests (never raw tokens).
-- Public check-in feedback routes through the existing moderation pipeline.

begin;

-- ============================================================================
-- RM-302: Named multi-day itineraries owned strictly by one rider
-- ============================================================================
create table if not exists public.rider_trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id) on delete cascade,
  name text not null check (pg_catalog.char_length(pg_catalog.btrim(name)) between 1 and 120),
  days jsonb not null default '[]'::jsonb check (pg_catalog.jsonb_typeof(days) = 'array'),
  tank_range_km numeric not null default 240 check (tank_range_km > 0 and tank_range_km <= 2000),
  reserve_buffer_km numeric not null default 40 check (reserve_buffer_km >= 0 and reserve_buffer_km <= 500),
  private_note text not null default '' check (pg_catalog.char_length(private_note) <= 2000),
  revision integer not null default 1 check (revision >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint rider_trips_reserve_lt_range check (reserve_buffer_km < tank_range_km)
);

create index if not exists idx_rider_trips_owner_updated
  on public.rider_trips (owner_id, updated_at desc);

alter table public.rider_trips enable row level security;

revoke all on public.rider_trips from public, anon, authenticated;
grant select, insert, update, delete on public.rider_trips to authenticated;

drop policy if exists rider_trips_owner_select on public.rider_trips;
create policy rider_trips_owner_select
  on public.rider_trips for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists rider_trips_owner_insert on public.rider_trips;
create policy rider_trips_owner_insert
  on public.rider_trips for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists rider_trips_owner_update on public.rider_trips;
create policy rider_trips_owner_update
  on public.rider_trips for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists rider_trips_owner_delete on public.rider_trips;
create policy rider_trips_owner_delete
  on public.rider_trips for delete to authenticated
  using (owner_id = auth.uid());

-- ============================================================================
-- RM-302: Revocable trip share links (hashed tokens + sanitized snapshots)
-- ============================================================================
create table if not exists public.trip_shares (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.rider_trips(id) on delete cascade,
  owner_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  snapshot jsonb not null check (pg_catalog.jsonb_typeof(snapshot) = 'object'),
  include_private_notes boolean not null default false,
  revoked_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_trip_shares_trip_created
  on public.trip_shares (trip_id, created_at desc);

create index if not exists idx_trip_shares_owner
  on public.trip_shares (owner_id);

alter table public.trip_shares enable row level security;

revoke all on public.trip_shares from public, anon, authenticated;
grant select, insert, update, delete on public.trip_shares to authenticated;

drop policy if exists trip_shares_owner_select on public.trip_shares;
create policy trip_shares_owner_select
  on public.trip_shares for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists trip_shares_owner_insert on public.trip_shares;
create policy trip_shares_owner_insert
  on public.trip_shares for insert to authenticated
  with check (
    owner_id = auth.uid()
    and exists (
      select 1 from public.rider_trips t
      where t.id = trip_id and t.owner_id = auth.uid()
    )
  );

drop policy if exists trip_shares_owner_update on public.trip_shares;
create policy trip_shares_owner_update
  on public.trip_shares for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists trip_shares_owner_delete on public.trip_shares;
create policy trip_shares_owner_delete
  on public.trip_shares for delete to authenticated
  using (owner_id = auth.uid());

-- Recursively strip privateNote / private_note keys from jsonb snapshots.
create or replace function public.strip_private_notes_jsonb(p_value jsonb)
returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_value is null then
    return null;
  elsif pg_catalog.jsonb_typeof(p_value) = 'object' then
    select coalesce(
      pg_catalog.jsonb_object_agg(k, public.strip_private_notes_jsonb(v)),
      '{}'::jsonb
    )
    into v_result
    from pg_catalog.jsonb_each(p_value) as e(k, v)
    where k not in ('privateNote', 'private_note');
    return v_result;
  elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
    select coalesce(
      pg_catalog.jsonb_agg(public.strip_private_notes_jsonb(elem)),
      '[]'::jsonb
    )
    into v_result
    from pg_catalog.jsonb_array_elements(p_value) as a(elem);
    return v_result;
  else
    return p_value;
  end if;
end;
$$;

revoke execute on function public.strip_private_notes_jsonb(jsonb) from public, anon;

-- Owner-only share creation: hashes raw token server-side and scrubs private notes by default.
create or replace function public.create_trip_share(
  p_trip_id uuid,
  p_token text,
  p_snapshot jsonb,
  p_include_private_notes boolean default false,
  p_expires_at timestamptz default null
)
returns table(
  id uuid,
  trip_id uuid,
  include_private_notes boolean,
  expires_at timestamptz,
  created_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_token text := pg_catalog.btrim(coalesce(p_token, ''));
  v_include boolean := coalesce(p_include_private_notes, false);
  v_hash text;
  v_snapshot jsonb;
  v_row public.trip_shares%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if pg_catalog.char_length(v_token) < 24 or pg_catalog.char_length(v_token) > 128 then
    raise exception 'Invalid share token length';
  end if;
  if p_snapshot is null or pg_catalog.jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'Invalid trip snapshot';
  end if;
  if not exists (
    select 1 from public.rider_trips t
    where t.id = p_trip_id and t.owner_id = v_uid
  ) then
    raise exception 'Trip not found or not owned';
  end if;

  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), 'hex');
  v_snapshot := case
    when v_include then p_snapshot
    else public.strip_private_notes_jsonb(p_snapshot)
  end;

  insert into public.trip_shares(
    trip_id,
    owner_id,
    token_hash,
    snapshot,
    include_private_notes,
    expires_at
  )
  values (
    p_trip_id,
    v_uid,
    v_hash,
    v_snapshot,
    v_include,
    p_expires_at
  )
  returning * into v_row;

  return query
  select v_row.id, v_row.trip_id, v_row.include_private_notes, v_row.expires_at, v_row.created_at;
end;
$$;

revoke execute on function public.create_trip_share(uuid, text, jsonb, boolean, timestamptz) from public, anon;
grant execute on function public.create_trip_share(uuid, text, jsonb, boolean, timestamptz) to authenticated;

-- Owner-only share revocation.
create or replace function public.revoke_trip_share(p_share_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  update public.trip_shares
  set revoked_at = pg_catalog.now()
  where id = p_share_id
    and owner_id = v_uid
    and revoked_at is null;
  return found;
end;
$$;

revoke execute on function public.revoke_trip_share(uuid) from public, anon;
grant execute on function public.revoke_trip_share(uuid) to authenticated;

-- Recipient read RPC: works for anon & authenticated ONLY with a valid, unrevoked, unexpired token.
-- Never exposes owner_id, token_hash, or private notes unless owner explicitly opted in.
create or replace function public.get_shared_trip(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_token text := pg_catalog.btrim(coalesce(p_token, ''));
  v_hash text;
  v_row public.trip_shares%rowtype;
  v_payload jsonb;
begin
  if pg_catalog.char_length(v_token) < 24 or pg_catalog.char_length(v_token) > 128 then
    return null;
  end if;

  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), 'hex');

  select * into v_row
  from public.trip_shares s
  where s.token_hash = v_hash
    and s.revoked_at is null
    and (s.expires_at is null or s.expires_at > pg_catalog.now())
  limit 1;

  if not found then
    return null;
  end if;

  v_payload := case
    when v_row.include_private_notes then v_row.snapshot
    else public.strip_private_notes_jsonb(v_row.snapshot)
  end;

  return pg_catalog.jsonb_build_object(
    'snapshot', v_payload,
    'includePrivateNotes', v_row.include_private_notes,
    'createdAt', v_row.created_at,
    'expiresAt', v_row.expires_at
  );
end;
$$;

revoke execute on function public.get_shared_trip(text) from public;
grant execute on function public.get_shared_trip(text) to anon, authenticated;

-- ============================================================================
-- RM-303: Private post-ride check-ins (accuracy, difficulty, conditions, photos)
-- ============================================================================
create table if not exists public.passport_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete cascade,
  completion_id uuid,
  accuracy_rating smallint check (accuracy_rating is null or accuracy_rating between 1 and 5),
  perceived_difficulty text check (
    perceived_difficulty is null
    or perceived_difficulty in ('Moderate', 'Technical', 'Backcountry')
  ),
  conditions_summary text not null default '' check (pg_catalog.char_length(conditions_summary) <= 500),
  conditions_tags jsonb not null default '[]'::jsonb check (pg_catalog.jsonb_typeof(conditions_tags) = 'array'),
  photo_url text check (
    photo_url is null
    or photo_url ~* '^(https?://|data:image/(png|jpe?g|gif|webp|avif);base64,)'
  ),
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  moderation_status text not null default 'not_submitted' check (
    moderation_status in ('not_submitted', 'pending', 'approved', 'rejected')
  ),
  pending_submission_id uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_passport_checkins_user_route
  on public.passport_checkins (user_id, route_id, updated_at desc);

alter table public.passport_checkins enable row level security;

revoke all on public.passport_checkins from public, anon, authenticated;
grant select, insert, update, delete on public.passport_checkins to authenticated;

drop policy if exists passport_checkins_owner_select on public.passport_checkins;
create policy passport_checkins_owner_select
  on public.passport_checkins for select to authenticated
  using (user_id = auth.uid());

drop policy if exists passport_checkins_owner_insert on public.passport_checkins;
create policy passport_checkins_owner_insert
  on public.passport_checkins for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists passport_checkins_owner_update on public.passport_checkins;
create policy passport_checkins_owner_update
  on public.passport_checkins for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists passport_checkins_owner_delete on public.passport_checkins;
create policy passport_checkins_owner_delete
  on public.passport_checkins for delete to authenticated
  using (user_id = auth.uid());

-- updated_at maintenance triggers
create or replace function public.set_rm302_303_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists trg_rider_trips_updated_at on public.rider_trips;
create trigger trg_rider_trips_updated_at
  before update on public.rider_trips
  for each row execute function public.set_rm302_303_updated_at();

drop trigger if exists trg_passport_checkins_updated_at on public.passport_checkins;
create trigger trg_passport_checkins_updated_at
  before update on public.passport_checkins
  for each row execute function public.set_rm302_303_updated_at();

-- Prevent riders (authenticated/anon) from setting moderation_status to approved/rejected.
-- Runs as SECURITY INVOKER so privileged backend/service_role/moderation RPCs remain unaffected.
create or replace function public.enforce_passport_checkins_moderation()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.moderation_status in ('approved', 'rejected') then
      raise exception using
        errcode = '42501',
        message = 'Riders cannot set passport_checkins moderation_status to approved or rejected';
    elsif tg_op = 'UPDATE'
      and new.moderation_status in ('approved', 'rejected')
      and new.moderation_status is distinct from old.moderation_status then
      raise exception using
        errcode = '42501',
        message = 'Riders cannot set passport_checkins moderation_status to approved or rejected';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_passport_checkins_moderation_guard on public.passport_checkins;
create trigger trg_passport_checkins_moderation_guard
  before insert or update on public.passport_checkins
  for each row execute function public.enforce_passport_checkins_moderation();

notify pgrst, 'reload schema';
commit;
