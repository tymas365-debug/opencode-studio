import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * The notepad is a small window over the app: it moves, it resizes, it can be
 * pinned where it belongs, and the text never depends on a "save" button.
 */

async function openNote(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Notepad" }).first().click()
  return page.getByRole("dialog", { name: "Notepad" })
}

test.describe("notepad", () => {
  test("opens from the header, keeps the text and comes back after a reload", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    const note = await openNote(page)
    await expect(note).toBeVisible()
    await note.getByRole("textbox", { name: "Note text" }).fill("проверить сборку 1.5.3\nC:\\Users\\tymas\\projects")

    expect(await page.evaluate(() => window.localStorage.getItem("ocstudio.note"))).toContain("проверить сборку")

    await page.reload()
    const again = await openNote(page)
    await expect(again.getByRole("textbox", { name: "Note text" })).toHaveValue(/проверить сборку 1.5.3/)
  })

  test("moves by the header, resizes by the corner and stays above the app", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    const note = await openNote(page)

    const before = await note.boundingBox()
    expect(before).not.toBeNull()
    // Above the content (toasts sit at 50, dialogs at 70).
    await expect(note).toHaveCSS("z-index", "60")

    const header = await note.getByText("notepad", { exact: true }).boundingBox()
    expect(header).not.toBeNull()
    await page.mouse.move(header!.x + 10, header!.y + 8)
    await page.mouse.down()
    await page.mouse.move(header!.x + 10 - 80, header!.y + 8 + 40, { steps: 8 })
    await page.mouse.up()

    const moved = await note.boundingBox()
    expect(moved!.x).toBeLessThan(before!.x - 40)
    expect(moved!.y).toBeGreaterThan(before!.y + 20)

    // The resize handle is a 16px square in the bottom-right corner.
    const corner = { x: moved!.x + moved!.width - 6, y: moved!.y + moved!.height - 6 }
    await page.mouse.move(corner.x, corner.y)
    await page.mouse.down()
    await page.mouse.move(corner.x + 90, corner.y + 60, { steps: 8 })
    await page.mouse.up()

    const resized = await note.boundingBox()
    expect(resized!.width).toBeGreaterThan(moved!.width + 50)
    expect(resized!.height).toBeGreaterThan(moved!.height + 30)
  })

  test("pinning locks the window in place", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    const note = await openNote(page)

    await note.getByRole("button", { name: "Pin in place" }).click()
    await expect(note.getByRole("button", { name: "Unpin and allow moving" })).toHaveAttribute("aria-pressed", "true")

    const before = await note.boundingBox()
    const header = await note.getByText("notepad", { exact: true }).boundingBox()
    await page.mouse.move(header!.x + 10, header!.y + 8)
    await page.mouse.down()
    await page.mouse.move(header!.x - 120, header!.y + 90, { steps: 6 })
    await page.mouse.up()

    const after = await note.boundingBox()
    expect(after!.x).toBe(before!.x)
    expect(after!.y).toBe(before!.y)
  })

  test("the separate note page is served and reads the same record", async ({ request }) => {
    const response = await request.get("/note")
    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html).toContain("ocstudio.note")
    expect(html).toContain("<textarea")
    // No studio token is needed: the page holds no control surface.
    expect(html).not.toContain("studio-token")
  })
})
