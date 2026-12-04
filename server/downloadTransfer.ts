import { createHash } from "node:crypto";

import { isPublicHttpsUrl, type DownloadMedia } from "./videoDownloadResolver";

export type ResumeInfo = { identity: string; etag: string; total: number };

export class DownloadError extends Error {
  constructor(message: string, readonly retryable = false, readonly retryAfterMs = 0) { super(message); }
}

export function mediaIdentity(media: DownloadMedia): string {
  return createHash("sha256").update(media.url).digest("hex");
}

export function canRetryDownload(error: unknown): boolean {
  if (error instanceof DownloadError) return error.retryable;
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code && /^(ENOSPC|EDQUOT|EACCES|EPERM|EROFS|ENOENT|EIO|EMFILE|ENFILE)$/.test(code)) return false;
  const message = error instanceof Error ? error.message : "";
  return !/^当前线路提供 HLS|^未找到可下载|^公开播放器播放失败|^此视频源|^分集地址|^播放页地址|^视频文件所在域名|^下载结果|^当前任务超过|^下载空间|^服务器剩余空间|^视频文件超过|^播放源没有/.test(message);
}

function retryAfter(response: Response): number {
  const value = response.headers.get("retry-after");
  if (!value) return 0;
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(0, Math.min(60_000, delay)) : 0;
}

// Every redirect is validated before fetching; Range and validators never
// authorize sending a request to an unverified host.
export async function publicMediaResponse(media: DownloadMedia, signal: AbortSignal,
  offset: number, resume?: ResumeInfo): Promise<Response> {
  let url = media.url;
  for (let redirects = 0; redirects < 5; redirects++) {
    signal.throwIfAborted();
    if (!(await isPublicHttpsUrl(url)) || !new URL(url).hostname.endsWith(".tc.qq.com")) {
      throw new DownloadError("视频文件所在域名尚未通过下载验证");
    }
    const response = await fetch(url, {
      redirect: "manual", signal,
      headers: { referer: media.referer, "user-agent": media.userAgent, accept: "video/mp4,*/*",
        "accept-encoding": "identity", range: `bytes=${offset}-`, ...(resume ? { "if-range": resume.etag } : {}) }
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new DownloadError("视频文件重定向缺少地址");
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok && response.status !== 416) {
      await response.body?.cancel();
      throw new DownloadError(`视频文件请求失败（HTTP ${response.status}）`,
        [408, 425, 429, 500, 502, 503, 504].includes(response.status), retryAfter(response));
    }
    return response;
  }
  throw new DownloadError("视频文件重定向次数过多");
}

// A resumed 200 is a complete replacement. Never append it to the old file.
// A 206 must describe exactly the remaining bytes of the same representation.
export function inspectMediaResponse(response: Response, media: DownloadMedia, offset: number, resume?: ResumeInfo) {
  if (response.status === 416) throw new DownloadError("视频文件资源已变化，将重新下载", true);
  const restart = response.status === 200;
  const start = restart ? 0 : offset;
  const rawLength = response.headers.get("content-length");
  const length = rawLength === null ? null : Number(rawLength);
  if (length !== null && (!/^\d+$/.test(rawLength!) || !Number.isSafeInteger(length) || length <= 0)) {
    throw new DownloadError("视频文件长度无效");
  }
  let total = length;
  if (response.status === 206) {
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(response.headers.get("content-range") ?? "");
    const [first, last, size] = range ? range.slice(1).map(Number) : [];
    if (!range || ![first, last, size].every(Number.isSafeInteger) || first !== start || size <= start ||
        last !== size - 1 || (length !== null && length !== size - start) ||
        (offset > 0 && (!resume || response.headers.get("etag") !== resume.etag || size !== resume.total))) {
      throw new DownloadError("视频文件资源或字节范围已变化，将重新下载", true);
    }
    total = size;
  } else if (!restart) {
    throw new DownloadError("视频文件响应状态无效");
  }
  const encoding = response.headers.get("content-encoding");
  const type = response.headers.get("content-type")?.toLowerCase() ?? "";
  if ((encoding && encoding !== "identity") || (type && !/^(video\/mp4|application\/octet-stream)(?:;|$)/.test(type)) || !response.body) {
    throw new DownloadError("播放源没有返回未压缩的 MP4 文件");
  }
  const etag = response.headers.get("etag");
  const nextResume = etag && /^"[^"\x00-\x20\x7f]*"$/.test(etag) && total !== null
    ? { identity: mediaIdentity(media), etag, total } : undefined;
  return { start, total, resume: nextResume };
}
