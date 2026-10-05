import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveNativePlayback } from "./nativePlayback";
import type { AppSupabaseClient } from "../lib/supabase/client";
const episodeUrl = "https://dmbus.cc/p/859-1-1.html";
const client = { auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "session" } }, error: null }) } } as unknown as AppSupabaseClient;
describe("native playback client", () => {
  afterEach(() => vi.restoreAllMocks());
  it("sends the authenticated request and keeps upstream addresses out of the request", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ data: { kind: "video", pageUrl: episodeUrl, videoUrl: "/api/video-sources/native/stream/opaque" } })));
    const abort = new AbortController();
    expect((await resolveNativePlayback(client, "dmbus", episodeUrl, abort.signal)).kind).toBe("video");
    expect(fetcher).toHaveBeenCalledWith("/api/video-sources/native/resolve", expect.objectContaining({ signal: abort.signal,
      method: "POST", cache: "no-store", headers: { authorization: "Bearer session", "content-type": "application/json" },
      body: JSON.stringify({ sourceId: "dmbus", episodeUrl }) }));
  });
  it.each([401, 403])("shows an authentication error without iframe downgrade on HTTP %s", async (status) => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status }));
    await expect(resolveNativePlayback(client, "dmbus", episodeUrl)).rejects.toThrow(/登录/);
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("retains the Pages iframe path when the Node endpoint is unavailable", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { kind: "iframe", pageUrl: episodeUrl, iframeUrl: "https://player.test/" } })));
    expect((await resolveNativePlayback(client, "dmbus", episodeUrl)).kind).toBe("iframe");
    expect(fetcher).toHaveBeenLastCalledWith(`/api/video-sources/resolve?${new URLSearchParams({ sourceId: "dmbus", episodeUrl })}`, { cache: "no-store" });
  });
});
