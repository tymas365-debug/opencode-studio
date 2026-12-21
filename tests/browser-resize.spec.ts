import { test, expect, type Page } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * The browser beside the chat and the chat itself share one row. Dragging the
 * divider must change both widths at once and the split must survive a reload.
 */

async function mockChat(page: Page) {
  await page.route(/\/oc\/api\/session(\?|$)/, (route) =>
    route.fulfill({
      json: {
        data: [{ id: "ses_split", title: "Split session", time: { created: Date.now(), updated: Date.now() } }],
        cursor: { previous: null, next: null },
      },
    }),
  )
  await page.route("**/oc/api/session/ses_split/message*", (route) => route.fulfill({ json: { data: [] } }))
}

async function openBrowserPane(page: Page) {
  await primeStorage(page, { "ocstudio.lang": "en" })
  await page.goto("/")
  await page.getByRole("button", { name: "Built-in browser" }).click()
  const handle = page.getByRole("separator", { name: "Resize the browser pane" })
  await expect(handle).toBeVisible()
  return handle
}

test.describe("resizable browser beside the chat", () => {
  test("dragging the divider resizes the browser and the chat, and the width is remembered", async ({ page }) => {
    await mockChat(page)
    const handle = await openBrowserPane(page)
    const panel = handle.locator("xpath=..")
    const chat = page.locator("section").filter({ has: page.locator('[role="log"]') }).first()

    const panelBefore = (await panel.boundingBox())?.width ?? 0
    const chatBefore = (await chat.boundingBox())?.width ?? 0
    const box = await handle.boundingBox()
    expect(box).not.toBeNull()

    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
    await page.mouse.down()
    await page.mouse.move(box!.x + box!.width / 2 - 80, box!.y + box!.height / 2, { steps: 6 })
    await page.mouse.up()

    await expect.poll(async () => Math.round((await panel.boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(
      Math.round(panelBefore) + 74,
    )
    const panelAfter = (await panel.boundingBox())?.width ?? 0
    const chatAfter = (await chat.boundingBox())?.width ?? 0
    expect(Math.round(chatAfter)).toBeLessThanOrEqual(Math.round(chatBefore) - 74)
    expect(Math.round(panelAfter + chatAfter)).toBe(Math.round(panelBefore + chatBefore))

    const saved = await page.evaluate(() => Number(window.localStorage.getItem("ocstudio.browserWidth")))
    expect(Math.abs(saved - Math.round(panelAfter))).toBeLessThanOrEqual(1)

    // A reload restores the chosen split.
    await page.reload()
    const handleAgain = page.getByRole("separator", { name: "Resize the browser pane" })
    await expect(handleAgain).toBeVisible()
    const panelReloaded = (await handleAgain.locator("xpath=..").boundingBox())?.width ?? 0
    expect(Math.abs(Math.round(panelReloaded) - saved)).toBeLessThanOrEqual(1)
  })

  test("arrow keys resize from the keyboard and double-click resets the split", async ({ page }) => {
    await mockChat(page)
    const handle = await openBrowserPane(page)
    const panel = handle.locator("xpath=..")
    const before = Math.round((await panel.boundingBox())?.width ?? 0)

    await handle.focus()
    await page.keyboard.press("ArrowLeft")
    await expect.poll(async () => Math.round((await panel.boundingBox())?.width ?? 0)).toBe(before + 24)

    await handle.dblclick()
    await expect.poll(async () => Math.round((await panel.boundingBox())?.width ?? 0)).toBe(before)
  })
})
