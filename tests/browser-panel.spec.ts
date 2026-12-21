import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * Links in answers belong beside the chat, not in whatever browser the system
 * happens to open: authorising Instagram once has to stay authorised.
 */

test.describe("browser beside the chat", () => {
  test("a link in an answer opens the built-in browser and the panel can be closed", async ({ page }) => {
    await page.route(/\/oc\/api\/session(\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: [{ id: "ses_web", title: "Browser session", time: { created: Date.now(), updated: Date.now() } }],
          cursor: { previous: null, next: null },
        },
      }),
    )
    await page.route("**/oc/api/session/ses_web/message*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "msg_web",
              type: "assistant",
              time: { created: Date.now() },
              model: { id: "test-model", providerID: "test" },
              content: [
                {
                  type: "text",
                  text: "Чтобы выложить ролик, войди в [Instagram](https://example.com/login) и подтверди вход.",
                },
              ],
            },
          ],
        },
      }),
    )
    await page.route("https://example.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<html><body><p>login page</p></body></html>" }),
    )

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    const link = page.getByRole("link", { name: "Instagram" })
    await expect(link).toBeVisible()
    await link.click()

    // The page opens beside the chat with its own tab and address, not in the OS browser.
    await expect(page.getByRole("tablist", { name: "Browser tabs" })).toBeVisible()
    await expect(page.getByRole("tab", { name: /example\.com/ })).toBeVisible()
    await expect(page.getByRole("textbox", { name: "Page address" })).toHaveValue("https://example.com/login")

    await page.getByRole("button", { name: "Close the browser" }).click()
    await expect(page.getByRole("tablist", { name: "Browser tabs" })).toBeHidden()

    // The tab survives closing the panel and comes back from the header button.
    await page.getByRole("button", { name: "Built-in browser" }).click()
    await expect(page.getByRole("tab", { name: /example\.com/ })).toBeVisible()
  })

  test("the address bar accepts a new page and a new tab starts empty", async ({ page }) => {
    await page.route(/\/oc\/api\/session(\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: [{ id: "ses_web", title: "Browser session", time: { created: Date.now(), updated: Date.now() } }],
          cursor: { previous: null, next: null },
        },
      }),
    )
    await page.route("**/oc/api/session/ses_web/message*", (route) => route.fulfill({ json: { data: [] } }))
    await page.route("https://example.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<html><body><p>page</p></body></html>" }),
    )

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    await page.getByRole("button", { name: "Built-in browser" }).click()
    await expect(page.getByText("Type an address - the page opens here and sign-ins are remembered.")).toBeVisible()

    const address = page.getByRole("textbox", { name: "Page address" })
    await address.fill("example.com/login")
    await address.press("Enter")
    await expect(page.getByRole("tab", { name: /example\.com/ })).toBeVisible()
    await expect(address).toHaveValue("https://example.com/login")

    await page.getByRole("button", { name: "New tab" }).click()
    await expect(page.getByRole("tab")).toHaveCount(2)
    await expect(page.getByText("Type an address - the page opens here and sign-ins are remembered.")).toBeVisible()

    await page.getByRole("button", { name: "Close the tab" }).last().click()
    await expect(page.getByRole("tab")).toHaveCount(1)
  })
})
