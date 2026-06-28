# Dorigumi Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first usable Dorigumi anime browsing site with Chinese dark UI, Bangumi recommendations/search/schedule/detail pages, playback placeholders, complete uncropped logo rendering, and optional BBCode comment rendering.

**Architecture:** Use React + Vite for a mobile-first SPA and Cloudflare Pages Functions for all Bangumi API access under `/api/*`. Keep Bangumi normalization, sorting, and BBCode parsing in small tested modules so UI pages stay focused and future Supabase work can be added without reshaping phase 1.

**Tech Stack:** React, TypeScript, Vite, React Router, Vitest, Testing Library, Cloudflare Pages Functions, CSS custom properties, Bangumi official APIs.

---

## Execution Notes

The current Codex shell does not have `git` on PATH. Each task still includes commit commands because this plan is meant to be executable in a normal development shell. If Git is still unavailable during execution, skip the commit step and report the changed files after verification.

Network is required for dependency installation and live Bangumi verification. In this Codex environment, commands that install packages or call external APIs need escalation.

## File Structure

Create or modify these files inside `D:\dorigumi\dorigumi`:

```text
package.json
pnpm-lock.yaml
index.html
vite.config.ts
tsconfig.json
tsconfig.node.json
wrangler.toml
public/dorilogo.png
src/main.tsx
src/App.tsx
src/styles/global.css
src/types/anime.ts
src/lib/bangumi/normalize.ts
src/lib/bangumi/sort.ts
src/lib/bangumi/normalize.test.ts
src/lib/bangumi/sort.test.ts
src/lib/bbcode/parse.ts
src/lib/bbcode/BBCodeRenderer.tsx
src/lib/bbcode/parse.test.ts
src/lib/bbcode/BBCodeRenderer.test.tsx
src/api/client.ts
src/hooks/useAsyncResource.ts
src/components/AppShell.tsx
src/components/AnimeCard.tsx
src/components/SortButton.tsx
src/components/StateBlock.tsx
src/pages/HomePage.tsx
src/pages/SearchPage.tsx
src/pages/SchedulePage.tsx
src/pages/SubjectPage.tsx
src/pages/WatchPage.tsx
src/pages/ComingSoonPage.tsx
functions/_lib/bangumi.ts
functions/_lib/http.ts
functions/api/recommendations.ts
functions/api/search.ts
functions/api/schedule.ts
functions/api/subjects/[id].ts
functions/api/subjects/[id]/comments.ts
```

Responsibilities:

- `src/types/anime.ts`: shared frontend/server-safe normalized types.
- `src/lib/bangumi/*`: pure Bangumi normalization and sorting, no network calls.
- `src/lib/bbcode/*`: pure BBCode parsing and safe React rendering.
- `functions/_lib/*`: Cloudflare Function helpers for upstream fetch, cache headers, JSON responses, and safe errors.
- `functions/api/*`: public API routes consumed by the React app.
- `src/api/client.ts`: frontend-only API client for `/api/*`.
- `src/hooks/useAsyncResource.ts`: lightweight loading/error state helper.
- `src/components/*`: reusable UI building blocks.
- `src/pages/*`: route-level views.
- `src/styles/global.css`: design tokens, layout, responsive CSS, and dark theme.

## Task 1: Scaffold React, Vite, Test, And Cloudflare Setup

**Files:**
- Create: `package.json`
- Create: `index.html`
- Create: `vite.config.ts`
- Create: `tsconfig.json`
- Create: `tsconfig.node.json`
- Create: `wrangler.toml`
- Create: `src/main.tsx`
- Create: `src/App.tsx`
- Create: `src/styles/global.css`

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "dorigumi",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "test": "vitest",
    "typecheck": "tsc --noEmit",
    "cf:dev": "wrangler pages dev dist --compatibility-date=2026-06-28"
  },
  "dependencies": {
    "lucide-react": "latest",
    "react": "latest",
    "react-dom": "latest",
    "react-router-dom": "latest"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "latest",
    "@testing-library/jest-dom": "latest",
    "@testing-library/react": "latest",
    "@testing-library/user-event": "latest",
    "@types/node": "latest",
    "@types/react": "latest",
    "@types/react-dom": "latest",
    "@vitejs/plugin-react": "latest",
    "jsdom": "latest",
    "typescript": "latest",
    "vite": "latest",
    "vitest": "latest",
    "wrangler": "latest"
  }
}
```

- [ ] **Step 2: Install dependencies**

Run: `pnpm install`

Expected: `pnpm-lock.yaml` is created and install exits with code 0.

- [ ] **Step 3: Create Vite config**

Create `vite.config.ts`:

```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: []
  }
});
```

- [ ] **Step 4: Create TypeScript configs**

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "allowJs": false,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "strict": true,
    "forceConsistentCasingInFileNames": true,
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "types": ["vitest/globals", "@testing-library/jest-dom", "@cloudflare/workers-types"]
  },
  "include": ["src", "functions", "vite.config.ts"]
}
```

Create `tsconfig.node.json`:

```json
{
  "compilerOptions": {
    "composite": true,
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "allowSyntheticDefaultImports": true,
    "strict": true
  },
  "include": ["vite.config.ts"]
}
```

- [ ] **Step 5: Create app entry files**

Create `index.html`:

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#05080a" />
    <title>Dorigumi</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

Create `src/main.tsx`:

```tsx
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./styles/global.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
```

Create `src/App.tsx`:

```tsx
import { Navigate, Route, Routes } from "react-router-dom";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<main className="app-probe">Dorigumi</main>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
```

Create `src/styles/global.css`:

```css
:root {
  color-scheme: dark;
  font-family:
    Inter, "Noto Sans SC", "Microsoft YaHei", "PingFang SC", system-ui,
    sans-serif;
  background: #05080a;
  color: #f3f7f8;
  --bg: #05080a;
  --surface: #10161a;
  --surface-2: #172027;
  --border: rgba(255, 255, 255, 0.1);
  --text: #f3f7f8;
  --muted: #9baab3;
  --brand: #28d6d0;
  --brand-strong: #39f2ec;
  --danger: #ff6b8a;
  --warning: #ffc857;
  --radius: 8px;
}

* {
  box-sizing: border-box;
}

html,
body,
#root {
  min-height: 100%;
  margin: 0;
}

body {
  min-width: 320px;
  background: var(--bg);
  color: var(--text);
}

button,
input {
  font: inherit;
}

button {
  color: inherit;
}

a {
  color: inherit;
}

.app-probe {
  min-height: 100vh;
  display: grid;
  place-items: center;
  color: var(--brand);
}
```

- [ ] **Step 6: Create Cloudflare config**

Create `wrangler.toml`:

```toml
name = "dorigumi"
compatibility_date = "2026-06-28"
pages_build_output_dir = "dist"
```

- [ ] **Step 7: Verify scaffold**

Run: `pnpm typecheck`

Expected: command exits 0.

Run: `pnpm build`

Expected: Vite creates `dist` and exits 0.

- [ ] **Step 8: Commit**

```bash
git add package.json pnpm-lock.yaml index.html vite.config.ts tsconfig.json tsconfig.node.json wrangler.toml src/main.tsx src/App.tsx src/styles/global.css
git commit -m "chore: scaffold dorigumi app"
```

## Task 2: Add Shared Anime Types And Bangumi Normalizers

**Files:**
- Create: `src/types/anime.ts`
- Create: `src/lib/bangumi/normalize.test.ts`
- Create: `src/lib/bangumi/normalize.ts`

- [ ] **Step 1: Create failing normalization tests**

Create `src/lib/bangumi/normalize.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { normalizeSubject, normalizeEpisode, normalizeCharacter } from "./normalize";

describe("Bangumi normalization", () => {
  it("normalizes subject cards with Chinese title fallback and heat", () => {
    const card = normalizeSubject({
      id: 975,
      name: "ONE PIECE",
      name_cn: "航海王",
      date: "1999-10-20",
      images: { large: "large.jpg", common: "common.jpg", grid: "grid.jpg" },
      rating: { score: 8.3, rank: 105, total: 14522 },
      collection: { wish: 1, doing: 15830, collect: 2, on_hold: 3, dropped: 4 },
      tags: [{ name: "热血" }, { name: "冒险" }],
      summary: "海贼王简介"
    });

    expect(card).toEqual({
      id: 975,
      title: "航海王",
      originalTitle: "ONE PIECE",
      cover: "large.jpg",
      date: "1999-10-20",
      score: 8.3,
      rank: 105,
      heat: 15840,
      summary: "海贼王简介",
      tags: ["热血", "冒险"]
    });
  });

  it("uses original name when Chinese title is empty", () => {
    const card = normalizeSubject({ id: 1, name: "Test", name_cn: "", images: {} });

    expect(card.title).toBe("Test");
    expect(card.cover).toBe("");
  });

  it("normalizes episodes", () => {
    expect(normalizeEpisode({ id: 12, sort: 3, name: "EP3", name_cn: "第三集", airdate: "2026-04-01" })).toEqual({
      id: 12,
      sort: 3,
      name: "EP3",
      nameCn: "第三集",
      airdate: "2026-04-01"
    });
  });

  it("normalizes character previews", () => {
    expect(normalizeCharacter({ id: 8, name: "路飞", relation: "主角", images: { grid: "luffy.jpg" } })).toEqual({
      id: 8,
      name: "路飞",
      relation: "主角",
      image: "luffy.jpg"
    });
  });
});
```

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm test -- --run src/lib/bangumi/normalize.test.ts`

Expected: FAIL because `src/lib/bangumi/normalize.ts` does not exist.

- [ ] **Step 3: Create normalized types**

Create `src/types/anime.ts`:

```ts
export type SortMode = "match" | "heat" | "score";

export type AnimeCard = {
  id: number;
  title: string;
  originalTitle: string;
  cover: string;
  date?: string;
  score?: number;
  rank?: number;
  heat?: number;
  summary?: string;
  tags: string[];
};

export type Episode = {
  id: number;
  sort: number;
  name: string;
  nameCn?: string;
  airdate?: string;
};

export type CharacterPreview = {
  id: number;
  name: string;
  relation?: string;
  image?: string;
};

export type AnimeDetail = AnimeCard & {
  platform?: string;
  totalEpisodes?: number;
  episodes: Episode[];
  characters: CharacterPreview[];
  collection?: {
    wish: number;
    doing: number;
    collect: number;
    onHold: number;
    dropped: number;
  };
};

export type ScheduleDay = {
  weekday: {
    id: number;
    cn: string;
    en?: string;
    ja?: string;
  };
  items: AnimeCard[];
};
```

- [ ] **Step 4: Create normalization implementation**

Create `src/lib/bangumi/normalize.ts`:

```ts
import type { AnimeCard, CharacterPreview, Episode } from "../../types/anime";

type AnyRecord = Record<string, unknown>;

function asRecord(value: unknown): AnyRecord {
  return value && typeof value === "object" ? (value as AnyRecord) : {};
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function firstImage(images: AnyRecord): string {
  return (
    asString(images.large) ??
    asString(images.common) ??
    asString(images.medium) ??
    asString(images.grid) ??
    asString(images.small) ??
    ""
  );
}

function collectionHeat(collection: AnyRecord): number | undefined {
  const wish = asNumber(collection.wish) ?? 0;
  const doing = asNumber(collection.doing) ?? 0;
  const collect = asNumber(collection.collect) ?? 0;
  const onHold = asNumber(collection.on_hold) ?? 0;
  const dropped = asNumber(collection.dropped) ?? 0;
  const total = wish + doing + collect + onHold + dropped;
  return total > 0 ? total : undefined;
}

export function normalizeSubject(raw: unknown): AnimeCard {
  const subject = asRecord(raw);
  const images = asRecord(subject.images);
  const rating = asRecord(subject.rating);
  const collection = asRecord(subject.collection);
  const rawTags = Array.isArray(subject.tags) ? subject.tags : [];
  const originalTitle = asString(subject.name) ?? "";
  const title = asString(subject.name_cn) ?? originalTitle;

  return {
    id: asNumber(subject.id) ?? 0,
    title,
    originalTitle,
    cover: firstImage(images),
    date: asString(subject.date) ?? asString(subject.air_date),
    score: asNumber(rating.score) ?? asNumber(subject.score),
    rank: asNumber(rating.rank) ?? asNumber(subject.rank),
    heat: collectionHeat(collection) ?? asNumber(subject.collection_total),
    summary: asString(subject.summary) ?? asString(subject.short_summary),
    tags: rawTags
      .map((tag) => asString(asRecord(tag).name))
      .filter((tag): tag is string => Boolean(tag))
  };
}

export function normalizeEpisode(raw: unknown): Episode {
  const episode = asRecord(raw);
  return {
    id: asNumber(episode.id) ?? 0,
    sort: asNumber(episode.sort) ?? asNumber(episode.ep) ?? 0,
    name: asString(episode.name) ?? "",
    nameCn: asString(episode.name_cn),
    airdate: asString(episode.airdate)
  };
}

export function normalizeCharacter(raw: unknown): CharacterPreview {
  const character = asRecord(raw);
  const images = asRecord(character.images);
  return {
    id: asNumber(character.id) ?? 0,
    name: asString(character.name) ?? "",
    relation: asString(character.relation),
    image: firstImage(images) || undefined
  };
}
```

- [ ] **Step 5: Run tests and verify pass**

Run: `pnpm test -- --run src/lib/bangumi/normalize.test.ts`

Expected: PASS for 4 tests.

- [ ] **Step 6: Commit**

```bash
git add src/types/anime.ts src/lib/bangumi/normalize.ts src/lib/bangumi/normalize.test.ts
git commit -m "feat: normalize bangumi data"
```

## Task 3: Add Sorting And Recommendation Scoring

**Files:**
- Create: `src/lib/bangumi/sort.test.ts`
- Create: `src/lib/bangumi/sort.ts`

- [ ] **Step 1: Create failing sort tests**

Create `src/lib/bangumi/sort.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { AnimeCard, SortMode } from "../../types/anime";
import { scoreRecommendation, sortAnimeCards } from "./sort";

const cards: AnimeCard[] = [
  { id: 1, title: "A", originalTitle: "A", cover: "a.jpg", heat: 100, score: 9, tags: [], date: "2026-04-01" },
  { id: 2, title: "B", originalTitle: "B", cover: "b.jpg", heat: 500, score: 6, tags: [], date: "2026-04-10" },
  { id: 3, title: "C", originalTitle: "C", cover: "c.jpg", heat: 250, score: 8, tags: [], date: "2025-10-01" }
];

describe("Bangumi sorting", () => {
  it("sorts by heat", () => {
    expect(sortAnimeCards(cards, "heat").map((card) => card.id)).toEqual([2, 3, 1]);
  });

  it("sorts by score", () => {
    expect(sortAnimeCards(cards, "score").map((card) => card.id)).toEqual([1, 3, 2]);
  });

  it("keeps match order unchanged", () => {
    expect(sortAnimeCards(cards, "match").map((card) => card.id)).toEqual([1, 2, 3]);
  });

  it("scores recent, hot, well-rated recommendations higher", () => {
    const recentHot = scoreRecommendation(cards[1], new Date("2026-04-20T00:00:00Z"));
    const oldGood = scoreRecommendation(cards[2], new Date("2026-04-20T00:00:00Z"));

    expect(recentHot).toBeGreaterThan(oldGood);
  });

  it("accepts every declared sort mode", () => {
    const modes: SortMode[] = ["match", "heat", "score"];
    expect(modes.map((mode) => sortAnimeCards(cards, mode).length)).toEqual([3, 3, 3]);
  });
});
```

- [ ] **Step 2: Run tests and verify failure**

Run: `pnpm test -- --run src/lib/bangumi/sort.test.ts`

Expected: FAIL because `src/lib/bangumi/sort.ts` does not exist.

- [ ] **Step 3: Create sorting implementation**

Create `src/lib/bangumi/sort.ts`:

```ts
import type { AnimeCard, SortMode } from "../../types/anime";

function byNumberDesc(getValue: (card: AnimeCard) => number | undefined) {
  return (left: AnimeCard, right: AnimeCard) => {
    const leftValue = getValue(left) ?? -1;
    const rightValue = getValue(right) ?? -1;
    return rightValue - leftValue;
  };
}

export function sortAnimeCards(cards: AnimeCard[], mode: SortMode): AnimeCard[] {
  const copy = [...cards];
  if (mode === "heat") return copy.sort(byNumberDesc((card) => card.heat));
  if (mode === "score") return copy.sort(byNumberDesc((card) => card.score));
  return copy;
}

export function scoreRecommendation(card: AnimeCard, now = new Date()): number {
  const heat = Math.log10((card.heat ?? 0) + 1) * 18;
  const score = (card.score ?? 0) * 8;
  const dateValue = card.date ? Date.parse(card.date) : Number.NaN;
  const daysSinceAir = Number.isNaN(dateValue)
    ? 365
    : Math.abs(now.getTime() - dateValue) / 86_400_000;
  const recency = Math.max(0, 40 - Math.min(daysSinceAir, 365) / 9);
  const coverBonus = card.cover ? 8 : 0;
  return heat + score + recency + coverBonus;
}

export function sortRecommendations(cards: AnimeCard[], now = new Date()): AnimeCard[] {
  return [...cards].sort((left, right) => scoreRecommendation(right, now) - scoreRecommendation(left, now));
}
```

- [ ] **Step 4: Run tests and verify pass**

Run: `pnpm test -- --run src/lib/bangumi/sort.test.ts`

Expected: PASS for 5 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/bangumi/sort.ts src/lib/bangumi/sort.test.ts
git commit -m "feat: sort bangumi anime cards"
```

## Task 4: Add Cloudflare Function Helpers

**Files:**
- Create: `functions/_lib/http.ts`
- Create: `functions/_lib/bangumi.ts`

- [ ] **Step 1: Create HTTP helper**

Create `functions/_lib/http.ts`:

```ts
export type JsonValue = Record<string, unknown> | unknown[];

export function json(data: JsonValue, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function apiError(message: string, status = 500): Response {
  return json({ error: { message } }, { status });
}

export function cacheHeaders(seconds: number): Headers {
  return new Headers({
    "cache-control": `public, max-age=${seconds}`
  });
}

export function readSearchParam(request: Request, key: string): string {
  return new URL(request.url).searchParams.get(key)?.trim() ?? "";
}
```

- [ ] **Step 2: Create Bangumi fetch helper**

Create `functions/_lib/bangumi.ts`:

```ts
const BANGUMI_BASE = "https://api.bgm.tv";

type BangumiEnv = {
  BANGUMI_TOKEN?: string;
};

export async function bangumiFetch(path: string, init: RequestInit = {}, env: BangumiEnv = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  headers.set("user-agent", "dorigumi/0.1 (https://github.com/tianranxiaowang/dorigumi)");

  if (env.BANGUMI_TOKEN) {
    headers.set("authorization", `Bearer ${env.BANGUMI_TOKEN}`);
  }

  const response = await fetch(`${BANGUMI_BASE}${path}`, {
    ...init,
    headers
  });

  if (!response.ok) {
    throw new Error(`Bangumi request failed: ${response.status}`);
  }

  return response.json();
}

export function asPagedData(raw: unknown): unknown[] {
  if (raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown }).data)) {
    return (raw as { data: unknown[] }).data;
  }
  return [];
}
```

- [ ] **Step 3: Typecheck helpers**

Run: `pnpm typecheck`

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add functions/_lib/http.ts functions/_lib/bangumi.ts
git commit -m "feat: add cloudflare api helpers"
```

## Task 5: Add Bangumi API Routes

**Files:**
- Create: `functions/api/recommendations.ts`
- Create: `functions/api/search.ts`
- Create: `functions/api/schedule.ts`
- Create: `functions/api/subjects/[id].ts`
- Create: `functions/api/subjects/[id]/comments.ts`

- [ ] **Step 1: Create recommendations route**

Create `functions/api/recommendations.ts`:

```ts
import { bangumiFetch, asPagedData } from "../_lib/bangumi";
import { apiError, cacheHeaders, json } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortRecommendations } from "../../src/lib/bangumi/sort";

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ env }) => {
  try {
    const raw = await bangumiFetch("/v0/subjects?type=2&sort=date&limit=60", {}, env);
    const items = sortRecommendations(asPagedData(raw).map(normalizeSubject))
      .filter((item) => item.id > 0 && item.cover)
      .slice(0, 36);
    return json({ data: items }, { headers: cacheHeaders(1800) });
  } catch {
    return apiError("推荐番剧加载失败，请稍后重试。", 502);
  }
};
```

- [ ] **Step 2: Create search route**

Create `functions/api/search.ts`:

```ts
import { bangumiFetch, asPagedData } from "../_lib/bangumi";
import { apiError, cacheHeaders, json, readSearchParam } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import type { SortMode } from "../../src/types/anime";

function normalizeSort(value: string): SortMode {
  return value === "heat" || value === "score" || value === "match" ? value : "match";
}

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ request, env }) => {
  const q = readSearchParam(request, "q");
  const sort = normalizeSort(readSearchParam(request, "sort"));

  if (!q) {
    return json({ data: [] }, { headers: cacheHeaders(300) });
  }

  try {
    const raw = await bangumiFetch(`/v0/search/subjects?limit=40`, {
      method: "POST",
      body: JSON.stringify({
        keyword: q,
        sort,
        filter: { type: [2] }
      }),
      headers: { "content-type": "application/json" }
    }, env);
    const items = sortAnimeCards(asPagedData(raw).map(normalizeSubject), sort);
    return json({ data: items }, { headers: cacheHeaders(300) });
  } catch {
    return apiError("搜索失败，请稍后重试。", 502);
  }
};
```

- [ ] **Step 3: Create schedule route**

Create `functions/api/schedule.ts`:

```ts
import { bangumiFetch } from "../_lib/bangumi";
import { apiError, cacheHeaders, json, readSearchParam } from "../_lib/http";
import { normalizeSubject } from "../../src/lib/bangumi/normalize";
import { sortAnimeCards } from "../../src/lib/bangumi/sort";
import type { ScheduleDay, SortMode } from "../../src/types/anime";

function normalizeSort(value: string): SortMode {
  return value === "heat" || value === "score" || value === "match" ? value : "match";
}

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ request, env }) => {
  const weekday = Number(readSearchParam(request, "weekday"));
  const sort = normalizeSort(readSearchParam(request, "sort"));

  try {
    const raw = await bangumiFetch("/calendar", {}, env);
    const days = Array.isArray(raw) ? raw : [];
    const normalized: ScheduleDay[] = days.map((day) => {
      const record = day as { weekday?: { id?: number; cn?: string; en?: string; ja?: string }; items?: unknown[] };
      return {
        weekday: {
          id: record.weekday?.id ?? 0,
          cn: record.weekday?.cn ?? "",
          en: record.weekday?.en,
          ja: record.weekday?.ja
        },
        items: sortAnimeCards((record.items ?? []).map(normalizeSubject), sort)
      };
    });

    const filtered = weekday ? normalized.filter((day) => day.weekday.id === weekday) : normalized;
    return json({ data: filtered }, { headers: cacheHeaders(1800) });
  } catch {
    return apiError("时间表加载失败，请稍后重试。", 502);
  }
};
```

- [ ] **Step 4: Create subject detail route**

Create `functions/api/subjects/[id].ts`:

```ts
import { bangumiFetch, asPagedData } from "../../_lib/bangumi";
import { apiError, cacheHeaders, json } from "../../_lib/http";
import { normalizeCharacter, normalizeEpisode, normalizeSubject } from "../../../src/lib/bangumi/normalize";
import type { AnimeDetail } from "../../../src/types/anime";

export const onRequestGet: PagesFunction<{ BANGUMI_TOKEN?: string }> = async ({ params, env }) => {
  const id = String(params.id ?? "");
  if (!/^\d+$/.test(id)) return apiError("番剧 ID 无效。", 400);

  try {
    const [subjectRaw, episodesRaw, charactersRaw] = await Promise.all([
      bangumiFetch(`/v0/subjects/${id}`, {}, env),
      bangumiFetch(`/v0/episodes?subject_id=${id}&type=0&limit=200`, {}, env),
      bangumiFetch(`/v0/subjects/${id}/characters`, {}, env).catch(() => [])
    ]);

    const subject = normalizeSubject(subjectRaw);
    const subjectRecord = subjectRaw as { platform?: string; total_episodes?: number; collection?: Record<string, number> };
    const detail: AnimeDetail = {
      ...subject,
      platform: subjectRecord.platform,
      totalEpisodes: subjectRecord.total_episodes,
      episodes: asPagedData(episodesRaw).map(normalizeEpisode).sort((left, right) => left.sort - right.sort),
      characters: (Array.isArray(charactersRaw) ? charactersRaw : []).map(normalizeCharacter).filter((character) => character.id),
      collection: subjectRecord.collection
        ? {
            wish: subjectRecord.collection.wish ?? 0,
            doing: subjectRecord.collection.doing ?? 0,
            collect: subjectRecord.collection.collect ?? 0,
            onHold: subjectRecord.collection.on_hold ?? 0,
            dropped: subjectRecord.collection.dropped ?? 0
          }
        : undefined
    };

    return json({ data: detail }, { headers: cacheHeaders(900) });
  } catch {
    return apiError("番剧详情加载失败，请稍后重试。", 502);
  }
};
```

- [ ] **Step 5: Create optional comments route**

Create `functions/api/subjects/[id]/comments.ts`:

```ts
import { cacheHeaders, json } from "../../../_lib/http";

export const onRequestGet: PagesFunction = async () => {
  return json({ data: [] }, { headers: cacheHeaders(300) });
};
```

This route intentionally returns an empty list until a stable Bangumi subject comments source is confirmed. The UI must hide the comments section when `data` is empty.

- [ ] **Step 6: Typecheck API routes**

Run: `pnpm typecheck`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add functions/api functions/_lib src/lib/bangumi src/types/anime.ts
git commit -m "feat: add bangumi api routes"
```

## Task 6: Add Frontend API Client And Async Hook

**Files:**
- Create: `src/api/client.ts`
- Create: `src/hooks/useAsyncResource.ts`

- [ ] **Step 1: Create API client**

Create `src/api/client.ts`:

```ts
import type { AnimeCard, AnimeDetail, ScheduleDay, SortMode } from "../types/anime";

type ApiEnvelope<T> = { data: T };

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error("request failed");
  const payload = (await response.json()) as ApiEnvelope<T>;
  return payload.data;
}

export function getRecommendations(): Promise<AnimeCard[]> {
  return getJson<AnimeCard[]>("/api/recommendations");
}

export function searchAnime(q: string, sort: SortMode): Promise<AnimeCard[]> {
  const params = new URLSearchParams({ q, sort });
  return getJson<AnimeCard[]>(`/api/search?${params}`);
}

export function getSchedule(weekday: number | null, sort: SortMode): Promise<ScheduleDay[]> {
  const params = new URLSearchParams({ sort });
  if (weekday) params.set("weekday", String(weekday));
  return getJson<ScheduleDay[]>(`/api/schedule?${params}`);
}

export function getSubject(id: string): Promise<AnimeDetail> {
  return getJson<AnimeDetail>(`/api/subjects/${id}`);
}
```

- [ ] **Step 2: Create async hook**

Create `src/hooks/useAsyncResource.ts`:

```ts
import { useEffect, useState, type DependencyList } from "react";

type AsyncState<T> =
  | { status: "loading"; data: null; error: null }
  | { status: "success"; data: T; error: null }
  | { status: "error"; data: null; error: Error };

export function useAsyncResource<T>(load: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ status: "loading", data: null, error: null });

  useEffect(() => {
    let active = true;
    setState({ status: "loading", data: null, error: null });
    load()
      .then((data) => {
        if (active) setState({ status: "success", data, error: null });
      })
      .catch((error: Error) => {
        if (active) setState({ status: "error", data: null, error });
      });
    return () => {
      active = false;
    };
  }, deps);

  return state;
}
```

- [ ] **Step 3: Typecheck**

Run: `pnpm typecheck`

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/api/client.ts src/hooks/useAsyncResource.ts
git commit -m "feat: add frontend api client"
```

## Task 7: Add App Shell And Shared UI Components

**Files:**
- Modify: `src/App.tsx`
- Create: `src/components/AppShell.tsx`
- Create: `src/components/AnimeCard.tsx`
- Create: `src/components/SortButton.tsx`
- Create: `src/components/StateBlock.tsx`
- Modify: `src/styles/global.css`
- Create: `public/dorilogo.png`

- [ ] **Step 1: Copy logo asset**

Run: `Copy-Item -LiteralPath 'D:\dorigumi\dorilogo.png' -Destination 'D:\dorigumi\dorigumi\public\dorilogo.png' -Force`

Expected: `public/dorilogo.png` exists and its file size is greater than 0.

- [ ] **Step 2: Create shell component**

Create `src/components/AppShell.tsx`:

```tsx
import { CalendarDays, Search, User, Tv } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";

export function AppShell() {
  const navigate = useNavigate();

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar__spacer" />
        <button className="logo-button" onClick={() => navigate("/")} aria-label="返回推荐页">
          <img src="/dorilogo.png" alt="Dorigumi" className="site-logo" />
        </button>
        <nav className="top-actions" aria-label="顶部操作">
          <button className="icon-button" onClick={() => navigate("/search")} aria-label="搜索番剧">
            <Search size={22} />
          </button>
          <button className="icon-button" onClick={() => navigate("/user")} aria-label="用户">
            <User size={22} />
          </button>
        </nav>
      </header>
      <div className="page-frame">
        <Outlet />
      </div>
      <nav className="bottom-nav" aria-label="主导航">
        <NavLink to="/" end>
          <Tv size={20} />
          <span>推荐</span>
        </NavLink>
        <NavLink to="/schedule">
          <CalendarDays size={20} />
          <span>时间表</span>
        </NavLink>
        <NavLink to="/following">
          <User size={20} />
          <span>追番</span>
        </NavLink>
      </nav>
    </div>
  );
}
```

- [ ] **Step 3: Create shared components**

Create `src/components/AnimeCard.tsx`:

```tsx
import { Link } from "react-router-dom";
import type { AnimeCard as AnimeCardType } from "../types/anime";

export function AnimeCard({ anime }: { anime: AnimeCardType }) {
  return (
    <Link className="anime-card" to={`/subject/${anime.id}`} aria-label={`查看${anime.title}`}>
      <div className="anime-card__cover">
        {anime.cover ? <img src={anime.cover} alt={anime.title} loading="lazy" /> : <span>暂无封面</span>}
      </div>
      <strong>{anime.title}</strong>
      <div className="anime-card__meta">
        <span>评分 {anime.score ? anime.score.toFixed(1) : "暂无"}</span>
        <span>热度 {anime.heat ?? 0}</span>
      </div>
    </Link>
  );
}
```

Create `src/components/SortButton.tsx`:

```tsx
import type { SortMode } from "../types/anime";

const labels: Record<SortMode, string> = {
  match: "匹配程度",
  heat: "热度",
  score: "评分"
};

export function SortButton({ value, onChange }: { value: SortMode; onChange: (value: SortMode) => void }) {
  return (
    <label className="sort-control">
      <span>排序方式</span>
      <select value={value} onChange={(event) => onChange(event.target.value as SortMode)}>
        <option value="match">{labels.match}</option>
        <option value="heat">{labels.heat}</option>
        <option value="score">{labels.score}</option>
      </select>
    </label>
  );
}
```

Create `src/components/StateBlock.tsx`:

```tsx
export function StateBlock({ title, detail }: { title: string; detail?: string }) {
  return (
    <section className="state-block">
      <h1>{title}</h1>
      {detail ? <p>{detail}</p> : null}
    </section>
  );
}
```

- [ ] **Step 4: Wire shell into App**

Modify `src/App.tsx`:

```tsx
import { Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { StateBlock } from "./components/StateBlock";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="*" element={<StateBlock title="页面开发中" detail="下一步接入推荐、搜索、时间表和详情页面。" />} />
      </Route>
    </Routes>
  );
}
```

This keeps Task 7 typecheckable. Full page routes are added in Task 8 after the page files exist.

- [ ] **Step 5: Add shell CSS**

Append to `src/styles/global.css`:

```css
.app-shell {
  min-height: 100vh;
  padding: 82px 0 82px;
}

.top-bar {
  position: fixed;
  inset: 0 0 auto;
  z-index: 20;
  height: 74px;
  display: grid;
  grid-template-columns: 1fr minmax(140px, 360px) 1fr;
  align-items: center;
  padding: 8px 14px;
  background: rgba(5, 8, 10, 0.92);
  border-bottom: 1px solid var(--border);
  backdrop-filter: blur(14px);
}

.logo-button,
.icon-button {
  border: 0;
  background: transparent;
  cursor: pointer;
}

.logo-button {
  min-width: 0;
  height: 58px;
  padding: 0;
}

.site-logo {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.top-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.icon-button {
  width: 42px;
  height: 42px;
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
}

.icon-button:hover,
.bottom-nav a.active {
  background: rgba(40, 214, 208, 0.16);
  color: var(--brand-strong);
}

.page-frame {
  width: min(1180px, calc(100% - 28px));
  margin: 0 auto;
}

.bottom-nav {
  position: fixed;
  inset: auto 0 0;
  z-index: 20;
  height: 70px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  background: rgba(5, 8, 10, 0.94);
  border-top: 1px solid var(--border);
  backdrop-filter: blur(14px);
}

.bottom-nav a {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 3px;
  color: var(--muted);
  text-decoration: none;
  font-size: 12px;
}

.anime-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.anime-card {
  display: grid;
  gap: 8px;
  color: var(--text);
  text-decoration: none;
}

.anime-card__cover {
  aspect-ratio: 3 / 4;
  overflow: hidden;
  border-radius: var(--radius);
  background: var(--surface-2);
}

.anime-card__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.anime-card strong {
  min-height: 2.6em;
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  font-size: 14px;
  line-height: 1.3;
}

.anime-card__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
}

.sort-control {
  position: fixed;
  right: 18px;
  bottom: 88px;
  z-index: 19;
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.3);
}

.sort-control span {
  color: var(--muted);
  font-size: 12px;
}

.sort-control select {
  border: 0;
  background: transparent;
  color: var(--text);
}

.state-block {
  min-height: 50vh;
  display: grid;
  place-content: center;
  gap: 8px;
  text-align: center;
}

.state-block h1 {
  margin: 0;
  font-size: clamp(24px, 6vw, 42px);
}

.state-block p {
  margin: 0;
  color: var(--muted);
}

@media (min-width: 700px) {
  .anime-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (min-width: 1040px) {
  .anime-grid {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

@media (orientation: landscape) and (max-height: 520px) {
  .app-shell {
    padding-top: 58px;
  }

  .top-bar {
    height: 54px;
  }

  .logo-button {
    height: 42px;
  }
}
```

- [ ] **Step 6: Typecheck shell**

Run: `pnpm typecheck`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add public/dorilogo.png src/App.tsx src/components src/styles/global.css
git commit -m "feat: add dorigumi app shell"
```

## Task 8: Add Pages And Core Browsing Flow

**Files:**
- Create: `src/pages/HomePage.tsx`
- Create: `src/pages/SearchPage.tsx`
- Create: `src/pages/SchedulePage.tsx`
- Create: `src/pages/SubjectPage.tsx`
- Create: `src/pages/WatchPage.tsx`
- Create: `src/pages/ComingSoonPage.tsx`
- Modify: `src/App.tsx`
- Modify: `src/styles/global.css`

- [ ] **Step 1: Create homepage**

Create `src/pages/HomePage.tsx`:

```tsx
import { getRecommendations } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { StateBlock } from "../components/StateBlock";
import { useAsyncResource } from "../hooks/useAsyncResource";

export function HomePage() {
  const state = useAsyncResource(getRecommendations, []);

  if (state.status === "loading") return <StateBlock title="加载中" detail="正在获取推荐番剧" />;
  if (state.status === "error") return <StateBlock title="加载失败，请重试" detail="Bangumi 数据暂时不可用" />;

  return (
    <main className="page-stack">
      <header className="page-heading">
        <h1>推荐</h1>
        <p>当前热门与近期放送番剧</p>
      </header>
      <section className="anime-grid">
        {state.data.map((anime) => (
          <AnimeCard anime={anime} key={anime.id} />
        ))}
      </section>
    </main>
  );
}
```

- [ ] **Step 2: Create search page**

Create `src/pages/SearchPage.tsx`:

```tsx
import { FormEvent, useState } from "react";
import { searchAnime } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { SortButton } from "../components/SortButton";
import { StateBlock } from "../components/StateBlock";
import type { AnimeCard as AnimeCardType, SortMode } from "../types/anime";

export function SearchPage() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("match");
  const [results, setResults] = useState<AnimeCardType[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");

  async function runSearch(nextSort = sort) {
    if (!query.trim()) return;
    setStatus("loading");
    try {
      setResults(await searchAnime(query.trim(), nextSort));
      setStatus("success");
    } catch {
      setStatus("error");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void runSearch();
  }

  function changeSort(value: SortMode) {
    setSort(value);
    if (query.trim()) void runSearch(value);
  }

  return (
    <main className="page-stack">
      <form className="search-panel" onSubmit={submit}>
        <label htmlFor="anime-search">搜索番剧</label>
        <input
          id="anime-search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="输入番名后按回车搜索"
        />
      </form>
      {status === "idle" ? <StateBlock title="搜索番剧" detail="输入番名后按回车搜索" /> : null}
      {status === "loading" ? <StateBlock title="加载中" detail="正在搜索 Bangumi" /> : null}
      {status === "error" ? <StateBlock title="加载失败，请重试" /> : null}
      {status === "success" && results.length === 0 ? <StateBlock title="暂无结果" /> : null}
      {results.length > 0 ? (
        <section className="anime-grid">
          {results.map((anime) => (
            <AnimeCard anime={anime} key={anime.id} />
          ))}
        </section>
      ) : null}
      <SortButton value={sort} onChange={changeSort} />
    </main>
  );
}
```

- [ ] **Step 3: Create schedule page**

Create `src/pages/SchedulePage.tsx`:

```tsx
import { useState } from "react";
import { getSchedule } from "../api/client";
import { AnimeCard } from "../components/AnimeCard";
import { SortButton } from "../components/SortButton";
import { StateBlock } from "../components/StateBlock";
import { useAsyncResource } from "../hooks/useAsyncResource";
import type { SortMode } from "../types/anime";

const weekdays = [
  { id: 1, label: "周一" },
  { id: 2, label: "周二" },
  { id: 3, label: "周三" },
  { id: 4, label: "周四" },
  { id: 5, label: "周五" },
  { id: 6, label: "周六" },
  { id: 7, label: "周日" }
];

export function SchedulePage() {
  const today = new Date().getDay() || 7;
  const [weekday, setWeekday] = useState(today);
  const [sort, setSort] = useState<SortMode>("heat");
  const state = useAsyncResource(() => getSchedule(weekday, sort), [weekday, sort]);
  const items = state.status === "success" ? state.data[0]?.items ?? [] : [];

  return (
    <main className="page-stack">
      <header className="page-heading">
        <h1>时间表</h1>
        <p>查看本周更新番剧</p>
      </header>
      <nav className="weekday-tabs" aria-label="星期">
        {weekdays.map((day) => (
          <button key={day.id} className={day.id === weekday ? "active" : ""} onClick={() => setWeekday(day.id)}>
            {day.label}
          </button>
        ))}
      </nav>
      {state.status === "loading" ? <StateBlock title="加载中" detail="正在读取时间表" /> : null}
      {state.status === "error" ? <StateBlock title="加载失败，请重试" /> : null}
      {state.status === "success" && items.length === 0 ? <StateBlock title="暂无更新" /> : null}
      {items.length > 0 ? (
        <section className="anime-grid">
          {items.map((anime) => (
            <AnimeCard anime={anime} key={anime.id} />
          ))}
        </section>
      ) : null}
      <SortButton value={sort} onChange={setSort} />
    </main>
  );
}
```

- [ ] **Step 4: Create detail and watch pages**

Create `src/pages/SubjectPage.tsx`:

```tsx
import { Link, useParams } from "react-router-dom";
import { getSubject } from "../api/client";
import { StateBlock } from "../components/StateBlock";
import { useAsyncResource } from "../hooks/useAsyncResource";

export function SubjectPage() {
  const { id = "" } = useParams();
  const state = useAsyncResource(() => getSubject(id), [id]);

  if (state.status === "loading") return <StateBlock title="加载中" detail="正在读取番剧详情" />;
  if (state.status === "error") return <StateBlock title="加载失败，请重试" />;

  const anime = state.data;
  return (
    <main className="page-stack subject-page">
      <section className="subject-hero">
        <div className="subject-cover">
          {anime.cover ? <img src={anime.cover} alt={anime.title} /> : <span>暂无封面</span>}
        </div>
        <div className="subject-info">
          <h1>{anime.title}</h1>
          {anime.originalTitle && anime.originalTitle !== anime.title ? <p>{anime.originalTitle}</p> : null}
          <div className="subject-meta">
            <span>评分 {anime.score ? anime.score.toFixed(1) : "暂无"}</span>
            <span>排名 {anime.rank ?? "暂无"}</span>
            <span>热度 {anime.heat ?? 0}</span>
          </div>
          <p className="summary">{anime.summary || "暂无简介"}</p>
        </div>
      </section>

      <section className="detail-section">
        <h2>集数</h2>
        <div className="episode-grid">
          {anime.episodes.map((episode) => (
            <Link to={`/watch/${anime.id}/${episode.id}`} key={episode.id}>
              {episode.sort}. {episode.nameCn || episode.name || "未命名"}
            </Link>
          ))}
        </div>
      </section>

      {anime.tags.length ? (
        <section className="detail-section">
          <h2>标签</h2>
          <div className="tag-list">{anime.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
        </section>
      ) : null}

      {anime.characters.length ? (
        <section className="detail-section">
          <h2>角色</h2>
          <div className="character-grid">
            {anime.characters.slice(0, 12).map((character) => (
              <article key={character.id}>
                {character.image ? <img src={character.image} alt={character.name} /> : null}
                <strong>{character.name}</strong>
                {character.relation ? <span>{character.relation}</span> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
```

Create `src/pages/WatchPage.tsx`:

```tsx
import { useParams } from "react-router-dom";
import { StateBlock } from "../components/StateBlock";

export function WatchPage() {
  const { episodeId } = useParams();
  return <StateBlock title="播放功能后续开放" detail={`第 ${episodeId ?? ""} 集播放页已预留`} />;
}
```

- [ ] **Step 5: Create coming soon page**

Create `src/pages/ComingSoonPage.tsx`:

```tsx
import { StateBlock } from "../components/StateBlock";

export function ComingSoonPage({ kind }: { kind: "following" | "user" }) {
  if (kind === "following") {
    return <StateBlock title="追番功能即将开放" detail="登录系统完成后，你可以在这里查看和管理追番状态。" />;
  }
  return <StateBlock title="登录系统开发中" detail="注册、登录和记住我功能将在下一阶段接入。" />;
}
```

- [ ] **Step 6: Wire page routes into App**

Modify `src/App.tsx`:

```tsx
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { HomePage } from "./pages/HomePage";
import { SchedulePage } from "./pages/SchedulePage";
import { SearchPage } from "./pages/SearchPage";
import { SubjectPage } from "./pages/SubjectPage";
import { WatchPage } from "./pages/WatchPage";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/schedule" element={<SchedulePage />} />
        <Route path="/following" element={<ComingSoonPage kind="following" />} />
        <Route path="/user" element={<ComingSoonPage kind="user" />} />
        <Route path="/subject/:id" element={<SubjectPage />} />
        <Route path="/watch/:subjectId/:episodeId" element={<WatchPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
```

- [ ] **Step 7: Add page CSS**

Append to `src/styles/global.css`:

```css
.page-stack {
  display: grid;
  gap: 22px;
}

.page-heading h1 {
  margin: 0;
  font-size: clamp(26px, 7vw, 44px);
}

.page-heading p {
  margin: 6px 0 0;
  color: var(--muted);
}

.search-panel {
  display: grid;
  gap: 10px;
}

.search-panel label {
  color: var(--muted);
}

.search-panel input {
  width: 100%;
  height: 52px;
  padding: 0 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
}

.weekday-tabs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.weekday-tabs button {
  min-width: 58px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--muted);
  padding: 10px 12px;
}

.weekday-tabs button.active {
  color: #001113;
  background: var(--brand);
  border-color: var(--brand);
}

.subject-hero {
  display: grid;
  gap: 18px;
}

.subject-cover {
  width: min(240px, 70vw);
  aspect-ratio: 3 / 4;
  overflow: hidden;
  border-radius: var(--radius);
  background: var(--surface-2);
}

.subject-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.subject-info h1 {
  margin: 0;
  font-size: clamp(26px, 7vw, 44px);
}

.subject-info p {
  color: var(--muted);
}

.subject-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 14px 0;
}

.subject-meta span,
.tag-list span {
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 5px 9px;
  color: var(--muted);
  background: var(--surface);
}

.summary {
  line-height: 1.8;
}

.detail-section {
  display: grid;
  gap: 12px;
}

.detail-section h2 {
  margin: 0;
}

.episode-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
  gap: 8px;
}

.episode-grid a {
  min-height: 42px;
  display: grid;
  align-items: center;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  text-decoration: none;
}

.tag-list,
.character-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.character-grid article {
  width: 92px;
  display: grid;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
}

.character-grid img {
  width: 92px;
  height: 92px;
  object-fit: cover;
  border-radius: var(--radius);
  background: var(--surface-2);
}

.character-grid strong {
  color: var(--text);
}

@media (min-width: 760px) {
  .subject-hero {
    grid-template-columns: 260px 1fr;
    align-items: start;
  }

  .subject-cover {
    width: 260px;
  }
}
```

- [ ] **Step 8: Typecheck**

Run: `pnpm typecheck`

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/pages src/styles/global.css src/App.tsx
git commit -m "feat: add anime browsing pages"
```

## Task 9: Add BBCode Parser And Renderer

**Files:**
- Create: `src/lib/bbcode/parse.test.ts`
- Create: `src/lib/bbcode/parse.ts`
- Create: `src/lib/bbcode/BBCodeRenderer.test.tsx`
- Create: `src/lib/bbcode/BBCodeRenderer.tsx`
- Modify: `src/styles/global.css`

- [ ] **Step 1: Create parser tests**

Create `src/lib/bbcode/parse.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseBBCode } from "./parse";

describe("parseBBCode", () => {
  it("parses bold, quote, link, mask, and image tokens", () => {
    const nodes = parseBBCode("[quote][b]用户[/b]说[/quote][url=https://bgm.tv]链接[/url][mask]隐藏[/mask][img]https://x.test/a.png[/img]");

    expect(nodes).toEqual([
      { type: "text", text: "用户", marks: { quote: true, bold: true } },
      { type: "text", text: "说", marks: { quote: true } },
      { type: "text", text: "链接", marks: { link: "https://bgm.tv" } },
      { type: "text", text: "隐藏", marks: { mask: true } },
      { type: "image", src: "https://x.test/a.png" }
    ]);
  });

  it("keeps malformed tags as text", () => {
    expect(parseBBCode("[b]未闭合")).toEqual([{ type: "text", text: "[b]未闭合", marks: {} }]);
  });

  it("parses Bangumi smile text", () => {
    expect(parseBBCode("好看(bgm35)")).toEqual([
      { type: "text", text: "好看", marks: {} },
      { type: "smile", code: "bgm35" }
    ]);
  });
});
```

- [ ] **Step 2: Run parser tests and verify failure**

Run: `pnpm test -- --run src/lib/bbcode/parse.test.ts`

Expected: FAIL because `src/lib/bbcode/parse.ts` does not exist.

- [ ] **Step 3: Create parser implementation**

Create `src/lib/bbcode/parse.ts`:

```ts
export type TextMarks = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  quote?: boolean;
  mask?: boolean;
  link?: string;
  color?: string;
  size?: number;
};

export type BBCodeNode =
  | { type: "text"; text: string; marks: TextMarks }
  | { type: "image"; src: string }
  | { type: "smile"; code: string };

const smilePattern = /\((bgm\d+|BGM\d+|musume_\d+|TAT|=A=|=w=|LOL)\)/g;

function withMark(marks: TextMarks, tag: string, attr?: string, text?: string): TextMarks {
  const lower = tag.toLowerCase();
  if (lower === "b") return { ...marks, bold: true };
  if (lower === "i") return { ...marks, italic: true };
  if (lower === "u") return { ...marks, underline: true };
  if (lower === "s") return { ...marks, strike: true };
  if (lower === "quote") return { ...marks, quote: true };
  if (lower === "mask") return { ...marks, mask: true };
  if (lower === "url") return { ...marks, link: attr || text };
  if (lower === "user") return { ...marks, link: attr ? `https://bangumi.tv/user/${attr}` : undefined };
  if (lower === "color") return { ...marks, color: attr };
  if (lower === "size") {
    const size = Number(attr);
    return { ...marks, size: Number.isFinite(size) ? Math.max(10, Math.min(size, 22)) : undefined };
  }
  return marks;
}

function parseInlineText(text: string, marks: TextMarks): BBCodeNode[] {
  const nodes: BBCodeNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(smilePattern)) {
    const index = match.index ?? 0;
    if (index > cursor) nodes.push({ type: "text", text: text.slice(cursor, index), marks });
    nodes.push({ type: "smile", code: match[1] });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) nodes.push({ type: "text", text: text.slice(cursor), marks });
  return nodes;
}

export function parseBBCode(input: string, marks: TextMarks = {}): BBCodeNode[] {
  const nodes: BBCodeNode[] = [];
  let cursor = 0;

  while (cursor < input.length) {
    const open = findNextOpenTag(input, cursor);
    if (!open) {
      nodes.push(...parseInlineText(input.slice(cursor), marks));
      break;
    }

    if (open.index > cursor) {
      nodes.push(...parseInlineText(input.slice(cursor, open.index), marks));
    }

    const close = findMatchingCloseTag(input, open);
    if (!close) {
      nodes.push(...parseInlineText(input.slice(open.index), marks));
      break;
    }

    const content = input.slice(open.end, close.index);
    const lower = open.tag.toLowerCase();

    if ((lower === "img" || lower === "photo") && /^https?:\/\//.test(content.trim())) {
      nodes.push({ type: "image", src: content.trim() });
    } else {
      const nextMarks = withMark(marks, open.tag, open.attr, content);
      nodes.push(...parseBBCode(content, nextMarks));
    }

    cursor = close.end;
  }

  return nodes;
}

type OpenTag = {
  index: number;
  end: number;
  tag: string;
  attr?: string;
};

function findNextOpenTag(input: string, start: number): OpenTag | null {
  const tagPattern = /\[([a-zA-Z]+)(?:=([^\]]+))?\]/g;
  tagPattern.lastIndex = start;
  const match = tagPattern.exec(input);
  if (!match) return null;
  return {
    index: match.index,
    end: tagPattern.lastIndex,
    tag: match[1],
    attr: match[2]
  };
}

function findMatchingCloseTag(input: string, open: OpenTag): { index: number; end: number } | null {
  const sameTagPattern = new RegExp(`\\[/?${open.tag}(?:=[^\\]]+)?\\]`, "gi");
  sameTagPattern.lastIndex = open.end;
  let depth = 1;

  for (let match = sameTagPattern.exec(input); match; match = sameTagPattern.exec(input)) {
    if (match[0].startsWith("[/")) {
      depth -= 1;
      if (depth === 0) {
        return { index: match.index, end: sameTagPattern.lastIndex };
      }
    } else {
      depth += 1;
    }
  }

  return null;
}
```

- [ ] **Step 4: Create renderer tests**

Create `src/lib/bbcode/BBCodeRenderer.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BBCodeRenderer } from "./BBCodeRenderer";

describe("BBCodeRenderer", () => {
  it("renders text without raw HTML injection", () => {
    render(<BBCodeRenderer bbcode="[b]<script>alert(1)</script>[/b]" />);
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });

  it("renders links safely", () => {
    render(<BBCodeRenderer bbcode="[url=https://bgm.tv]Bangumi[/url]" />);
    const link = screen.getByRole("link", { name: "Bangumi" });
    expect(link).toHaveAttribute("href", "https://bgm.tv");
    expect(link).toHaveAttribute("rel", "noreferrer noopener");
  });

  it("renders unsafe link protocols as plain text", () => {
    render(<BBCodeRenderer bbcode="[url=javascript:alert(1)]Bad link[/url]" />);
    expect(screen.getByText("Bad link").closest("a")).toBeNull();
  });
});
```

- [ ] **Step 5: Create renderer implementation**

Create `src/lib/bbcode/BBCodeRenderer.tsx`:

```tsx
import { useState } from "react";
import { parseBBCode, type BBCodeNode, type TextMarks } from "./parse";

function classNameForMarks(marks: TextMarks): string {
  return [
    marks.bold ? "bb-bold" : "",
    marks.italic ? "bb-italic" : "",
    marks.underline ? "bb-underline" : "",
    marks.strike ? "bb-strike" : "",
    marks.quote ? "bb-quote" : ""
  ].filter(Boolean).join(" ");
}

function smileUrl(code: string): string | null {
  const lower = code.toLowerCase();
  if (lower.startsWith("bgm")) {
    const id = lower.replace("bgm", "");
    return `https://bangumi.tv/img/smiles/bgm/${id}.png`;
  }
  if (lower.startsWith("musume_")) {
    const id = lower.replace("musume_", "");
    return `https://lain.bgm.tv/img/smiles/musume/musume_${id}.gif`;
  }
  return null;
}

function safeColor(color?: string): string | undefined {
  if (!color) return undefined;
  const value = color.trim();
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value)) return value;
  if (/^rgba?\(\s*(\d{1,3}\s*,\s*){2}\d{1,3}(\s*,\s*(0|0?\.\d+|1))?\s*\)$/i.test(value)) return value;
  if (/^hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(\s*,\s*(0|0?\.\d+|1))?\s*\)$/i.test(value)) return value;
  const named = new Set(["black", "white", "red", "green", "blue", "yellow", "orange", "purple", "pink", "gray", "grey", "cyan", "magenta"]);
  return named.has(value.toLowerCase()) ? value : undefined;
}

function safeUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

function RenderNode({ node, index }: { node: BBCodeNode; index: number }) {
  const [visible, setVisible] = useState(false);

  if (node.type === "image") {
    return <img className="bb-image" src={node.src} alt="" loading="lazy" />;
  }

  if (node.type === "smile") {
    const url = smileUrl(node.code);
    return url ? <img className="bb-smile" src={url} alt={`(${node.code})`} loading="lazy" /> : <span>({node.code})</span>;
  }

  const style = {
    color: safeColor(node.marks.color),
    fontSize: node.marks.size ? `${node.marks.size}px` : undefined
  };
  const className = classNameForMarks(node.marks);
  const href = safeUrl(node.marks.link);

  if (href) {
    return (
      <a className={className} style={style} href={href} target="_blank" rel="noreferrer noopener">
        {node.text}
      </a>
    );
  }

  if (node.marks.mask && !visible) {
    return (
      <button className="bb-mask" onClick={() => setVisible(true)} type="button">
        点击显示
      </button>
    );
  }

  return (
    <span className={className} style={style} data-node-index={index}>
      {node.text}
    </span>
  );
}

export function BBCodeRenderer({ bbcode }: { bbcode: string }) {
  return (
    <span className="bbcode">
      {parseBBCode(bbcode).map((node, index) => (
        <RenderNode node={node} index={index} key={`${node.type}-${index}`} />
      ))}
    </span>
  );
}
```

- [ ] **Step 6: Add BBCode CSS**

Append to `src/styles/global.css`:

```css
.bbcode {
  line-height: 1.8;
}

.bb-bold {
  font-weight: 700;
}

.bb-italic {
  font-style: italic;
}

.bb-underline {
  text-decoration: underline;
}

.bb-strike {
  text-decoration: line-through;
}

.bb-quote {
  color: var(--muted);
}

.bb-image {
  max-width: min(100%, 360px);
  max-height: 260px;
  border-radius: var(--radius);
  vertical-align: middle;
}

.bb-smile {
  max-height: 28px;
  vertical-align: middle;
}

.bb-mask {
  border: 0;
  border-radius: 4px;
  background: #3b454b;
  color: transparent;
  cursor: pointer;
}
```

- [ ] **Step 7: Run tests**

Run: `pnpm test -- --run src/lib/bbcode`

Expected: PASS for parser and renderer tests.

- [ ] **Step 8: Commit**

```bash
git add src/lib/bbcode src/styles/global.css
git commit -m "feat: add bbcode renderer"
```

## Task 10: Final Verification

**Files:**
- Modify only if verification exposes bugs in files from previous tasks.

- [ ] **Step 1: Run all unit tests**

Run: `pnpm test -- --run`

Expected: all tests pass.

- [ ] **Step 2: Run typecheck**

Run: `pnpm typecheck`

Expected: exits 0.

- [ ] **Step 3: Run production build**

Run: `pnpm build`

Expected: exits 0 and creates `dist`.

- [ ] **Step 4: Start local dev server**

Run: `pnpm dev -- --host 127.0.0.1`

Expected: Vite prints a local URL such as `http://127.0.0.1:5173/`.

- [ ] **Step 5: Manual responsive checks**

Open the local URL and verify:

- Mobile portrait: full logo visible, no crop, bottom nav visible.
- Mobile landscape: top bar is compact and content remains readable.
- iPad portrait: grid uses more than two columns where width allows.
- iPad landscape: detail page left/right layout is readable.
- Desktop 16:9: no overlap between logo, content, and bottom navigation.
- Desktop 16:10: no overlap between logo, content, and bottom navigation.

- [ ] **Step 6: Manual product checks**

Verify:

- `/` shows `推荐` and recommendation cards.
- `/search` accepts input and Enter search.
- Search sort dropdown changes result order.
- `/schedule` switches weekdays.
- Schedule sort dropdown changes result order.
- Clicking a card opens `/subject/:id`.
- Episode button opens `/watch/:subjectId/:episodeId`.
- `/following` shows Chinese coming-soon text.
- `/user` shows Chinese login-coming-soon text.
- If comments API returns empty data, no comments section appears.

- [ ] **Step 7: Commit verification fixes**

If verification required code fixes:

```bash
git add .
git commit -m "fix: polish phase one verification issues"
```

If no fixes were needed, do not create an empty commit.
