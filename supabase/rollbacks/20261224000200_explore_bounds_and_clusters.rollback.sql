-- Rollback for supabase/migrations/20261224000200_explore_bounds_and_clusters.sql.
-- Stored outside supabase/migrations/ so migration runners never execute it on apply.
-- Drops only the additive RPC, scoped anon route_tags policy, and indexes
-- stamped with this migration's ownership comment.
-- Preexisting indexes and legacy policies are preserved untouched.
-- Leaves public.explore_routes_page and all tables/data untouched.
begin;

drop function if exists public.explore_routes_in_bounds(
  text, text[], text, double precision, double precision, text, boolean,
  double precision, double precision, double precision, double precision,
  double precision, double precision, integer, integer, boolean, integer
);

do $$
declare
  v_owner constant text := 'owned_by:20261224000200_explore_bounds_and_clusters';
  v_pol_oid oid;
  v_idx text;
  v_indexes text[] := array[
    'route_ratings_user_route_idx',
    'route_bookmarks_user_route_idx',
    'completed_routes_user_route_idx',
    'route_tags_route_lower_tag_idx',
    'routes_score_id_idx',
    'routes_distance_id_idx',
    'routes_created_at_id_idx',
    'routes_start_point_gist_idx'
  ];
begin
  if pg_catalog.to_regclass('public.route_tags') is not null then
    select pol.oid into v_pol_oid
    from pg_catalog.pg_policy pol
    where pol.polrelid = pg_catalog.to_regclass('public.route_tags')
      and pol.polname = 'route_tags_anon_select_public_routes';
    if v_pol_oid is not null
       and pg_catalog.obj_description(v_pol_oid, 'pg_policy') = v_owner then
      drop policy if exists route_tags_anon_select_public_routes on public.route_tags;
    end if;
  end if;

  foreach v_idx in array v_indexes loop
    if to_regclass('public.' || v_idx) is not null
       and obj_description(to_regclass('public.' || v_idx), 'pg_class') = v_owner then
      execute format('drop index if exists public.%I', v_idx);
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
