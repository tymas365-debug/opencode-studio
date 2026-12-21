import { test, expect, type Page } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * Studio starts the OpenCode service itself on launch, so the first event-stream
 * request can arrive before the service answers and get a 503. A browser
 * EventSource gives up for good on that answer; Studio must open a new one
 * instead, otherwise the UI never hears that a turn finished.
 */

const caps = {
  online: true,
  version: "2.6.6",
  tested: "2.5",
  ahead: true,
  features: { sessions: true, models: true, forms: true, limits: true },
  missing: [],
  unknown: [],
  unprobed: ["export", "synthetic"],
  required: ["sessions", "models"],
  requiredMissing: [],
  checkedAt: Date.now(),
}

async function mockService(page: Page) {
  await page.route("**/local/caps*", (route) => route.fulfill({ json: caps }))
  await page.route("**/oc/api/info", (route) => route.fulfill({ json: { version: "2.6.6", pid: 1 } }))
  await page.route("**/oc/api/location", (route) => route.fulfill({ json: { directory: "C:\\work" } }))
  await page.route("**/oc/api/model*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/session*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/agent*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/command*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/skill*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/form*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/experimental/usage/limits", (route) => route.fulfill({ json: { data: null } }))
}

test.describe("live event stream", () => {
  test("reconnects when the first answer is 503 while the service is starting", async ({ page }) => {
    await mockService(page)
    let attempts = 0
    const statuses: number[] = []
    await page.route("**/oc/api/event*", async (route) => {
      attempts += 1
      if (attempts === 1) {
        statuses.push(503)
        return route.fulfill({ status: 503, json: { error: "opencode-offline" } })
      }
      statuses.push(200)
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
        body: 'data: {"type":"server.connected","data":{}}\n\n',
      })
    })

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    await expect.poll(() => attempts, { timeout: 8000 }).toBeGreaterThanOrEqual(2)
    expect(statuses[0]).toBe(503)
    expect(statuses[1]).toBe(200)
  })
})
