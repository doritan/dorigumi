import { afterEach, expect, it, vi } from "vitest";
import { loadSubjectData, resetSubjectDataCacheForTests } from "./subjectData";

const path = "/v0/episodes?subject_id=42";
const env = { BANGUMI_TOKEN: "test-token", BANGUMI_FALLBACK_URL: "https://mirror.example.test" };
const valid = (raw: unknown) => !!raw && typeof raw === "object" && Array.isArray((raw as { data?: unknown }).data);
const payload = { data: [{ id: 7, sort: 1 }] };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); resetSubjectDataCacheForTests(); });

it.each([502, 503, "timeout", "invalid"])("falls back on %s and never forwards credentials", async (failure) => {
  const fetchMock = vi.fn().mockImplementationOnce(async () => {
    if (failure === "timeout") throw new DOMException("timeout", "TimeoutError");
    return failure === "invalid" ? Response.json({ error: "invalid" }) : new Response("failed", { status: failure as number });
  }).mockResolvedValueOnce(Response.json(payload));
  vi.stubGlobal("fetch", fetchMock);
  expect(await loadSubjectData(path, env, valid)).toEqual({ value: payload, source: "fallback" });
  expect(fetchMock.mock.calls[1][0]).toBe(env.BANGUMI_FALLBACK_URL + path);
  const options = fetchMock.mock.calls[1][1];
  expect(new Headers(options.headers).has("authorization")).toBe(false);
  expect(options.signal).toBeInstanceOf(AbortSignal);
});

it.each([401, 403, 404, 429])("does not switch providers on HTTP %s", async (status) => {
  const fetchMock = vi.fn().mockResolvedValue(new Response("failed", { status }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(loadSubjectData(path, env, valid)).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("uses the last successful data when both fail and returns to primary on recovery", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(payload));
  vi.stubGlobal("fetch", fetchMock);
  expect((await loadSubjectData(path, env, valid)).source).toBe("primary");
  fetchMock.mockImplementation(async () => new Response("failed", { status: 502 }));
  expect(await loadSubjectData(path, env, valid)).toEqual({ value: payload, source: "cache" });
  fetchMock.mockResolvedValueOnce(Response.json({ data: [{ id: 8 }] }));
  expect(await loadSubjectData(path, env, valid)).toEqual({ value: { data: [{ id: 8 }] }, source: "primary" });
});

it("expires cached data and rejects invalid fallback payloads", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json(payload));
  vi.stubGlobal("fetch", fetchMock);
  await loadSubjectData(path, env, valid);
  now.mockReturnValue(1000 + 25 * 60 * 60 * 1000);
  fetchMock.mockResolvedValueOnce(new Response("failed", { status: 502 })).mockResolvedValueOnce(Response.json({ error: "invalid" }));
  await expect(loadSubjectData(path, env, valid)).rejects.toThrow();
});

it("shares concurrent primary reads but reads upstream again after completion", async () => {
  let finish!: (response: Response) => void;
  const fetchMock = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
    .mockImplementation(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetchMock);
  const validators = Array.from({ length: 5 }, () => vi.fn(valid));
  const requests = validators.map(check => loadSubjectData(path, env, check));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  finish(Response.json(payload));
  expect(await Promise.all(requests)).toEqual(Array.from({ length: 5 }, () => ({ value: payload, source: "primary" })));
  validators.forEach(check => expect(check).toHaveBeenCalledOnce());
  await loadSubjectData(path, env, valid);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("shares fallback reads while preserving each caller's validation decision", async () => {
  const primary = { data: [{ id: 7 }], provider: "primary" };
  const fallback = { data: [{ id: 8 }], provider: "fallback" };
  const fetchMock = vi.fn().mockImplementation(async (url: string) => Response.json(url.includes("api.bgm.tv") ? primary : fallback));
  vi.stubGlobal("fetch", fetchMock);
  const [accepted, fallbackOne, fallbackTwo] = await Promise.all([
    loadSubjectData(path, env, valid),
    loadSubjectData(path, env, value => (value as typeof fallback).provider === "fallback"),
    loadSubjectData(path, env, value => (value as typeof fallback).provider === "fallback")
  ]);
  expect(accepted).toEqual({ value: primary, source: "primary" });
  expect(fallbackOne).toEqual({ value: fallback, source: "fallback" });
  expect(fallbackTwo).toEqual(fallbackOne);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("isolates requests by path, token and fallback configuration", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetchMock);
  await Promise.all([
    loadSubjectData(path, env, valid), loadSubjectData(`${path}&type=0`, env, valid),
    loadSubjectData(path, { ...env, BANGUMI_TOKEN: "other-token" }, valid),
    loadSubjectData(path, { ...env, BANGUMI_FALLBACK_URL: "https://other.example.test" }, valid)
  ]);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it.each([503, "json", "timeout"])("clears shared failed %s reads before retry", async failure => {
  const fetchMock = vi.fn().mockImplementation(async () => {
    if (failure === "timeout") throw new DOMException("timeout", "TimeoutError");
    return failure === "json" ? new Response("invalid json") : new Response("failed", { status: 503 });
  });
  vi.stubGlobal("fetch", fetchMock);
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => loadSubjectData(path, {}, valid)));
  expect(results.every(result => result.status === "rejected")).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fetchMock.mockImplementation(async () => Response.json(payload));
  expect((await loadSubjectData(path, {}, valid)).source).toBe("primary");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
