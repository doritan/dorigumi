// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NativePlaybackSessions, handleNativePlaybackRoute } from "./nativePlayback";
import { createSupabaseAdmin } from "../functions/_lib/supabaseAdmin";
import { resolveVideoEpisodeForPlayback } from "../functions/_lib/videoSources";

vi.mock("../functions/_lib/supabaseAdmin", () => ({ createSupabaseAdmin: vi.fn() }));
vi.mock("../functions/_lib/videoSources", () => ({ resolveVideoEpisodeForPlayback: vi.fn() }));
const episodeUrl = "https://dmbus.cc/p/859-1-1.html";
const media = { url: "https://om.tc.qq.com/main.mp4?signature=private", referer: "https://player.test/", userAgent: "test-agent" };
const mp4 = Buffer.alloc(32);
mp4.write("ftyp", 4);
function partial(start = 0, end = 31, total = 1000, body: BodyInit = mp4): Response {
  return new Response(body, { status: 206, headers: { "content-type": "video/mp4", "content-length": String(end - start + 1),
    "content-range": `bytes ${start}-${end}/${total}`, "accept-ranges": "bytes" } });
}
function setup() {
  const resolveMedia = vi.fn().mockResolvedValue(media);
  const fetcher = vi.fn().mockImplementation(async () => partial());
  const publicUrl = vi.fn().mockResolvedValue(true);
  const sessions = new NativePlaybackSessions({ resolveMedia, fetcher, publicUrl });
  return { sessions, resolveMedia, fetcher, publicUrl };
}
function resolveRequest(input: unknown = { sourceId: "dmbus", episodeUrl }, token = "test-session") {
  return new Request("https://dorigumi.test/api/video-sources/native/resolve", { method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(input) });
}

describe("native MP4 playback", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DORIGUMI_DMBUS_NATIVE_PLAYBACK_ENABLED", "true");
    vi.mocked(resolveVideoEpisodeForPlayback).mockResolvedValue({ kind: "iframe", pageUrl: episodeUrl, iframeUrl: "https://player.test/" });
    vi.mocked(createSupabaseAdmin).mockReturnValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-a" } }, error: null }) } } as unknown as ReturnType<typeof createSupabaseAdmin>);
  });

  it("keeps source switches off by default and falls back without starting Chromium", async () => {
    vi.stubEnv("DORIGUMI_DMBUS_NATIVE_PLAYBACK_ENABLED", "");
    const { sessions, resolveMedia } = setup();
    const response = await handleNativePlaybackRoute(resolveRequest(), {}, sessions);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { data: { kind: string } }).data.kind).toBe("iframe");
    expect(resolveMedia).not.toHaveBeenCalled();
  });

  it("enables AGE independently of its download switch", async () => {
    vi.stubEnv("DORIGUMI_AGE_NATIVE_PLAYBACK_ENABLED", "true");
    vi.stubEnv("DORIGUMI_AGE_DOWNLOAD_ENABLED", "false");
    const { sessions } = setup();
    const response = await handleNativePlaybackRoute(resolveRequest({ sourceId: "age", episodeUrl: "https://www.agedm.io/play/20060008/1/1" }), {}, sessions);
    expect(((await response.json()) as { data: { kind: string } }).data.kind).toBe("video");
  });

  it("falls back for unsupported media without leaking parser errors", async () => {
    const { sessions, resolveMedia } = setup();
    resolveMedia.mockRejectedValueOnce(new Error("HLS: https://secret.test/?signature=private"));
    const response = await handleNativePlaybackRoute(resolveRequest(), {}, sessions);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain("signature");
    expect(resolveVideoEpisodeForPlayback).toHaveBeenCalledWith("dmbus", episodeUrl);
  });

  it("requires verified authentication before starting Chromium", async () => {
    const { sessions, resolveMedia } = setup();
    expect((await handleNativePlaybackRoute(resolveRequest(undefined, ""), {}, sessions)).status).toBe(401);
    vi.mocked(createSupabaseAdmin).mockReturnValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: {} }) } } as unknown as ReturnType<typeof createSupabaseAdmin>);
    expect((await handleNativePlaybackRoute(resolveRequest(), {}, sessions)).status).toBe(401);
    expect(resolveMedia).not.toHaveBeenCalled();
  });

  it.each([
    { sourceId: "yhdm", episodeUrl },
    { sourceId: "dmbus", episodeUrl: "https://127.0.0.1/p/859-1-1.html" },
    { sourceId: "dmbus", episodeUrl: "https://dmbus.cc.evil.test/p/859-1-1.html" },
    { sourceId: "age", episodeUrl: "http://www.agedm.io/play/20060008/1/1" },
    { sourceId: "age", episodeUrl: "https://user:password@www.agedm.io/play/20060008/1/1" },
    null
  ])("rejects invalid source input before resolving: %j", async (input) => {
    const { sessions, resolveMedia } = setup();
    expect((await handleNativePlaybackRoute(resolveRequest(input), {}, sessions)).status).toBe(400);
    expect(resolveMedia).not.toHaveBeenCalled();
  });

  it("issues an opaque reusable path and streams arbitrary ranges without leaking the signed URL", async () => {
    const { sessions, fetcher } = setup();
    const response = await handleNativePlaybackRoute(resolveRequest(), {}, sessions);
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(text).not.toContain("signature");
    expect(text).not.toContain("tc.qq.com");
    const { data } = JSON.parse(text);
    for (const start of [100, 500]) {
      fetcher.mockResolvedValueOnce(partial(start, start + 31));
      const result = await handleNativePlaybackRoute(new Request(`https://dorigumi.test${data.videoUrl}`, { headers: { range: `bytes=${start}-${start + 31}` } }), {}, sessions);
      expect(result.status).toBe(206);
      expect(result.headers.get("content-range")).toBe(`bytes ${start}-${start + 31}/1000`);
      expect(result.headers.get("cache-control")).toBe("private, no-store");
      expect((await result.arrayBuffer()).byteLength).toBe(32);
      expect(fetcher).toHaveBeenLastCalledWith(media.url, expect.objectContaining({ redirect: "manual",
        headers: expect.objectContaining({ range: `bytes=${start}-${start + 31}`, referer: media.referer }) }));
    }
  });

  it("passes 200 and 416 and rejects malformed or multiple ranges", async () => {
    const { sessions, fetcher } = setup();
    const { videoUrl } = await sessions.resolve("user-a", "dmbus", episodeUrl);
    fetcher.mockResolvedValueOnce(new Response(mp4, { headers: { "content-type": "video/mp4", "content-length": "32" } }));
    expect((await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`))).status).toBe(200);
    fetcher.mockResolvedValueOnce(new Response("range unavailable", { status: 416,
      headers: { "content-range": "bytes */1000", "content-length": "17" } }));
    const result = await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`, { headers: { range: "bytes=200-" } }));
    expect(result.status).toBe(416);
    expect(result.headers.get("content-range")).toBe("bytes */1000");
    expect(result.headers.get("content-length")).toBe("0");
    const count = fetcher.mock.calls.length;
    const pastEnd = await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`, { headers: { range: "bytes=1000-" } }));
    expect(pastEnd.status).toBe(416);
    expect(pastEnd.headers.get("content-range")).toBe("bytes */1000");
    expect(fetcher).toHaveBeenCalledTimes(count);
    for (const range of ["bytes=0-1,4-8", "items=0-5", "bytes=5-2", "bytes=-0"]) {
      expect((await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`, { headers: { range } }))).status).toBe(400);
    }
  });

  it("rejects unknown, expired, and disabled-source sessions", async () => {
    const { sessions } = setup();
    const { videoUrl } = await sessions.resolve("user-a", "dmbus", episodeUrl);
    expect((await sessions.stream(new Request("https://dorigumi.test/api/video-sources/native/stream/unknown"))).status).toBe(410);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 60_000);
    expect((await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`))).status).toBe(410);
    vi.restoreAllMocks();
    const current = await sessions.resolve("user-a", "dmbus", episodeUrl);
    vi.stubEnv("DORIGUMI_DMBUS_NATIVE_PLAYBACK_ENABLED", "false");
    expect((await sessions.stream(new Request(`https://dorigumi.test${current.videoUrl}`))).status).toBe(410);
  });

  it.each(["https://evil.test/video.mp4", "https://om.tc.qq.com.evil.test/video.mp4", "http://om.tc.qq.com/video.mp4", "https://om.tc.qq.com/video.m3u8"])("rejects unvalidated media: %s", async (url) => {
    const { sessions, resolveMedia, fetcher } = setup();
    resolveMedia.mockResolvedValue({ ...media, url });
    await expect(sessions.resolve("user-a", "dmbus", episodeUrl)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("checks every redirect and cancels rejected upstream bodies", async () => {
    const { sessions, fetcher, publicUrl } = setup();
    fetcher.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://private.tc.qq.com/video.mp4" } }));
    publicUrl.mockImplementation(async (url: string) => !new URL(url).hostname.includes("private"));
    await expect(sessions.resolve("user-a", "dmbus", episodeUrl)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(publicUrl).toHaveBeenCalledWith("https://private.tc.qq.com/video.mp4");
  });

  it("requires a valid MP4 header and a working initial Range response", async () => {
    const { sessions, fetcher } = setup();
    fetcher.mockResolvedValueOnce(partial(0, 31, 1000, Buffer.alloc(32)));
    await expect(sessions.resolve("user-a", "dmbus", episodeUrl)).rejects.toThrow();
    fetcher.mockResolvedValueOnce(new Response(mp4, { headers: { "content-type": "video/mp4" } }));
    await expect(sessions.resolve("user-a", "dmbus", episodeUrl)).rejects.toThrow();
  });

  it("limits concurrent resolutions and active sessions per user", async () => {
    const { sessions, resolveMedia, fetcher } = setup();
    let finish!: (value: typeof media) => void;
    resolveMedia.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = sessions.resolve("user-a", "dmbus", episodeUrl);
    await expect(sessions.resolve("user-a", "dmbus", episodeUrl)).rejects.toThrow(/繁忙/);
    finish(media);
    const one = await first;
    const two = await sessions.resolve("user-a", "dmbus", "https://dmbus.cc/p/859-1-2.html");
    fetcher.mockImplementation(async () => new Response(new ReadableStream(), { headers: { "content-type": "video/mp4" } }));
    const streams = await Promise.all([one, two].map(({ videoUrl }) => sessions.stream(new Request(`https://dorigumi.test${videoUrl}`))));
    await expect(sessions.resolve("user-a", "dmbus", "https://dmbus.cc/p/859-1-3.html")).rejects.toThrow(/会话/);
    await Promise.all(streams.map((response) => response.body!.cancel()));
  });

  it("replaces idle sessions on refresh without using up the user's slots", async () => {
    const { sessions } = setup();
    const first = await sessions.resolve("user-a", "dmbus", episodeUrl);
    for (let count = 0; count < 3; count++) await sessions.resolve("user-a", "dmbus", episodeUrl);
    expect((await sessions.stream(new Request(`https://dorigumi.test${first.videoUrl}`))).status).toBe(410);
  });
  it("reclaims idle sessions when playing successive episodes", async () => {
    const { sessions } = setup();
    const first = await sessions.resolve("user-a", "dmbus", episodeUrl);
    for (let episode = 2; episode <= 4; episode++) await sessions.resolve("user-a", "dmbus", `https://dmbus.cc/p/859-1-${episode}.html`);
    expect((await sessions.stream(new Request(`https://dorigumi.test${first.videoUrl}`))).status).toBe(410);
  });
  it("rechecks session limits when a stream starts during discovery", async () => {
    const { sessions, resolveMedia, fetcher } = setup();
    const first = await sessions.resolve("user-a", "dmbus", episodeUrl);
    const second = await sessions.resolve("user-a", "dmbus", "https://dmbus.cc/p/859-1-2.html");
    let finish!: (value: typeof media) => void;
    resolveMedia.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = sessions.resolve("user-a", "dmbus", "https://dmbus.cc/p/859-1-3.html");
    fetcher.mockImplementation(async () => new Response(new ReadableStream(), { headers: { "content-type": "video/mp4" } }));
    const streams = await Promise.all([first, second].map(({ videoUrl }) => sessions.stream(new Request(`https://dorigumi.test${videoUrl}`))));
    fetcher.mockImplementation(async () => partial());
    finish(media);
    await expect(pending).rejects.toThrow(/会话/);
    await Promise.all(streams.map((response) => response.body!.cancel()));
  });

  it("supports HEAD, suffix ranges, and open-ended ranges", async () => {
    const { sessions, fetcher } = setup();
    const { videoUrl } = await sessions.resolve("user-a", "dmbus", episodeUrl);
    fetcher.mockResolvedValueOnce(new Response(null, { headers: { "content-type": "video/mp4", "content-length": "1000", "accept-ranges": "bytes" } }));
    const head = await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`, { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    for (const range of ["bytes=-32", "bytes=968-"]) {
      fetcher.mockResolvedValueOnce(partial(968, 999));
      const response = await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`, { headers: { range } }));
      expect(response.status).toBe(206);
      await response.body!.cancel();
    }
  });

  it("rejects upstream failures and incorrect ranges without exposing media URLs", async () => {
    const { sessions, fetcher } = setup();
    const { videoUrl } = await sessions.resolve("user-a", "dmbus", episodeUrl);
    fetcher.mockRejectedValueOnce(new Error(media.url));
    const failed = await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`));
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("signature");
    fetcher.mockResolvedValueOnce(partial(0, 31));
    expect((await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`, { headers: { range: "bytes=100-131" } }))).status).toBe(502);
  });

  it("limits simultaneous transfers and releases a slot when cancelled", async () => {
    const { sessions, fetcher } = setup();
    const { videoUrl } = await sessions.resolve("user-a", "dmbus", episodeUrl);
    fetcher.mockImplementation(async () => new Response(new ReadableStream(), { headers: { "content-type": "video/mp4" } }));
    const request = () => new Request(`https://dorigumi.test${videoUrl}`);
    const first = await sessions.stream(request());
    const second = await sessions.stream(request());
    expect((await sessions.stream(request())).status).toBe(429);
    await first.body!.cancel();
    const third = await sessions.stream(request());
    expect(third.status).toBe(200);
    await second.body!.cancel(); await third.body!.cancel();
  });

  it("aborts upstream when the browser cancels the response stream", async () => {
    const { sessions, fetcher } = setup();
    const { videoUrl } = await sessions.resolve("user-a", "dmbus", episodeUrl);
    const cancel = vi.fn();
    fetcher.mockResolvedValueOnce(new Response(new ReadableStream({ cancel }), { headers: { "content-type": "video/mp4" } }));
    const response = await sessions.stream(new Request(`https://dorigumi.test${videoUrl}`));
    const signal = fetcher.mock.calls.at(-1)![1].signal as AbortSignal;
    await response.body!.cancel();
    expect(signal.aborted).toBe(true);
    expect(cancel).toHaveBeenCalled();
  });
  it("reserves a resolution slot for DMBUS while AGE discovery is pending", async () => {
    const { sessions, resolveMedia } = setup();
    let finish!: (value: typeof media) => void;
    resolveMedia.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const first = sessions.resolve("age-a", "age", "https://www.agedm.io/play/20060008/1/1");
    await expect(sessions.resolve("age-b", "age", "https://www.agedm.io/play/20060008/1/2")).rejects.toThrow(/繁忙/);
    await expect(sessions.resolve("dmbus-a", "dmbus", episodeUrl)).resolves.toHaveProperty("videoUrl");
    finish(media); await first;
  });
  it("falls back to the original AGE iframe when its independent resolution slot is busy", async () => {
    vi.stubEnv("DORIGUMI_AGE_NATIVE_PLAYBACK_ENABLED", "true");
    const { sessions, resolveMedia } = setup();
    let finish!: (value: typeof media) => void;
    resolveMedia.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const ageEpisode = "https://www.agedm.io/play/20060008/1/1";
    const first = sessions.resolve("other-user", "age", ageEpisode);
    const response = await handleNativePlaybackRoute(resolveRequest({ sourceId: "age", episodeUrl: ageEpisode }), {}, sessions);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { kind: "iframe" } });
    expect(resolveVideoEpisodeForPlayback).toHaveBeenCalledWith("age", ageEpisode);
    finish(media); await first;
  });
  it("limits AGE transfers independently without consuming all DMBUS capacity", async () => {
    vi.stubEnv("DORIGUMI_AGE_NATIVE_PLAYBACK_ENABLED", "true");
    const { sessions, fetcher } = setup();
    const age = [];
    for (let index = 0; index < 5; index++) age.push(await sessions.resolve(`age-${index}`, "age", "https://www.agedm.io/play/20060008/1/1"));
    const dmbus = await sessions.resolve("dmbus-user", "dmbus", episodeUrl);
    fetcher.mockImplementation(async () => new Response(new ReadableStream(), { headers: { "content-type": "video/mp4" } }));
    const held = [];
    for (const item of age.slice(0, 4)) held.push(await sessions.stream(new Request(`https://dorigumi.test${item.videoUrl}`)));
    expect((await sessions.stream(new Request(`https://dorigumi.test${age[4].videoUrl}`))).status).toBe(429);
    const other = await sessions.stream(new Request(`https://dorigumi.test${dmbus.videoUrl}`));
    expect(other.status).toBe(200);
    await Promise.all([...held, other].map(response => response.body!.cancel()));
    const available = await sessions.stream(new Request(`https://dorigumi.test${age[4].videoUrl}`));
    expect(available.status).toBe(200); await available.body!.cancel();
  });
});
