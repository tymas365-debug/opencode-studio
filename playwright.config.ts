import { defineConfig, devices } from "@playwright/test"
import os from "node:os"
import path from "node:path"

const PORT = Number(process.env.STUDIO_TEST_PORT || 5399)
const BASE = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 8_000 },
  // The admin tests mutate server state, so the suite runs one file at a time.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: "node server.mjs",
    url: BASE,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: String(PORT),
      HOST: "127.0.0.1",
      // Short lock so the suite does not wait ten minutes for the real one.
      STUDIO_ADMIN_PIN: "test-4242",
      STUDIO_ADMIN_LOCK_MS: "2500",
      STUDIO_UPDATE_FEED: "",
      // Tests must not start the real OpenCode service on the developer's machine.
      STUDIO_AUTOSTART: "0",
      // Keep the run's spend history away from the real %APPDATA% of the machine.
      STUDIO_DATA_DIR: path.join(os.tmpdir(), "ocstudio-tests"),
      // The copies a run makes must not land in the real per-user folder either.
      STUDIO_RUNS_DIR: path.join(os.tmpdir(), "ocstudio-test-runs"),
    },
  },
})
