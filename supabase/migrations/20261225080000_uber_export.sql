-- From the Uber data download (11 Nov to 20 Dec 2026): when they were online, and every offer Uber sent, with what became of it.
-- Only times, the rider's own position and the outcome. No names, no customer addresses, no phone or device details. The rows themselves are never in this repository.
create table public.uber_sessions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  state text not null check (state in ('open', 'enroute', 'ontrip', 'offline')),   -- open: online and waiting. enroute: to a pickup. ontrip: to a door
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at >= start_at),
  primary key (user_id, start_at, state)
);
create table public.uber_offers (
  id bigint generated always as identity primary key,                              -- two offers can come in the same second
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null,
  lat double precision, lon double precision,                                      -- the rider's own position
  outcome text check (outcome in ('accepted', 'declined', 'expired')),             -- empty: Uber's file doesn't say
  state text check (state in ('open', 'enroute', 'ontrip', 'offline'))             -- what they were doing when it came
);
create index uber_offers_user_at on public.uber_offers (user_id, at);
alter table public.uber_sessions enable row level security;
alter table public.uber_offers enable row level security;
revoke all on public.uber_sessions, public.uber_offers from anon, authenticated, service_role;
grant select on public.uber_sessions, public.uber_offers to authenticated, service_role;
create policy "own uber sessions read" on public.uber_sessions for select to authenticated using ((select auth.uid()) = user_id);
create policy "own uber offers read" on public.uber_offers for select to authenticated using ((select auth.uid()) = user_id);
