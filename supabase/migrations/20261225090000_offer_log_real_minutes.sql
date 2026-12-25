-- The real minutes Artemis expected for each offer, kept next to what the job really took (real_min). Every row stays; old ones just have no prediction.
alter table public.offer_log add column pred_min numeric, add column pred jsonb, add column vehicle text not null default 'bicycle' check (vehicle ~ '^[a-z]{1,20}$');
comment on column public.offer_log.pred_min is 'Real minutes Artemis expected when the offer came, from accepting to the door. real_min is what it took';
comment on column public.offer_log.pred is 'Its parts in minutes: to, wait, ride, door, k (how much longer jobs really take), rough';
