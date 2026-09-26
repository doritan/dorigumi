import { defineConfig } from "vite";

export default defineConfig({
  build: {
    emptyOutDir: true,
    outDir: "dist-server",
    rollupOptions: {
      external: ["playwright-core"],
      output: {
        entryFileNames: "node-server.mjs"
      }
    },
    ssr: "server/node-server.ts",
    target: "node20"
  },
  ssr: {
    noExternal: true
  }
});
