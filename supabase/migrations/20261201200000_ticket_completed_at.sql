-- When the ticket was marked complete. Null means it is still open.
-- Pay weeks use this instant in America/Chicago, and the ticket's full hours.
-- Safe to run more than once. Existing tickets stay open.

alter table public.tickets
  add column if not exists completed_at timestamptz;

comment on column public.tickets.completed_at is
  'UTC time the ticket was marked complete. Null while open. Week totals use America/Chicago.';
