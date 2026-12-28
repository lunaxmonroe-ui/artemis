-- When Apple Maps opens just after an offer, an iPhone automation tells the offer function, which notes the time on the newest offer: "probably taken".
-- Only a note for a trial: taken stays as it is until Uber's earnings list says so. Adds one empty column; no row is changed.
alter table public.offer_log add column if not exists maps_at timestamptz;
comment on column public.offer_log.maps_at is 'Apple Maps was opened within 10 minutes of this offer: probably taken, not proven';
grant update (maps_at) on public.offer_log to service_role;
