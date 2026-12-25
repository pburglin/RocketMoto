-- RM-102 / RM-303: Bounded, paginated leaderboard RPCs (SECURITY INVOKER, RLS enforced).
-- Returns only public route summaries and aggregate contributor counts.
-- Never exposes private user fields (location, email, preferences, bio, bike, or home base).

CREATE OR REPLACE FUNCTION public.leaderboard_routes_page(
  p_limit integer DEFAULT 10,
  p_offset integer DEFAULT 0,
  p_contributor_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_contributor_id text := NULLIF(btrim(COALESCE(p_contributor_id, '')), '');
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
  v_contributor jsonb := NULL;
BEGIN
  IF v_contributor_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', u.id::text,
      'username', u.username,
      'created_at', u.created_at
    )
    INTO v_contributor
    FROM public.users u
    WHERE u.id::text = v_contributor_id
    LIMIT 1;
  END IF;

  SELECT COUNT(*)
  INTO v_total
  FROM public.routes r
  WHERE v_contributor_id IS NULL OR r.created_by::text = v_contributor_id;

  WITH completion_counts AS (
    SELECT c.route_id, COUNT(*)::bigint AS completion_count
    FROM public.completed_routes c
    GROUP BY c.route_id
  ),
  ranked AS (
    SELECT
      r.id::text AS id,
      r.title,
      COALESCE(s.details->>'region', '') AS region,
      COALESCE(r.distance, 0)::double precision AS distance_km,
      COALESCE(r.upvotes, 0)::integer AS upvotes,
      COALESCE(r.downvotes, 0)::integer AS downvotes,
      (COALESCE(r.upvotes, 0) - COALESCE(r.downvotes, 0))::integer AS score,
      COALESCE(cc.completion_count, 0)::bigint AS completion_count
    FROM public.routes r
    LEFT JOIN public.route_stages s ON s.route_id = r.id
    LEFT JOIN completion_counts cc ON cc.route_id = r.id
    WHERE v_contributor_id IS NULL OR r.created_by::text = v_contributor_id
    ORDER BY
      (COALESCE(r.upvotes, 0) - COALESCE(r.downvotes, 0)) DESC,
      COALESCE(r.upvotes, 0) DESC,
      lower(COALESCE(r.title, '')) ASC,
      r.id::text ASC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(ranked)), '[]'::jsonb)
  INTO v_items
  FROM ranked;

  RETURN jsonb_build_object(
    'items', v_items,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'hasMore', (v_offset + jsonb_array_length(v_items)) < v_total,
    'contributor', v_contributor
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.leaderboard_contributors_page(
  p_limit integer DEFAULT 10,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_total bigint := 0;
  v_active_count bigint := 0;
  v_real_completions bigint := 0;
  v_items jsonb := '[]'::jsonb;
BEGIN
  WITH route_counts AS (
    SELECT r.created_by, COUNT(*)::bigint AS routes_created
    FROM public.routes r
    GROUP BY r.created_by
  ),
  completion_counts AS (
    SELECT c.user_id, COUNT(*)::bigint AS completions
    FROM public.completed_routes c
    GROUP BY c.user_id
  ),
  note_counts AS (
    SELECT cm.user_id, COUNT(*)::bigint AS notes
    FROM public.route_comments cm
    GROUP BY cm.user_id
  ),
  scored AS (
    SELECT
      u.id::text AS id,
      u.username,
      u.created_at,
      COALESCE(rc.routes_created, 0)::bigint AS routes_created,
      COALESCE(cc.completions, 0)::bigint AS completions,
      COALESCE(nc.notes, 0)::bigint AS notes
    FROM public.users u
    LEFT JOIN route_counts rc ON rc.created_by = u.id
    LEFT JOIN completion_counts cc ON cc.user_id = u.id
    LEFT JOIN note_counts nc ON nc.user_id = u.id
  )
  SELECT
    COUNT(*)::bigint,
    COUNT(*) FILTER (WHERE routes_created + completions + notes > 0)::bigint,
    COALESCE(SUM(completions), 0)::bigint
  INTO v_total, v_active_count, v_real_completions
  FROM scored;

  WITH route_counts AS (
    SELECT r.created_by, COUNT(*)::bigint AS routes_created
    FROM public.routes r
    GROUP BY r.created_by
  ),
  completion_counts AS (
    SELECT c.user_id, COUNT(*)::bigint AS completions
    FROM public.completed_routes c
    GROUP BY c.user_id
  ),
  note_counts AS (
    SELECT cm.user_id, COUNT(*)::bigint AS notes
    FROM public.route_comments cm
    GROUP BY cm.user_id
  ),
  paged AS (
    SELECT
      u.id::text AS id,
      u.username,
      u.created_at,
      COALESCE(rc.routes_created, 0)::bigint AS routes_created,
      COALESCE(cc.completions, 0)::bigint AS completions,
      COALESCE(nc.notes, 0)::bigint AS notes
    FROM public.users u
    LEFT JOIN route_counts rc ON rc.created_by = u.id
    LEFT JOIN completion_counts cc ON cc.user_id = u.id
    LEFT JOIN note_counts nc ON nc.user_id = u.id
    ORDER BY
      COALESCE(rc.routes_created, 0) DESC,
      COALESCE(cc.completions, 0) DESC,
      COALESCE(nc.notes, 0) DESC,
      lower(COALESCE(u.username, '')) ASC,
      u.id::text ASC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(paged)), '[]'::jsonb)
  INTO v_items
  FROM paged;

  RETURN jsonb_build_object(
    'items', v_items,
    'total', v_total,
    'activeContributorCount', v_active_count,
    'realCompletionCount', v_real_completions,
    'limit', v_limit,
    'offset', v_offset,
    'hasMore', (v_offset + jsonb_array_length(v_items)) < v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.leaderboard_routes_page(integer, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.leaderboard_routes_page(integer, integer, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.leaderboard_contributors_page(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.leaderboard_contributors_page(integer, integer) TO anon, authenticated;
