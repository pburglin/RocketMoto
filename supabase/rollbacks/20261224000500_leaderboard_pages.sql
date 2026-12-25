-- Rollback for RM-102 / RM-303 bounded, paginated leaderboard RPCs.

REVOKE ALL ON FUNCTION public.leaderboard_routes_page(integer, integer, text) FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.leaderboard_contributors_page(integer, integer) FROM anon, authenticated;

DROP FUNCTION IF EXISTS public.leaderboard_routes_page(integer, integer, text);
DROP FUNCTION IF EXISTS public.leaderboard_contributors_page(integer, integer);
