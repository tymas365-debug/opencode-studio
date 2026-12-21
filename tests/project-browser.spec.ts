import { test, expect, type Page } from "@playwright/test"

/**
 * The "My project" block: live GitHub numbers, an embedded browser and a
 * pinned home page for the repository.
 */

const home = "C:\\Users\\tester"
const project = "C:\\Users\\tester\\projects\\demo"
const repoUrl = "https://github.com/tester/demo"
const releasesUrl = "https://github.com/tester/demo/releases"

async function mockStudio(page: Page) {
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
  await page.route("**/oc/api/location", (route) => route.fulfill({ json: { directory: home } }))
  await page.route("**/oc/api/model*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/session*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/agent*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/command*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/skill*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/form*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/experimental/usage/limits", (route) => route.fulfill({ json: { data: null } }))
}

async function mockGithub(page: Page) {
  await page.route("**/local/github/status*", (route) => {
    const cwd = new URL(route.request().url()).searchParams.get("cwd")
    if (cwd === project) {
      return route.fulfill({
        json: {
          installed: true,
          authenticated: true,
          login: "tester",
          error: null,
          cwd: project,
          repo: { nameWithOwner: "tester/demo", url: repoUrl, defaultBranchRef: { name: "main" } },
          branch: "main",
          dirty: 0,
        },
      })
    }
    return route.fulfill({
      json: { installed: true, authenticated: true, login: "tester", error: null, cwd: home, repo: null, branch: null, dirty: 0 },
    })
  })
  await page.route("**/local/git/repos*", (route) => route.fulfill({ json: { ok: true, repos: [project] } }))
  await page.route("**/local/git/changes*", (route) => {
    const cwd = new URL(route.request().url()).searchParams.get("cwd")
    if (cwd === project) {
      return route.fulfill({ json: { ok: true, branch: "main", upstream: "origin/main", ahead: 1, clean: true, files: [] } })
    }
    return route.fulfill({ json: { ok: false, error: "not-a-repository" } })
  })
  await page.route("**/local/checks*", (route) => route.fulfill({ json: { ok: true, checks: [] } }))
  await page.route("**/local/github/pulls*", (route) => route.fulfill({ json: { ok: true, pulls: [] } }))
  await page.route("**/local/github/overview*", (route) =>
    route.fulfill({
      json: {
        ok: true,
        repo: {
          nameWithOwner: "tester/demo",
          url: repoUrl,
          description: "Demo project for the GitHub tab",
          stars: 42,
          forks: 7,
          watchers: 3,
          openIssues: 5,
          pushedAt: new Date().toISOString(),
        },
        release: {
          tag: "v9.9.9",
          name: "Demo 9.9.9",
          url: `${repoUrl}/releases/tag/v9.9.9`,
          publishedAt: new Date().toISOString(),
          downloads: [
            { name: "Demo.Setup.9.9.9.exe", count: 12, size: 1000 },
            { name: "update.json", count: 3, size: 100 },
          ],
        },
        traffic: { views: { count: 88, uniques: 24 }, clones: { count: 226, uniques: 107 } },
      },
    }),
  )
  await page.route("https://github.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html><body><p>GitHub page</p></body></html>" }),
  )
}

test.describe("My project block in GitHub", () => {
  test("shows stars, release downloads and the embedded project browser", async ({ page }) => {
    await mockStudio(page)
    await mockGithub(page)
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("ocstudio.onboarded", "1")
        window.localStorage.setItem("ocstudio.lang", "en")
      } catch {
        /* private mode */
      }
    })
    await page.goto("/")
    await page.locator('nav button[aria-label="GitHub"]').click()

    await expect(page.getByText("My project", { exact: true })).toBeVisible()
    await expect(page.getByText("Demo project for the GitHub tab")).toBeVisible()
    await expect(page.getByText("42", { exact: true })).toBeVisible()
    await expect(page.getByText("15", { exact: true })).toBeVisible()
    await expect(page.getByText(/Demo\.Setup\.9\.9\.9\.exe: 12/)).toBeVisible()
    await expect(page.getByText("v9.9.9")).toBeVisible()
    await expect(page.getByText("88", { exact: true })).toBeVisible()
    await expect(page.getByRole("textbox", { name: "Project page address" })).toHaveValue(repoUrl)
  })

  test("a page can be pinned as the project home and survives a reload", async ({ page }) => {
    await mockStudio(page)
    await mockGithub(page)
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("ocstudio.onboarded", "1")
        window.localStorage.setItem("ocstudio.lang", "en")
      } catch {
        /* private mode */
      }
    })
    await page.goto("/")
    await page.locator('nav button[aria-label="GitHub"]').click()

    const address = page.getByRole("textbox", { name: "Project page address" })
    await expect(address).toHaveValue(repoUrl)

    // Quick link opens the releases page inside the embedded browser.
    await page.getByRole("button", { name: "Releases", exact: true }).click()
    await expect(address).toHaveValue(releasesUrl)

    await page.getByRole("button", { name: "Pin as home" }).click()
    await expect(page.getByText("Pinned as the home page")).toBeVisible()
    expect(await page.evaluate(() => window.localStorage.getItem("ocstudio.githubHome:tester/demo"))).toBe(releasesUrl)

    // Home goes back to the pinned page after navigating elsewhere.
    await page.getByRole("button", { name: "Repository", exact: true }).click()
    await expect(address).toHaveValue(repoUrl)
    await page.getByRole("button", { name: "Home", exact: true }).click()
    await expect(address).toHaveValue(releasesUrl)

    await page.reload()
    await page.locator('nav button[aria-label="GitHub"]').click()
    await expect(page.getByRole("textbox", { name: "Project page address" })).toHaveValue(releasesUrl)

    await page.getByRole("button", { name: "Unpin" }).click()
    await expect(page.getByRole("textbox", { name: "Project page address" })).toHaveValue(repoUrl)
    expect(await page.evaluate(() => window.localStorage.getItem("ocstudio.githubHome:tester/demo"))).toBeNull()
  })
})
