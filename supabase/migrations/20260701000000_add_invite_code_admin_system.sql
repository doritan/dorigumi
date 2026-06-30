alter table public.profiles
  add column if not exists is_admin boolean not null default false;

alter table public.profiles
  add column if not exists invite_code_hash text;

update public.profiles
set
  is_admin = lower(username) = 'doritan',
  invite_code_hash = coalesce(
    invite_code_hash,
    'b7ab30a912521ac36e433a5cfc8b5c1037884487af45ae5311ced235ee77faef'
  );

alter table public.profiles
  alter column invite_code_hash set not null;

create table if not exists public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  created_by_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by_user_id uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  constraint invite_codes_expiry_after_creation check (expires_at > created_at),
  constraint invite_codes_used_pair check (
    (used_at is null and used_by_user_id is null)
    or (used_at is not null and used_by_user_id is not null)
  )
);

create index if not exists invite_codes_active_idx
  on public.invite_codes (expires_at)
  where used_at is null;

create index if not exists invite_codes_created_by_idx
  on public.invite_codes (created_by_user_id, created_at desc);

alter table public.invite_codes enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.invite_codes to service_role;
