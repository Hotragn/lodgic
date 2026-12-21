/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Local dev and preview serve from "/". The GitHub Pages build sets VITE_BASE_PATH=/lodgic/.
const base = process.env.VITE_BASE_PATH ?? "/";

export default defineConfig({
  base: base.endsWith("/") ? base : `${base}/`,
  plugins: [react()],
  build: { sourcemap: "hidden", chunkSizeWarningLimit: 1600 },
  test: { include: ["tests/unit/**/*.test.ts"] },
});
