create schema if not exists private;

-- Invite-only sign-up.
-- Run this once in the Supabase SQL editor AFTER the owner account already exists.
-- Then turn "Allow new users to sign up" ON and leave "Confirm email" ON.
-- The trigger below is the gate: a public sign-up without a valid invite code is rejected.
-- Dashboard "Add user" and "Invite user" also insert into auth.users, so they are rejected
-- after this runs. Create the owner account before running this file.

create table if not exists public.invites (
  code text primary key,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- No foreign key: the trigger sets this in BEFORE INSERT, before the new account row exists.
  -- The update rolls back with the insert if account creation fails.
  used_by uuid,
  used_at timestamptz,
  expires_at timestamptz,
  constraint invites_code_format check (code ~ '^[A-Za-z0-9_-]{32,128}$'),
  constraint invites_used_pair check (
    (used_by is null and used_at is null) or (used_by is not null and used_at is not null)
  )
);

create index if not exists invites_created_by_idx
  on public.invites (created_by, created_at desc);

alter table public.invites enable row level security;
alter table public.invites force row level security;

drop policy if exists invites_select on public.invites;
drop policy if exists invites_insert on public.invites;
drop policy if exists invites_delete on public.invites;

create policy invites_select
  on public.invites
  for select
  to authenticated
  using (created_by = auth.uid());

create policy invites_insert
  on public.invites
  for insert
  to authenticated
  with check (created_by = auth.uid());

create policy invites_delete
  on public.invites
  for delete
  to authenticated
  using (created_by = auth.uid());

revoke all on table public.invites from public, anon;
grant select, insert, delete on table public.invites to authenticated;

comment on table public.invites is
  'One-time invite codes. No contact fields. used_by is an account id, not shown as a name.';

-- Marks a code used while rejecting every auth.users insert that lacks a valid code.
create or replace function private.consume_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invite_code text;
  invite_row public.invites%rowtype;
begin
  invite_code := coalesce(new.raw_user_meta_data->>'invite_code', '');
  if invite_code = '' then
    raise exception 'Sign up requires an invite';
  end if;

  select * into invite_row
  from public.invites
  where code = invite_code
  for update;

  if not found then
    raise exception 'Invite is not valid';
  end if;
  if invite_row.used_at is not null then
    raise exception 'Invite has already been used';
  end if;
  if invite_row.expires_at is not null and invite_row.expires_at <= now() then
    raise exception 'Invite has expired';
  end if;

  update public.invites
  set used_by = new.id,
      used_at = now()
  where code = invite_code;

  return new;
end;
$$;

revoke all on function private.consume_invite() from public, anon, authenticated;

drop trigger if exists consume_invite_before_user_insert on auth.users;

create trigger consume_invite_before_user_insert
  before insert on auth.users
  for each row
  execute function private.consume_invite();

do $$
begin
  grant usage on schema private to supabase_auth_admin;
  grant execute on function private.consume_invite() to supabase_auth_admin;
exception
  when undefined_object then null;
end $$;

comment on function private.consume_invite() is
  'Rejects auth.users inserts that do not carry a valid unused unexpired invite code, then marks that code used.';
