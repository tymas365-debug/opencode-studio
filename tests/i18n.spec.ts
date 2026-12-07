import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

test.describe("localisation", () => {
  test("switching to Russian reloads the interface and survives a reload", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")
    await expect(page.locator('nav button[aria-label="Chats"]')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("en")

    await page.locator('nav button[aria-label="Settings"]').click()
    await page.getByRole("button", { name: "ru", exact: true }).click()

    await page.waitForFunction(() => document.documentElement.lang === "ru")
    await expect(page.locator('nav button[aria-label="Чаты"]')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("ru")

    // Reload: the choice must come from storage, not from the current session.
    await page.reload()
    await expect(page.locator('nav button[aria-label="Чаты"]')).toBeVisible()
  })

  test("English plural strings are used, not Russian leftovers", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()
    await expect(page.getByText("diagnostics", { exact: true })).toBeVisible()
    const body = (await page.locator("body").innerText()).toLowerCase()
    expect(body).toContain("diagnostics")
    expect(body).not.toContain("диагностика")
  })
})
