import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import tar from "tar-stream";

type Part = { data: Buffer } | { path: string; size: number };
type Entry = { path: string; name: string };

// Use tar-stream's actual encoder, including its Unicode/PAX handling. Feed
// one marker byte through its public stream API and retain only the headers.
// The real file data is supplied separately by the range reader below.
async function tarHeader(name: string, size: number, mtime: Date): Promise<Buffer> {
  const pack = tar.pack();
  const marker = Buffer.from([0]);
  const chunks: Buffer[] = [];
  let entry: ReturnType<typeof pack.entry> | undefined;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      pack.on("error", reject);
      pack.on("data", (chunk: Buffer) => {
        if (chunk === marker) resolve(Buffer.concat(chunks));
        else chunks.push(chunk);
      });
      entry = pack.entry({ name, size, mtime, type: "file", mode: 0o644, uid: 0, gid: 0 });
      entry.on("error", reject);
      entry.write(marker);
    });
  } finally {
    entry?.destroy();
    pack.destroy();
  }
}

function partSize(part: Part): number { return "data" in part ? part.data.length : part.size; }

async function* readParts(parts: Part[], start: number, end: number) {
  let offset = 0;
  for (const part of parts) {
    const size = partSize(part);
    const first = Math.max(0, start - offset);
    const last = Math.min(size - 1, end - offset);
    offset += size;
    if (first > last) continue;
    if ("data" in part) yield part.data.subarray(first, last + 1);
    else {
      const file = createReadStream(part.path, { start: first, end: last });
      try { for await (const chunk of file) yield chunk; }
      finally { file.destroy(); }
    }
    if (offset > end) break;
  }
}

function byteRange(value: string, size: number): [number, number] | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return null;
  if (first === null) return last! > 0 ? [Math.max(0, size - last!), size - 1] : null;
  if (first >= size || (last !== null && first > last)) return null;
  return [first, Math.min(last ?? size - 1, size - 1)];
}

export async function downloadFileResponse(entries: Entry[], options: {
  archive: boolean; identity: string; mtime: Date; headers: Headers;
  range?: string | null; ifRange?: string | null; head?: boolean;
  track: (stream: Readable) => Readable;
}): Promise<Response> {
  const parts: Part[] = [];
  let modifiedAt = options.mtime.getTime();
  const hash = createHash("sha256").update(`download-v1:${options.identity}`);
  for (const entry of entries) {
    const info = await stat(entry.path);
    if (!info.isFile()) throw new Error("下载文件不可用");
    modifiedAt = Math.max(modifiedAt, info.mtimeMs);
    hash.update(JSON.stringify([entry.name, info.size, info.mtimeMs]));
    if (options.archive) {
      const header = await tarHeader(entry.name, info.size, options.mtime);
      parts.push({ data: header });
      hash.update(header);
    }
    parts.push({ path: entry.path, size: info.size });
    const padding = (512 - info.size % 512) % 512;
    if (options.archive && padding) parts.push({ data: Buffer.alloc(padding) });
  }
  if (options.archive) parts.push({ data: Buffer.alloc(1024) });
  const size = parts.reduce((total, part) => total + partSize(part), 0);
  const etag = `"${hash.digest("hex")}"`;
  const modified = new Date(modifiedAt).toUTCString();
  const headers = options.headers;
  headers.set("accept-ranges", "bytes");
  headers.set("etag", etag);
  headers.set("last-modified", modified);
  let start = 0;
  let end = size - 1;
  let status = 200;
  // RFC 9110: Range is a GET modifier. HEAD always describes the full file.
  if (!options.head && options.range && (!options.ifRange || options.ifRange === etag || options.ifRange === modified)) {
    const selected = byteRange(options.range, size);
    if (!selected) {
      headers.set("content-range", `bytes */${size}`);
      headers.set("content-length", "0");
      return new Response(null, { status: 416, headers });
    }
    [start, end] = selected;
    status = 206;
    headers.set("content-range", `bytes ${start}-${end}/${size}`);
  }
  headers.set("content-length", String(end - start + 1));
  if (options.head) return new Response(null, { headers });
  const stream = options.track(Readable.from(readParts(parts, start, end)));
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers });
}
