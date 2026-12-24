-- Which vehicle each job and shortcut belongs to. Everything saved before this is Bicycle's.
-- A moped's trace goes in its own column: the main app learns bicycle routes from every jobs.trace it finds.
alter table public.jobs add column vehicle text not null default 'bicycle' check (vehicle ~ '^[a-z]{1,20}$');
alter table public.jobs add column motor_trace jsonb;
alter table public.street_overrides add column vehicle text not null default 'bicycle' check (vehicle ~ '^[a-z]{1,20}$');
alter table public.street_speeds add column vehicle text not null default 'bicycle' check (vehicle = 'bicycle');
-- Speeds on each street for anything with a motor. Own rows only.
create table public.vehicle_speeds (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  vehicle text not null check (vehicle ~ '^[a-z]{1,20}$' and vehicle <> 'bicycle'),
  seg text not null check (length(seg) between 5 and 60),
  win smallint not null check (win between 0 and 2),
  metres real not null check (metres > 0),
  seconds real not null check (seconds > 0),
  passes real not null check (passes > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, vehicle, seg, win)
);
alter table public.vehicle_speeds enable row level security;
create policy "own vehicle speeds read" on public.vehicle_speeds for select to authenticated using ((select auth.uid()) = user_id);
create policy "own vehicle speeds insert" on public.vehicle_speeds for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own vehicle speeds update" on public.vehicle_speeds for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own vehicle speeds delete" on public.vehicle_speeds for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.vehicle_speeds from anon, authenticated;
grant select, insert, update, delete on public.vehicle_speeds to authenticated;
