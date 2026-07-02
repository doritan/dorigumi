import type {
  VideoEpisodeSource,
  VideoPlaybackResolution,
  VideoSourceGroup,
  VideoSourceId,
  VideoSourceResult
} from "../../src/types/video";

type FetchLike = typeof fetch;
type JsonRecord = Record<string, unknown>;
type HuaziEncryptedPayload = {
  iv: string;
  data: string;
  tag: string;
};
type HuaziApiEnvelope = {
  code?: number;
  msg?: string;
  data?: unknown;
};

type VideoSourceRule = {
  id: VideoSourceId;
  label: string;
  origin: string | (() => string);
  search: (keyword: string, fetcher: FetchLike) => Promise<VideoSourceGroup>;
  loadEpisodes: (detailUrl: string, fetcher: FetchLike) => Promise<VideoEpisodeSource[]>;
  resolve: (episodeUrl: string, fetcher: FetchLike) => Promise<VideoPlaybackResolution>;
};
type VideoProxyResolution = {
  videoUrl: string;
  headers?: Record<string, string>;
};
type VideoProxySession = {
  sourceId: VideoSourceId;
  allowedOrigins: Set<string>;
  headers?: Record<string, string>;
  expiresAt: number;
};

const REQUEST_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "zh-CN,zh;q=0.9,en;q=0.6",
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
};
const HUAZI_ORIGIN = "https://www.huazidm.com";
const HUAZI_SOURCE_LABEL = "花子动漫";
const YHDM_ORIGIN = "https://yhdm.one";
const YHDM_SOURCE_LABEL = "樱花动漫";
const SOTVLA_ORIGIN = "https://www.sotvla.cc";
const SOTVLA_PLAYER_ORIGIN = "https://ppl.sotvla6.cc";
const SOTVLA_SOURCE_LABEL = "SOTVLA";
const VIDEO_PROXY_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const videoProxySessions = new Map<string, VideoProxySession>();

function sourceIdFromUrl(url: string): string {
  return encodeURIComponent(url);
}

function group(
  sourceId: VideoSourceId,
  sourceLabel: string,
  results: VideoSourceResult[],
  message?: string,
  status?: VideoSourceGroup["status"]
): VideoSourceGroup {
  return {
    sourceId,
    sourceLabel,
    status: status ?? (results.length ? "ready" : "empty"),
    message,
    results
  };
}

function ruleOrigin(rule: VideoSourceRule): string {
  return typeof rule.origin === "function" ? rule.origin() : rule.origin;
}

async function fetchText(fetcher: FetchLike, url: string, init?: RequestInit): Promise<string> {
  const response = await fetcher(
    url,
    init ?? {
      headers: REQUEST_HEADERS,
      redirect: "follow"
    }
  );
  if (!response.ok) throw new Error(`Video source request failed: ${response.status}`);
  return response.text();
}

function absoluteUrl(base: string, href: string): string {
  const url = new URL(htmlDecode(href), base);
  if (["www.agedm.io", "enlienli.link", "www.huazidm.com", "yhdm.one", "www.sotvla.cc", "ppl.sotvla6.cc"].includes(url.hostname)) {
    url.protocol = "https:";
  }
  return url.toString();
}

function htmlDecode(value: string): string {
  return value
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function stripTags(value: string): string {
  return htmlDecode(value.replace(/<[^>]*>/g, "").replace(/\s+/g, " "));
}

function readAttribute(html: string, name: string): string | undefined {
  const pattern = new RegExp(`${name}=["']([^"']+)["']`, "i");
  return html.match(pattern)?.[1];
}

function readImageSource(img: string): string | undefined {
  return readAttribute(img, "data-original") ?? readAttribute(img, "data-src") ?? readAttribute(img, "src");
}

function titlePriority(title: string): number {
  const normalized = title.replace(/\s+/g, "");
  if (!normalized) return 0;
  if (/^(播放|详情|资源详情|在线播放)$/.test(normalized)) return 0;
  if (/^(更新至|连载|已完结|第\d+[集话]?$)/.test(normalized)) return 1;
  return 2;
}

function chooseBetterTitle(candidate: string, existing?: string): string {
  return titlePriority(candidate) > titlePriority(existing ?? "") ? candidate : existing ?? candidate;
}

function uniqueByUrl(results: VideoSourceResult[]): VideoSourceResult[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    if (seen.has(result.detailUrl)) return false;
    seen.add(result.detailUrl);
    return true;
  });
}

function uniqueEpisodesByUrl(episodes: VideoEpisodeSource[]): VideoEpisodeSource[] {
  const byUrl = new Map<string, VideoEpisodeSource>();
  episodes.forEach((episode) => {
    const existing = byUrl.get(episode.url);
    if (!existing || (!/\d/.test(existing.title) && /\d/.test(episode.title))) {
      byUrl.set(episode.url, episode);
    }
  });
  return Array.from(byUrl.values());
}

function isHlsUrl(url: string): boolean {
  return /\.m3u8(?:[?#]|$)/i.test(url);
}

function isHlsResponse(url: string, headers: Headers): boolean {
  const contentType = headers.get("content-type") ?? "";
  return isHlsUrl(url) || /mpegurl|application\/vnd\.apple\.mpegurl/i.test(contentType);
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [first, second] = parts;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first === 169 && second === 254 ||
    first === 172 && second >= 16 && second <= 31 ||
    first === 192 && second === 168
  );
}

function isUnsafeProxyHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isIpv6 = normalized.includes(":");
  return (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    isIpv6 && (
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80")
    ) ||
    isPrivateIpv4(normalized)
  );
}

function isSafeProxyResourceUrl(url: URL): boolean {
  return (url.protocol === "https:" || url.protocol === "http:") && !isUnsafeProxyHostname(url.hostname);
}

function videoProxySessionId(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") {
    return cryptoApi.randomUUID().replace(/-/g, "");
  }
  return huaziClientId();
}

function cleanupVideoProxySessions(now = Date.now()): void {
  videoProxySessions.forEach((session, sessionId) => {
    if (session.expiresAt <= now) {
      videoProxySessions.delete(sessionId);
    }
  });
}

function createVideoProxySession(sourceId: VideoSourceId, resolution: VideoProxyResolution): string {
  cleanupVideoProxySessions();
  const sessionId = videoProxySessionId();
  videoProxySessions.set(sessionId, {
    sourceId,
    allowedOrigins: new Set([new URL(resolution.videoUrl).origin]),
    headers: resolution.headers,
    expiresAt: Date.now() + VIDEO_PROXY_SESSION_TTL_MS
  });
  return sessionId;
}

function videoProxyResourceUrl(sourceId: VideoSourceId, sessionId: string, resourceUrl: string): string {
  const params = new URLSearchParams({ sourceId, sessionId, resourceUrl });
  return `/api/video-sources/proxy?${params}`;
}

function proxiedHlsResourceUrl(sourceId: VideoSourceId, sessionId: string, baseUrl: string, resourceUrl: string): string | null {
  const trimmed = htmlDecode(resourceUrl);
  if (!trimmed || /^(?:data|blob|javascript):/i.test(trimmed)) return null;
  const parsed = new URL(trimmed, baseUrl);
  if (!isSafeProxyResourceUrl(parsed)) return null;
  videoProxySessions.get(sessionId)?.allowedOrigins.add(parsed.origin);
  return videoProxyResourceUrl(sourceId, sessionId, parsed.toString());
}

function rewriteHlsAttributeUris(line: string, sourceId: VideoSourceId, sessionId: string, baseUrl: string): string {
  return line.replace(/URI=(["'])(.*?)\1/g, (match, quote: string, resourceUrl: string) => {
    const proxied = proxiedHlsResourceUrl(sourceId, sessionId, baseUrl, resourceUrl);
    return proxied ? `URI=${quote}${proxied}${quote}` : match;
  });
}

function rewriteHlsManifest(manifest: string, sourceId: VideoSourceId, sessionId: string, baseUrl: string): string {
  return manifest
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) return rewriteHlsAttributeUris(line, sourceId, sessionId, baseUrl);
      return proxiedHlsResourceUrl(sourceId, sessionId, baseUrl, trimmed) ?? line;
    })
    .join("\n");
}

function parseEpisodeSort(title: string, fallback: number): number {
  const match = title.replace(/\s+/g, "").match(/0*(\d+)/);
  if (!match) return fallback;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function readStringField(record: JsonRecord | null, ...fields: string[]): string | undefined {
  if (!record) return undefined;
  for (const field of fields) {
    const value = record[field];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function readNumberField(record: JsonRecord | null, ...fields: string[]): number | undefined {
  if (!record) return undefined;
  for (const field of fields) {
    const value = record[field];
    const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function readArrayField(record: JsonRecord | null, ...fields: string[]): unknown[] {
  if (!record) return [];
  for (const field of fields) {
    const value = record[field];
    if (Array.isArray(value)) return value;
  }
  return [];
}

function readStringMap(value: unknown): Record<string, string> | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const entries = Object.entries(record)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .filter(([, entryValue]) => entryValue.trim().length > 0);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function bytesToBase64Url(source: ArrayBuffer | Uint8Array): string {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  if (typeof btoa === "function") {
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  return Buffer.from(bytes).toString("base64url");
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4 || 4)) % 4);

  if (typeof atob === "function") {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  return new Uint8Array(Buffer.from(padded, "base64"));
}

function byteArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  return byteArrayBuffer(
    base64UrlToBytes(pem.replace("-----BEGIN PUBLIC KEY-----", "").replace("-----END PUBLIC KEY-----", "").replace(/\s+/g, ""))
  );
}

function huaziNonce(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function huaziClientId(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") {
    return cryptoApi.randomUUID().replace(/-/g, "");
  }
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function assertWebCrypto(): Crypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error("WebCrypto is required for Huazi video source requests");
  }
  return globalThis.crypto;
}

function normalizeHuaziRecordAliases(record: JsonRecord): JsonRecord {
  const mapped: JsonRecord = { ...record };
  const aliases: Array<[string, string]> = [
    ["id", "vod_id"],
    ["category_id", "type_id"],
    ["parent_category_id", "type_id_1"],
    ["name", "vod_name"],
    ["subtitle", "vod_sub"],
    ["poster", "vod_pic"],
    ["poster_thumb", "vod_pic_thumb"],
    ["poster_slide", "vod_pic_slide"],
    ["remark", "vod_remarks"],
    ["state", "vod_state"],
    ["year", "vod_year"],
    ["serial", "vod_serial"],
    ["score", "vod_score"],
    ["genre", "vod_class"],
    ["area", "vod_area"],
    ["lang", "vod_lang"],
    ["version", "vod_version"],
    ["actor", "vod_actor"],
    ["director", "vod_director"]
  ];

  aliases.forEach(([from, to]) => {
    if (from in record && !(to in mapped)) {
      mapped[to] = record[from];
    }
  });

  return mapped;
}

function normalizeHuaziData(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeHuaziData(item));
  }

  const record = asRecord(value);
  if (!record) return value;

  const normalized: JsonRecord = {};
  Object.entries(record).forEach(([key, entryValue]) => {
    normalized[key] = normalizeHuaziData(entryValue);
  });
  return normalizeHuaziRecordAliases(normalized);
}

async function fetchJson(fetcher: FetchLike, url: string, init?: RequestInit): Promise<HuaziApiEnvelope> {
  const response = await fetcher(url, init);
  if (!response.ok) throw new Error(`Video source request failed: ${response.status}`);
  return response.json() as Promise<HuaziApiEnvelope>;
}

async function fetchJsonValue(fetcher: FetchLike, url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetcher(
    url,
    init ?? {
      headers: REQUEST_HEADERS,
      redirect: "follow"
    }
  );
  if (!response.ok) throw new Error(`Video source request failed: ${response.status}`);
  return response.json() as Promise<unknown>;
}

class HuaziEncryptedClient {
  private aesKey: CryptoKey | null = null;
  private boot: JsonRecord | null = null;
  private rawAesKey: ArrayBuffer | null = null;
  private sessionId = "";
  private readonly clientId = huaziClientId();

  constructor(private readonly fetcher: FetchLike) {}

  async post(path: string, payload: JsonRecord): Promise<unknown> {
    const decrypted = await this.request(`${HUAZI_ORIGIN}${path}`, payload);
    return normalizeHuaziData(decrypted);
  }

  private async ensureSession(): Promise<void> {
    if (this.aesKey && this.rawAesKey && this.sessionId) {
      return;
    }

    const cryptoApi = assertWebCrypto();

    if (!this.boot) {
      const config = await fetchJson(this.fetcher, `${HUAZI_ORIGIN}/api/public/config`, {
        headers: {
          accept: "application/json"
        },
        redirect: "follow"
      });
      const configData = asRecord(config.data);
      if (config.code !== 1 || !configData) throw new Error(config.msg || "Huazi config request failed");
      this.boot = configData;
    }

    const publicKey = readStringField(this.boot, "public_key");
    if (!publicKey) throw new Error("Huazi public key missing");

    this.aesKey = await cryptoApi.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    this.rawAesKey = await cryptoApi.subtle.exportKey("raw", this.aesKey);
    const rsaKey = await cryptoApi.subtle.importKey(
      "spki",
      pemToArrayBuffer(publicKey),
      { name: "RSA-OAEP", hash: "SHA-1" },
      false,
      ["encrypt"]
    );
    const encryptedKey = await cryptoApi.subtle.encrypt({ name: "RSA-OAEP" }, rsaKey, this.rawAesKey);
    const handshake = await fetchJson(this.fetcher, `${HUAZI_ORIGIN}/api/public/handshake`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        client_id: this.clientId,
        encrypted_key: bytesToBase64Url(encryptedKey),
        fingerprint: REQUEST_HEADERS["user-agent"]
      }),
      redirect: "follow"
    });
    const session = asRecord(handshake.data);
    this.sessionId = readStringField(session, "session_id") ?? "";
    if (handshake.code !== 1 || !this.sessionId) throw new Error(handshake.msg || "Huazi handshake failed");
  }

  private async encryptPayload(payload: JsonRecord): Promise<HuaziEncryptedPayload> {
    await this.ensureSession();
    if (!this.aesKey) throw new Error("Huazi AES key missing");

    const cryptoApi = assertWebCrypto();
    const iv = cryptoApi.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    const encrypted = await cryptoApi.subtle.encrypt({ name: "AES-GCM", iv }, this.aesKey, encoded);
    const data = new Uint8Array(encrypted.slice(0, encrypted.byteLength - 16));
    const tag = new Uint8Array(encrypted.slice(encrypted.byteLength - 16));

    return {
      iv: bytesToBase64Url(iv),
      data: bytesToBase64Url(data),
      tag: bytesToBase64Url(tag)
    };
  }

  private async decryptPayload(payload: HuaziEncryptedPayload): Promise<unknown> {
    await this.ensureSession();
    if (!this.aesKey) throw new Error("Huazi AES key missing");

    const iv = byteArrayBuffer(base64UrlToBytes(payload.iv));
    const data = base64UrlToBytes(payload.data);
    const tag = base64UrlToBytes(payload.tag);
    const packed = new Uint8Array(data.length + tag.length);
    packed.set(data, 0);
    packed.set(tag, data.length);
    const decrypted = await assertWebCrypto().subtle.decrypt({ name: "AES-GCM", iv }, this.aesKey, packed);
    return JSON.parse(new TextDecoder().decode(decrypted)) as unknown;
  }

  private async sign(data: string, timestamp: string, nonce: string): Promise<string> {
    await this.ensureSession();
    if (!this.rawAesKey) throw new Error("Huazi AES key missing");

    const cryptoApi = assertWebCrypto();
    const hmacKey = await cryptoApi.subtle.importKey(
      "raw",
      this.rawAesKey,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signature = await cryptoApi.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(`${data}|${timestamp}|${nonce}`));
    return Array.from(new Uint8Array(signature))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }

  private async request(url: string, payload: JsonRecord): Promise<unknown> {
    await this.ensureSession();
    const encrypted = await this.encryptPayload(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = huaziNonce();
    const response = await fetchJson(this.fetcher, url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-client-id": this.clientId,
        "x-session-id": this.sessionId
      },
      body: JSON.stringify({
        client_id: this.clientId,
        session_id: this.sessionId,
        ts: timestamp,
        nonce,
        sign: await this.sign(encrypted.data, timestamp, nonce),
        payload: encrypted
      }),
      redirect: "follow"
    });

    if (response.code !== 1) throw new Error(response.msg || "Huazi request failed");
    const data = asRecord(response.data);
    const encryptedPayload = asRecord(data?.payload);
    const iv = readStringField(encryptedPayload, "iv");
    const encryptedData = readStringField(encryptedPayload, "data");
    const tag = readStringField(encryptedPayload, "tag");
    if (!iv || !encryptedData || !tag) throw new Error("Huazi encrypted response missing");
    return this.decryptPayload({ iv, data: encryptedData, tag });
  }
}

type PlayerPayload = JsonRecord & {
  url?: string;
  from?: string;
  link_next?: string;
  id?: string | number;
  nid?: string | number;
};

function parsePlayerPayload(html: string): PlayerPayload | null {
  const playerMatch = html.match(/var\s+player_aaaa=(\{[\s\S]*?\})\s*;?\s*<\/script>/);
  if (!playerMatch) return null;
  return JSON.parse(playerMatch[1]) as PlayerPayload;
}

export function parseAgeSearchResults(html: string): VideoSourceResult[] {
  const results: VideoSourceResult[] = [];
  const regex = /<h5[^>]*class="[^"]*card-title[^"]*"[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h5>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[2]);
    const detailUrl = absoluteUrl("https://www.agedm.io/", match[1]);
    if (!title) continue;
    results.push({
      id: sourceIdFromUrl(detailUrl),
      sourceId: "age",
      sourceLabel: "AGE 动漫",
      title,
      detailUrl
    });
  }

  return uniqueByUrl(results);
}

export function parseAgeEpisodes(html: string): VideoEpisodeSource[] {
  const lineNames = new Map<string, string>();
  const tabRegex = /<button[^>]+data-bs-target="#([^"]+)"[^>]*>([\s\S]*?)<\/button>/g;
  let tabMatch: RegExpExecArray | null;

  while ((tabMatch = tabRegex.exec(html))) {
    lineNames.set(tabMatch[1], stripTags(tabMatch[2]).replace(/^VIP\s*/, ""));
  }

  const episodes: VideoEpisodeSource[] = [];
  const paneRegex =
    /<div[^>]+id="([^"]*playlist-source[^"]+)"[^>]*>[\s\S]*?<ul[^>]+class="[^"]*video_detail_episode[^"]*"[^>]*>([\s\S]*?)<\/ul>/g;
  let paneMatch: RegExpExecArray | null;

  while ((paneMatch = paneRegex.exec(html))) {
    const lineName = lineNames.get(paneMatch[1]);
    const anchorRegex = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let anchorMatch: RegExpExecArray | null;
    let fallbackSort = 1;

    while ((anchorMatch = anchorRegex.exec(paneMatch[2]))) {
      const title = stripTags(anchorMatch[2]);
      if (!title) continue;
      const sort = parseEpisodeSort(title, fallbackSort);
      episodes.push({
        title,
        sort,
        url: absoluteUrl("https://www.agedm.io/", anchorMatch[1]),
        lineName
      });
      fallbackSort += 1;
    }
  }

  return uniqueEpisodesByUrl(episodes);
}

function parseAgePlayback(html: string, pageUrl: string): VideoPlaybackResolution {
  const iframe = html.match(/<iframe[^>]+id="iframeForVideo"[^>]+src="([^"]+)"/);
  if (!iframe) throw new Error("AGE playback iframe not found");
  return {
    kind: "iframe",
    pageUrl,
    iframeUrl: htmlDecode(iframe[1])
  };
}

export function parseEnlienliSearchResults(html: string): VideoSourceResult[] {
  const byUrl = new Map<string, VideoSourceResult>();
  const regex = /<a[^>]+href=["']([^"']*\/vod\/detail\/id\/\d+\.html)["'][^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const detailUrl = absoluteUrl("https://enlienli.link/", match[1]);
    const body = match[2];
    const img = body.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const title = [stripTags(body), readAttribute(img, "alt"), readAttribute(match[0], "title")]
      .filter((value): value is string => Boolean(value))
      .sort((left, right) => titlePriority(right) - titlePriority(left))[0] ?? "";
    const cover = readImageSource(img);
    const existing = byUrl.get(detailUrl);
    const nextTitle = chooseBetterTitle(title, existing?.title);

    byUrl.set(detailUrl, {
      id: sourceIdFromUrl(detailUrl),
      sourceId: "enlienli",
      sourceLabel: "Enlienli",
      title: nextTitle || "未命名资源",
      detailUrl,
      cover: cover ? absoluteUrl("https://enlienli.link/", cover) : existing?.cover
    });
  }

  return Array.from(byUrl.values()).filter((result) => titlePriority(result.title) > 0);
}

export function parseEnlienliEpisodes(html: string): VideoEpisodeSource[] {
  const episodes: VideoEpisodeSource[] = [];
  const regex = /<a[^>]+class=["'][^"']*module-play-list-link[^"']*["'][^>]+href=["']([^"']*\/vod\/play\/id\/\d+\/sid\/(\d+)\/nid\/(\d+)\.html)["'][^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[4]);
    if (!title) continue;
    const sourceOrder = Number(match[2]);
    const sort = parseEpisodeSort(title, Number(match[3]));
    episodes.push({
      title,
      sort,
      sourceOrder,
      url: absoluteUrl("https://enlienli.link/", match[1])
    });
  }

  return uniqueEpisodesByUrl(episodes);
}

export function parseEnlienliPlayback(html: string, pageUrl: string): VideoPlaybackResolution {
  const payload = parsePlayerPayload(html);
  const videoUrl = payload?.url ? htmlDecode(payload.url) : "";
  if (!videoUrl) throw new Error("Enlienli playback URL missing");

  return {
    kind: "video",
    pageUrl,
    videoUrl,
    headers: {
      referer: "https://enlienli.link/"
    }
  };
}

function huaziDetailFromPayload(payload: unknown): JsonRecord | null {
  const normalized = normalizeHuaziData(payload);
  const record = asRecord(normalized);
  return asRecord(record?.detail) ?? record;
}

function huaziVodIdFromUrl(url: string): number {
  const parsed = new URL(url);
  const match = parsed.pathname.match(/\/[vw]\/(\d+)/);
  const vodId = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(vodId)) throw new Error("Huazi video id missing");
  return vodId;
}

function huaziEpisodeUrl(vodId: number, sourceOrder: number, episodeIndex: number): string {
  return `${HUAZI_ORIGIN}/w/${vodId}#s=${sourceOrder}&ep=${episodeIndex}`;
}

function positiveInteger(value: string | null, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.floor(parsed);
}

function parseHuaziEpisodeUrl(url: string): { vodId: number; sourceOrder: number; episodeIndex: number } {
  const parsed = new URL(url);
  const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
  return {
    vodId: huaziVodIdFromUrl(url),
    sourceOrder: positiveInteger(hashParams.get("s") ?? parsed.searchParams.get("s"), 1),
    episodeIndex: positiveInteger(hashParams.get("ep") ?? parsed.searchParams.get("episode"), 1)
  };
}

export function parseHuaziSearchResults(payload: unknown): VideoSourceResult[] {
  const record = asRecord(normalizeHuaziData(payload));
  const results: VideoSourceResult[] = [];

  readArrayField(record, "list", "items").forEach((item) => {
    const itemRecord = asRecord(normalizeHuaziData(item));
    const vodId = readNumberField(itemRecord, "vod_id", "id");
    const title = readStringField(itemRecord, "vod_name", "name");
    if (!vodId || !title) return;

    const detailUrl = `${HUAZI_ORIGIN}/v/${vodId}`;
    const cover = readStringField(itemRecord, "vod_pic", "poster");
    const description = readStringField(itemRecord, "vod_remarks", "vod_state", "vod_sub", "remark", "state", "subtitle");
    results.push({
      id: sourceIdFromUrl(detailUrl),
      sourceId: "huazi",
      sourceLabel: HUAZI_SOURCE_LABEL,
      title,
      detailUrl,
      cover: cover ? absoluteUrl(`${HUAZI_ORIGIN}/`, cover) : undefined,
      description
    });
  });

  return uniqueByUrl(results).slice(0, 1);
}

export function parseHuaziEpisodes(payload: unknown): VideoEpisodeSource[] {
  const detail = huaziDetailFromPayload(payload);
  const vodId = readNumberField(detail, "vod_id", "id");
  if (!vodId) return [];

  const episodes: VideoEpisodeSource[] = [];
  const sourcePreferences = new Map<number, number>();
  readArrayField(detail, "play_sources").forEach((source, sourceIndex) => {
    const sourceRecord = asRecord(source);
    const lineName = readStringField(sourceRecord, "name", "source_name");
    const sourceOrder = sourceIndex + 1;
    sourcePreferences.set(sourceOrder, huaziSourcePreference(sourceRecord, sourceOrder));

    readArrayField(sourceRecord, "episodes").forEach((episode, episodeIndex) => {
      const episodeRecord = asRecord(episode);
      const fallback = episodeIndex + 1;
      const title = readStringField(episodeRecord, "name", "episode_name", "title") ?? `第${fallback}集`;
      episodes.push({
        title,
        sort: parseEpisodeSort(title, fallback),
        url: huaziEpisodeUrl(vodId, sourceOrder, fallback),
        lineName,
        sourceOrder
      });
    });
  });

  return uniqueEpisodesByUrl(episodes).sort((left, right) => {
    const leftPreference = sourcePreferences.get(left.sourceOrder ?? 0) ?? left.sourceOrder ?? 0;
    const rightPreference = sourcePreferences.get(right.sourceOrder ?? 0) ?? right.sourceOrder ?? 0;
    return leftPreference - rightPreference || left.sort - right.sort;
  });
}

export function parseHuaziPlayback(payload: unknown, pageUrl: string): VideoPlaybackResolution {
  const record = asRecord(normalizeHuaziData(payload));
  const playUrl = readStringField(record, "play_url", "video_url", "url");
  if (!playUrl) throw new Error("Huazi playback URL missing");

  const playbackType = (readStringField(record, "play_type", "type") ?? "").toLowerCase();
  const decodedPlayUrl = htmlDecode(playUrl);
  if (playbackType === "iframe" || playbackType === "html") {
    return {
      kind: "iframe",
      pageUrl,
      iframeUrl: decodedPlayUrl
    };
  }

  const headers = readStringMap(record?.headers);
  const referrer = readStringField(record, "referrer", "referer");
  const mergedHeaders = headers ?? (referrer ? { referer: referrer } : undefined);
  return {
    kind: "video",
    pageUrl,
    videoUrl: decodedPlayUrl,
    headers: mergedHeaders
  };
}

function huaziSourcePreference(source: JsonRecord | null, sourceOrder: number): number {
  const sourceKey = [readStringField(source, "code", "source_code"), readStringField(source, "name", "source_name")]
    .filter((value): value is string => Boolean(value))
    .join(" ")
    .toLowerCase();

  if (sourceKey.includes("ctr")) return 0;
  return sourceOrder;
}

export function parseYhdmSearchResults(html: string): VideoSourceResult[] {
  const results: VideoSourceResult[] = [];
  const itemRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/g;
  let itemMatch: RegExpExecArray | null;

  while ((itemMatch = itemRegex.exec(html))) {
    const item = itemMatch[1];
    const anchor =
      item.match(/<h6\b[\s\S]*?<a\b[^>]+href=["']([^"']*\/vod\/\d+\.html)["'][^>]*>([\s\S]*?)<\/a>/i) ??
      item.match(/<a\b[^>]+href=["']([^"']*\/vod\/\d+\.html)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;

    const detailUrl = absoluteUrl(`${YHDM_ORIGIN}/`, anchor[1]);
    const title = readAttribute(anchor[0], "title") ?? stripTags(anchor[2]);
    if (!title) continue;

    const img = item.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const cover = readImageSource(img);
    const descriptionParts = Array.from(item.matchAll(/<div\b[^>]*class=["'][^"']*\bsmall\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/g))
      .map((match) => stripTags(match[1]))
      .filter((text) => /^(别名|年份)：/.test(text));

    results.push({
      id: sourceIdFromUrl(detailUrl),
      sourceId: "yhdm",
      sourceLabel: YHDM_SOURCE_LABEL,
      title,
      detailUrl,
      cover: cover ? absoluteUrl(`${YHDM_ORIGIN}/`, cover) : undefined,
      description: descriptionParts.length ? descriptionParts.join(" · ") : undefined
    });
  }

  return uniqueByUrl(results);
}

export function parseYhdmEpisodes(html: string): VideoEpisodeSource[] {
  const episodes: VideoEpisodeSource[] = [];
  const regex = /<a\b[^>]+href=["']([^"']*\/vod-play\/\d+\/ep[^"']+\.html)["'][^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;
  let fallbackSort = 1;

  while ((match = regex.exec(html))) {
    const title = stripTags(match[2]);
    if (!title) continue;
    episodes.push({
      title,
      sort: parseEpisodeSort(title, fallbackSort),
      url: absoluteUrl(`${YHDM_ORIGIN}/`, match[1])
    });
    fallbackSort += 1;
  }

  return uniqueEpisodesByUrl(episodes);
}

export function parseYhdmPlaybackData(payload: unknown, pageUrl: string): VideoPlaybackResolution {
  const record = asRecord(payload);
  const firstPlay = asRecord(readArrayField(record, "video_plays")[0]);
  const playData = readStringField(firstPlay, "play_data");
  const decodedPlayData = playData ? htmlDecode(playData) : "";
  if (/^https?:\/\//i.test(decodedPlayData)) {
    return {
      kind: "video",
      pageUrl,
      videoUrl: decodedPlayData,
      headers: {
        referer: `${YHDM_ORIGIN}/`
      }
    };
  }

  const htmlContent = readStringField(record, "html_content");
  const iframePath = htmlContent?.match(/href=["']([^"']*\/_player_x_\/[^"']+)["']/i)?.[1];
  const iframeUrl = iframePath
    ? absoluteUrl(`${YHDM_ORIGIN}/`, iframePath)
    : playData
      ? absoluteUrl(`${YHDM_ORIGIN}/`, `/_player_x_/${playData}`)
      : "";

  if (!iframeUrl) throw new Error("YHDM playback URL missing");

  return {
    kind: "iframe",
    pageUrl,
    iframeUrl
  };
}

function yhdmPlaybackEndpoint(episodeUrl: string): string {
  const parsed = new URL(episodeUrl);
  const match = parsed.pathname.match(/\/vod-play\/(\d+)\/(ep[^/.]+)\.html/);
  if (!match) throw new Error("YHDM episode URL missing playback id");
  return `${YHDM_ORIGIN}/_get_plays/${match[1]}/${match[2]}`;
}

export async function resolveYhdmPlayback(episodeUrl: string, fetcher: FetchLike): Promise<VideoPlaybackResolution> {
  return parseYhdmPlaybackData(await fetchJsonValue(fetcher, yhdmPlaybackEndpoint(episodeUrl)), episodeUrl);
}

export function parseSotvlaSearchResults(html: string): VideoSourceResult[] {
  const results: VideoSourceResult[] = [];
  const articleRegex = /<article\b[^>]*class=["'][^"']*\bsearch-result-item\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/g;
  let articleMatch: RegExpExecArray | null;

  while ((articleMatch = articleRegex.exec(html))) {
    const item = articleMatch[1];
    const titleAnchor = item.match(/<a\b[^>]*class=["'][^"']*\bsr-title\b[^"']*["'][^>]*>[\s\S]*?<\/a>/i)?.[0];
    const detailHref = titleAnchor ? readAttribute(titleAnchor, "href") : undefined;
    const title = titleAnchor ? stripTags(titleAnchor) : "";
    if (!detailHref || !title) continue;

    const detailUrl = absoluteUrl(`${SOTVLA_ORIGIN}/`, detailHref);
    const img = item.match(/<img\b[^>]*class=["'][^"']*\bsotv-poster-img\b[^"']*["'][^>]*>/i)?.[0] ?? item.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const cover = readImageSource(img);
    const description = item.match(/<div\b[^>]*class=["'][^"']*\bsr-source-line\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];

    results.push({
      id: sourceIdFromUrl(detailUrl),
      sourceId: "sotvla",
      sourceLabel: SOTVLA_SOURCE_LABEL,
      title,
      detailUrl,
      cover: cover ? absoluteUrl(`${SOTVLA_ORIGIN}/`, cover) : undefined,
      description: description ? stripTags(description) : undefined
    });
  }

  return uniqueByUrl(results);
}

export function parseSotvlaEpisodes(html: string): VideoEpisodeSource[] {
  const lineNames = new Map<number, string>();
  const tabRegex = /<button\b[^>]*data-src=["']([^"']+)["'][^>]*>[\s\S]*?<\/button>/g;
  let tabMatch: RegExpExecArray | null;

  while ((tabMatch = tabRegex.exec(html))) {
    const sourceIndex = Number(tabMatch[1]);
    const lineName = stripTags(tabMatch[0]);
    if (Number.isFinite(sourceIndex) && lineName) {
      lineNames.set(Math.floor(sourceIndex) + 1, lineName);
    }
  }

  const episodes: VideoEpisodeSource[] = [];
  const anchorRegex = /<a\b[^>]*class=["'][^"']*\bplay-ep-pill\b[^"']*["'][^>]*>[\s\S]*?<\/a>/g;
  let anchorMatch: RegExpExecArray | null;
  let fallbackSort = 1;

  while ((anchorMatch = anchorRegex.exec(html))) {
    const anchor = anchorMatch[0];
    const href = readAttribute(anchor, "href");
    if (!href || !/\/play\.php\?/i.test(href)) continue;

    const title = stripTags(anchor);
    if (!title) continue;

    const url = absoluteUrl(`${SOTVLA_ORIGIN}/`, href);
    const parsed = new URL(url);
    const rawSourceIndex = readAttribute(anchor, "data-progress-src") ?? parsed.searchParams.get("src");
    const rawEpisodeIndex = readAttribute(anchor, "data-progress-ep") ?? parsed.searchParams.get("ep");
    const sourceIndex = Number(rawSourceIndex);
    const episodeIndex = Number(rawEpisodeIndex);
    const sourceOrder = Number.isFinite(sourceIndex) ? Math.floor(sourceIndex) + 1 : undefined;
    const sortFallback = Number.isFinite(episodeIndex) ? Math.floor(episodeIndex) + 1 : fallbackSort;

    episodes.push({
      title,
      sort: parseEpisodeSort(title, sortFallback),
      url,
      lineName: sourceOrder ? lineNames.get(sourceOrder) : undefined,
      sourceOrder
    });
    fallbackSort += 1;
  }

  return uniqueEpisodesByUrl(episodes);
}

export function parseSotvlaPlayback(html: string, pageUrl: string): VideoPlaybackResolution {
  const iframe =
    html.match(/<iframe\b[^>]*id=["']play-player-iframe["'][^>]*>/i)?.[0] ??
    html.match(/<iframe\b[^>]*>/i)?.[0];
  const iframeSrc = iframe ? readAttribute(iframe, "src") : undefined;
  if (!iframeSrc) throw new Error("SOTVLA playback iframe missing");

  return {
    kind: "iframe",
    pageUrl,
    iframeUrl: absoluteUrl(`${SOTVLA_ORIGIN}/`, iframeSrc)
  };
}

function sotvlaPlayerApiToken(html: string): string {
  const token = html.match(/\bapiToken\s*:\s*(["'])(.*?)\1/)?.[2];
  if (!token) throw new Error("SOTVLA player token missing");
  return htmlDecode(token);
}

export function parseSotvlaResolvedPlayback(payload: unknown, pageUrl: string): VideoPlaybackResolution {
  const record = asRecord(payload);
  const code = readNumberField(record, "code");
  if (code && code !== 200) {
    throw new Error(readStringField(record, "msg", "message") ?? "SOTVLA playback resolve failed");
  }

  const videoUrl = readStringField(record, "url");
  if (!videoUrl) throw new Error("SOTVLA playback URL missing");

  return {
    kind: "video",
    pageUrl,
    videoUrl: htmlDecode(videoUrl),
    headers: {
      referer: `${SOTVLA_PLAYER_ORIGIN}/`
    }
  };
}

export async function resolveSotvlaPlayback(episodeUrl: string, fetcher: FetchLike): Promise<VideoPlaybackResolution> {
  const html = await fetchText(fetcher, episodeUrl);
  const iframe = parseSotvlaPlayback(html, episodeUrl);
  if (iframe.kind !== "iframe") throw new Error("SOTVLA playback iframe missing");

  const playerHtml = await fetchText(fetcher, iframe.iframeUrl, {
    headers: {
      ...REQUEST_HEADERS,
      referer: `${SOTVLA_ORIGIN}/`
    },
    redirect: "follow"
  });
  const token = sotvlaPlayerApiToken(playerHtml);
  const payload = await fetchJsonValue(fetcher, `${SOTVLA_PLAYER_ORIGIN}/api/resolve.php?token=${encodeURIComponent(token)}`, {
    headers: {
      ...REQUEST_HEADERS,
      accept: "application/json,text/plain,*/*",
      referer: `${SOTVLA_PLAYER_ORIGIN}/`
    },
    redirect: "follow"
  });
  return parseSotvlaResolvedPlayback(payload, episodeUrl);
}

function huaziSourceCode(payload: unknown, sourceOrder: number): string {
  const detail = huaziDetailFromPayload(payload);
  const source = asRecord(readArrayField(detail, "play_sources")[sourceOrder - 1]);
  const sourceCode = readStringField(source, "code", "source_code");
  if (!sourceCode) throw new Error("Huazi source code missing");
  return sourceCode;
}

function huaziTicketRequired(payload: unknown): boolean {
  const record = asRecord(normalizeHuaziData(payload));
  const security = asRecord(record?.play_security);
  const enabled = security?.play_ticket_check_enabled;
  return enabled === true || enabled === 1 || enabled === "1" || enabled === "true";
}

async function resolveHuaziPlayback(episodeUrl: string, fetcher: FetchLike): Promise<VideoPlaybackResolution> {
  const { vodId, sourceOrder, episodeIndex } = parseHuaziEpisodeUrl(episodeUrl);
  const client = new HuaziEncryptedClient(fetcher);
  const detail = await client.post("/api/site/detail", { vod_id: vodId });
  const sourceCode = huaziSourceCode(detail, sourceOrder);
  let playTicket = "";

  if (huaziTicketRequired(detail)) {
    const ticketPayload = asRecord(
      await client.post("/api/site/play-ticket", {
        vod_id: vodId,
        source_code: sourceCode,
        episode_index: episodeIndex
      })
    );
    playTicket = readStringField(ticketPayload, "play_ticket") ?? "";
  }

  const playback = await client.post("/api/site/play-resolve", {
    vod_id: vodId,
    source_code: sourceCode,
    episode_index: episodeIndex,
    play_ticket: playTicket
  });
  return parseHuaziPlayback(playback, episodeUrl);
}

const rules: VideoSourceRule[] = [
  {
    id: "age",
    label: "AGE 动漫",
    origin: "https://www.agedm.io",
    async search(keyword, fetcher) {
      const url = `https://www.agedm.io/search?query=${encodeURIComponent(keyword.slice(0, 16))}`;
      return group("age", "AGE 动漫", parseAgeSearchResults(await fetchText(fetcher, url)));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseAgeEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return parseAgePlayback(await fetchText(fetcher, episodeUrl), episodeUrl);
    }
  },
  {
    id: "enlienli",
    label: "Enlienli",
    origin: "https://enlienli.link",
    async search(keyword, fetcher) {
      const url = `https://enlienli.link/vod/search.html?wd=${encodeURIComponent(keyword)}`;
      return group("enlienli", "Enlienli", parseEnlienliSearchResults(await fetchText(fetcher, url)));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseEnlienliEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return parseEnlienliPlayback(await fetchText(fetcher, episodeUrl), episodeUrl);
    }
  },
  {
    id: "huazi",
    label: HUAZI_SOURCE_LABEL,
    origin: HUAZI_ORIGIN,
    async search(keyword, fetcher) {
      const client = new HuaziEncryptedClient(fetcher);
      const payload = await client.post("/api/site/search", {
        keyword,
        page: 1,
        limit: 18,
        access_ticket: ""
      });
      return group("huazi", HUAZI_SOURCE_LABEL, parseHuaziSearchResults(payload));
    },
    async loadEpisodes(detailUrl, fetcher) {
      const client = new HuaziEncryptedClient(fetcher);
      return parseHuaziEpisodes(await client.post("/api/site/detail", { vod_id: huaziVodIdFromUrl(detailUrl) }));
    },
    async resolve(episodeUrl, fetcher) {
      return resolveHuaziPlayback(episodeUrl, fetcher);
    }
  },
  {
    id: "yhdm",
    label: YHDM_SOURCE_LABEL,
    origin: YHDM_ORIGIN,
    async search(keyword, fetcher) {
      const url = `${YHDM_ORIGIN}/search?q=${encodeURIComponent(keyword)}`;
      return group("yhdm", YHDM_SOURCE_LABEL, parseYhdmSearchResults(await fetchText(fetcher, url)));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseYhdmEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return resolveYhdmPlayback(episodeUrl, fetcher);
    }
  },
  {
    id: "sotvla",
    label: SOTVLA_SOURCE_LABEL,
    origin: SOTVLA_ORIGIN,
    async search(keyword, fetcher) {
      const url = `${SOTVLA_ORIGIN}/search.php?q=${encodeURIComponent(keyword)}`;
      return group("sotvla", SOTVLA_SOURCE_LABEL, parseSotvlaSearchResults(await fetchText(fetcher, url)));
    },
    async loadEpisodes(detailUrl, fetcher) {
      return parseSotvlaEpisodes(await fetchText(fetcher, detailUrl));
    },
    async resolve(episodeUrl, fetcher) {
      return resolveSotvlaPlayback(episodeUrl, fetcher);
    }
  }
];

function getRule(sourceId: string): VideoSourceRule {
  const rule = rules.find((candidate) => candidate.id === sourceId);
  if (!rule) throw new Error("Unknown video source");
  return rule;
}

function assertSourceUrl(rule: VideoSourceRule, url: string): string {
  const parsed = new URL(url);
  const origin = new URL(ruleOrigin(rule));
  if (parsed.hostname !== origin.hostname) throw new Error("Video source URL does not match source");
  return parsed.toString();
}

export async function searchVideoSources(
  keyword: string,
  fetcher: FetchLike = fetch
): Promise<VideoSourceGroup[]> {
  if (!keyword.trim()) {
    return rules.map((rule) => group(rule.id, rule.label, []));
  }

  const groups = await Promise.all(
    rules.map(async (rule) => {
      try {
        return await rule.search(keyword.trim(), fetcher);
      } catch {
        return group(rule.id, rule.label, [], "片源搜索失败，请稍后重试。", "error");
      }
    })
  );

  return groups;
}

export async function loadVideoEpisodes(
  sourceId: string,
  detailUrl: string,
  fetcher: FetchLike = fetch
): Promise<VideoEpisodeSource[]> {
  const rule = getRule(sourceId);
  return rule.loadEpisodes(assertSourceUrl(rule, detailUrl), fetcher);
}

export async function resolveVideoEpisode(
  sourceId: string,
  episodeUrl: string,
  fetcher: FetchLike = fetch
): Promise<VideoPlaybackResolution> {
  const rule = getRule(sourceId);
  return rule.resolve(assertSourceUrl(rule, episodeUrl), fetcher);
}

async function resolveVideoProxy(sourceId: string, episodeUrl: string, fetcher: FetchLike): Promise<VideoProxyResolution> {
  const rule = getRule(sourceId);
  const resolution = await rule.resolve(assertSourceUrl(rule, episodeUrl), fetcher);

  if (resolution.kind !== "video" || !resolution.videoUrl) {
    throw new Error("Video source does not support proxy playback");
  }

  return {
    videoUrl: resolution.videoUrl,
    headers: resolution.headers
  };
}

function proxyRequestHeaders(resolution: VideoProxyResolution, requestHeaders: Headers): Headers {
  const headers = new Headers({
    accept: "*/*",
    "user-agent": REQUEST_HEADERS["user-agent"]
  });

  Object.entries(resolution.headers ?? {}).forEach(([key, value]) => {
    headers.set(key, value);
  });

  const range = requestHeaders.get("range");
  if (range) headers.set("range", range);

  return headers;
}

function proxyResponseHeaders(upstreamHeaders: Headers): Headers {
  const headers = new Headers();
  [
    "accept-ranges",
    "content-length",
    "content-range",
    "content-type",
    "etag",
    "last-modified"
  ].forEach((key) => {
    const value = upstreamHeaders.get(key);
    if (value) headers.set(key, value);
  });
  headers.set("cache-control", "no-store");
  if (!headers.has("content-type")) headers.set("content-type", "application/octet-stream");
  return headers;
}

function proxyHlsResponse(body: string, upstreamHeaders: Headers): Response {
  const headers = proxyResponseHeaders(upstreamHeaders);
  headers.delete("content-length");
  headers.set("content-type", "application/vnd.apple.mpegurl; charset=utf-8");
  return new Response(body, { headers });
}

function isPotentialPngWrappedMedia(sourceId: VideoSourceId, url: URL, headers: Headers): boolean {
  const contentType = headers.get("content-type") ?? "";
  return (
    (sourceId === "sotvla" || sourceId === "enlienli") &&
    (/image\/png/i.test(contentType) || /\.png(?:[?#]|$)/i.test(url.pathname))
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  ) >>> 0;
}

function pngPayloadOffset(bytes: Uint8Array): number | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < signature.length || signature.some((byte, index) => bytes[index] !== byte)) return null;

  let offset = signature.length;
  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const typeOffset = offset + 4;
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > bytes.length) return null;

    const isIend =
      bytes[typeOffset] === 0x49 &&
      bytes[typeOffset + 1] === 0x45 &&
      bytes[typeOffset + 2] === 0x4e &&
      bytes[typeOffset + 3] === 0x44;
    if (isIend) return chunkEnd < bytes.length ? chunkEnd : null;

    offset = chunkEnd;
  }

  return null;
}

function findTsPayloadOffset(bytes: Uint8Array, offset: number): number | null {
  const limit = Math.min(bytes.length - 377, offset + 512);
  for (let index = offset; index <= limit; index += 1) {
    if (bytes[index] === 0x47 && bytes[index + 188] === 0x47 && bytes[index + 376] === 0x47) {
      return index;
    }
  }
  return null;
}

function findFmp4PayloadOffset(bytes: Uint8Array, offset: number): number | null {
  const limit = Math.min(bytes.length - 8, offset + 512);
  for (let index = offset; index <= limit; index += 1) {
    const boxSize = readUint32BE(bytes, index);
    if (
      boxSize >= 8 &&
      index + boxSize <= bytes.length &&
      bytes[index + 4] === 0x66 &&
      bytes[index + 5] === 0x74 &&
      bytes[index + 6] === 0x79 &&
      bytes[index + 7] === 0x70
    ) {
      return index;
    }
  }
  return null;
}

function unwrapPngWrappedMedia(bytes: Uint8Array): { body: Uint8Array; contentType: string } | null {
  const payloadOffset = pngPayloadOffset(bytes);
  if (payloadOffset === null) return null;

  const tsOffset = findTsPayloadOffset(bytes, payloadOffset);
  if (tsOffset !== null) {
    return { body: bytes.subarray(tsOffset), contentType: "video/mp2t" };
  }

  const fmp4Offset = findFmp4PayloadOffset(bytes, payloadOffset);
  if (fmp4Offset !== null) {
    return { body: bytes.subarray(fmp4Offset), contentType: "video/mp4" };
  }

  return null;
}

function parseByteRange(rangeHeader: string | null, totalLength: number): { start: number; end: number } | null {
  const match = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || totalLength <= 0) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  let start: number;
  let end: number;

  if (!rawStart) {
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(totalLength - suffixLength, 0);
    end = totalLength - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : totalLength - 1;
  }

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= totalLength || end < start) {
    return null;
  }

  return { start, end: Math.min(end, totalLength - 1) };
}

function arrayBufferFromBytes(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function binaryProxyResponse(body: Uint8Array, contentType: string, requestHeaders: Headers): Response {
  const headers = new Headers({
    "accept-ranges": "bytes",
    "cache-control": "no-store",
    "content-type": contentType
  });
  const range = parseByteRange(requestHeaders.get("range"), body.byteLength);

  if (range) {
    const partial = body.subarray(range.start, range.end + 1);
    headers.set("content-length", String(partial.byteLength));
    headers.set("content-range", `bytes ${range.start}-${range.end}/${body.byteLength}`);
    return new Response(arrayBufferFromBytes(partial), { status: 206, headers });
  }

  headers.set("content-length", String(body.byteLength));
  return new Response(arrayBufferFromBytes(body), { headers });
}

export async function proxyVideoEpisode(
  sourceId: string,
  episodeUrl: string,
  requestHeaders: Headers,
  fetcher: FetchLike = fetch
): Promise<Response> {
  const resolution = await resolveVideoProxy(sourceId, episodeUrl, fetcher);
  const sessionId = createVideoProxySession(getRule(sourceId).id, resolution);
  const upstream = await fetcher(resolution.videoUrl, {
    headers: proxyRequestHeaders(resolution, requestHeaders),
    redirect: "follow"
  });

  if (!upstream.ok) throw new Error(`Video proxy request failed: ${upstream.status}`);
  if (/text\/html/i.test(upstream.headers.get("content-type") ?? "")) {
    throw new Error("Video proxy resolved to an HTML page");
  }
  if (isHlsResponse(resolution.videoUrl, upstream.headers)) {
    return proxyHlsResponse(
      rewriteHlsManifest(await upstream.text(), getRule(sourceId).id, sessionId, resolution.videoUrl),
      upstream.headers
    );
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: proxyResponseHeaders(upstream.headers)
  });
}

export async function proxyVideoResource(
  sourceId: string,
  sessionId: string,
  resourceUrl: string,
  requestHeaders: Headers,
  fetcher: FetchLike = fetch
): Promise<Response> {
  const rule = getRule(sourceId);
  cleanupVideoProxySessions();

  const session = videoProxySessions.get(sessionId);
  if (!session || session.sourceId !== rule.id) throw new Error("Video proxy session is invalid");

  const parsed = new URL(resourceUrl);
  if (!isSafeProxyResourceUrl(parsed) || !session.allowedOrigins.has(parsed.origin)) {
    throw new Error("Video proxy resource is not allowed");
  }

  const resolution = { videoUrl: parsed.toString(), headers: session.headers };
  const upstream = await fetcher(resolution.videoUrl, {
    headers: proxyRequestHeaders(resolution, requestHeaders),
    redirect: "follow"
  });

  if (!upstream.ok) throw new Error(`Video proxy request failed: ${upstream.status}`);
  if (/text\/html/i.test(upstream.headers.get("content-type") ?? "")) {
    throw new Error("Video proxy resolved to an HTML page");
  }
  if (isHlsResponse(resolution.videoUrl, upstream.headers)) {
    return proxyHlsResponse(
      rewriteHlsManifest(await upstream.text(), rule.id, sessionId, resolution.videoUrl),
      upstream.headers
    );
  }

  if (isPotentialPngWrappedMedia(rule.id, parsed, upstream.headers)) {
    const body = new Uint8Array(await upstream.arrayBuffer());
    const unwrapped = unwrapPngWrappedMedia(body);
    if (unwrapped) {
      return binaryProxyResponse(unwrapped.body, unwrapped.contentType, requestHeaders);
    }

    return new Response(arrayBufferFromBytes(body), {
      status: upstream.status,
      headers: proxyResponseHeaders(upstream.headers)
    });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: proxyResponseHeaders(upstream.headers)
  });
}
