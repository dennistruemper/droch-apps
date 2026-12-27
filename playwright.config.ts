import { defineConfig } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";

const file = ".local/dev/.env";

const localOrigin = existsSync(file)
  ? readFileSync(file, "utf8")
      .split("\n")
      .find((line) => line.startsWith("APP_ORIGIN="))
      ?.slice("APP_ORIGIN=".length)
  : undefined;

const baseURL = process.env.TEST_BASE_URL ?? localOrigin;

if (!baseURL) throw new Error("Start bun run dev first or set TEST_BASE_URL");

export default defineConfig({
  testDir: "./e2e",
  testIgnore: "**/accessibility/**",
  fullyParallel: false,
  retries: 0,
  failOnFlakyTests: true,
  outputDir: "test-results/browser",
  ...(process.env.BROWSER_COVERAGE === "1"
    ? {
        globalSetup: "./tooling/browser-coverage-setup.ts",
        globalTeardown: "./tooling/browser-coverage-report.ts",
      }
    : {}),
  use: {
    baseURL,
    browserName: "chromium",
    // Fiber Empire follows the browser; its German tests choose their own locale.
    locale: "en-US",
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
    trace: "retain-on-failure",
  },
});
