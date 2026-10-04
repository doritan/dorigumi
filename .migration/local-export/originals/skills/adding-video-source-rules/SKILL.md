---
name: adding-video-source-rules
description: Use when adding or changing Dorigumi video playback source rules, including user requests like 添加规则, 添加网站, 添加视频源, 新增播放源, 解析规则, Kazumi 规则, or adding a URL to the anime playback source picker.
---

# Adding Video Source Rules

## Core Principle

Add one source as a full playback rule: search, detail episodes, playback resolution, tests, build, deploy, and public verification. Do not add CAPTCHA bypasses, secret-bearing requests, or undocumented auth workarounds.

## Workflow

1. Read project context first: `D:\dorigumi\AGENTS.md`, `dorigumi\functions\_lib\videoSources.ts`, `dorigumi\functions\_lib\videoSources.test.ts`, `dorigumi\src\types\video.ts`, and server/API tests.
2. If the user gives a URL, use internet lookup on the public site itself. Check homepage, robots, search form, example search page, detail page, playback page, and public Ajax endpoints used by the page. Do not login, bypass CAPTCHA, harvest cookies, or defeat anti-bot controls.
3. Decide source placement. Preserve existing user preference: `age` stays first. Keep domestic recommendation text only when the user asks for it or an existing source already has it.
4. Use TDD. Add parser and source-order tests before production code. Run the target test and confirm it fails for the missing rule/function/order.
5. Implement minimally in `functions/_lib/videoSources.ts`:
   - extend `VideoSourceId`;
   - add origin and label constants;
   - whitelist the hostname in `absoluteUrl` when needed;
   - add `parse<Source>SearchResults`, `parse<Source>Episodes`, and playback resolution;
   - register the rule in `rules`.
6. Prefer iframe resolution when the target site has its own public HLS player. Prefer direct `video` only when the returned URL is browser-playable or already follows existing project patterns.
7. Update Node server/API tests when source order changes. Do not update UI unless label, badge, or message behavior changes.
8. Verify:
   - target source test;
   - `vitest run`;
   - `tsc --noEmit`;
   - production build with required `VITE_` frontend env values and a fresh `VITE_ASSET_VERSION`.
9. Auto deploy after verified code changes unless the change is high-risk, destructive, blocked by secrets/config, or the user says not to deploy. Use `dorigumi-deploy` and the AGENTS deployment flow.
10. Publicly verify `https://anime.dorigumi.com/`, `/api/video-sources`, and the new source's episodes/resolve endpoints. Report concrete status codes and counts.

## Parsing Checklist

| Area | What to capture |
| --- | --- |
| Search | stable result container, title, detail URL, cover, optional description |
| Episodes | all episode links, display title, numeric sort, line/source name if present |
| Playback | public page or Ajax path, first usable source, iframe/video kind, referer/header needs |
| Safety | robots/contact clues, CAPTCHA/anti-bot behavior, no secret/cookie dependency |

## Common Mistakes

- Do not treat an internal endpoint as official authorization. Use it only when it is publicly called by the page and does not require bypassing protection.
- Do not parse with a single brittle full-page regex when a smaller repeated item pattern is available.
- Do not forget `server/node-server.test.ts` when source order changes.
- Do not claim deployment success until public API verification confirms the new source appears and resolves playback.
- If deployment yields a black/blank app, use `web-black-screen-troubleshooting` before guessing.
