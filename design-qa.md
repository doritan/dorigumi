# UI design QA — 2026-09-27

**Final result: passed**

## User revision: always-visible episodes and floating dock

The user's latest preference supersedes the episode rail and flat navigation treatment in selected concept 3. The complete named episode grid is now visible without a toggle, and the original floating bottom Dock has been restored at mobile and desktop widths.

- Revised visual reference: `C:\Users\Xinran Wang\.codex\codex-remote-attachments\01a0e0ab-3a69-76a2-8b9c-7349b43d6b3a\C09AA7C7-F939-4127-B65D-38A023E80DAA\1-照片-1.jpg` (588 × 1280 pixels).
- Latest rendered watch fixture: `D:\dorigumi\ui-qa-watch-390x844.png` (390 × 844 CSS pixels, device scale factor 1).
- Latest side-by-side comparison: `D:\dorigumi\ui-qa-revision-side-by-side.png`. The original screenshot was scaled to 390 × 844; its aspect ratio differs from the implementation by less than 1%.
- Full-list continuation and Dock clearance: `D:\dorigumi\ui-qa-watch-all-episodes-bottom-390.png`.
- Actual local catalog pages with the restored Dock: `D:\dorigumi\ui-qa-home-320.png`, `D:\dorigumi\ui-qa-home-390.png`, `D:\dorigumi\ui-qa-home-1440.png`.

The revised comparison confirms a three-column named episode grid at 390px, a two-column grid at 320px, a continuous desktop grid, and the centered rounded Dock from the original screenshot. The grid extends vertically for long seasons; the final episode and action card remain reachable above the persistent Dock after scrolling. No horizontal overflow was measured at 320, 390, 768, 960 or 1440px. The watch capture remains a visual fixture because no authenticated browser session was used.

## Comparison target

- Source visual truth: `C:\Users\Xinran Wang\.codex\generated_images\01a0e0ab-3a69-76a2-8b9c-7349b43d6b3a\exec-231510ab-08b7-4dc0-a98e-67e415d658ce.png` (selected concept 3).
- Rendered implementation: `D:\dorigumi\ui-qa-watch-390x844.png` (watch layout fixture using the production stylesheet and app shell at `http://127.0.0.1:4173/watch/1/1`).
- Earlier concept-3 full-view side-by-side evidence: `D:\dorigumi\ui-qa-side-by-side.png`. The user revision above is the latest acceptance target.
- Focused source, episode and action comparison: `D:\dorigumi\ui-qa-source-episodes-focus.png`.
- Open action menu at 390px: `D:\dorigumi\ui-qa-watch-menu-390.png`; its first control passed a browser hit test above the backdrop and bottom navigation.
- Source: 853 × 1844 pixels. Implementation: 390 × 844 pixels. CSS viewport: 390 × 844, device scale factor: 1. The source was scaled to 390 × 844 for the combined comparison; its aspect ratio differs by less than 0.1%.
- Matched content state: dark watch page, episode 18 of 37, episode 18 watched, default source, collapsed actions. The implementation fixture uses native video controls without a playback URL; live authenticated playback was not visually captured.

## Findings and comparison history

1. **P2 — Watch controls pushed playback below the selected layout.** Initial screenshot had a separate back/actions row below the app header. The source places those controls in the header. The mobile watch controls now occupy the existing playback header, and the post-fix capture shows the title and player directly below it.
2. **P2 — Download actions were difficult to discover.** Initial implementation had only a top-right overflow menu. The source also shows an action card below episode selection. A visible card now opens the same functional menu; the post-fix focused capture shows it above the bottom navigation.
3. **P2 — Source bar used excessive height.** Initial source label was stacked even for short names, pushing episode selection down. The source bar now lays out short names inline and wraps long names on narrow phones. The post-fix 390px capture shows a 58px bar; the 320px edge capture shows a full-width source switch button without overflow.

No actionable P0, P1 or P2 visual issue remains in the inspected states.

## Required fidelity review

- **Typography:** Page title, episode count, source name and current episode retain the intended hierarchy. The site uses its existing font stack and brand logo asset; exact image-generated lettering is not available as live text.
- **Spacing and layout:** The mobile flow is header → title → player → source → episodes → actions. The desktop watch page uses a two-column player and episode layout. Screenshots at 320, 390, 768, 960 and 1440 CSS pixels showed no horizontal document overflow.
- **Colors and tokens:** Dark canvas, teal primary state, muted secondary text and subtle borders follow the selected concept. Active and watched states remain distinguishable.
- **Images and icons:** The existing Dorigumi logo and live catalog posters are preserved. UI icons use the project's existing Lucide dependency. Poster content is dynamic and therefore differs from the selected watch mockup.
- **Copy:** Player actions, source switch, episode count and watched status use concise Chinese labels. Long source labels wrap without hiding the switch action.

## Additional page checks

Local browser screenshots with public read-only API responses covered recommendations, search, schedule, subject detail, and unauthenticated downloads, following, history and account views at mobile and desktop widths. Representative files: `D:\dorigumi\ui-qa-home-390.png`, `D:\dorigumi\ui-qa-search-390.png`, `D:\dorigumi\ui-qa-schedule-390.png`, `D:\dorigumi\ui-qa-subject-1-390.png`, `D:\dorigumi\ui-qa-home-1440.png`.

After deployment, the public site was captured again at 390px and 1440px: `D:\dorigumi\ui-qa-public-home-390.png`, `D:\dorigumi\ui-qa-public-search-390.png`, `D:\dorigumi\ui-qa-public-schedule-390.png`, `D:\dorigumi\ui-qa-public-subject-390.png`, `D:\dorigumi\ui-qa-public-home-1440.png`. Navigation, search submission and public catalog loading worked. Each inspected page had a populated React root, no JavaScript page errors, and document width equal to viewport width. The public HTML and new versioned JS/CSS returned HTTP 200 with the expected MIME types.

## Residual verification gap

The watch screenshot is a visual fixture of the production DOM classes and stylesheet because the local browser had no authenticated session. Real playback, source switching and download behavior are covered by the page and player tests, but an authenticated production watch screenshot has not been inspected in this QA pass. No private account data or credentials were used.

## User revision deployment check

The expanded episode grid and restored floating Dock were deployed as `release-20260927-ui-dock-1325`. Public HTML, versioned JavaScript and CSS returned HTTP 200 with correct MIME types. Recommendations returned 200 and unauthenticated downloads returned 401. Production browser captures at 390px and 1440px show the floating Dock; recommendation, search, schedule and subject routes rendered with no page errors or horizontal overflow. The unauthenticated watch route showed the expected login message and floating Dock. The authenticated watch layout remains covered by the local 320–1440px fixture and page tests described above.

## Bottom placement of episode bulk actions

The bulk action bar now sits 12px above the viewport bottom plus the device safe-area inset. In multi-select mode, the main navigation Dock yields to this bar and returns when selection ends. The local browser fixture at 320px, 390px and 1440px measured no horizontal overflow, verified every action button receives pointer hits, and confirmed the final episode remains visible and clickable above the bar after scrolling. Captures: `D:\dorigumi\ui-qa-bulk-bottom-390-overlay.png`, `D:\dorigumi\ui-qa-bulk-last-episode-390-overlay.png`. The authenticated production subject page was not captured; the fixture uses the production CSS and matching DOM classes.

The revision was deployed as `release-20260927-ui-bulk-bottom-1337`. Public HTML, JS and CSS returned 200 with the new asset version and expected MIME types. The public stylesheet contains both the bottom bar offset and the selection-mode Dock rule. Production browser checks at 390px and 1440px showed populated pages, no JavaScript errors and no horizontal overflow. Authenticated multi-select on the public site remains untested without an account session.

## Default download source revision

The unreachable AGE notice has been removed from the watch and download-management pages. The watch action menu labels downloads as using DMBUS. From a different playback source, the app automatically downloads the unique exact-title DMBUS match; ambiguous DMBUS search results require a resource choice before creating a job. Existing AGE downloads remain explicitly selectable only where enabled. The local menu fixture rendered from the production CSS at 320px, 390px and 1440px without horizontal overflow or blocked buttons (`D:\dorigumi\ui-qa-download-actions-320.png`, `D:\dorigumi\ui-qa-download-actions-390.png`). No authenticated production download job was created for this QA pass.

This revision was deployed as `release-20260927-ui-dmbus-default-1355`. The public JS/CSS and HTML returned 200 with the new asset version, the frontend bundle includes the DMBUS download action and omits the AGE unreachable notice, and public pages rendered without JavaScript errors or horizontal overflow. The deployed DMBUS search returned one exact title match and 37 episodes in a read-only check.

## Player note removal

The iframe player no longer shows “此播放器仅记录最近打开的集数，暂不支持精确断点续播。” Its load event still saves the last opened episode. Focused player and watch-page tests passed (18 tests), as did typecheck and the production build. The change was deployed as `release-20260927-ui-player-note-1405`; public HTML, versioned JS/CSS and read-only API checks passed, and the deployed bundle omits the note. An authenticated production player screenshot was not inspected.

## Restored watch layout and persistent episode grid

The playback page again follows the original screenshot order: visible actions, player, title and source information, then the complete episode grid. The grid remains below the player at desktop widths; it does not collapse or move into a side column. The mobile toolbar fits three actions per row at 390px and wraps at 320px. A local browser fixture using the built stylesheet checked 320, 390, 768 and 1440px: no document overflow, all 37 episodes present, and the final episode clickable above the floating Dock after scrolling. Captures: `D:\dorigumi\ui-qa-watch-expanded-390.png`, `D:\dorigumi\ui-qa-watch-expanded-390-bottom.png`, `D:\dorigumi\ui-qa-watch-expanded-1440.png`.

This correction was deployed as `release-20260927-ui-watch-expanded-1422`. The 264-test suite passed with one worker, typecheck and production build passed, and public HTML, JS, CSS and read-only API checks passed. Browser checks at 390px and 1440px showed populated public pages without JavaScript errors or horizontal overflow. The authenticated watch page remains verified through focused tests and a representative local browser fixture; no production account session was used.

## Correction: original episode rail with an always-visible full list

The watch page now follows the selected concept's playback order again: title, player, source bar, horizontal quick episode rail, current episode and more-actions card. The complete named episode grid remains rendered below the card at all times; the former expand control is now a static episode count. The floating bottom Dock, bottom-positioned bulk selection actions, DMBUS default download source and previously removed notices retain their latest behavior.

The local fixture using production CSS showed all 37 episodes in both the rail and full grid at 320, 390, 768, 960 and 1440px. The final episode was clickable after scrolling; the page had no horizontal overflow. At 320–768px, episode details appeared below the player; at 960–1440px, they appeared beside it. Captures: `D:\dorigumi\ui-qa-watch-rail-expanded-390.png`, `D:\dorigumi\ui-qa-watch-rail-expanded-390-grid.png`, `D:\dorigumi\ui-qa-watch-rail-expanded-1440.png`.

The 264-test suite passed with one worker, focused watch and CSS tests passed (34 tests), typecheck and production build passed. The release `release-20260927-ui-rail-visible-1453` passed archive hash, service and nginx checks, and the prior release remains intact. Public HTML, JS and CSS returned 200 with the new asset version; read-only recommendations returned 200 and unauthenticated downloads returned the expected 401. Public browser checks at 390px and 1440px rendered populated pages without JavaScript errors or horizontal overflow. The authenticated watch page was not inspected on production; its visual check uses a representative local fixture and behavioral tests.

## Dark Y2K × Miku visual refresh — 2026-10-06

Scope is `src/styles/global.css` only (commit `c7be610`). No component, route, state, API, data or source-order change was made; AGE remains the first playback source and the site keeps its single dark theme.

The stylesheet now defines shared tokens for blue-graphite surfaces, the Miku teal accent, quiet ice/violet/chrome secondaries, chrome rims, radii, shadows, spacing and a digital numeral font stack, and applies them to the shell, Dock, cards, forms, tabs, sheets, source picker, playback, history, downloads and account views. Decoration is CSS/SVG only: a fading grid, twin-tail ribbons with a faint "01", the top-bar edge light, the Dock indicator, heading kickers, section markers and the state-block waveform. None of it carries text or receives pointer events, and it is hidden in forced-colors mode. The logo asset is unchanged; `mix-blend-mode: lighten` dissolves its opaque black box into the top bar.

A local preview rendered the real app shell, pages and stylesheet with fixture data captured from public read-only APIs and mocked authentication, so no production data was written. 25 scenarios were captured at 320, 390 and 1280px before and after the change. In all 75 pairs the DOM order of interactive elements and the Tab focus order were identical, with no horizontal overflow, page errors or touch targets below 44px. The only layout difference is the 15px heading kicker, which shifts content relative to the fixed Dock and sort control at the initial scroll position. Captures and metrics are in `.cache/ui-qa/shots/` (before, after, compare, production); they are not committed.

All 369 tests in 46 files passed with one worker. Typecheck and the production build passed; the built stylesheet (content hash `mcz3gQV7`) rendered identically in a preview build. Deploy Dorigumi run `37348870186` succeeded, and the public site then served `index-mcz3gQV7-cloud-1791221473630.css` with the same content hash. Public HTML, JS and CSS returned 200 with correct MIME types; recommendations returned 200, unauthenticated downloads 401 and an unknown API 404. Edge at 390px and 1280px rendered home, schedule, subject, search, user and the anonymous watch state with a populated root, the new tokens applied, no JavaScript errors and no horizontal overflow.

Residual gap: authenticated production pages (playback, following, history, downloads) were not captured with a real account. They were checked with the local fixture preview, the existing tests and the deploy workflow's native media and resume check.
