-- When she wants to finish, and where home is, so the last offers of a shift can be judged by the ride home too. Sent by the phone when a shift with a finish time starts, emptied when it ends.
alter table public.offer_setup add column shift jsonb;
comment on column public.offer_setup.shift is 'While a shift with a finish time is on: {end, win, vehicle, home:{lat,lon}}. Empty the rest of the time';
