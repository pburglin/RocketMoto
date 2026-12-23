begin;
create table if not exists public.leaderboard_demo_riders (
  position smallint primary key check (position between 1 and 8),
  username text unique not null
);

alter table public.leaderboard_demo_riders enable row level security;

revoke all on table public.leaderboard_demo_riders from public, anon, authenticated;
grant select on table public.leaderboard_demo_riders to anon, authenticated;

drop policy if exists leaderboard_demo_riders_read on public.leaderboard_demo_riders;
create policy leaderboard_demo_riders_read
  on public.leaderboard_demo_riders
  for select
  to anon, authenticated
  using (true);

insert into public.leaderboard_demo_riders (position, username) values
  (1, 'ApexJuniper'),
  (2, 'MesaThrottle'),
  (3, 'CinderSwitch'),
  (4, 'CanyonPiston'),
  (5, 'TarmacFinch'),
  (6, 'SierraSpoke'),
  (7, 'GravelComet'),
  (8, 'DesertClutch')
on conflict (position) do update set username = excluded.username;

notify pgrst, 'reload schema';
commit;
