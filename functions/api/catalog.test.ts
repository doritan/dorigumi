import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureAnimeCatalog, getCatalogProgress, getCatalogSnapshot, resetAnimeCatalogForTests, restoreCatalogSnapshot } from "../_lib/animeCatalog";
import { onRequestGet } from "./catalog";

const card = (id: number, tags = ["科幻"]) => ({ id, title: `番剧 ${id}`, originalTitle: `Anime ${id}`, cover: "", heat: id, score: id / 100, tags });
const context = (query = "") => ({ request: new Request(`https://test.local/api/catalog?${query}`), env: {} }) as Parameters<typeof onRequestGet>[0];

afterEach(() => { resetAnimeCatalogForTests(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("complete anime catalog", () => {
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
    const pendingResponse = await onRequestGet(context("sort=heat"));
    expect(pendingResponse.status).toBe(202);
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
    expect((await onRequestGet(context("platform=OVA"))).status).toBe(202);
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
