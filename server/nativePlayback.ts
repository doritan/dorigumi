import { randomBytes } from "node:crypto";
import { apiError, json } from "../functions/_lib/http";
import type { SupabaseAdminEnv } from "../functions/_lib/supabaseAdmin";
import { resolveVideoEpisodeForPlayback } from "../functions/_lib/videoSources";
import { authenticatedUser } from "./authenticatedUser";
import { assertDownloadEpisodeUrl, isPublicHttpsUrl, resolveEpisodeMedia, type DownloadMedia } from "./videoDownloadResolver";
import { resolvePlaybackMedia } from "./ageResolverClient";

const STREAM_PATH = "/api/video-sources/native/stream/";
const SESSION_TTL = 30 * 60_000;
const privateHeaders = { "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
type Session = { media: DownloadMedia; size: number; userId: string; sourceId: string; episodeUrl: string; expires: number; transfers: number };
type Dependencies = {
  resolveMedia?: typeof resolveEpisodeMedia;
  fetcher?: typeof fetch;
  publicUrl?: typeof isPublicHttpsUrl;
};

class PlaybackBusy extends Error {}
function enabled(sourceId: string): boolean {
  return (sourceId === "age" || sourceId === "dmbus") &&
    process.env[`DORIGUMI_${sourceId.toUpperCase()}_NATIVE_PLAYBACK_ENABLED`] === "true";
}
function failure(message: string, status: number): Response {
  const response = apiError(message, status);
  for (const [key, value] of Object.entries(privateHeaders)) response.headers.set(key, value);
  return response;
}
function validRange(value: string): boolean {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return false;
  const start = match[1] ? Number(match[1]) : null;
  const end = match[2] ? Number(match[2]) : null;
  return (start === null || Number.isSafeInteger(start)) && (end === null || Number.isSafeInteger(end)) &&
    (start === null ? end! > 0 : end === null || end >= start);
}
function partialRange(response: Response, requested: string | null): boolean {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
  if (!match) return false;
  const [start, end, total] = match.slice(1).map(Number);
  if (![start, end, total].every(Number.isSafeInteger) || start > end || end >= total) return false;
  const length = response.headers.get("content-length");
  if (length !== null && Number(length) !== end - start + 1) return false;
  if (!requested) return true;
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(requested)!;
  return first ? start === Number(first) && end === Math.min(last ? Number(last) : total - 1, total - 1)
    : start === Math.max(0, total - Number(last)) && end === total - 1;
}

export class NativePlaybackSessions {
  private sessions = new Map<string, Session>();
  private resolving = new Map<string, string>();
  private resolveMedia: typeof resolveEpisodeMedia;
  private fetcher: typeof fetch;
  private publicUrl: typeof isPublicHttpsUrl;

  constructor(dependencies: Dependencies = {}) {
    this.resolveMedia = dependencies.resolveMedia ?? resolvePlaybackMedia;
    this.fetcher = dependencies.fetcher ?? fetch;
    this.publicUrl = dependencies.publicUrl ?? isPublicHttpsUrl;
  }

  private prune() {
    for (const [id, session] of this.sessions) {
      if (session.expires <= Date.now() && session.transfers === 0) this.sessions.delete(id);
    }
  }

  private async upstream(media: DownloadMedia, range: string | null, method: string, signal: AbortSignal): Promise<Response> {
    let url = media.url;
    for (let redirects = 0; redirects < 5; redirects++) {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || (parsed.port && parsed.port !== "443") ||
        !parsed.hostname.endsWith(".tc.qq.com") || !/\.mp4$/i.test(parsed.pathname) || !await this.publicUrl(url)) {
        throw new Error("Unvalidated media address");
      }
      const response = await this.fetcher(url, { method, signal, redirect: "manual",
        headers: { referer: media.referer, "user-agent": media.userAgent, accept: "video/mp4", "accept-encoding": "identity",
          ...(range ? { range } : {}) } });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error("Missing redirect target");
        url = new URL(location, url).href;
        continue;
      }
      const type = response.headers.get("content-type") ?? "";
      const encoding = response.headers.get("content-encoding");
      const valid = response.status === 416
        ? /^bytes \*\/\d+$/.test(response.headers.get("content-range") ?? "")
        : (response.status === 200 || response.status === 206) && /^(video\/mp4|application\/octet-stream)(?:;|$)/i.test(type) &&
          (!encoding || encoding === "identity") && (response.status !== 206 || partialRange(response, range));
      if (!valid) {
        await response.body?.cancel();
        throw new Error("Invalid media response");
      }
      return response;
    }
    throw new Error("Too many media redirects");
  }

  async resolve(userId: string, sourceId: string, episodeUrl: string, signal?: AbortSignal) {
    const pageUrl = assertDownloadEpisodeUrl(sourceId, episodeUrl);
    this.prune();
    if (this.resolving.size >= 2 || this.resolving.has(userId) ||
        (sourceId === "age" && [...this.resolving.values()].includes("age"))) throw new PlaybackBusy("播放解析繁忙，请稍后重试");
    const owned = [...this.sessions.values()].filter((session) => session.userId === userId);
    if ((owned.length >= 2 && owned.every((session) => session.transfers > 0)) ||
      this.sessions.size + this.resolving.size >= 100) throw new PlaybackBusy("播放会话已达上限，请稍后重试");
    this.resolving.set(userId, sourceId);
    try {
      const resolveSignal = AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);
      const media = await this.resolveMedia(sourceId, pageUrl, resolveSignal, { allowShortVideo: false });
      const probeAbort = new AbortController();
      const probeSignal = AbortSignal.any([resolveSignal, probeAbort.signal, AbortSignal.timeout(15_000)]);
      const probe = await this.upstream(media, "bytes=0-31", "GET", probeSignal);
      const size = Number(probe.headers.get("content-range")?.split("/")[1]);
      try {
        if (probe.status !== 206 || !probe.body) throw new Error("Media cannot seek");
        const reader = probe.body.getReader();
        const header = new Uint8Array(8);
        let size = 0;
        try {
          while (size < header.length) {
            const { value, done } = await reader.read();
            if (done) break;
            const part = value.subarray(0, header.length - size);
            header.set(part, size);
            size += part.length;
          }
        } finally {
          await reader.cancel();
        }
        if (size < 8 || String.fromCharCode(...header.subarray(4, 8)) !== "ftyp") throw new Error("Not an MP4 file");
      } finally {
        probeAbort.abort();
        if (!probe.body?.locked) await probe.body?.cancel();
      }
      resolveSignal.throwIfAborted();
      this.prune();
      const previous = [...this.sessions].filter(([, session]) => session.userId === userId);
      // Recheck transfer state after discovery: an idle session may have started
      // a new Range request while Chromium was resolving the next episode.
      const idle = previous.filter(([, session]) => session.transfers === 0);
      for (const [id, session] of idle) {
        if (session.sourceId === sourceId && session.episodeUrl === pageUrl) this.sessions.delete(id);
      }
      while ([...this.sessions.values()].filter((session) => session.userId === userId).length >= 2) {
        const oldest = idle.find(([id]) => this.sessions.has(id));
        if (!oldest) throw new PlaybackBusy("播放会话已达上限，请稍后重试");
        this.sessions.delete(oldest[0]);
      }
      const id = randomBytes(32).toString("hex");
      this.sessions.set(id, { media, size, userId, sourceId, episodeUrl: pageUrl, expires: Date.now() + SESSION_TTL, transfers: 0 });
      return { kind: "video" as const, pageUrl, videoUrl: `${STREAM_PATH}${id}` };
    } finally {
      this.resolving.delete(userId);
    }
  }

  async stream(request: Request): Promise<Response> {
    this.prune();
    const id = new URL(request.url).pathname.slice(STREAM_PATH.length);
    const session = this.sessions.get(id);
    if (!session || session.expires <= Date.now() || !enabled(session.sourceId)) return failure("播放会话已失效，请刷新播放器", 410);
    const range = request.headers.get("range");
    if (range && !validRange(range)) return failure("仅支持单段字节请求", 400);
    if (range && range.match(/^bytes=(\d+)-/) && Number(range.slice(6).split("-")[0]) >= session.size) {
      return new Response(null, { status: 416, headers: { ...privateHeaders, "content-range": `bytes */${session.size}`,
        "content-length": "0", "accept-ranges": "bytes" } });
    }
    const all = [...this.sessions.values()];
    if (session.transfers >= 2 || all.filter((value) => value.userId === session.userId).reduce((sum, value) => sum + value.transfers, 0) >= 4 ||
      all.reduce((sum, value) => sum + value.transfers, 0) >= 16 ||
      (session.sourceId === "age" && all.filter(value => value.sourceId === "age").reduce((sum, value) => sum + value.transfers, 0) >= 4)) {
      return failure("播放传输繁忙，请稍后重试", 429);
    }
    session.transfers++;
    const abort = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      session.transfers--;
      request.signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      abort.abort();
      void reader?.cancel().catch(() => {});
      release();
    };
    request.signal.addEventListener("abort", onAbort, { once: true });
    const timeout = setTimeout(() => abort.abort(), 15_000);
    try {
      if (request.signal.aborted) onAbort();
      const upstream = await this.upstream(session.media, range, request.method, abort.signal);
      clearTimeout(timeout);
      const headers = new Headers(privateHeaders);
      for (const name of ["content-type", "content-length", "content-range", "accept-ranges"]) {
        const value = upstream.headers.get(name);
        if (value !== null) headers.set(name, value);
      }
      if (request.method === "HEAD" || upstream.status === 416) {
        await upstream.body?.cancel();
        if (upstream.status === 416) headers.set("content-length", "0");
        release();
        return new Response(null, { status: upstream.status, headers });
      }
      if (!upstream.body) throw new Error("Missing media body");
      reader = upstream.body.getReader();
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { value, done } = await reader!.read();
            if (done) { release(); controller.close(); }
            else controller.enqueue(value);
          } catch {
            abort.abort(); release(); controller.error(new Error("播放传输中断"));
          }
        },
        async cancel() {
          abort.abort(); release(); await reader!.cancel();
        }
      }, { highWaterMark: 0 });
      return new Response(body, { status: upstream.status, headers });
    } catch {
      abort.abort(); release();
      return failure("视频暂时无法播放，请刷新播放器", 502);
    } finally {
      clearTimeout(timeout);
    }
  }
}

const sessions = new NativePlaybackSessions();
export async function handleNativePlaybackRoute(request: Request, env: SupabaseAdminEnv,
  manager = sessions): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path.startsWith(STREAM_PATH) && (request.method === "GET" || request.method === "HEAD")) return manager.stream(request);
  if (path !== "/api/video-sources/native/resolve" || request.method !== "POST") return failure("播放接口不存在", 404);
  const userId = await authenticatedUser(request, env);
  if (!userId) return failure("登录状态已失效，请重新登录", 401);
  let input: { sourceId: string; episodeUrl: string };
  try {
    input = await request.json();
    if (!input || typeof input.sourceId !== "string" || typeof input.episodeUrl !== "string") throw new Error();
    assertDownloadEpisodeUrl(input.sourceId, input.episodeUrl);
  } catch {
    return failure("播放来源或分集地址无效", 400);
  }
  if (enabled(input.sourceId)) {
    try {
      return json({ data: await manager.resolve(userId, input.sourceId, input.episodeUrl, request.signal) }, { headers: privateHeaders });
    } catch (error) {
      if (error instanceof PlaybackBusy && input.sourceId !== "age") return failure(error.message, 429);
      if (request.signal.aborted) return failure("播放解析已取消", 408);
    }
  }
  try {
    const fallback = await resolveVideoEpisodeForPlayback(input.sourceId, input.episodeUrl);
    return json({ data: fallback }, { headers: privateHeaders });
  } catch {
    return failure("视频暂时无法解析，请稍后重试", 502);
  }
}
