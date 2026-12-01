-- Waiting for pickup, and RTI (paid in the week RTI was marked).
-- Safe to run more than once.

alter table public.tickets
  add column if not exists paused_at timestamptz;

alter table public.tickets
  add column if not exists rti_at timestamptz;

comment on column public.tickets.paused_at is
  'UTC time the ticket was paused for pickup. Null when not waiting. Not used for pay weeks.';

comment on column public.tickets.rti_at is
  'UTC time RTI was marked. Pay weeks use America/Chicago. Wins over completed_at.';
