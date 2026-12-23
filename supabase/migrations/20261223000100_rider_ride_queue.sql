begin;

create table if not exists public.rider_ride_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  items jsonb not null default '[]'::jsonb check (pg_catalog.jsonb_typeof(items) = 'array'),
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.rider_ride_queue enable row level security;

revoke all on table public.rider_ride_queue from public, anon, authenticated;
grant select, insert, update on table public.rider_ride_queue to authenticated;

drop policy if exists rider_ride_queue_select_own on public.rider_ride_queue;
create policy rider_ride_queue_select_own
  on public.rider_ride_queue
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists rider_ride_queue_insert_own on public.rider_ride_queue;
create policy rider_ride_queue_insert_own
  on public.rider_ride_queue
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists rider_ride_queue_update_own on public.rider_ride_queue;
create policy rider_ride_queue_update_own
  on public.rider_ride_queue
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

notify pgrst, 'reload schema';

commit;
