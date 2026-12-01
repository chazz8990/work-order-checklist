-- Status of one invite code. Returns a single word and no account details.
-- Safe to run more than once.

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
  'Returns open, used, missing, expired, or invalid. Does not return who created or used the code.';
