// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDownloadBrowser, resolveEpisodeMedia, resolveDownloadMedia, resolveAgePlayerMedia } from "./videoDownloadResolver";

const mock = vi.hoisted(() => ({
  videos: [] as Array<{ url: string; duration: number; width: number }>,
  hls: false,
  now: 0,
  closeContext: vi.fn(),
  launch: vi.fn(),
  goto: vi.fn(),
  response: undefined as undefined | ((response: { url: () => string }) => void)
}));
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "93.184.216.34" }]) }));
vi.mock("playwright-core", () => ({ chromium: { launch: mock.launch } }));

describe("shared episode media discovery", () => {
  beforeEach(() => {
    vi.clearAllMocks(); mock.now = 0; mock.hls = false;
    vi.spyOn(Date, "now").mockImplementation(() => mock.now);
    mock.launch.mockResolvedValue({ isConnected: () => true, close: vi.fn(), newContext: async () => ({
      close: mock.closeContext, route: vi.fn(), newPage: async () => ({
        on: (_event: string, listener: typeof mock.response) => { mock.response = listener; },
        goto: mock.goto.mockImplementation(async () => { if (mock.hls) mock.response?.({ url: () => "https://cdn.test/index.m3u8" }); }),
        evaluate: async () => "browser-agent",
        frames: () => [{ url: () => "https://player.test/", evaluate: async () => mock.videos }],
        waitForTimeout: async () => { mock.now += 30_001; }
      })
    }) });
  });
  afterEach(async () => { await closeDownloadBrowser(); vi.restoreAllMocks(); });

  it("uses the shared sandboxed Chromium resolver to find a long MP4", async () => {
    mock.videos = [{ url: "https://om.tc.qq.com/main.mp4", duration: 1377, width: 1920 }];
    await expect(resolveEpisodeMedia("dmbus", "https://dmbus.cc/p/859-1-1.html", undefined, { allowShortVideo: false }))
      .resolves.toEqual({ url: mock.videos[0].url, referer: "https://player.test/", userAgent: "browser-agent" });
    expect(mock.launch).toHaveBeenCalledWith(expect.objectContaining({ chromiumSandbox: true }));
    expect(mock.closeContext).toHaveBeenCalledOnce();
  });
  it("excludes short ad candidates from playback while retaining existing download behavior", async () => {
    mock.videos = [{ url: "https://om.tc.qq.com/ad.mp4", duration: 90, width: 1920 }];
    await expect(resolveEpisodeMedia("age", "https://www.agedm.io/play/20060008/1/1", undefined, { allowShortVideo: false })).rejects.toThrow(/未找到/);
    await expect(resolveDownloadMedia("age", "https://www.agedm.io/play/20060008/1/1")).resolves.toHaveProperty("url", mock.videos[0].url);
    expect(mock.closeContext).toHaveBeenCalledTimes(2);
  });
  it("reports HLS instead of treating a blob URL as an MP4", async () => {
    mock.hls = true; mock.videos = [{ url: "blob:https://player.test/fixture", duration: 1377, width: 1920 }];
    await expect(resolveEpisodeMedia("dmbus", "https://dmbus.cc/p/859-1-1.html", undefined, { allowShortVideo: false })).rejects.toThrow(/HLS/);
    expect(mock.closeContext).toHaveBeenCalledOnce();
  });
  it("does not launch Chromium for an already aborted request", async () => {
    const abort = new AbortController(); abort.abort();
    await expect(resolveEpisodeMedia("dmbus", "https://dmbus.cc/p/859-1-1.html", abort.signal)).rejects.toThrow();
    expect(mock.launch).not.toHaveBeenCalled();
  });
  it("loads only the publicly published AGE player with its actual episode Referer", async () => {
    mock.videos = [{ url: "https://om.tc.qq.com/main.mp4", duration: 1377, width: 1920 }];
    const episode = "https://www.agedm.io/play/20060008/1/1";
    const player = "https://jx.wuzhoupai.com:8443/?url=public-parameter";
    const fetcher = vi.fn(async () => new Response(`<iframe id="iframeForVideo" src="${player}"></iframe>`));
    const result = await resolveAgePlayerMedia(episode, undefined, fetcher);
    expect(result.video).toEqual({ duration: 1377, width: 1920 });
    expect(fetcher).toHaveBeenCalledWith(episode, expect.objectContaining({ redirect: "error" }));
    expect(mock.goto).toHaveBeenCalledWith(player, expect.objectContaining({ referer: episode }));
  });
  it("does not navigate a private or unexpected player supplied by the public page", async () => {
    const fetcher = vi.fn(async () => new Response('<iframe id="iframeForVideo" src="https://127.0.0.1/private"></iframe>'));
    await expect(resolveAgePlayerMedia("https://www.agedm.io/play/20060008/1/1", undefined, fetcher)).rejects.toThrow();
    expect(mock.launch).not.toHaveBeenCalled();
  });
});
