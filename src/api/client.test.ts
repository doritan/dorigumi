import { afterEach, describe, expect, it, vi } from "vitest";
import { getRecommendations, getSchedule } from "./client";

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
});
