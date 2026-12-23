-- Your real speed on each street in each part of the day, and your own shortcuts and blocked streets. Own rows only.
create table public.street_speeds (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  seg text not null check (length(seg) between 5 and 60),
  win smallint not null check (win between 0 and 2),
  metres real not null check (metres > 0),
  seconds real not null check (seconds > 0),
  passes real not null check (passes > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, seg, win)
);
create table public.street_overrides (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id text not null check (length(client_id) between 1 and 60),
  kind text not null check (kind in ('link', 'block')),
  a_lat double precision not null, a_lon double precision not null,
  b_lat double precision, b_lon double precision,
  seg text, name text check (length(name) <= 120),
  expires_at timestamptz, deleted_at timestamptz,
  changed_at timestamptz not null default now(),
  primary key (user_id, client_id),
  check (kind <> 'link' or (b_lat is not null and b_lon is not null))
);
alter table public.street_speeds enable row level security;
alter table public.street_overrides enable row level security;
create policy "own speeds read" on public.street_speeds for select to authenticated using ((select auth.uid()) = user_id);
create policy "own speeds insert" on public.street_speeds for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own speeds update" on public.street_speeds for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own speeds delete" on public.street_speeds for delete to authenticated using ((select auth.uid()) = user_id);
create policy "own overrides read" on public.street_overrides for select to authenticated using ((select auth.uid()) = user_id);
create policy "own overrides insert" on public.street_overrides for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own overrides update" on public.street_overrides for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own overrides delete" on public.street_overrides for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.street_speeds, public.street_overrides from anon, authenticated;
grant select, insert, update, delete on public.street_speeds, public.street_overrides to authenticated;
