-- Server-side paginated Explore (/search) RPC.
-- Security invoker: respects existing RLS policies for anon and authenticated callers.
-- Single filtered CTE powers both total count and page slice; global route rank matches
-- loadState (created_at DESC, id ASC); tags and rider state are fetched only for paged rows
-- (unless needed by active filters). Cached road geometry is never returned.
begin;

create or replace function public.explore_routes_page(
  p_query text default null,
  p_tags text[] default null,
  p_surface text default null,
  p_max_from_km double precision default null,
  p_max_length_km double precision default null,
  p_sort text default 'distance',
  p_hide_completed boolean default false,
  p_origin_lat double precision default null,
  p_origin_lng double precision default null,
  p_limit integer default 20,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_rider uuid := auth.uid();
  v_query text := nullif(lower(trim(coalesce(p_query, ''))), '');
  v_surface text := nullif(lower(trim(coalesce(p_surface, ''))), '');
  v_sort text := coalesce(nullif(trim(coalesce(p_sort, '')), ''), 'distance');
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_hide_done boolean := coalesce(p_hide_completed, false) and (v_rider is not null);
  v_has_origin boolean := (
    p_origin_lat is not null
    and p_origin_lng is not null
    and abs(p_origin_lat) <= 90
    and abs(p_origin_lng) <= 180
  );
  v_origin geometry(Point, 4326) := null;
  v_tags text[] := array(
    select distinct lower(trim(t))
    from unnest(coalesce(p_tags, '{}'::text[])) as t
    where trim(coalesce(t, '')) <> ''
  );
  v_result jsonb;
begin
  if v_surface = 'all' then
    v_surface := null;
  end if;

  if v_sort not in ('distance', 'routeDistance', 'popularity', 'newest') then
    v_sort := 'distance';
  end if;

  if v_has_origin then
    v_origin := st_setsrid(st_makepoint(p_origin_lng, p_origin_lat), 4326);
  end if;

  with ranked as (
    select
      r.id,
      r.title,
      r.description,
      r.start_point,
      r.end_point,
      r.distance,
      r.duration,
      r.created_by,
      r.created_at,
      r.updated_at,
      coalesce(r.upvotes, 0) as upvotes,
      coalesce(r.downvotes, 0) as downvotes,
      row_number() over (order by r.created_at desc nulls last, r.id asc) as global_rank,
      coalesce(rs.details, '{}'::jsonb) - array['roadCache', 'roadGeometry'] as details,
      case
        when v_has_origin then st_distance(r.start_point::geography, v_origin::geography) / 1000.0
        else null::double precision
      end as distance_from_user_km
    from public.routes r
    left join public.route_stages rs on rs.route_id = r.id
  ),
  filtered as (
    select b.*
    from ranked b
    where (
      v_query is null
      or strpos(
        lower(
          concat_ws(
            ' ',
            b.title,
            coalesce(b.details->>'subtitle', ''),
            coalesce(b.details->>'region', ''),
            coalesce(b.description, ''),
            coalesce(b.details->>'surface', 'unknown')
          )
        ),
        v_query
      ) > 0
      or exists (
        select 1
        from public.route_tags qt
        where qt.route_id = b.id
          and strpos(lower(qt.tag), v_query) > 0
      )
    )
    and (
      v_surface is null
      or lower(trim(coalesce(b.details->>'surface', 'unknown'))) = v_surface
    )
    and (
      cardinality(v_tags) = 0
      or not exists (
        select 1
        from unnest(v_tags) as req(tag)
        where not exists (
          select 1
          from public.route_tags rt
          where rt.route_id = b.id
            and lower(rt.tag) = req.tag
        )
      )
    )
    and (
      p_max_length_km is null
      or b.distance::double precision <= p_max_length_km
    )
    and (
      p_max_from_km is null
      or b.distance_from_user_km is null
      or b.distance_from_user_km <= p_max_from_km
    )
    and (
      not v_hide_done
      or not exists (
        select 1
        from public.completed_routes cr
        where cr.route_id = b.id
          and cr.user_id = v_rider
      )
    )
  ),
  total_count as (
    select count(*)::bigint as total from filtered
  ),
  paged as (
    select f.*
    from filtered f
    order by
      case when v_sort = 'distance' then f.distance_from_user_km end asc nulls last,
      case when v_sort = 'routeDistance' then f.distance::double precision end asc nulls last,
      case when v_sort = 'popularity' then (f.upvotes - f.downvotes) end desc nulls last,
      case when v_sort = 'newest' then f.created_at end desc nulls last,
      f.id asc
    limit v_limit
    offset v_offset
  ),
  enriched as (
    select
      p.id,
      p.title,
      p.description,
      p.start_point,
      p.end_point,
      p.distance,
      p.duration,
      p.created_by,
      p.created_at,
      p.updated_at,
      p.upvotes,
      p.downvotes,
      p.global_rank,
      p.details,
      p.distance_from_user_km,
      coalesce(
        (
          select jsonb_agg(jsonb_build_object('tag', rt.tag) order by rt.tag)
          from public.route_tags rt
          where rt.route_id = p.id
        ),
        '[]'::jsonb
      ) as route_tags,
      case
        when v_rider is not null then exists (
          select 1
          from public.completed_routes cr
          where cr.route_id = p.id
            and cr.user_id = v_rider
        )
        else false
      end as is_completed,
      case
        when v_rider is not null then exists (
          select 1
          from public.route_bookmarks rb
          where rb.route_id = p.id
            and rb.user_id = v_rider
        )
        else false
      end as is_bookmarked,
      case
        when v_rider is not null then coalesce(
          (
            select case when coalesce(rr.rating_type = 'up', rr.rating) then 1 else -1 end
            from public.route_ratings rr
            where rr.route_id = p.id
              and rr.user_id = v_rider
            limit 1
          ),
          0
        )
        else 0
      end as user_vote
    from paged p
  ),
  items_agg as (
    select
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', e.id,
            'stage_number', e.global_rank,
            'title', e.title,
            'description', e.description,
            'start_point', st_asgeojson(e.start_point)::jsonb,
            'end_point', st_asgeojson(e.end_point)::jsonb,
            'distance', e.distance,
            'duration', e.duration::text,
            'created_by', e.created_by,
            'created_at', e.created_at,
            'updated_at', e.updated_at,
            'upvotes', e.upvotes,
            'downvotes', e.downvotes,
            'route_tags', e.route_tags,
            'details', e.details,
            'distance_from_user_km', e.distance_from_user_km,
            'is_completed', e.is_completed,
            'is_bookmarked', e.is_bookmarked,
            'user_vote', e.user_vote
          )
          order by
            case when v_sort = 'distance' then e.distance_from_user_km end asc nulls last,
            case when v_sort = 'routeDistance' then e.distance::double precision end asc nulls last,
            case when v_sort = 'popularity' then (e.upvotes - e.downvotes) end desc nulls last,
            case when v_sort = 'newest' then e.created_at end desc nulls last,
            e.id asc
        ),
        '[]'::jsonb
      ) as items
    from enriched e
  )
  select jsonb_build_object(
    'items', ia.items,
    'total', tc.total,
    'limit', v_limit,
    'offset', v_offset,
    'hasMore', (v_offset + jsonb_array_length(ia.items)) < tc.total
  )
  into v_result
  from items_agg ia
  cross join total_count tc;

  return v_result;
end;
$$;

revoke execute on function public.explore_routes_page(
  text, text[], text, double precision, double precision, text, boolean, double precision, double precision, integer, integer
) from public;

grant execute on function public.explore_routes_page(
  text, text[], text, double precision, double precision, text, boolean, double precision, double precision, integer, integer
) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
