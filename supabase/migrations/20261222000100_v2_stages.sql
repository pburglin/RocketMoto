-- Apply once on top of the complete v1 schema, including the rating RPCs.
begin;
create policy create_own_profile on public.users for insert to authenticated with check (id=auth.uid());
create table public.route_stages (
  route_id uuid primary key references public.routes(id) on delete cascade,
  details jsonb not null check (jsonb_typeof(details) = 'object')
);
alter table public.route_stages enable row level security;
grant select on public.route_stages to anon, authenticated;
grant insert, update, delete on public.route_stages to authenticated;
create policy stage_read on public.route_stages for select using
  (exists (select from public.routes r where r.id = route_id));
create policy stage_owner on public.route_stages for all to authenticated using
  (exists (select from public.routes r where r.id = route_id and r.created_by = auth.uid()));

-- The invoker's existing v1 policies apply. A failed tag or stage write rolls back the route.
create function public.save_stage(p_id uuid, p_data jsonb) returns uuid
language plpgsql security invoker set search_path = public, extensions, pg_temp as $$
declare
  rider uuid := auth.uid();
  stops jsonb := p_data->'waypoints';
  first_point geometry;
  last_point geometry;
  minutes interval := make_interval(mins => (p_data->>'durationMinutes')::int);
  km numeric := (p_data->>'distanceKm')::numeric;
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
    values(p_id,p_data - array['title','description','tags','distanceKm','durationMinutes','startPoint','endPoint'])
    on conflict(route_id) do update set details=excluded.details;
  return p_id;
end $$;

-- Serialize votes and use the v1 counter functions in the same transaction.
create function public.vote_stage(p_id uuid,p_up boolean) returns void
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  rider uuid := auth.uid();
  old_up boolean;
  kind text := case when p_up then 'up' else 'down' end;
begin
  if rider is null or p_up is null then raise exception 'Sign in to vote'; end if;
  perform pg_advisory_xact_lock(hashtext(p_id::text), hashtext(rider::text));
  select coalesce(rating_type='up',rating) into old_up from public.route_ratings
    where route_id=p_id and user_id=rider;
  if not found then
    insert into public.route_ratings(route_id,user_id,rating,rating_type) values(p_id,rider,p_up,kind);
    perform public.increment_route_rating(p_id,p_up);
  elsif old_up=p_up then
    delete from public.route_ratings where route_id=p_id and user_id=rider;
    if not found then raise exception 'Vote unavailable'; end if;
    perform public.decrement_route_rating(p_id,p_up);
  else
    update public.route_ratings set rating=p_up,rating_type=kind where route_id=p_id and user_id=rider;
    if not found then raise exception 'Vote unavailable'; end if;
    perform public.update_route_rating(p_id,old_up,p_up);
  end if;
end $$;

-- Preserve other riders' contributions. Foreign keys block deletion of shared rides.
create policy delete_own_route on public.routes for delete to authenticated using (
  created_by=auth.uid() and not exists(select from public.route_photos p where p.route_id=routes.id)
);
create function public.delete_stage(p_id uuid) returns void
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if not exists(select from public.routes where id=p_id and created_by=auth.uid()) then
    raise exception 'Route unavailable or not owned';
  end if;
  if exists(select from public.route_photos where route_id=p_id) then
    raise exception 'Cannot delete a ride with contributed photos';
  end if;
  delete from public.route_tags where route_id=p_id;
  delete from public.routes where id=p_id and created_by=auth.uid();
  if not found then raise exception 'Delete denied'; end if;
end $$;
revoke execute on function public.save_stage(uuid,jsonb), public.vote_stage(uuid,boolean), public.delete_stage(uuid) from public, anon;
grant execute on function public.save_stage(uuid,jsonb), public.vote_stage(uuid,boolean), public.delete_stage(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
