-- What the offer function may touch: it can read doors, a few drop-log columns and its setup, and write only to offers.
grant select on public.offer_setup, public.saved_doors to service_role;
grant select (user_id, created_at, restaurant, wait_min, pickup_door_lat, pickup_door_lon) on public.jobs to service_role;
grant select, insert, delete on public.offers to service_role;
