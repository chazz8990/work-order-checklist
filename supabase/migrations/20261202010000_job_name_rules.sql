-- Learned labor names. Stores a normalized section header or a 9-digit
-- labor article, and the name the owner prefers. No customer info.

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
