import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

test.describe("preview screen", () => {
  test("starts on the Google home page instead of localhost", async ({ page }) => {
    await page.route("https://www.google.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<html><body><p>Google</p></body></html>" }),
    )
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Preview"]').click()
    await expect(page.getByRole("textbox", { name: "Page address" })).toHaveValue("https://www.google.com/")
  })
})
