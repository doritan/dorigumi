import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
if (existsSync(new URL("../.env.local", import.meta.url))) {
  loadEnvFile(fileURLToPath(new URL("../.env.local", import.meta.url)));
} else if (existsSync(new URL("../.cloud-handoff/frontend.env", import.meta.url))) {
  // This ignored file contains the public configuration obtained through the
  // connected Supabase account. Prefer persistent runtime bindings when present.
  loadEnvFile(fileURLToPath(new URL("../.cloud-handoff/frontend.env", import.meta.url)));
}
const url = process.env.VITE_SUPABASE_URL;
const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || anonKey === serviceKey || anonKey.startsWith("sb_secret_")) {
  throw new Error("Frontend Supabase configuration is missing or unsafe.");
}
if (anonKey.startsWith("eyJ")) {
  let role;
  try { role = JSON.parse(Buffer.from(anonKey.split(".")[1], "base64url").toString()).role; }
  catch { throw new Error("Frontend Supabase JWT format is invalid."); }
  if (role !== "anon") throw new Error("Frontend Supabase JWT must have the anon role.");
} else if (!anonKey.startsWith("sb_publishable_")) {
  throw new Error("Frontend Supabase key must be an anon or publishable key.");
}
if (new URL(url).protocol !== "https:") throw new Error("Supabase URL must use HTTPS.");
const env = {};
for (const key of ["PATH", "SystemRoot", "COMSPEC", "TEMP", "TMP", "HOME", "USER", "SHELL", "TMPDIR", "PNPM_HOME", "COREPACK_HOME",
  "XDG_DATA_HOME", "XDG_CACHE_HOME", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "all_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
  "npm_config_cafile", "NPM_CONFIG_CAFILE"]) {
  if (process.env[key]) env[key] = process.env[key];
}
Object.assign(env, {
  VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anonKey,
  VITE_ASSET_VERSION: `cloud-${Date.now()}`,
});
if (process.argv.includes("--check-only")) {
  console.log("Frontend configuration and isolated build environment checks passed.");
} else {
  // The cloud build preserves proxy/CA settings, validates public markers and
  // writes to ignored output instead of replacing tracked dist-server files.
  const build = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/cloud-build.mjs", import.meta.url))], {
    cwd: root, env: process.env, stdio: "inherit",
  });
  if (build.error || build.status !== 0) throw new Error("Production build failed.");
  console.log("Production build passed; release output: .cache/cloud-release.");
}
