// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgeResolverHandler } from "./ageResolverService";
import { resolveRemoteAgeMedia, resolvePlaybackMedia } from "./ageResolverClient";
import { resolveEpisodeMedia } from "./videoDownloadResolver";

vi.mock("./videoDownloadResolver", async importOriginal => ({
  ...await importOriginal<typeof import("./videoDownloadResolver")>(), resolveEpisodeMedia: vi.fn(),
}));
const token = "a".repeat(64);
const episodeUrl = "https://www.agedm.io/play/20060008/1/1";
const iframeUrl = "https://jx.wuzhoupai.com:8443/vip/?url=published-player-parameter";
const feature = { media: { url: "https://om.tc.qq.com/main.mp4?signature=private", referer: "https://jx.wuzhoupai.com:8443/", userAgent: "Chrome-test" },
  video: { duration: 1377, width: 1920 } };
const payload = { version: 1, sourceId: "age", episodeUrl, ...feature };
const publicUrl = vi.fn(async () => true);
function request(input: unknown = { sourceId: "age", episodeUrl, iframeUrl }, key = token) {
  return new Request("http://127.0.0.1/resolve", { method: "POST", headers: { authorization: `Bearer ${key}`,
    "content-type": "application/json" }, body: JSON.stringify(input) });
}
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe("AGE standalone resolver", () => {
  it("accepts the current published player and validates its matching media referer", async () => {
    const current = "https://yyds.wuzhoupai.com:8443/?url=published-player-parameter";
    const currentFeature = { ...feature, media: { ...feature.media, referer: "https://yyds.wuzhoupai.com:8443/" } };
    const resolveMedia = vi.fn(async () => currentFeature);
    const handle = createAgeResolverHandler({ token, resolveMedia, publicUrl });
    const response = await handle(request({ sourceId: "age", episodeUrl, iframeUrl: current }));
    expect(response.status).toBe(200);
    expect((await response.json() as typeof payload).media.referer).toBe(currentFeature.media.referer);
  });
  it.each([
    "https://yyds.wuzhoupai.com:8443/private?url=test",
    "https://yyds.wuzhoupai.com.evil.test:8443/?url=test",
    "https://yyds.wuzhoupai.com:8443/?url=test&redirect=https://evil.test/"
  ])("rejects unverified variants of the current player: %s", async iframeUrl => {
    expect((await createAgeResolverHandler({ token, publicUrl })(request({ sourceId: "age", episodeUrl, iframeUrl }))).status).toBe(400);
  });
  it("rejects missing or weak service credentials at startup", () => {
    expect(() => createAgeResolverHandler({ token: "", resolveMedia: vi.fn() })).toThrow();
    expect(() => createAgeResolverHandler({ token: "short", resolveMedia: vi.fn() })).toThrow();
  });
  it("authenticates before browser work, and returns only bounded feature media", async () => {
    const resolveMedia = vi.fn(async () => feature);
    const handle = createAgeResolverHandler({ token, resolveMedia, publicUrl });
    expect((await handle(request(undefined, "wrong"))).status).toBe(401);
    expect(resolveMedia).not.toHaveBeenCalled();
    const response = await handle(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(payload);
    expect(resolveMedia).toHaveBeenCalledWith(episodeUrl, expect.any(AbortSignal), iframeUrl);
  });
  it.each([
    { sourceId: "dmbus", episodeUrl: "https://dmbus.cc/p/859-1-1.html" },
    { sourceId: "age", episodeUrl: "https://127.0.0.1/play/20060008/1/1" },
    { sourceId: "age", episodeUrl: episodeUrl + "?player=https://evil.test/" },
    { sourceId: "age", episodeUrl: "https://www.agedm.io/my/account" },
  ])("does not accept an arbitrary source, page, or player: %j", async input => {
    const resolveMedia = vi.fn();
    expect((await createAgeResolverHandler({ token, resolveMedia, publicUrl })(request(input))).status).toBe(400);
    expect(resolveMedia).not.toHaveBeenCalled();
  });
  it("bounds input before parsing", async () => {
    const resolveMedia = vi.fn();
    const response = await createAgeResolverHandler({ token, resolveMedia, publicUrl })(request({ sourceId: "age", episodeUrl, padding: "x".repeat(10_000) }));
    expect(response.status).toBe(413);
    expect(resolveMedia).not.toHaveBeenCalled();
  });
  it.each(["https://evil.test/player", "https://127.0.0.1/player", "https://jx.wuzhoupai.com:8443/private"])("rejects an unapproved published player: %s", async iframeUrl => {
    const resolveMedia = vi.fn(async () => feature);
    const response = await createAgeResolverHandler({ token, resolveMedia, publicUrl })(request({ sourceId: "age", episodeUrl, iframeUrl }));
    expect(response.status).toBe(400);
    expect(resolveMedia).not.toHaveBeenCalled();
  });
  it("rejects short ads and does not expose parser exceptions", async () => {
    const resolveMedia = vi.fn().mockResolvedValueOnce({ ...feature, video: { duration: 90, width: 1920 } })
      .mockRejectedValueOnce(new Error(feature.media.url));
    const handle = createAgeResolverHandler({ token, resolveMedia, publicUrl });
    for (let index = 0; index < 2; index++) {
      const response = await handle(request());
      expect(response.status).toBe(502);
      expect(await response.text()).not.toContain("signature");
    }
  });
  it("limits concurrent browser work and releases the slot after failure", async () => {
    let fail!: (error: Error) => void;
    const resolveMedia = vi.fn().mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; })).mockResolvedValue(feature);
    const handle = createAgeResolverHandler({ token, resolveMedia, publicUrl, maxConcurrent: 1 });
    const first = handle(request());
    await vi.waitFor(() => expect(resolveMedia).toHaveBeenCalledOnce());
    expect((await handle(request())).status).toBe(429);
    fail(new Error("unavailable"));
    expect((await first).status).toBe(502);
    expect((await handle(request())).status).toBe(200);
  });
  it("passes disconnect cancellation to the actual browser work", async () => {
    const abort = new AbortController();
    const resolveMedia = vi.fn(async (_episode: string, signal: AbortSignal) => {
      abort.abort(); signal.throwIfAborted(); return feature;
    });
    const original = request();
    const handle = createAgeResolverHandler({ token, resolveMedia, publicUrl });
    expect((await handle(new Request(original, { signal: abort.signal }))).status).toBe(502);
    expect(resolveMedia.mock.calls[0][1].aborted).toBe(true);
  });
  it("returns and releases the browser slot when browser teardown never settles", async () => {
    const abort = new AbortController();
    const resolveMedia = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(feature);
    const handle = createAgeResolverHandler({ token, resolveMedia, publicUrl, maxConcurrent: 1 });
    const pending = handle(new Request(request(), { signal: abort.signal }));
    await vi.waitFor(() => expect(resolveMedia).toHaveBeenCalledOnce());
    abort.abort();
    expect((await pending).status).toBe(502);
    expect((await handle(request())).status).toBe(200);
  });
});

describe("AGE remote adapter", () => {
  it("binds the returned referer to the published player for this episode", async () => {
    const current = "https://yyds.wuzhoupai.com:8443/?url=public-parameter";
    const fetcher = vi.fn(async () => Response.json(payload));
    await expect(resolveRemoteAgeMedia(episodeUrl, undefined, { endpoint: "https://resolver.test/resolve", token,
      fetcher, publicUrl, readPlayer: async () => current })).rejects.toThrow();
  });
  const config = (fetcher: typeof fetch) => ({ endpoint: "https://resolver.test/resolve", token, fetcher, publicUrl,
    readPlayer: vi.fn(async () => iframeUrl) });
  it("binds returned media to the requested source and episode, without exposing its address to the user", async () => {
    const fetcher = vi.fn(async () => Response.json(payload));
    await expect(resolveRemoteAgeMedia(episodeUrl, undefined, config(fetcher))).resolves.toEqual(feature.media);
    expect(fetcher).toHaveBeenCalledWith("https://resolver.test/resolve", expect.objectContaining({ method: "POST", redirect: "error",
      body: JSON.stringify({ sourceId: "age", episodeUrl, iframeUrl }), headers: expect.objectContaining({ authorization: `Bearer ${token}` }) }));
  });
  it.each([
    { ...payload, episodeUrl: "https://www.agedm.io/play/20060008/1/2" },
    { ...payload, sourceId: "dmbus" },
    { ...payload, version: 2 },
    { ...payload, media: { ...feature.media, url: "https://evil.test/main.mp4" } },
    { ...payload, media: { ...feature.media, url: "http://om.tc.qq.com/main.mp4" } },
    { ...payload, media: { ...feature.media, url: "https://om.tc.qq.com:8443/main.mp4" } },
    { ...payload, media: { ...feature.media, userAgent: "agent\r\nInjected: value" } },
    { ...payload, media: { ...feature.media, referer: "https://private.test/" } },
    { ...payload, video: { duration: 90, width: 1920 } },
  ])("rejects incorrect binding or unsupported media", async value => {
    await expect(resolveRemoteAgeMedia(episodeUrl, undefined, config(vi.fn(async () => Response.json(value))))).rejects.toThrow();
  });
  it("rejects a media origin that resolves to private addresses", async () => {
    const allowed = vi.fn(async (url: string) => !url.startsWith("https://om.tc.qq.com/"));
    await expect(resolveRemoteAgeMedia(episodeUrl, undefined, { ...config(vi.fn(async () => Response.json(payload))), publicUrl: allowed })).rejects.toThrow();
  });
  it.each(["http://resolver.test/resolve", "https://user:password@resolver.test/resolve", "https://resolver.test/resolve?token=secret"])("rejects insecure resolver configuration: %s", async endpoint => {
    const fetcher = vi.fn();
    await expect(resolveRemoteAgeMedia(episodeUrl, undefined, { ...config(fetcher), endpoint })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("accepts an explicit loopback endpoint for an authenticated encrypted tunnel", async () => {
    await expect(resolveRemoteAgeMedia(episodeUrl, undefined, { ...config(vi.fn(async () => Response.json(payload))), endpoint: "http://127.0.0.1:3011/resolve" })).resolves.toEqual(feature.media);
  });
  it("bounds responses and rejects status failures without forwarding their body", async () => {
    for (const response of [new Response(feature.media.url, { status: 503 }), new Response("x".repeat(20_000))]) {
      const failure = await resolveRemoteAgeMedia(episodeUrl, undefined, config(vi.fn(async () => response))).catch(error => error);
      expect(failure).toBeInstanceOf(Error);
      expect(failure.message).not.toContain("signature");
    }
  });
  it("cancels without invoking the remote node", async () => {
    const abort = new AbortController(); abort.abort();
    const fetcher = vi.fn();
    await expect(resolveRemoteAgeMedia(episodeUrl, abort.signal, config(fetcher))).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("keeps DMBUS local even if AGE remote configuration is invalid", async () => {
    vi.stubEnv("DORIGUMI_AGE_RESOLVER_URL", "invalid");
    vi.mocked(resolveEpisodeMedia).mockResolvedValue(feature.media);
    const url = "https://dmbus.cc/p/859-1-1.html";
    await expect(resolvePlaybackMedia("dmbus", url, undefined, { allowShortVideo: false })).resolves.toEqual(feature.media);
    expect(resolveEpisodeMedia).toHaveBeenCalledWith("dmbus", url, undefined, { allowShortVideo: false });
  });
  it("never starts local AGE Chromium after a configured remote failure", async () => {
    vi.stubEnv("DORIGUMI_AGE_RESOLVER_URL", "invalid");
    await expect(resolvePlaybackMedia("age", episodeUrl)).rejects.toThrow();
    expect(resolveEpisodeMedia).not.toHaveBeenCalled();
  });
});
