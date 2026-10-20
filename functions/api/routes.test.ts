import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestGet as recommendationsRoute, resetRecommendationCacheForTests } from "./recommendations";
import { onRequestGet as scheduleRoute, resetScheduleCacheForTests } from "./schedule";
import { onRequestGet as searchRoute } from "./search";
import { onRequestGet as subjectRoute } from "./subjects/[id]";
import { onRequestGet as commentsRoute } from "./subjects/[id]/comments";
import { resetSubjectDataCacheForTests } from "../_lib/subjectData";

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

function nextTrendingSubject(id: number, name: string, collection: Record<string, number> = { collect: 10 }) {
  return { subject: { id, name, images: { large: `${id}.jpg` }, collection } };
}

function subjectDetail(id: number, name: string, nameCn: string, collection: Record<string, number> = { collect: 10 }) {
  return { id, name, name_cn: nameCn, images: { large: `${id}.jpg` }, collection };
}

async function readData<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

afterEach(() => {
  resetSubjectDataCacheForTests();
  resetRecommendationCacheForTests();
  resetScheduleCacheForTests();
  vi.unstubAllGlobals();
});

describe("Bangumi API routes", () => {
  it("keeps subject details available when episodes fail without a cache", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/episodes?")) return new Response("unavailable", { status: 502 });
      return Response.json(url.endsWith("/42") ? subjectDetail(42, "Subject", "条目") : []);
    }));
    const response = await subjectRoute({ params: { id: "42" }, env: {} } as unknown as Parameters<typeof subjectRoute>[0]);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ data: { id: 42, title: "条目", episodes: [], episodesUnavailable: true } });
  });
  it("returns trending recommendations after filtering invalid subjects", async () => {
    mockBangumiFetch(
      {
        data: [
          { subject: { id: 0, name: "Invalid", images: { large: "invalid.jpg" } } },
          {},
          { subject: { id: 1, name: "No Cover", images: {}, collection: { collect: 10 } } },
          { subject: { id: 2, name: "Valid", images: { large: "valid.jpg" }, collection: { doing: 20 } } }
        ]
      },
      subjectDetail(1, "No Cover", "无封面"),
      subjectDetail(2, "Valid", "有效条目", { doing: 20 })
    );

    const response = await recommendationsRoute({ env: {} } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ data: Array<{ id: number }> }>(response);

    expect(body.data.map((item) => item.id).sort()).toEqual([1, 2]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps Bangumi trending order without extra heat or adult filtering", async () => {
    mockBangumiFetch(
      {
        data: [
          { subject: { id: 1, name: "Trend One", collection: { collect: 10 } } },
          { subject: { id: 2, name: "Low Heat", collection: { collect: 1 } } },
          { subject: { id: 3, name: "NSFW", collection: { collect: 1000 }, nsfw: true } },
          {
            subject: {
              id: 4,
              name: "Adult Tag",
              tags: [{ name: "Adult" }],
              collection: { collect: 1000 },
              nsfw: false
            }
          }
        ]
      },
      subjectDetail(1, "Trend One", "趋势一", { collect: 10 }),
      subjectDetail(2, "Low Heat", "低热度", { collect: 1 }),
      subjectDetail(3, "NSFW", "成人条目", { collect: 1000 }),
      subjectDetail(4, "Adult Tag", "成人标签", { collect: 1000 })
    );

    const response = await recommendationsRoute({
      request: new Request("https://dorigumi.test/api/recommendations?offset=0&limit=5"),
      env: {}
    } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ data: Array<{ id: number; heat?: number }> }>(response);

    expect(response.status).toBe(200);
    expect(body.data).toEqual([
      expect.objectContaining({ id: 1, heat: 10 }),
      expect.objectContaining({ id: 2, heat: 1 }),
      expect.objectContaining({ id: 3, heat: 1000 }),
      expect.objectContaining({ id: 4, heat: 1000 })
    ]);
  });

  it("loads recommendations from Bangumi Next trending", async () => {
    const calls = mockBangumiFetch(
      {
        data: [
          {
            subject: {
              id: 42,
              name: "Paged",
              images: { large: "paged.jpg" },
              collection: { doing: 100 }
            }
          }
        ]
      },
      subjectDetail(42, "Paged", "分页条目", { doing: 100 })
    );

    const response = await recommendationsRoute({
      request: new Request("https://dorigumi.test/api/recommendations?offset=0&limit=24"),
      env: {}
    } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ data: Array<{ id: number }> }>(response);
    const upstream = new URL(String(calls[0].input));

    expect(response.status).toBe(200);
    expect(upstream.origin).toBe("https://next.bgm.tv");
    expect(upstream.pathname).toBe("/p1/trending/subjects");
    expect(upstream.searchParams.get("type")).toBe("2");
    expect(upstream.searchParams.get("offset")).toBe("0");
    expect(upstream.searchParams.get("limit")).toBe("24");
    expect(calls[0].init?.method).toBeUndefined();
    expect(new Headers(calls[0].init?.headers).get("accept")).toBe("application/json");
    expect(body.data.map((item) => item.id)).toEqual([42]);
  });

  it("uses v0 subject Chinese titles while preserving trending order", async () => {
    mockBangumiFetch(
      {
        data: [nextTrendingSubject(1, "Japanese One"), nextTrendingSubject(2, "Japanese Two")]
      },
      subjectDetail(1, "Japanese One", "中文标题一"),
      subjectDetail(2, "Japanese Two", "中文标题二")
    );

    const response = await recommendationsRoute({
      request: new Request("https://dorigumi.test/api/recommendations?offset=0&limit=2"),
      env: {}
    } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ data: Array<{ id: number; title: string; originalTitle: string }> }>(response);

    expect(body.data.map((item) => item.id)).toEqual([1, 2]);
    expect(body.data.map((item) => item.title)).toEqual(["中文标题一", "中文标题二"]);
    expect(body.data.map((item) => item.originalTitle)).toEqual(["Japanese One", "Japanese Two"]);
  });

  it("falls back to trending titles when a v0 subject detail request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ data: [nextTrendingSubject(1, "Fallback Title")] }), {
            headers: { "content-type": "application/json" }
          })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ message: "missing" }), { status: 404 }))
    );

    const response = await recommendationsRoute({
      request: new Request("https://dorigumi.test/api/recommendations?offset=0&limit=1"),
      env: {}
    } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ data: Array<{ id: number; title: string }> }>(response);

    expect(response.status).toBe(200);
    expect(body.data).toEqual([expect.objectContaining({ id: 1, title: "Fallback Title" })]);
  });

  it("fetches more trending pages and removes duplicate subject ids", async () => {
    const firstPage = Array.from({ length: 23 }, (_, index) => nextTrendingSubject(1000 + index, `Trend ${index}`, { collect: 1 }));
    const calls = mockBangumiFetch(
      {
        data: [...firstPage, { subject: { id: 1, name: "Trend One", collection: { collect: 100 } } }]
      },
      ...firstPage.map((item) => subjectDetail(item.subject.id, item.subject.name, `${item.subject.name} CN`, { collect: 1 })),
      subjectDetail(1, "Trend One", "趋势一", { collect: 100 }),
      {
        data: [
          { subject: { id: 1, name: "Duplicate", collection: { collect: 100 } } },
          { subject: { id: 2, name: "Trend Two", collection: { collect: 200 } } }
        ]
      },
      subjectDetail(2, "Trend Two", "趋势二", { collect: 200 })
    );

    const response = await recommendationsRoute({
      request: new Request("https://dorigumi.test/api/recommendations?offset=23&limit=3"),
      env: {}
    } as Parameters<typeof recommendationsRoute>[0]);
    const body = await readData<{ data: Array<{ id: number }> }>(response);

    const trendingCalls = calls.filter((call) => new URL(String(call.input)).origin === "https://next.bgm.tv");
    expect(trendingCalls).toHaveLength(2);
    expect(body.data.map((item) => item.id)).toEqual([1, 2]);
  });

  it("clamps recommendation limits to one page", async () => {
    const calls = mockBangumiFetch({ data: [] });

    await recommendationsRoute({
      request: new Request("https://dorigumi.test/api/recommendations?offset=-10&limit=200"),
      env: {}
    } as Parameters<typeof recommendationsRoute>[0]);
    const upstream = new URL(String(calls[0].input));

    expect(upstream.searchParams.get("offset")).toBe("0");
    expect(upstream.searchParams.get("limit")).toBe("24");
  });

  it("searches anime and live-action subjects while including NSFW results", async () => {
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
      filter: { type: [2, 6], nsfw: true }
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

  it("sorts returned keyword matches ascending while keeping unrated matches last", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ total: 50, limit: 20, data: [
      { id: 50, rating: { score: 9 } }, { id: 3, rating: { score: 0 } },
      { id: 2, rating: { score: 4 } }, { id: 1, rating: { score: 3 } }
    ] }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await searchRoute({ request: new Request("https://test.local/api/search?q=test&sort=score&order=asc"), env: {} } as Parameters<typeof searchRoute>[0]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await response.json()).toMatchObject({ data: [{ id: 1 }, { id: 2 }, { id: 50 }, { id: 3 }] });
  });

  it("normalizes schedule days and filters by weekday", async () => {
    mockBangumiFetch([
      {
        weekday: { id: 1, cn: "Monday", en: "Mon" },
        items: [{ id: 1, name: "Skipped", images: { large: "1.jpg" } }]
      },
      {
        weekday: { id: 2, cn: "Tuesday", ja: "Tuesday" },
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

  it("reuses the calendar payload across schedule weekday requests", async () => {
    const calls = mockBangumiFetch([
      {
        weekday: { id: 1, cn: "Monday" },
        items: [{ id: 1, name: "Monday show", images: { large: "1.jpg" }, collection: { doing: 1 } }]
      },
      {
        weekday: { id: 2, cn: "Tuesday" },
        items: [{ id: 2, name: "Tuesday show", images: { large: "2.jpg" }, collection: { doing: 2 } }]
      }
    ]);

    const monday = await scheduleRoute({
      request: new Request("https://dorigumi.test/api/schedule?weekday=1&sort=heat"),
      env: {}
    } as Parameters<typeof scheduleRoute>[0]);
    const tuesday = await scheduleRoute({
      request: new Request("https://dorigumi.test/api/schedule?weekday=2&sort=score"),
      env: {}
    } as Parameters<typeof scheduleRoute>[0]);
    const mondayBody = await readData<{ data: Array<{ weekday: { id: number }; items: Array<{ id: number }> }> }>(
      monday
    );
    const tuesdayBody = await readData<{ data: Array<{ weekday: { id: number }; items: Array<{ id: number }> }> }>(
      tuesday
    );

    expect(calls).toHaveLength(1);
    expect(mondayBody.data[0].weekday.id).toBe(1);
    expect(tuesdayBody.data[0].weekday.id).toBe(2);
    expect(tuesdayBody.data[0].items.map((item) => item.id)).toEqual([2]);
  });

  it("deduplicates concurrent schedule requests", async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(
        JSON.stringify([
          {
            weekday: { id: 1, cn: "Monday" },
            items: [{ id: 1, name: "Monday show", images: { large: "1.jpg" } }]
          },
          {
            weekday: { id: 2, cn: "Tuesday" },
            items: [{ id: 2, name: "Tuesday show", images: { large: "2.jpg" } }]
          }
        ]),
        { headers: { "content-type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const [monday, tuesday] = await Promise.all([
      scheduleRoute({
        request: new Request("https://dorigumi.test/api/schedule?weekday=1"),
        env: {}
      } as Parameters<typeof scheduleRoute>[0]),
      scheduleRoute({
        request: new Request("https://dorigumi.test/api/schedule?weekday=2"),
        env: {}
      } as Parameters<typeof scheduleRoute>[0])
    ]);
    const mondayBody = await readData<{ data: Array<{ weekday: { id: number } }> }>(monday);
    const tuesdayBody = await readData<{ data: Array<{ weekday: { id: number } }> }>(tuesday);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mondayBody.data[0].weekday.id).toBe(1);
    expect(tuesdayBody.data[0].weekday.id).toBe(2);
  });

  it("retries a transient calendar failure before returning schedule data", async () => {
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length === 1) {
        return new Response(JSON.stringify({ message: "upstream busy" }), { status: 503 });
      }
      return new Response(
        JSON.stringify([
          {
            weekday: { id: 2, cn: "Tuesday" },
            items: [{ id: 2, name: "Tuesday show", images: { large: "2.jpg" } }]
          }
        ]),
        { headers: { "content-type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await scheduleRoute({
      request: new Request("https://dorigumi.test/api/schedule?weekday=2"),
      env: {}
    } as Parameters<typeof scheduleRoute>[0]);
    const body = await readData<{ data: Array<{ weekday: { id: number }; items: Array<{ id: number }> }> }>(response);

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(body.data[0].weekday.id).toBe(2);
  });

  it("retries two transient calendar failures before returning schedule data", async () => {
    const fetchMock = vi.fn(async () => {
      if (fetchMock.mock.calls.length <= 2) {
        return new Response(JSON.stringify({ message: "upstream busy" }), { status: 502 });
      }
      return new Response(
        JSON.stringify([
          {
            weekday: { id: 2, cn: "Tuesday" },
            items: [{ id: 2, name: "Tuesday show", images: { large: "2.jpg" } }]
          }
        ]),
        { headers: { "content-type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await scheduleRoute({
      request: new Request("https://dorigumi.test/api/schedule?weekday=2"),
      env: {}
    } as Parameters<typeof scheduleRoute>[0]);
    const body = await readData<{ data: Array<{ weekday: { id: number }; items: Array<{ id: number }> }> }>(response);

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(body.data[0].weekday.id).toBe(2);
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
    expect(body.error.message).toBeTruthy();
  });

  it("keeps both continuous and seasonal episode numbers in the subject API", async () => {
    mockBangumiFetch(
      { id: 530110, name: "MFゴースト 3rd Season" },
      { data: [{ id: 1595094, sort: 26, ep: 2 }, { id: 1595093, sort: 25, ep: 1 }] },
      [],
      []
    );
    const response = await subjectRoute({ params: { id: "530110" }, env: {} } as unknown as Parameters<typeof subjectRoute>[0]);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { episodes: [
      { id: 1595093, sort: 25, ep: 1 }, { id: 1595094, sort: 26, ep: 2 }
    ] } });
  });

  it("aggregates subject details, episodes, characters, and collection counts", async () => {
    mockBangumiFetch(
      {
        id: 42,
        name: "Subject",
        images: { large: "subject.jpg" },
        date: "2026-07-04",
        platform: "TV",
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
        staff: Array<{ id: number; name: string; relation?: string }>;
        airing?: { firstAirDate?: string; weekdayLabel?: string; time?: string; status: string };
        collection?: { wish: number; doing: number; collect: number; onHold: number; dropped: number };
      };
    }>(response);

    expect(body.data.id).toBe(42);
    expect(body.data.platform).toBe("TV");
    expect(body.data.totalEpisodes).toBe(12);
    expect(body.data.episodes.map((episode) => episode.id)).toEqual([1, 2]);
    expect(body.data.characters.map((character) => character.id)).toEqual([9]);
    expect(body.data.staff).toEqual([expect.objectContaining({ id: 100, name: "Staff Name", relation: "导演" })]);
    expect(body.data.airing).toMatchObject({
      firstAirDate: "2026-07-04",
      weekdayLabel: "周六",
      time: "23:30"
    });
    expect(body.data.collection).toEqual({ wish: 1, doing: 2, collect: 3, onHold: 4, dropped: 5 });
  });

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

  it("returns empty comments until a stable source is confirmed", async () => {
    const response = await commentsRoute({} as Parameters<typeof commentsRoute>[0]);
    const body = await readData<{ data: unknown[] }>(response);

    expect(body.data).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
  });
});
