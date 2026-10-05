import { build } from "vite";
import { cp, mkdir, realpath } from "node:fs/promises";
import { resolve } from "node:path";

const output = resolve(process.argv[2] || ".cache/age-resolver-release");
await build({ configFile: false, build: { outDir: output, emptyOutDir: true,
  ssr: "server/ageResolverService.ts", target: "node24",
  rollupOptions: { external: ["playwright-core"], output: { entryFileNames: "age-resolver.mjs" } } },
  ssr: { noExternal: true } });
await mkdir(resolve(output, "node_modules"), { recursive: true });
await cp(await realpath("node_modules/playwright-core"), resolve(output, "node_modules/playwright-core"), { recursive: true, dereference: true });
console.log("Built the standalone AGE resolver; browser and service token are supplied at runtime.");
