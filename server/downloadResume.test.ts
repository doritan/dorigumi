// @vitest-environment node
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DownloadManager } from "./downloadManager";
import { handleDownloadRoute } from "./downloadRoutes";

const current = vi.hoisted(() => ({ manager: null as DownloadManager | null }));
vi.mock("./downloadManager", async original => ({
  ...await original<typeof import("./downloadManager")>(), downloadManager: () => current.manager!
}));
vi.mock("./authenticatedUser", () => ({ authenticatedUser: async (request: Request) =>
  request.headers.get("authorization") === "Bearer fixture" ? "owner" : null }));
vi.mock("../functions/_lib/videoSources", () => ({ loadVideoEpisodes: async () => [1, 2].map(sort => ({
  sort, title: `第${sort}集`, url: `https://dmbus.cc/p/859-1-${sort}.html`
})) }));
vi.mock("./videoDownloadResolver", () => ({
  assertDownloadEpisodeUrl: (_source: string, url: string) => url,
  isPublicHttpsUrl: async () => true,
  resolveDownloadMedia: async () => ({ url: "https://fixture.tc.qq.com/video.mp4", referer: "https://dmbus.cc/", userAgent: "fixture" })
}));
const mp4 = Buffer.alloc(512 * 1024, 7);
mp4.write("ftyp", 4);
afterEach(() => { vi.unstubAllGlobals(); });

describe("device save recovery over HTTP", () => {
  it.each([1, 2])("resumes %i episode(s) using the same link after disconnect and server reload", async count => {
    const realFetch = globalThis.fetch;
    const root = await mkdtemp(join(tmpdir(), "dorigumi-device-resume-"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(mp4, { status: 200,
      headers: { "content-type": "video/mp4", "content-length": String(mp4.length) } })));
    current.manager = new DownloadManager(root);
    const job = await current.manager.create("owner", { sourceId: "dmbus", detailUrl: "https://dmbus.cc/v/859.html",
      title: "断流恢复", episodeUrls: Array.from({ length: count }, (_, i) => `https://dmbus.cc/p/859-1-${i + 1}.html`) });
    await vi.waitFor(() => expect(current.manager!.get("owner", job.id)?.status).toBe("complete"));
    const expected = Buffer.from(await (await current.manager.file("owner", job.id))!.arrayBuffer());
    let disconnected = false;
    const server = createServer(async (incoming, outgoing) => {
      try {
        const response = await handleDownloadRoute(new Request(`http://fixture${incoming.url}`, {
          method: incoming.method, headers: incoming.headers as HeadersInit
        }), {});
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        if (!response.body) { outgoing.end(); return; }
        const stream = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
        stream.on("error", () => outgoing.destroy());
        outgoing.once("close", () => { stream.destroy(); if (incoming.method === "GET") disconnected = true; });
        stream.pipe(outgoing);
      } catch { outgoing.destroy(); }
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const issued = await realFetch(`${origin}/api/downloads/${job.id}/ticket`, { method: "POST",
        headers: { authorization: "Bearer fixture" } });
      expect(issued.status).toBe(200);
      const { data } = await issued.json() as { data: { url: string } };
      const controller = new AbortController();
      const first = await realFetch(origin + data.url, { signal: controller.signal });
      const reader = first.body!.getReader();
      const prefix = (await reader.read()).value!;
      controller.abort();
      await reader.cancel().catch(() => {});
      await vi.waitFor(() => expect(disconnected).toBe(true));
      current.manager = new DownloadManager(root);
      const head = await realFetch(origin + data.url, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(head.headers.get("content-length")).toBe(String(expected.length));
      expect((await head.arrayBuffer()).byteLength).toBe(0);
      const resumed = await realFetch(origin + data.url, { headers: { range: `bytes=${prefix.length}-`,
        "if-range": head.headers.get("etag")! } });
      expect(resumed.status).toBe(206);
      expect(Buffer.concat([prefix, Buffer.from(await resumed.arrayBuffer())])).toEqual(expected);
      expect(current.manager.get("owner", job.id)?.status).toBe("complete");
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  });
});
