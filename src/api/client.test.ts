import { afterEach, describe, expect, it, vi } from "vitest";
import { getRecommendations, getSchedule, searchAnimeImage } from "./client";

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
