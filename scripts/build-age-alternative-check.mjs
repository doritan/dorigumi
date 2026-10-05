import { build } from "vite";
await build({ configFile: false, build: { outDir: ".cache/age-alternatives/bundle", emptyOutDir: true,
  ssr: "scripts/age-alternative-check.mjs", target: "node24",
  rollupOptions: { external: ["playwright-core"], output: { entryFileNames: "age-alternative-check.mjs" } } },
  ssr: { noExternal: true } });
