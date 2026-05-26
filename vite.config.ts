import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@": resolve(__dirname, "webviews/src"),
    },
  },
  build: {
    assetsInlineLimit: 0,
    outDir: "media/webviews",
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        ladder: resolve(__dirname, "webviews/src/ladder.tsx"),
        tags: resolve(__dirname, "webviews/src/tags.tsx"),
        aoi: resolve(__dirname, "webviews/src/aoi.tsx"),
        detail: resolve(__dirname, "webviews/src/detail.tsx"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: (assetInfo) =>
          assetInfo.name?.endsWith(".css") ? "styles.css" : "assets/[name]-[hash][extname]",
      },
    },
  },
});
