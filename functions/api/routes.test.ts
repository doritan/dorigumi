import { describe, expect, it, vi, afterEach } from "vitest";
import { onRequestGet as recommendationsRoute } from "./recommendations";
import { onRequestGet as scheduleRoute } from "./schedule";
import { onRequestGet as searchRoute } from "./search";
import { onRequestGet as subjectRoute } from "./subjects/[id]";
import { onRequestGet as commentsRoute } from "./subjects/[id]/comments";

function mockBangumiFetch(...payloads: unknown[]) {
  const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input, init });
    const payload = payloads.shift();
    return new Response(JSON.stringify(payload), {
      headers: { "content-type": "application/json" }
    });
  });

  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function mockBangumiNonOk(status = 503) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ message: "upstream failed" }), { status }))
  );
}

async function readData<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Bangumi API routes", () => {
  it("returns cached recommendations after filtering invalid cards", async () => {
    mockBangumiFetch({
      data: [
        { id: 0, name: "Invalid", images: { large: "invalid.jpg" } },
        { id: 1, name: "No Cover", images: {} },
        { id: 2, name: "Valid", images: { large: "valid.jpg" }, collection: { doing: 10 } }
      ]
    });

    const response = await recommendationsRoute({ env: {} } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ data: Array<{ id: number }> }>(response);

    expect(body.data.map((item) => item.id)).toEqual([2]);
    expect(response.headers.get("cache-control")).toBe("public, max-age=1800");
  });

  it("keeps JSON content-type when search posts to Bangumi", async () => {
    const calls = mockBangumiFetch({
      data: [
        { id: 1, name: "Cooler", images: { large: "1.jpg" }, collection: { doing: 1 } },
        { id: 2, name: "Hotter", images: { large: "2.jpg" }, collection: { doing: 100 } }
      ]
    });

    const response = await searchRoute({
      request: new Request("https://dorigumi.test/api/search?q=one%20piece&sort=heat"),
      env: {}
    } as Parameters<typeof searchRoute>[0]);
    const body = await readData<{ data: Array<{ id: number }> }>(response);

    expect(body.data.map((item) => item.id)).toEqual([2, 1]);
    expect(String(calls[0].input)).toContain("/v0/search/subjects?limit=40");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({
      keyword: "one piece",
      sort: "heat",
      filter: { type: [2] }
    });
    expect(new Headers(calls[0].init?.headers).get("content-type")).toBe("application/json");
  });

  it("returns an empty cached search result for blank queries", async () => {
    const calls = mockBangumiFetch({ data: [] });

    const response = await searchRoute({
      request: new Request("https://dorigumi.test/api/search?q=%20"),
      env: {}
    } as Parameters<typeof searchRoute>[0]);
    const body = await readData<{ data: unknown[] }>(response);

    expect(body.data).toEqual([]);
    expect(calls).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
  });

  it("normalizes schedule days and filters by weekday", async () => {
    mockBangumiFetch([
      {
        weekday: { id: 1, cn: "Monday", en: "Mon" },
        items: [{ id: 1, name: "Skipped", images: { large: "1.jpg" } }]
      },
      {
        weekday: { id: 2, cn: "Tuesday", ja: "火曜日" },
        items: [
          { id: 2, name: "Lower", images: { large: "2.jpg" }, rating: { score: 6 } },
          { id: 3, name: "Higher", images: { large: "3.jpg" }, rating: { score: 9 } }
        ]
      }
    ]);

    const response = await scheduleRoute({
      request: new Request("https://dorigumi.test/api/schedule?weekday=2&sort=score"),
      env: {}
    } as Parameters<typeof scheduleRoute>[0]);
    const body = await readData<{ data: Array<{ weekday: { id: number }; items: Array<{ id: number }> }> }>(response);

    expect(body.data).toHaveLength(1);
    expect(body.data[0].weekday.id).toBe(2);
    expect(body.data[0].items.map((item) => item.id)).toEqual([3, 2]);
  });

  it("treats malformed schedule items as empty", async () => {
    mockBangumiFetch([
      {
        weekday: { id: 3, cn: "Wednesday" },
        items: { id: 4, name: "Not an array" }
      }
    ]);

    const response = await scheduleRoute({
      request: new Request("https://dorigumi.test/api/schedule"),
      env: {}
    } as Parameters<typeof scheduleRoute>[0]);
    const body = await readData<{ data: Array<{ weekday: { id: number }; items: unknown[] }> }>(response);

    expect(response.status).toBe(200);
    expect(body.data).toEqual([{ weekday: { id: 3, cn: "Wednesday" }, items: [] }]);
  });

  it("returns a 502 user-facing error when Bangumi is non-OK", async () => {
    mockBangumiNonOk();

    const response = await recommendationsRoute({ env: {} } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ error: { message: string } }>(response);

    expect(response.status).toBe(502);
    expect(body.error.message).toBeTruthy();
  });

  it("rejects non-numeric subject ids", async () => {
    const response = await subjectRoute({ params: { id: "abc" }, env: {} } as unknown as Parameters<
      typeof subjectRoute
    >[0]);
    const body = await readData<{ error: { message: string } }>(response);

    expect(response.status).toBe(400);
    expect(body.error.message).toBe("番剧 ID 无效。");
  });

  it("aggregates subject details, episodes, characters, and collection counts", async () => {
    mockBangumiFetch(
      {
        id: 42,
        name: "Subject",
        images: { large: "subject.jpg" },
        platform: "TV",
        total_episodes: 12,
        collection: { wish: 1, doing: 2, collect: 3, on_hold: 4, dropped: 5 }
      },
      {
        data: [
          { id: 2, sort: 2, name: "Second" },
          { id: 1, sort: 1, name: "First" }
        ]
      },
      [{ id: 9, name: "Hero", relation: "主角", images: { large: "hero.jpg" } }, { id: 0, name: "Ignored" }]
    );

    const response = await subjectRoute({ params: { id: "42" }, env: {} } as unknown as Parameters<
      typeof subjectRoute
    >[0]);
    const body = await readData<{
      data: {
        id: number;
        platform?: string;
        totalEpisodes?: number;
        episodes: Array<{ id: number }>;
        characters: Array<{ id: number }>;
        collection?: { wish: number; doing: number; collect: number; onHold: number; dropped: number };
      };
    }>(response);

    expect(body.data.id).toBe(42);
    expect(body.data.platform).toBe("TV");
    expect(body.data.totalEpisodes).toBe(12);
    expect(body.data.episodes.map((episode) => episode.id)).toEqual([1, 2]);
    expect(body.data.characters.map((character) => character.id)).toEqual([9]);
    expect(body.data.collection).toEqual({ wish: 1, doing: 2, collect: 3, onHold: 4, dropped: 5 });
  });

  it("returns empty comments until a stable source is confirmed", async () => {
    const response = await commentsRoute({} as Parameters<typeof commentsRoute>[0]);
    const body = await readData<{ data: unknown[] }>(response);

    expect(body.data).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
  });
});
