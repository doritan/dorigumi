// Start the actual service temporarily, and expose only its loopback listener to
// the existing authorized production connection for real playback verification.
import { randomBytes, randomInt } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const token = randomBytes(32).toString("hex");
const output = resolve(".cache/age-remote-results");
await mkdir(output, { recursive: true });
const reservation = createServer();
reservation.listen(0, "127.0.0.1");
await once(reservation, "listening");
const port = reservation.address().port;
await new Promise(done => reservation.close(done));
const worker = spawn(process.execPath, [".cache/age-resolver-release/age-resolver.mjs"], {
  env: { ...process.env, DORIGUMI_AGE_RESOLVER_TOKEN: token, DORIGUMI_AGE_RESOLVER_PORT: String(port),
    DORIGUMI_AGE_RESOLVER_HOST: "127.0.0.1", DORIGUMI_CHROMIUM_PATH: "/usr/bin/google-chrome" },
  stdio: ["ignore", "pipe", "pipe"],
});
worker.stdout.resume(); worker.stderr.resume();
const connection = ["-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=yes",
  "-o", "ForwardAgent=no", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
  "-o", `UserKnownHostsFile=${process.env.DORIGUMI_SSH_KNOWN_HOSTS_FILE}`, "-i", process.env.DORIGUMI_SSH_KEY_FILE];
const root = process.env.DORIGUMI_AGE_REMOTE_CHECK_ROOT;
if (!/^\/home\/ubuntu\/dorigumi\/incoming\/age-remote-check-\d+-\d+$/.test(root ?? "")) throw new Error("Invalid check path");
const target = "ubuntu@43.160.200.196";
const execute = (program, args, input) => new Promise((done, reject) => {
  const command = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"] });
  const timer = setTimeout(() => command.kill("SIGTERM"), 10 * 60_000);
  let length = 0;
  command.stdout.on("data", chunk => {
    // The checker emits sanitized status/metadata, never full media addresses.
    length += chunk.length;
    if (length < 262_144) process.stdout.write(chunk);
  });
  command.stderr.resume();
  command.stdin.on("error", () => {});
  command.on("error", () => { clearTimeout(timer); reject(new Error("Check transport unavailable")); });
  command.on("close", code => { clearTimeout(timer); code === 0 ? done() : reject(new Error("Check transport failed")); });
  command.stdin.end(input);
});
try {
  let ready = false;
  for (let retry = 0; retry < 40; retry++) {
    try { ready = (await fetch(`http://127.0.0.1:${port}/healthz`)).ok; } catch { /* Service starts normally. */ }
    if (ready) break;
    await new Promise(done => setTimeout(done, 250));
  }
  if (!ready) throw new Error("Temporary resolver unavailable");
  const episodeUrl = "https://www.agedm.io/play/20060008/1/1";
  const discoveryUrl = new URL("https://anime.dorigumi.com/api/video-sources/resolve");
  discoveryUrl.searchParams.set("sourceId", "age"); discoveryUrl.searchParams.set("episodeUrl", episodeUrl);
  const discovery = await fetch(discoveryUrl, { signal: AbortSignal.timeout(15_000) });
  if (!discovery.ok) throw new Error("Existing public episode resolution unavailable");
  const iframeUrl = (await discovery.json()).data.iframeUrl;
  const published = new URL(iframeUrl);
  console.log(JSON.stringify({ publishedPlayer: { origin: published.origin,
    path: /^\/[a-z_/.\-]{0,40}$/.test(published.pathname) ? published.pathname : "other_public_path",
    parameterKeys: [...published.searchParams.keys()].filter(key => /^[a-z_]{1,32}$/i.test(key)) } }));
  const response = await fetch(`http://127.0.0.1:${port}/resolve`, { method: "POST", signal: AbortSignal.timeout(45_000),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ sourceId: "age", episodeUrl, iframeUrl }) });
  const preflight = await response.json();
  const status = { status: response.status, stage: preflight.stage,
    ...(response.ok ? { duration: preflight.video.duration, width: preflight.video.width } : {}) };
  console.log(JSON.stringify({ resolverPreflight: status }));
  await writeFile(`${output}/resolver-preflight.json`, JSON.stringify(status));
  if (!response.ok) throw new Error("AGE resolver preflight failed");
  const remotePort = randomInt(40000, 60000);
  await execute("ssh", [...connection, "-o", "ExitOnForwardFailure=yes", "-R", `127.0.0.1:${remotePort}:127.0.0.1:${port}`,
    target, `node ${root}-driver.mjs`], JSON.stringify({ root, endpoint: `http://127.0.0.1:${remotePort}/resolve`, token }));
  await execute("scp", [...connection, `${target}:${root}/results/results.json`, `${output}/results.json`]);
  await execute("scp", [...connection, `${target}:${root}/results/*.png`, `${output}/`]);
  const report = JSON.parse(await readFile(`${output}/results.json`, "utf8"));
  const age = report.results.find(row => row.source === "age");
  const dmbus = report.results.find(row => row.source === "dmbus");
  if (!age?.passed || !dmbus?.passed) process.exitCode = 1;
} finally {
  const ended = once(worker, "exit");
  worker.kill("SIGTERM");
  await Promise.race([ended, new Promise(done => setTimeout(done, 5000))]);
  if (worker.exitCode === null) worker.kill("SIGKILL");
}
