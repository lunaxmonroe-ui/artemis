-- Two optional fields on each saved door. New columns only, empty by default: existing rows and columns are not changed.
alter table public.saved_doors
  add column gate_code text default null,  -- "#1234" or "Buzzer 42"
  add column lock_risk text default null constraint saved_doors_lock_risk check (lock_risk in ('safe', 'lock', 'high_risk'));
comment on column public.saved_doors.lock_risk is 'Leaving the bike: safe, lock (lock it) or high_risk (thefts, lock it well). Empty means not said.';
