import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

const keyPath = process.env.DORIGUMI_SSH_KEY_FILE;
if (!keyPath || !existsSync(keyPath) || !statSync(keyPath).isFile()) {
  throw new Error("Provision an authorized SSH identity separately and set DORIGUMI_SSH_KEY_FILE to its path.");
}
if (process.platform !== "win32" && (statSync(keyPath).mode & 0o077)) {
  throw new Error("The SSH identity must have mode 600 or stricter.");
}
const source = new URL("./deployment/", import.meta.url);
let config = readFileSync(new URL("ssh-config.cloud", source), "utf8");
const identityPath = resolve(keyPath).replaceAll("\\", "/");
if (/[\r\n"\0]/.test(identityPath)) throw new Error("Unsafe SSH identity path.");
config = config.replace("IdentityFile ~/.ssh/dorigumi_cloud_ed25519", `IdentityFile "${identityPath}"`);
const known = readFileSync(new URL("known_hosts", source), "utf8");
if (!known.trim()) throw new Error("Trusted host keys are missing.");
if (process.argv.includes("--check-only")) {
  console.log("SSH upload configuration and trusted host key checks passed; no connection was made.");
} else {
  const dir = resolve(homedir(), ".ssh/dorigumi-migration");
  if (existsSync(dir)) throw new Error("SSH configuration already exists; refusing to overwrite it.");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(resolve(dir, "config"), config, { flag: "wx", mode: 0o600 });
  writeFileSync(resolve(dir, "known_hosts"), known, { flag: "wx", mode: 0o600 });
  chmodSync(dir, 0o700);
  console.log("Dedicated SSH configuration installed. Use ssh/scp -F ~/.ssh/dorigumi-migration/config.");
}
