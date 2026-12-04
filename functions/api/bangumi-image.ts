const IMAGE_ORIGIN = "https://lain.bgm.tv";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

async function readImageBody(body: ReadableStream<Uint8Array>): Promise<ArrayBuffer> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error("Image is too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const image = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    image.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return image.buffer;
}

export const onRequestGet: PagesFunction = async ({ request }) => {
  const path = new URL(request.url).searchParams.get("path");
  if (!path || !path.startsWith("/")) return new Response("Invalid image path", { status: 400 });

  let imageUrl: URL;
  try {
    imageUrl = new URL(path, IMAGE_ORIGIN);
  } catch {
    return new Response("Invalid image path", { status: 400 });
  }

  if (imageUrl.origin !== IMAGE_ORIGIN ||
    (!imageUrl.pathname.startsWith("/pic/") && !imageUrl.pathname.startsWith("/r/400/pic/cover/l/"))) {
    return new Response("Invalid image path", { status: 400 });
  }

  try {
    const upstream = await fetch(imageUrl, {
      headers: {
        accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5",
        referer: "https://bgm.tv/",
        "user-agent": "dorigumi/0.1 (https://github.com/tianranxiaowang/dorigumi)"
      },
      redirect: "error",
      signal: AbortSignal.timeout(8000)
    });

    const contentType = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    if (!upstream.ok || !upstream.body || !contentType.startsWith("image/") || contentType === "image/svg+xml") {
      return new Response("Image unavailable", { status: 502 });
    }

    const image = await readImageBody(upstream.body);
    const headers = new Headers({
      "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
      "content-type": contentType,
      "x-content-type-options": "nosniff"
    });
    const etag = upstream.headers.get("etag");
    if (etag) headers.set("etag", etag);
    return new Response(image, { headers });
  } catch {
    return new Response("Image unavailable", { status: 502 });
  }
};
