import { test, expect } from "@playwright/test"
import { primeStorage, readToken } from "./helpers"

test.describe("attention and insight", () => {
  test("spend history is private and counts each session once", async ({ request, page }) => {
    const denied = await request.get("/local/usage")
    expect(denied.status()).toBe(401)

    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const empty = await request.get("/local/usage", { headers })
    expect(empty.status()).toBe(200)
    expect(Array.isArray((await empty.json()).days)).toBe(true)

    const id = `spec-${Date.now()}`
    const snapshot = { sessions: [{ id, cost: 0.25, input: 400, output: 100, cache: 50, updated: Date.now() }] }
    const first = await request.post("/local/usage", { headers, data: snapshot })
    expect(first.status()).toBe(200)
    const before = (await first.json()).days.at(-1)
    expect(before.cost).toBeGreaterThanOrEqual(0.25)

    // Re-sending the same cumulative totals must not book the same money twice.
    const second = await request.post("/local/usage", { headers, data: snapshot })
    const after = (await second.json()).days.at(-1)
    expect(after.cost).toBeCloseTo(before.cost, 6)
    expect(after.cache).toBeGreaterThanOrEqual(before.cache)
  })

  test("machine readings answer with a shape the panel can draw", async ({ request, page }) => {
    const token = await readToken(page)
    const response = await request.get("/local/machine", { headers: { "x-studio-token": token } })
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(Array.isArray(body.gpu)).toBe(true)
    expect(typeof body.ollama).toBe("object")
    expect(Array.isArray(body.ollama.models)).toBe(true)
    for (const gpu of body.gpu) {
      expect(typeof gpu.name).toBe("string")
      expect(gpu.total).toBeGreaterThan(0)
      expect(gpu.used).toBeGreaterThanOrEqual(0)
    }
  })

  test("Ctrl+K opens the palette and Escape closes it", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.getByRole("button", { name: "Settings" })).toBeVisible()
    await page.keyboard.press("Control+k")
    const palette = page.getByRole("dialog", { name: "Command palette" })
    await expect(palette).toBeVisible()
    await expect(palette.getByRole("option").first()).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(palette).toBeHidden()
  })

  test("the palette finds a session by a fuzzy fragment", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.getByRole("button", { name: "Settings" })).toBeVisible()
    await page.keyboard.press("Control+k")
    const input = page.getByRole("dialog", { name: "Command palette" }).getByRole("textbox")
    await input.fill("zzzznothing")
    await expect(page.getByText("Nothing found")).toBeVisible()
    await input.fill("theme")
    await expect(page.getByRole("option").filter({ hasText: "Themes" }).first()).toBeVisible()
  })

  test("notifications can be switched off and on from settings", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.getByRole("button", { name: "Settings" }).click()
    const toggle = page.getByRole("switch", { name: "System notifications" })
    await expect(toggle).toBeVisible()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "true")
  })

  test("multi-run needs two models and then shows the run", async ({ page }) => {
    let created = 0
    await page.route("**/oc/api/session", async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      created += 1
      return route.fulfill({
        json: { data: { id: `run-${created}`, title: `run ${created}`, time: { created: Date.now(), updated: Date.now() } } },
      })
    })
    await page.route("**/oc/api/session/*/model", (route) => route.fulfill({ json: {} }))
    await page.route("**/oc/api/session/*/prompt", (route) => route.fulfill({ json: {} }))

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.getByRole("button", { name: "More" }).click()
    await page.getByRole("menuitem", { name: "Multi-run" }).click()
    const dialog = page.getByRole("dialog", { name: "Multi-run" })
    await expect(dialog).toBeVisible()

    const start = dialog.getByRole("button", { name: "Start run" })
    await expect(start).toBeDisabled()
    await dialog.getByRole("textbox").first().fill("summarise this repository")
    await dialog.getByRole("option").nth(0).click()
    await expect(start).toBeDisabled()
    await dialog.getByRole("option").nth(1).click()
    await expect(start).toBeEnabled()
    await start.click()

    await expect(dialog).toBeHidden()
    await expect(page.getByText("0/2", { exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Open the run session" })).toHaveCount(2)
  })

  test("two sessions can run side by side and one closes", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.addInitScript(() => localStorage.removeItem("ocstudio.split"))
    await page.goto("/")
    await expect(page.getByRole("button", { name: "Second session beside" })).toBeVisible()

    await page.getByRole("button", { name: "Second session beside" }).click()
    const picker = page.getByRole("dialog", { name: "Second session beside" })
    await expect(picker).toBeVisible()
    const options = picker.getByRole("option")
    await expect(options.first()).toBeVisible()
    await options.first().click()
    await expect(picker).toBeHidden()

    await expect(page.getByRole("button", { name: "Open in the main pane" })).toBeVisible()
    await expect(page.getByRole("log")).toHaveCount(2)

    // The palette follows the live mode: with a split open the same action closes it.
    await page.keyboard.press("Control+k")
    const palette = page.getByRole("dialog", { name: "Command palette" })
    await expect(palette.getByRole("option", { name: /Close the second session/ })).toBeVisible()
    await page.keyboard.press("Escape")

    await page.getByRole("button", { name: "Close the pane" }).click()
    await expect(page.getByRole("log")).toHaveCount(1)
  })

  test("github status is local-only and rejects a missing directory", async ({ request, page }) => {
    const denied = await request.get("/local/github/status?cwd=C%3A%5C")
    expect(denied.status()).toBe(401)

    const token = await readToken(page)
    const headers = { "x-studio-token": token }

    const bad = await request.get("/local/github/status?cwd=Z%3A%5Cnope", { headers })
    expect(bad.status()).toBe(400)

    const response = await request.get(`/local/github/status?cwd=${encodeURIComponent(process.cwd())}`, { headers })
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(typeof body.installed).toBe("boolean")
    expect(typeof body.authenticated).toBe("boolean")
  })

  test("the GitHub view is reachable and explains the auth state", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    // GitHub is a section of its own: no PIN, no detour through settings.
    await page.locator('nav button[aria-label="GitHub"]').click()
    await expect(page.getByRole("heading", { name: "GitHub" })).toBeVisible()
    // The folder picker is always there; the status line depends on this machine.
    await expect(page.getByRole("textbox", { name: "Repository folder" })).toBeVisible()

    // And the admin panel keeps its own job: the update feed, no GitHub detour.
    await page.locator('nav button[aria-label="Settings"]').click()
    await page.locator('button[aria-label="Admin panel"]').click()
    await page.getByLabel("PIN").first().fill("test-4242")
    await page.getByRole("button", { name: "Unlock" }).click()
    await expect(page.getByText("update feed", { exact: false }).first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Open GitHub" })).toHaveCount(0)
  })

  test("a session goal starts, persists, pauses and clears", async ({ page }) => {
    // The prompt is intercepted: the goal UI must be provable without spending
    // a single real token on the live service.
    await page.route("**/oc/api/session/*/prompt", (route) => route.fulfill({ json: {} }))
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.getByRole("button", { name: "More" })).toBeVisible()

    await page.getByRole("button", { name: "More" }).click()
    await page.getByRole("menuitem", { name: "Session goal" }).click()
    const dialog = page.getByRole("dialog", { name: "Session goal" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Start goal" })).toBeDisabled()

    await dialog.getByRole("textbox").fill("the test suite is green")
    await dialog.getByRole("button", { name: "Start goal" }).click()
    await expect(dialog).toBeHidden()

    await expect(page.getByText("the test suite is green")).toBeVisible()
    // Scoped by label: message text from the live session may also contain "1/5".
    await expect(page.getByLabel("Turns 1 of 5")).toBeVisible()

    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("ocstudio.goals") || "{}"))
    expect(Object.values(saved).some((goal) => goal.text === "the test suite is green")).toBe(true)

    await page.getByRole("button", { name: "Pause" }).click()
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible()

    await page.getByRole("button", { name: "Stop the goal" }).click()
    await page.getByRole("button", { name: "Clear the goal" }).click()
    await expect(page.getByText("the test suite is green")).toBeHidden()
  })
})
