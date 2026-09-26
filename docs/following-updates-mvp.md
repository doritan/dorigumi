# Following updates and resume MVP

## Restore point

- Local tag: `checkpoint-before-following-mvp-20260921`
- Baseline commit: `36126d8` (includes the previously uncommitted source-removal changes).
- Previous production release: `/home/ubuntu/dorigumi/releases/release-20260919T174010Z-remove-moonci`.
- No database migrations or data deletion are involved. Restoring the previous application release preserves existing follows and playback progress.
- For a source rollback, preserve any newer work first and create a rollback commit against the baseline tag. Do not force-push or hard-reset the user's branch.
- For a production rollback, point `/home/ubuntu/dorigumi/current` back to the previous release, restart `dorigumi`, and verify public HTML/assets and service health.

## Behavior

- The top-left header button opens a native modal containing today's expected broadcasts for watching subjects. On small screens its visible label is shortened to "今日"; the accessible name remains "今日预计播出". Wish/completed subjects are excluded. Data is loaded only when opened.
- The homepage keeps the recent-playback strip above recommendations, with no inline broadcast section. "查看全部" opens `/history`, a full responsive grid of watched subjects. Older records can be loaded in batches of 50, deduplicated by subject with the most recent record retained.
- The dialog lists expected episodes and links to subject details; it does not mix an older resume target into a today's-episode card. Closing restores scroll/focus; navigation and account changes dismiss it. Anonymous users are offered a login link.
- Today's episodes use validated exact episode dates and the `Asia/Tokyo` calendar day. This is expected broadcast scheduling, not confirmation of third-party source availability.
- Pending playback takes precedence over the watched marker, since existing playback marks an episode watched when parsing succeeds. Completion follows the existing five-second end threshold.
- Without pending playback, choose the earliest unmarked episode whose known broadcast date has arrived. Unknown, invalid and future dates do not imply availability.
- Reuse the last supported source; clear a manual source-episode URL when advancing to a different episode. With no valid saved source, the watch route opens the source picker, defaulting to AGE.
- Cross-origin iframe records say "continue last opened" because timestamp/completion cannot be read.
- Refresh on mount, return to a visible tab, following-change events, and Japan-day rollover. Checks use at most three concurrent subject jobs. Individual failures are reported and can be retried without removing successful cards.
- Authentication changes immediately hide previous account results; obsolete loads do not update the UI or schedule additional subject jobs.
- This release contains in-site reminders only. Background Push, email, automatic source polling and auto-next playback are outside this MVP.

## Verification

- `pnpm test --run --maxWorkers=2`: 38 files, 236 tests passed after the header-dialog/history-page UI revision.
- `pnpm typecheck` and `pnpm build`: passed. Existing large-bundle warning remains.
- Built frontend checked for configured public backend URL/key markers and absence of service-role configuration; no values were printed.
- Isolated UI fixtures at 390px and 1280px: header control/logo do not overlap; dialog renders today's followed subjects; Escape restores trigger focus; navigation dismisses the dialog; full history loads 55 synthetic subjects across pages and returns to the homepage. No horizontal overflow or runtime errors.
- Test-only async render fix ensures the existing remembered-source test waits for settled playback state. An unrestricted-worker run also exposed an intermittent pre-existing follow-sheet timing failure; the bounded-worker full suite passed.
- UI fixtures under ignored `.cache/updates-preview` are not part of the production package and do not claim live signed-in playback verification.

## Deployment

### Current UI revision

- Current release: `/home/ubuntu/dorigumi/releases/release-20260921-broadcast-ui`.
- Immediate rollback release: `/home/ubuntu/dorigumi/releases/release-20260921-following-mvp`. The original pre-MVP restore point listed above also remains available.
- Package SHA-256: `27bb3dd430cb97b8145a0846620c0f8eb58646a07a4ff2f1e9e9177ff74eacd8`; verified on the server before deployment.
- nginx validation and both services passed. Public homepage rendered, current JS/CSS returned 200 with correct MIME types, and recommendation/detail APIs returned 200.
- Public browser checks passed for opening/closing the broadcast dialog, anonymous login guidance, direct `/history` navigation and returning home; no page runtime errors.
- Signed-in production account data was not accessed. Signed-in behavior was covered by unit tests and isolated browser fixtures.

### Initial MVP release

- Deployed to `/home/ubuntu/dorigumi/releases/release-20260921-following-mvp`.
- Package SHA-256: `83daef9ef371866749243e326d3a4fbc13e3c8eeba54173b71fa853e5bbba794`; server copy verified before extraction.
- nginx configuration passed, and both `dorigumi` and `nginx` are active.
- Public homepage rendered recommendation cards. Versioned JS/CSS returned 200 with correct MIME types; recommendation and subject-detail APIs returned 200.
- Mobile public homepage had no horizontal overflow or page runtime errors. Anonymous following page showed the login prompt.
- Live signed-in reminder data and third-party playback were not tested against production accounts. Component and route behavior were verified with automated tests and isolated synthetic preview data.
