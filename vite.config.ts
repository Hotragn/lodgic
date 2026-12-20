/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { sourcemap: "hidden", chunkSizeWarningLimit: 1600 },
  test: { include: ["tests/unit/**/*.test.ts"] },
});
