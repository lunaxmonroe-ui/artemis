-- The warm-up calls came from the database in Dublin and warmed copies there; her phone's offers are answered in London. Same job, now aimed at London.
select cron.schedule('offer_warm', '30 seconds', $$
  select net.http_get('https://sztyavvfpilmhemvbdhk.supabase.co/functions/v1/offer?warm=1', headers := '{"x-region":"eu-west-2"}'::jsonb, timeout_milliseconds := 15000)
  where exists (select 1 from public.offers where created_at > now() - interval '40 minutes')
$$);
