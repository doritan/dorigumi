import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
if (existsSync(new URL("../.env.local", import.meta.url))) {
  loadEnvFile(fileURLToPath(new URL("../.env.local", import.meta.url)));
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
for (const key of ["PATH", "SystemRoot", "COMSPEC", "TEMP", "TMP", "HOME", "USER", "SHELL", "TMPDIR", "PNPM_HOME", "COREPACK_HOME"]) {
  if (process.env[key]) env[key] = process.env[key];
}
Object.assign(env, {
  VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anonKey,
  VITE_ASSET_VERSION: `cloud-${Date.now()}`,
});
if (process.argv.includes("--check-only")) {
  console.log("Frontend configuration and isolated build environment checks passed.");
} else {
  const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const build = spawnSync(command, ["--config.verify-deps-before-run=false", "build"], {
    cwd: root, env, stdio: "inherit", shell: process.platform === "win32",
  });
  if (build.error || build.status !== 0) throw new Error("Production build failed.");
  const assets = new URL("../dist/assets/", import.meta.url);
  const code = readdirSync(assets).filter((name) => name.endsWith(".js"))
    .map((name) => readFileSync(new URL(name, assets), "utf8")).join("\n");
  if (!code.includes(url) || !code.includes(anonKey) || (serviceKey && code.includes(serviceKey))) {
    throw new Error("Frontend environment marker checks failed.");
  }
  console.log("Production build and frontend environment marker checks passed.");
}
