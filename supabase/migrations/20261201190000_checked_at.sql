-- When a job was checked. Null means it is not checked.
-- Pay weeks use this instant in America/Chicago, not the ticket date.
-- Safe to run more than once.

alter table public.ticket_jobs
  add column if not exists checked_at timestamptz;

update public.ticket_jobs
set checked_at = now()
where checked = true
  and checked_at is null;

comment on column public.ticket_jobs.checked_at is
  'UTC time the job was checked. Null when unchecked. Week totals use America/Chicago.';
