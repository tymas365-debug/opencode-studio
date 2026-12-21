import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * The agent shows what it did: it attaches the screenshot it just took, and a
 * person can attach a recording. Both must be drawn in the feed, not dropped.
 */

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const CLIP = "AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQAAAAhmcmVl"

test.describe("media in the feed", () => {
  test("tool screenshots and attached videos are drawn", async ({ page }) => {
    await page.route(/\/oc\/api\/session(\?|$)/, (route) =>
      route.fulfill({
        json: {
          data: [{ id: "ses_media", title: "Media session", time: { created: Date.now(), updated: Date.now() } }],
          cursor: { previous: null, next: null },
        },
      }),
    )
    await page.route("**/oc/api/session/ses_media/message*", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: "msg_user",
              type: "user",
              time: { created: Date.now() - 2000 },
              text: "watch this",
              files: [{ data: CLIP, mime: "video/mp4", name: "user clip.mp4", source: { type: "inline" } }],
            },
            {
              id: "msg_bot",
              type: "assistant",
              time: { created: Date.now() },
              model: { id: "test-model", providerID: "test" },
              content: [
                {
                  type: "tool",
                  id: "call_shot",
                  name: "desktop_screenshot",
                  state: {
                    status: "completed",
                    input: { app: "Telegram.exe" },
                    content: [
                      { type: "text", text: '{"width":1440,"height":900}' },
                      { type: "file", uri: `data:image/png;base64,${PIXEL}`, mime: "image/png", name: "shot.png" },
                    ],
                  },
                },
                {
                  type: "tool",
                  id: "call_clip",
                  name: "browser_record",
                  state: {
                    status: "completed",
                    input: { url: "http://localhost" },
                    content: [
                      { type: "file", uri: `data:video/mp4;base64,${CLIP}`, mime: "video/mp4", name: "clip.mp4" },
                    ],
                  },
                },
              ],
            },
          ],
          cursor: { next: null },
        },
      }),
    )

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    // A screenshot a tool took, and a recording it produced, sit under the tool chip.
    await expect(page.getByRole("img", { name: "shot.png" })).toBeVisible()
    await expect(page.locator('video[aria-label="clip.mp4"]')).toBeVisible()
    // The person's own attachment is a player too, not a dead file name.
    await expect(page.locator('video[aria-label="user clip.mp4"]')).toBeVisible()

    // Opening the call itself shows the same picture inside the details panel.
    await page.getByRole("button", { name: /2 actions/ }).click()
    await page.getByRole("menuitem", { name: /desktop_screenshot/ }).click()
    const details = page.getByRole("dialog", { name: "desktop_screenshot" })
    await expect(details.getByRole("img", { name: "shot.png" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(details).toBeHidden()

    await page.getByRole("button", { name: "Open the image" }).first().click()
    const viewer = page.getByRole("dialog", { name: "Image viewer" })
    await expect(viewer).toBeVisible()
    await expect(viewer.getByRole("img", { name: "shot.png" })).toBeVisible()
  })
})
