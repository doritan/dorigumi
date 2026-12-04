import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { chromium } from "playwright-core";
import { NativePlaybackSessions } from "./nativePlayback";
import { closeDownloadBrowser } from "./videoDownloadResolver";

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(process.argv[2] || "native-playback-check");
await mkdir(output, { recursive: true });
const candidates = [process.env.DORIGUMI_CHROMIUM_PATH,
  "/opt/dorigumi-chromium/chrome-headless-shell-linux64/chrome-headless-shell", "/usr/bin/chromium"].filter(Boolean) as string[];
for (const candidate of candidates) {
  try { await access(candidate); process.env.DORIGUMI_CHROMIUM_PATH = candidate; break; } catch { /* Try an installed browser. */ }
}
// These switches affect this isolated process, never the systemd service.
process.env.DORIGUMI_AGE_NATIVE_PLAYBACK_ENABLED = "true";
process.env.DORIGUMI_DMBUS_NATIVE_PLAYBACK_ENABLED = "true";
const sessions = new NativePlaybackSessions();
const requests: Array<{ range: string | null; status: number }> = [];
const server = createServer(async (incoming, outgoing) => {
  const abort = new AbortController();
  outgoing.once("close", () => abort.abort());
  try {
    const url = new URL(incoming.url!, "http://127.0.0.1");
    if (url.pathname.startsWith("/api/video-sources/native/stream/")) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) if (value) headers.set(key, String(value));
      const response = await sessions.stream(new Request(url, { method: incoming.method, headers, signal: abort.signal }));
      requests.push({ range: headers.get("range"), status: response.status });
      if (outgoing.destroyed) { await response.body?.cancel(); return; }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) {
        const stream = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
        stream.on("error", () => outgoing.destroy());
        outgoing.once("close", () => stream.destroy());
        stream.pipe(outgoing);
      } else outgoing.end();
      return;
    }
    const path = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    if (!/^(index\.html|assets\/[A-Za-z0-9_.-]+)$/.test(path)) { outgoing.writeHead(404).end(); return; }
    const data = await readFile(resolve(root, "native-check-ui", path));
    outgoing.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html");
    outgoing.end(data);
  } catch { if (!outgoing.destroyed) outgoing.writeHead(500).end(); }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address() as { port: number };
const origin = `http://127.0.0.1:${address.port}`;
const sources = [
  { id: "dmbus", label: "动漫巴士", detail: "https://dmbus.cc/v/859.html", episodes: ["https://dmbus.cc/p/859-1-1.html", "https://dmbus.cc/p/859-1-2.html"] },
  { id: "age", label: "AGE", detail: "https://www.agedm.io/detail/20060008", episodes: ["https://www.agedm.io/play/20060008/1/1", "https://www.agedm.io/play/20060008/1/2"] }
];
const results: Array<Record<string, unknown>> = [];
const activeStage = { source: "startup", stage: "browser launch" };
async function writeReport() {
  await writeFile(resolve(output, "results.json"), JSON.stringify({ isolated: true, progressStorage: "localStorage",
    chromiumPath: process.env.DORIGUMI_CHROMIUM_PATH, results }, null, 2));
}
// A stuck browser teardown must not consume the whole deployment job or lose
// the already completed source checks. This process is an isolated verifier.
const deadline = setTimeout(() => {
  results.push({ source: activeStage.source, passed: false, failedStage: activeStage.stage, reason: "check_deadline" });
  void writeReport().finally(() => process.exit(1));
}, 8 * 60_000);
function failureReason(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/^(initial_range_status|middle_range_status|invalid_range_status|complete_status|head_status)_\d+$/.test(message)) return message;
  if (["mp4_header", "middle_range_length", "head_length"].includes(message)) return message;
  if (/timeout|timed out/i.test(message)) return "timeout";
  if (/HLS/.test(message)) return "hls_only";
  if (/未找到/.test(message)) return "no_feature_mp4";
  if (/地址不可访问/.test(message)) return "page_unreachable";
  return error instanceof Error ? error.name : "verification_failed";
}
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.DORIGUMI_CHROMIUM_PATH, headless: true, chromiumSandbox: true,
    args: ["--autoplay-policy=no-user-gesture-required"] });
  for (const source of sources) {
    activeStage.source = source.id;
    let stage = activeStage.stage = "media discovery";
    const checks: Array<Record<string, unknown>> = [];
    const firstRequest = requests.length;
    try {
      const media = [];
      for (const [index, episode] of source.episodes.entries()) {
        media.push(await sessions.resolve(`check-${source.id}`, source.id, episode));
        console.log(`Discovered native media: ${source.id} episode ${index + 1}`);
      }
      // Acquire the first episode again instead of reusing a previously signed URL.
      media[0] = await sessions.resolve(`check-${source.id}`, source.id, source.episodes[0]);
      stage = activeStage.stage = "MP4 and middle Range";
      for (const item of media) {
        const probe = await fetch(origin + item.videoUrl, { headers: { range: "bytes=0-31" }, signal: AbortSignal.timeout(20_000) });
        if (probe.status !== 206) throw new Error(`initial_range_status_${probe.status}`);
        const total = Number(probe.headers.get("content-range")?.split("/")[1]);
        const head = await probe.arrayBuffer();
        if (Buffer.from(head).subarray(4, 8).toString() !== "ftyp" || total < 64) throw new Error("mp4_header");
        const start = Math.floor(total / 2);
        const middle = await fetch(origin + item.videoUrl, { headers: { range: `bytes=${start}-${start + 31}` }, signal: AbortSignal.timeout(20_000) });
        if (middle.status !== 206) throw new Error(`middle_range_status_${middle.status}`);
        if ((await middle.arrayBuffer()).byteLength !== 32) throw new Error("middle_range_length");
        const invalid = await fetch(origin + item.videoUrl, { headers: { range: `bytes=${total}-` }, signal: AbortSignal.timeout(20_000) });
        if (invalid.status !== 416) throw new Error(`invalid_range_status_${invalid.status}`);
        await invalid.body?.cancel();
        const complete = await fetch(origin + item.videoUrl, { signal: AbortSignal.timeout(20_000) });
        if (complete.status !== 200) { await complete.body?.cancel(); throw new Error(`complete_status_${complete.status}`); }
        await complete.body?.cancel();
        const headOnly = await fetch(origin + item.videoUrl, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
        if (headOnly.status !== 200) throw new Error(`head_status_${headOnly.status}`);
        if (!headOnly.headers.get("content-length")) throw new Error("head_length");
      }
      stage = activeStage.stage = "browser playback and resume";
      for (const [index, item] of media.entries()) {
        const viewport = index === 0 ? { width: 1280, height: 900 } : { width: 390, height: 844 };
        const context = await browser.newContext({ viewport, serviceWorkers: "block" });
        const page = await context.newPage();
        try {
          const errors: string[] = [];
          page.on("pageerror", () => errors.push("page error"));
          const record = { user_id: `check-${source.id}`, subject_id: 42, episode_id: index + 1, episode_sort: index + 1,
            title: "生产媒体验收", cover: "", source_id: source.id, source_label: source.label, detail_url: source.detail,
            resource_title: "公开样本", source_episode_url: source.episodes[index], position_seconds: 7, duration_seconds: 1400,
            updated_at: new Date().toISOString() };
          await context.addInitScript(({ record, videoUrl }) => {
            localStorage.setItem("input", JSON.stringify({ record, videoUrl }));
            localStorage.setItem("progress", JSON.stringify(record));
          }, { record, videoUrl: item.videoUrl });
          stage = activeStage.stage = `${viewport.width}px initial resume`;
          await page.goto(origin);
          await page.waitForFunction(() => {
            const video = document.querySelector("video");
            return video && video.currentTime >= 7 && video.currentTime < 12 && !video.paused && video.videoWidth > 0;
          }, undefined, { timeout: 45_000 });
          const duration = await page.locator("video").evaluate(video => (video as HTMLVideoElement).duration);
          if (duration < 180) throw new Error();
          const target = Math.floor(duration / 2);
          stage = activeStage.stage = `${viewport.width}px seek and save`;
          await page.locator("video").evaluate((element, time) => {
            const video = element as HTMLVideoElement; video.pause(); video.currentTime = time;
          }, target);
          await page.waitForFunction(time => {
            const progress = JSON.parse(localStorage.getItem("progress")!);
            return Math.abs(progress.position_seconds - time) < 1;
          }, target, { timeout: 30_000 });
          await page.getByRole("button", { name: "离开播放页" }).click();
          await page.getByRole("button", { name: "继续观看" }).click();
          stage = activeStage.stage = `${viewport.width}px saved resume`;
          await page.waitForFunction(time => {
            const video = document.querySelector("video");
            return video && Math.abs(video.currentTime - time) < 1 && !video.paused;
          }, target, { timeout: 30_000 });
          const restored = await page.locator("video").evaluate(video => (video as HTMLVideoElement).currentTime);
          stage = activeStage.stage = `${viewport.width}px continuous playback`;
          // Wait for actual continuous playback, not a wall-clock sleep.
          await page.waitForFunction(time => {
            const video = document.querySelector("video");
            return video && video.currentTime >= time + 30 && !video.paused;
          }, target, { timeout: 75_000 });
          if (errors.length || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error();
          await page.screenshot({ path: resolve(output, `${source.id}-${viewport.width}.png`), fullPage: true });
          checks.push({ episode: index + 1, width: viewport.width, duration, target, restored, continuousSeconds: 30 });
        } catch (error) {
          const mediaState = await page.evaluate(() => {
            const video = document.querySelector("video");
            return video ? { currentTime: video.currentTime, duration: video.duration, paused: video.paused,
              seeking: video.seeking, readyState: video.readyState, error: video.error?.code ?? null,
              notice: document.querySelector('[role="status"]')?.textContent } : null;
          }).catch(() => null);
          checks.push({ episode: index + 1, width: viewport.width, failed: true, mediaState });
          await page.screenshot({ path: resolve(output, `${source.id}-${viewport.width}-failed.png`), fullPage: true }).catch(() => {});
          throw error;
        } finally { await context.close(); }
      }
      results.push({ source: source.id, passed: true, checks, rangeRequests: requests.slice(firstRequest) });
    } catch (error) {
      results.push({ source: source.id, passed: false, failedStage: stage, reason: failureReason(error), checks,
        rangeRequests: requests.slice(firstRequest) });
    }
    console.log(JSON.stringify(results.at(-1)));
    await writeReport();
  }
} catch (error) {
  for (const source of sources) results.push({ source: source.id, passed: false, failedStage: "sandboxed browser launch", reason: failureReason(error) });
} finally {
  await writeReport();
  await browser?.close();
  await closeDownloadBrowser().catch(() => {});
  server.closeAllConnections();
  await new Promise<void>(done => server.close(() => done()));
  clearTimeout(deadline);
  console.log("Native playback verification report saved; failed sources must remain disabled.");
}
