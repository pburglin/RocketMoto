-- Additive RM-102 / RM-103 migration: bounded geographic Explore RPC + indexes.
-- Versioned at 20261224000200 to avoid colliding with 20261224000100.
-- Leaves public.explore_routes_page untouched for legacy fallback compatibility.
-- Security invoker: respects existing RLS policies for anon and authenticated callers.
-- Cached road geometry and large GPX arrays (roadCache / roadGeometry /
-- preservedTrack / elevationProfile / trackPoints / gpx*) are never returned.
-- Pins payload returns compact metadata only (bounded by p_max_pins, default 400).
-- Indexes and the scoped anon route_tags SELECT policy are created only when
-- absent and stamped with an ownership comment so
-- supabase/rollbacks/20261224000200_explore_bounds_and_clusters.rollback.sql
-- never drops preexisting objects.
begin;

-- Spatial and filter indexes to keep 10k+ route discovery bounded.
do $$
declare
  v_owner constant text := 'owned_by:20261224000200_explore_bounds_and_clusters';
begin
  if to_regclass('public.routes_start_point_gist_idx') is null then
    create index routes_start_point_gist_idx
      on public.routes using gist (start_point);
    execute format('comment on index public.routes_start_point_gist_idx is %L', v_owner);
  end if;

  if to_regclass('public.routes_created_at_id_idx') is null then
    create index routes_created_at_id_idx
      on public.routes (created_at desc nulls last, id asc);
    execute format('comment on index public.routes_created_at_id_idx is %L', v_owner);
  end if;

  if to_regclass('public.routes_distance_id_idx') is null then
    create index routes_distance_id_idx
      on public.routes (distance asc, id asc);
    execute format('comment on index public.routes_distance_id_idx is %L', v_owner);
  end if;

  if to_regclass('public.routes_score_id_idx') is null then
    create index routes_score_id_idx
      on public.routes ((coalesce(upvotes, 0) - coalesce(downvotes, 0)) desc, id asc);
    execute format('comment on index public.routes_score_id_idx is %L', v_owner);
  end if;

  if to_regclass('public.route_tags_route_lower_tag_idx') is null then
    create index route_tags_route_lower_tag_idx
      on public.route_tags (route_id, lower(tag));
    execute format('comment on index public.route_tags_route_lower_tag_idx is %L', v_owner);
  end if;

  if to_regclass('public.completed_routes_user_route_idx') is null then
    create index completed_routes_user_route_idx
      on public.completed_routes (user_id, route_id);
    execute format('comment on index public.completed_routes_user_route_idx is %L', v_owner);
  end if;

  if to_regclass('public.route_bookmarks_user_route_idx') is null then
    create index route_bookmarks_user_route_idx
      on public.route_bookmarks (user_id, route_id);
    execute format('comment on index public.route_bookmarks_user_route_idx is %L', v_owner);
  end if;

  if to_regclass('public.route_ratings_user_route_idx') is null then
    create index route_ratings_user_route_idx
      on public.route_ratings (user_id, route_id);
    execute format('comment on index public.route_ratings_user_route_idx is %L', v_owner);
  end if;

  -- Legacy RLS on public.route_tags restricts SELECT to authenticated only.
  -- Add a scoped SELECT-only anon policy exposing tags ONLY for publicly readable
  -- rows in public.routes (respects any RLS policies hiding private/pending routes).
  if pg_catalog.to_regclass('public.route_tags') is not null
     and pg_catalog.to_regclass('public.routes') is not null
     and not exists (
       select 1
       from pg_catalog.pg_policy pol
       where pol.polrelid = pg_catalog.to_regclass('public.route_tags')
         and pol.polname = 'route_tags_anon_select_public_routes'
     ) then
    create policy route_tags_anon_select_public_routes
      on public.route_tags
      for select
      to anon
      using (
        exists (
          select 1
          from public.routes r
          where r.id = route_tags.route_id
        )
      );
    execute format(
      'comment on policy route_tags_anon_select_public_routes on public.route_tags is %L',
      v_owner
    );
  end if;
end;
$$;

create or replace function public.explore_routes_in_bounds(
  p_query text default null,
  p_tags text[] default null,
  p_surface text default null,
  p_max_from_km double precision default null,
  p_max_length_km double precision default null,
  p_sort text default 'distance',
  p_hide_completed boolean default false,
  p_origin_lat double precision default null,
  p_origin_lng double precision default null,
  p_south double precision default null,
  p_west double precision default null,
  p_north double precision default null,
  p_east double precision default null,
  p_limit integer default 20,
  p_offset integer default 0,
  p_include_map_pins boolean default true,
  p_max_pins integer default 400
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
  v_max_pins integer := least(greatest(coalesce(p_max_pins, 400), 1), 1000);
  v_include_pins boolean := coalesce(p_include_map_pins, true);
  v_hide_done boolean := coalesce(p_hide_completed, false) and (v_rider is not null);
  v_has_origin boolean := (
    p_origin_lat is not null
    and p_origin_lng is not null
    and abs(p_origin_lat) <= 90
    and abs(p_origin_lng) <= 180
  );
  v_has_bounds boolean := (
    p_south is not null
    and p_west is not null
    and p_north is not null
    and p_east is not null
    and abs(p_south) <= 90
    and abs(p_north) <= 90
    and p_south < p_north
    and abs(p_west) <= 180
    and abs(p_east) <= 180
    and p_west <> p_east
  );
  v_crosses_dateline boolean := false;
  v_origin geometry(Point, 4326) := null;
  v_env_a geometry(Polygon, 4326) := null;
  v_env_b geometry(Polygon, 4326) := null;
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

  if v_has_bounds then
    if p_west > p_east then
      v_crosses_dateline := true;
      v_env_a := st_makeenvelope(p_west, p_south, 180, p_north, 4326);
      v_env_b := st_makeenvelope(-180, p_south, p_east, p_north, 4326);
    else
      v_env_a := st_makeenvelope(p_west, p_south, p_east, p_north, 4326);
    end if;
  end if;

  with global_ranks as (
    -- Stable 1-based route number matching loadState and explore_routes_page
    -- (created_at desc nulls last, id asc). Scans only id + created_at (no route_stages/JSONB).
    select
      r.id,
      row_number() over (order by r.created_at desc nulls last, r.id asc)::integer as global_rank
    from public.routes r
  ),
  filtered as (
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
      coalesce(rs.details, '{}'::jsonb) - array[
        'roadCache',
        'roadGeometry',
        'preservedTrack',
        'elevationProfile',
        'trackPoints',
        'gpx',
        'gpxXml',
        'gpxData',
        'rawGpx'
      ] as details,
      case
        when v_has_origin then st_distance(r.start_point::geography, v_origin::geography) / 1000.0
        else null::double precision
      end as distance_from_user_km
    from public.routes r
    left join public.route_stages rs on rs.route_id = r.id
    where (
      not v_has_bounds
      or (
        not v_crosses_dateline
        and r.start_point::geometry && v_env_a
      )
      or (
        v_crosses_dateline
        and (r.start_point::geometry && v_env_a or r.start_point::geometry && v_env_b)
      )
    )
    and (
      p_max_from_km is null
      or not v_has_origin
      or st_dwithin(r.start_point::geography, v_origin::geography, p_max_from_km * 1000.0)
    )
    and (
      p_max_length_km is null
      or r.distance::double precision <= p_max_length_km
    )
    and (
      v_surface is null
      or lower(trim(coalesce(rs.details->>'surface', 'unknown'))) = v_surface
    )
    and (
      v_query is null
      or strpos(
        lower(
          concat_ws(
            ' ',
            r.title,
            coalesce(rs.details->>'subtitle', ''),
            coalesce(rs.details->>'region', ''),
            coalesce(r.description, ''),
            coalesce(rs.details->>'surface', 'unknown')
          )
        ),
        v_query
      ) > 0
      or exists (
        select 1
        from public.route_tags qt
        where qt.route_id = r.id
          and strpos(lower(qt.tag), v_query) > 0
      )
    )
    and (
      cardinality(v_tags) = 0
      or not exists (
        select 1
        from unnest(v_tags) as req(tag)
        where not exists (
          select 1
          from public.route_tags rt
          where rt.route_id = r.id
            and lower(rt.tag) = req.tag
        )
      )
    )
    and (
      not v_hide_done
      or not exists (
        select 1
        from public.completed_routes cr
        where cr.route_id = r.id
          and cr.user_id = v_rider
      )
    )
  ),
  total_count as (
    select count(*)::bigint as total from filtered
  ),
  paged as (
    -- row_number() executes before LIMIT/OFFSET in PostgreSQL, so do NOT add v_offset here.
    select
      f.*,
      row_number() over (
        order by
          case when v_sort = 'distance' then f.distance_from_user_km end asc nulls last,
          case when v_sort = 'routeDistance' then f.distance::double precision end asc nulls last,
          case when v_sort = 'popularity' then (f.upvotes - f.downvotes) end desc nulls last,
          case when v_sort = 'newest' then f.created_at end desc nulls last,
          f.id asc
      )::integer as page_rank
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
      gr.global_rank,
      p.page_rank,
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
    left join global_ranks gr on gr.id = p.id
  ),
  items_agg as (
    select
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', e.id,
            'stage_number', e.global_rank,
            'page_rank', e.page_rank,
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
  ),
  pin_rows as (
    select
      f.id,
      f.title,
      st_y(f.start_point::geometry) as lat,
      st_x(f.start_point::geometry) as lng,
      coalesce(nullif(lower(trim(f.details->>'surface')), ''), 'unknown') as surface,
      f.distance::double precision as distance_km,
      (f.upvotes - f.downvotes) as score,
      f.distance_from_user_km,
      case
        when v_rider is not null then exists (
          select 1
          from public.completed_routes cr
          where cr.route_id = f.id
            and cr.user_id = v_rider
        )
        else false
      end as is_completed,
      case
        when v_rider is not null then exists (
          select 1
          from public.route_bookmarks rb
          where rb.route_id = f.id
            and rb.user_id = v_rider
        )
        else false
      end as is_bookmarked,
      row_number() over (
        order by
          case when v_sort = 'distance' then f.distance_from_user_km end asc nulls last,
          case when v_sort = 'routeDistance' then f.distance::double precision end asc nulls last,
          case when v_sort = 'popularity' then (f.upvotes - f.downvotes) end desc nulls last,
          case when v_sort = 'newest' then f.created_at end desc nulls last,
          f.id asc
      )::integer as pin_rank
    from filtered f
    where v_include_pins
    order by
      case when v_sort = 'distance' then f.distance_from_user_km end asc nulls last,
      case when v_sort = 'routeDistance' then f.distance::double precision end asc nulls last,
      case when v_sort = 'popularity' then (f.upvotes - f.downvotes) end desc nulls last,
      case when v_sort = 'newest' then f.created_at end desc nulls last,
      f.id asc
    limit v_max_pins
  ),
  pins_agg as (
    select
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', pr.id,
            'title', pr.title,
            'lat', pr.lat,
            'lng', pr.lng,
            'surface', pr.surface,
            'distance_km', pr.distance_km,
            'score', pr.score,
            'distance_from_user_km', pr.distance_from_user_km,
            'is_completed', pr.is_completed,
            'is_bookmarked', pr.is_bookmarked
          )
          order by pr.pin_rank asc
        ),
        '[]'::jsonb
      ) as pins,
      count(*)::integer as pin_count
    from pin_rows pr
  )
  select jsonb_build_object(
    'items', ia.items,
    'total', tc.total,
    'limit', v_limit,
    'offset', v_offset,
    'hasMore', (v_offset + jsonb_array_length(ia.items)) < tc.total,
    'pins', case when v_include_pins then pa.pins else '[]'::jsonb end,
    'pinsTruncated', case when v_include_pins then tc.total > v_max_pins else false end
  )
  into v_result
  from items_agg ia
  cross join total_count tc
  cross join pins_agg pa;

  return v_result;
end;
$$;

revoke execute on function public.explore_routes_in_bounds(
  text, text[], text, double precision, double precision, text, boolean,
  double precision, double precision, double precision, double precision,
  double precision, double precision, integer, integer, boolean, integer
) from public;

grant execute on function public.explore_routes_in_bounds(
  text, text[], text, double precision, double precision, text, boolean,
  double precision, double precision, double precision, double precision,
  double precision, double precision, integer, integer, boolean, integer
) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
