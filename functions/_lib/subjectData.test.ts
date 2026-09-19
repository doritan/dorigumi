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
