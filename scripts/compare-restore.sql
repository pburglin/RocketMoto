-- Run with psql -X -qAt -v ON_ERROR_STOP=1 against two isolated, quiescent copies.
-- Compare outputs locally before migrations. Never publish the fingerprints.
\set ON_ERROR_STOP on
begin transaction isolation level repeatable read read only;
set local timezone = 'UTC';
set local datestyle = 'ISO, YMD';
set local search_path = pg_catalog, public, extensions;
set local row_security = off;

-- Fail before any output, even if the restored catalogs have no matching objects.
do $roles$
begin
  if to_regrole('anon') is null or to_regrole('authenticated') is null then
    raise exception 'Restore comparison requires both anon and authenticated roles';
  end if;
end;
$roles$;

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
-- Ask PostgreSQL for effective privileges (including inherited and PUBLIC grants).
-- OIDs are local lookup keys only. Use a fixed search path for routine signatures.
set local search_path = pg_catalog;
with
roles(role_name) as (values ('anon'::name), ('authenticated'::name)),
categories(category) as (
  values ('tables/views'), ('columns'), ('schemas'), ('routines'), ('sequences'),
         ('extension tables/views'), ('extension columns')
),
relations as (
  -- Extension installation can recreate metadata views with different ACLs.
  -- Report that drift separately without suppressing it.
  select oid, relname, relkind,
         case when exists (
           select 1 from pg_depend d where d.classid = 'pg_class'::regclass
             and d.objid = c.oid and d.deptype = 'e'
         ) then 'extension ' else '' end as scope
  from pg_class c
  where relnamespace = 'public'::regnamespace and relkind in ('r','p','v','m','f')
),
-- Each privilege and its grant option are checked separately. A comma-separated
-- list passed to has_*_privilege would succeed if any one privilege were held.
checks(category, object_key, privilege, allowed, grantable) as (
  select t.scope || 'tables/views', jsonb_build_array(r.role_name, t.relkind, t.relname), p,
         has_table_privilege(r.role_name, t.oid, p),
         has_table_privilege(r.role_name, t.oid, p || ' WITH GRANT OPTION')
  from roles r cross join relations t
  cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
    || case when current_setting('server_version_num')::integer >= 170000
            then array['MAINTAIN'] else array[]::text[] end) as rights(p)

  union all
  select t.scope || 'columns', jsonb_build_array(r.role_name, t.relname, a.attname), p,
         has_column_privilege(r.role_name, t.oid, a.attnum, p),
         has_column_privilege(r.role_name, t.oid, a.attnum, p || ' WITH GRANT OPTION')
  from relations t join pg_attribute a on a.attrelid = t.oid
  cross join roles r cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) as rights(p)
  where a.attnum > 0 and not a.attisdropped

  union all
  select 'schemas', jsonb_build_array(r.role_name, n.nspname), p,
         has_schema_privilege(r.role_name, n.oid, p),
         has_schema_privilege(r.role_name, n.oid, p || ' WITH GRANT OPTION')
  from pg_namespace n cross join roles r cross join unnest(array['CREATE','USAGE']) as rights(p)
  where n.nspname in ('public','auth','storage','extensions')

  union all
  select 'routines', jsonb_build_array(r.role_name, f.prokind, f.proname,
           pg_get_function_identity_arguments(f.oid)), 'EXECUTE',
         has_function_privilege(r.role_name, f.oid, 'EXECUTE'),
         has_function_privilege(r.role_name, f.oid, 'EXECUTE WITH GRANT OPTION')
  from pg_proc f cross join roles r
  where f.pronamespace = 'public'::regnamespace

  union all
  select 'sequences', jsonb_build_array(r.role_name, s.relname), p,
         has_sequence_privilege(r.role_name, s.oid, p),
         has_sequence_privilege(r.role_name, s.oid, p || ' WITH GRANT OPTION')
  from pg_class s cross join roles r cross join unnest(array['SELECT','UPDATE','USAGE']) as rights(p)
  where s.relnamespace = 'public'::regnamespace and s.relkind = 'S'
),
entries as (
  select category, jsonb_build_array(object_key, privilege, allowed, grantable)::text as entry
  from checks
)
select 'effective privileges ' || category, count(entry),
       md5(coalesce(string_agg(entry, '' order by entry collate "C"), ''))
from categories left join entries using (category)
group by category
order by category collate "C";
commit;
