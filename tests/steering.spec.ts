import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * Two things the agent's work needs to be readable and steerable:
 * a message can be sent into a running turn, and a call that hands work to
 * another agent is marked as a subagent instead of looking like a tool.
 */

test.describe("steering and subagents", () => {
  test("a message can be queued while a turn is running", async ({ page }) => {
    let prompts = 0
    // The prompt resolves, but no idle event arrives, so the app stays "busy"
    // exactly like during a long run that is still streaming.
    await page.route("**/oc/api/session/*/prompt", (route) => {
      prompts += 1
      return route.fulfill({ json: {} })
    })
    await page.route("**/oc/api/session/*/model", (route) => route.fulfill({ json: {} }))

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    const input = page.locator("#composer-input")
    await input.fill("первое сообщение")
    await input.press("Enter")

    // Busy: the stop button appears and the queue button sits next to it.
    await expect(page.getByRole("button", { name: "Stop", exact: true }).first()).toBeVisible()
    const queue = page.getByRole("button", { name: "Queue" })
    await expect(queue).toBeVisible()

    await input.fill("второе сообщение")
    await expect(queue).toBeEnabled()
    await queue.click()

    await expect.poll(() => prompts).toBe(2)
  })
})
