#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ORIGIN = "https://libvio.host";
const DEFAULT_PUBLICATION_URL = "https://libviogroup.github.io/";
const DEFAULT_SMOKE_TITLE = "杖与剑的魔剑谭 第二季";
const ENV_KEY = "LIBVIO_ORIGIN";

function xorDecode(encoded, key) {
  return encoded
    .split(",")
    .map((entry, index) => String.fromCharCode(Number.parseInt(entry, 10) ^ key.charCodeAt(index % key.length)))
    .join("");
}

function normalizeOrigin(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";

  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    url.pathname = "";
    url.search = "";
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}

export function parseLibvioPublicationUrls(html) {
  const key = html.match(/const\s+_K\s*=\s*['"]([^'"]+)['"]/)?.[1];
  const block = html.match(/const\s+_BACKUP\s*=\s*\[([\s\S]*?)\];/)?.[1];
  if (!key || !block) return [];

  const urls = [];
  const regex = /e:\s*xorDecode\(['"]([^'"]+)['"]\s*,\s*_K\)/g;
  let match;
  while ((match = regex.exec(block))) {
    const origin = normalizeOrigin(`https://${xorDecode(match[1], key)}`);
    if (origin && !urls.includes(origin)) urls.push(origin);
  }
  return urls;
}

export function upsertEnvVar(content, key, value) {
  const line = `${key}=${value}`;
  const normalized = content.endsWith("\n") || !content ? content : `${content}\n`;
  const pattern = new RegExp(`^\\s*(?:export\\s+)?${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=.*$`, "m");
  if (pattern.test(normalized)) return normalized.replace(pattern, line);
  return `${normalized}${line}\n`;
}

function readEnvValue(content, key) {
  const pattern = new RegExp(`^\\s*(?:export\\s+)?${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^\\r\\n]*)`, "m");
  const value = content.match(pattern)?.[1]?.trim();
  return value?.replace(/^['"]|['"]$/g, "");
}

async function fetchText(url, fetchImpl = fetch, timeoutMs = 10000) {
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await fetchImpl(url, {
    headers: {
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "user-agent": "Dorigumi-Libvio-Origin-Refresh/1.0"
    },
    redirect: "follow",
    signal
  });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return response.text();
}

export async function probeOrigin(origin, options = {}) {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;

  try {
    const response = await (options.fetchImpl ?? fetch)(normalized, {
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "user-agent": "Dorigumi-Libvio-Origin-Refresh/1.0"
      },
      redirect: "follow",
      signal: AbortSignal.timeout(options.timeoutMs ?? 6000)
    });
    return response.status >= 200 && response.status < 400;
  } catch {
    return false;
  }
}

export async function selectAvailableOrigin(candidates, options = {}) {
  for (const candidate of candidates) {
    if (await probeOrigin(candidate, options)) return candidate;
  }
  return null;
}

function firstMatch(value, pattern) {
  return value.match(pattern)?.[1] ?? "";
}

export async function checkLibvioCompatibility(origin, options = {}) {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (!(await probeOrigin(normalized, options))) return false;

  try {
    const smokeTitle = options.smokeTitle || process.env.LIBVIO_SMOKE_TITLE || DEFAULT_SMOKE_TITLE;
    const searchHtml = await fetchText(
      `${normalized}/search/-------------.html?wd=${encodeURIComponent(smokeTitle)}`,
      options.fetchImpl ?? fetch,
      options.timeoutMs ?? 6000
    );
    const detailPath = firstMatch(searchHtml, /href=["']([^"']*\/detail\/\d+\.html)["']/i);
    if (!detailPath) return false;

    const detailUrl = new URL(detailPath, `${normalized}/`).toString();
    const detailHtml = await fetchText(detailUrl, options.fetchImpl ?? fetch, options.timeoutMs ?? 6000);
    const episodePath = firstMatch(detailHtml, /href=["']([^"']*\/w\/\d+-\d+-\d+\.html)["']/i);
    if (!episodePath || !detailHtml.includes("stui-content__playlist")) return false;

    const episodeUrl = new URL(episodePath, `${normalized}/`).toString();
    const playbackHtml = await fetchText(episodeUrl, options.fetchImpl ?? fetch, options.timeoutMs ?? 6000);
    return playbackHtml.includes("player_aaaa");
  } catch {
    return false;
  }
}

export async function selectCompatibleOrigin(candidates, options = {}) {
  for (const candidate of candidates) {
    if (await checkLibvioCompatibility(candidate, options)) return candidate;
  }
  return null;
}

function parseArgs(argv) {
  const options = {
    envFile: process.env.DORIGUMI_ENV_FILE || ".env",
    publicationUrl: process.env.LIBVIO_PUBLICATION_URL || DEFAULT_PUBLICATION_URL,
    restartService: "",
    dryRun: false,
    timeoutMs: 6000
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--env-path") options.envFile = argv[++index];
    else if (arg === "--publication-url") options.publicationUrl = argv[++index];
    else if (arg === "--restart-service") options.restartService = argv[++index];
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--timeout-ms") options.timeoutMs = Number(argv[++index]);
  }

  return options;
}

async function readOptionalFile(path) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return "";
    throw error;
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const envFile = resolve(options.envFile);
  const envContent = await readOptionalFile(envFile);
  const currentOrigin = normalizeOrigin(process.env[ENV_KEY] || readEnvValue(envContent, ENV_KEY) || DEFAULT_ORIGIN);

  if (await probeOrigin(currentOrigin, { timeoutMs: options.timeoutMs })) {
    console.log(`Libvio origin is reachable: ${currentOrigin}`);
    return;
  }

  const publicationHtml = await fetchText(options.publicationUrl, fetch, options.timeoutMs + 4000);
  const candidates = parseLibvioPublicationUrls(publicationHtml);
  const nextOrigin = await selectCompatibleOrigin(candidates, { timeoutMs: options.timeoutMs });
  if (!nextOrigin) {
    throw new Error("No reachable Libvio origin found from publication page");
  }

  console.log(`Libvio origin changed: ${currentOrigin} -> ${nextOrigin}`);
  if (!options.dryRun) {
    await mkdir(dirname(envFile), { recursive: true });
    await writeFile(envFile, upsertEnvVar(envContent, ENV_KEY, nextOrigin), "utf8");
  }

  if (options.restartService && !options.dryRun) {
    const result = spawnSync("systemctl", ["restart", options.restartService], { stdio: "inherit" });
    if (result.status !== 0) throw new Error(`Failed to restart ${options.restartService}`);
  }
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isCli) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
