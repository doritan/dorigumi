import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Browser } from "playwright-core";

export type DownloadMedia = {
  url: string;
  referer: string;
  userAgent: string;
};

const EPISODE_PATHS: Record<string, { origin: string; path: RegExp }> = {
  age: { origin: "https://www.agedm.io", path: /^\/play\/\d+\/\d+\/\d+\/?$/ },
  dmbus: { origin: "https://dmbus.cc", path: /^\/p\/\d+-\d+-\d+\.html$/ }
};

let browserPromise: Promise<Browser> | null = null;

// Exact routes verified from publicly published AGE episode pages. Never
// accept arbitrary subdomains, paths, or a caller-supplied player origin.
export const AGE_PLAYER_ROUTES: Readonly<Record<string, string>> = {
  "https://jx.wuzhoupai.com:8443": "/vip/",
  "https://yyds.wuzhoupai.com:8443": "/"
};

function publicIp(address: string): boolean {
  if (isIP(address) === 6) return /^[23][0-9a-f]*:/i.test(address) && !/^2001:db8:/i.test(address);
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  if (a < 1 || a > 223 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 168 || (b === 0 && c === 0) || (b === 0 && c === 2))) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

export async function isPublicHttpsUrl(value: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (isIP(host)) return publicIp(host);
  try {
    const addresses = await lookup(host, { all: true });
    return addresses.length > 0 && addresses.every(({ address }) => publicIp(address));
  } catch {
    return false;
  }
}

export function assertDownloadEpisodeUrl(sourceId: string, value: string): string {
  const rule = EPISODE_PATHS[sourceId];
  if (!rule) throw new Error("此视频源暂不支持下载");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("分集地址无效");
  }
  if (url.origin !== rule.origin || url.username || url.password || !rule.path.test(url.pathname) || url.search || url.hash) {
    throw new Error("分集地址不属于所选视频源");
  }
  return url.href;
}

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = import("playwright-core").then(({ chromium }) => chromium.launch({
      headless: true,
      chromiumSandbox: true,
      executablePath: process.env.DORIGUMI_CHROMIUM_PATH || undefined,
      args: ["--autoplay-policy=no-user-gesture-required"]
    })).catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  const browser = await browserPromise;
  if (!browser.isConnected()) {
    browserPromise = null;
    return getBrowser();
  }
  return browser;
}

export async function closeDownloadBrowser(): Promise<void> {
  const current = browserPromise;
  browserPromise = null;
  if (current) await (await current).close();
}

// Playback and downloads share discovery; playback excludes the short-video
// compatibility fallback because it cannot reliably distinguish ads.
export async function resolveEpisodeMedia(sourceId: string, episodeUrl: string, signal?: AbortSignal,
  options: { allowShortVideo?: boolean } = {}): Promise<DownloadMedia> {
  signal?.throwIfAborted();
  const url = assertDownloadEpisodeUrl(sourceId, episodeUrl);
  if (!(await isPublicHttpsUrl(url))) throw new Error("播放页地址不可访问");

  return (await discoverMedia(url, signal, options.allowShortVideo !== false)).media;
}

// AGE's publicly published iframe can be loaded directly on the independent
// node, with its normal episode Referer. No guessed API or decoded secret.
export async function assertAgePlayerUrl(value: string, publicUrl = isPublicHttpsUrl): Promise<URL> {
  const player = new URL(value);
  if (value.length > 4096 || !AGE_PLAYER_ROUTES[player.origin] || player.username || player.password ||
      player.pathname !== AGE_PLAYER_ROUTES[player.origin] || player.hash || !player.searchParams.get("url") ||
      [...player.searchParams.keys()].some(key => key !== "url") || !await publicUrl(player.href)) {
    throw new Error("AGE 公开播放器不受支持");
  }
  return player;
}

export async function resolveAgePlayerMedia(episodeUrl: string, signal: AbortSignal | undefined, iframeUrl: string) {
  let stage = "episode_validation";
  try {
    signal?.throwIfAborted();
    const episode = assertDownloadEpisodeUrl("age", episodeUrl);
    stage = "public_player_validation";
    const player = await assertAgePlayerUrl(iframeUrl);
    stage = "browser_discovery";
    return await discoverMedia(player.href, signal, false, episode);
  } catch {
    throw Object.assign(new Error("AGE 公开播放器解析失败"), { stage });
  }
}

async function discoverMedia(url: string, signal?: AbortSignal, allowShortVideo = true, referer?: string) {
  signal?.throwIfAborted();
  const browser = await getBrowser();
  signal?.throwIfAborted();
  const context = await browser.newContext({
    acceptDownloads: false,
    ignoreHTTPSErrors: false,
    serviceWorkers: "block"
  });
  const allowedHosts = new Map<string, Promise<boolean>>();
  let hlsSeen = false;
  const closeOnAbort = () => { void context.close().catch(() => {}); };
  signal?.addEventListener("abort", closeOnAbort, { once: true });

  try {
    signal?.throwIfAborted();
    const page = await context.newPage();
    signal?.throwIfAborted();
    await context.route("**/*", async (route) => {
      const requestUrl = route.request().url();
      if (requestUrl.startsWith("data:") || requestUrl.startsWith("blob:")) {
        await route.continue();
        return;
      }
      let origin: string;
      try { origin = new URL(requestUrl).origin; } catch { await route.abort(); return; }
      if (!origin.startsWith("https://")) { await route.abort(); return; }
      let allowed = allowedHosts.get(origin);
      if (!allowed) {
        allowed = isPublicHttpsUrl(requestUrl);
        allowedHosts.set(origin, allowed);
      }
      if (await allowed) await route.continue();
      else await route.abort();
    });
    page.on("response", (response) => {
      if (/\.m3u8(?:[?#]|$)/i.test(response.url())) hlsSeen = true;
    });
    const navigation = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000, ...(referer ? { referer } : {}) });
    if (navigation && navigation.status() >= 400) throw new Error("公开播放器不可用");
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const deadline = Date.now() + 30_000;
    let shortVideo: { url: string; referer: string; duration: number } | null = null;

    while (Date.now() < deadline && !signal?.aborted) {
      let hlsAttached = false;
      for (const frame of page.frames()) {
        let state: { failed: boolean; videos: Array<{ url: string; duration: number; width: number }> };
        try {
          state = await frame.evaluate(() => ({
            failed: location.hostname === "hhjx.hhplayer.com" && Boolean(document.querySelector("#status.error")),
            videos: Array.from(document.querySelectorAll("video")).map((video) => ({
              url: video.currentSrc || video.src,
              duration: video.duration,
              width: video.videoWidth
            }))
          }));
        } catch {
          continue;
        }
        if (state.failed) throw new Error("公开播放器播放失败，请切换线路或视频源");
        for (const video of state.videos) {
          // A requested playlist plus an attached MediaSource identifies HLS;
          // waiting for MP4 metadata cannot make this stream downloadable.
          if (hlsSeen && video.url.startsWith("blob:")) hlsAttached = true;
          if (!/^https:\/\//i.test(video.url) || !/\.mp4(?:[?#]|$)/i.test(video.url)) continue;
          const duration = Number.isFinite(video.duration) ? video.duration : 0;
          if (duration >= 180 && video.width > 0 && await isPublicHttpsUrl(video.url)) {
            return { media: { url: video.url, referer: new URL(frame.url()).origin + "/", userAgent },
              video: { duration, width: video.width } };
          }
          if (duration >= 60 && (!shortVideo || duration > shortVideo.duration)) {
            shortVideo = { url: video.url, referer: new URL(frame.url()).origin + "/", duration };
          }
        }
      }
      if (hlsAttached) throw new Error("当前线路提供 HLS，暂不能生成 MP4");
      await page.waitForTimeout(500);
    }
    if (signal?.aborted) throw new Error("下载已取消");
    if (allowShortVideo && shortVideo && await isPublicHttpsUrl(shortVideo.url)) {
      return { media: { url: shortVideo.url, referer: shortVideo.referer, userAgent },
        video: { duration: shortVideo.duration, width: 0 } };
    }
    throw new Error(hlsSeen ? "当前线路提供 HLS，暂不能生成 MP4" : "未找到可下载的正片 MP4");
  } finally {
    signal?.removeEventListener("abort", closeOnAbort);
    await context.close();
  }
}

export function resolveDownloadMedia(sourceId: string, episodeUrl: string, signal?: AbortSignal): Promise<DownloadMedia> {
  return resolveEpisodeMedia(sourceId, episodeUrl, signal);
}
