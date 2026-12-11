import { test, expect, type Page } from "@playwright/test"
import { primeStorage, readToken } from "./helpers"

/**
 * OpenCode changes its API almost daily, and several paths Studio uses are
 * experimental upstream. The interface asks the local layer what the service
 * can do and hides what it cannot answer, instead of failing on the screen.
 */

const caps = (overrides: Record<string, unknown> = {}) => ({
  online: true,
  version: "9.1.0",
  tested: "2.5",
  ahead: true,
  features: { sessions: true, models: true, forms: true, limits: true },
  missing: [],
  unknown: [],
  unprobed: ["export", "synthetic"],
  required: ["sessions", "models"],
  requiredMissing: [],
  checkedAt: Date.now(),
  ...overrides,
})

async function mockCaps(page: Page, value: Record<string, unknown>) {
  await page.route("**/local/caps*", (route) => route.fulfill({ json: value }))
}

test.describe("service compatibility", () => {
  test("the local layer reports what the service answers", async ({ request, page }) => {
    const token = await readToken(page)
    const report = (await (
      await request.get("/local/caps", { headers: { "x-studio-token": token } })
    ).json()) as {
      online: boolean
      tested: string
      features: Record<string, boolean | null>
      required: string[]
      missing: string[]
    }

    expect(typeof report.online).toBe("boolean")
    expect(report.tested).toBe("2.5")
    expect(Array.isArray(report.required)).toBe(true)
    expect(report.required).toContain("sessions")
    if (report.online) {
      // A probe answers true/false, and null when the service gave no clear answer.
      for (const value of Object.values(report.features)) {
        expect([true, false, null]).toContain(value)
      }
    }
  })

  test("missing features are named in settings and never requested", async ({ page }) => {
    await mockCaps(
      page,
      caps({
        features: { sessions: true, models: true, forms: false, limits: false },
        missing: ["forms", "limits"],
      }),
    )

    let formsAsked = 0
    page.on("request", (request) => {
      if (/\/oc\/api\/form/.test(request.url())) formsAsked += 1
    })

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await expect(page.getByText(/Unavailable on this service: agent questions, limits/)).toBeVisible()
    await expect(page.getByText("the service is newer")).toBeVisible()
    // The unsupported endpoint is not called at all: no error, no empty screen.
    expect(formsAsked).toBe(0)
  })

  test("a broken required endpoint is announced on every screen", async ({ page }) => {
    await mockCaps(page, caps({ features: { sessions: true, models: false }, requiredMissing: ["models"], missing: ["models"] }))

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    await expect(page.getByText(/does not answer required requests: models/)).toBeVisible()
  })
})
