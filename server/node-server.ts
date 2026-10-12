import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { onRequestPost as inviteCodesRoute } from "../functions/api/auth/invite-codes";
import { onRequestPost as registerRoute } from "../functions/api/auth/register";
import { onRequestPost as resetPasswordRoute } from "../functions/api/auth/reset-password";
import { onRequestGet as recommendationsRoute } from "../functions/api/recommendations";
import { onRequestGet as bangumiImageRoute } from "../functions/api/bangumi-image";
import { onRequestGet as scheduleRoute } from "../functions/api/schedule";
import { onRequestGet as searchRoute } from "../functions/api/search";
import { onRequestPost as imageSearchRoute } from "../functions/api/image-search";
import { onRequestGet as subjectRoute } from "../functions/api/subjects/[id]";
import { onRequestGet as commentsRoute } from "../functions/api/subjects/[id]/comments";
import { onRequestGet as videoSourcesRoute } from "../functions/api/video-sources";
import { onRequestGet as videoEpisodesRoute } from "../functions/api/video-sources/episodes";
import { onRequestGet as videoLinesRoute } from "../functions/api/video-sources/lines";
import { onRequestGet as videoProxyRoute } from "../functions/api/video-sources/proxy";
import { onRequestGet as videoResolveRoute } from "../functions/api/video-sources/resolve";
import { apiError } from "../functions/_lib/http";
import { MAX_IMAGE_SEARCH_REQUEST_BYTES } from "../src/types/imageSearch";
import { downloadManager } from "./downloadManager";
import { handleDownloadRoute } from "./downloadRoutes";
import { handleNativePlaybackRoute } from "./nativePlayback";
import { catalogRoute } from "./catalogCache";

type NodeEnv = {
  BANGUMI_TOKEN?: string;
  BANGUMI_FALLBACK_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

type RouteContext = {
  request: Request;
  env: NodeEnv;
  params: Record<string, string>;
};

type RouteHandler = (context: RouteContext) => Response | Promise<Response>;

const STATIC_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp"
};

const distDir = resolve(process.env.DORIGUMI_DIST_DIR ?? "dist");

function runtimeEnv(input: NodeJS.ProcessEnv = process.env): NodeEnv {
  return {
    BANGUMI_TOKEN: input.BANGUMI_TOKEN,
    BANGUMI_FALLBACK_URL: input.BANGUMI_FALLBACK_URL,
    SUPABASE_SERVICE_ROLE_KEY: input.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_URL: input.SUPABASE_URL
  };
}

function asRouteHandler(handler: unknown): RouteHandler {
  return handler as RouteHandler;
}

function routeContext(request: Request, env: NodeEnv, params: Record<string, string> = {}): RouteContext {
  return { request, env, params };
}

async function dispatchApi(request: Request, env: NodeEnv): Promise<Response> {
  const url = new URL(request.url);
  const { method } = request;
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (method === "GET" && path === "/api/catalog") {
    return catalogRoute(routeContext(request, env));
  }

  if (method === "GET" && path === "/api/recommendations") {
    return asRouteHandler(recommendationsRoute)(routeContext(request, env));
  }
  if (method === "GET" && path === "/api/bangumi-image") {
    return asRouteHandler(bangumiImageRoute)(routeContext(request, env));
  }
  if (method === "GET" && path === "/api/schedule") {
    return asRouteHandler(scheduleRoute)(routeContext(request, env));
  }
  if (method === "GET" && path === "/api/search") {
    return asRouteHandler(searchRoute)(routeContext(request, env));
  }
  if (method === "POST" && path === "/api/image-search") {
    return asRouteHandler(imageSearchRoute)(routeContext(request, env));
  }
  if (method === "POST" && path === "/api/auth/reset-password") {
    return asRouteHandler(resetPasswordRoute)(routeContext(request, env));
  }
  if (method === "POST" && path === "/api/auth/register") {
    return asRouteHandler(registerRoute)(routeContext(request, env));
  }
  if (method === "POST" && path === "/api/auth/invite-codes") {
    return asRouteHandler(inviteCodesRoute)(routeContext(request, env));
  }
  if (method === "GET" && path === "/api/video-sources") {
    return asRouteHandler(videoSourcesRoute)(routeContext(request, env));
  }
  if (method === "GET" && path === "/api/video-sources/episodes") {
    return asRouteHandler(videoEpisodesRoute)(routeContext(request, env));
  }
  if (method === "GET" && path === "/api/video-sources/lines") {
    return asRouteHandler(videoLinesRoute)(routeContext(request, env));
  }
  if (method === "GET" && path === "/api/video-sources/resolve") {
    return asRouteHandler(videoResolveRoute)(routeContext(request, env));
  }
  if (path.startsWith("/api/video-sources/native/")) {
    return handleNativePlaybackRoute(request, env);
  }
  if (method === "GET" && path === "/api/video-sources/proxy") {
    return asRouteHandler(videoProxyRoute)(routeContext(request, env));
  }
  if (path === "/api/downloads" || path.startsWith("/api/downloads/")) {
    return handleDownloadRoute(request, env);
  }

  const commentsMatch = path.match(/^\/api\/subjects\/(\d+)\/comments$/);
  if (method === "GET" && commentsMatch) {
    return asRouteHandler(commentsRoute)(routeContext(request, env, { id: commentsMatch[1] }));
  }

  const subjectMatch = path.match(/^\/api\/subjects\/(\d+)$/);
  if (method === "GET" && subjectMatch) {
    return asRouteHandler(subjectRoute)(routeContext(request, env, { id: subjectMatch[1] }));
  }

  return apiError("API route not found.", 404);
}

function safeStaticPath(pathname: string): string | null {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const requestPath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^[/\\]+/, "");
  const filePath = resolve(distDir, requestPath);
  const relativePath = relative(distDir, filePath);
  if (relativePath.startsWith("..") || relativePath.includes("..\\") || resolve(filePath) === distDir) {
    return null;
  }

  return filePath;
}

async function staticResponse(filePath: string, method: string): Promise<Response> {
  const body = method === "HEAD" ? null : await readFile(filePath);
  const headers = new Headers();
  const contentType = STATIC_TYPES[extname(filePath).toLowerCase()];
  if (contentType) headers.set("content-type", contentType);
  headers.set("cache-control", filePath.includes(`${resolve(distDir, "assets")}`) ? "public, max-age=31536000, immutable" : "no-cache");
  return new Response(body, { headers });
}

async function serveStatic(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const url = new URL(request.url);
  const filePath = safeStaticPath(url.pathname);
  if (!filePath) return new Response("Bad Request", { status: 400 });

  try {
    return await staticResponse(filePath, request.method);
  } catch {
    if (extname(filePath)) return new Response("Not Found", { status: 404 });
    return staticResponse(resolve(distDir, "index.html"), request.method);
  }
}

export async function handleRequest(request: Request, env: NodeEnv = runtimeEnv()): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) {
    return dispatchApi(request, env);
  }
  return serveStatic(request);
}

async function readNodeBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;

  const chunks: Buffer[] = [];
  const isImageSearch = request.url?.split("?")[0].replace(/\/+$/, "") === "/api/image-search";
  if (isImageSearch && Number(request.headers["content-length"]) > MAX_IMAGE_SEARCH_REQUEST_BYTES) {
    request.resume();
    throw new ImageSearchBodyTooLarge();
  }
  let size = 0;
  for await (const chunk of request) {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += bytes.length;
    if (!isImageSearch || size <= MAX_IMAGE_SEARCH_REQUEST_BYTES) chunks.push(bytes);
  }
  if (isImageSearch && size > MAX_IMAGE_SEARCH_REQUEST_BYTES) throw new ImageSearchBodyTooLarge();
  return Buffer.concat(chunks);
}

function nodeHeaders(request: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) {
      value.forEach((entry) => headers.append(key, entry));
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }
  return headers;
}

class ImageSearchBodyTooLarge extends Error {}

export async function toWebRequest(request: IncomingMessage, signal: AbortSignal): Promise<Request> {
  const host = request.headers.host ?? "127.0.0.1";
  const forwardedProto = request.headers["x-forwarded-proto"];
  const protocol = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto?.split(",")[0]?.trim() || "http";
  const url = new URL(request.url ?? "/", `${protocol}://${host}`);
  const body = await readNodeBody(request);

  return new Request(url, {
    signal,
    body: body ? new Uint8Array(body) : undefined,
    headers: nodeHeaders(request),
    method: request.method ?? "GET"
  });
}

async function writeNodeResponse(response: Response, output: ServerResponse): Promise<void> {
  if (output.destroyed) { await response.body?.cancel(); return; }
  output.statusCode = response.status;
  response.headers.forEach((value, key) => output.setHeader(key, value));

  if (!response.body) {
    output.end();
    return;
  }

  const reader = response.body.getReader();
  let closed = false;
  const onClose = () => {
    closed = true;
    void reader.cancel().catch(() => {});
  };
  output.once("close", onClose);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || closed) break;
      if (value && !output.write(Buffer.from(value))) {
        await new Promise<void>((resolve) => {
          const finish = () => {
            output.off("drain", finish);
            output.off("close", finish);
            resolve();
          };
          if (closed) { resolve(); return; }
          output.once("drain", finish);
          output.once("close", finish);
          if (closed) finish();
        });
      }
    }
    if (!closed) output.end();
  } catch (error) {
    output.destroy(error instanceof Error ? error : new Error(String(error)));
  } finally {
    output.off("close", onClose);
    reader.releaseLock();
  }
}

export function startServer() {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";

  if (process.env.DORIGUMI_DOWNLOAD_DIR) {
    void downloadManager().init().catch((error: unknown) => {
      console.error("Download cache initialization failed", error instanceof Error ? error.message : "unknown error");
    });
  }

  const server = createServer(async (request, response) => {
    const abort = new AbortController();
    const disconnect = () => abort.abort();
    response.once("close", disconnect);
    try {
      await writeNodeResponse(await handleRequest(await toWebRequest(request, abort.signal)), response);
    } catch (error) {
      if (error instanceof ImageSearchBodyTooLarge) {
        await writeNodeResponse(apiError("图片过大，请选择不超过 5 MB 的截图。", 413), response);
        return;
      }
      console.error(error);
      await writeNodeResponse(apiError("Internal server error.", 500), response);
    } finally {
      response.off("close", disconnect);
    }
  });

  server.listen(port, host, () => {
    console.log(`Dorigumi server listening on http://${host}:${port}`);
  });
}

function isMainModule() {
  if (process.env.DORIGUMI_START_SERVER === "true") return true;
  return Boolean(process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]));
}

if (isMainModule()) {
  startServer();
}
