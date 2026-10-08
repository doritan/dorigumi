import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { Readable, PassThrough, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import tar from "tar-stream";

import { loadVideoEpisodes } from "../functions/_lib/videoSources";
import type { DownloadJob } from "../src/types/download";
import { assertDownloadEpisodeUrl, isPublicHttpsUrl, resolveDownloadMedia, type DownloadMedia } from "./videoDownloadResolver";

const MAX_EPISODES = 60;
const MAX_JOB_BYTES = 20 * 1024 ** 3;
const MAX_TOTAL_BYTES = 30 * 1024 ** 3;
const MIN_FREE_BYTES = 3 * 1024 ** 3;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

type StoredEpisode = DownloadJob["episodes"][number] & { url: string; file: string };
type StoredJob = Omit<DownloadJob, "episodes" | "progress"> & {
  userId: string;
  episodes: StoredEpisode[];
};

function safeName(value: string, fallback = "video"): string {
  return value.normalize("NFKC").replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").replace(/^\.+|\.+$/g, "").trim().slice(0, 70) || fallback;
}

function episodeFileNames(title: string, episodes: Array<{ sort: number }>): string[] {
  const name = safeName(title, "番剧");
  const occurrences = new Map<number, number>();
  return episodes.map((episode, index) => {
    const number = Number.isSafeInteger(episode.sort) && episode.sort > 0 ? episode.sort : index + 1;
    const count = (occurrences.get(number) ?? 0) + 1;
    occurrences.set(number, count);
    return `${name} 第${String(number).padStart(2, "0")}集${count > 1 ? ` (${count})` : ""}.mp4`;
  });
}

function safeJobError(error: unknown): string {
  const message = error instanceof Error ? error.message : "下载失败";
  return /^当前线路提供 HLS|^未找到可下载|^播放页地址不可访问|^视频文件|^下载结果|^当前任务超过|^下载空间已满|^服务器剩余空间不足/.test(message)
    ? message
    : "播放源解析或传输失败，请稍后重试";
}

function publicJob(job: StoredJob, progress: DownloadJob["progress"] = null): DownloadJob {
  return {
    id: job.id,
    sourceId: job.sourceId,
    title: job.title,
    status: job.status,
    error: job.error,
    expiresAt: job.expiresAt,
    progress,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    episodes: job.episodes.map(({ title, sort, status, bytes }) => ({ title, sort, status, bytes }))
  };
}

function expired(job: StoredJob, now: number): boolean {
  const expiry = job.expiresAt ? Date.parse(job.expiresAt) : NaN;
  return job.status === "complete" && Number.isFinite(expiry) && expiry <= now;
}

function jobDirectory(root: string, id: string): string {
  if (!/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(id)) throw new Error("任务 ID 无效");
  const dir = resolve(root, id);
  if (!dir.startsWith(root + (process.platform === "win32" ? "\\" : "/"))) throw new Error("任务路径无效");
  return dir;
}

async function publicMediaResponse(media: DownloadMedia, signal: AbortSignal): Promise<Response> {
  let url = media.url;
  for (let redirects = 0; redirects < 5; redirects++) {
    if (!(await isPublicHttpsUrl(url)) || !new URL(url).hostname.endsWith(".tc.qq.com")) {
      throw new Error("视频文件所在域名尚未通过下载验证");
    }
    const response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { referer: media.referer, "user-agent": media.userAgent, accept: "video/mp4,*/*", range: "bytes=0-" }
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("视频文件重定向缺少地址");
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok || !response.body) throw new Error(`视频文件请求失败（HTTP ${response.status}）`);
    if (response.status === 206) {
      const range = /^bytes 0-(\d+)\/(\d+)$/i.exec(response.headers.get("content-range") ?? "");
      if (!range || Number(range[1]) + 1 !== Number(range[2])) throw new Error("视频文件只返回了部分内容");
    }
    const type = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (type && !/video\/mp4|application\/octet-stream/.test(type)) throw new Error("播放源没有返回 MP4 文件");
    return response;
  }
  throw new Error("视频文件重定向次数过多");
}

export class DownloadManager {
  private jobs = new Map<string, StoredJob>();
  private active: { id: string; abort: AbortController; finished: Promise<void>; progress: DownloadJob["progress"] } | null = null;
  private activeTransfers = new Map<string, number>();
  private writeTails = new Map<string, Promise<void>>();
  private initialized: Promise<void> | null = null;

  constructor(private readonly root: string) {
    if (!isAbsolute(root)) throw new Error("DORIGUMI_DOWNLOAD_DIR 必须是绝对路径");
    this.root = resolve(root);
  }

  private directory(id: string): string { return jobDirectory(this.root, id); }

  async init(): Promise<void> {
    if (this.initialized) return this.initialized;
    this.initialized = this.load();
    return this.initialized;
  }

  private async load(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      let dir: string;
      try { dir = this.directory(entry.name); } catch { continue; }
      try {
        const job = JSON.parse(await readFile(join(dir, "job.json"), "utf8")) as StoredJob;
        if (job.id !== entry.name || typeof job.userId !== "string" || !Array.isArray(job.episodes) ||
          !job.episodes.every((episode) => typeof episode.file === "string" && /^[^\\/]+\.mp4$/.test(episode.file))) continue;
        if (job.status === "complete" && !Number.isFinite(Date.parse(job.expiresAt ?? ""))) {
          const lastUpdate = Date.parse(job.updatedAt);
          job.expiresAt = new Date((Number.isFinite(lastUpdate) ? lastUpdate : Date.now()) + CACHE_TTL_MS).toISOString();
        }
        if (job.status !== "complete") job.expiresAt = null;
        for (const episode of job.episodes) {
          if (episode.status === "complete") continue;
          try {
            const path = join(dir, episode.file);
            const info = await stat(path);
            if (!info.isFile() || info.size < 12) continue;
            const file = await open(path, "r");
            const header = Buffer.alloc(8);
            try { await file.read(header, 0, 8, 0); } finally { await file.close(); }
            if (header.toString("ascii", 4, 8) === "ftyp") {
              episode.status = "complete";
              episode.bytes = info.size;
            }
          } catch {
            // The incomplete episode will be retried by the queued task.
          }
        }
        if (job.status === "running") job.status = "queued";
        this.jobs.set(job.id, job);
      } catch {
        // A partially written task is not advertised as a valid download.
      }
    }
    await this.cleanupExpired();
    const cleanupTimer = setInterval(() => {
      void this.cleanupExpired().catch((error: unknown) => {
        console.error("Download cache cleanup failed", error instanceof Error ? error.message : "unknown error");
      });
    }, CLEANUP_INTERVAL_MS);
    cleanupTimer.unref();
    this.kick();
  }

  async cleanupExpired(now = Date.now()): Promise<void> {
    for (const job of this.jobs.values()) {
      if (!expired(job, now) || this.active?.id === job.id || this.activeTransfers.has(job.id)) continue;
      await rm(this.directory(job.id), { recursive: true, force: true });
      this.jobs.delete(job.id);
      this.writeTails.delete(job.id);
    }
  }

  private async persist(job: StoredJob): Promise<void> {
    job.updatedAt = new Date().toISOString();
    const previous = this.writeTails.get(job.id) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(async () => {
      const dir = this.directory(job.id);
      await mkdir(dir, { recursive: true });
      const temp = join(dir, `${randomUUID()}.json.tmp`);
      await writeFile(temp, JSON.stringify(job), { flag: "wx" });
      await rename(temp, join(dir, "job.json"));
    });
    this.writeTails.set(job.id, next);
    try {
      await next;
    } finally {
      if (this.writeTails.get(job.id) === next) this.writeTails.delete(job.id);
    }
  }

  private storedBytes(): number {
    return Array.from(this.jobs.values()).reduce((sum, job) => sum + job.episodes.reduce((bytes, episode) => bytes + episode.bytes, 0), 0);
  }

  private toPublic(job: StoredJob): DownloadJob {
    return publicJob(job, job.status === "running" && this.active?.id === job.id ? this.active.progress : null);
  }

  list(userId: string): DownloadJob[] {
    return Array.from(this.jobs.values()).filter((job) => job.userId === userId && !expired(job, Date.now()))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((job) => this.toPublic(job));
  }

  get(userId: string, id: string): DownloadJob | null {
    const job = this.jobs.get(id);
    return job?.userId === userId && !expired(job, Date.now()) ? this.toPublic(job) : null;
  }

  async create(userId: string, input: { sourceId: string; detailUrl: string; title: string; episodeUrls: string[] }): Promise<DownloadJob> {
    await this.init();
    if (input.sourceId !== "age" && input.sourceId !== "dmbus") throw new Error("此视频源暂不支持下载");
    if (input.sourceId === "age" && process.env.DORIGUMI_AGE_DOWNLOAD_ENABLED === "false") {
      throw new Error("AGE 当前服务器无法连接播放器，暂不能下载");
    }
    if (!Array.isArray(input.episodeUrls) || input.episodeUrls.length < 1 || input.episodeUrls.length > MAX_EPISODES) {
      throw new Error(`每次可选择 1 到 ${MAX_EPISODES} 集`);
    }
    let detail: URL;
    try { detail = new URL(input.detailUrl); } catch { throw new Error("资源详情地址无效"); }
    const validDetail = input.sourceId === "age"
      ? detail.origin === "https://www.agedm.io" && /^\/detail\/\d+\/?$/.test(detail.pathname)
      : detail.origin === "https://dmbus.cc" && /^\/v\/\d+\.html$/.test(detail.pathname);
    if (!validDetail || detail.search || detail.hash) throw new Error("资源详情地址无效");
    const selected = new Set(input.episodeUrls.map((url) => assertDownloadEpisodeUrl(input.sourceId, url)));
    if (selected.size !== input.episodeUrls.length) throw new Error("分集不能重复");
    const available = await loadVideoEpisodes(input.sourceId, detail.href);
    const episodes = available.filter((episode) => selected.has(episode.url));
    if (episodes.length !== selected.size) throw new Error("所选分集不属于此资源");
    if (this.list(userId).filter((job) => job.status === "queued" || job.status === "running").length >= 2) {
      throw new Error("最多同时排队两个下载任务");
    }
    if (this.storedBytes() >= MAX_TOTAL_BYTES) throw new Error("下载空间已满，请清理已完成的任务");

    const now = new Date().toISOString();
    const title = safeName(input.title, "番剧");
    const fileNames = episodeFileNames(title, episodes);
    const job: StoredJob = {
      id: randomUUID(), userId, sourceId: input.sourceId, title,
      status: "queued", error: null, expiresAt: null, createdAt: now, updatedAt: now,
      episodes: episodes.map((episode, index) => ({
        title: episode.title, sort: episode.sort, url: episode.url,
        file: fileNames[index],
        status: "pending", bytes: 0
      }))
    };
    this.jobs.set(job.id, job);
    await this.persist(job);
    this.kick();
    return this.toPublic(job);
  }

  private kick(): void {
    if (this.active) return;
    queueMicrotask(() => { void this.runNext(); });
  }

  private async runNext(): Promise<void> {
    if (this.active) return;
    const job = Array.from(this.jobs.values()).find((item) => item.status === "queued");
    if (!job) return;
    const abort = new AbortController();
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    this.active = { id: job.id, abort, finished, progress: null };
    job.status = "running";
    try {
      await this.persist(job);
      for (const episode of job.episodes) {
        if (abort.signal.aborted) throw new Error("下载已取消");
        if (episode.status === "complete") continue;
        episode.status = "pending";
        await this.persist(job);
        await this.downloadEpisode(job, episode, abort.signal);
        episode.status = "complete";
        if (this.active?.id === job.id) this.active.progress = null;
        await this.persist(job);
      }
      job.status = "complete";
      job.error = null;
      job.expiresAt = new Date(Date.now() + CACHE_TTL_MS).toISOString();
    } catch (error) {
      job.status = abort.signal.aborted ? "cancelled" : "failed";
      job.error = abort.signal.aborted ? null : safeJobError(error);
      const current = job.episodes.find((episode) => episode.status === "pending");
      if (current && !abort.signal.aborted) current.status = "failed";
    } finally {
      try { await this.persist(job); } finally {
        this.active = null;
        finish();
        this.kick();
      }
    }
  }

  private async downloadEpisode(job: StoredJob, episode: StoredEpisode, signal: AbortSignal): Promise<void> {
    const dir = this.directory(job.id);
    const temp = join(dir, `${episode.file}.part`);
    let bytes = 0;
    let prefix = Buffer.alloc(0);
    try {
      await rm(temp, { force: true });
      const media = await resolveDownloadMedia(job.sourceId, episode.url, signal);
      const response = await publicMediaResponse(media, signal);
      const length = Number(response.headers.get("content-length") ?? "0");
      const progress: NonNullable<DownloadJob["progress"]> = {
        episodeTitle: episode.title, receivedBytes: 0, totalBytes: length > 0 ? length : null
      };
      if (this.active?.id === job.id) this.active.progress = progress;
      const jobBytes = job.episodes.reduce((sum, item) => sum + item.bytes, 0);
      const storedBytes = this.storedBytes();
      const available = await statfs(this.root);
      const freeBudget = available.bavail * available.bsize - MIN_FREE_BYTES;
      if (freeBudget <= 0 || (length && length > freeBudget)) throw new Error("服务器剩余空间不足");
      if (length && (jobBytes + length > MAX_JOB_BYTES || this.storedBytes() + length > MAX_TOTAL_BYTES)) {
        throw new Error("视频文件超过下载空间上限");
      }
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          bytes += chunk.length;
          progress.receivedBytes = bytes;
          if (prefix.length < 12) prefix = Buffer.concat([prefix, chunk.subarray(0, 12 - prefix.length)]);
          if (bytes + jobBytes > MAX_JOB_BYTES) return callback(new Error("当前任务超过 20 GB 上限"));
          if (bytes + storedBytes > MAX_TOTAL_BYTES) return callback(new Error("下载空间已满，请清理已完成的任务"));
          if (bytes > freeBudget) return callback(new Error("服务器剩余空间不足"));
          callback(null, chunk);
        }
      });
      await pipeline(Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream), meter, createWriteStream(temp, { flags: "wx" }), { signal });
      if (length && bytes !== length) throw new Error("视频文件下载不完整");
      if (prefix.toString("ascii", 4, 8) !== "ftyp") throw new Error("下载结果不是 MP4 文件");
      await rename(temp, join(dir, episode.file));
      episode.bytes = bytes;
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  async cancel(userId: string, id: string): Promise<DownloadJob | null> {
    await this.init();
    const job = this.jobs.get(id);
    if (!job || job.userId !== userId) return null;
    if (job.status === "queued" || job.status === "running") {
      if (this.active?.id === id) this.active.abort.abort();
      job.status = "cancelled";
      await this.persist(job);
    }
    return this.toPublic(job);
  }

  async retry(userId: string, id: string): Promise<DownloadJob | null> {
    await this.init();
    const job = this.jobs.get(id);
    if (!job || job.userId !== userId) return null;
    if (this.active?.id === id && this.active.abort.signal.aborted) await this.active.finished;
    if (job.status !== "failed" && job.status !== "cancelled") throw new Error("此任务不能重试");
    if (this.list(userId).filter((item) => item.status === "queued" || item.status === "running").length >= 2) {
      throw new Error("最多同时排队两个下载任务");
    }
    job.status = "queued";
    job.error = null;
    job.expiresAt = null;
    job.episodes.forEach((episode) => { if (episode.status !== "complete") episode.status = "pending"; });
    await this.persist(job);
    this.kick();
    return this.toPublic(job);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    await this.init();
    const job = this.jobs.get(id);
    if (!job || job.userId !== userId) return false;
    const checkDeletable = () => {
      if (job.status === "running" || job.status === "queued") throw new Error("请先取消正在进行的任务");
      if (this.activeTransfers.get(id)) throw new Error("文件正在传输，请稍后删除");
    };
    checkDeletable();
    // A cancelled transfer still owns its final save until finished resolves.
    if (this.active?.id === id) await this.active.finished;
    await this.writeTails.get(id)?.catch(() => {});
    if (this.jobs.get(id) !== job) return false;
    checkDeletable();
    const dir = this.directory(id);
    await rm(dir, { recursive: true, force: false });
    this.jobs.delete(id);
    return true;
  }

  private trackTransfer<T extends Readable>(id: string, stream: T): T {
    this.activeTransfers.set(id, (this.activeTransfers.get(id) ?? 0) + 1);
    stream.once("close", () => {
      const remaining = (this.activeTransfers.get(id) ?? 1) - 1;
      if (remaining > 0) this.activeTransfers.set(id, remaining);
      else this.activeTransfers.delete(id);
    });
    return stream;
  }

  async file(userId: string, id: string, rangeHeader?: string | null): Promise<Response | null> {
    await this.init();
    const job = this.jobs.get(id);
    if (!job || job.userId !== userId || expired(job, Date.now())) return null;
    if (job.status !== "complete") throw new Error("任务尚未完成");
    const dir = this.directory(id);
    const single = job.episodes.length === 1;
    const episodeNames = episodeFileNames(job.title, job.episodes);
    const downloadName = single ? episodeNames[0] : `${safeName(job.title, "番剧")} 共${job.episodes.length}集.tar`;
    const headers = new Headers({
      "content-type": single ? "video/mp4" : "application/x-tar",
      "content-disposition": `attachment; filename="download.${single ? "mp4" : "tar"}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-accel-buffering": "no",
      "referrer-policy": "no-referrer"
    });
    if (single) {
      const path = join(dir, job.episodes[0].file);
      const info = await stat(path);
      headers.set("accept-ranges", "bytes");
      let start = 0;
      let end = info.size - 1;
      if (rangeHeader) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
        if (!match) return new Response(null, { status: 416, headers: { "content-range": `bytes */${info.size}` } });
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : end;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end >= info.size) {
          return new Response(null, { status: 416, headers: { "content-range": `bytes */${info.size}` } });
        }
        headers.set("content-range", `bytes ${start}-${end}/${info.size}`);
      }
      headers.set("content-length", String(end - start + 1));
      const stream = this.trackTransfer(id, createReadStream(path, { start, end }));
      return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: rangeHeader ? 206 : 200, headers });
    }

    const pack = tar.pack();
    const pass = this.trackTransfer(id, new PassThrough());
    pack.on("error", (error) => pass.destroy(error));
    pack.pipe(pass);
    void (async () => {
      try {
        for (const [index, episode] of job.episodes.entries()) {
          const path = join(dir, episode.file);
          const info = await stat(path);
          await new Promise<void>((ok, fail) => {
            const stream = createReadStream(path);
            stream.on("error", fail);
            stream.pipe(pack.entry({ name: episodeNames[index], size: info.size, mtime: info.mtime }, (error) => error ? fail(error) : ok()));
          });
        }
        pack.finalize();
      } catch (error) {
        pack.destroy(error instanceof Error ? error : new Error(String(error)));
      }
    })();
    return new Response(Readable.toWeb(pass) as ReadableStream<Uint8Array>, { headers });
  }
}

let singleton: DownloadManager | null = null;

export function downloadManager(): DownloadManager {
  const root = process.env.DORIGUMI_DOWNLOAD_DIR;
  if (!root) throw new Error("下载服务尚未配置");
  singleton ??= new DownloadManager(root);
  return singleton;
}
