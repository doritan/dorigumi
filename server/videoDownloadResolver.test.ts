// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertDownloadEpisodeUrl, closeDownloadBrowser, isPublicHttpsUrl, resolveEpisodeMedia } from "./videoDownloadResolver";

const launch = vi.hoisted(() => vi.fn());
vi.mock("playwright-core", () => ({ chromium: { launch } }));
vi.mock("node:dns/promises", () => ({ lookup: vi.fn().mockResolvedValue([{ address: "8.8.8.8", family: 4 }]) }));

describe("download episode URL validation", () => {
  it("accepts AGE and DMBUS public episode pages", () => {
    expect(assertDownloadEpisodeUrl("age", "https://www.agedm.io/play/20060008/1/1"))
      .toBe("https://www.agedm.io/play/20060008/1/1");
    expect(assertDownloadEpisodeUrl("dmbus", "https://dmbus.cc/p/859-1-1.html"))
      .toBe("https://dmbus.cc/p/859-1-1.html");
  });

  it("rejects mismatched origins and non-episode paths", () => {
    expect(() => assertDownloadEpisodeUrl("dmbus", "https://dmbus.cc.evil.test/p/859-1-1.html")).toThrow();
    expect(() => assertDownloadEpisodeUrl("age", "https://www.agedm.io/my/account")).toThrow();
    expect(() => assertDownloadEpisodeUrl("age", "http://www.agedm.io/play/20060008/1/1")).toThrow();
  });

  it("blocks private network and non-HTTPS resource URLs", async () => {
    expect(await isPublicHttpsUrl("https://127.0.0.1/video.mp4")).toBe(false);
    expect(await isPublicHttpsUrl("https://192.168.1.1/video.mp4")).toBe(false);
    expect(await isPublicHttpsUrl("https://localhost/video.mp4")).toBe(false);
    expect(await isPublicHttpsUrl("http://8.8.8.8/video.mp4")).toBe(false);
  });
});

describe("public player media discovery", () => {
  const episode = "https://dmbus.cc/p/6290-1-2.html";
  let responseListener: (response: { url: () => string }) => void;
  let state: { failed: boolean; videos: Array<{ url: string; duration: number; width: number }> };
  const close = vi.fn();
  const waitForTimeout = vi.fn(async (ms: number) => { vi.advanceTimersByTime(ms); });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    state = { failed: false, videos: [] };
    vi.stubGlobal("location", { hostname: "hhjx.hhplayer.com" });
    vi.stubGlobal("document", {
      querySelector: () => state.failed ? {} : null,
      querySelectorAll: () => state.videos.map(video => ({ currentSrc: video.url, duration: video.duration, videoWidth: video.width })),
    });
    const page = {
      on: vi.fn((_event, listener) => { responseListener = listener; }),
      goto: vi.fn(async () => { responseListener({ url: () => "https://hhjx.hhplayer.com/video.m3u8" }); return { status: () => 200 }; }),
      evaluate: vi.fn().mockResolvedValue("test-agent"),
      frames: () => [{ url: () => "https://hhjx.hhplayer.com/", evaluate: async (callback: () => unknown) => callback() }],
      waitForTimeout,
    };
    launch.mockResolvedValue({ isConnected: () => true, close: vi.fn(), newContext: async () => ({
      newPage: async () => page, route: vi.fn(), close,
    }) });
  });

  afterEach(async () => { await closeDownloadBrowser(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("stops waiting for MP4 once the player attaches an HLS stream", async () => {
    state.videos = [{ url: "blob:https://hhjx.hhplayer.com/stream", duration: 1440, width: 0 }];
    await expect(resolveEpisodeMedia("dmbus", episode, undefined, { allowShortVideo: false })).rejects.toThrow("HLS");
    expect(waitForTimeout).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("stops waiting after the public player displays its terminal error", async () => {
    state.failed = true;
    await expect(resolveEpisodeMedia("dmbus", episode)).rejects.toThrow("公开播放器播放失败");
    expect(waitForTimeout).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("still returns a feature MP4 even if an HLS resource was also requested", async () => {
    state.videos = [
      { url: "blob:https://hhjx.hhplayer.com/ad", duration: 30, width: 1280 },
      { url: "https://om.tc.qq.com/feature.mp4", duration: 1440, width: 1280 },
    ];
    await expect(resolveEpisodeMedia("dmbus", episode, undefined, { allowShortVideo: false })).resolves.toEqual({
      url: "https://om.tc.qq.com/feature.mp4", referer: "https://hhjx.hhplayer.com/", userAgent: "test-agent",
    });
    expect(close).toHaveBeenCalledOnce();
  });
});
