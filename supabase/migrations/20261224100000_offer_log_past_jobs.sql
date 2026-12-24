-- For the past jobs copied from the Uber data download (source 'uber', code 'uber': one row a job, so a double is one row). Pay has the peak bonus in it; tips are apart, as they're luck.
alter table public.offer_log add column wait_min numeric, add column from_town text, add column tip numeric, add column sure boolean;
comment on column public.offer_log.wait_min is 'Minutes online with no job before this one';
comment on column public.offer_log.from_town is 'Part of town they were in when they accepted';
comment on column public.offer_log.sure is 'false: the pay could not be matched to the job for certain, so it is not used for averages';
