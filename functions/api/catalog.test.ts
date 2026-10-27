import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureAnimeCatalog, getCatalogProgress, getCatalogSnapshot, resetAnimeCatalogForTests, restoreCatalogSnapshot } from "../_lib/animeCatalog";
import * as catalog from "../_lib/animeCatalog";
import type { CatalogPage } from "../../src/types/anime";
import { onRequestGet } from "./catalog";

const card = (id: number, tags = ["科幻"]) => ({ id, title: `番剧 ${id}`, originalTitle: `Anime ${id}`, cover: "", heat: id, score: id / 100, tags });
const context = (query = "") => ({ request: new Request(`https://test.local/api/catalog?${query}`), env: {} }) as Parameters<typeof onRequestGet>[0];

afterEach(() => { resetAnimeCatalogForTests(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("complete anime catalog", () => {
  it.each(["heat", "score"] as const)("filters inclusive score bounds across the full catalog before %s sorting and pagination", async (sort) => {
    restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [
      { ...card(1), score: 7.4, heat: 500 },
      { ...card(2), score: 7.5, heat: 30 },
      { ...card(3), score: 8, heat: 10 },
      { ...card(4), score: 8.5, heat: 20 },
      { ...card(5), score: 8.6, heat: 600 },
      { ...card(6), score: 0, heat: 700 },
      { ...card(7), score: undefined, heat: 800 }
    ] });
    const query = `minScore=7.5&maxScore=8.5&sort=${sort}&limit=2`;
    const desc = await (await onRequestGet(context(query))).json() as CatalogPage;
    expect(desc).toMatchObject({ total: 3, nextOffset: 2, hasMore: true });
    expect(desc.data.map((item) => item.id)).toEqual(sort === "heat" ? [2, 4] : [4, 3]);
    const asc = await (await onRequestGet(context(`${query}&order=asc`))).json() as CatalogPage;
    expect(asc.data.map((item) => item.id)).toEqual(sort === "heat" ? [3, 4] : [2, 3]);
    const last = await (await onRequestGet(context(`${query}&offset=2`))).json() as CatalogPage;
    expect(last).toMatchObject({ total: 3, nextOffset: 3, hasMore: false });
    expect(last.data.map((item) => item.id)).toEqual(sort === "heat" ? [3] : [2]);
  });

  it("supports single-sided, equal, and zero bounds and combines scores with tags, platform, and title", async () => {
    restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [
      { ...card(1), score: 8, platform: "TV", title: "测试一" },
      { ...card(2), score: 7.5, platform: "TV", title: "测试二" },
      { ...card(3), score: 0, platform: "TV", title: "测试三" },
      { ...card(4), score: undefined, platform: "TV", title: "测试四" },
      { ...card(5), score: 8, platform: "WEB", title: "测试五" },
      { ...card(6, ["日常"]), score: 8, platform: "TV", title: "测试六" },
      { ...card(7), score: 8, platform: "TV", title: "其他" },
      { ...card(8), score: 10, platform: "TV", title: "测试八" }
    ] });
    const base = String(new URLSearchParams({ tag: "科幻", platform: "TV", q: "测试" }));
    expect(await (await onRequestGet(context(`${base}&minScore=8&maxScore=8`))).json()).toMatchObject({ total: 1, data: [{ id: 1 }] });
    expect(await (await onRequestGet(context(`${base}&minScore=8`))).json()).toMatchObject({ total: 2, data: [{ id: 8 }, { id: 1 }] });
    expect(await (await onRequestGet(context(`${base}&maxScore=7.5`))).json()).toMatchObject({ total: 1, data: [{ id: 2 }] });
    expect(await (await onRequestGet(context("maxScore=0"))).json()).toMatchObject({ total: 0, data: [] });
    expect(await (await onRequestGet(context("minScore=0&maxScore=10"))).json()).toMatchObject({ total: 6 });
    expect(await (await onRequestGet(context("minScore=&maxScore=%20"))).json()).toMatchObject({ total: 8 });
  });

  it.each(["minScore=-1", "maxScore=10.1", "minScore=NaN", "maxScore=Infinity", "minScore=nope", "minScore=9&maxScore=7", "minScore=0x8"])("rejects invalid bounds without fetching: %s", async (query) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await onRequestGet(context(query))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads beyond the search API's 1000 results and sorts the complete catalog before paginating", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/v0/subjects");
      const offset = Number(url.searchParams.get("offset"));
      return Response.json({ total: 1205, data: Array.from({ length: Math.min(100, 1205 - offset) }, (_, index) => {
        const id = offset + index + 1;
        return { id, name: `Anime ${id}`, name_cn: `番剧 ${id}`, platform: "TV", collection: { collect: id }, rating: { score: id / 100 }, tags: [{ name: "科幻" }] };
      }) });
    });
    vi.stubGlobal("fetch", fetchMock);
    await ensureAnimeCatalog({});
    const descending = await onRequestGet(context("sort=heat&limit=2"));
    expect(await descending.json()).toMatchObject({ total: 1205, data: [{ id: 1205 }, { id: 1204 }] });
    const ascending = await onRequestGet(context("sort=heat&order=asc&offset=2&limit=2"));
    expect(await ascending.json()).toMatchObject({ total: 1205, data: [{ id: 3 }, { id: 4 }] });
    expect(fetchMock).toHaveBeenCalledTimes(13);
    expect(getCatalogSnapshot()?.version).toBe(2);
    expect(getCatalogSnapshot()?.items[0].platform).toBe("TV");
  });

  it("matches exact tags rather than title keywords or partial tags", async () => {
    restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [card(1, ["恋爱"]), card(2, ["恋爱喜剧"]), { ...card(3, []), title: "恋爱" }] });
    const response = await onRequestGet(context("tag=" + encodeURIComponent("恋爱")));
    expect(await response.json()).toMatchObject({ total: 1, data: [{ id: 1 }] });
  });

  it("requires every tag and combines the intersection with platform, keyword, sort, and pagination", async () => {
    restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [
      { ...card(1, ["科幻", "悬疑"]), platform: "TV", title: "测试一" },
      { ...card(2, ["科幻"]), platform: "TV", title: "测试二" },
      { ...card(3, ["悬疑"]), platform: "TV", title: "测试三" },
      { ...card(4, ["科幻", "悬疑"]), platform: "剧场版", title: "测试四" },
      { ...card(5, ["科幻", "悬疑"]), platform: "TV", title: "其他番剧" },
      { ...card(6, ["科幻", "悬疑"]), platform: "TV", title: "测试六" },
      { ...card(7, ["科幻", "悬疑推理"]), platform: "TV", title: "测试七" }
    ] });
    const query = new URLSearchParams({ platform: "TV", q: "测试", sort: "heat", order: "asc", offset: "1", limit: "1" });
    for (const tag of [" 科幻 ", "悬疑", "科幻", " "]) query.append("tag", tag);
    expect(await (await onRequestGet(context(String(query)))).json()).toMatchObject({ total: 2, offset: 1, data: [{ id: 6 }] });
  });

  it("keeps punctuation within each tag and ignores empty tag parameters", async () => {
    restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [card(1, ["科幻 & 冒险", "漫画改"]), card(2, ["科幻", "冒险", "漫画改"])] });
    const query = new URLSearchParams();
    for (const tag of ["科幻 & 冒险", "漫画改"]) query.append("tag", tag);
    expect(await (await onRequestGet(context(String(query)))).json()).toMatchObject({ total: 1, data: [{ id: 1 }] });
    expect(await (await onRequestGet(context("tag=&tag=%20"))).json()).toMatchObject({ total: 2 });
  });

  it("filters by official platform, exact tag, and either title before sorting and paginating", async () => {
    restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [
      { ...card(1, ["科幻", "TV"]), platform: "剧场版", title: "测试一" },
      { ...card(2, ["科幻", "剧场版"]), platform: "TV", title: "测试二" },
      { ...card(3, ["科幻"]), platform: "剧场版", originalTitle: "TEST three" },
      { ...card(4, ["科幻战斗"]), platform: "剧场版", title: "测试四" },
      { ...card(5, ["科幻"]), platform: "剧场版", title: "其他作品" },
      { ...card(6, ["科幻"]), platform: "剧场版", title: "测试六" }
    ] });
    const query = new URLSearchParams({ tag: "科幻", platform: "剧场版", q: "测试", sort: "heat", order: "asc", offset: "1", limit: "1" });
    expect(await (await onRequestGet(context(String(query)))).json()).toMatchObject({ total: 2, offset: 1, data: [{ id: 6 }] });
    query.set("q", "test");
    query.set("offset", "0");
    expect(await (await onRequestGet(context(String(query)))).json()).toMatchObject({ total: 1, data: [{ id: 3 }] });
    query.delete("q");
    query.delete("tag");
    query.set("limit", "24");
    expect(await (await onRequestGet(context(String(query)))).json()).toMatchObject({ total: 5, data: [{ id: 1 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 6 }] });
  });

  it("rejects old caches so platform filters rebuild complete metadata", async () => {
    expect(restoreCatalogSnapshot({ version: 1, updatedAt: Date.now(), items: [card(1)] })).toBe(false);
    expect(restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [{ ...card(1), platform: 2 }] })).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ total: 1, data: [{ id: 1, name: "Anime", platform: "OVA" }] })));
    await ensureAnimeCatalog({});
    expect(await (await onRequestGet(context("platform=OVA"))).json()).toMatchObject({ total: 1, data: [{ id: 1, platform: "OVA" }] });
  });

  it("rejects invalid playback types before starting catalog synchronization", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await onRequestGet(context("platform=invalid"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never exposes a partially loaded catalog after an upstream failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (new URL(String(input)).pathname === "/v0/search/subjects") return new Response("Unavailable", { status: 503 });
      if (new URL(String(input)).searchParams.get("offset") !== "0") return new Response("Unavailable", { status: 503 });
      return Response.json({ total: 101, data: Array.from({ length: 100 }, (_, index) => ({ id: index + 1 })) });
    }));
    await ensureAnimeCatalog({});
    expect(getCatalogSnapshot()).toBeNull();
    expect(getCatalogProgress().failed).toBe(true);
    expect((await onRequestGet(context())).status).toBe(502);
  });

  it("keeps the previous snapshot available for pagination while refreshing atomically", async () => {
    vi.useFakeTimers();
    const oldTime = Date.now() - 2 * 86400_000;
    restoreCatalogSnapshot({ version: 2, updatedAt: oldTime, items: [card(1)] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ total: 1, data: [{ id: 2, name: "New" }] })));
    await ensureAnimeCatalog({});
    const response = await onRequestGet(context(`snapshot=${oldTime}`));
    expect(await response.json()).toMatchObject({ updatedAt: oldTime, data: [{ id: 1 }] });
    expect((await onRequestGet(context("snapshot=1"))).status).toBe(409);
  });
});

describe("catalog first-page preview", () => {
  function deferCatalog() {
    return vi.spyOn(catalog, "ensureAnimeCatalog").mockReturnValue(new Promise<void>(() => {}));
  }

  it("filters preview scores with the same inclusive bounds while keeping the upstream cursor", async () => {
    deferCatalog();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({ total: 100, data: [
      { id: 1, rating: { score: 7.4 } }, { id: 2, rating: { score: 7.5 } },
      { id: 3, rating: { score: 8.5 } }, { id: 4, rating: { score: 8.6 } },
      { id: 5, rating: { score: 0 } }, { id: 6 }
    ] })));
    const result = await (await onRequestGet(context("minScore=7.5&maxScore=8.5&sort=score&order=asc&limit=20"))).json() as CatalogPage;
    expect(result).toMatchObject({ total: null, source: "search", nextOffset: 24, hasMore: true });
    expect(result.data.map((item) => item.id)).toEqual([2, 3]);
  });

  it("returns 24 cards immediately without waiting for a complete catalog or fetching later search pages", async () => {
    const refresh = deferCatalog();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/v0/search/subjects");
      expect(refresh).not.toHaveBeenCalled();
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      return Response.json({ total: 1000, data: Array.from({ length: limit }, (_, index) => ({ id: offset + index + 1, name: `Anime ${offset + index + 1}` })) });
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await onRequestGet(context());
    expect(response.status).toBe(200);
    const page = await response.json() as CatalogPage;
    expect(page).toMatchObject({ source: "search", total: null, offset: 0, nextOffset: 24, hasMore: true });
    expect(page.data).toHaveLength(24);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("preserves exact AND tags, official format, and title matching on preview pages", async () => {
    deferCatalog();
    const subjects = [
      { id: 1, name: "测试一", platform: "TV", tags: [{ name: "科幻" }, { name: "悬疑" }] },
      { id: 2, name: "测试二", platform: "TV", tags: [{ name: "科幻" }] },
      { id: 3, name: "测试三", platform: "剧场版", tags: [{ name: "科幻" }, { name: "悬疑" }, { name: "TV" }] },
      { id: 4, name: "其他作品", platform: "TV", tags: [{ name: "科幻" }, { name: "悬疑" }] },
      { id: 5, name: "测试五", platform: "TV", tags: [{ name: "科幻" }, { name: "悬疑推理" }] },
    ];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({ keyword: "测试", sort: "score", filter: { type: [2], tag: ["科幻", "悬疑"] } });
      return Response.json({ total: subjects.length, data: subjects });
    });
    vi.stubGlobal("fetch", fetchMock);
    const query = new URLSearchParams({ platform: "TV", q: "测试", sort: "score" });
    for (const tag of [" 科幻 ", "悬疑", "科幻", " "]) query.append("tag", tag);
    expect(await (await onRequestGet(context(String(query)))).json()).toMatchObject({
      data: [{ id: 1 }], total: null, nextOffset: 5, hasMore: false
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("uses the upstream offset after sparse filtering and bounds work per page", async () => {
    deferCatalog();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const offset = Number(url.searchParams.get("offset"));
      return Response.json({ total: 1000, data: Array.from({ length: 20 }, (_, index) => ({ id: offset + index + 1, platform: "TV" })) });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await (await onRequestGet(context("platform=OVA"))).json()).toMatchObject({ data: [], nextOffset: 80, hasMore: true });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(await (await onRequestGet(context("platform=OVA&offset=80&source=search"))).json()).toMatchObject({ data: [], nextOffset: 160 });
    expect(new URL(String(fetchMock.mock.calls[4][0])).searchParams.get("offset")).toBe("80");
  });

  it("keeps preview cursors pinned when a complete catalog appears and uses the full catalog after refresh", async () => {
    deferCatalog();
    restoreCatalogSnapshot({ version: 2, updatedAt: Date.now(), items: [card(99)] });
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ total: 25, data: [{ id: 25, name: "Preview" }] }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await (await onRequestGet(context("source=search&offset=24"))).json()).toMatchObject({ source: "search", data: [{ id: 25 }], nextOffset: 25, hasMore: false });
    expect(await (await onRequestGet(context())).json()).toMatchObject({ source: "catalog", total: 1, data: [{ id: 99 }] });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("stops at the preview boundary and reports upstream failures without exposing partial pages", async () => {
    deferCatalog();
    const fetchMock = vi.fn().mockResolvedValue(new Response("Unavailable", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await (await onRequestGet(context("source=search&offset=1000"))).json()).toMatchObject({ data: [], hasMore: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await onRequestGet(context())).status).toBe(502);
  });
});
