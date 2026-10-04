import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const env = {
  ...process.env,
  UV_TOOL_DIR: resolve(root, ".cache/uv-tools"),
  UV_TOOL_BIN_DIR: resolve(root, ".cloud-handoff/bin"),
  UV_CACHE_DIR: resolve(root, ".cache/uv"),
};
const run = (args) => {
  const result = spawnSync("uv", args, { cwd: root, env, stdio: "inherit" });
  if (result.error || result.status !== 0) throw new Error("Tool initialization failed.");
};
if (process.argv.includes("--check-only")) {
  run(["--version"]);
} else {
  run([
    "tool", "install", "--system-certs", "--python", "python3",
    "--no-python-downloads", "--with-requirements",
    resolve(root, ".migration/agent-reach-requirements.txt"),
    "git+https://github.com/Panniantong/Agent-Reach.git@f65526cbaaad3879473acc1ba6dbefd195caf2be",
  ]);
  const shims = resolve(root, ".cloud-handoff/shims");
  mkdirSync(shims, { recursive: true, mode: 0o700 });
  // Resolve from this script so a moved checkout keeps working. No HOME override.
  writeFileSync(resolve(shims, "agent-reach"), `#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
exec "$root/.cache/uv-tools/agent-reach/bin/python" "$root/.migration/agent-reach.py" "$@"
`, { mode: 0o700 });
  console.log("Agent Reach is ready. Source .migration/tool-env.sh before using its commands.");
}
