-- Scans are kept (Luna's request, 24 Dec 2026): the whole text for 30 days, then without the customer's address.
-- Nothing is deleted any more. The offer function calls this on every scan, in place of deleting day-old rows.
create function public.offers_tidy(who uuid) returns void language sql security definer set search_path = '' as $$
  update public.offers o set card = null, answer = jsonb_build_object('old', true)
      || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(o.answer) e where e.key in -- only these: anything new stays out until it's added here
        ('ok', 'code', 'why', 'pay', 'min', 'mi', 'uber_min', 'orders', 'extra', 'same', 'after', 'zone', 'ride', 'per_10', 'per_hour', 'timed_by', 'climb', 'town', 'log')), '{}'::jsonb)
      || case when jsonb_typeof(o.answer -> 'drop') = 'object' and jsonb_typeof(o.answer -> 'pickup') = 'object' -- no drop-off read: a line of its address could be among the pickups
        then jsonb_build_object('pickup', jsonb_build_object('name', o.answer -> 'pickup' -> 'name', 'all', o.answer -> 'pickup' -> 'all')) else '{}'::jsonb end
  where o.user_id = who and o.created_at < now() - interval '30 days' and not (o.answer ? 'old')
$$;
revoke all on function public.offers_tidy(uuid) from public, anon, authenticated;
grant execute on function public.offers_tidy(uuid) to service_role;
comment on table public.offers is 'Written only by the offer function. The whole scan for 30 days, then offers_tidy takes the customer''s address out and the rest stays.';
