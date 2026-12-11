import { test, expect } from "@playwright/test"
import { primeStorage } from "./helpers"

/**
 * Feedback has to be explicit: the studio promises no telemetry, so the review
 * is built locally, copied or opened on GitHub by the person themselves.
 */

test.describe("rating and feedback", () => {
  test("a rating and a note become a ready-to-send review", async ({ page, context, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL })
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await expect(page.getByText("rating and feedback", { exact: true })).toBeVisible()

    // Nothing to send yet: both actions are inert.
    const open = page.getByRole("link", { name: "Open the feedback on GitHub" })
    await expect(open).toHaveAttribute("aria-disabled", "true")

    await page.getByRole("button", { name: "4 of 5" }).click()
    await expect(page.getByRole("button", { name: "4 of 5" })).toHaveAttribute("aria-pressed", "true")
    await page.getByRole("textbox", { name: "Feedback text" }).fill("Ветка с диффами медленно открывается")

    const href = await page.getByRole("link", { name: "Open the feedback on GitHub" }).getAttribute("href")
    expect(href).toContain("github.com/tymas365-debug/opencode-studio/issues/new")
    expect(decodeURIComponent(href ?? "")).toContain("★★★★☆ (4/5)")
    expect(decodeURIComponent(href ?? "")).toContain("Ветка с диффами")

    await page.getByRole("button", { name: "Copy the text" }).click()
    await expect(page.getByText("copied", { exact: true })).toBeVisible()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    expect(text).toContain("4/5")
    expect(text).toContain("Ветка с диффами")
    expect(text).toContain("OpenCode Studio")
  })

  test("the draft survives a reload and can be sent without technical details", async ({ page, context, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL })
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await page.getByRole("button", { name: "2 of 5" }).click()
    await page.getByRole("textbox", { name: "Feedback text" }).fill("хочу горячие клавиши на модели")
    expect(await page.evaluate(() => window.localStorage.getItem("ocstudio.feedbackDraft"))).toContain("модели")

    await page.reload()
    await page.locator('nav button[aria-label="Settings"]').click()
    await expect(page.getByRole("textbox", { name: "Feedback text" })).toHaveValue("хочу горячие клавиши на модели")

    // The environment line is optional and off means off.
    await page.getByRole("checkbox", { name: "attach the version and platform" }).uncheck()
    await page.getByRole("button", { name: "Copy the text" }).click()
    await expect(page.getByText("copied", { exact: true })).toBeVisible()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    expect(text).toContain("хочу горячие клавиши")
    expect(text.toLowerCase()).not.toContain("opencode studio 1.")
  })
})
