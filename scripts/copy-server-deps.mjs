import { cp, mkdir, realpath } from "node:fs/promises";
import { resolve } from "node:path";

const packageRoot = await realpath(resolve("node_modules/playwright-core"));
const output = resolve("dist-server/node_modules/playwright-core");
await mkdir(resolve("dist-server/node_modules"), { recursive: true });
await cp(packageRoot, output, { recursive: true, dereference: true });
console.log("Copied playwright-core into dist-server for the standalone Node release.");
