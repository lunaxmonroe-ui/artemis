-- The table for saved doors, as applied on 22 Dec 2026.
create table public.saved_doors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null,                 -- the door's own id on the phone
  label text,                              -- the title it was saved under
  name text,                               -- restaurant, shop or building name, when it has one
  address text,
  num text,
  street text,
  postcode text,
  match_key text,                          -- postcode|number
  match_address text,                      -- the address in lower case, no spaces
  is_pickup boolean not null default false,
  lat double precision not null,           -- the door itself
  lon double precision not null,
  pin_lat double precision,                -- where the address pin was
  pin_lon double precision,
  access_notes text,                       -- "how do you get in?": gate, buzzer, stairs
  note text,                               -- the note saved on the address
  verified boolean not null default true,  -- false: learned from where the phone was, not saved by hand
  approach_side text check (approach_side in ('left', 'right')),
  preferred_approach_bearing smallint check (preferred_approach_bearing between 0 and 359),
  changed_at timestamptz not null default now(), -- when it was last changed on a phone: the newest wins
  created_at timestamptz not null default now(),
  unique (user_id, client_id),
  constraint saved_doors_position check (lat between 51.28 and 51.70 and lon between -0.52 and 0.34), -- Greater London; also refuses 0,0 and swapped values
  constraint saved_doors_approach check ((approach_side is null) = (preferred_approach_bearing is null)) -- the side only means something with the direction you arrive from
);
comment on column public.saved_doors.approach_side is 'Which side of you the door is on when you arrive heading preferred_approach_bearing. Left unless a one-way street rules that out.';
comment on column public.saved_doors.preferred_approach_bearing is 'Direction of travel to arrive in, degrees clockwise from north.';
alter table public.saved_doors enable row level security;
revoke all on public.saved_doors from anon, authenticated;
grant select, insert, update, delete on public.saved_doors to authenticated;
create policy "own doors read" on public.saved_doors for select to authenticated using ((select auth.uid()) = user_id);
create policy "own doors insert" on public.saved_doors for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own doors update" on public.saved_doors for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own doors delete" on public.saved_doors for delete to authenticated using ((select auth.uid()) = user_id);
