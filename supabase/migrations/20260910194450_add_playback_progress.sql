create table public.playback_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id integer not null check (subject_id > 0),
  episode_id integer not null check (episode_id > 0),
  episode_sort numeric not null check (episode_sort > 0),
  title text not null,
  cover text not null default '',
  source_id text not null,
  detail_url text not null,
  source_label text not null,
  resource_title text not null default '',
  source_episode_url text,
  position_seconds double precision check (position_seconds >= 0 and position_seconds < 'Infinity'::double precision),
  duration_seconds double precision check (duration_seconds > 0 and duration_seconds < 'Infinity'::double precision),
  updated_at timestamptz not null default now(),
  primary key (user_id, subject_id, episode_id)
);

create index playback_progress_recent_idx on public.playback_progress (user_id, updated_at desc);
alter table public.playback_progress enable row level security;
revoke all on public.playback_progress from public, anon, authenticated;
grant select, insert, update on public.playback_progress to authenticated;

create policy playback_progress_select on public.playback_progress for select to authenticated
  using ((select auth.uid()) = user_id);
create policy playback_progress_insert on public.playback_progress for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy playback_progress_update on public.playback_progress for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
