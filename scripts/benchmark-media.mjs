import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer as createHttpServer, request } from "node:http";
import { performance } from "node:perf_hooks";
import { createServer as createViteServer } from "vite";

// This measures the existing copying adapter, not a proposed zero-copy path.
const fixture = Buffer.alloc(32 * 1024 * 1024, 0x5a);
const expected = createHash("sha256").update(fixture).digest("hex");
const chunkBytes = 256 * 1024;
const vite = await createViteServer({ server: { middlewareMode: true }, logLevel: "silent" });
let http;
try {
  const { writeNodeResponse } = await vite.ssrLoadModule("/server/node-server.ts");
  let counts;
  let writing;
  http = createHttpServer((_input, output) => {
    counts = { writes: 0, backpressure: 0 };
    const original = output.write.bind(output);
    output.write = (...args) => {
      counts.writes++;
      const writable = original(...args);
      if (!writable) counts.backpressure++;
      return writable;
    };
    let offset = 0;
    const body = new ReadableStream({ pull(controller) {
      if (offset === fixture.length) { controller.close(); return; }
      controller.enqueue(fixture.subarray(offset, offset + chunkBytes));
      offset += chunkBytes;
    } }, { highWaterMark: 0 });
    writing = writeNodeResponse(new Response(body, {
      headers: { "content-type": "video/mp4", "content-length": String(fixture.length) }
    }), output);
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  const { port } = http.address();
  async function measure(pauseMs = 0) {
    const cpuStart = process.cpuUsage();
    const start = performance.now();
    const result = await new Promise((resolve, reject) => {
      const client = request({ hostname: "127.0.0.1", port }, response => {
        const hash = createHash("sha256");
        let bytes = 0;
        if (pauseMs) { response.pause(); setTimeout(() => response.resume(), pauseMs); }
        response.on("data", value => { bytes += value.length; hash.update(value); });
        response.on("error", reject);
        response.on("end", () => resolve({ bytes, hash: hash.digest("hex") }));
      });
      client.on("error", reject); client.end();
    });
    await writing;
    const elapsedMs = performance.now() - start;
    const cpu = process.cpuUsage(cpuStart);
    if (result.bytes !== fixture.length || result.hash !== expected) throw new Error("Media bytes changed");
    return { elapsedMs, cpuMs: (cpu.user + cpu.system) / 1000, bytes: result.bytes, ...counts };
  }
  await measure(); // Warm up the adapter and local HTTP connection machinery.
  const rounds = [];
  for (let i = 0; i < 5; i++) rounds.push(await measure());
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const pausedClient = await measure(50);
  console.log(JSON.stringify({ node: process.version, fixtureBytes: fixture.length, chunkBytes, rounds,
    medianElapsedMs: median(rounds.map(round => round.elapsedMs)),
    medianCpuMs: median(rounds.map(round => round.cpuMs)), pausedClient,
    scope: "Current Buffer.from adapter over local HTTP; client SHA256 and server share one process. No upstream, disk or production measurement; no zero-copy benefit claim."
  }, null, 2));
} finally {
  if (http) {
    http.closeAllConnections();
    await new Promise((resolve, reject) => http.close(error => error ? reject(error) : resolve()));
  }
  await vite.close();
}
