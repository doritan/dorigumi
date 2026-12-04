import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { Readable, PassThrough, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import tar from "tar-stream";

import { loadVideoEpisodes } from "../functions/_lib/videoSources";
import type { DownloadJob } from "../src/types/download";
import { assertDownloadEpisodeUrl, resolveDownloadMedia, type DownloadMedia } from "./videoDownloadResolver";
import { canRetryDownload, DownloadError, inspectMediaResponse, mediaIdentity, publicMediaResponse, type ResumeInfo } from "./downloadTransfer";

const MAX_EPISODES = 60;
const MAX_JOB_BYTES = 20 * 1024 ** 3;
const MAX_TOTAL_BYTES = 30 * 1024 ** 3;
const MIN_FREE_BYTES = 3 * 1024 ** 3;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

type StoredEpisode = DownloadJob["episodes"][number] & { url: string; file: string; resume?: ResumeInfo };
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
  if (/^(ENOSPC|EDQUOT)$/.test((error as NodeJS.ErrnoException)?.code ?? "")) return "服务器剩余空间不足";
  return /^播放源解析超时|^当前线路提供 HLS|^未找到可下载|^播放页地址不可访问|^视频文件|^下载结果|^当前任务超过|^下载空间已满|^服务器剩余空间不足/.test(message)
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

type DownloadPolicy = { maxAttempts: number; retryBaseMs: number; idleTimeoutMs: number; resolveTimeoutMs: number };
const DEFAULT_POLICY: DownloadPolicy = { maxAttempts: 4, retryBaseMs: 2000, idleTimeoutMs: 30_000, resolveTimeoutMs: 75_000 };

// Bound operations such as DNS/browser startup even if their underlying API
// cannot immediately stop. Late failures are still observed by this promise.
function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export class DownloadManager {
  private jobs = new Map<string, StoredJob>();
  private active: { id: string; abort: AbortController; finished: Promise<void>; progress: DownloadJob["progress"]; lastProgressAt: number } | null = null;
  private activeTransfers = new Map<string, number>();
  private writeTails = new Map<string, Promise<void>>();
  private initialized: Promise<void> | null = null;

  constructor(private readonly root: string, private readonly policy: DownloadPolicy = DEFAULT_POLICY) {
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
          if (episode.status !== "complete") {
            const partial = await stat(join(dir, `${episode.file}.part`)).catch(() => null);
            episode.bytes = partial?.size ?? 0;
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
    await next;
  }

  private storedBytes(): number {
    return Array.from(this.jobs.values()).reduce((sum, job) => sum + job.episodes.reduce((bytes, episode) => bytes + episode.bytes, 0), 0);
  }

  private toPublic(job: StoredJob): DownloadJob {
    const progress = job.status === "running" && this.active?.id === job.id ? this.active.progress : null;
    return publicJob(job, progress ? { ...progress,
      speedBytesPerSecond: Date.now() - this.active!.lastProgressAt > 2000 ? 0 : progress.speedBytesPerSecond } : null);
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
    queueMicrotask(() => { void this.runNext().catch(() => {
      console.error("Download task metadata could not be saved");
    }); });
  }

  private async runNext(): Promise<void> {
    if (this.active) return;
    const job = Array.from(this.jobs.values()).find((item) => item.status === "queued");
    if (!job) return;
    const abort = new AbortController();
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    this.active = { id: job.id, abort, finished, progress: null, lastProgressAt: Date.now() };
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
      abort.signal.throwIfAborted();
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
    const progress: NonNullable<DownloadJob["progress"]> = {
      episodeTitle: episode.title, receivedBytes: episode.bytes, totalBytes: episode.resume?.total ?? null,
      phase: "resolving", attempt: 1, maxAttempts: this.policy.maxAttempts, speedBytesPerSecond: 0,
      retryAt: null, lastError: null
    };
    if (this.active?.id === job.id) this.active.progress = progress;
    for (let attempt = 1; attempt <= this.policy.maxAttempts; attempt++) {
      signal.throwIfAborted();
      progress.attempt = attempt;
      progress.phase = "resolving";
      progress.retryAt = null;
      progress.speedBytesPerSecond = 0;
      const timeout = new AbortController();
      const attemptSignal = AbortSignal.any([signal, timeout.signal]);
      let timer = setTimeout(() => timeout.abort(new DownloadError("播放源解析超时", true)), this.policy.resolveTimeoutMs);
      const resetIdle = () => {
        if (this.active?.id === job.id) this.active.lastProgressAt = Date.now();
        clearTimeout(timer);
        timer = setTimeout(() => timeout.abort(new DownloadError("视频文件传输无进展超时", true)), this.policy.idleTimeoutMs);
      };
      try {
        const media = await abortable(resolveDownloadMedia(job.sourceId, episode.url, attemptSignal), attemptSignal);
        signal.throwIfAborted();
        progress.phase = "transferring";
        resetIdle();
        await this.transferEpisode(job, episode, media, attemptSignal, progress, resetIdle);
        return;
      } catch (caught) {
        const error = timeout.signal.aborted ? timeout.signal.reason : caught;
        if (signal.aborted) throw signal.reason;
        if (!canRetryDownload(error) || attempt === this.policy.maxAttempts) throw error;
        const backoff = Math.min(30_000, this.policy.retryBaseMs * 2 ** (attempt - 1)) * (0.8 + Math.random() * 0.4);
        const wait = Math.max(backoff, error instanceof DownloadError ? error.retryAfterMs : 0);
        progress.phase = "retry_wait";
        progress.speedBytesPerSecond = 0;
        progress.lastError = safeJobError(error);
        progress.retryAt = new Date(Date.now() + wait).toISOString();
        clearTimeout(timer);
        await delay(wait, undefined, { signal });
      } finally {
        clearTimeout(timer);
      }
    }
  }

  private async discardPartial(job: StoredJob, episode: StoredEpisode): Promise<void> {
    await rm(join(this.directory(job.id), `${episode.file}.part`), { force: true });
    delete episode.resume;
    episode.bytes = 0;
  }

  private async transferEpisode(job: StoredJob, episode: StoredEpisode,
    media: DownloadMedia, signal: AbortSignal,
    progress: NonNullable<DownloadJob["progress"]>, resetIdle: () => void): Promise<void> {
    const dir = this.directory(job.id);
    const temp = join(dir, `${episode.file}.part`);
    let response: Response | undefined;
    let readingBody = false;
    try {
      const info = await stat(temp).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; return null; });
      let offset = info?.size ?? 0;
      if (!episode.resume || episode.resume.identity !== mediaIdentity(media) || offset >= episode.resume.total) {
        await this.discardPartial(job, episode);
        offset = 0;
      }
      episode.bytes = offset;
      response = await abortable(publicMediaResponse(media, signal, offset, offset ? episode.resume : undefined), signal);
      let inspected: ReturnType<typeof inspectMediaResponse>;
      try { inspected = inspectMediaResponse(response, media, offset, episode.resume); }
      catch (error) {
        await this.discardPartial(job, episode);
        throw error;
      }
      if (inspected.start === 0) {
        await this.discardPartial(job, episode);
        offset = 0;
      }
      episode.resume = inspected.resume;
      await this.persist(job);
      let bytes = offset;
      let prefix = Buffer.alloc(0);
      if (offset) {
        const file = await open(temp, "r");
        const header = Buffer.alloc(Math.min(12, offset));
        try { await file.read(header, 0, header.length, 0); } finally { await file.close(); }
        prefix = header;
      }
      progress.receivedBytes = bytes;
      progress.totalBytes = inspected.total;
      const jobBytes = job.episodes.reduce((sum, item) => sum + item.bytes, 0) - offset;
      const storedBytes = this.storedBytes() - offset;
      let available = await statfs(this.root);
      const freeBudget = available.bavail * available.bsize - MIN_FREE_BYTES;
      const remaining = inspected.total === null ? 0 : inspected.total - offset;
      if (freeBudget <= 0 || remaining > freeBudget) throw new DownloadError("服务器剩余空间不足");
      if (inspected.total !== null && (jobBytes + inspected.total > MAX_JOB_BYTES || storedBytes + inspected.total > MAX_TOTAL_BYTES)) {
        throw new DownloadError("视频文件超过下载空间上限");
      }
      let sampleAt = Date.now();
      let sampleBytes = bytes;
      let checkedAt = Date.now();
      const meter = new Transform({
        transform: (chunk: Buffer, _encoding, callback) => {
          const check = async () => {
            if (!chunk.length) return;
            resetIdle();
            bytes += chunk.length;
            progress.receivedBytes = bytes;
            if (prefix.length < 12) prefix = Buffer.concat([prefix, chunk.subarray(0, 12 - prefix.length)]);
            if (prefix.length >= 8 && prefix.toString("ascii", 4, 8) !== "ftyp") throw new DownloadError("下载结果不是 MP4 文件");
            if (bytes + jobBytes > MAX_JOB_BYTES) throw new DownloadError("当前任务超过 20 GB 上限");
            if (bytes + storedBytes > MAX_TOTAL_BYTES) throw new DownloadError("下载空间已满，请清理已完成的任务");
            if (bytes - offset > freeBudget) throw new DownloadError("服务器剩余空间不足");
            if (inspected.total !== null && bytes > inspected.total) throw new DownloadError("视频文件长度超出声明范围");
            const now = Date.now();
            if (now - sampleAt >= 500) {
              progress.speedBytesPerSecond = Math.round((bytes - sampleBytes) * 1000 / (now - sampleAt));
              sampleBytes = bytes;
              sampleAt = now;
            }
            if (now - checkedAt >= 1000) {
              available = await statfs(this.root);
              if (available.bavail * available.bsize - chunk.length < MIN_FREE_BYTES) throw new DownloadError("服务器剩余空间不足");
              checkedAt = now;
            }
          };
          void check().then(() => callback(null, chunk), callback);
        }
      });
      readingBody = true;
      await pipeline(Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream), meter,
        createWriteStream(temp, { flags: offset ? "a" : "wx" }), { signal });
      signal.throwIfAborted();
      if (inspected.total !== null && bytes !== inspected.total) throw new DownloadError("视频文件下载不完整", true);
      if (bytes < 12 || prefix.toString("ascii", 4, 8) !== "ftyp") throw new DownloadError("下载结果不是 MP4 文件");
      await rename(temp, join(dir, episode.file));
      episode.bytes = bytes;
      delete episode.resume;
    } catch (error) {
      if (!episode.resume || (error instanceof DownloadError && !error.retryable && /MP4|长度/.test(error.message))) {
        await this.discardPartial(job, episode);
      } else {
        episode.bytes = (await stat(temp).catch(() => null))?.size ?? 0;
      }
      progress.receivedBytes = episode.bytes;
      throw error;
    } finally {
      if (response && !readingBody) await response.body?.cancel().catch(() => {});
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
    if (job.status === "running" || job.status === "queued") throw new Error("请先取消正在进行的任务");
    if (this.activeTransfers.get(id)) throw new Error("文件正在传输，请稍后删除");
    if (this.active?.id === id) await this.active.finished;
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
