import { mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import tar from "tar-stream";

import { DownloadManager } from "./downloadManager";

vi.mock("../functions/_lib/videoSources", () => ({
  loadVideoEpisodes: vi.fn(async () => [
    { title: "第1集", sort: 1, url: "https://dmbus.cc/p/859-1-1.html" },
    { title: "第2集", sort: 2, url: "https://dmbus.cc/p/859-1-2.html" }
  ])
}));
vi.mock("./videoDownloadResolver", () => ({
  assertDownloadEpisodeUrl: (_sourceId: string, url: string) => url,
  isPublicHttpsUrl: vi.fn(async () => true),
  resolveDownloadMedia: vi.fn(async () => ({
    url: "https://cdn.tc.qq.com/video.mp4", referer: "https://dmbus.cc/", userAgent: "test"
  }))
}));

const mp4 = Buffer.from([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109]);
const detailUrl = "https://dmbus.cc/v/859.html";

async function completed(manager: DownloadManager, userId: string, id: string) {
  for (let i = 0; i < 100; i++) {
    const job = manager.get(userId, id);
    if (job?.status === "complete" || job?.status === "failed") return job;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Download job did not finish");
}

describe("DownloadManager", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "dorigumi-download-test-"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(mp4, {
      status: 206,
      headers: { "content-type": "video/mp4", "content-length": String(mp4.length), "content-range": `bytes 0-${mp4.length - 1}/${mp4.length}` }
    })));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    if (resolve(root).startsWith(resolve(tmpdir()) + (process.platform === "win32" ? "\\" : "/"))) {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps a private reusable file ticket across HEAD, interruption and manager restart", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "续传", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    await completed(manager, "user-1", job.id);
    expect(await manager.issueFileTicket("user-2", job.id)).toBeNull();
    const ticket = (await manager.issueFileTicket("user-1", job.id))!;
    expect(await manager.issueFileTicket("user-1", job.id)).toEqual(ticket);
    expect(JSON.stringify(manager.get("user-1", job.id))).not.toContain(ticket.token);
    expect(await manager.fileWithTicket(job.id, "wrong")).toBeNull();
    const head = await manager.fileWithTicket(job.id, ticket.token, null, { head: true });
    expect(head?.status).toBe(200);
    expect(head?.body).toBeNull();
    expect(head?.headers.get("content-length")).toBe(String(mp4.length));
    const first = await manager.fileWithTicket(job.id, ticket.token);
    await first!.body!.cancel();
    const restarted = new DownloadManager(root);
    await restarted.init();
    const response = await restarted.fileWithTicket(job.id, ticket.token, "bytes=4-", { ifRange: head!.headers.get("etag") });
    expect(response?.status).toBe(206);
    expect(Buffer.from(await response!.arrayBuffer())).toEqual(mp4.subarray(4));
    const suffix = await restarted.fileWithTicket(job.id, ticket.token, "bytes=-4");
    expect(Buffer.from(await suffix!.arrayBuffer())).toEqual(mp4.subarray(-4));
    const changed = await restarted.fileWithTicket(job.id, ticket.token, "bytes=4-", { ifRange: '"another-file"' });
    expect(changed?.status).toBe(200);
    expect(Buffer.from(await changed!.arrayBuffer())).toEqual(mp4);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
    expect(await restarted.fileWithTicket(job.id, ticket.token)).toBeNull();
    expect((await restarted.issueFileTicket("user-1", job.id))?.token).not.toBe(ticket.token);
  });

  it("resumes a deterministic Unicode season TAR across headers, files, padding and footer", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "很长的番剧标题与Unicode文件名".repeat(4),
      episodeUrls: ["https://dmbus.cc/p/859-1-1.html", "https://dmbus.cc/p/859-1-2.html"]
    });
    await completed(manager, "user-1", job.id);
    const ticket = (await manager.issueFileTicket("user-1", job.id))!;
    const full = await manager.fileWithTicket(job.id, ticket.token);
    const bytes = Buffer.from(await full!.arrayBuffer());
    const etag = full!.headers.get("etag");
    expect(full!.headers.get("accept-ranges")).toBe("bytes");
    expect(Number(full!.headers.get("content-length"))).toBe(bytes.length);
    const head = await manager.fileWithTicket(job.id, ticket.token, "bytes=4-", { head: true });
    expect(head?.status).toBe(200);
    expect(head?.body).toBeNull();
    expect(head?.headers.get("etag")).toBe(etag);
    const first = await manager.fileWithTicket(job.id, ticket.token, "bytes=0-1732");
    const prefix = Buffer.from(await first!.arrayBuffer());
    const restarted = new DownloadManager(root);
    await restarted.init();
    const rest = await restarted.fileWithTicket(job.id, ticket.token, "bytes=1733-", { ifRange: etag });
    expect(rest?.status).toBe(206);
    expect(Buffer.concat([prefix, Buffer.from(await rest!.arrayBuffer())])).toEqual(bytes);
    for (const start of [100, 511, 1538, 2046, bytes.length - 513]) {
      const result = await manager.fileWithTicket(job.id, ticket.token, `bytes=${start}-${start + 900}`);
      expect(result?.status).toBe(206);
      expect(Buffer.from(await result!.arrayBuffer())).toEqual(bytes.subarray(start, start + 901));
    }
    for (const range of [`bytes=${bytes.length}-`, "bytes=5-2", "bytes=0-1,4-8"]) {
      expect((await manager.fileWithTicket(job.id, ticket.token, range))?.status).toBe(416);
    }
    const extract = tar.extract();
    Readable.from(bytes).pipe(extract);
    const entries: Buffer[] = [];
    for await (const entry of extract) {
      expect(entry.header.name).toMatch(/第0[12]集\.mp4$/);
      const chunks: Buffer[] = [];
      for await (const chunk of entry) chunks.push(chunk);
      entries.push(Buffer.concat(chunks));
    }
    expect(entries).toEqual([mp4, mp4]);
  });

  it("rejects AGE when the server cannot reach its player while DMBUS remains available", async () => {
    vi.stubEnv("DORIGUMI_AGE_DOWNLOAD_ENABLED", "false");
    const manager = new DownloadManager(root);
    await expect(manager.create("user-1", {
      sourceId: "age", detailUrl: "https://www.agedm.io/detail/20060008", title: "DEATH NOTE",
      episodeUrls: ["https://www.agedm.io/play/20060008/1/1"]
    })).rejects.toThrow("AGE 当前服务器无法连接播放器，暂不能下载");
    expect(manager.list("user-1")).toEqual([]);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    expect((await completed(manager, "user-1", job.id)).status).toBe("complete");
  });

  it("saves a validated MP4 and only exposes the task to its owner", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    const result = await completed(manager, "user-1", job.id);
    expect(result.status).toBe("complete");
    expect(result.episodes[0].bytes).toBe(mp4.length);
    expect(manager.get("user-2", job.id)).toBeNull();
    expect(await manager.file("user-2", job.id)).toBeNull();
    expect((await readdir(join(root, job.id))).sort()).toEqual(["job.json", "死亡笔记 第01集.mp4"]);
    const response = await manager.file("user-1", job.id);
    await expect(manager.delete("user-1", job.id)).rejects.toThrow("文件正在传输");
    expect(response?.headers.get("content-type")).toBe("video/mp4");
    expect(response?.headers.get("content-disposition")).toContain(encodeURIComponent("死亡笔记 第01集.mp4"));
    expect(Buffer.from(await response!.arrayBuffer())).toEqual(mp4);
    const partial = await manager.file("user-1", job.id, "bytes=4-7");
    expect(partial?.status).toBe(206);
    expect(partial?.headers.get("content-range")).toBe(`bytes 4-7/${mp4.length}`);
    expect(Buffer.from(await partial!.arrayBuffer())).toEqual(mp4.subarray(4, 8));
  });

  it("streams a season archive with separately named MP4 files", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记",
      episodeUrls: ["https://dmbus.cc/p/859-1-1.html", "https://dmbus.cc/p/859-1-2.html"]
    });
    expect((await completed(manager, "user-1", job.id)).status).toBe("complete");
    const response = await manager.file("user-1", job.id);
    expect(response?.headers.get("content-type")).toBe("application/x-tar");
    expect(response?.headers.get("content-disposition")).toContain(encodeURIComponent("死亡笔记 共2集.tar"));
    const extract = tar.extract();
    Readable.fromWeb(response!.body as unknown as import("node:stream/web").ReadableStream).pipe(extract);
    const names: string[] = [];
    for await (const entry of extract) {
      names.push(entry.header.name);
      entry.resume();
    }
    expect(names).toEqual(["死亡笔记 第01集.mp4", "死亡笔记 第02集.mp4"]);
  });

  it("exports older cached files with the new episode names", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记",
      episodeUrls: ["https://dmbus.cc/p/859-1-1.html", "https://dmbus.cc/p/859-1-2.html"]
    });
    expect((await completed(manager, "user-1", job.id)).status).toBe("complete");
    const jobFile = join(root, job.id, "job.json");
    const saved = JSON.parse(await readFile(jobFile, "utf8")) as { episodes: Array<{ file: string }> };
    for (const [index, episode] of saved.episodes.entries()) {
      const oldName = `0${index + 1}-第${index + 1}集.mp4`;
      await rename(join(root, job.id, episode.file), join(root, job.id, oldName));
      episode.file = oldName;
    }
    await writeFile(jobFile, JSON.stringify(saved));

    const restarted = new DownloadManager(root);
    await restarted.init();
    const response = await restarted.file("user-1", job.id);
    expect(response?.headers.get("content-disposition")).toContain(encodeURIComponent("死亡笔记 共2集.tar"));
    const extract = tar.extract();
    Readable.fromWeb(response!.body as unknown as import("node:stream/web").ReadableStream).pipe(extract);
    const names: string[] = [];
    for await (const entry of extract) {
      names.push(entry.header.name);
      entry.resume();
    }
    expect(names).toEqual(["死亡笔记 第01集.mp4", "死亡笔记 第02集.mp4"]);
  });

  it("retries a cancelled active task after its transfer has stopped", async () => {
    let releaseAbortedRequest: (() => void) | undefined;
    const fetchMock = vi.fn((_url: string, options: RequestInit) => {
      if (fetchMock.mock.calls.length > 1) {
        return Promise.resolve(new Response(mp4, {
          status: 206,
          headers: { "content-type": "video/mp4", "content-length": String(mp4.length), "content-range": `bytes 0-${mp4.length - 1}/${mp4.length}` }
        }));
      }
      return new Promise<Response>((_resolve, reject) => {
        options.signal?.addEventListener("abort", () => {
          releaseAbortedRequest = () => reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect((await manager.cancel("user-1", job.id))?.status).toBe("cancelled");
    const retry = manager.retry("user-1", job.id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseAbortedRequest?.();
    await retry;
    expect((await completed(manager, "user-1", job.id)).status).toBe("complete");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports the current file's live byte progress", async () => {
    let finishStream: (() => void) | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(mp4.subarray(0, 8));
        finishStream = () => { controller.enqueue(mp4.subarray(8)); controller.close(); };
      }
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, {
      status: 206,
      headers: { "content-type": "video/mp4", "content-length": String(mp4.length), "content-range": `bytes 0-${mp4.length - 1}/${mp4.length}` }
    })));
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    await vi.waitFor(() => expect(manager.get("user-1", job.id)?.progress?.receivedBytes).toBe(8));
    expect(manager.get("user-1", job.id)?.progress).toMatchObject({
      episodeTitle: "第1集", receivedBytes: 8, totalBytes: mp4.length
    });
    finishStream?.();
    const result = await completed(manager, "user-1", job.id);
    expect(result.status).toBe("complete");
    expect(result.progress).toBeNull();
  });

  it("removes completed files and their task record after seven days", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    const result = await completed(manager, "user-1", job.id);
    expect(result.status).toBe("complete");
    const expiry = Date.parse(result.expiresAt!);
    expect(expiry - Date.parse(result.updatedAt)).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);
    await manager.cleanupExpired(expiry - 1);
    expect(manager.get("user-1", job.id)).not.toBeNull();
    await manager.cleanupExpired(expiry + 1);
    expect(manager.list("user-1")).toEqual([]);
    expect(await readdir(root)).toEqual([]);
  });

  it("keeps an active download when expired caches are cleaned", async () => {
    let abortRequest: (() => void) | undefined;
    vi.stubGlobal("fetch", vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options.signal?.addEventListener("abort", () => {
        abortRequest = () => reject(new DOMException("Aborted", "AbortError"));
      });
    })));
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    await vi.waitFor(() => expect(manager.get("user-1", job.id)?.status).toBe("running"));
    await manager.cleanupExpired(Date.now() + 8 * 24 * 60 * 60 * 1000);
    expect(manager.get("user-1", job.id)?.status).toBe("running");
    await manager.cancel("user-1", job.id);
    abortRequest?.();
  });

  it("expires a completed legacy task on startup using its last update time", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    expect((await completed(manager, "user-1", job.id)).status).toBe("complete");
    const file = join(root, job.id, "job.json");
    const saved = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    delete saved.expiresAt;
    saved.updatedAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    await writeFile(file, JSON.stringify(saved));
    const restarted = new DownloadManager(root);
    await restarted.init();
    expect(restarted.list("user-1")).toEqual([]);
    expect(await readdir(root)).toEqual([]);
  });

  it("waits for an active file transfer before removing an expired cache", async () => {
    const manager = new DownloadManager(root);
    const job = await manager.create("user-1", {
      sourceId: "dmbus", detailUrl, title: "死亡笔记", episodeUrls: ["https://dmbus.cc/p/859-1-1.html"]
    });
    const result = await completed(manager, "user-1", job.id);
    const response = await manager.file("user-1", job.id);
    await manager.cleanupExpired(Date.parse(result.expiresAt!) + 1);
    expect(await readdir(root)).toEqual([job.id]);
    await response?.body?.cancel();
    await vi.waitFor(async () => {
      await manager.cleanupExpired(Date.parse(result.expiresAt!) + 1);
      expect(await readdir(root)).toEqual([]);
    });
  });
});
