-- What each offer paid and how the job really went, kept for good so Artemis can learn which places and times pay.
-- No customer names, no addresses, no card text: only the restaurant, the part of town and the first half of the postcode.
create table public.offer_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  sig text not null check (length(sig) <= 200),   -- the same card scanned again in the same week is the same row
  at timestamptz not null default now(),
  code text not null,                             -- ok, call, rate, zone, hill, min; or why it couldn't be read: pay, time, none
  pay numeric, uber_min numeric, miles numeric, orders smallint, extra boolean,
  pickup text, pickup_town text, drop_town text, drop_out text, zone text,
  ride_min numeric, est_min numeric, climb smallint,
  taken boolean,                                  -- true once it's loaded as a job. Empty: not seen taken, which can be declined, missed or only a test
  taken_at timestamptz, arrived_at timestamptz, picked_up_at timestamptz, delivered_at timestamptz, real_min numeric,
  source text not null default 'scan',            -- scan, copied (from the offers table, 24 Dec 2026) or test (an old screenshot, so its time means nothing)
  primary key (user_id, sig)
);
create index offer_log_user_at on public.offer_log (user_id, at desc);
alter table public.offer_log enable row level security;
revoke all on public.offer_log from anon, authenticated, service_role;
grant select, delete on public.offer_log to authenticated;
grant update (taken, taken_at, arrived_at, picked_up_at, delivered_at, real_min) on public.offer_log to authenticated;
grant select, insert on public.offer_log to service_role;
create policy "own log read" on public.offer_log for select to authenticated using ((select auth.uid()) = user_id);
create policy "own log mark" on public.offer_log for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own log delete" on public.offer_log for delete to authenticated using ((select auth.uid()) = user_id);
