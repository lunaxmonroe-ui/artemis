-- The offer Shortcut: recent answers, and the one key it uses. New tables only: nothing existing is changed.
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  ok boolean,                    -- true: accept, false: skip, empty: couldn't tell
  answer jsonb not null,         -- what was said, and the pickup and drop-off
  card text,                     -- the text read from the screenshot
  took_ms integer,
  used_at timestamptz            -- when Artemis loaded it
);
comment on table public.offers is 'Written only by the offer function, which also deletes anything over a day old.';
create index offers_user_time on public.offers (user_id, created_at desc);
alter table public.offers enable row level security;
revoke all on public.offers from anon, authenticated;
grant select, delete on public.offers to authenticated;
grant update (used_at) on public.offers to authenticated;
create policy "own offers read" on public.offers for select to authenticated using ((select auth.uid()) = user_id);
create policy "own offers mark" on public.offers for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own offers delete" on public.offers for delete to authenticated using ((select auth.uid()) = user_id);

create table public.offer_setup (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'), -- SHA-256 of the Shortcut's key. The key itself is only on her phone
  speed_ms real check (speed_ms between 2 and 10),                   -- riding speed learned on the phone, m/s
  waits jsonb not null default '{}'::jsonb,                          -- usual wait at each restaurant, seconds
  rules jsonb not null default '{}'::jsonb,                          -- only what differs from next/offer.js
  updated_at timestamptz not null default now()
);
alter table public.offer_setup enable row level security;
revoke all on public.offer_setup from anon, authenticated;
grant select, insert, update, delete on public.offer_setup to authenticated;
create policy "own setup" on public.offer_setup for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
