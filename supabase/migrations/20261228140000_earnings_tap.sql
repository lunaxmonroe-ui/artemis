-- The end-of-shift tap: the offer function reads Uber's "Earnings activity" screen and fills in the jobs she took. Only adds two empty columns; every row stays.
alter table public.offer_log add column uber_at timestamptz, add column real_miles numeric;
comment on column public.offer_log.uber_at is 'When Uber says the job started, from its earnings list. Set only by the end-of-shift tap, so the same job is never filled in twice';
comment on column public.offer_log.real_miles is 'Miles Uber counted for the job, from its earnings list. miles is what the offer said';
grant update (taken, taken_at, delivered_at, real_min, uber_at, real_miles) on public.offer_log to service_role;
