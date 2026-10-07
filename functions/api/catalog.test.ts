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
        return { id, name: `Anime ${id}`, name_cn: `番剧 ${id}`, collection: { collect: id }, rating: { score: id / 100 }, tags: [{ name: "科幻" }] };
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
  });

  it("matches exact tags rather than title keywords or partial tags", async () => {
    restoreCatalogSnapshot({ version: 1, updatedAt: Date.now(), items: [card(1, ["恋爱"]), card(2, ["恋爱喜剧"]), { ...card(3, []), title: "恋爱" }] });
    const response = await onRequestGet(context("tag=" + encodeURIComponent("恋爱")));
    expect(await response.json()).toMatchObject({ total: 1, data: [{ id: 1 }] });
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
    restoreCatalogSnapshot({ version: 1, updatedAt: oldTime, items: [card(1)] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ total: 1, data: [{ id: 2, name: "New" }] })));
    await ensureAnimeCatalog({});
    const response = await onRequestGet(context(`snapshot=${oldTime}`));
    expect(await response.json()).toMatchObject({ updatedAt: oldTime, data: [{ id: 1 }] });
    expect((await onRequestGet(context("snapshot=1"))).status).toBe(409);
  });
});
