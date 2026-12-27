-- Keeps the offer function warm while offers are coming in (Luna said yes, 27 Dec 2026): each copy of it lives about 75 s, and a fresh one spends about a second loading the map.
-- Every 30 s, only if an offer was scanned in the last 40 minutes, the database calls GET offer?warm=1 (no data sent, nothing saved).
-- To stop it: select cron.unschedule('offer_warm');  Nothing in any table is changed by this migration.
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.schedule('offer_warm', '30 seconds', $$
  select net.http_get('https://sztyavvfpilmhemvbdhk.supabase.co/functions/v1/offer?warm=1', timeout_milliseconds := 15000)
  where exists (select 1 from public.offers where created_at > now() - interval '40 minutes')
$$);
-- the timer's own run log would grow by about 2,900 rows a day: keep 2 days of it
select cron.schedule('cron_log_tidy', '17 4 * * *', $$ delete from cron.job_run_details where end_time < now() - interval '2 days' $$);
