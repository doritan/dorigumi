// Research only: consume a genuine browser result via stdin, then use the existing
// media validator and Range implementation in an isolated process. No HTTP server,
// environment file, service configuration, or user progress database is accessed.
import { NativePlaybackSessions } from "../server/nativePlayback.ts";

const report = { isolated: true, productionChanged: false, checks: {} };
let stage = "input";
try {
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
    if (Buffer.byteLength(input) > 32_768) throw new Error("input_too_large");
  }
  const sample = JSON.parse(input);
  if (!/^https:\/\/www\.agedm\.io\/play\/20060008\/1\/[12]$/.test(sample.episodeUrl) ||
      typeof sample.media?.url !== "string" || typeof sample.media?.referer !== "string" ||
      typeof sample.media?.userAgent !== "string") throw new Error("invalid_sample");

  // Only this process is enabled; the running service and its config are unchanged.
  process.env.DORIGUMI_AGE_NATIVE_PLAYBACK_ENABLED = "true";
  const manager = new NativePlaybackSessions({ resolveMedia: async () => sample.media });
  stage = "existing media validation";
  const session = await manager.resolve("isolated-age-relay-check", "age", sample.episodeUrl, AbortSignal.timeout(30_000));
  report.checks.mediaValidated = true;
  const request = (method, range) => manager.stream(new Request(`http://127.0.0.1${session.videoUrl}`, {
    method, headers: range ? { range } : {}, signal: AbortSignal.timeout(15_000),
  }));

  stage = "file header Range";
  const initial = await request("GET", "bytes=0-31");
  const bytes = new Uint8Array(await initial.arrayBuffer());
  const total = Number(initial.headers.get("content-range")?.split("/")[1]);
  report.checks.initialRange = { status: initial.status, bytes: bytes.length,
    mp4: String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp", totalBytes: total };
  if (initial.status !== 206 || bytes.length !== 32 || !report.checks.initialRange.mp4 ||
      !Number.isSafeInteger(total) || total < 64) throw new Error("invalid_header_range");

  stage = "middle Range";
  const middle = Math.floor(total / 2);
  const partial = await request("GET", `bytes=${middle}-${middle + 31}`);
  const partialBytes = new Uint8Array(await partial.arrayBuffer());
  report.checks.middleRange = { status: partial.status, bytes: partialBytes.length,
    matchingRange: partial.headers.get("content-range") === `bytes ${middle}-${middle + 31}/${total}` };
  if (partial.status !== 206 || partialBytes.length !== 32 || !report.checks.middleRange.matchingRange) throw new Error("invalid_middle_range");

  stage = "HEAD";
  const head = await request("HEAD");
  report.checks.head = { status: head.status, matchingLength: Number(head.headers.get("content-length")) === total };
  if (head.status !== 200 || !report.checks.head.matchingLength) throw new Error("invalid_head");
  stage = "unsatisfiable Range";
  const outside = await request("GET", `bytes=${total}-`);
  report.checks.outside = { status: outside.status, matchingRange: outside.headers.get("content-range") === `bytes */${total}` };
  await outside.body?.cancel();
  if (outside.status !== 416 || !report.checks.outside.matchingRange) throw new Error("invalid_outside_range");
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.failedStage = stage;
  report.errorType = error.name;
}
console.log(JSON.stringify(report));
