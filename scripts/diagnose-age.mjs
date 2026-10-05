// Read-only production diagnostics. Never emit paths, queries, response bodies or credentials.
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { lookup } from "node:dns/promises";
import https from "node:https";

const networkOnly = process.argv[2] === "--network-only";
const publicInputOnly = process.argv[2] === "--public-input-only";
const release = networkOnly || publicInputOnly ? null : resolve(process.argv[2]);
const output = resolve(process.argv[3]);
await mkdir(output, { recursive: true });
const pageUrl = "https://www.agedm.io/play/20060008/1/1";
const started = Date.now();
const elapsed = () => Date.now() - started;
const origin = (url) => { try { return new URL(url).origin; } catch { return "invalid"; } };
const report = { requests: [], probes: [], snapshots: [] };

function classifyInput(input) {
  function classify(value) {
    try {
      const media = new URL(value);
      return { kind: "absolute_url", directTcqqMp4: media.protocol === "https:" &&
        media.hostname.endsWith(".tc.qq.com") && !media.username && !media.password &&
        (!media.port || media.port === "443") && /\.mp4$/i.test(media.pathname) };
    } catch {
      return { kind: /^\d+$/.test(value) ? "numeric_identifier" : "opaque_reference", directTcqqMp4: false };
    }
  }
  const result = { ...classify(input), standardDecodings: [] };
  if (!input || input.length > 4096) return result;
  // Inspect standard public encodings only; no decryption or guessed parser API.
  if (input.includes("%")) {
    try {
      const value = decodeURIComponent(input);
      if (value !== input) result.standardDecodings.push({ encoding: "percent", ...classify(value) });
    } catch { /* Malformed percent encoding is not a direct address. */ }
  }
  for (const encoding of ["base64", "base64url"]) {
    const alphabet = encoding === "base64" ? /^[A-Za-z0-9+/]+={0,2}$/ : /^[A-Za-z0-9_-]+={0,2}$/;
    if (!alphabet.test(input) || input.replace(/=+$/, "").length % 4 === 1) continue;
    const bytes = Buffer.from(input, encoding);
    if (bytes.toString(encoding).replace(/=+$/, "") !== input.replace(/=+$/, "")) continue;
    try {
      const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      result.standardDecodings.push({ encoding, utf8: true, ...classify(value) });
    } catch { result.standardDecodings.push({ encoding, utf8: false, directTcqqMp4: false }); }
  }
  return result;
}

if (publicInputOnly) {
  report.samples = [];
  for (const episode of [1, 2]) {
    const row = { episode };
    report.samples.push(row);
    try {
      const api = new URL("https://anime.dorigumi.com/api/video-sources/resolve");
      api.searchParams.set("sourceId", "age");
      api.searchParams.set("episodeUrl", `https://www.agedm.io/play/20060008/1/${episode}`);
      const response = await fetch(api, { signal: AbortSignal.timeout(15_000) });
      row.status = response.status;
      if (!response.ok) continue;
      const data = (await response.json()).data;
      const player = new URL(data.iframeUrl);
      if (player.origin !== "https://jx.wuzhoupai.com:8443" || player.pathname !== "/vip/") {
        row.error = "unexpected_public_player"; continue;
      }
      row.playerOrigin = player.origin;
      row.input = classifyInput(player.searchParams.get("url") ?? "");
    } catch (error) { row.error = error.name; }
  }
  await writeFile(`${output}/public-input.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

async function probe(url) {
  const start = Date.now();
  const row = { origin: origin(url) };
  try {
    const dns = await lookup(new URL(url).hostname, { all: true });
    row.dnsMs = Date.now() - start;
    row.addressFamilies = [...new Set(dns.map(({ family }) => family))];
    await new Promise((done) => {
      const req = https.request(url, { method: "HEAD", signal: AbortSignal.timeout(15_000) }, (res) => {
        row.status = res.statusCode;
        row.totalMs = Date.now() - start;
        res.destroy(); done();
      });
      req.on("socket", (socket) => {
        socket.on("connect", () => { row.tcpMs = Date.now() - start; });
        socket.on("secureConnect", () => { row.tlsMs = Date.now() - start; });
      });
      req.on("error", (error) => { row.error = error.code || error.name; row.totalMs = Date.now() - start; done(); });
      req.end();
    });
  } catch (error) { row.error = error.code || error.name; }
  return row;
}
const probes = Promise.all([
  probe(pageUrl),
  probe("https://xcdn.khfed.com/"),
  probe("https://xcdn.khfed.com:8443/"),
  probe("https://jx.wuzhoupai.com:8443/"),
  probe("https://dmbus.cc/p/859-1-1.html"),
]);
if (networkOnly) {
  report.probes = await probes;
  await writeFile(`${output}/results.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}
const { chromium } = createRequire(`${release}/dist-server/package.json`)("playwright-core");
const browser = await chromium.launch({
  executablePath: "/opt/dorigumi-chromium/chrome-headless-shell-linux64/chrome-headless-shell",
  headless: true, chromiumSandbox: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  const context = await browser.newContext({ acceptDownloads: false, ignoreHTTPSErrors: false, serviceWorkers: "block" });
  const page = await context.newPage();
  const pending = new Map();
  let htmlPromise;
  page.on("request", (request) => {
    const row = { origin: origin(request.url()), type: request.resourceType(), startMs: elapsed() };
    report.requests.push(row); pending.set(request, row);
  });
  page.on("response", (response) => {
    const row = pending.get(response.request());
    if (row) { row.status = response.status(); row.responseMs = elapsed(); }
    if (response.url() === pageUrl && response.status() === 200) htmlPromise = response.text().catch(() => "");
  });
  page.on("requestfinished", (request) => { const row = pending.get(request); if (row) row.endMs = elapsed(); pending.delete(request); });
  page.on("requestfailed", (request) => {
    const row = pending.get(request);
    if (row) { row.error = request.failure()?.errorText?.match(/net::[A-Z_]+/)?.[0] || "request_failed"; row.endMs = elapsed(); }
    pending.delete(request);
  });
  page.on("domcontentloaded", () => { report.domContentLoadedMs = elapsed(); });
  page.on("load", () => { report.loadMs = elapsed(); });
  page.on("pageerror", () => { report.pageErrorCount = (report.pageErrorCount || 0) + 1; });
  try {
    const response = await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    report.navigation = { status: response?.status(), durationMs: elapsed() };
  } catch (error) { report.navigation = { error: error.name, durationMs: elapsed() }; }
  async function snapshot() {
    const frames = [];
    for (const frame of page.frames()) {
      const row = { origin: origin(frame.url()) };
      try {
        Object.assign(row, await frame.evaluate(() => ({
          readyState: document.readyState,
          challenge: /captcha|verify you are human|checking your browser|just a moment/i.test(document.title),
          scriptCount: document.scripts.length,
          videos: [...document.querySelectorAll("video")].map((v) => ({
            sourceOrigin: (() => { try { return new URL(v.currentSrc || v.src).origin; } catch { return "empty"; } })(),
            duration: Number.isFinite(v.duration) ? v.duration : null, width: v.videoWidth,
            readyState: v.readyState, errorCode: v.error?.code || null,
          })),
        })));
      } catch { row.error = "frame_unavailable"; }
      frames.push(row);
    }
    report.snapshots.push({ elapsedMs: elapsed(), frames, pending: [...pending.values()].map(({ origin, type, startMs, status }) => ({ origin, type, startMs, status })) });
  }
  await snapshot();
  await page.waitForTimeout(20_000);
  await snapshot();
  // Inspect only the site's own public embedded player, without loading replacements.
  const html = await htmlPromise || "";
  const iframe = html.match(/<iframe\b[^>]*\bid="iframeForVideo"[^>]*>/i)?.[0];
  const src = iframe?.match(/\bsrc="([^"]+)"/i)?.[1]?.replaceAll("&amp;", "&");
  if (src) {
    const playerUrl = new URL(src, pageUrl);
    report.embeddedPlayerOrigin = playerUrl.origin;
    // Classify the published input without emitting identifiers or signed URLs.
    const input = playerUrl.searchParams.get("url") ?? "";
    report.embeddedPlayerInput = classifyInput(input);
    if (playerUrl.protocol === "https:" && playerUrl.hostname === "jx.wuzhoupai.com" && !playerUrl.username && !playerUrl.password) {
      const player = await context.newPage();
      const start = elapsed();
      try {
        const response = await player.goto(playerUrl.href, { referer: pageUrl, waitUntil: "domcontentloaded", timeout: 15_000 });
        report.playerNavigation = { status: response?.status(), durationMs: elapsed() - start };
      } catch (error) { report.playerNavigation = { error: error.name, durationMs: elapsed() - start }; }
      await player.close();
    }
  } else report.embeddedPlayerOrigin = "not_found";
  await context.close();
} finally {
  await browser.close();
  report.probes = await probes;
  await writeFile(`${output}/results.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
