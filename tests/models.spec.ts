import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

test.describe("model catalogue", () => {
  test("sort and filters respond without a reload", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")
    await page.locator('nav button[aria-label="Models"]').click()

    const sort = page.getByRole("group", { name: "sort" })
    await expect(sort.getByRole("button", { name: "name" })).toHaveAttribute("aria-pressed", "true")

    await sort.getByRole("button", { name: "context" }).click()
    await expect(sort.getByRole("button", { name: "context" })).toHaveAttribute("aria-pressed", "true")
    await expect(sort.getByRole("button", { name: "name" })).toHaveAttribute("aria-pressed", "false")

    const tools = page.getByRole("button", { name: "tools only" })
    await tools.click()
    await expect(tools).toHaveAttribute("aria-pressed", "true")
    await expect(page.getByRole("heading", { name: "Models" })).toBeVisible()

    await tools.click()
    await expect(tools).toHaveAttribute("aria-pressed", "false")
  })
})
