-- Transactional integration check: no fixture users or playback records persist.
begin;
select set_config('test.user_a', gen_random_uuid()::text, true);
select set_config('test.user_b', gen_random_uuid()::text, true);
insert into auth.users (id) values (current_setting('test.user_a')::uuid), (current_setting('test.user_b')::uuid);

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.user_a'), true);
insert into public.playback_progress (user_id, subject_id, episode_id, episode_sort, title, source_id, detail_url, source_label, position_seconds)
values (current_setting('test.user_a')::uuid, 1, 1, 1, 'Playback RLS fixture', 'age', 'https://example.test/detail/1', 'AGE', 120);
update public.playback_progress set position_seconds = 135
where user_id = current_setting('test.user_a')::uuid and subject_id = 1 and episode_id = 1;
do $$ begin
  if (select position_seconds from public.playback_progress where user_id = current_setting('test.user_a')::uuid and subject_id = 1 and episode_id = 1) is distinct from 135 then
    raise exception 'Owner read/update failed';
  end if;
  begin
    update public.playback_progress set user_id = current_setting('test.user_b')::uuid where user_id = current_setting('test.user_a')::uuid;
    raise exception 'Owner reassignment was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.playback_progress (user_id, subject_id, episode_id, episode_sort, title, source_id, detail_url, source_label)
    values (current_setting('test.user_b')::uuid, 1, 2, 2, 'Forbidden fixture', 'age', 'https://example.test/detail/1', 'AGE');
    raise exception 'Cross-user insert was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', current_setting('test.user_b'), true);
do $$ declare affected integer; begin
  if exists (select 1 from public.playback_progress where user_id = current_setting('test.user_a')::uuid) then
    raise exception 'Cross-user read was allowed';
  end if;
  update public.playback_progress set position_seconds = 900 where user_id = current_setting('test.user_a')::uuid;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Cross-user update was allowed'; end if;
  delete from public.playback_progress where user_id = current_setting('test.user_a')::uuid;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Cross-user delete was allowed'; end if;
end $$;

select set_config('request.jwt.claim.sub', current_setting('test.user_a'), true);
insert into public.playback_progress (user_id, subject_id, episode_id, episode_sort, title, source_id, detail_url, source_label)
values
  (current_setting('test.user_a')::uuid, 1, 2, 2, 'Second episode fixture', 'age', 'https://example.test/detail/1', 'AGE'),
  (current_setting('test.user_a')::uuid, 2, 3, 1, 'Other subject fixture', 'age', 'https://example.test/detail/2', 'AGE');
do $$ declare affected integer; begin
  delete from public.playback_progress where user_id = current_setting('test.user_a')::uuid and subject_id = 1;
  get diagnostics affected = row_count;
  if affected <> 2 then raise exception 'Owner subject delete did not remove both episodes'; end if;
  if exists (select 1 from public.playback_progress where subject_id = 1) then
    raise exception 'Deleted subject episodes remained';
  end if;
  if not exists (select 1 from public.playback_progress where user_id = current_setting('test.user_a')::uuid and subject_id = 2) then
    raise exception 'Owner delete affected another subject';
  end if;
end $$;

set local role anon;
do $$ begin
  begin
    perform 1 from public.playback_progress;
    raise exception 'Anonymous read was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.playback_progress where subject_id = 2;
    raise exception 'Anonymous delete was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select 'PASS: owner insert/read/update/delete, subject isolation, cross-user isolation, owner reassignment denied, anonymous denied' as result;
rollback;
