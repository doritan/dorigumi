import { afterEach, describe, expect, it, vi } from "vitest";
import { getCatalogPage, getRecommendations, getSchedule, searchAnimeImage } from "./client";

describe("API client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("includes weekday when schedule weekday is 0", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ data: [] })
    } as Response);

    await getSchedule(0, "match");

    expect(fetchMock).toHaveBeenCalledWith("/api/schedule?sort=match&weekday=0", { cache: "no-store" });
  });

  it("includes offset and limit when loading recommendations", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ data: [] })
    } as Response);

    await getRecommendations(24, 24);

    expect(fetchMock).toHaveBeenCalledWith("/api/recommendations?offset=24&limit=24", { cache: "no-store" });
  });

  it("stops catalog polling immediately when navigation aborts the request", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ progress: { loaded: 100, total: 200 } }, { status: 202 }));
    const controller = new AbortController();
    const reason = new Error("navigation");
    await expect(getCatalogPage({ sort: "heat", order: "desc", tags: ["科幻 & 冒险"] }, controller.signal,
      () => controller.abort(reason))).rejects.toBe(reason);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]), "https://test.local");
    expect(url.searchParams.get("tag")).toBe("科幻 & 冒险");
  });

  it("sends all unique tags and the keyword with the same platform and pagination snapshot", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ data: [], total: 0, offset: 24, updatedAt: 123 }));
    const controller = new AbortController();
    await getCatalogPage({ sort: "score", order: "asc", tags: [" 科幻 ", "科幻 & 冒险", "科幻", " "], platform: "剧场版", q: "测试", offset: 24, snapshot: 123 }, controller.signal);
    const url = new URL(String(fetchMock.mock.calls[0][0]), "https://test.local");
    expect(url.searchParams.getAll("tag")).toEqual(["科幻", "科幻 & 冒险"]);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ platform: "剧场版", q: "测试", offset: "24", snapshot: "123", sort: "score", order: "asc" });
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it("preserves all tags while polling a pending catalog", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(Response.json({ progress: { loaded: 100, total: 200 } }, { status: 202 }))
        .mockResolvedValueOnce(Response.json({ data: [], total: 0, offset: 0, updatedAt: 123 }));
      const result = getCatalogPage({ sort: "heat", order: "desc", tags: ["科幻", "悬疑"], platform: "TV" }, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(1000);
      await result;
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const params = new URL(String(fetchMock.mock.calls[1][0]), "https://test.local").searchParams;
      expect(params.getAll("tag")).toEqual(["科幻", "悬疑"]);
      expect(params.get("platform")).toBe("TV");
      expect(params.has("retry")).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it("bypasses browser cache for API requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ data: [] })
    } as Response);

    await getRecommendations(0, 24);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/recommendations?offset=0&limit=24",
      expect.objectContaining({ cache: "no-store" })
    );
  });

  it("uploads images as multipart data and lets fetch supply the boundary", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, json: async () => ({ data: { works: [], truncated: false } }) } as Response);
    const file = new File(["image"], "test.png", { type: "image/png" });
    await searchAnimeImage(file);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/image-search");
    expect(options?.method).toBe("POST");
    expect((options?.body as FormData).get("file")).toBeInstanceOf(File);
    expect(options?.headers).toBeUndefined();
  });

  it("turns HTML proxy errors into a Chinese retry message", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, json: async () => { throw new SyntaxError("Unexpected <"); } } as unknown as Response);
    await expect(searchAnimeImage(new File(["image"], "test.png"))).rejects.toThrow("识别服务暂不可用");
  });
});
