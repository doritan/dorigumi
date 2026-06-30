# Playback Enlienli Deploy Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to continue this plan. Checkbox state reflects the current implementation status.

**Goal:** Replace the blocked GiriGiri video source with Enlienli, add a playback back button, improve AGE iframe failure messaging, and prepare an Ubuntu-deployable server for the existing API routes.

**Architecture:** Keep AGE first in source order, add Enlienli as a direct-m3u8 source, and retain EACG as the third source. React continues to call `/api/*`; local Cloudflare Pages Functions remain supported, while a small Node server adapter exposes the same route behavior for Ubuntu deployment behind Nginx or PM2.

**Tech Stack:** React, TypeScript, Vite, Vitest, Cloudflare Pages Functions-compatible route handlers, Node HTTP server.

## Task 1: Playback Page Back Button and AGE Error Copy

**Files:**
- `src/pages/WatchPage.tsx`
- `src/pages/WatchPage.test.tsx`
- `src/styles/global.css`

- [x] **Step 1: Write failing tests**
  Added tests for the playback back button and iframe fallback guidance.
- [x] **Step 2: Verify red**
  Verified the focused test failed before implementation.
- [x] **Step 3: Implement minimal UI**
  Added a back button to the subject detail page and clearer iframe guidance for AGE-style site rejection messages.
- [x] **Step 4: Verify green**
  `.\node_modules\.bin\vitest.CMD run src\pages\WatchPage.test.tsx` passed.

## Task 2: Replace GiriGiri With Enlienli Rule

**Files:**
- `src/types/video.ts`
- `functions/_lib/videoSources.ts`
- `functions/_lib/videoSources.test.ts`

- [x] **Step 1: Write failing parser tests**
  Added Enlienli search, episode, and playback URL parser coverage.
- [x] **Step 2: Verify red**
  Verified parser tests failed before Enlienli exports existed.
- [x] **Step 3: Implement Enlienli rule**
  Changed the runtime source set to AGE, Enlienli, and E-ACG in that order.
- [x] **Step 4: Verify green**
  `.\node_modules\.bin\vitest.CMD run functions\_lib\videoSources.test.ts` passed.

## Task 3: Node Server Adapter for Ubuntu Deployment

**Files:**
- `server/node-server.ts`
- `server/node-server.test.ts`
- `vite.server.config.ts`
- `package.json`
- `tsconfig.json`
- `tsconfig.node.json`

- [x] **Step 1: Write a failing server adapter test**
  Added a Node adapter test for `/api/video-sources` order and route reuse.
- [x] **Step 2: Verify red**
  Verified the test failed while `server/node-server.ts` did not exist.
- [x] **Step 3: Implement minimal Node adapter**
  Added a Node HTTP server that reuses existing Pages Function handlers and serves built static assets.
- [x] **Step 4: Verify green**
  Server adapter test and `.\node_modules\.bin\tsc.CMD --noEmit` passed.

## Task 4: Full Verification and Deployment

- [x] **Step 1: Run full test suite**
  `.\node_modules\.bin\vitest.CMD run` passed with 24 test files and 135 tests.
- [x] **Step 2: Build**
  `.\node_modules\.bin\vite.CMD build` and `.\node_modules\.bin\vite.CMD build --config vite.server.config.ts` passed.
- [x] **Step 3: Local server smoke test**
  Built server returned 200 for `/` and JSON 404 for an unknown `/api/*` route.
- [x] **Step 4: Deploy to Ubuntu**
  Deployed release `20260630174206` to `ubuntu@43.160.200.196` under `/home/ubuntu/dorigumi/current`. Node.js 22 and Nginx are installed. `dorigumi.service` is enabled through systemd, and Nginx proxies port 80 to `127.0.0.1:3000`.
