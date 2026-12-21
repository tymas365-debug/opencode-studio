import { test, expect, type Page } from "@playwright/test"
import { primeStorage, readToken } from "./helpers"

async function mockStudio(page: Page, sessionID = "ses_test") {
  await page.route("**/local/caps*", (route) =>
    route.fulfill({
      json: {
        online: true,
        version: "2.6.6",
        tested: "2.5",
        ahead: false,
        features: { sessions: true, models: true, forms: true, limits: true },
        missing: [],
        unknown: [],
        unprobed: [],
        required: ["sessions", "models"],
        requiredMissing: [],
        checkedAt: Date.now(),
      },
    }),
  )
  await page.route("**/oc/api/info", (route) => route.fulfill({ json: { version: "2.6.6", pid: 1 } }))
  await page.route("**/oc/api/location", (route) => route.fulfill({ json: { directory: "C:\\work" } }))
  await page.route("**/oc/api/model*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/agent*", (route) => route.fulfill({ json: { data: [{ id: "build" }, { id: "plan" }] } }))
  await page.route("**/oc/api/command*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/skill*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/form*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/experimental/usage/limits", (route) => route.fulfill({ json: { data: null } }))
  await page.route(/\/oc\/api\/session(\?|$)/, (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({
        json: { data: { id: sessionID, title: "New session", time: { created: Date.now(), updated: Date.now() } } },
      })
    }
    return route.fulfill({
      json: {
        data: [{ id: sessionID, title: "Test session", time: { created: Date.now(), updated: Date.now() } }],
        cursor: { previous: null, next: null },
      },
    })
  })
  await page.route(`**/oc/api/session/${sessionID}/message*`, (route) => route.fulfill({ json: { data: [] } }))
}

test.describe("roadmap features", () => {
  test("a prompt stopped by a usage limit resumes automatically when the limit resets", async ({ page }) => {
    await mockStudio(page, "ses_limit")
    let calls = 0
    await page.route("**/oc/api/session/ses_limit/prompt", (route) => {
      calls += 1
      if (calls === 1) return route.fulfill({ status: 429, json: { message: "usage limit reached" } })
      return route.fulfill({ json: {} })
    })
    await page.route("**/oc/api/experimental/usage/limits", (route) =>
      route.fulfill({
        json: {
          data: {
            go: {
              rolling: { percent: 100, limited: true, resetsAt: Date.now() + 1500 },
              weekly: { percent: 0, limited: false, resetsAt: Date.now() + 86_400_000 },
              monthly: { percent: 0, limited: false, resetsAt: Date.now() + 30 * 86_400_000 },
            },
          },
        },
      }),
    )
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    const input = page.locator("#composer-input")
    await input.fill("Do the thing")
    await input.press("Enter")

    await expect(page.getByText(/Usage limit reached/).first()).toBeVisible()
    await expect.poll(() => calls, { timeout: 8000 }).toBe(2)
  })

  test("sessions can be pinned, hidden and shown again, and the board view opens", async ({ page }) => {
    await mockStudio(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")

    await page.getByRole("button", { name: "Show as board" }).click()
    await expect(page.getByText("Backlog", { exact: true })).toBeVisible()
    await expect(page.getByText("Done", { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "Show as list" }).click()

    const row = page.locator("#session-list").getByRole("button", { name: /Test session/ }).first()
    await row.hover()
    await page.getByRole("button", { name: "Pin", exact: true }).click()
    await expect(page.getByText("Pinned · 1")).toBeVisible()

    await row.hover()
    await page.getByRole("button", { name: "Hide for 4 hours" }).click()
    await expect(page.getByText("Hidden · 1")).toBeVisible()
    await page.getByRole("button", { name: "show all" }).click()
    await expect(page.locator("#session-list").getByRole("button", { name: /Test session/ }).first()).toBeVisible()
  })

  test("the attention screen opens and shows its empty state", async ({ page }) => {
    await mockStudio(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.getByRole("button", { name: "Needs attention" }).click()
    await expect(page.getByText("Nothing needs your attention right now")).toBeVisible()
  })

  test("helper routes answer: remote status, orchestrator status and git draft", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const remote = await (await request.get("/local/remote/status", { headers })).json()
    expect(typeof remote.enabled).toBe("boolean")
    expect(typeof remote.token).toBe("string")
    const status = await (await request.post("/local/orchestrator/command", { headers, data: { action: "status" } })).json()
    if (status.ok) {
      expect(Array.isArray(status.sessions)).toBe(true)
    } else {
      expect(status.error).toBe("opencode-offline")
    }
    const draft = await (await request.get(`/local/git/draft?cwd=${encodeURIComponent("C:\\Users\\tymas")}&kind=commit`, { headers })).json()
    expect(typeof draft.ok).toBe("boolean")
  })

  test("the conductor dialog starts a session with an orchestrator prompt", async ({ page }) => {
    await mockStudio(page, "ses_conductor")
    let prompted = ""
    await page.route("**/oc/api/session/ses_conductor/prompt", (route) => {
      prompted = String(JSON.parse(route.request().postData() ?? "{}").text ?? "")
      return route.fulfill({ json: {} })
    })
    await page.route("**/oc/api/session/ses_conductor/agent", (route) => route.fulfill({ json: {} }))
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByRole("menuitem", { name: "Conductor" }).click()
    await page.getByRole("textbox", { name: "Goal for the Conductor" }).fill("Сделай большую задачу")
    await page.getByRole("button", { name: "Start the Conductor" }).click()
    await expect.poll(() => prompted, { timeout: 5000 }).toContain("Сделай большую задачу")
    expect(prompted).toContain("studio_orchestrator_start_task")
  })
})
