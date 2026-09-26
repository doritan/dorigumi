import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { loadEnvFile } from "node:process";

const baseEnv = Object.fromEntries(
  ["PATH", "HOME", "USER", "SHELL", "TMPDIR", "PNPM_HOME", "COREPACK_HOME"]
    .filter((name) => process.env[name])
    .map((name) => [name, process.env[name]])
);

loadEnvFile("/home/ubuntu/dorigumi/.env");
const url = process.env.VITE_SUPABASE_URL;
const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || anonKey === serviceKey) {
  throw new Error("Production frontend variables are missing or unsafe");
}

const env = {
  ...baseEnv,
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_ANON_KEY: anonKey,
  VITE_AGE_DOWNLOAD_ENABLED: "false",
  VITE_ASSET_VERSION: `downloads-${Date.now()}`
};
const build = spawnSync("corepack", ["pnpm", "build"], { env, stdio: "inherit" });
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const assets = readdirSync("dist/assets").filter((name) => name.endsWith(".js"));
if (assets.length === 0) throw new Error("Frontend asset missing");
const code = assets.map((name) => readFileSync(`dist/assets/${name}`, "utf8")).join("\n");
if (!code.includes(url) || !code.includes(anonKey) || (serviceKey && code.includes(serviceKey))) {
  throw new Error("Frontend environment marker check failed");
}
console.log("Production build and frontend environment marker checks passed.");
