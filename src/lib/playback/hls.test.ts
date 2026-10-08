import type Hls from "hls.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const constructor = class {} as unknown as typeof Hls;
beforeEach(() => vi.resetModules());
afterEach(() => { vi.doUnmock("hls.js"); vi.resetModules(); });

it("shares concurrent module loads and retains the successful module", async () => {
  const factory = vi.fn(() => ({ default: constructor }));
  vi.doMock("hls.js", factory);
  const { loadHls } = await import("./hls");
  const first = loadHls();
  expect(loadHls()).toBe(first);
  expect(await first).toBe(constructor);
  expect(loadHls()).toBe(first);
  expect(factory).toHaveBeenCalledOnce();
});

it("clears a rejected loader Promise so a subsequent call can attempt loading again", async () => {
  vi.doMock("hls.js", () => { throw new Error("module unavailable"); });
  const { loadHls } = await import("./hls");
  const first = loadHls();
  await expect(first).rejects.toThrow();
  // Mock replacement isolates our Promise cleanup from browser module caching.
  vi.doMock("hls.js", () => ({ default: constructor }));
  const second = loadHls();
  expect(second).not.toBe(first);
  expect(await second).toBe(constructor);
});
