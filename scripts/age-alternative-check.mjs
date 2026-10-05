// Research only: standard public-page browsing, no production settings or user records.
import { mkdir, writeFile, access } from "node:fs/promises";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chromium } from "playwright-core";
import { isPublicHttpsUrl } from "../server/videoDownloadResolver.ts";

const output = resolve(process.argv[2] || ".cache/age-alternatives/results");
await mkdir(output, { recursive: true });
const report = { isolated: true, productionChanged: false, samples: [] };
const origin = value => { try { return new URL(value).origin; } catch { return "invalid"; } };
async function checkProductionRelay(sample) {
  const { DORIGUMI_SSH_KEY_FILE: identity, DORIGUMI_SSH_KNOWN_HOSTS: knownHosts, DORIGUMI_AGE_RELAY_HELPER: helper } = process.env;
  if (!identity || !knownHosts || !helper) return { skipped: "authorized_runner_identity_not_configured" };
  if (!/^\/home\/ubuntu\/dorigumi\/incoming\/age-alternative-relay-\d+-\d+\.mjs$/.test(helper)) {
    return { passed: false, failedStage: "diagnostic_path_validation" };
  }
  try {
    const command = promisify(execFile)("ssh", ["-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
      "-o", "StrictHostKeyChecking=yes", "-o", "ForwardAgent=no", "-o", "ConnectTimeout=15",
      "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
      "-o", `UserKnownHostsFile=${knownHosts}`, "-i", identity, "ubuntu@43.160.200.196", `node ${helper}`],
    { timeout: 60_000, maxBuffer: 65_536 });
    command.child.stdin.on("error", () => {});
    // Signed media addresses exist only in memory and encrypted SSH stdin.
    command.child.stdin.end(JSON.stringify(sample));
    const { stdout } = await command;
    return JSON.parse(stdout);
  } catch (error) { return { passed: false, failedStage: "authorized_production_probe", errorType: error.name }; }
}
let browser;
try {
  let executablePath;
  for (const path of ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"]) {
    try { await access(path); executablePath = path; break; } catch { /* An installed sandboxed browser is required. */ }
  }
  if (!executablePath) throw Object.assign(new Error(), { code: "browser_not_installed" });
  browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true,
    args: ["--autoplay-policy=no-user-gesture-required"] });
  report.browser = executablePath;
  for (const episode of [1, 2]) {
    const episodeUrl = `https://www.agedm.io/play/20060008/1/${episode}`;
    const row = { episode, pageErrors: 0, responses: [], failedRequests: [], messages: [], videos: [] };
    report.samples.push(row);
    let context;
    let stage = "public iframe discovery";
    try {
      const api = new URL("https://anime.dorigumi.com/api/video-sources/resolve");
      api.searchParams.set("sourceId", "age"); api.searchParams.set("episodeUrl", episodeUrl);
      const response = await fetch(api, { signal: AbortSignal.timeout(15_000) });
      row.discoveryStatus = response.status;
      if (!response.ok) throw Object.assign(new Error(), { code: "public_iframe_unavailable" });
      const data = (await response.json()).data;
      const player = new URL(data?.iframeUrl);
      if (player.origin !== "https://jx.wuzhoupai.com:8443" || !await isPublicHttpsUrl(player.href)) {
        throw Object.assign(new Error(), { code: "unexpected_public_player" });
      }
      row.playerOrigin = player.origin;
      row.parameterKeys = [...player.searchParams.keys()];
      context = await browser.newContext({ acceptDownloads: false, ignoreHTTPSErrors: false, serviceWorkers: "block" });
      const allowed = new Map();
      await context.route("**/*", async route => {
        const url = route.request().url();
        if (url.startsWith("data:") || url.startsWith("blob:")) { await route.continue(); return; }
        const key = origin(url);
        if (!allowed.has(key)) allowed.set(key, isPublicHttpsUrl(url));
        if (await allowed.get(key)) await route.continue(); else await route.abort();
      });
      await context.addInitScript(() => {
        window.__ageMessages = [];
        window.addEventListener("message", event => {
          if (event.origin !== "https://jx.wuzhoupai.com:8443" || window.__ageMessages.length >= 30) return;
          const data = event.data;
          const keys = data && typeof data === "object" ? Object.keys(data).filter(key => /^[a-z_][a-z0-9_]{0,40}$/i.test(key)) : [];
          const times = {};
          for (const key of ["currentTime", "time", "position", "duration"]) {
            if (typeof data?.[key] === "number" && Number.isFinite(data[key])) times[key] = data[key];
          }
          window.__ageMessages.push({ origin: event.origin, dataType: typeof data, keys, times });
        });
      });
      const page = await context.newPage();
      page.on("pageerror", () => { row.pageErrors++; });
      page.on("requestfailed", request => {
        if (row.failedRequests.length < 100) row.failedRequests.push({ origin: origin(request.url()), type: request.resourceType(),
          error: request.failure()?.errorText?.match(/net::[A-Z_]+/)?.[0] || "request_failed" });
      });
      page.on("response", response => {
        const type = response.request().resourceType();
        if (["document", "script", "stylesheet"].includes(type) && row.responses.length < 100) {
          row.responses.push({ origin: origin(response.url()), type, status: response.status() });
        }
      });
      stage = "strict TLS public player navigation";
      try {
        const navigation = await page.goto(player.href, { referer: episodeUrl, waitUntil: "domcontentloaded", timeout: 25_000 });
        row.navigationStatus = navigation?.status();
      } catch (error) { row.navigationError = error.name; }
      row.challenge = await page.evaluate(() => /captcha|verify you are human|checking your browser|just a moment/i.test(document.title)).catch(() => false);
      if (row.challenge || (row.navigationStatus && row.navigationStatus >= 400)) {
        row.failedStage = stage; row.reason = row.challenge ? "access_challenge" : "public_player_denied";
        continue;
      }
      stage = "feature video discovery";
      const deadline = Date.now() + 25_000;
      let found;
      while (Date.now() < deadline && !found) {
        for (const frame of page.frames()) {
          const videos = await frame.evaluate(() => [...document.querySelectorAll("video")].map((v, index) => ({
            index, source: v.currentSrc || v.src, duration: v.duration, width: v.videoWidth, currentTime: v.currentTime,
          }))).catch(() => []);
          row.videos = videos.map(({ source, ...video }) => ({ ...video, sourceOrigin: origin(source), mp4: /\.mp4(?:[?#]|$)/i.test(source) }));
          for (const video of videos) if (Number.isFinite(video.duration) && video.duration >= 180 && video.width > 0 && /^https:\/\//.test(video.source) && await isPublicHttpsUrl(video.source)) {
            found = { frame, video }; break;
          }
          if (found) break;
        }
        if (!found) await page.waitForTimeout(500);
      }
      if (!found) throw Object.assign(new Error(), { code: "feature_video_not_found" });
      row.media = { duration: found.video.duration, width: found.video.width, sourceOrigin: origin(found.video.source),
        mp4: /\.mp4(?:[?#]|$)/i.test(found.video.source), tcqq: new URL(found.video.source).hostname.endsWith(".tc.qq.com") };
      row.publicScriptSignals = await found.frame.evaluate(() => {
        const text = [...document.scripts].filter(script => !script.src).map(script => script.textContent).join("\n");
        return { inlinePostMessage: /postMessage\s*\(/.test(text), inlineMessageListener: /addEventListener\s*\(\s*["']message/.test(text),
          externalScriptOrigins: [...document.scripts].filter(script => script.src).map(script => new URL(script.src).origin) };
      });
      stage = "client DOM seek";
      const target = Math.floor(found.video.duration / 2);
      await found.frame.evaluate(({ index, target }) => {
        const video = document.querySelectorAll("video")[index];
        window.__ageSeeked = false;
        video.addEventListener("seeked", () => { window.__ageSeeked = true; }, { once: true });
        video.pause(); video.currentTime = target;
      }, { index: found.video.index, target });
      await found.frame.waitForFunction(({ index, target }) => {
        const video = document.querySelectorAll("video")[index];
        return window.__ageSeeked && !video.seeking && Math.abs(video.currentTime - target) < 1;
      }, { index: found.video.index, target }, { timeout: 20_000 });
      const restored = await found.frame.evaluate(index => document.querySelectorAll("video")[index].currentTime, found.video.index);
      row.seek = { target, restored, seeked: true };
      stage = "client continuous playback";
      await found.frame.evaluate(index => document.querySelectorAll("video")[index].play(), found.video.index);
      await found.frame.waitForFunction(({ index, target }) => {
        const video = document.querySelectorAll("video")[index];
        return !video.paused && video.currentTime >= target + 3;
      }, { index: found.video.index, target }, { timeout: 30_000 });
      row.continuousSeconds = 3;
      row.messages = await page.evaluate(() => window.__ageMessages);
      row.passed = true;
      stage = "cross-network production Range proxy";
      row.productionRelay = await checkProductionRelay({ episodeUrl, media: {
        url: found.video.source, referer: `${new URL(found.frame.url()).origin}/`,
        userAgent: await page.evaluate(() => navigator.userAgent),
      } });
    } catch (error) { row.failedStage = stage; row.reason = error.code || error.name; }
    finally { await context?.close(); }
  }
} catch (error) { report.launchError = error.code || error.name; }
finally {
  await browser?.close();
  await writeFile(resolve(output, "results.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
