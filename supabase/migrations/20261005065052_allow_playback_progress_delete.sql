grant delete on public.playback_progress to authenticated;

create policy playback_progress_delete
  on public.playback_progress for delete to authenticated
  using ((select auth.uid()) = user_id);
