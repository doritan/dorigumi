// @vitest-environment node
import { createServer, type Server, type ServerResponse } from "node:http";
import { mkdtemp, readFile, rm, statfs, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DownloadManager } from "./downloadManager";
import { resolveDownloadMedia } from "./videoDownloadResolver";
import { canRetryDownload, inspectMediaResponse, DownloadError } from "./downloadTransfer";

vi.mock("../functions/_lib/videoSources", () => ({ loadVideoEpisodes: async () => [1, 2].map(sort => ({
  title: `第${sort}集`, sort, url: `https://dmbus.cc/p/859-1-${sort}.html`
})) }));
vi.mock("./videoDownloadResolver", () => ({
  assertDownloadEpisodeUrl: (_source: string, url: string) => url,
  isPublicHttpsUrl: async () => true,
  resolveDownloadMedia: vi.fn()
}));
vi.mock("node:fs/promises", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, statfs: vi.fn(fs.statfs) };
});

const media = { url: "https://cdn.tc.qq.com/video.mp4", referer: "https://dmbus.cc/", userAgent: "test" };
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109]), Buffer.alloc(1024, 7)]);
const replacement = Buffer.concat([mp4.subarray(0, 12), Buffer.alloc(1024, 9)]);
const input = { sourceId: "dmbus", detailUrl: "https://dmbus.cc/v/859.html", title: "Test", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"] };
const policy = { maxAttempts: 4, retryBaseMs: 5, idleTimeoutMs: 120, resolveTimeoutMs: 120 };

async function waitForJob(manager: DownloadManager, id: string) {
  await vi.waitFor(() => expect(["complete", "failed", "cancelled"]).toContain(manager.get("u", id)?.status), { timeout: 3000, interval: 5 });
  return manager.get("u", id)!;
}

function reply(response: ServerResponse, bytes = mp4, start = 0, etag: string | null = '"v1"', status = 206) {
  response.writeHead(status, { "content-type": "video/mp4", "content-length": bytes.length - start,
    ...(status === 206 ? { "content-range": `bytes ${start}-${bytes.length - 1}/${bytes.length}` } : {}), ...(etag ? { etag } : {}) });
  response.end(bytes.subarray(start));
}

// Real TCP transfers with a controlled loopback fixture. Only the destination
// is substituted; fetch, socket failures, streams and disk writes remain real.
describe("download reliability over HTTP", () => {
  let root: string;
  let server: Server;
  let origin: string;
  let manager: DownloadManager;
  let jobId: string | undefined;
  let handler: (response: ServerResponse, range: string | undefined, ifRange: string | undefined) => void;
  let requests: Array<{ range?: string; ifRange?: string }>;
  const realFetch = globalThis.fetch;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "dorigumi-reliability-"));
    requests = [];
    handler = response => reply(response);
    server = createServer((request, response) => {
      requests.push({ range: request.headers.range, ifRange: request.headers["if-range"] as string | undefined });
      handler(response, request.headers.range, request.headers["if-range"] as string | undefined);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    vi.stubGlobal("fetch", vi.fn((_url, options) => realFetch(origin, options)));
    vi.mocked(resolveDownloadMedia).mockReset().mockResolvedValue(media);
    manager = new DownloadManager(root, policy);
    jobId = undefined;
  });
  afterEach(async () => {
    if (jobId) {
      await manager.cancel("u", jobId);
      // delete waits for pipeline/metadata cleanup after cancellation.
      await manager.delete("u", jobId);
    }
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.unstubAllGlobals();
    vi.mocked(statfs).mockReset().mockImplementation((await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises")).statfs);
    await rm(root, { recursive: true, force: true });
  });
  async function start(episodes = input.episodeUrls) {
    const job = await manager.create("u", { ...input, episodeUrls: episodes });
    jobId = job.id;
    return job;
  }
  async function saved() { return readFile(join(root, jobId!, "Test 第01集.mp4")); }
  function interrupted(response: ServerResponse, etag: string | null = '"v1"') {
    response.writeHead(206, { "content-type": "video/mp4", "content-length": mp4.length,
      "content-range": `bytes 0-${mp4.length - 1}/${mp4.length}`, ...(etag ? { etag } : {}) });
    response.write(mp4.subarray(0, 128));
    setTimeout(() => response.destroy(), 20);
  }

  it("resumes from flushed bytes after a real socket interruption", async () => {
    handler = (res, range) => requests.length === 1 ? interrupted(res) : reply(res, mp4, Number(range?.match(/\d+/)?.[0]));
    const job = await start();
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(requests).toEqual([{ range: "bytes=0-", ifRange: undefined }, { range: "bytes=128-", ifRange: '"v1"' }]);
    expect(await saved()).toEqual(mp4);
  });

  it.each([null, 'W/"v1"'])("restarts safely without a strong validator: %s", async etag => {
    handler = res => requests.length === 1 ? interrupted(res, etag) : reply(res);
    const job = await start();
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(requests[1]).toEqual({ range: "bytes=0-", ifRange: undefined });
    expect(await saved()).toEqual(mp4);
  });

  it("replaces a partial file when If-Range returns 200 with changed content", async () => {
    handler = res => requests.length === 1 ? interrupted(res) : reply(res, replacement, 0, '"v2"', 200);
    const job = await start();
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(await saved()).toEqual(replacement);
  });

  it.each(["etag", "range", "416"])("discards incompatible resumed data (%s) before retry", async failure => {
    handler = (res, range) => {
      if (requests.length === 1) return interrupted(res);
      if (requests.length === 2) {
        if (failure === "416") { res.writeHead(416); res.end(); return; }
        return reply(res, replacement, failure === "range" ? 0 : Number(range?.match(/\d+/)?.[0]), failure === "etag" ? '"v2"' : '"v1"');
      }
      reply(res, replacement, 0, '"v2"');
    };
    const job = await start();
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(requests[2]).toEqual({ range: "bytes=0-", ifRange: undefined });
    expect(await saved()).toEqual(replacement);
  });

  it("restarts when re-resolving produces a different resource URL", async () => {
    vi.mocked(resolveDownloadMedia).mockResolvedValueOnce(media).mockResolvedValue({ ...media, url: `${media.url}?new=1` });
    handler = res => requests.length === 1 ? interrupted(res) : reply(res, replacement);
    const job = await start();
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(requests[1].range).toBe("bytes=0-");
    expect(await saved()).toEqual(replacement);
  });

  it.each(["headers", "body"])("times out stalled %s and exhausts exactly four attempts", async stage => {
    handler = res => {
      if (stage === "body") { res.writeHead(200, { "content-type": "video/mp4" }); res.flushHeaders(); }
    };
    const job = await start();
    const result = await waitForJob(manager, job.id);
    expect(result.status).toBe("failed");
    expect(result.error).toContain("无进展超时");
    expect(requests).toHaveLength(4);
  });

  it("bounds hung media resolution and shows its phase", async () => {
    vi.mocked(resolveDownloadMedia).mockImplementation(() => new Promise(() => {}));
    const job = await start();
    await vi.waitFor(() => expect(manager.get("u", job.id)?.progress?.phase).toBe("resolving"));
    expect((await waitForJob(manager, job.id)).error).toContain("解析超时");
    expect(resolveDownloadMedia).toHaveBeenCalledTimes(4);
    expect(requests).toHaveLength(0);
  });

  it("cancels retry backoff promptly and preserves a partial for manual retry", async () => {
    manager = new DownloadManager(root, { ...policy, retryBaseMs: 2000 });
    handler = res => requests.length === 1 ? interrupted(res) : reply(res, mp4, 128);
    const job = await start();
    await vi.waitFor(() => expect(manager.get("u", job.id)?.progress?.phase).toBe("retry_wait"));
    expect(manager.get("u", job.id)?.progress).toMatchObject({ receivedBytes: 128, speedBytesPerSecond: 0, attempt: 1 });
    await manager.cancel("u", job.id);
    await manager.retry("u", job.id);
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(requests).toHaveLength(2);
    expect(requests[1].range).toBe("bytes=128-");
    expect(await saved()).toEqual(mp4);
  });

  it("cancels an active stream without an automatic retry", async () => {
    handler = res => { res.writeHead(200, { "content-type": "video/mp4" }); res.write(mp4.subarray(0, 128)); };
    const job = await start();
    await vi.waitFor(() => expect(manager.get("u", job.id)?.progress?.receivedBytes).toBe(128));
    await manager.cancel("u", job.id);
    await manager.delete("u", job.id);
    jobId = undefined;
    expect(requests).toHaveLength(1);
  });

  it.each([403, 404])("does not retry terminal HTTP %s", async status => {
    handler = res => { res.writeHead(status); res.end(); };
    const job = await start();
    expect((await waitForJob(manager, job.id)).status).toBe("failed");
    expect(requests).toHaveLength(1);
  });

  it("honors Retry-After while exposing a cancellable waiting state", async () => {
    handler = res => { res.writeHead(429, { "retry-after": "60" }); res.end(); };
    const job = await start();
    await vi.waitFor(() => expect(manager.get("u", job.id)?.progress?.phase).toBe("retry_wait"));
    expect(Date.parse(manager.get("u", job.id)!.progress!.retryAt!) - Date.now()).toBeGreaterThan(58_000);
    expect(requests).toHaveLength(1);
  });

  it("does not retry insufficient disk space", async () => {
    vi.mocked(statfs).mockResolvedValue({ bavail: 1, bsize: 4096 } as Awaited<ReturnType<typeof statfs>>);
    const job = await start();
    expect((await waitForJob(manager, job.id)).error).toBe("服务器剩余空间不足");
    expect(requests).toHaveLength(1);
  });

  it("keeps completed episodes and skips them on manual retry", async () => {
    handler = res => { if (requests.length === 2) { res.writeHead(404); res.end(); } else reply(res); };
    const job = await start([...input.episodeUrls, "https://dmbus.cc/p/859-1-2.html"]);
    expect((await waitForJob(manager, job.id)).status).toBe("failed");
    expect(await saved()).toEqual(mp4);
    await manager.retry("u", job.id);
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(requests).toHaveLength(3);
  });

  it("restores a persisted partial using the actual file size after manager restart", async () => {
    manager = new DownloadManager(root, { ...policy, maxAttempts: 1 });
    handler = (res, range) => requests.length === 1 ? interrupted(res) : reply(res, mp4, Number(range?.match(/\d+/)?.[0]));
    const job = await start();
    expect((await waitForJob(manager, job.id)).status).toBe("failed");
    const file = join(root, job.id, "job.json");
    await vi.waitFor(async () => expect(JSON.parse(await readFile(file, "utf8")).status).toBe("failed"));
    const persisted = JSON.parse(await readFile(file, "utf8"));
    persisted.episodes[0].bytes = 999;
    await writeFile(file, JSON.stringify(persisted));
    manager = new DownloadManager(root, policy);
    await manager.init();
    expect(manager.get("u", job.id)?.episodes[0].bytes).toBe(128);
    await manager.retry("u", job.id);
    expect((await waitForJob(manager, job.id)).status).toBe("complete");
    expect(requests[1].range).toBe("bytes=128-");
    expect(await saved()).toEqual(mp4);
  });

  it("shows measured speed and stops if available disk space falls during transfer", async () => {
    manager = new DownloadManager(root, { ...policy, idleTimeoutMs: 2000 });
    vi.mocked(statfs).mockResolvedValueOnce({ bavail: 1024 ** 3, bsize: 4096 } as Awaited<ReturnType<typeof statfs>>)
      .mockResolvedValue({ bavail: 1, bsize: 4096 } as Awaited<ReturnType<typeof statfs>>);
    handler = res => {
      res.writeHead(206, { "content-type": "video/mp4", "content-length": mp4.length,
        "content-range": `bytes 0-${mp4.length - 1}/${mp4.length}`, etag: '\"v1\"' });
      res.write(mp4.subarray(0, 128));
      const second = setTimeout(() => res.write(mp4.subarray(128, 256)), 550);
      const third = setTimeout(() => res.end(mp4.subarray(256)), 1100);
      res.once("close", () => { clearTimeout(second); clearTimeout(third); });
    };
    const job = await start();
    await vi.waitFor(() => expect(manager.get("u", job.id)?.progress?.speedBytesPerSecond).toBeGreaterThan(0), { timeout: 1000 });
    expect((await waitForJob(manager, job.id)).error).toBe("服务器剩余空间不足");
    expect(requests).toHaveLength(1);
  });

  it("validates redirected hosts before making another request", async () => {
    handler = res => { res.writeHead(302, { location: "https://127.0.0.1/private" }); res.end(); };
    const job = await start();
    expect((await waitForJob(manager, job.id)).error).toContain("域名尚未通过下载验证");
    expect(requests).toHaveLength(1);
  });

  it("rejects a non-MP4 body without retry", async () => {
    handler = res => reply(res, Buffer.alloc(1024));
    const job = await start();
    expect((await waitForJob(manager, job.id)).error).toBe("下载结果不是 MP4 文件");
    expect(requests).toHaveLength(1);
  });
});

describe("download response contracts", () => {
  it.each(["ENOSPC", "EDQUOT", "EACCES", "EIO"])("never retries local filesystem error %s", code => {
    expect(canRetryDownload(Object.assign(new Error("write failed"), { code }))).toBe(false);
  });
  it("rejects truncated ranges and compressed representations", () => {
    expect(() => inspectMediaResponse(new Response(mp4, { status: 206,
      headers: { "content-range": "bytes 0-15/100", "content-length": "16" } }), media, 0)).toThrow(DownloadError);
    expect(() => inspectMediaResponse(new Response(mp4, { status: 200,
      headers: { "content-encoding": "gzip" } }), media, 0)).toThrow(DownloadError);
  });
});
