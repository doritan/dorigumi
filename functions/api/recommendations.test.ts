import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestGet, resetRecommendationCacheForTests } from "./recommendations";

function request(waitUntil = vi.fn()) {
  return onRequestGet({ request: new Request("https://dorigumi.test/api/recommendations?limit=1"), env: {}, waitUntil } as unknown as Parameters<typeof onRequestGet>[0]);
}

function trending(id: number) {
  return Response.json({ data: [{ subject: { id, name: `Title ${id}` } }] });
}

async function data(response: Response) {
  return (await response.json() as { data: Array<{ id: number; title: string }> }).data;
}

afterEach(() => {
  resetRecommendationCacheForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("recommendation availability", () => {
  it("serves expired data immediately while sharing one background refresh", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    let finish!: (response: Response) => void;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(trending(1))
      .mockResolvedValueOnce(Response.json({ id: 1, name_cn: "旧标题" }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(Response.json({ id: 2, name_cn: "新标题" }));
    vi.stubGlobal("fetch", fetchMock);
    await request();
    clock.mockReturnValue(31 * 60 * 1000);
    const waitUntil = vi.fn();
    const stale = await request(waitUntil);
    expect((await data(stale))[0].title).toBe("旧标题");
    expect((await data(await request()))[0].id).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    finish(trending(2));
    await waitUntil.mock.calls[0][0];
    expect((await data(await request()))[0].title).toBe("新标题");
  });

  it("retains a working snapshot and backs off when refreshing fails", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(trending(1))
      .mockResolvedValueOnce(Response.json({ id: 1, name: "Cached" }))
      .mockResolvedValue(Response.json({}, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await request();
    clock.mockReturnValue(31 * 60 * 1000);
    const waitUntil = vi.fn();
    expect((await request(waitUntil)).status).toBe(200);
    await waitUntil.mock.calls[0][0];
    expect((await data(await request()))[0].id).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    clock.mockReturnValue(32 * 60 * 1000);
    const retry = vi.fn();
    await request(retry);
    await retry.mock.calls[0][0];
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("returns the trending title when a detail request stalls", async () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(trending(1)).mockImplementation((_url, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("timeout"))))));
    const pending = request();
    await vi.advanceTimersByTimeAsync(4000);
    const response = await pending;
    expect(response.status).toBe(200);
    expect((await data(response))[0].title).toBe("Title 1");
  });
});
