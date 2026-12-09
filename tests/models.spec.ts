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

  test("switching a model keeps you on the models screen and offers a way back", async ({ page }) => {
    // The switch must never reach the live service: the first model in the
    // catalogue is a local Ollama one, and a real POST would swap the model of
    // the session the person is talking in.
    await page.route("**/oc/api/session/*/model", (route) => route.fulfill({ json: {} }))
    await primeStorage(page)
    await page.goto("/")
    await page.locator('nav button[aria-label="Models"]').click()

    const use = page.getByRole("button", { name: "use", exact: true }).first()
    await expect(use).toBeVisible()
    await use.click()

    // F3: no forced jump to the chat, and the previous choice is one click away.
    await expect(page.locator('nav button[aria-label="Models"]')).toHaveAttribute("aria-current", "page")
    await expect(page.getByText(/The active session is now on/)).toBeVisible()
    await expect(page.getByRole("button", { name: "Switch back" })).toBeVisible()
  })
})
