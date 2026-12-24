-- First-contribution moderation for RocketMoto (non-destructive, reversible).
-- One trust per authenticated account across routes, photos/YouTube, and comments.
-- Existing public content is untouched; NO automatic trust seeding; admin provisioning
-- is done separately via explicit UUID:
--   insert into public.moderation_admins(user_id) values ('<ADMIN_USER_UUID>');
--
-- Reversible rollback SQL (run only if intentionally removing moderation):
--   drop policy if exists mod_restrict_routes_insert on public.routes;
--   drop policy if exists mod_restrict_routes_update on public.routes;
--   drop policy if exists mod_restrict_route_tags_insert on public.route_tags;
--   drop policy if exists mod_restrict_route_tags_update on public.route_tags;
--   drop policy if exists mod_restrict_route_tags_delete on public.route_tags;
--   drop policy if exists mod_restrict_route_stages_insert on public.route_stages;
--   drop policy if exists mod_restrict_route_stages_update on public.route_stages;
--   drop policy if exists mod_restrict_route_stages_delete on public.route_stages;
--   drop policy if exists mod_restrict_route_road_cache_insert on public.route_road_cache;
--   drop policy if exists mod_restrict_route_road_cache_update on public.route_road_cache;
--   drop policy if exists mod_restrict_route_road_cache_delete on public.route_road_cache;
--   drop policy if exists mod_restrict_route_photos_insert on public.route_photos;
--   drop policy if exists mod_restrict_route_photos_update on public.route_photos;
--   drop policy if exists mod_restrict_route_comments_insert on public.route_comments;
--   drop policy if exists mod_restrict_route_comments_update on public.route_comments;
--   drop function if exists public.review_pending_submission(uuid, text, text);
--   drop function if exists public.submit_pending_contribution(text, uuid, jsonb);
--   drop function if exists public.moderation_status();
--   drop function if exists public.is_trusted_contributor(uuid);
--   drop function if exists public.is_moderation_admin();
--   drop table if exists public.pending_submissions;
--   drop table if exists public.trusted_contributors;
--   drop table if exists public.moderation_admins;

begin;

-- 1. Designated moderation admins (explicit UUID provisioning only).
create table if not exists public.moderation_admins (
  user_id uuid primary key references public.users(id) on delete cascade,
  granted_at timestamptz not null default pg_catalog.now()
);
alter table public.moderation_admins enable row level security;
revoke all on table public.moderation_admins from public, anon, authenticated;
grant select on table public.moderation_admins to authenticated;

drop policy if exists moderation_admins_select_self on public.moderation_admins;
create policy moderation_admins_select_self
  on public.moderation_admins
  for select
  to authenticated
  using (user_id = auth.uid());

-- 2. Trusted contributors (one trust row per account across routes, photos/YouTube, comments).
create table if not exists public.trusted_contributors (
  user_id uuid primary key references public.users(id) on delete cascade,
  approved_by uuid references public.users(id) on delete set null,
  approved_submission_id uuid,
  approved_at timestamptz not null default pg_catalog.now()
);
alter table public.trusted_contributors enable row level security;
revoke all on table public.trusted_contributors from public, anon, authenticated;
grant select on table public.trusted_contributors to authenticated;

-- 3. Private pending queue (author + designated admin only; no public reads/writes).
create table if not exists public.pending_submissions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.users(id) on delete cascade,
  kind text not null check (kind in ('route_create', 'route_edit', 'photo', 'comment')),
  target_route_id uuid references public.routes(id) on delete cascade,
  base_updated_at timestamptz,
  payload jsonb not null check (pg_catalog.jsonb_typeof(payload) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text not null default '',
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  published_id uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint pending_target_required check (
    (kind = 'route_create' and target_route_id is null) or
    (kind in ('route_edit', 'photo', 'comment') and target_route_id is not null)
  )
);

create index if not exists pending_submissions_status_created_idx
  on public.pending_submissions (status, created_at asc, id asc);
create index if not exists pending_submissions_author_created_idx
  on public.pending_submissions (author_id, created_at desc, id asc);

alter table public.pending_submissions enable row level security;
revoke all on table public.pending_submissions from public, anon, authenticated;
grant select on table public.pending_submissions to authenticated;

-- 4. Role/trust check helpers (strict empty search_path; no cross-user trust probing).
create or replace function public.is_moderation_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.moderation_admins ma
      where ma.user_id = auth.uid()
    );
$$;

create or replace function public.is_trusted_contributor(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and p_user_id is not null
    and (p_user_id = auth.uid() or public.is_moderation_admin())
    and (
      exists (
        select 1
        from public.trusted_contributors tc
        where tc.user_id = p_user_id
      )
      or exists (
        select 1
        from public.moderation_admins ma
        where ma.user_id = p_user_id
      )
    );
$$;

create or replace function public.moderation_status()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'isAdmin', public.is_moderation_admin(),
    'isTrusted', public.is_trusted_contributor(auth.uid())
  );
$$;

revoke execute on function public.is_moderation_admin() from public, anon;
revoke execute on function public.is_trusted_contributor(uuid) from public, anon;
revoke execute on function public.moderation_status() from public, anon;
grant execute on function public.is_moderation_admin() to authenticated;
grant execute on function public.is_trusted_contributor(uuid) to authenticated;
grant execute on function public.moderation_status() to authenticated;

-- RLS policies for trusted_contributors and pending_submissions.
drop policy if exists trusted_contributors_select_self_or_admin on public.trusted_contributors;
create policy trusted_contributors_select_self_or_admin
  on public.trusted_contributors
  for select
  to authenticated
  using (user_id = auth.uid() or public.is_moderation_admin());

drop policy if exists pending_submissions_select_author_or_admin on public.pending_submissions;
create policy pending_submissions_select_author_or_admin
  on public.pending_submissions
  for select
  to authenticated
  using (author_id = auth.uid() or public.is_moderation_admin());

-- 5. Restrictive RLS policies blocking direct table & save_stage bypasses for untrusted users.
-- Existing SELECT and owner-DELETE policies remain unchanged.
-- Includes route_photos UPDATE alongside INSERT to guard against owner ALL policy.
drop policy if exists mod_restrict_routes_insert on public.routes;
create policy mod_restrict_routes_insert
  on public.routes as restrictive
  for insert to authenticated
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_routes_update on public.routes;
create policy mod_restrict_routes_update
  on public.routes as restrictive
  for update to authenticated
  using (public.is_trusted_contributor(auth.uid()))
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_tags_insert on public.route_tags;
create policy mod_restrict_route_tags_insert
  on public.route_tags as restrictive
  for insert to authenticated
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_tags_update on public.route_tags;
create policy mod_restrict_route_tags_update
  on public.route_tags as restrictive
  for update to authenticated
  using (public.is_trusted_contributor(auth.uid()))
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_tags_delete on public.route_tags;
create policy mod_restrict_route_tags_delete
  on public.route_tags as restrictive
  for delete to authenticated
  using (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_stages_insert on public.route_stages;
create policy mod_restrict_route_stages_insert
  on public.route_stages as restrictive
  for insert to authenticated
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_stages_update on public.route_stages;
create policy mod_restrict_route_stages_update
  on public.route_stages as restrictive
  for update to authenticated
  using (public.is_trusted_contributor(auth.uid()))
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_stages_delete on public.route_stages;
create policy mod_restrict_route_stages_delete
  on public.route_stages as restrictive
  for delete to authenticated
  using (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_road_cache_insert on public.route_road_cache;
create policy mod_restrict_route_road_cache_insert
  on public.route_road_cache as restrictive
  for insert to authenticated
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_road_cache_update on public.route_road_cache;
create policy mod_restrict_route_road_cache_update
  on public.route_road_cache as restrictive
  for update to authenticated
  using (public.is_trusted_contributor(auth.uid()))
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_road_cache_delete on public.route_road_cache;
create policy mod_restrict_route_road_cache_delete
  on public.route_road_cache as restrictive
  for delete to authenticated
  using (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_photos_insert on public.route_photos;
create policy mod_restrict_route_photos_insert
  on public.route_photos as restrictive
  for insert to authenticated
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_photos_update on public.route_photos;
create policy mod_restrict_route_photos_update
  on public.route_photos as restrictive
  for update to authenticated
  using (public.is_trusted_contributor(auth.uid()))
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_comments_insert on public.route_comments;
create policy mod_restrict_route_comments_insert
  on public.route_comments as restrictive
  for insert to authenticated
  with check (public.is_trusted_contributor(auth.uid()));

drop policy if exists mod_restrict_route_comments_update on public.route_comments;
create policy mod_restrict_route_comments_update
  on public.route_comments as restrictive
  for update to authenticated
  using (public.is_trusted_contributor(auth.uid()))
  with check (public.is_trusted_contributor(auth.uid()));

-- 6. Submit pending contribution RPC.
-- Never trusts client IDs/flags, enforces queue/size limits, strict raster-only blobs,
-- sanitizes route JSON to expected schema, and captures base_updated_at on route_edit.
create or replace function public.submit_pending_contribution(
  p_kind text,
  p_target_route_id uuid default null,
  p_payload jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author uuid := auth.uid();
  v_raw jsonb := coalesce(p_payload, '{}'::jsonb);
  v_clean jsonb;
  v_stops jsonb;
  v_clean_stops jsonb;
  v_tags jsonb;
  v_cache_obj jsonb;
  v_clean_cache jsonb := null;
  v_photo_url text;
  v_photo_blob text;
  v_content text;
  v_pending_count integer;
  v_base_updated_at timestamptz := null;
  v_sub_id uuid;
begin
  if v_author is null then
    raise exception 'Authentication required';
  end if;
  if p_kind is null or p_kind not in ('route_create', 'route_edit', 'photo', 'comment') then
    raise exception 'Invalid submission kind';
  end if;
  if pg_catalog.jsonb_typeof(v_raw) <> 'object' then
    raise exception 'Invalid submission payload';
  end if;

  -- Enforce per-account pending queue limit (20 pending items max).
  select pg_catalog.count(*)::integer into v_pending_count
  from public.pending_submissions ps
  where ps.author_id = v_author
    and ps.status = 'pending';
  if v_pending_count >= 20 then
    raise exception 'Pending review queue limit reached (max 20 pending submissions)';
  end if;

  if p_kind in ('route_create', 'route_edit') then
    if pg_catalog.octet_length(v_raw::text) > 262144 then
      raise exception 'Route submission exceeds maximum allowed size';
    end if;
    if p_kind = 'route_create' and p_target_route_id is not null then
      raise exception 'New route cannot specify target route';
    end if;
    if p_kind = 'route_edit' then
      select r.updated_at into v_base_updated_at
      from public.routes r
      where r.id = p_target_route_id
        and r.created_by = v_author;
      if not found then
        raise exception 'Route unavailable or not owned';
      end if;
    end if;

    v_stops := v_raw->'waypoints';
    if coalesce(pg_catalog.btrim(v_raw->>'title'), '') = ''
       or pg_catalog.length(pg_catalog.btrim(v_raw->>'title')) > 160
       or pg_catalog.jsonb_typeof(v_stops) <> 'array'
       or coalesce(pg_catalog.jsonb_array_length(v_stops), 0) < 2
       or pg_catalog.jsonb_array_length(v_stops) > 200
       or coalesce((v_raw->>'distanceKm')::numeric, -1) < 0
       or coalesce((v_raw->>'durationMinutes')::int, -1) < 0 then
      raise exception 'Invalid route submission';
    end if;

    if exists (
      select 1 from pg_catalog.jsonb_array_elements(v_stops) s
      where pg_catalog.jsonb_typeof(s) <> 'object'
        or (s->>'lat') is null or (s->>'lng') is null
        or abs((s->>'lat')::numeric) > 90
        or abs((s->>'lng')::numeric) > 180
    ) then
      raise exception 'Invalid route waypoint';
    end if;

    v_tags := coalesce(
      (
        select pg_catalog.jsonb_agg(distinct pg_catalog.left(pg_catalog.btrim(t.val), 40))
        from pg_catalog.jsonb_array_elements_text(
          case when pg_catalog.jsonb_typeof(v_raw->'tags') = 'array' then v_raw->'tags' else '[]'::jsonb end
        ) as t(val)
        where pg_catalog.btrim(t.val) <> ''
      ),
      '[]'::jsonb
    );
    if pg_catalog.jsonb_array_length(v_tags) > 20 then
      raise exception 'Too many tags (max 20)';
    end if;

    v_clean_stops := (
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('lat', (s->>'lat')::double precision, 'lng', (s->>'lng')::double precision)
      )
      from pg_catalog.jsonb_array_elements(v_stops) s
    );

    -- Retain validated, bounded roadCache with exact ordered waypoint match.
    v_cache_obj := v_raw->'roadCache';
    if pg_catalog.jsonb_typeof(v_cache_obj) = 'object'
       and pg_catalog.jsonb_typeof(v_cache_obj->'waypoints') = 'array'
       and v_cache_obj->'waypoints' is not distinct from v_stops
       and coalesce(pg_catalog.length(v_cache_obj->>'polyline'), 0) between 1 and 120000
       and coalesce((v_cache_obj->>'distanceKm')::numeric, -1) >= 0
       and coalesce((v_cache_obj->>'durationMinutes')::int, -1) >= 0 then
      v_clean_cache := pg_catalog.jsonb_build_object(
        'waypoints', v_clean_stops,
        'polyline', v_cache_obj->>'polyline',
        'distanceKm', (v_cache_obj->>'distanceKm')::numeric,
        'durationMinutes', (v_cache_obj->>'durationMinutes')::int
      );
    end if;

    -- Explicitly construct sanitized schema payload (drops all arbitrary/privileged keys).
    v_clean := pg_catalog.jsonb_build_object(
      'title', pg_catalog.left(pg_catalog.btrim(v_raw->>'title'), 160),
      'shortTitle', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'shortTitle', v_raw->>'title')), 60),
      'subtitle', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'subtitle', '')), 240),
      'region', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'region', '')), 120),
      'description', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'description', '')), 5000),
      'roadNotes', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'roadNotes', '')), 2000),
      'surface', case when v_raw->>'surface' in ('unknown', 'paved', 'mixed', 'gravel') then v_raw->>'surface' else 'unknown' end,
      'difficulty', case when v_raw->>'difficulty' in ('Moderate', 'Technical', 'Backcountry', 'Unknown') then v_raw->>'difficulty' else 'Unknown' end,
      'elevationGainFt', greatest(0, coalesce((v_raw->>'elevationGainFt')::numeric, 0)),
      'peakElevationFt', greatest(0, coalesce((v_raw->>'peakElevationFt')::numeric, 0)),
      'distanceKm', (v_raw->>'distanceKm')::numeric,
      'durationMinutes', (v_raw->>'durationMinutes')::int,
      'waypoints', v_clean_stops,
      'heroImage', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'heroImage', '')), 200),
      'hasCustomArtwork', coalesce((v_raw->>'hasCustomArtwork')::boolean, false),
      'heroObjectPosition', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'heroObjectPosition', '75% 60%')), 32),
      'tags', v_tags
    );
    if v_clean_cache is not null then
      v_clean := v_clean || pg_catalog.jsonb_build_object('roadCache', v_clean_cache);
    end if;

  elsif p_kind = 'photo' then
    if pg_catalog.octet_length(v_raw::text) > 2097152 then
      raise exception 'Media submission exceeds maximum allowed size (2 MB)';
    end if;
    if p_target_route_id is null or not exists (
      select 1 from public.routes r where r.id = p_target_route_id
    ) then
      raise exception 'Target route not found';
    end if;
    v_photo_url := nullif(pg_catalog.btrim(coalesce(v_raw->>'photo_url', '')), '');
    v_photo_blob := nullif(pg_catalog.btrim(coalesce(v_raw->>'photo_blob', '')), '');
    if (v_photo_url is null) = (v_photo_blob is null) then
      raise exception 'Provide exactly one of photo_url or photo_blob';
    end if;
    if v_photo_url is not null and (pg_catalog.length(v_photo_url) > 2048 or v_photo_url !~ '^https://\S+$') then
      raise exception 'photo_url must be a valid HTTPS URL';
    end if;
    -- Strict raster-only data URI check (blocks SVG and arbitrary MIME types).
    if v_photo_blob is not null and v_photo_blob !~ '^data:image/(png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=\s]+$' then
      raise exception 'photo_blob must be a valid raster image data URI (png, jpeg, gif, webp, avif)';
    end if;
    v_clean := pg_catalog.jsonb_build_object(
      'photo_url', v_photo_url,
      'photo_blob', v_photo_blob,
      'caption', pg_catalog.left(pg_catalog.btrim(coalesce(v_raw->>'caption', '')), 500)
    );

  elsif p_kind = 'comment' then
    if pg_catalog.octet_length(v_raw::text) > 16384 then
      raise exception 'Comment submission exceeds maximum allowed size';
    end if;
    if p_target_route_id is null or not exists (
      select 1 from public.routes r where r.id = p_target_route_id
    ) then
      raise exception 'Target route not found';
    end if;
    v_content := pg_catalog.btrim(coalesce(v_raw->>'content', ''));
    if v_content = '' or pg_catalog.length(v_content) > 4000 then
      raise exception 'Comment must be between 1 and 4000 characters';
    end if;
    v_clean := pg_catalog.jsonb_build_object('content', v_content);
  end if;

  insert into public.pending_submissions(author_id, kind, target_route_id, base_updated_at, payload, status)
  values (v_author, p_kind, p_target_route_id, v_base_updated_at, v_clean, 'pending')
  returning id into v_sub_id;

  return pg_catalog.jsonb_build_object(
    'id', v_sub_id,
    'status', 'pending',
    'kind', p_kind
  );
end;
$$;

-- 7. Admin-only transactional approve/reject RPC.
-- Rejects NULL or invalid decision, preserves original author_id, prevents concurrent/duplicate
-- reviews via FOR UPDATE, blocks stale queued route edits from overwriting newer live changes,
-- grants trust ONLY on approval, and leaves older pending items pending.
create or replace function public.review_pending_submission(
  p_submission_id uuid,
  p_decision text,
  p_note text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_admin uuid := auth.uid();
  v_sub public.pending_submissions%rowtype;
  v_current_route_updated_at timestamptz;
  v_clean_note text := pg_catalog.left(pg_catalog.btrim(coalesce(p_note, '')), 500);
  v_published_id uuid := null;
  v_stops jsonb;
  v_first_pt geometry;
  v_last_pt geometry;
  v_minutes interval;
  v_km numeric;
  v_cache_obj jsonb;
  v_stage_data jsonb;
  v_next_order integer;
begin
  if not public.is_moderation_admin() then
    raise exception 'Admin access required';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'Invalid review decision';
  end if;

  select * into v_sub
  from public.pending_submissions
  where id = p_submission_id
  for update;

  if not found then
    raise exception 'Submission not found';
  end if;
  if v_sub.status <> 'pending' then
    raise exception 'Submission already reviewed';
  end if;

  if p_decision = 'reject' then
    update public.pending_submissions
    set status = 'rejected',
        review_note = v_clean_note,
        reviewed_by = v_admin,
        reviewed_at = pg_catalog.now(),
        updated_at = pg_catalog.now()
    where id = v_sub.id;

    return pg_catalog.jsonb_build_object(
      'id', v_sub.id,
      'status', 'rejected',
      'trustGranted', false
    );
  end if;

  -- Approve transactionally, preserving v_sub.author_id.
  if v_sub.kind in ('route_create', 'route_edit') then
    v_stops := v_sub.payload->'waypoints';
    v_minutes := pg_catalog.make_interval(mins => (v_sub.payload->>'durationMinutes')::int);
    v_km := (v_sub.payload->>'distanceKm')::numeric;
    v_first_pt := st_setsrid(st_makepoint((v_stops->0->>'lng')::float8, (v_stops->0->>'lat')::float8), 4326);
    v_last_pt := st_setsrid(st_makepoint((v_stops->-1->>'lng')::float8, (v_stops->-1->>'lat')::float8), 4326);
    v_stage_data := v_sub.payload - array['title','description','tags','distanceKm','durationMinutes','startPoint','endPoint','roadCache','trailVerified'];

    if v_sub.kind = 'route_create' then
      insert into public.routes(title, description, start_point, end_point, distance, duration, created_by)
      values (v_sub.payload->>'title', v_sub.payload->>'description', v_first_pt, v_last_pt, v_km, v_minutes, v_sub.author_id)
      returning id into v_published_id;
    else
      v_published_id := v_sub.target_route_id;
      select r.updated_at into v_current_route_updated_at
      from public.routes r
      where r.id = v_published_id
        and r.created_by = v_sub.author_id
      for update;

      if not found then
        raise exception 'Target route unavailable or not owned by author';
      end if;

      -- Prevent stale queued edits from overwriting newer published changes.
      if v_current_route_updated_at is distinct from v_sub.base_updated_at then
        raise exception 'Route was updated after this edit was submitted; ask author to resubmit';
      end if;

      update public.routes
      set title = v_sub.payload->>'title',
          description = v_sub.payload->>'description',
          start_point = v_first_pt,
          end_point = v_last_pt,
          distance = v_km,
          duration = v_minutes,
          updated_at = pg_catalog.now()
      where id = v_published_id and created_by = v_sub.author_id;
    end if;

    delete from public.route_tags where route_id = v_published_id;
    if pg_catalog.jsonb_typeof(v_sub.payload->'tags') = 'array' then
      insert into public.route_tags(route_id, tag)
      select distinct v_published_id, value
      from pg_catalog.jsonb_array_elements_text(v_sub.payload->'tags');
    end if;

    insert into public.route_stages(route_id, details)
    values (v_published_id, v_stage_data)
    on conflict (route_id) do update set details = excluded.details;

    v_cache_obj := v_sub.payload->'roadCache';
    if pg_catalog.jsonb_typeof(v_cache_obj) = 'object'
       and pg_catalog.jsonb_typeof(v_cache_obj->'waypoints') = 'array'
       and v_cache_obj->'waypoints' is not distinct from v_stops
       and coalesce(pg_catalog.length(v_cache_obj->>'polyline'), 0) between 1 and 120000
       and coalesce((v_cache_obj->>'distanceKm')::numeric, -1) >= 0
       and coalesce((v_cache_obj->>'durationMinutes')::int, -1) >= 0 then
      insert into public.route_road_cache(route_id, waypoints, polyline, distance_km, duration_minutes, updated_at)
      values (
        v_published_id,
        v_stops,
        v_cache_obj->>'polyline',
        (v_cache_obj->>'distanceKm')::numeric,
        (v_cache_obj->>'durationMinutes')::int,
        pg_catalog.now()
      )
      on conflict (route_id) do update set
        waypoints = excluded.waypoints,
        polyline = excluded.polyline,
        distance_km = excluded.distance_km,
        duration_minutes = excluded.duration_minutes,
        updated_at = excluded.updated_at;
    else
      delete from public.route_road_cache
      where route_id = v_published_id
        and waypoints is distinct from v_stops;
    end if;

  elsif v_sub.kind = 'photo' then
    select coalesce(max("order") + 1, 0) into v_next_order
    from public.route_photos
    where route_id = v_sub.target_route_id;

    insert into public.route_photos(route_id, photo_url, photo_blob, caption, "order")
    values (
      v_sub.target_route_id,
      nullif(v_sub.payload->>'photo_url', ''),
      nullif(v_sub.payload->>'photo_blob', ''),
      coalesce(v_sub.payload->>'caption', ''),
      v_next_order
    )
    returning id into v_published_id;

  elsif v_sub.kind = 'comment' then
    insert into public.route_comments(route_id, user_id, content)
    values (v_sub.target_route_id, v_sub.author_id, v_sub.payload->>'content')
    returning id into v_published_id;
  end if;

  -- Grant single account-level trust ONLY on approval (idempotent).
  insert into public.trusted_contributors(user_id, approved_by, approved_submission_id)
  values (v_sub.author_id, v_admin, v_sub.id)
  on conflict (user_id) do nothing;

  update public.pending_submissions
  set status = 'approved',
      review_note = v_clean_note,
      reviewed_by = v_admin,
      reviewed_at = pg_catalog.now(),
      published_id = v_published_id,
      updated_at = pg_catalog.now()
  where id = v_sub.id;

  return pg_catalog.jsonb_build_object(
    'id', v_sub.id,
    'status', 'approved',
    'publishedId', v_published_id,
    'trustGranted', true
  );
end;
$$;

revoke execute on function public.submit_pending_contribution(text, uuid, jsonb) from public, anon;
revoke execute on function public.review_pending_submission(uuid, text, text) from public, anon;
grant execute on function public.submit_pending_contribution(text, uuid, jsonb) to authenticated;
grant execute on function public.review_pending_submission(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
