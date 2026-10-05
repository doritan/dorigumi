import { cp, mkdir, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const check = spawnSync(process.execPath, ["scripts/build-native-check.mjs"], { stdio: "inherit" });
if (check.error) throw check.error;
if (check.status !== 0) process.exit(check.status ?? 1);

const packageRoot = await realpath(resolve("node_modules/playwright-core"));
const output = resolve("dist-server/node_modules/playwright-core");
await mkdir(resolve("dist-server/node_modules"), { recursive: true });
await cp(packageRoot, output, { recursive: true, dereference: true });
console.log("Copied playwright-core into dist-server for the standalone Node release.");
