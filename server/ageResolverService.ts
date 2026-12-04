import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertAgePlayerUrl, assertDownloadEpisodeUrl, closeDownloadBrowser, isPublicHttpsUrl, resolveAgePlayerMedia } from "./videoDownloadResolver";
import { readLimitedText, validResolverToken, validateAgeFeature, type AgeFeature } from "./ageResolverProtocol";
import { abortable } from "./abortable";

type Config = { token: string; resolveMedia?: (episodeUrl: string, signal: AbortSignal, iframeUrl: string) => Promise<AgeFeature>;
  publicUrl?: typeof isPublicHttpsUrl; maxConcurrent?: number };
function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
export function createAgeResolverHandler(config: Config) {
  if (!validResolverToken(config.token)) throw new Error("A strong AGE resolver service token is required");
  const expected = Buffer.from(`Bearer ${config.token}`);
  const resolver = config.resolveMedia ?? resolveAgePlayerMedia;
  const maximum = config.maxConcurrent ?? 2;
  if (!Number.isInteger(maximum) || maximum < 1 || maximum > 4) throw new Error("Invalid AGE resolver concurrency");
  let active = 0;
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === "/healthz" && request.method === "GET") return json({ ok: true });
    if (path !== "/resolve") return json({ error: "not_found" }, 404);
    const received = Buffer.from(request.headers.get("authorization") ?? "");
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return json({ error: "unauthorized" }, 401);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return json({ error: "json_required" }, 415);
    let episodeUrl: string;
    let iframeUrl: string;
    try {
      const input = JSON.parse(await readLimitedText(request, 8192));
      if (input?.sourceId !== "age" || typeof input.episodeUrl !== "string" || typeof input.iframeUrl !== "string") throw new Error();
      episodeUrl = assertDownloadEpisodeUrl("age", input.episodeUrl);
      iframeUrl = (await assertAgePlayerUrl(input.iframeUrl, config.publicUrl)).href;
    } catch (error) { return json({ error: error instanceof RangeError ? "payload_too_large" : "invalid_episode" }, error instanceof RangeError ? 413 : 400); }
    if (active >= maximum) return json({ error: "busy" }, 429);
    active++;
    let stage = "browser_resolution";
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(40_000)]);
      signal.throwIfAborted();
      const feature = await abortable(resolver(episodeUrl, signal, iframeUrl), signal);
      signal.throwIfAborted();
      stage = "media_validation";
      const validated = await abortable(validateAgeFeature(feature, config.publicUrl, new URL(iframeUrl).origin), signal);
      signal.throwIfAborted();
      return json({ version: 1, sourceId: "age", episodeUrl, ...validated });
    } catch (error) {
      const detail = error as { stage?: string };
      const allowed = ["episode_validation", "public_player_validation", "browser_discovery"];
      const failureStage = allowed.includes(detail?.stage ?? "") ? detail.stage : stage;
      return json({ error: "media_unavailable", stage: failureStage }, 502);
    }
    finally { active--; }
  };
}

function webHeaders(incoming: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) if (value) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  return headers;
}
export function startAgeResolver() {
  const handle = createAgeResolverHandler({ token: process.env.DORIGUMI_AGE_RESOLVER_TOKEN ?? "" });
  const port = Number(process.env.DORIGUMI_AGE_RESOLVER_PORT ?? 3011);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid resolver port");
  const host = process.env.DORIGUMI_AGE_RESOLVER_HOST ?? "127.0.0.1";
  const server = createServer(async (incoming, outgoing) => {
    const abort = new AbortController();
    const disconnect = () => abort.abort();
    outgoing.once("close", disconnect);
    try {
      const method = incoming.method ?? "GET";
      const request = new Request(new URL(incoming.url ?? "/", "http://127.0.0.1"), {
        method, headers: webHeaders(incoming), signal: abort.signal,
        ...(!["GET", "HEAD"].includes(method) ? { body: Readable.toWeb(incoming), duplex: "half" } : {}),
      } as RequestInit);
      const response = await handle(request);
      if (outgoing.destroyed) return;
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(await response.text());
    } catch { if (!outgoing.destroyed) outgoing.writeHead(500, { "cache-control": "no-store" }).end(); }
    finally { outgoing.off("close", disconnect); }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 32;
  server.listen(port, host, () => console.log(`AGE resolver listening on ${host}:${port}`));
  for (const event of ["SIGTERM", "SIGINT"] as const) process.once(event, () => {
    server.close(); void closeDownloadBrowser().finally(() => { server.closeAllConnections(); });
  });
  return server;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) startAgeResolver();
