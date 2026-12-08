import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

const SECTIONS = ["Chats", "Overview", "Models", "Skills", "Usage", "GitHub", "Preview", "Themes", "Settings"]

test.describe("shell", () => {
  test("opens with a token and without uncaught errors", async ({ page }) => {
    const crashes: string[] = []
    page.on("pageerror", (error) => crashes.push(String(error)))
    await primeStorage(page)
    await page.goto("/")

    const token = await page.locator('meta[name="studio-token"]').getAttribute("content")
    expect(token, "per-run token is injected into index.html").toMatch(/^[a-f0-9]{36}$/)
    expect(crashes).toEqual([])
  })

  test("every section is reachable and gets the active state", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")

    for (const label of SECTIONS) {
      const button = page.locator(`nav button[aria-label="${label}"]`)
      await expect(button, `${label} is in the rail`).toBeVisible()
      await button.click()
      await expect(button).toHaveAttribute("aria-current", "page")
    }
  })

  test("no horizontal overflow at desktop width", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")
    const overflow = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1)
  })
})
