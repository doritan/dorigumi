# Playback progress and source switching

## Scope

- Home shows up to 12 distinct subjects from the most recent 30 playback records.
- Native video and HLS resume the saved position for the signed-in user and episode.
- Progress is saved approximately every 10 seconds, with additional saves on pause, seek completion, playback end, page hide, and component unmount. Abrupt browser/process termination can lose the latest unsynced seconds.
- The player can switch sources without leaving the episode. The current native playhead is carried over; source edits or runtime differences can make timestamps differ between resources.
- Source selection displays the highest explicitly numbered regular episode found in that resource. Multiple playback lines are not counted as additional episodes. Trailers, specials and unnumbered entries do not establish update progress. This is source-list metadata, not proof that every listed episode will play.
- Opening a source tab loads its visible resources' episode lists, with at most three concurrent requests and a two-minute in-memory cache.
- Missing exact episode matches require explicit selection or another source. No automatic positional/first-episode fallback remains.
- Subject details remember the last resource and label it as previously used.
- Existing parse-success watched marking and all manual watched controls are retained. No personal calendar was added.

## iframe limitation

Cross-origin iframe playback records the recently opened episode and source, but cannot read or restore a precise timestamp. Existing native progress for the episode is retained instead of replacing it with a fabricated zero.

AGE and DMBUS now have an optional Node MP4 playback path with Range streaming and precise resume. Each source is disabled by default until production verification; iframe fallback explicitly reports episode-only history and preserves existing precise records. See [implementation and verification](./age-dmbus-precise-resume.md).

## Data and access

`public.playback_progress` is independent of `watched_episodes`, keyed by `(user_id, subject_id, episode_id)`. Signed-in users may select, insert and update only their own rows. Anonymous access and changing a row's owner are denied. Users cannot delete rows through the client API. Removing an auth user cascades to their progress rows.

- Migration: `supabase/migrations/20260910194450_add_playback_progress.sql` (filename aligned with the applied database migration version)
- Transactional RLS check: `supabase/tests/playback_progress_rls.sql` (creates synthetic fixture users and rolls back the entire transaction)
- Migration applied to the Dorigumi Supabase project. The transactional owner/isolation check passed.

## Verification

Run `pnpm test --run`, `pnpm typecheck`, and `pnpm build`.

Completed validation: 32 test files / 204 tests passed; TypeScript and both Vite production builds passed. Referenced JS/CSS returned HTTP 200 with their expected MIME types in the local production preview. The frontend bundle was checked for the correct Supabase project and public-key marker, and absence of the service-role configuration name.

Targeted coverage includes native resume and final saves, iframe limitations, late responses after navigation, save ordering, source progress deduplication, manual matching, in-place source switching, remembered sources, recent playback links and logout isolation.

Desktop and 390-pixel mobile layouts were inspected with isolated local fixture data. The fixture modules are under ignored `.cache/` and are not included in production builds. This does not constitute a live third-party playback test.

## Release status

Deployed on 2026-09-14 after SSH connectivity recovered. Current release: `/home/ubuntu/dorigumi/releases/20260914-playback-v1`. Previous release retained for rollback: `/home/ubuntu/dorigumi/releases/20260808013732`.

Prepared archive: `.cache/releases/dorigumi-playback-20260911.tgz` (only `dist`, `dist-server`, `package.json`). SHA-256: `02104E169133265D6CD2D48F0DD2ABF265A0DEE09BBCDAC5F6D51C6961FBF818`.

The uploaded archive checksum matched the tested package. `dorigumi` and `nginx` are active; nginx configuration validation passed. The public homepage references the new assets, JS/CSS returned HTTP 200 with the expected MIME types, and recommendation/detail API checks returned HTTP 200. Browser inspection confirmed the public homepage renders recommendation cards. Signed-in playback was not re-tested against production during deployment; its prior automated and isolated UI checks are documented above.

To roll back application behavior, restore the previous release symlink and restart `dorigumi`; the new table can remain unused.
