import { build } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

const output = resolve(process.argv[2] || "dist-server");
await build({ configFile: false, root: resolve("server/native-check-ui"), base: "./", plugins: [react()],
  build: { outDir: `${output}/native-check-ui`, emptyOutDir: true } });
await build({ configFile: false, build: { outDir: output, emptyOutDir: false,
  ssr: "server/nativePlaybackCheck.ts", target: "node20",
  rollupOptions: { external: ["playwright-core"], output: { entryFileNames: "native-playback-check.mjs" } } },
  ssr: { noExternal: true } });
