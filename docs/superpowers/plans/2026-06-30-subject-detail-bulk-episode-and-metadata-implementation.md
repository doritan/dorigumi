# Subject Detail Bulk Episode And Metadata Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add free-form multi-select episode status operations and richer subject metadata to the Dorigumi subject detail page.

**Architecture:** Normalize all Bangumi subject metadata at the shared Bangumi normalization layer, then expose the richer data through the existing Cloudflare Pages subject API. Reuse the existing Supabase `watched_episodes` table for batch operations, and keep the React detail page responsible only for UI state, action dispatch, and rendering.

**Tech Stack:** React 19, Vite 8, TypeScript 6, Vitest, React Testing Library, Cloudflare Pages Functions, Supabase JS 2.108.2.

---

## Scope Notes

This plan implements the approved design in `docs/superpowers/specs/2026-06-30-subject-detail-bulk-episode-and-metadata-design.md`.

The work is one cohesive feature area because every change feeds the subject detail page:

- Type and normalization updates make the new metadata available.
- The subject API route returns staff and airing data.
- The following service gains batch watched-episode helpers.
- The subject page renders metadata and exposes multi-select episode actions.
- CSS and regression tests support the new controls.

No database migration is needed. Existing Supabase table `watched_episodes` remains the persistence surface.

Git note: `git` was not available in PowerShell PATH during planning. Each task still includes commit commands. If `git --version` fails during execution, skip the commit command and record the changed files in the checkpoint.

## File Structure

- `src/types/anime.ts`: add typed metadata contracts used across API, UI, and tests.
- `src/lib/bangumi/normalize.ts`: keep Bangumi raw-shape parsing isolated and testable.
- `src/lib/bangumi/normalize.test.ts`: pure tests for summaries, staff normalization, and airing-state derivation.
- `functions/api/subjects/[id].ts`: aggregate staff and airing metadata into the subject detail payload.
- `functions/api/routes.test.ts`: API route tests for staff success/failure and airing payloads.
- `src/lib/following/followingService.ts`: add batch watched-episode write/delete helpers.
- `src/lib/following/followingService.test.ts`: mock Supabase query-chain tests for batch writes/deletes.
- `src/pages/SubjectPage.tsx`: render metadata and implement multi-select episode mode.
- `src/pages/SubjectPage.test.tsx`: component tests for metadata rendering, single-episode preservation, and batch interactions.
- `src/styles/global.css`: styles for airing chips, staff list, selected episode buttons, and bulk action bar.
- `src/styles/global.test.ts`: CSS regression tests for the new selectors.

---

### Task 1: Extend Anime Types And Bangumi Normalization

**Files:**
- Modify: `src/types/anime.ts`
- Modify: `src/lib/bangumi/normalize.test.ts`
- Modify: `src/lib/bangumi/normalize.ts`

- [ ] **Step 1: Write failing normalization tests**

Add these imports at the top of `src/lib/bangumi/normalize.test.ts`:

```ts
import {
  normalizeAiringInfo,
  normalizeCharacter,
  normalizeEpisode,
  normalizeStaff,
  normalizeSubject
} from "./normalize";
```

Replace the existing import line:

```ts
import { normalizeSubject, normalizeEpisode, normalizeCharacter } from "./normalize";
```

with the expanded import.

Append these tests inside the existing `describe("Bangumi normalization", () => { ... })` block:

```ts
  it("keeps a preferred summary and stores independent original summaries when available", () => {
    const card = normalizeSubject({
      id: 8,
      name: "Original Title",
      name_cn: "中文标题",
      summary: "中文简介",
      summary_original: "Original summary",
      images: {}
    });

    expect(card.summary).toBe("中文简介");
    expect(card.summaryOriginal).toBe("Original summary");
  });

  it("keeps the existing single summary behavior when no independent original summary exists", () => {
    const card = normalizeSubject({
      id: 9,
      name: "Single Summary",
      summary: "Only summary",
      images: {}
    });

    expect(card.summary).toBe("Only summary");
    expect(card.summaryOriginal).toBeUndefined();
  });

  it("normalizes staff previews from person payloads", () => {
    expect(
      normalizeStaff({
        relation: "导演",
        career: ["producer", "director"],
        person: {
          id: 99,
          name: "山田太郎",
          images: { large: "staff-large.jpg", grid: "staff-grid.jpg" }
        }
      })
    ).toEqual({
      id: 99,
      name: "山田太郎",
      relation: "导演",
      image: "staff-large.jpg",
      career: ["producer", "director"]
    });
  });

  it("normalizes first air date, update weekday, time, and airing status", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-07-04",
        total_episodes: 12,
        infobox: [
          { key: "放送星期", value: "星期六" },
          { key: "放送开始", value: "2026年7月4日" },
          { key: "放送时间", value: "23:30" }
        ]
      },
      [],
      new Date("2026-06-30T00:00:00+10:00")
    );

    expect(airing).toEqual({
      firstAirDate: "2026-07-04",
      weekday: 6,
      weekdayLabel: "周六",
      time: "23:30",
      status: "upcoming"
    });
  });

  it("marks a subject completed when all known episodes have aired", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-04-01",
        total_episodes: 2
      },
      [
        { id: 1, sort: 1, name: "One", airdate: "2026-04-01" },
        { id: 2, sort: 2, name: "Two", airdate: "2026-04-08" }
      ],
      new Date("2026-06-30T00:00:00+10:00")
    );

    expect(airing.status).toBe("completed");
  });

  it("keeps started subjects airing when future episode air dates remain", () => {
    const airing = normalizeAiringInfo(
      {
        date: "2026-04-01",
        eps: 12,
        total_episodes: 12
      },
      [
        { id: 1, sort: 1, name: "One", airdate: "2026-04-01" },
        { id: 2, sort: 2, name: "Future", airdate: "2026-07-08" }
      ],
      new Date("2026-06-30T00:00:00+10:00")
    );

    expect(airing.status).toBe("airing");
  });
```

- [ ] **Step 2: Run normalization tests to verify failure**

Run:

```powershell
pnpm exec vitest run src/lib/bangumi/normalize.test.ts
```

Expected: FAIL because `normalizeStaff`, `normalizeAiringInfo`, and new type fields do not exist.

- [ ] **Step 3: Extend shared anime types**

Modify `src/types/anime.ts` to include these type definitions:

```ts
export type SortMode = "match" | "heat" | "score";

export type AiringStatus = "upcoming" | "airing" | "completed" | "unknown";

export type AiringInfo = {
  firstAirDate?: string;
  weekday?: number;
  weekdayLabel?: string;
  time?: string;
  status: AiringStatus;
};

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
  summaryOriginal?: string;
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

export type StaffPreview = {
  id: number;
  name: string;
  relation?: string;
  image?: string;
  career?: string[];
};

export type AnimeDetail = AnimeCard & {
  platform?: string;
  totalEpisodes?: number;
  episodes: Episode[];
  characters: CharacterPreview[];
  staff: StaffPreview[];
  airing?: AiringInfo;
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

- [ ] **Step 4: Implement normalization helpers**

Modify `src/lib/bangumi/normalize.ts`.

Change the import to:

```ts
import type { AiringInfo, AnimeCard, CharacterPreview, Episode, StaffPreview } from "../../types/anime";
```

Add these helpers after `collectionHeat`:

```ts
const WEEKDAY_VALUES = new Map<string, { weekday: number; weekdayLabel: string }>([
  ["1", { weekday: 1, weekdayLabel: "周一" }],
  ["一", { weekday: 1, weekdayLabel: "周一" }],
  ["周一", { weekday: 1, weekdayLabel: "周一" }],
  ["星期一", { weekday: 1, weekdayLabel: "周一" }],
  ["月曜日", { weekday: 1, weekdayLabel: "周一" }],
  ["2", { weekday: 2, weekdayLabel: "周二" }],
  ["二", { weekday: 2, weekdayLabel: "周二" }],
  ["周二", { weekday: 2, weekdayLabel: "周二" }],
  ["星期二", { weekday: 2, weekdayLabel: "周二" }],
  ["火曜日", { weekday: 2, weekdayLabel: "周二" }],
  ["3", { weekday: 3, weekdayLabel: "周三" }],
  ["三", { weekday: 3, weekdayLabel: "周三" }],
  ["周三", { weekday: 3, weekdayLabel: "周三" }],
  ["星期三", { weekday: 3, weekdayLabel: "周三" }],
  ["水曜日", { weekday: 3, weekdayLabel: "周三" }],
  ["4", { weekday: 4, weekdayLabel: "周四" }],
  ["四", { weekday: 4, weekdayLabel: "周四" }],
  ["周四", { weekday: 4, weekdayLabel: "周四" }],
  ["星期四", { weekday: 4, weekdayLabel: "周四" }],
  ["木曜日", { weekday: 4, weekdayLabel: "周四" }],
  ["5", { weekday: 5, weekdayLabel: "周五" }],
  ["五", { weekday: 5, weekdayLabel: "周五" }],
  ["周五", { weekday: 5, weekdayLabel: "周五" }],
  ["星期五", { weekday: 5, weekdayLabel: "周五" }],
  ["金曜日", { weekday: 5, weekdayLabel: "周五" }],
  ["6", { weekday: 6, weekdayLabel: "周六" }],
  ["六", { weekday: 6, weekdayLabel: "周六" }],
  ["周六", { weekday: 6, weekdayLabel: "周六" }],
  ["星期六", { weekday: 6, weekdayLabel: "周六" }],
  ["土曜日", { weekday: 6, weekdayLabel: "周六" }],
  ["7", { weekday: 7, weekdayLabel: "周日" }],
  ["日", { weekday: 7, weekdayLabel: "周日" }],
  ["天", { weekday: 7, weekdayLabel: "周日" }],
  ["周日", { weekday: 7, weekdayLabel: "周日" }],
  ["周天", { weekday: 7, weekdayLabel: "周日" }],
  ["星期日", { weekday: 7, weekdayLabel: "周日" }],
  ["星期天", { weekday: 7, weekdayLabel: "周日" }],
  ["日曜日", { weekday: 7, weekdayLabel: "周日" }]
]);

function asStringArray(value: unknown): string[] {
  if (typeof value === "string" && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      const record = asRecord(item);
      return asString(record.v) ?? asString(record.value) ?? asString(record.name) ?? "";
    })
    .filter((item) => item.length > 0);
}

function infoValueToText(value: unknown): string | undefined {
  if (typeof value === "string") return asString(value);
  if (Array.isArray(value)) return asStringArray(value).join("、") || undefined;

  const record = asRecord(value);
  return asString(record.v) ?? asString(record.value) ?? asString(record.name);
}

function infoboxValues(rawInfobox: unknown, keys: string[]): string[] {
  const infobox = Array.isArray(rawInfobox) ? rawInfobox : [];
  const wanted = new Set(keys);
  const values: string[] = [];

  for (const item of infobox) {
    const record = asRecord(item);
    const key = asString(record.key);
    if (!key || !wanted.has(key)) continue;

    const value = infoValueToText(record.value);
    if (value) values.push(value);
  }

  return values;
}

function firstInfoboxValue(rawInfobox: unknown, keys: string[]): string | undefined {
  return infoboxValues(rawInfobox, keys)[0];
}

function normalizeDateText(value: string | undefined): string | undefined {
  if (!value) return undefined;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const cnMatch = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(value);
  if (!cnMatch) return undefined;

  return `${cnMatch[1]}-${cnMatch[2].padStart(2, "0")}-${cnMatch[3].padStart(2, "0")}`;
}

function parseDateValue(value: string | undefined): number | null {
  const normalized = normalizeDateText(value);
  if (!normalized) return null;
  const time = Date.parse(`${normalized}T00:00:00Z`);
  return Number.isFinite(time) ? time : null;
}

function normalizeWeekday(value: string | undefined): { weekday?: number; weekdayLabel?: string } {
  if (!value) return {};
  const compact = value.replace(/\s/g, "");

  for (const [key, result] of WEEKDAY_VALUES) {
    if (compact.includes(key)) return result;
  }

  return { weekdayLabel: value };
}

function normalizeTime(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = /([01]?\d|2[0-3]):([0-5]\d)/.exec(value);
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : undefined;
}
```

Update `normalizeSubject` so the returned object includes `summaryOriginal`:

```ts
  const summary = asString(subject.summary) ?? asString(subject.short_summary);
  const summaryOriginal =
    asString(subject.summary_original) ??
    asString(subject.original_summary) ??
    asString(subject.summary_jp) ??
    asString(subject.summary_ja);

  return {
    id: asNumber(subject.id) ?? 0,
    title,
    originalTitle,
    cover: firstImage(images),
    date: asString(subject.date) ?? asString(subject.air_date),
    score: asNumber(rating.score) ?? asNumber(subject.score),
    rank: asNumber(rating.rank) ?? asNumber(subject.rank),
    heat: collectionHeat(collection) ?? asNumber(subject.collection_total),
    summary,
    summaryOriginal,
    tags: rawTags
      .map((tag) => asString(asRecord(tag).name))
      .filter((tag): tag is string => Boolean(tag))
  };
```

Add these exported functions after `normalizeCharacter`:

```ts
export function normalizeStaff(raw: unknown): StaffPreview {
  const record = asRecord(raw);
  const person = asRecord(record.person);
  const source = Object.keys(person).length ? person : record;
  const images = asRecord(source.images);
  const career = asStringArray(record.career).length ? asStringArray(record.career) : asStringArray(source.career);

  return {
    id: asNumber(source.id) ?? asNumber(record.id) ?? 0,
    name: asString(source.name) ?? asString(record.name) ?? "",
    relation: asString(record.relation) ?? asString(source.relation),
    image: firstImage(images) || undefined,
    career: career.length ? career : undefined
  };
}

export function normalizeAiringInfo(raw: unknown, episodes: Episode[] = [], today = new Date()): AiringInfo {
  const subject = asRecord(raw);
  const infobox = subject.infobox;
  const firstAirDate =
    normalizeDateText(asString(subject.date) ?? asString(subject.air_date)) ??
    normalizeDateText(firstInfoboxValue(infobox, ["放送开始", "开始", "首播", "放送日期"]));
  const weekdaySource = firstInfoboxValue(infobox, ["放送星期", "播放星期", "放送日", "星期"]);
  const time = normalizeTime(firstInfoboxValue(infobox, ["放送时间", "播放时间", "首播时间"]));
  const weekday = normalizeWeekday(weekdaySource);
  const totalEpisodes = asNumber(subject.total_episodes);
  const todayTime = Date.parse(today.toISOString().slice(0, 10) + "T00:00:00Z");
  const firstAirTime = parseDateValue(firstAirDate);
  const latestAirTime = episodes.reduce<number | null>((latest, episode) => {
    const airTime = parseDateValue(episode.airdate);
    if (airTime === null) return latest;
    return latest === null || airTime > latest ? airTime : latest;
  }, null);

  let status: AiringInfo["status"] = "unknown";
  if (firstAirTime !== null && firstAirTime > todayTime) {
    status = "upcoming";
  } else if (totalEpisodes && latestAirTime !== null && latestAirTime <= todayTime && episodes.length >= totalEpisodes) {
    status = "completed";
  } else if (firstAirTime !== null && firstAirTime <= todayTime) {
    status = "airing";
  }

  return {
    firstAirDate,
    ...weekday,
    time,
    status
  };
}
```

- [ ] **Step 5: Run normalization tests to verify pass**

Run:

```powershell
pnpm exec vitest run src/lib/bangumi/normalize.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit type and normalization changes**

Run if `git --version` succeeds:

```powershell
git add src/types/anime.ts src/lib/bangumi/normalize.ts src/lib/bangumi/normalize.test.ts
git commit -m "feat: normalize subject staff and airing metadata"
```

---

### Task 2: Return Staff And Airing Data From The Subject API

**Files:**
- Modify: `functions/api/routes.test.ts`
- Modify: `functions/api/subjects/[id].ts`

- [ ] **Step 1: Write failing subject route aggregation test**

In `functions/api/routes.test.ts`, update the test named `"aggregates subject details, episodes, characters, and collection counts"`.

Change the `mockBangumiFetch` call to pass a fourth payload for staff:

```ts
    mockBangumiFetch(
      {
        id: 42,
        name: "Subject",
        images: { large: "subject.jpg" },
        platform: "TV",
        date: "2026-07-04",
        total_episodes: 12,
        infobox: [
          { key: "放送星期", value: "星期六" },
          { key: "放送时间", value: "23:30" }
        ],
        collection: { wish: 1, doing: 2, collect: 3, on_hold: 4, dropped: 5 }
      },
      {
        data: [
          { id: 2, sort: 2, name: "Second" },
          { id: 1, sort: 1, name: "First" }
        ]
      },
      [{ id: 9, name: "Hero", relation: "main", images: { large: "hero.jpg" } }, { id: 0, name: "Ignored" }],
      [
        {
          relation: "导演",
          person: { id: 100, name: "Staff Name", images: { large: "staff.jpg" } },
          career: ["director"]
        }
      ]
    );
```

Change the `body` type to include staff and airing:

```ts
    const body = await readData<{
      data: {
        id: number;
        platform?: string;
        totalEpisodes?: number;
        episodes: Array<{ id: number }>;
        characters: Array<{ id: number }>;
        staff: Array<{ id: number; name: string; relation?: string }>;
        airing?: { firstAirDate?: string; weekdayLabel?: string; time?: string; status: string };
        collection?: { wish: number; doing: number; collect: number; onHold: number; dropped: number };
      };
    }>(response);
```

Add these assertions before the collection assertion:

```ts
    expect(body.data.staff).toEqual([expect.objectContaining({ id: 100, name: "Staff Name", relation: "导演" })]);
    expect(body.data.airing).toMatchObject({
      firstAirDate: "2026-07-04",
      weekdayLabel: "周六",
      time: "23:30"
    });
```

- [ ] **Step 2: Write failing staff fallback test**

Append this test inside the existing `describe("Bangumi API routes", () => { ... })` block:

```ts
  it("returns subject details when staff loading fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(subjectDetail(42, "Subject", "条目", { collect: 10 })), {
            headers: { "content-type": "application/json" }
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ data: [{ id: 1, sort: 1, name: "First" }] }), {
            headers: { "content-type": "application/json" }
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ id: 9, name: "Hero" }]), {
            headers: { "content-type": "application/json" }
          })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: "staff failed" }), { status: 502 }))
    );

    const response = await subjectRoute({ params: { id: "42" }, env: {} } as unknown as Parameters<
      typeof subjectRoute
    >[0]);
    const body = await readData<{ data: { id: number; staff: unknown[] } }>(response);

    expect(response.status).toBe(200);
    expect(body.data.id).toBe(42);
    expect(body.data.staff).toEqual([]);
  });
```

- [ ] **Step 3: Run API route tests to verify failure**

Run:

```powershell
pnpm exec vitest run functions/api/routes.test.ts
```

Expected: FAIL because the route does not request or return `staff` and `airing`.

- [ ] **Step 4: Implement subject API aggregation**

Modify `functions/api/subjects/[id].ts`.

Change the import from normalize:

```ts
import {
  normalizeAiringInfo,
  normalizeCharacter,
  normalizeEpisode,
  normalizeStaff,
  normalizeSubject
} from "../../../src/lib/bangumi/normalize";
```

Replace the three-request `Promise.all` with this four-request version:

```ts
    const [subjectRaw, episodesRaw, charactersRaw, staffRaw] = await Promise.all([
      bangumiFetch(`/v0/subjects/${id}`, {}, env),
      bangumiFetch(`/v0/episodes?subject_id=${id}&type=0&limit=200`, {}, env),
      bangumiFetch(`/v0/subjects/${id}/characters`, {}, env).catch(() => []),
      bangumiFetch(`/v0/subjects/${id}/persons`, {}, env).catch(() => [])
    ]);
```

Create `episodes` before `detail`:

```ts
    const episodes = asPagedData(episodesRaw)
      .map(normalizeEpisode)
      .sort((left, right) => left.sort - right.sort);
```

Update the `detail` object fields:

```ts
      episodes,
      characters: (Array.isArray(charactersRaw) ? charactersRaw : [])
        .map(normalizeCharacter)
        .filter((character) => character.id),
      staff: (Array.isArray(staffRaw) ? staffRaw : [])
        .map(normalizeStaff)
        .filter((staff) => staff.id && staff.name),
      airing: normalizeAiringInfo(subjectRaw, episodes),
```

The full `detail` body should keep the existing `platform`, `totalEpisodes`, and `collection` logic unchanged.

- [ ] **Step 5: Run API route tests to verify pass**

Run:

```powershell
pnpm exec vitest run functions/api/routes.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit subject API changes**

Run if `git --version` succeeds:

```powershell
git add functions/api/subjects/[id].ts functions/api/routes.test.ts
git commit -m "feat: return subject staff and airing metadata"
```

---

### Task 3: Add Batch Watched Episode Service Helpers

**Files:**
- Modify: `src/lib/following/followingService.test.ts`
- Modify: `src/lib/following/followingService.ts`

- [ ] **Step 1: Write failing batch service tests**

Update the import in `src/lib/following/followingService.test.ts` to include the new helpers:

```ts
import {
  cancelFollowedSubject,
  getFollowedSubjects,
  getSubjectUserState,
  markEpisodeWatched,
  markEpisodesWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched,
  unmarkEpisodesWatched,
  type FollowedSubject
} from "./followingService";
```

Append these tests inside the existing `describe("followingService", () => { ... })` block:

```ts
  it("markEpisodesWatched upserts selected episode rows in one request", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn().mockReturnValue({ upsert });
    const client = createClient(from);

    await markEpisodesWatched(client, "user-1", 101, [
      { id: 1001, sort: 1, name: "Episode 1", nameCn: "第一集" },
      { id: 1002, sort: 2, name: "Episode 2" }
    ]);

    expect(from).toHaveBeenCalledWith("watched_episodes");
    expect(upsert).toHaveBeenCalledWith(
      [
        {
          user_id: "user-1",
          subject_id: 101,
          episode_id: 1001,
          episode_sort: 1,
          episode_title: "第一集",
          watched_at: now
        },
        {
          user_id: "user-1",
          subject_id: 101,
          episode_id: 1002,
          episode_sort: 2,
          episode_title: "Episode 2",
          watched_at: now
        }
      ],
      { onConflict: "user_id,subject_id,episode_id" }
    );
  });

  it("unmarkEpisodesWatched deletes selected episode rows with an in filter", async () => {
    const inFilter = vi.fn().mockResolvedValue({ error: null });
    const subjectIdEq = vi.fn().mockReturnValue({ in: inFilter });
    const userIdEq = vi.fn().mockReturnValue({ eq: subjectIdEq });
    const deleteWatched = vi.fn().mockReturnValue({ eq: userIdEq });
    const from = vi.fn().mockReturnValue({ delete: deleteWatched });

    await unmarkEpisodesWatched(createClient(from), "user-1", 101, [1001, 1002]);

    expect(from).toHaveBeenCalledWith("watched_episodes");
    expect(deleteWatched).toHaveBeenCalledOnce();
    expect(userIdEq).toHaveBeenCalledWith("user_id", "user-1");
    expect(subjectIdEq).toHaveBeenCalledWith("subject_id", 101);
    expect(inFilter).toHaveBeenCalledWith("episode_id", [1001, 1002]);
  });

  it("skips Supabase requests for empty batch watched changes", async () => {
    const from = vi.fn();
    const client = createClient(from);

    await markEpisodesWatched(client, "user-1", 101, []);
    await unmarkEpisodesWatched(client, "user-1", 101, []);

    expect(from).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run following service tests to verify failure**

Run:

```powershell
pnpm exec vitest run src/lib/following/followingService.test.ts
```

Expected: FAIL because the batch helpers are not exported.

- [ ] **Step 3: Implement batch helpers**

In `src/lib/following/followingService.ts`, add this helper near the watched constants:

```ts
function watchedEpisodePayload(userId: string, subjectId: number, episode: Episode) {
  return {
    user_id: userId,
    subject_id: subjectId,
    episode_id: episode.id,
    episode_sort: episode.sort,
    episode_title: episode.nameCn || episode.name,
    watched_at: new Date().toISOString()
  };
}
```

Change `markEpisodeWatched` to reuse it:

```ts
export async function markEpisodeWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episode: Episode
): Promise<void> {
  const { error } = await client
    .from("watched_episodes")
    .upsert(watchedEpisodePayload(userId, subjectId, episode), { onConflict: "user_id,subject_id,episode_id" });

  if (error) {
    throw new Error(WATCHED_SAVE_ERROR);
  }
}
```

Add these exports after `markEpisodeWatched`:

```ts
export async function markEpisodesWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodes: Episode[]
): Promise<void> {
  if (!episodes.length) return;

  const { error } = await client
    .from("watched_episodes")
    .upsert(
      episodes.map((episode) => watchedEpisodePayload(userId, subjectId, episode)),
      { onConflict: "user_id,subject_id,episode_id" }
    );

  if (error) {
    throw new Error(WATCHED_SAVE_ERROR);
  }
}

export async function unmarkEpisodesWatched(
  client: AppSupabaseClient,
  userId: string,
  subjectId: number,
  episodeIds: number[]
): Promise<void> {
  if (!episodeIds.length) return;

  const { error } = await client
    .from("watched_episodes")
    .delete()
    .eq("user_id", userId)
    .eq("subject_id", subjectId)
    .in("episode_id", episodeIds);

  if (error) {
    throw new Error(WATCHED_SAVE_ERROR);
  }
}
```

- [ ] **Step 4: Run following service tests to verify pass**

Run:

```powershell
pnpm exec vitest run src/lib/following/followingService.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit batch service helpers**

Run if `git --version` succeeds:

```powershell
git add src/lib/following/followingService.ts src/lib/following/followingService.test.ts
git commit -m "feat: add batch watched episode helpers"
```

---

### Task 4: Render Summary, Airing Info, And Staff On SubjectPage

**Files:**
- Modify: `src/pages/SubjectPage.test.tsx`
- Modify: `src/pages/SubjectPage.tsx`

- [ ] **Step 1: Update subject fixture shape**

In `src/pages/SubjectPage.test.tsx`, add `staff: []` to `subjectFixture()`:

```ts
    characters: [],
    staff: []
```

This keeps existing tests type-compatible after `AnimeDetail.staff` becomes required.

- [ ] **Step 2: Write failing metadata display tests**

Append these tests inside the existing `describe("SubjectPage", () => { ... })` block:

```ts
  it("shows the preferred Chinese summary without also showing the original summary", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      summary: "中文简介",
      summaryOriginal: "Original summary"
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("中文简介")).toBeInTheDocument();
    expect(screen.queryByText("Original summary")).not.toBeInTheDocument();
  });

  it("falls back to original summary when no preferred summary exists", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      summary: undefined,
      summaryOriginal: "Original summary"
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("Original summary")).toBeInTheDocument();
  });

  it("shows airing information near the subject title", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      airing: {
        firstAirDate: "2026-07-04",
        weekday: 6,
        weekdayLabel: "周六",
        time: "23:30",
        status: "airing"
      }
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("首播 2026-07-04")).toBeInTheDocument();
    expect(screen.getByText("更新 每周六 23:30")).toBeInTheDocument();
    expect(screen.getByText("状态 连载中")).toBeInTheDocument();
  });

  it("shows staff below the character section", async () => {
    getSubjectMock.mockResolvedValue({
      ...subjectFixture(),
      characters: [{ id: 1, name: "角色A", relation: "主角" }],
      staff: [{ id: 10, name: "监督A", relation: "导演", career: ["director"] }]
    });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("角色")).toBeInTheDocument();
    expect(screen.getByText("制作团队")).toBeInTheDocument();
    expect(screen.getByText("监督A")).toBeInTheDocument();
    expect(screen.getByText("导演")).toBeInTheDocument();
  });
```

- [ ] **Step 3: Run SubjectPage tests to verify failure**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
```

Expected: FAIL because the page does not render airing info or staff, and still reads only `anime.summary`.

- [ ] **Step 4: Implement metadata rendering helpers**

In `src/pages/SubjectPage.tsx`, change the type import:

```ts
import type { AiringInfo, Episode } from "../types/anime";
```

Add these helper functions before `export function SubjectPage()`:

```ts
function airingStatusLabel(status: AiringInfo["status"]): string {
  if (status === "upcoming") return "未开播";
  if (status === "airing") return "连载中";
  if (status === "completed") return "已完结";
  return "状态未知";
}

function updateScheduleLabel(airing: AiringInfo): string | null {
  if (!airing.weekdayLabel && !airing.time) return null;
  return `更新 每${airing.weekdayLabel ?? "周"}${airing.time ? ` ${airing.time}` : ""}`;
}
```

After existing derived constants in the success path, add:

```ts
  const staff = Array.isArray(anime.staff) ? anime.staff : [];
  const summary = anime.summary || anime.summaryOriginal || "暂无简介";
  const updateLabel = anime.airing ? updateScheduleLabel(anime.airing) : null;
```

Replace the existing summary line:

```tsx
          <p className="summary">{anime.summary || "暂无简介"}</p>
```

with:

```tsx
          {anime.airing ? (
            <div className="airing-panel" aria-label="播出信息">
              {anime.airing.firstAirDate ? <span>首播 {anime.airing.firstAirDate}</span> : null}
              {updateLabel ? <span>{updateLabel}</span> : null}
              <span>状态 {airingStatusLabel(anime.airing.status)}</span>
            </div>
          ) : null}
          <p className="summary">{summary}</p>
```

Add this section after the existing character section block:

```tsx
      {staff.length ? (
        <section className="detail-section">
          <h2>制作团队</h2>
          <div className="staff-grid">
            {staff.map((member) => (
              <article key={member.id}>
                {member.image ? <img src={member.image} alt={member.name} /> : null}
                <div>
                  <strong>{member.name}</strong>
                  {member.relation ? <span>{member.relation}</span> : null}
                  {!member.relation && member.career?.length ? <span>{member.career.join("、")}</span> : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
```

- [ ] **Step 5: Run SubjectPage tests to verify metadata pass**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit metadata rendering**

Run if `git --version` succeeds:

```powershell
git add src/pages/SubjectPage.tsx src/pages/SubjectPage.test.tsx
git commit -m "feat: show subject airing metadata and staff"
```

---

### Task 5: Add Episode Multi-Select Batch Actions On SubjectPage

**Files:**
- Modify: `src/pages/SubjectPage.test.tsx`
- Modify: `src/pages/SubjectPage.tsx`

- [ ] **Step 1: Extend following service mocks in SubjectPage tests**

In `src/pages/SubjectPage.test.tsx`, update the following service import to include batch helpers:

```ts
import {
  cancelFollowedSubject,
  getSubjectUserState,
  markEpisodeWatched,
  markEpisodesWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched,
  unmarkEpisodesWatched
} from "../lib/following/followingService";
```

Update the `vi.mock("../lib/following/followingService", () => ({ ... }))` object:

```ts
  markEpisodesWatched: vi.fn(),
  unmarkEpisodesWatched: vi.fn()
```

Add mocked constants:

```ts
const markEpisodesWatchedMock = vi.mocked(markEpisodesWatched);
const unmarkEpisodesWatchedMock = vi.mocked(unmarkEpisodesWatched);
```

Reset and resolve them in `beforeEach`:

```ts
    markEpisodesWatchedMock.mockReset();
    unmarkEpisodesWatchedMock.mockReset();
    markEpisodesWatchedMock.mockResolvedValue();
    unmarkEpisodesWatchedMock.mockResolvedValue();
```

- [ ] **Step 2: Write failing multi-select tests**

Append these tests inside the existing `describe("SubjectPage", () => { ... })` block:

```ts
  it("enters multi-select mode and keeps episode clicks from opening the single episode sheet", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "多选" }));
    fireEvent.click(screen.getByRole("button", { name: /1\./ }));

    expect(screen.queryByText("第 1 集")).not.toBeInTheDocument();
    expect(screen.getByText("已选择 1 集")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1\./ })).toHaveClass("selected");
  });

  it("batch marks selected episodes watched", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "多选" }));
    fireEvent.click(screen.getByRole("button", { name: /2\./ }));
    fireEvent.click(screen.getByRole("button", { name: "标记看过" }));

    await waitFor(() =>
      expect(markEpisodesWatchedMock).toHaveBeenCalledWith(authClient, "user-1", 42, [
        { id: 2, sort: 2, name: "Episode 2", nameCn: "第二集" }
      ])
    );
    await waitFor(() => expect(screen.getByRole("button", { name: /2\./ })).toHaveClass("watched"));
  });

  it("batch unmarks selected watched episodes", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    getSubjectUserStateMock.mockResolvedValue({ follow: null, watchedEpisodeIds: new Set([1]) });

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
        </Routes>
      </MemoryRouter>
    );

    const firstEpisode = await screen.findByRole("button", { name: /1\./ });
    await waitFor(() => expect(firstEpisode).toHaveClass("watched"));

    fireEvent.click(screen.getByRole("button", { name: "多选" }));
    fireEvent.click(firstEpisode);
    fireEvent.click(screen.getByRole("button", { name: "取消看过" }));

    await waitFor(() => expect(unmarkEpisodesWatchedMock).toHaveBeenCalledWith(authClient, "user-1", 42, [1]));
    await waitFor(() => expect(firstEpisode).not.toHaveClass("watched"));
  });

  it("sends unauthenticated users to the user page when they try multi-select", async () => {
    getSubjectMock.mockResolvedValue(subjectFixture());
    useAuthMock.mockReturnValue({
      status: "anonymous",
      user: null,
      profile: null,
      client: authClient,
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn()
    } as unknown as ReturnType<typeof useAuth>);

    render(
      <MemoryRouter initialEntries={["/subject/42"]}>
        <Routes>
          <Route path="/subject/:id" element={<SubjectPage />} />
          <Route path="/user" element={<p>用户页</p>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("测试番剧")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "多选" }));

    expect(screen.getByText("用户页")).toBeInTheDocument();
  });
```

- [ ] **Step 3: Run SubjectPage tests to verify failure**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
```

Expected: FAIL because multi-select UI and batch handlers do not exist.

- [ ] **Step 4: Implement multi-select imports and state**

In `src/pages/SubjectPage.tsx`, update the following service import:

```ts
  markEpisodeWatched,
  markEpisodesWatched,
  saveFollowedSubject,
  unmarkEpisodeWatched,
  unmarkEpisodesWatched,
```

Add state near existing `sheet` and `statusMessage` state:

```ts
  const [isSelectingEpisodes, setIsSelectingEpisodes] = useState(false);
  const [selectedEpisodeIds, setSelectedEpisodeIds] = useState<Set<number>>(() => new Set());
```

In the `useEffect` that resets sheet/status for a new subject state, add:

```ts
    setIsSelectingEpisodes(false);
    setSelectedEpisodeIds(new Set());
```

- [ ] **Step 5: Implement multi-select handlers**

Add these functions near `openEpisodeSheet`:

```ts
  function openEpisodeSelection() {
    if (auth.status !== "authenticated" || !auth.user) {
      navigate("/user");
      return;
    }

    setStatusMessage(null);
    setSheet(null);
    setIsSelectingEpisodes(true);
    setSelectedEpisodeIds(new Set());
  }

  function closeEpisodeSelection() {
    setIsSelectingEpisodes(false);
    setSelectedEpisodeIds(new Set());
    setStatusMessage(null);
  }

  function toggleEpisodeSelection(episode: Episode) {
    setSelectedEpisodeIds((current) => {
      const next = new Set(current);
      if (next.has(episode.id)) {
        next.delete(episode.id);
      } else {
        next.add(episode.id);
      }
      return next;
    });
  }

  function handleEpisodeButtonClick(episode: Episode) {
    if (isSelectingEpisodes) {
      toggleEpisodeSelection(episode);
      return;
    }

    openEpisodeSheet(episode);
  }
```

Add these async handlers near `toggleEpisodeWatched`:

```ts
  async function markSelectedEpisodesWatched() {
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
      return;
    }

    const selectedEpisodes = episodes.filter((episode) => selectedEpisodeIds.has(episode.id));
    const episodesToMark = selectedEpisodes.filter((episode) => !userState.watchedEpisodeIds.has(episode.id));
    if (!selectedEpisodes.length) return;

    try {
      await markEpisodesWatched(auth.client, auth.user.id, state.data.id, episodesToMark);
      setUserState((current) => {
        const watchedEpisodeIds = new Set(current.watchedEpisodeIds);
        for (const episode of selectedEpisodes) {
          watchedEpisodeIds.add(episode.id);
        }
        return { ...current, watchedEpisodeIds };
      });
      setSelectedEpisodeIds(new Set());
      setStatusMessage(null);
    } catch {
      setStatusMessage("批量更新观看记录失败，请稍后重试");
    }
  }

  async function unmarkSelectedEpisodesWatched() {
    if (state.status !== "success" || auth.status !== "authenticated" || !auth.user) {
      return;
    }

    const selectedIds = episodes
      .filter((episode) => selectedEpisodeIds.has(episode.id) && userState.watchedEpisodeIds.has(episode.id))
      .map((episode) => episode.id);
    if (!selectedEpisodeIds.size) return;

    try {
      await unmarkEpisodesWatched(auth.client, auth.user.id, state.data.id, selectedIds);
      setUserState((current) => {
        const watchedEpisodeIds = new Set(current.watchedEpisodeIds);
        for (const episodeId of selectedIds) {
          watchedEpisodeIds.delete(episodeId);
        }
        return { ...current, watchedEpisodeIds };
      });
      setSelectedEpisodeIds(new Set());
      setStatusMessage(null);
    } catch {
      setStatusMessage("批量更新观看记录失败，请稍后重试");
    }
  }
```

- [ ] **Step 6: Update episode section JSX**

Before the returned `<main>`, add:

```ts
  const selectedEpisodeCount = selectedEpisodeIds.size;
```

Change the `<main>` opening tag:

```tsx
    <main className={`page-stack subject-page${isSelectingEpisodes ? " selecting-episodes" : ""}`}>
```

Replace the episode section heading:

```tsx
        <h2>集数</h2>
```

with:

```tsx
        <div className="detail-section-heading">
          <h2>集数</h2>
          {episodes.length ? (
            <button type="button" className="secondary-action" onClick={isSelectingEpisodes ? closeEpisodeSelection : openEpisodeSelection}>
              {isSelectingEpisodes ? "完成" : "多选"}
            </button>
          ) : null}
        </div>
```

Replace each episode button `className` and `onClick`:

```tsx
                className={[
                  userState.watchedEpisodeIds.has(episode.id) ? "watched" : "",
                  selectedEpisodeIds.has(episode.id) ? "selected" : ""
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-pressed={isSelectingEpisodes ? selectedEpisodeIds.has(episode.id) : undefined}
                key={episode.id}
                onClick={() => handleEpisodeButtonClick(episode)}
```

Add the bulk action bar before the existing `{sheet ? (...) : null}` block:

```tsx
      {isSelectingEpisodes ? (
        <div className="episode-bulk-bar" role="region" aria-label="批量设置集数状态">
          <span>已选择 {selectedEpisodeCount} 集</span>
          <button type="button" disabled={!selectedEpisodeCount} onClick={() => void markSelectedEpisodesWatched()}>
            标记看过
          </button>
          <button type="button" disabled={!selectedEpisodeCount} onClick={() => void unmarkSelectedEpisodesWatched()}>
            取消看过
          </button>
          <button type="button" onClick={closeEpisodeSelection}>
            完成
          </button>
        </div>
      ) : null}
```

- [ ] **Step 7: Run SubjectPage tests to verify pass**

Run:

```powershell
pnpm exec vitest run src/pages/SubjectPage.test.tsx
```

Expected: PASS.

- [ ] **Step 8: Commit multi-select UI**

Run if `git --version` succeeds:

```powershell
git add src/pages/SubjectPage.tsx src/pages/SubjectPage.test.tsx
git commit -m "feat: add subject episode multi-select actions"
```

---

### Task 6: Add Styles And Full Verification

**Files:**
- Modify: `src/styles/global.test.ts`
- Modify: `src/styles/global.css`
- Possible fixups in files touched by Tasks 1-5 if verification exposes issues.

- [ ] **Step 1: Write failing style regression tests**

Append these tests inside `describe("global styles", () => { ... })` in `src/styles/global.test.ts`:

```ts
  it("styles subject airing metadata and staff rows", () => {
    expect(cssRule(".airing-panel")).toContain("display: flex");
    expect(cssRule(".staff-grid article")).toContain("display: flex");
  });

  it("styles multi-select episode controls clear of the bottom navigation", () => {
    expect(cssRule(".episode-grid button.selected")).toContain("box-shadow");
    expect(cssRule(".episode-bulk-bar")).toContain("position: fixed");
    expect(cssRule(".subject-page.selecting-episodes")).toContain("padding-bottom");
  });
```

- [ ] **Step 2: Run style tests to verify failure**

Run:

```powershell
pnpm exec vitest run src/styles/global.test.ts
```

Expected: FAIL because the new selectors are not defined.

- [ ] **Step 3: Add CSS for metadata and bulk selection**

Append these rules near the existing subject detail styles in `src/styles/global.css`:

```css
.detail-section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.detail-section-heading h2 {
  margin: 0;
}

.secondary-action {
  min-height: 38px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
}

.secondary-action:hover,
.secondary-action:focus-visible {
  border-color: var(--brand);
  color: var(--brand-strong);
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}

.airing-panel {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0;
}

.airing-panel span {
  min-height: 32px;
  display: inline-flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  padding: 5px 9px;
  border: 1px solid rgba(40, 214, 208, 0.42);
  border-radius: 999px;
  background: rgba(40, 214, 208, 0.12);
  color: var(--brand-strong);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.staff-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}

.staff-grid article {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
}

.staff-grid img {
  width: 44px;
  height: 44px;
  flex: 0 0 auto;
  object-fit: cover;
  border-radius: 50%;
  background: var(--surface-2);
}

.staff-grid div {
  min-width: 0;
  display: grid;
  gap: 4px;
}

.staff-grid strong {
  color: var(--text);
  overflow-wrap: anywhere;
}

.staff-grid span {
  color: var(--muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.episode-grid button.selected {
  box-shadow:
    0 0 0 2px var(--bg),
    0 0 0 4px var(--brand-strong);
}

.subject-page.selecting-episodes {
  padding-bottom: calc(96px + env(safe-area-inset-bottom));
}

.episode-bulk-bar {
  position: fixed;
  left: 14px;
  right: 14px;
  bottom: calc(82px + env(safe-area-inset-bottom));
  z-index: 55;
  width: min(720px, calc(100% - 28px));
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: rgba(16, 22, 26, 0.98);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.46);
  backdrop-filter: blur(14px);
}

.episode-bulk-bar span {
  min-width: 96px;
  color: var(--muted);
  text-align: center;
}

.episode-bulk-bar button {
  min-height: 40px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
}

.episode-bulk-bar button:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.episode-bulk-bar button:not(:disabled):hover,
.episode-bulk-bar button:not(:disabled):focus-visible {
  border-color: var(--brand);
  color: var(--brand-strong);
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
```

- [ ] **Step 4: Run style tests to verify pass**

Run:

```powershell
pnpm exec vitest run src/styles/global.test.ts
```

Expected: PASS.

- [ ] **Step 5: Run focused feature tests**

Run:

```powershell
pnpm exec vitest run src/lib/bangumi/normalize.test.ts functions/api/routes.test.ts src/lib/following/followingService.test.ts src/pages/SubjectPage.test.tsx src/styles/global.test.ts
```

Expected: PASS.

- [ ] **Step 6: Run all tests**

Run:

```powershell
pnpm exec vitest run
```

Expected: PASS.

- [ ] **Step 7: Run TypeScript typecheck**

Run:

```powershell
pnpm exec tsc --noEmit
```

Expected: PASS.

- [ ] **Step 8: Run production build**

Run:

```powershell
pnpm build
```

Expected: PASS and Vite writes `dist`.

- [ ] **Step 9: Commit styles and final fixes**

Run if `git --version` succeeds:

```powershell
git add src/styles/global.css src/styles/global.test.ts src/types/anime.ts src/lib/bangumi src/lib/following src/pages/SubjectPage.tsx src/pages/SubjectPage.test.tsx functions/api docs/superpowers
git commit -m "feat: enhance subject detail episode actions"
```

If earlier task commits were made, this final commit should include only remaining verification fixes and the plan/spec documents.

---

## Self-Review

Spec coverage:

- Free multi-select episode mode: Task 5.
- Preserve single-episode sheet behavior: Task 5 keeps default click path and existing test coverage.
- Chinese summary before original summary: Task 1 normalization and Task 4 rendering.
- Staff below characters: Task 1 staff type/normalization, Task 2 API aggregation, Task 4 rendering.
- First air date, weekly update, and completion status: Task 1 airing derivation, Task 2 API payload, Task 4 display.
- Batch Supabase writes/deletes without a new table: Task 3 service helpers and Task 5 UI handlers.
- Styling and responsive constraints: Task 6.
- Full verification: Task 6.

No deferred markers:

- Every task includes concrete files, test code, implementation snippets, commands, expected outcomes, and commit commands.

Type consistency:

- `StaffPreview`, `AiringInfo`, `summaryOriginal`, `staff`, and `airing` are defined in Task 1 before being used by route and page tasks.
- Batch helpers are consistently named `markEpisodesWatched` and `unmarkEpisodesWatched`.
- Status values are consistently `upcoming`, `airing`, `completed`, and `unknown`.
