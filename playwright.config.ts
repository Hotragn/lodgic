import { defineConfig, devices } from "@playwright/test";

// Browser tests run against the dev servers (`npm run dev`), which need a Convex deployment and model keys.
// Set CHROMIUM_PATH to use an already-installed Chromium instead of Playwright's download.
const launchOptions = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  retries: 0,
  use: { baseURL: process.env.BASE_URL ?? "http://127.0.0.1:5173", trace: "retain-on-failure", launchOptions },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, launchOptions } },
    { name: "phone", use: { ...devices["Pixel 7"], launchOptions } },
  ],
});
