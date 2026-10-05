import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const version = Number(process.versions.node.split(".")[0]);
if (version < 24) throw new Error("Use Node.js 24 or newer, matching the verified local runtime.");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
if (pkg.name !== "dorigumi") throw new Error("Unexpected repository root.");
const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const env = { ...process.env, XDG_DATA_HOME: process.env.XDG_DATA_HOME || resolve(root, ".cache/xdg-data") };
const check = spawnSync(command, ["--version"], { env, encoding: "utf8", shell: process.platform === "win32" });
if (check.status !== 0 || check.stdout.trim() !== "11.19.0") {
  throw new Error("Install pnpm 11.19.0 first (npm install --global pnpm@11.19.0).");
}
if (process.argv.includes("--check-only")) {
  console.log("Node runtime, pinned pnpm version, and repository root checks passed.");
} else {
  const install = spawnSync(command, ["install", "--frozen-lockfile", "--store-dir", resolve(root, ".cache/pnpm-store")], {
    cwd: root, env, stdio: "inherit", shell: process.platform === "win32",
  });
  if (install.error || install.status !== 0) throw new Error("Dependency installation failed.");
}
