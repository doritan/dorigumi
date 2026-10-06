// @vitest-environment node
import type { IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { toWebRequest } from "./node-server";
import { MAX_IMAGE_SEARCH_REQUEST_BYTES } from "../src/types/imageSearch";

describe("Node multipart upload adapter", () => {
  it("preserves JPEG bytes that are invalid UTF-8 across incoming chunks", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x80, 0x00, 0xc1, 0xfe, 0xff, 0xd9]);
    const form = new FormData();
    form.set("file", new Blob([bytes], { type: "image/jpeg" }), "screenshot.jpg");
    const encoded = new Request("http://dorigumi.test/api/image-search", { method: "POST", body: form });
    const body = Buffer.from(await encoded.arrayBuffer());
    const incoming = Object.assign(Readable.from([body.subarray(0, 33), body.subarray(33)]), {
      method: "POST", url: "/api/image-search", headers: { host: "dorigumi.test", "content-type": encoded.headers.get("content-type")! }
    }) as unknown as IncomingMessage;
    const adapted = await toWebRequest(incoming, new AbortController().signal);
    const uploaded = (await adapted.formData()).get("file") as File;
    expect(new Uint8Array(await uploaded.arrayBuffer())).toEqual(bytes);
  });

  it("rejects a chunked oversized upload while bounding retained data", async () => {
    const incoming = Object.assign(Readable.from([Buffer.alloc(MAX_IMAGE_SEARCH_REQUEST_BYTES), Buffer.from([1])]), {
      method: "POST", url: "/api/image-search", headers: { host: "dorigumi.test" }
    }) as unknown as IncomingMessage;
    await expect(toWebRequest(incoming, new AbortController().signal)).rejects.toThrow();
  });
});
