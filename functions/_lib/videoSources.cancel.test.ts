import { afterEach, expect, it, vi } from "vitest";
import { searchVideoSources } from "./videoSources";

afterEach(() => vi.useRealTimers());
const ageResult = '<h5 class="card-title"><a href="https://www.agedm.io/detail/1">Fixture</a></h5>';

it.each([["age", 4000], ["sotvla", 6000]] as const)("aborts a shared %s attempt at its existing %s ms deadline", async (source, deadline) => {
  vi.useFakeTimers();
  const signals: Array<AbortSignal | null | undefined> = [];
  const aborted = vi.fn();
  const fetcher = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    signals.push(init?.signal);
    init?.signal?.addEventListener("abort", () => { aborted(); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  }));
  const requests = Array.from({ length: 5 }, () => searchVideoSources("Fixture", fetcher as typeof fetch, source));
  expect(fetcher).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(deadline - 1);
  expect(aborted).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  const results = await Promise.all(requests);
  expect(results.every(groups => groups[0].status === "error")).toBe(true);
  expect(signals[0]).toBeInstanceOf(AbortSignal);
  expect(signals[0]?.aborted).toBe(true);
  expect(aborted).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("aborts only the expired keyword attempt, then merges the next successful title variant", async () => {
  vi.useFakeTimers();
  const signals: Array<AbortSignal | null | undefined> = [];
  const fetcher = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
    signals.push(init?.signal);
    return fetcher.mock.calls.length === 1 ? new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }) : Promise.resolve(new Response(ageResult));
  });
  const request = searchVideoSources("甲和乙", fetcher as typeof fetch, "age");
  await vi.advanceTimersByTimeAsync(4000);
  expect((await request)[0]).toMatchObject({ status: "ready", results: [{ title: "Fixture" }] });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(String(fetcher.mock.calls[0][0])).toContain(encodeURIComponent("甲和乙"));
  expect(String(fetcher.mock.calls[1][0])).toContain(encodeURIComponent("甲与乙们"));
  expect(signals[0]?.aborted).toBe(true);
  expect(signals[1]?.aborted).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("cancels response-body work and clears failed in-flight entries for a subsequent retry", async () => {
  vi.useFakeTimers();
  let signal: AbortSignal | null | undefined;
  const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    signal = init?.signal;
    return { ok: true, text: () => new Promise<string>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }) } as Response;
  });
  const request = searchVideoSources("Fixture", fetcher as typeof fetch, "age");
  await vi.advanceTimersByTimeAsync(4000);
  expect((await request)[0].status).toBe("error");
  expect(signal?.aborted).toBe(true);
  fetcher.mockResolvedValue(new Response(ageResult));
  expect((await searchVideoSources("Fixture", fetcher as typeof fetch, "age"))[0].status).toBe("ready");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
