import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const assetVersion = process.env.VITE_ASSET_VERSION?.replace(/[^A-Za-z0-9_-]/g, "");
const assetSuffix = assetVersion ? `-${assetVersion}` : "";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        assetFileNames: `assets/[name]-[hash]${assetSuffix}[extname]`,
        chunkFileNames: `assets/[name]-[hash]${assetSuffix}.js`,
        entryFileNames: `assets/[name]-[hash]${assetSuffix}.js`
      }
    }
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: []
  }
});
