// @vitest-environment node
import { createHash } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { createServer, request, type Server, type ServerResponse } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { writeNodeResponse } from "./node-server";

class TestOutput extends EventEmitter {
  destroyed = false;
  statusCode = 0;
  headers = new Map<string, string>();
  chunks: Uint8Array[] = [];
  setHeader(key: string, value: string) { this.headers.set(key, value); }
  write = vi.fn((value: Uint8Array) => { this.chunks.push(value); return true; });
  end = vi.fn();
  destroy = vi.fn((_error?: Error) => { this.destroyed = true; this.emit("close"); });
  asResponse() { return this as unknown as ServerResponse; }
}
afterEach(() => vi.restoreAllMocks());

it("preserves byte offsets, status and response headers", async () => {
  const backing = Uint8Array.from([99, 1, 2, 3, 88]);
  const response = new Response(new ReadableStream({ start(controller) {
    controller.enqueue(backing.subarray(1, 4)); controller.close();
  } }), { status: 206, headers: { "content-range": "bytes 5-7/12", "content-length": "3", "content-type": "video/mp4" } });
  const output = new TestOutput();
  await writeNodeResponse(response, output.asResponse());
  expect(Buffer.concat(output.chunks)).toEqual(Buffer.from([1, 2, 3]));
  expect(output.statusCode).toBe(206);
  expect(output.headers.get("content-range")).toBe("bytes 5-7/12");
  expect(output.headers.get("content-length")).toBe("3");
  expect(output.headers.get("content-type")).toBe("video/mp4");
  expect(output.end).toHaveBeenCalledOnce();
  expect(response.body?.locked).toBe(false);
});

it("does not read the next chunk while the output is waiting for drain", async () => {
  let count = 0;
  const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (count === 2) controller.close();
    else controller.enqueue(Uint8Array.of(++count));
  });
  const response = new Response(new ReadableStream({ pull }, { highWaterMark: 0 }));
  const output = new TestOutput();
  output.write.mockImplementation(value => { output.chunks.push(value); return false; });
  const writing = writeNodeResponse(response, output.asResponse());
  await vi.waitFor(() => expect(output.chunks).toHaveLength(1));
  expect(pull).toHaveBeenCalledOnce();
  output.emit("drain");
  await vi.waitFor(() => expect(output.chunks).toHaveLength(2));
  expect(pull).toHaveBeenCalledTimes(2);
  output.emit("drain");
  await writing;
  expect(Buffer.concat(output.chunks)).toEqual(Buffer.from([1, 2]));
  expect(output.listenerCount("drain")).toBe(0);
  expect(output.listenerCount("close")).toBe(0);
});

it("keeps queued output intact when the producer reuses and mutates its buffer", async () => {
  const shared = new Uint8Array(4);
  let count = 0;
  const response = new Response(new ReadableStream({ pull(controller) {
    if (count === 2) { controller.close(); return; }
    shared.fill(++count);
    controller.enqueue(shared);
  } }, { highWaterMark: 0 }));
  const output = new TestOutput();
  await writeNodeResponse(response, output.asResponse());
  // ServerResponse may retain a queued chunk until a slow consumer receives it.
  expect([...output.chunks[0]]).toEqual([1, 1, 1, 1]);
  expect([...output.chunks[1]]).toEqual([2, 2, 2, 2]);
  expect(output.chunks[0].buffer).not.toBe(shared.buffer);
});

it.each(["reading", "drain"])("cancels the upstream reader on disconnect while %s", async stage => {
  const cancel = vi.fn();
  const response = new Response(new ReadableStream({
    pull(controller) { if (stage === "drain") controller.enqueue(Uint8Array.of(1)); }, cancel
  }, { highWaterMark: 0 }));
  const output = new TestOutput();
  output.write.mockReturnValue(false);
  const writing = writeNodeResponse(response, output.asResponse());
  if (stage === "drain") await vi.waitFor(() => expect(output.write).toHaveBeenCalledOnce());
  else expect(response.body?.locked).toBe(true);
  output.emit("close");
  await writing;
  expect(cancel).toHaveBeenCalledOnce();
  expect(output.end).not.toHaveBeenCalled();
  expect(output.listenerCount("drain")).toBe(0);
  expect(output.listenerCount("close")).toBe(0);
  expect(response.body?.locked).toBe(false);
});

it("cancels a response arriving after its output was already destroyed", async () => {
  const cancel = vi.fn();
  const response = new Response(new ReadableStream({ cancel }, { highWaterMark: 0 }));
  const output = new TestOutput();
  output.destroyed = true;
  await writeNodeResponse(response, output.asResponse());
  expect(cancel).toHaveBeenCalledOnce();
  expect(output.write).not.toHaveBeenCalled();
  expect(output.end).not.toHaveBeenCalled();
});

it("ends bodyless responses without creating a reader", async () => {
  const output = new TestOutput();
  await writeNodeResponse(new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } }), output.asResponse());
  expect(output.statusCode).toBe(204);
  expect(output.headers.get("cache-control")).toBe("private, no-store");
  expect(output.write).not.toHaveBeenCalled();
  expect(output.end).toHaveBeenCalledOnce();
});

it("destroys the output on a stream error and releases the reader", async () => {
  const error = new Error("upstream body failed");
  const response = new Response(new ReadableStream({ pull(controller) { controller.error(error); } }));
  const output = new TestOutput();
  await writeNodeResponse(response, output.asResponse());
  expect(output.destroy).toHaveBeenCalledWith(error);
  expect(output.end).not.toHaveBeenCalled();
  expect(response.body?.locked).toBe(false);
});

const media = Buffer.alloc(4 * 1024 * 1024);
for (let i = 0; i < media.length; i++) media[i] = i % 251;
const hash = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");

it.each(["GET", "HEAD", "Range"])("forwards %s bytes and headers over real HTTP to a slow client", async kind => {
  let backpressure = 0;
  let writing: Promise<void> | undefined;
  const start = kind === "Range" ? 123 : 0;
  const end = kind === "Range" ? 999_999 : media.length - 1;
  const expected = media.subarray(start, end + 1);
  const server: Server = createServer((_input, output) => {
    const originalWrite = output.write.bind(output);
    vi.spyOn(output, "write").mockImplementation(((chunk: Uint8Array) => {
      const writable = originalWrite(chunk);
      if (!writable) backpressure++;
      return writable;
    }) as typeof output.write);
    let offset = start;
    const body = kind === "HEAD" ? null : new ReadableStream<Uint8Array>({ pull(controller) {
      if (offset > end) { controller.close(); return; }
      const next = Math.min(offset + 256 * 1024, end + 1);
      controller.enqueue(media.subarray(offset, next)); offset = next;
    } }, { highWaterMark: 0 });
    writing = writeNodeResponse(new Response(body, { status: kind === "Range" ? 206 : 200,
      headers: { "content-type": "video/mp4", "content-length": String(expected.length), "accept-ranges": "bytes",
        "cache-control": "private, no-store", ...(kind === "Range" ? { "content-range": `bytes ${start}-${end}/${media.length}` } : {}) }
    }), output);
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a local HTTP port");
    const result = await new Promise<{ bytes: Buffer; status: number | undefined; headers: import("node:http").IncomingHttpHeaders }>((resolve, reject) => {
      const client = request({ hostname: "127.0.0.1", port: address.port, method: kind === "HEAD" ? "HEAD" : "GET",
        headers: kind === "Range" ? { range: `bytes=${start}-${end}` } : {} }, response => {
        const chunks: Buffer[] = [];
        response.pause();
        setTimeout(() => response.resume(), 20);
        response.on("data", chunk => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => resolve({ bytes: Buffer.concat(chunks), status: response.statusCode, headers: response.headers }));
      });
      client.on("error", reject); client.end();
    });
    await writing;
    expect(result.status).toBe(kind === "Range" ? 206 : 200);
    expect(result.headers["content-type"]).toBe("video/mp4");
    expect(result.headers["content-length"]).toBe(String(expected.length));
    expect(result.headers["cache-control"]).toBe("private, no-store");
    expect(result.headers["accept-ranges"]).toBe("bytes");
    if (kind === "Range") expect(result.headers["content-range"]).toBe(`bytes ${start}-${end}/${media.length}`);
    if (kind === "HEAD") { expect(result.bytes.length).toBe(0); expect(backpressure).toBe(0); }
    else { expect(hash(result.bytes)).toBe(hash(expected)); expect(backpressure).toBeGreaterThan(0); }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
