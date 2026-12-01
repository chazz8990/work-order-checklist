-- Work order checklist.
-- Run this once in the Supabase SQL editor on a new project.
-- Stores a date, a vehicle year/make/model, job names, labor hours,
-- and whether each job is checked. Do not add contact fields, VINs,
-- plates, repair-order numbers, or prices.

create schema if not exists private;

revoke all on schema private from public, anon, authenticated;

create table if not exists public.tickets (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  ticket_date date not null,
  vehicle text not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  paused_at timestamptz,
  rti_at timestamptz,
  constraint tickets_id_user unique (id, user_id),
  constraint tickets_vehicle_len check (char_length(btrim(vehicle)) between 1 and 120),
  constraint tickets_id_format check (
    id ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]+(-[a-z0-9]+)*$'
  )
);

create table if not exists public.ticket_jobs (
  id uuid primary key default gen_random_uuid(),
  ticket_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  position integer not null check (position >= 0 and position < 50),
  name text not null,
  hours numeric(4, 1) not null,
  checked boolean not null default false,
  checked_at timestamptz,
  fluids jsonb,
  constraint ticket_jobs_name_len check (char_length(btrim(name)) between 1 and 160),
  constraint ticket_jobs_hours_range check (
    hours >= 0 and hours <= 99.9 and hours = round(hours, 1)
  ),
  constraint ticket_jobs_ticket_position unique (ticket_id, position),
  constraint ticket_jobs_ticket_owner
    foreign key (ticket_id, user_id)
    references public.tickets (id, user_id)
    on delete cascade
);

create index if not exists tickets_user_date_idx
  on public.tickets (user_id, ticket_date desc);

create index if not exists ticket_jobs_user_idx
  on public.ticket_jobs (user_id);

alter table public.tickets enable row level security;
alter table public.tickets force row level security;
alter table public.ticket_jobs enable row level security;
alter table public.ticket_jobs force row level security;

drop policy if exists tickets_select on public.tickets;
drop policy if exists tickets_insert on public.tickets;
drop policy if exists tickets_update on public.tickets;
drop policy if exists tickets_delete on public.tickets;
drop policy if exists ticket_jobs_select on public.ticket_jobs;
drop policy if exists ticket_jobs_insert on public.ticket_jobs;
drop policy if exists ticket_jobs_update on public.ticket_jobs;
drop policy if exists ticket_jobs_delete on public.ticket_jobs;

create policy tickets_select
  on public.tickets
  for select
  to authenticated
  using (user_id = auth.uid());

create policy tickets_insert
  on public.tickets
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy tickets_update
  on public.tickets
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy tickets_delete
  on public.tickets
  for delete
  to authenticated
  using (user_id = auth.uid());

create policy ticket_jobs_select
  on public.ticket_jobs
  for select
  to authenticated
  using (user_id = auth.uid());

create policy ticket_jobs_insert
  on public.ticket_jobs
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy ticket_jobs_update
  on public.ticket_jobs
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy ticket_jobs_delete
  on public.ticket_jobs
  for delete
  to authenticated
  using (user_id = auth.uid());

revoke all on table public.tickets from public, anon;
revoke all on table public.ticket_jobs from public, anon;

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.tickets to authenticated;
grant select, insert, update, delete on table public.ticket_jobs to authenticated;

comment on table public.tickets is
  'One work ticket: calendar date, vehicle year/make/model, and owner.';
comment on table public.ticket_jobs is
  'Labor lines for a ticket. checked is saved as soon as a job is tapped.';

create table if not exists public.job_name_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  header_key text not null default '',
  article_number text,
  name text not null,
  updated_at timestamptz not null default now(),
  constraint job_name_rules_name_len check (char_length(btrim(name)) between 1 and 160),
  constraint job_name_rules_header_len check (char_length(header_key) <= 160),
  constraint job_name_rules_article check (
    article_number is null or article_number ~ '^[0-9]{9}$'
  ),
  constraint job_name_rules_has_key check (
    char_length(btrim(header_key)) > 0 or article_number is not null
  )
);

create unique index if not exists job_name_rules_header_uidx
  on public.job_name_rules (user_id, header_key)
  where article_number is null and header_key <> '';

create unique index if not exists job_name_rules_article_uidx
  on public.job_name_rules (user_id, article_number)
  where article_number is not null;

alter table public.job_name_rules enable row level security;
alter table public.job_name_rules force row level security;

drop policy if exists job_name_rules_select on public.job_name_rules;
drop policy if exists job_name_rules_insert on public.job_name_rules;
drop policy if exists job_name_rules_update on public.job_name_rules;
drop policy if exists job_name_rules_delete on public.job_name_rules;

create policy job_name_rules_select
  on public.job_name_rules
  for select
  to authenticated
  using (user_id = auth.uid());

create policy job_name_rules_insert
  on public.job_name_rules
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy job_name_rules_update
  on public.job_name_rules
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy job_name_rules_delete
  on public.job_name_rules
  for delete
  to authenticated
  using (user_id = auth.uid());

revoke all on table public.job_name_rules from public, anon;
grant select, insert, update, delete on table public.job_name_rules to authenticated;

comment on table public.job_name_rules is
  'Per-user labor names learned from corrections. header_key is normalized header text. article_number is a 9-digit labor article. No customer info.';

-- Import a JSON array of tickets from the SQL editor.
-- Skips ids that already exist, so running it again does not clear checks.
-- The private schema is not exposed to the API.
create or replace function private.import_tickets(owner uuid, payload jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
  job jsonb;
  inserted_count integer := 0;
  pos integer;
  new_id text;
  new_date date;
  new_vehicle text;
  job_name text;
  job_hours numeric;
  job_count integer;
begin
  if owner is null then
    raise exception 'owner is required';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'array' then
    raise exception 'payload must be a JSON array of tickets';
  end if;

  for item in
    select value from jsonb_array_elements(payload)
  loop
    new_id := item->>'id';
    if new_id is null or new_id !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9]+(-[a-z0-9]+)*$' then
      raise exception 'each ticket needs an id that is the date plus a vehicle slug';
    end if;

    begin
      new_date := (item->>'date')::date;
    exception
      when others then
        raise exception 'ticket % has a bad date', new_id;
    end;

    if new_date is null or to_char(new_date, 'YYYY-MM-DD') <> item->>'date' then
      raise exception 'ticket % date must be YYYY-MM-DD', new_id;
    end if;

    new_vehicle := btrim(regexp_replace(coalesce(item->>'vehicle', ''), '[[:space:]]+', ' ', 'g'));
    if new_vehicle = '' or char_length(new_vehicle) > 120 then
      raise exception 'ticket % needs a vehicle', new_id;
    end if;

    if jsonb_typeof(item->'jobs') <> 'array' then
      raise exception 'ticket % needs a jobs array', new_id;
    end if;

    job_count := 0;
    for job in
      select value from jsonb_array_elements(item->'jobs')
    loop
      job_name := btrim(regexp_replace(coalesce(job->>'name', ''), '[[:space:]]+', ' ', 'g'));
      if job_name = '' or char_length(job_name) > 160 then
        raise exception 'ticket % has a job with a bad name', new_id;
      end if;
      if job->>'hours' is null then
        raise exception 'ticket % job % needs hours', new_id, job_name;
      end if;
      job_hours := round((job->>'hours')::numeric, 1);
      if job_hours < 0 or job_hours > 99.9 then
        raise exception 'ticket % job % hours must be from 0 to 99.9', new_id, job_name;
      end if;
      job_count := job_count + 1;
    end loop;

    if job_count < 1 or job_count > 50 then
      raise exception 'ticket % needs between 1 and 50 jobs', new_id;
    end if;

    if exists (select 1 from public.tickets t where t.id = new_id) then
      continue;
    end if;

    insert into public.tickets (id, user_id, ticket_date, vehicle)
    values (new_id, owner, new_date, new_vehicle);

    pos := 0;
    for job in
      select value from jsonb_array_elements(item->'jobs')
    loop
      job_name := btrim(regexp_replace(coalesce(job->>'name', ''), '[[:space:]]+', ' ', 'g'));
      job_hours := round((job->>'hours')::numeric, 1);
      insert into public.ticket_jobs (ticket_id, user_id, position, name, hours, checked)
      values (new_id, owner, pos, job_name, job_hours, false);
      pos := pos + 1;
    end loop;

    inserted_count := inserted_count + 1;
  end loop;

  return inserted_count;
end;
$$;

revoke all on function private.import_tickets(uuid, jsonb) from public, anon, authenticated;

comment on function private.import_tickets(uuid, jsonb) is
  'Insert tickets from a JSON array. Skips ids that already exist. SQL editor only.';

-- Live updates across computers. Refetch still works if replication is off.
do $$
begin
  alter publication supabase_realtime add table public.tickets;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.ticket_jobs;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
