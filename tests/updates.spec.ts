import { test, expect, type Page } from "@playwright/test"
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { primeStorage, readToken } from "./helpers"

/**
 * Updates live in their own section: the version you run, the state of the
 * channel, a check button, and "what changed" folded away until asked.
 */

async function mockUpdate(page: Page, value: Record<string, unknown>) {
  await page.route("**/local/update", (route) => {
    if (route.request().method() !== "GET") return route.fallback()
    return route.fulfill({ json: value })
  })
}

test.describe("updates", () => {
  test("the release notes ship with the app and are parsed by version", async ({ request, page }) => {
    const token = await readToken(page)
    const answer = (await (
      await request.get("/local/changelog", { headers: { "x-studio-token": token } })
    ).json()) as { versions: { version: string; notes: string }[] }

    expect(Array.isArray(answer.versions)).toBe(true)
    expect(answer.versions.length).toBeGreaterThan(0)
    for (const entry of answer.versions) {
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/)
      expect(entry.notes.length).toBeGreaterThan(10)
    }
  })

  test("the section shows the version, the status and a download when one exists", async ({ page }) => {
    await mockUpdate(page, {
      configured: true,
      current: "1.5.2",
      latest: "9.9.9",
      available: true,
      url: "https://example.test/OpenCode-Studio-9.9.9.exe",
      notes: "- главное: стало лучше",
      feed: "https://example.test/update.json",
    })

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await expect(page.getByText("updates", { exact: true })).toBeVisible()
    await expect(page.getByText("v1.5.2")).toBeVisible()
    await expect(page.getByText("available 9.9.9")).toBeVisible()
    await expect(page.getByRole("link", { name: "download" })).toHaveAttribute(
      "href",
      "https://example.test/OpenCode-Studio-9.9.9.exe",
    )

    // "What changed" is folded away and carries the feed's own text.
    const toggle = page.getByRole("button", { name: "what changed in 9.9.9" })
    await expect(toggle).toHaveAttribute("aria-expanded", "false")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    await expect(page.getByText("главное: стало лучше")).toBeVisible()
  })

  test("without a channel the app says so and still shows the bundled notes", async ({ page }) => {
    await mockUpdate(page, { configured: false, current: "1.5.2", feed: "" })
    await page.route("**/local/changelog", (route) =>
      route.fulfill({
        json: { versions: [{ version: "1.5.2", notes: "### Копии прогона\n\nКаждая модель в своей папке." }] },
      }),
    )

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await expect(page.getByText("no channel configured — checking is unavailable")).toBeVisible()
    await page.getByRole("button", { name: "what changed in this version" }).click()
    await expect(page.getByText("Каждая модель в своей папке.")).toBeVisible()
  })

  test("the channel understands both GitHub releases and a plain update.json", async () => {
    const module = pathToFileURL(path.join(process.cwd(), "server", "update.mjs")).href
    const script = `
import { parseManifest, isNewer } from ${JSON.stringify(module)}

const github = parseManifest({
  tag_name: "v1.5.0",
  html_url: "https://github.com/tymas365-debug/opencode-studio/releases/tag/v1.5.0",
  body: "### Заметки\\n\\nТекст",
  assets: [
    { name: "OpenCode.Studio.Setup.1.5.0.exe", browser_download_url: "https://dl/setup.exe" },
    { name: "README-1.5.0.txt", browser_download_url: "https://dl/readme.txt" },
  ],
})
const plain = parseManifest({ version: "1.6.0", url: "https://host/app.exe", notes: "- новое" })
const empty = parseManifest(null)

console.log(JSON.stringify({
  github,
  plain,
  empty,
  compare: [
    isNewer("1.5.0", "1.4.2"),
    isNewer("1.5.0", "1.5.0"),
    isNewer("1.4.2", "1.5.0"),
    isNewer("1.10.0", "1.9.9"),
    isNewer("dev", "1.0.0"),
  ],
}))
`
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-feed-"))
    const file = path.join(dir, "check.mjs")
    fs.writeFileSync(file, script, "utf8")

    try {
      const output = await new Promise<string>((resolve, reject) => {
        execFile(process.execPath, [file], { cwd: process.cwd() }, (error, stdout) => {
          if (error) reject(error)
          else resolve(stdout.trim())
        })
      })
      const result = JSON.parse(output) as {
        github: { latest: string; url: string; notes: string }
        plain: { latest: string; url: string; notes: string }
        empty: { latest: string; url: string | null; notes: string | null }
        compare: boolean[]
      }

      // The setup asset wins over the release page: people want the file, not the page.
      expect(result.github).toEqual({ latest: "1.5.0", url: "https://dl/setup.exe", notes: "### Заметки\n\nТекст" })
      expect(result.plain).toEqual({ latest: "1.6.0", url: "https://host/app.exe", notes: "- новое" })
      expect(result.empty).toEqual({ latest: "", url: null, notes: null })
      expect(result.compare).toEqual([true, false, false, true, false])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("the check button asks the channel again", async ({ page }) => {    let calls = 0
    await page.route("**/local/update", (route) => {
      if (route.request().method() !== "GET") return route.fallback()
      calls += 1
      return route.fulfill({ json: { configured: true, current: "1.5.2", latest: "1.5.2", available: false } })
    })

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()
    await expect(page.getByText("latest version")).toBeVisible()
    const before = calls

    await page.getByRole("button", { name: "Check for an update" }).click()
    await expect.poll(() => calls).toBeGreaterThan(before)
  })
})
