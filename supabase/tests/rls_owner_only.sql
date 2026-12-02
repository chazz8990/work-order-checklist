-- Proves one account cannot see or change another account's rows.
-- Does not insert into auth.users and does not need to own that table.
-- Run the whole file in the Supabase SQL editor. It changes nothing that sticks:
-- updates below are expected to affect 0 rows, and the script raises if any data moves.
-- Apply 20261202140000_rls_owner_lock.sql first.

do $$
declare
  owners uuid[];
  actor uuid;
  other uuid;
  stranger uuid := '00000000-0000-0000-0000-000000000099';
  seen integer;
  changed integer;
  before_vehicle text;
  before_owner uuid;
  sample_id text;
  status text;
begin
  if current_user <> 'postgres' and not exists (
    select 1 from pg_roles where rolname = current_user and rolbypassrls
  ) then
    raise exception 'Run this as a role that can read every row, then impersonate authenticated';
  end if;

  select coalesce(array_agg(distinct user_id), '{}')
    into owners
  from (
    select user_id from public.tickets
    union
    select user_id from public.ticket_jobs
    union
    select created_by from public.invites
    union
    select user_id from public.job_name_rules
  ) people
  where user_id is not null;

  -- A random account must see nothing and change nothing.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', stranger::text, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into seen from public.tickets;
  if seen <> 0 then
    raise exception 'A stranger saw % tickets', seen;
  end if;
  select count(*) into seen from public.ticket_jobs;
  if seen <> 0 then
    raise exception 'A stranger saw % jobs', seen;
  end if;
  select count(*) into seen from public.invites;
  if seen <> 0 then
    raise exception 'A stranger saw % invites', seen;
  end if;
  select count(*) into seen from public.job_name_rules;
  if seen <> 0 then
    raise exception 'A stranger saw % name rules', seen;
  end if;

  update public.tickets set vehicle = 'hacked';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'A stranger updated % tickets', changed;
  end if;
  update public.ticket_jobs set name = 'hacked';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'A stranger updated % jobs', changed;
  end if;
  update public.job_name_rules set name = 'hacked';
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'A stranger updated % name rules', changed;
  end if;
  delete from public.tickets;
  get diagnostics changed = row_count;
  if changed <> 0 then
    raise exception 'A stranger deleted % tickets', changed;
  end if;

  execute 'reset role';

  if coalesce(array_length(owners, 1), 0) >= 2 then
    actor := owners[1];
    other := owners[2];

    select id, vehicle, user_id
      into sample_id, before_vehicle, before_owner
    from public.tickets
    where user_id = other
    limit 1;

    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', actor::text, 'role', 'authenticated')::text,
      true
    );
    execute 'set local role authenticated';

    if exists (select 1 from public.tickets where user_id = other) then
      raise exception 'One account can see another account''s tickets';
    end if;
    if exists (select 1 from public.ticket_jobs where user_id = other) then
      raise exception 'One account can see another account''s jobs';
    end if;
    if exists (select 1 from public.invites where created_by = other) then
      raise exception 'One account can see another account''s invites';
    end if;
    if exists (select 1 from public.job_name_rules where user_id = other) then
      raise exception 'One account can see another account''s name rules';
    end if;

    if sample_id is not null then
      update public.tickets set vehicle = 'hacked' where id = sample_id;
      get diagnostics changed = row_count;
      if changed <> 0 then
        raise exception 'One account updated another account''s ticket';
      end if;
      delete from public.tickets where id = sample_id;
      get diagnostics changed = row_count;
      if changed <> 0 then
        raise exception 'One account deleted another account''s ticket';
      end if;
    end if;

    begin
      update public.tickets
        set user_id = other
        where user_id = actor;
      get diagnostics changed = row_count;
      if changed <> 0 then
        raise exception 'An update handed a ticket to someone else';
      end if;
    exception
      when insufficient_privilege then
        null;
    end;

    execute 'reset role';

    if sample_id is not null then
      if (select vehicle from public.tickets where id = sample_id) is distinct from before_vehicle then
        raise exception 'Another account''s ticket was changed';
      end if;
      if (select user_id from public.tickets where id = sample_id) is distinct from before_owner then
        raise exception 'Another account''s ticket owner changed';
      end if;
    end if;
  elsif coalesce(array_length(owners, 1), 0) = 1 then
    actor := owners[1];
    perform set_config(
      'request.jwt.claims',
      json_build_object('sub', actor::text, 'role', 'authenticated')::text,
      true
    );
    execute 'set local role authenticated';
    if not exists (select 1 from public.tickets where user_id = actor)
       and exists (select 1 from public.tickets) then
      raise exception 'The owner could not see their own tickets';
    end if;
    if exists (select 1 from public.tickets where user_id <> actor) then
      raise exception 'The owner saw someone else''s tickets';
    end if;
    execute 'reset role';
  end if;

  begin
    execute 'set local role anon';
    begin
      perform 1 from public.tickets;
      raise exception 'anon read tickets';
    exception
      when insufficient_privilege then
        null;
    end;
    execute 'reset role';
  exception
    when insufficient_privilege then
      raise exception 'Could not impersonate anon';
  end;

  status := public.invite_status('short');
  if status <> 'invalid' then
    raise exception 'invite_status returned % for a short code', status;
  end if;
  status := public.invite_status(repeat('c', 64));
  if status not in ('open', 'used', 'missing', 'expired') then
    raise exception 'invite_status returned an unexpected word';
  end if;
  if status ~* '[@]|[0-9a-f]{8}-[0-9a-f]{4}-' then
    raise exception 'invite_status leaked an email or user id';
  end if;

end $$;
