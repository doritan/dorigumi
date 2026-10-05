// Read-only production diagnostics. Never emit paths, queries, response bodies or credentials.
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { lookup } from "node:dns/promises";
import https from "node:https";

const release = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
await mkdir(output, { recursive: true });
const { chromium } = createRequire(`${release}/dist-server/package.json`)("playwright-core");
const pageUrl = "https://www.agedm.io/play/20060008/1/1";
const started = Date.now();
const elapsed = () => Date.now() - started;
const origin = (url) => { try { return new URL(url).origin; } catch { return "invalid"; } };
const report = { requests: [], probes: [], snapshots: [] };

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
  probe("https://jx.wuzhoupai.com:8443/"),
]);
const browser = await chromium.launch({
  executablePath: "/opt/dorigumi-chromium/chrome-headless-shell-linux64/chrome-headless-shell",
  headless: true, chromiumSandbox: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  const context = await browser.newContext({ acceptDownloads: false, ignoreHTTPSErrors: false, serviceWorkers: "block" });
  const page = await context.newPage();
  const pending = new Map();
  page.on("request", (request) => {
    const row = { origin: origin(request.url()), type: request.resourceType(), startMs: elapsed() };
    report.requests.push(row); pending.set(request, row);
  });
  page.on("response", (response) => { const row = pending.get(response.request()); if (row) { row.status = response.status(); row.responseMs = elapsed(); } });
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
  await context.close();
} finally {
  await browser.close();
  report.probes = await probes;
  await writeFile(`${output}/results.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
