alter table public.followed_subjects
  drop constraint if exists followed_subjects_status_check;

alter table public.followed_subjects
  add constraint followed_subjects_status_check
  check (status in ('wish', 'watching', 'completed'));
