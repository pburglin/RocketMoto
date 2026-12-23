begin;

create table if not exists public.route_road_cache (
  route_id uuid primary key references public.routes(id) on delete cascade,
  waypoints jsonb not null check (pg_catalog.jsonb_typeof(waypoints) = 'array'),
  polyline text not null check (pg_catalog.length(polyline) > 0),
  distance_km numeric not null check (distance_km >= 0),
  duration_minutes integer not null check (duration_minutes >= 0),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.route_road_cache enable row level security;

revoke all on table public.route_road_cache from public, anon, authenticated;
grant select on table public.route_road_cache to anon, authenticated;
grant insert, update, delete on table public.route_road_cache to authenticated;

drop policy if exists route_road_cache_select on public.route_road_cache;
create policy route_road_cache_select
  on public.route_road_cache
  for select
  to anon, authenticated
  using (exists (select 1 from public.routes r where r.id = route_id));

drop policy if exists route_road_cache_owner on public.route_road_cache;
create policy route_road_cache_owner
  on public.route_road_cache
  for all
  to authenticated
  using (exists (select 1 from public.routes r where r.id = route_id and r.created_by = auth.uid()))
  with check (exists (select 1 from public.routes r where r.id = route_id and r.created_by = auth.uid()));

-- Backward-compatible save_stage RPC update: atomically persists or clears
-- public.route_road_cache when p_data includes 'roadCache', while preserving
-- existing cached geometry on title-only or unrelated metadata edits.
create or replace function public.save_stage(p_id uuid, p_data jsonb) returns uuid
language plpgsql security invoker set search_path = public, extensions, pg_temp as $$
declare
  rider uuid := auth.uid();
  stops jsonb := p_data->'waypoints';
  first_point geometry;
  last_point geometry;
  minutes interval := make_interval(mins => (p_data->>'durationMinutes')::int);
  km numeric := (p_data->>'distanceKm')::numeric;
  has_cache boolean := p_data ? 'roadCache';
  cache_obj jsonb := p_data->'roadCache';
  stage_data jsonb := p_data - array['title','description','tags','distanceKm','durationMinutes','startPoint','endPoint','roadCache'];
begin
  if rider is null or coalesce(jsonb_array_length(stops),0) < 2 or
     coalesce(trim(p_data->>'title'),'') = '' or km < 0 or minutes < interval '0' then
    raise exception 'Invalid route';
  end if;
  if exists (select from jsonb_array_elements(stops) s where
      (s->>'lat') is null or (s->>'lng') is null or
      abs((s->>'lat')::numeric)>90 or abs((s->>'lng')::numeric)>180) then
    raise exception 'Invalid stop';
  end if;
  first_point := st_setsrid(st_makepoint((stops->0->>'lng')::float8,(stops->0->>'lat')::float8),4326);
  last_point := st_setsrid(st_makepoint((stops->-1->>'lng')::float8,(stops->-1->>'lat')::float8),4326);
  if p_id is null then
    insert into public.routes(title,description,start_point,end_point,distance,duration,created_by)
    values(p_data->>'title',p_data->>'description',first_point,last_point,km,minutes,rider)
    returning id into p_id;
  else
    update public.routes set title=p_data->>'title',description=p_data->>'description',
      start_point=first_point,end_point=last_point,distance=km,duration=minutes
      where id=p_id and created_by=rider;
    if not found then raise exception 'Route unavailable or not owned'; end if;
  end if;
  delete from public.route_tags where route_id=p_id;
  insert into public.route_tags(route_id,tag)
    select distinct p_id, value from jsonb_array_elements_text(p_data->'tags');
  insert into public.route_stages(route_id,details)
    values(p_id,stage_data)
    on conflict(route_id) do update set details=excluded.details;

  if has_cache then
    if jsonb_typeof(cache_obj) = 'null' then
      delete from public.route_road_cache where route_id = p_id;
    elsif jsonb_typeof(cache_obj) = 'object'
          and jsonb_typeof(cache_obj->'waypoints') = 'array'
          and coalesce(length(cache_obj->>'polyline'), 0) > 0
          and coalesce((cache_obj->>'distanceKm')::numeric, -1) >= 0
          and coalesce((cache_obj->>'durationMinutes')::int, -1) >= 0 then
      if cache_obj->'waypoints' is distinct from stops then
        raise exception 'Road cache waypoints do not match route stops';
      end if;
      insert into public.route_road_cache(route_id, waypoints, polyline, distance_km, duration_minutes, updated_at)
      values(
        p_id,
        stops,
        cache_obj->>'polyline',
        (cache_obj->>'distanceKm')::numeric,
        (cache_obj->>'durationMinutes')::int,
        pg_catalog.now()
      )
      on conflict(route_id) do update set
        waypoints = excluded.waypoints,
        polyline = excluded.polyline,
        distance_km = excluded.distance_km,
        duration_minutes = excluded.duration_minutes,
        updated_at = excluded.updated_at;
    else
      raise exception 'Invalid road cache payload';
    end if;
  else
    -- Delete stale cached geometry if an older client edits waypoints without sending roadCache
    -- (also covers legacy routes where route_stages previously had no waypoints).
    delete from public.route_road_cache
     where route_id = p_id
       and waypoints is distinct from stops;
  end if;

  return p_id;
end $$;

revoke execute on function public.save_stage(uuid,jsonb) from public, anon;
grant execute on function public.save_stage(uuid,jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
