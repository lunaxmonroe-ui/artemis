-- Door photos: a private store, and which place each photo or lined-up street view belongs to. New things only: saved_doors is not touched.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('door-photos', 'door-photos', false, 2097152, array['image/jpeg']);
-- everyone's files sit in a folder named after their own account, and only that account can open or change them
create policy "own door photos read" on storage.objects for select to authenticated using (bucket_id = 'door-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own door photos add" on storage.objects for insert to authenticated with check (bucket_id = 'door-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own door photos delete" on storage.objects for delete to authenticated using (bucket_id = 'door-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create table public.door_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null,        -- the picture's own id on the phone
  match_address text not null,    -- the place's title in lower case, no spaces
  match_key text,                 -- postcode|number
  label text,
  is_pickup boolean not null default false,
  lat double precision not null,
  lon double precision not null,
  photo_path text,                -- file in the door-photos store; empty: only a lined-up street view
  view jsonb,                     -- where the street view stands and faces: {lat, lon, h, f}
  changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, client_id),
  constraint door_photos_position check (lat between 51.28 and 51.70 and lon between -0.52 and 0.34),
  constraint door_photos_own_folder check (photo_path is null or photo_path like user_id::text || '/%')
);
alter table public.door_photos enable row level security;
revoke all on public.door_photos from anon, authenticated;
grant select, insert, update, delete on public.door_photos to authenticated;
grant select on public.door_photos to service_role;
create policy "own photos read" on public.door_photos for select to authenticated using ((select auth.uid()) = user_id);
create policy "own photos insert" on public.door_photos for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own photos update" on public.door_photos for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own photos delete" on public.door_photos for delete to authenticated using ((select auth.uid()) = user_id);

-- her Google key, for the green screen only. Sent by the phone once it has checked the key is locked to the Artemis address
alter table public.offer_setup add column gkey text check (gkey ~ '^AIza[A-Za-z0-9_-]{20,80}$');
