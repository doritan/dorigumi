import { createDecipheriv } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Usage: node decrypt-credentials.mjs VAULT OUTPUT_ENV [KEY_FILE]
// Alternatively, provide DORIGUMI_MIGRATION_UNLOCK_KEY privately as an environment variable.
try {
  const [vaultPath, outputPath, keyPath] = process.argv.slice(2).filter((arg) => arg !== "--verify-only");
  if (!vaultPath || !outputPath) throw new Error();
  const key = Buffer.from(keyPath ? readFileSync(keyPath, "utf8").trim() :
    (process.env.DORIGUMI_MIGRATION_UNLOCK_KEY ?? ""), "base64");
  const envelope = JSON.parse(readFileSync(vaultPath, "utf8"));
  if (key.length !== 32 || envelope.format !== "dorigumi-migration-credentials/v1" || envelope.algorithm !== "AES-256-GCM") throw new Error();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.nonce, "base64"));
  decipher.setAAD(Buffer.from(envelope.format));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  let plain;
  try {
    plain = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]);
    const payload = JSON.parse(plain.toString("utf8"));
    const names = ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"];
    if (Object.keys(payload.variables).some((name) => !names.includes(name))) throw new Error();
    const lines = names.map((name) => {
      const value = payload.variables[name];
      if (typeof value !== "string" || !value || /[\r\n\0]/.test(value)) throw new Error();
      return `${name}=${JSON.stringify(value)}`;
    });
    if (!process.argv.includes("--verify-only")) {
      writeFileSync(resolve(outputPath), lines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
    }
    console.log("Authenticated frontend credential import passed; values were not printed.");
  } finally { key.fill(0); plain?.fill(0); }
} catch {
  console.error("Credential import failed: check vault, unlock key, and a new output path. No values were printed.");
  process.exitCode = 1;
}
