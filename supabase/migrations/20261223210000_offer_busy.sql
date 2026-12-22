-- Where her current job ends, so a mid-trip offer is timed from there. New optional column only: {lat, lon, at}. Sent by the phone, cleared when the job is done.
alter table public.offer_setup add column busy jsonb;
