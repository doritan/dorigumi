// Inspect public players in an isolated browser; never log signed URLs or API keys.
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const release = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
await mkdir(output, { recursive: true });
const { chromium } = createRequire(`${release}/package.json`)("playwright-core");
const browser = await chromium.launch({
  executablePath: process.env.DORIGUMI_CHROMIUM_PATH || "/opt/dorigumi-chromium/chrome-headless-shell-linux64/chrome-headless-shell",
  headless: true, chromiumSandbox: true, args: ["--autoplay-policy=no-user-gesture-required"],
});
const results = [];
const origin = value => { try { return new URL(value).origin; } catch { return "empty"; } };
try {
  for (const sample of ["6290-1-2", "6290-3-2", "468-1-1", "468-2-1", "859-1-1"]) {
    const started = Date.now();
    const row = { sample, requests: [], parses: [], consoleErrors: [] };
    const context = await browser.newContext({ acceptDownloads: false, ignoreHTTPSErrors: false, serviceWorkers: "block" });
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
      const response = await page.goto(`https://dmbus.cc/p/${sample}.html`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      row.navigationStatus = response?.status();
      const player = page.frames().find(frame => origin(frame.url()) === "https://hhjx.hhplayer.com") ??
        await page.waitForEvent("framenavigated", { predicate: frame => origin(frame.url()) === "https://hhjx.hhplayer.com", timeout: 15_000 });
      await player.waitForFunction(() => {
        const video = document.querySelector("video");
        return document.querySelector("#status.error") || video && video.videoWidth > 0 && video.currentTime >= 3;
      }, undefined, { timeout: 45_000 });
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
      await page.screenshot({ path: `${output}/${sample}.png`, fullPage: true });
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
