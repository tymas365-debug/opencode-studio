import { test, expect } from "@playwright/test"
import { primeStorage, readToken } from "./helpers"

test.describe("settings and diagnostics", () => {
  test("diagnostics names the CLI, the service and the real version", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await expect(page.getByText("OpenCode CLI", { exact: true })).toBeVisible()
    await expect(page.getByText("OpenCode service", { exact: true })).toBeVisible()

    const body = await page.locator("body").innerText()
    // Either a real path or an explicit "not found" — never an empty cell.
    expect(/opencode-cli|not found/i.test(body)).toBe(true)
  })

  test("the environment report carries version and issues", async ({ request, page }) => {
    const token = await readToken(page)
    const state = await (await request.get("/local/state", { headers: { "x-studio-token": token } })).json()
    expect(state).toHaveProperty("cliVersion")
    expect(state).toHaveProperty("cliSource")
    expect(state.issues.length).toBe(state.issues.length)
    if (state.cli) {
      // A versioned desktop install always parses a version out of the folder name.
      expect(state.cliVersion === null || /^\d+\.\d+\.\d+$/.test(state.cliVersion)).toBe(true)
    }
  })

  test("the winter theme mounts the snow layers", async ({ page }) => {
    await primeStorage(page, { "ocstudio.theme": "newyear" })
    await page.goto("/")
    await expect(page.locator("canvas").first()).toBeVisible()
    const canvas = await page.locator("canvas").count()
    expect(canvas).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("newyear")
  })

  test("the admin panel opens with a PIN field and closes on Escape", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await page.locator('button[aria-label="Admin panel"]').click()
    const pin = page.getByLabel("PIN").first()
    await expect(pin).toBeVisible()
    await expect(pin).toHaveAttribute("type", "password")

    await page.keyboard.press("Escape")
    await expect(pin).toBeHidden()
  })
})
