-- Run with psql -X -qAt -v ON_ERROR_STOP=1 against two isolated, quiescent copies.
-- Compare outputs locally before migrations. Never publish the fingerprints.
\set ON_ERROR_STOP on
begin transaction isolation level repeatable read read only;
set local timezone = 'UTC';
set local datestyle = 'ISO, YMD';
set local search_path = pg_catalog, public, extensions;
set local row_security = off;

-- A sorted multiset of row checksums preserves duplicates without depending on
-- physical order. This checks accidental differences, not archive authenticity.
select format(
  'select %L, count(*), md5(coalesce(string_agg(h, %L order by h collate "C"), %L))
   from (select md5(to_jsonb(t)::text) as h from only %I.%I t) rows_to_compare;',
  schemaname || '.' || tablename, '', '', schemaname, tablename
)
from pg_tables
where schemaname in ('public', 'auth', 'storage')
order by schemaname collate "C", tablename collate "C"
\gexec

select 'policies', count(*), md5(string_agg(to_jsonb(p)::text, ''
  order by schemaname collate "C", tablename collate "C", policyname collate "C"))
from pg_policies p where schemaname in ('public','auth','storage');

select 'table security', count(*), md5(string_agg(
  jsonb_build_array(n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity)::text,
  '' order by n.nspname collate "C", c.relname collate "C"))
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('public','auth','storage') and c.relkind in ('r','p');

select 'public routines', count(*), md5(string_agg(definition, '' order by definition collate "C"))
from (select pg_get_functiondef(oid) as definition from pg_proc
      where pronamespace = 'public'::regnamespace and prokind in ('f','p')) routines;
commit;
