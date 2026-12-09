import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

test.describe("agent questions", () => {
  test("a form appears and the answer goes back to the service", async ({ page }) => {
    let replies = 0
    await page.route("**/oc/api/form", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "frm_test",
              sessionID: "ses_test",
              title: "Which file should change?",
              fields: [
                {
                  key: "choice",
                  type: "multiselect",
                  title: "Pick one",
                  required: true,
                  maxItems: 1,
                  options: [
                    { value: "a", label: "Alpha" },
                    { value: "b", label: "Beta" },
                  ],
                },
                { key: "note", type: "string", title: "Why" },
              ],
            },
          ],
        },
      }),
    )
    await page.route("**/oc/api/session/*/form/*/reply", (route) => {
      replies += 1
      return route.fulfill({ json: {} })
    })
    await page.route(/\/oc\/api\/session(\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: [
            { id: "ses_test", title: "Test session", time: { created: Date.now(), updated: Date.now() } },
          ],
          cursor: { previous: null, next: null },
        },
      }),
    )
    await page.route("**/oc/api/session/ses_test/message*", (route) => route.fulfill({ json: { data: [] } }))

    await primeStorage(page)
    await page.goto("/")

    await expect(page.getByText("Which file should change?")).toBeVisible()
    const answer = page.getByRole("button", { name: "Answer", exact: true })
    await expect(answer).toBeDisabled()

    await page.getByRole("radio", { name: "Alpha" }).click()
    await expect(answer).toBeEnabled()
    await answer.click()

    await expect(page.getByText("Which file should change?")).toBeHidden()
    expect(replies).toBe(1)
  })
})
