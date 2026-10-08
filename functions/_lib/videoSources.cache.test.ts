import { afterEach, expect, it, vi } from "vitest";
import { searchVideoSources } from "./videoSources";

const html = '<h5 class="card-title"><a href="https://www.agedm.io/detail/1">Fixture</a></h5>';
afterEach(() => vi.restoreAllMocks());

it("retains ready results until the original TTL and then reads upstream again", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  const fetcher = vi.fn(async () => new Response(html));
  await searchVideoSources("same", fetcher as typeof fetch, "age");
  now.mockReturnValue(60_999);
  await searchVideoSources("same", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledOnce();
  now.mockReturnValue(61_000);
  await searchVideoSources("same", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("bounds the cache and evicts the least recently used query without disturbing a hot query", async () => {
  const fetcher = vi.fn(async () => new Response(html));
  await searchVideoSources("oldest", fetcher as typeof fetch, "age");
  await searchVideoSources("hot", fetcher as typeof fetch, "age");
  for (let index = 0; index < 140; index++) {
    await searchVideoSources(`query-${index}`, fetcher as typeof fetch, "age");
    await searchVideoSources("hot", fetcher as typeof fetch, "age");
  }
  const calls = fetcher.mock.calls.length;
  await searchVideoSources("oldest", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledTimes(calls + 1);
  await searchVideoSources("hot", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledTimes(calls + 1);
});

it("prunes unrelated expired entries when another query uses the same cache", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  const fetcher = vi.fn(async () => new Response(html));
  await searchVideoSources("expired", fetcher as typeof fetch, "age");
  const deleted = vi.spyOn(Map.prototype, "delete");
  now.mockReturnValue(61_000);
  await searchVideoSources("different", fetcher as typeof fetch, "age");
  expect(deleted).toHaveBeenCalledWith("age\u0000expired");
});

it("bounds saved result references and does not cache an oversized result", async () => {
  const results = (count: number) => Array.from({ length: count }, (_, index) => `<h5 class="card-title"><a href="https://www.agedm.io/detail/${index + 1}">Fixture ${index}</a></h5>`).join("");
  const fetcher = vi.fn(async () => new Response(results(2100)));
  await searchVideoSources("one", fetcher as typeof fetch, "age");
  await searchVideoSources("two", fetcher as typeof fetch, "age");
  await searchVideoSources("one", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledTimes(3);
  fetcher.mockImplementation(async () => new Response(results(4200)));
  await searchVideoSources("large", fetcher as typeof fetch, "age");
  await searchVideoSources("large", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledTimes(5);
});

it("does not cache empty or failed results and isolates fetchers", async () => {
  const fetcher = vi.fn(async () => new Response(""));
  await searchVideoSources("empty", fetcher as typeof fetch, "age");
  await searchVideoSources("empty", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher.mockImplementation(async () => new Response("error", { status: 503 }));
  await searchVideoSources("error", fetcher as typeof fetch, "age");
  await searchVideoSources("error", fetcher as typeof fetch, "age");
  expect(fetcher).toHaveBeenCalledTimes(4);
  const other = vi.fn(async () => new Response(html));
  expect((await searchVideoSources("empty", other as typeof fetch, "age"))[0].status).toBe("ready");
  expect(other).toHaveBeenCalledOnce();
});
