import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "@playwright/test";

function resolveChromiumPath(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROME_PATH && fs.existsSync(process.env.PLAYWRIGHT_CHROME_PATH)) {
    return process.env.PLAYWRIGHT_CHROME_PATH;
  }
  const localCache = path.join(
    process.env.LOCALAPPDATA || "",
    "ms-playwright",
    "chromium-1255",
    "chrome-win64",
    "chrome.exe"
  );
  if (fs.existsSync(localCache)) {
    return localCache;
  }
  return undefined;
}

const executablePath = resolveChromiumPath();

export default defineConfig({
  testDir: "./tests",
  timeout: 90000,
  expect: {
    timeout: 15000,
  },
  fullyParallel: false,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
});
