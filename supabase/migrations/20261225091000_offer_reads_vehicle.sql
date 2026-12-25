-- The offer function keeps each vehicle's waits apart, so it has to be able to read which vehicle a job was on.
grant select (vehicle) on public.jobs to service_role;
