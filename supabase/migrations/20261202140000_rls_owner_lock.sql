-- Re-lock every public table to its owner, and keep invite_status a status word only.
-- Safe to run more than once. Apply this in the Supabase SQL editor.

alter table public.tickets enable row level security;
alter table public.tickets force row level security;
alter table public.ticket_jobs enable row level security;
alter table public.ticket_jobs force row level security;
alter table public.invites enable row level security;
alter table public.invites force row level security;
alter table public.job_name_rules enable row level security;
alter table public.job_name_rules force row level security;

drop policy if exists tickets_select on public.tickets;
drop policy if exists tickets_insert on public.tickets;
drop policy if exists tickets_update on public.tickets;
drop policy if exists tickets_delete on public.tickets;
drop policy if exists ticket_jobs_select on public.ticket_jobs;
drop policy if exists ticket_jobs_insert on public.ticket_jobs;
drop policy if exists ticket_jobs_update on public.ticket_jobs;
drop policy if exists ticket_jobs_delete on public.ticket_jobs;
drop policy if exists invites_select on public.invites;
drop policy if exists invites_insert on public.invites;
drop policy if exists invites_update on public.invites;
drop policy if exists invites_delete on public.invites;
drop policy if exists job_name_rules_select on public.job_name_rules;
drop policy if exists job_name_rules_insert on public.job_name_rules;
drop policy if exists job_name_rules_update on public.job_name_rules;
drop policy if exists job_name_rules_delete on public.job_name_rules;

create policy tickets_select on public.tickets
  for select to authenticated
  using (user_id = auth.uid());
create policy tickets_insert on public.tickets
  for insert to authenticated
  with check (user_id = auth.uid());
create policy tickets_update on public.tickets
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy tickets_delete on public.tickets
  for delete to authenticated
  using (user_id = auth.uid());

create policy ticket_jobs_select on public.ticket_jobs
  for select to authenticated
  using (user_id = auth.uid());
create policy ticket_jobs_insert on public.ticket_jobs
  for insert to authenticated
  with check (user_id = auth.uid());
create policy ticket_jobs_update on public.ticket_jobs
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy ticket_jobs_delete on public.ticket_jobs
  for delete to authenticated
  using (user_id = auth.uid());

create policy invites_select on public.invites
  for select to authenticated
  using (created_by = auth.uid());
create policy invites_insert on public.invites
  for insert to authenticated
  with check (created_by = auth.uid());
-- No client update. private.consume_invite() is the only writer of used_by.
create policy invites_delete on public.invites
  for delete to authenticated
  using (created_by = auth.uid());

create policy job_name_rules_select on public.job_name_rules
  for select to authenticated
  using (user_id = auth.uid());
create policy job_name_rules_insert on public.job_name_rules
  for insert to authenticated
  with check (user_id = auth.uid());
create policy job_name_rules_update on public.job_name_rules
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy job_name_rules_delete on public.job_name_rules
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.tickets from public, anon;
revoke all on table public.ticket_jobs from public, anon;
revoke all on table public.invites from public, anon;
revoke all on table public.job_name_rules from public, anon;
revoke update on table public.invites from authenticated;

grant select, insert, update, delete on table public.tickets to authenticated;
grant select, insert, update, delete on table public.ticket_jobs to authenticated;
grant select, insert, delete on table public.invites to authenticated;
grant select, insert, update, delete on table public.job_name_rules to authenticated;

-- Status word only. Anon needs this for the sign-up screen.
-- Codes are 64 hex characters from crypto.getRandomValues, so guessing one is not practical.
create or replace function public.invite_status(invite_code text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_row public.invites%rowtype;
begin
  if invite_code is null or invite_code !~ '^[A-Za-z0-9_-]{32,128}$' then
    return 'invalid';
  end if;

  select * into invite_row
  from public.invites
  where code = invite_code;

  if not found then
    return 'missing';
  end if;
  if invite_row.used_at is not null then
    return 'used';
  end if;
  if invite_row.expires_at is not null and invite_row.expires_at <= now() then
    return 'expired';
  end if;
  return 'open';
end;
$$;

revoke all on function public.invite_status(text) from public;
grant execute on function public.invite_status(text) to anon, authenticated;

comment on function public.invite_status(text) is
  'Returns only open, used, missing, expired, or invalid. No email, no user id. Anon may call it so the sign-up screen can check a code.';
