begin;
alter table public.routes add column if not exists updated_at timestamptz;
alter table public.route_ratings add column if not exists updated_at timestamptz;

create or replace function public.set_route_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists trg_routes_updated_at on public.routes;
create trigger trg_routes_updated_at
before update on public.routes
for each row execute function public.set_route_updated_at();

create or replace function public.set_route_rating_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists trg_route_ratings_updated_at on public.route_ratings;
create trigger trg_route_ratings_updated_at
before update on public.route_ratings
for each row execute function public.set_route_rating_updated_at();

create or replace function public.route_activity_timestamps()
returns table(route_id uuid, last_activity_at timestamptz, last_activity_kind text, has_photos boolean)
language sql stable security definer set search_path = '' as $$
  with e as (
    select r.id rid, r.created_at ts, 'created'::text k, false ph from public.routes r
    union all select r.id, r.updated_at, 'updated', false from public.routes r
    union all select c.route_id, c.created_at, 'comment', false from public.route_comments c
    union all select cr.route_id, cr.completed_at, 'completed', false from public.completed_routes cr
    union all select b.route_id, b.created_at, 'save', false from public.route_bookmarks b
    union all select rt.route_id, coalesce(rt.updated_at, rt.created_at), 'vote', false from public.route_ratings rt
    union all select p.route_id, p.created_at, 'photo', true from public.route_photos p
  )
  select distinct on (r.id)
    r.id,
    e.ts,
    case when e.ts is null then null else e.k end,
    pg_catalog.bool_or(e.ph) over (partition by r.id)
  from e
  join public.routes r on r.id = e.rid
  order by
    r.id,
    e.ts desc nulls last,
    case e.k
      when 'comment' then 1
      when 'completed' then 2
      when 'photo' then 3
      when 'save' then 4
      when 'vote' then 5
      when 'updated' then 6
      else 7
    end,
    e.k;
$$;
revoke execute on function public.route_activity_timestamps() from public;
grant execute on function public.route_activity_timestamps() to anon, authenticated;
notify pgrst, 'reload schema';
commit;
