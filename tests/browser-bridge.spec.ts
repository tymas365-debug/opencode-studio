import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * The agent drives the same pane the person sees. The app forwards commands to
 * the window; outside the desktop app only tab bookkeeping is possible.
 */

test.describe("agent control of the browser pane", () => {
  test("the bridge lists and opens tabs, and refuses page access without the desktop app", async ({ page }) => {
    await page.route(/\/oc\/api\/session(\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: [{ id: "ses_bridge", title: "Bridge session", time: { created: Date.now(), updated: Date.now() } }],
          cursor: { previous: null, next: null },
        },
      }),
    )
    await page.route("**/oc/api/session/ses_bridge/message*", (route) => route.fulfill({ json: { data: [] } }))

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    const token = await page.locator('meta[name="studio-token"]').getAttribute("content")
    expect(token).toBeTruthy()

    const call = (action: string, args: Record<string, unknown> = {}) =>
      page.evaluate(
        async ({ token, action, args }) => {
          const response = await fetch("/local/browser/command", {
            method: "POST",
            headers: { "content-type": "application/json", "x-studio-token": String(token) },
            body: JSON.stringify({ action, args, timeoutMs: 3000 }),
          })
          return { status: response.status, body: await response.json() }
        },
        { token, action, args },
      )

    // The window connects its event stream shortly after the first paint.
    await expect
      .poll(async () =>
        page.evaluate(async (value) => {
          const response = await fetch("/local/browser/status", { headers: { "x-studio-token": String(value) } })
          return (await response.json()).connected === true
        }, token),
      )
      .toBe(true)

    const tabs = await call("tabs")
    expect(tabs.status).toBe(200)
    expect(tabs.body.ok).toBe(true)
    expect(tabs.body.result.tabs).toHaveLength(1)

    const opened = await call("open", { url: "example.com/login" })
    expect(opened.status).toBe(200)
    expect(opened.body.result.tab.url).toBe("https://example.com/login")
    await expect(page.getByRole("tablist", { name: "Browser tabs" })).toBeVisible()

    // Reading the page needs the real <webview>, so a plain browser must say so.
    const snapshot = await call("snapshot")
    expect(snapshot.status).toBe(500)
    expect(String(snapshot.body.message)).toContain("desktop app")

    // The run token still guards the bridge.
    const guarded = await page.evaluate(async () => (await fetch("/local/browser/status")).status)
    expect(guarded).toBe(401)
  })
})
