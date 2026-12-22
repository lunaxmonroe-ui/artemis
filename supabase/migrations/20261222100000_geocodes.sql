-- Looked-up address positions, so the same address isn't sent to a geocoder again.
-- New table only: nothing in jobs, ride_reports or lime_sightings is touched.
create table public.geocodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null check (source in ('google', 'online')),
  key text not null,                       -- number|street|postcode, lower case, no spaces
  lat double precision not null,
  lon double precision not null,
  postcode text,
  "like" text,                             -- the house number actually found, when only a neighbour (31 for 31C) is known
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (user_id, source, key),
  constraint geocodes_position check (lat between 51.28 and 51.70 and lon between -0.52 and 0.34), -- Greater London; also refuses 0,0 and swapped values
  constraint geocodes_google_30_days check (source <> 'google' or expires_at <= fetched_at + interval '30 days') -- the longest Google's terms allow
);
alter table public.geocodes enable row level security;
revoke all on public.geocodes from anon, authenticated;
grant select, insert, update, delete on public.geocodes to authenticated;
create policy "own geocodes read" on public.geocodes for select to authenticated using ((select auth.uid()) = user_id);
create policy "own geocodes insert" on public.geocodes for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own geocodes update" on public.geocodes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own geocodes delete" on public.geocodes for delete to authenticated using ((select auth.uid()) = user_id);
