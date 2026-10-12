// Inspect public players in an isolated browser; never log signed URLs or API keys.
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const release = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
const embedded = process.argv.includes("--embedded");
await mkdir(output, { recursive: true });
const { chromium } = createRequire(`${release}/package.json`)("playwright-core");
const browser = await chromium.launch({
  executablePath: process.env.DORIGUMI_CHROMIUM_PATH || "/opt/dorigumi-chromium/chrome-headless-shell-linux64/chrome-headless-shell",
  headless: true, chromiumSandbox: true, args: ["--autoplay-policy=no-user-gesture-required"],
});
const results = [];
const origin = value => { try { return new URL(value).origin; } catch { return "empty"; } };
const samples = embedded ? ["6290-1-2", "468-2-1"].flatMap(sample => [1280, 390].map(width => ({ sample, width })))
  : ["6290-1-2", "6290-3-2", "468-1-1", "468-2-1", "859-1-1"].map(sample => ({ sample, width: 1280 }));
try {
  for (const { sample, width } of samples) {
    const started = Date.now();
    const row = { sample, width, embedded, requests: [], parses: [], consoleErrors: [] };
    const context = await browser.newContext({ acceptDownloads: false, ignoreHTTPSErrors: false, serviceWorkers: "block",
      viewport: { width, height: width === 390 ? 844 : 900 }, isMobile: width === 390, hasTouch: width === 390,
      ...(width === 390 ? { userAgent: "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" } : {}) });
    const page = await context.newPage();
    const reads = [];
    page.on("response", response => {
      const url = new URL(response.url());
      const type = response.request().resourceType();
      if (["document", "media", "fetch", "xhr"].includes(type) || response.status() >= 400) {
        row.requests.push({ origin: url.origin, type, status: response.status(), elapsedMs: Date.now() - started });
      }
      if (url.origin === "https://hhjx.hhplayer.com" && url.pathname === "/api/parse") {
        reads.push(response.json().then(data => row.parses.push({ status: response.status(), code: data.code,
          ext: typeof data.ext === "string" ? data.ext : null, mediaOrigin: origin(data.url),
          hls: typeof data.url === "string" && /\.m3u8(?:[?#]|$)/i.test(data.url) })).catch(() => {}));
      }
    });
    page.on("requestfailed", request => row.requests.push({ origin: origin(request.url()), type: request.resourceType(),
      error: request.failure()?.errorText?.match(/net::[A-Z_]+/)?.[0] || "request_failed" }));
    page.on("console", message => {
      const text = message.text();
      // Only the player's static error label, never serialized response objects.
      if (text.startsWith("[HHJX Player]")) row.consoleErrors.push(text.split(" ")[2]);
    });
    try {
      const episode = `https://dmbus.cc/p/${sample}.html`;
      let navigation = episode;
      if (embedded) {
        const response = await fetch(episode, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error("episode_unavailable");
        const html = await response.text();
        const src = html.match(/<iframe\b[^>]*src="([^"]+)"/i)?.[1]?.replaceAll("&amp;", "&");
        if (!src || origin(src) !== "https://hhjx.hhplayer.com") throw new Error("player_unavailable");
        const escaped = src.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
        // Reproduce the app's normal iframe policy without using an account or
        // writing progress: the fixture exists only in this browser context.
        navigation = "https://anime.dorigumi.com/dmbus-playback-check";
        await page.route(navigation, route => route.fulfill({ contentType: "text/html", body:
          `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><iframe style="border:0;width:100%;height:80vh" src="${escaped}" allow="autoplay; fullscreen; picture-in-picture" referrerpolicy="no-referrer" allowfullscreen></iframe>` }));
      }
      const response = await page.goto(navigation, { waitUntil: "domcontentloaded", timeout: 30_000 });
      row.navigationStatus = response?.status();
      const player = page.frames().find(frame => origin(frame.url()) === "https://hhjx.hhplayer.com") ??
        await page.waitForEvent("framenavigated", { predicate: frame => origin(frame.url()) === "https://hhjx.hhplayer.com", timeout: 15_000 });
      if (width === 390) {
        await player.locator("#player.mobile-awaiting-play .art-mask").click({ timeout: 20_000 });
      }
      await player.waitForFunction(seconds => {
        const video = document.querySelector("video");
        return document.querySelector("#status.error") || video && video.videoWidth > 0 && video.currentTime >= seconds;
      }, embedded ? 30 : 3, { timeout: embedded ? 75_000 : 45_000 });
    } catch (error) { row.waitError = error.name; }
    try {
      row.frames = [];
      for (const frame of page.frames()) {
        row.frames.push({ origin: origin(frame.url()), ...await frame.evaluate(() => ({
          failed: Boolean(document.querySelector("#status.error")),
          videos: [...document.querySelectorAll("video")].map(video => ({
            duration: Number.isFinite(video.duration) ? video.duration : null, currentTime: video.currentTime,
            width: video.videoWidth, readyState: video.readyState, errorCode: video.error?.code ?? null,
          })),
        })).catch(() => ({ unavailable: true })) });
      }
      await page.screenshot({ path: `${output}/${sample}-${width}.png`, fullPage: true });
    } finally {
      await context.close();
      await Promise.allSettled(reads);
      row.elapsedMs = Date.now() - started;
      results.push(row);
      console.log(JSON.stringify(row));
    }
  }
} finally {
  await browser.close();
  await writeFile(`${output}/results.json`, JSON.stringify({ isolated: true, results }, null, 2));
}
