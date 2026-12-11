import { test, expect, type Page } from "@playwright/test"
import { primeStorage, readToken } from "./helpers"

/**
 * The machine screen answers three questions: how much video memory is taken,
 * which models hold it, and how fast each model has actually been on this
 * machine. Speed is measured from real replies, so the shape matters more than
 * any particular number.
 */

const machine = {
  gpu: [{ name: "NVIDIA GeForce RTX 3070", used: 4096, total: 8192, utilization: 12, temperature: 51 }],
  ollama: {
    online: true,
    models: [{ name: "qwen3:8b", size: 5_200_000_000, vram: 5_400_000_000, expiresAt: null }],
    available: [
      { name: "qwen3:8b", size: 5_200_000_000, parameters: "8B", quantization: "Q4_K_M" },
      { name: "huge:70b", size: 42_000_000_000, parameters: "70B", quantization: "Q4_K_M" },
    ],
  },
}

const speed = {
  online: true,
  sessions: 3,
  samples: 9,
  checkedAt: Date.now(),
  models: [
    {
      providerID: "opencode-go",
      modelID: "deepseek-v4.1-flash",
      tokPerSec: 66.1,
      ttftMs: 2700,
      tasks: 105,
      output: 51_610,
      lastAt: Date.now() - 60_000,
    },
  ],
}

async function mockMachine(page: Page, options: { speed?: Record<string, unknown> } = {}) {
  await page.route("**/local/machine", (route) => {
    if (route.request().method() !== "GET") return route.fallback()
    return route.fulfill({ json: machine })
  })
  await page.route("**/local/speed*", (route) => route.fulfill({ json: options.speed ?? speed }))
}

test.describe("machine screen", () => {
  test("the local layer answers with video memory, loaded models and a catalogue", async ({ request, page }) => {
    const token = await readToken(page)
    const readings = (await (
      await request.get("/local/machine", { headers: { "x-studio-token": token } })
    ).json()) as {
      gpu: { name: string; used: number; total: number }[]
      ollama: { online: boolean; models: unknown[]; available?: unknown[] }
    }

    expect(Array.isArray(readings.gpu)).toBe(true)
    expect(typeof readings.ollama.online).toBe("boolean")
    expect(Array.isArray(readings.ollama.models)).toBe(true)
    // The catalogue is what is installed on disk, not what is loaded right now.
    expect(Array.isArray(readings.ollama.available)).toBe(true)
    for (const gpu of readings.gpu) expect(gpu.total).toBeGreaterThan(0)
  })

  test("speed is measured from real replies, not invented", async ({ request, page }) => {
    const token = await readToken(page)
    const report = (await (
      await request.get("/local/speed", { headers: { "x-studio-token": token } })
    ).json()) as {
      online: boolean
      models: { modelID: string; tokPerSec: number; tasks: number; lastAt: number }[]
      samples: number
    }

    expect(typeof report.online).toBe("boolean")
    expect(Array.isArray(report.models)).toBe(true)
    if (report.online) {
      for (const row of report.models) {
        expect(row.tokPerSec).toBeGreaterThan(0)
        expect(row.tasks).toBeGreaterThan(0)
        expect(row.lastAt).toBeGreaterThan(0)
        expect(row.modelID.length).toBeGreaterThan(0)
      }
      expect(report.samples).toBeGreaterThanOrEqual(0)
    }
  })

  test("the screen shows memory, the catalogue and the speed table", async ({ page }) => {
    await mockMachine(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    await page.locator('nav button[aria-label="Machine"]').click()

    await expect(page.getByText("video memory", { exact: true })).toBeVisible()
    await expect(page.getByText("NVIDIA GeForce RTX 3070")).toBeVisible()
    await expect(page.getByText("in memory now", { exact: true })).toBeVisible()
    await expect(page.getByText("qwen3:8b").first()).toBeVisible()
    await expect(page.getByText("installed locally", { exact: true })).toBeVisible()
    // A file bigger than the card is marked instead of being offered as a good idea.
    await expect(page.getByText("will not fit")).toBeVisible()
    await expect(page.getByText("speed on your tasks", { exact: true })).toBeVisible()
    await expect(page.getByText("66.1")).toBeVisible()
    await expect(page.getByText("deepseek-v4.1-flash")).toBeVisible()
    await expect(page.getByText("token/s", { exact: true })).toBeVisible()
  })

  test("unloading a model sends its name to Ollama", async ({ page }) => {
    await mockMachine(page)
    const sent: string[] = []
    await page.route("**/local/machine/unload", async (route) => {
      sent.push(String(JSON.parse(route.request().postData() ?? "{}").model ?? ""))
      return route.fulfill({ json: { ok: true } })
    })

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Machine"]').click()
    await page.getByRole("button", { name: "Unload qwen3:8b" }).click()

    await expect.poll(() => sent).toContain("qwen3:8b")
  })

  test("an empty service says so instead of drawing a blank", async ({ page }) => {
    await mockMachine(page, {
      speed: { online: false, models: [], sessions: 0, samples: 0, checkedAt: Date.now() },
    })
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Machine"]').click()

    await expect(page.getByText("Speed appears once the OpenCode service is connected.")).toBeVisible()
  })
})
