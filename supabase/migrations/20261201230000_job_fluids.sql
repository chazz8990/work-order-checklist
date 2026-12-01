-- Fluid name and amount for a job. No prices, article numbers, or customer details.
-- Safe to run more than once.

alter table public.ticket_jobs
  add column if not exists fluids jsonb;

comment on column public.ticket_jobs.fluids is
  'Fluid name, quantity, and unit for this job. Null when the job has no fluids.';
