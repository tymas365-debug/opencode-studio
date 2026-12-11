import { test, expect } from "@playwright/test"
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { primeStorage, readToken } from "./helpers"

/**
 * When something breaks, the user should be able to send one text block instead
 * of describing it. The report carries versions, paths and the last refusals —
 * and never the studio token or the service password.
 */

test.describe("diagnostics", () => {
  test("a refused request is listed and travels into the report without secrets", async ({ page, context, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL })

    // A model catalogue that refuses: the chat still works, the refusal is recorded.
    await page.route("**/oc/api/model", (route) =>
      route.fulfill({ status: 500, json: { message: "model catalogue exploded" } }),
    )

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    const token = (await page.locator('meta[name="studio-token"]').getAttribute("content")) ?? ""
    expect(token.length).toBeGreaterThan(10)

    await page.locator('nav button[aria-label="Settings"]').click()
    await expect(page.getByText("recent API errors")).toBeVisible()
    await expect(page.getByText("/api/model").first()).toBeVisible()
    await expect(page.getByText("HTTP 500").first()).toBeVisible()

    await page.getByRole("button", { name: "Copy the report" }).click()
    await expect(page.getByText("report copied")).toBeVisible()

    const report = await page.evaluate(() => navigator.clipboard.readText())
    expect(report).toContain("/api/model")
    expect(report).toContain("HTTP 500")
    expect(report).toContain("OpenCode Studio — диагностика")
    expect(report).not.toContain(token)
    expect(report.toLowerCase()).not.toContain("authorization")
  })

  test("the report repeats what the service can do", async ({ page, context, baseURL }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL })
    await page.route("**/local/caps*", (route) =>
      route.fulfill({
        json: {
          online: true,
          version: "2.5.0",
          tested: "2.5",
          ahead: false,
          features: { sessions: true, models: true, forms: false, limits: true },
          missing: ["forms"],
          unknown: [],
          unprobed: ["export"],
          required: ["sessions", "models"],
          requiredMissing: [],
          checkedAt: Date.now(),
        },
      }),
    )

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()
    await page.getByRole("button", { name: "Copy the report" }).click()
    await expect(page.getByText("report copied")).toBeVisible()

    const report = await page.evaluate(() => navigator.clipboard.readText())
    expect(report).toContain("формы=нет")
    expect(report).toContain("сессии=да")
    expect(report).toContain("недоступно: forms")
  })

  test("the contract check refuses to guess without a service", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "studio-nohome-"))
    const code = await new Promise<number>((resolve) => {
      execFile(
        process.execPath,
        ["scripts/contract-check.mjs"],
        { cwd: process.cwd(), env: { ...process.env, USERPROFILE: home, HOME: home } },
        (error) => resolve(typeof error?.code === "number" ? error.code : 0),
      )
    })
    fs.rmSync(home, { recursive: true, force: true })
    // 2 means "nothing to check against", not a broken contract.
    expect(code).toBe(2)
  })
})
