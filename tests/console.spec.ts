import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

test.describe("console", () => {
  test("a command runs in a shell and its output comes back", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")

    await page.getByRole("button", { name: "Console", exact: true }).click()
    const input = page.getByRole("textbox", { name: "Console command" })
    await expect(input).toBeVisible()
    await expect(input).toBeEnabled()

    await input.fill("echo studio-console-ok")
    await input.press("Enter")

    await expect(page.getByRole("log", { name: "Console output" })).toContainText("studio-console-ok", {
      timeout: 10_000,
    })

    // Closing the panel stops the shell; reopening starts a fresh one.
    await page.getByRole("button", { name: "Close the console" }).click()
    await expect(page.getByRole("log", { name: "Console output" })).toHaveCount(0)
  })
})
