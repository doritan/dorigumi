import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";

const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_ANON_KEY;
const secrets = ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ACCESS_TOKEN", "BANGUMI_TOKEN"]
  .map((name) => process.env[name]).filter(Boolean);
let jwtRole;
try { jwtRole = JSON.parse(Buffer.from(publicKey?.split(".")[1] ?? "", "base64url")).role; } catch {}
if (!url || !publicKey || publicKey.startsWith("sb_secret_") || jwtRole === "service_role" || secrets.includes(publicKey)) {
  throw new Error("Missing public Supabase build variables or privileged key supplied as a frontend key");
}
// Keep network/proxy trust and package-manager selectors; omit backend secrets.
const allowed = ["PATH", "HOME", "USER", "SHELL", "TMPDIR", "CI", "PNPM_HOME", "COREPACK_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy",
  "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "npm_config_cafile", "NPM_CONFIG_CAFILE"];
const env = Object.fromEntries(allowed.filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
Object.assign(env, { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: publicKey,
  VITE_AGE_DOWNLOAD_ENABLED: "false", VITE_ASSET_VERSION: `cloud-${Date.now()}` });
env.XDG_DATA_HOME ??= resolve(".cache/xdg-data");
function run(args) {
  const result = spawnSync("pnpm", args, { env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const root = resolve(".cache/cloud-release");
run(["typecheck"]);
run(["exec", "vite", "build", "--outDir", `${root}/dist`]);
run(["exec", "vite", "build", "--config", "vite.server.config.ts", "--outDir", `${root}/dist-server`]);
const check = spawnSync(process.execPath, ["scripts/build-native-check.mjs", `${root}/dist-server`], { env, stdio: "inherit" });
if (check.error) throw check.error;
if (check.status !== 0) process.exit(check.status ?? 1);
mkdirSync(`${root}/dist-server/node_modules`, { recursive: true });
cpSync(realpathSync("node_modules/playwright-core"), `${root}/dist-server/node_modules/playwright-core`, { recursive: true, dereference: true });
cpSync("package.json", `${root}/package.json`);
const js = readdirSync(`${root}/dist/assets`).filter((name) => name.endsWith(".js"))
  .map((name) => readFileSync(`${root}/dist/assets/${name}`, "utf8")).join("\n");
if (!js.includes(url) || !js.includes(publicKey) || secrets.some((secret) => js.includes(secret)) || js.includes("sb_secret_")) {
  throw new Error("Frontend credential marker validation failed");
}
console.log("Cloud release build and public credential checks passed; output: .cache/cloud-release");
