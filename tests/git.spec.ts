import { test, expect } from "@playwright/test"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { readToken } from "./helpers"

/**
 * The human side of git: see what changed, commit with a message, push.
 * The agent can do it too, but "I want to commit this myself" is a normal wish.
 */

function repo(name: string) {
  const dir = path.join(os.tmpdir(), `studio-git-${name}-${Date.now()}`)
  fs.mkdirSync(dir, { recursive: true })
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim()
  git("init", "-q")
  git("config", "user.email", "spec@example.test")
  git("config", "user.name", "spec")
  git("config", "core.autocrlf", "false")
  fs.writeFileSync(path.join(dir, "a.txt"), "one\n")
  git("add", "-A")
  git("commit", "-qm", "init")
  return { dir, git }
}

test.describe("git in the project folder", () => {
  test("changes are listed, committed with a message and pushed to a remote", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const { dir, git } = repo("flow")
    const origin = path.join(os.tmpdir(), `studio-origin-${Date.now()}.git`)

    try {
      execFileSync("git", ["init", "--bare", "-q", origin])

      const clean = await (await request.get(`/local/git/changes?cwd=${encodeURIComponent(dir)}`, { headers })).json()
      expect(clean.ok).toBe(true)
      expect(clean.clean).toBe(true)
      expect(clean.branch).toBeTruthy()

      fs.writeFileSync(path.join(dir, "b.txt"), "two\n")
      const dirty = await (await request.get(`/local/git/changes?cwd=${encodeURIComponent(dir)}`, { headers })).json()
      expect(dirty.clean).toBe(false)
      expect(dirty.files.map((file: { path: string }) => file.path)).toContain("b.txt")

      const empty = await (await request.post("/local/git/commit", { headers, data: { cwd: dir, message: "  " } })).json()
      expect(empty).toMatchObject({ ok: false, error: "message-required" })

      const commit = await (await request.post("/local/git/commit", { headers, data: { cwd: dir, message: "add b" } })).json()
      expect(commit.ok).toBe(true)
      expect(git("log", "-1", "--format=%s")).toBe("add b")

      git("remote", "add", "origin", origin)
      const push = await (await request.post("/local/git/push", { headers, data: { cwd: dir } })).json()
      expect(push.ok).toBe(true)

      const remoteHead = execFileSync("git", ["--git-dir", origin, "rev-parse", "HEAD"], { encoding: "utf8" }).trim()
      expect(remoteHead).toBe(git("rev-parse", "HEAD"))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
      fs.rmSync(origin, { recursive: true, force: true })
    }
  })

  test("a folder without git and a missing path are refused", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const plain = path.join(os.tmpdir(), `studio-plain-git-${Date.now()}`)
    fs.mkdirSync(plain, { recursive: true })

    try {
      const notRepo = await (await request.get(`/local/git/changes?cwd=${encodeURIComponent(plain)}`, { headers })).json()
      expect(notRepo.ok).toBe(false)
      expect(notRepo.error).toBe("not-a-repository")

      const missing = await request.get("/local/git/changes?cwd=Z%3A%5Cnope", { headers })
      expect(missing.status()).toBe(400)
    } finally {
      fs.rmSync(plain, { recursive: true, force: true })
    }
  })

  test("one changed file can be reverted and a new file removed", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const { dir } = repo("restore")
    try {
      fs.writeFileSync(path.join(dir, "a.txt"), "changed\n")
      fs.writeFileSync(path.join(dir, "new.txt"), "new\n")
      const restore = await (await request.post("/local/git/restore", { headers, data: { cwd: dir, path: "a.txt" } })).json()
      expect(restore).toMatchObject({ ok: true, action: "restored" })
      expect(fs.readFileSync(path.join(dir, "a.txt"), "utf8").trim()).toBe("one")
      const remove = await (await request.post("/local/git/restore", { headers, data: { cwd: dir, path: "new.txt" } })).json()
      expect(remove).toMatchObject({ ok: true, action: "removed" })
      expect(fs.existsSync(path.join(dir, "new.txt"))).toBe(false)
      const bad = await (await request.post("/local/git/restore", { headers, data: { cwd: dir, path: "../outside.txt" } })).json()
      expect(bad.ok).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("git repositories near a plain folder are discovered", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token }
    const parent = path.join(os.tmpdir(), `studio-repos-parent-${Date.now()}`)
    const nested = path.join(parent, "projects", "sample")
    fs.mkdirSync(nested, { recursive: true })
    execFileSync("git", ["init", "-q"], { cwd: nested })

    try {
      const result = await (await request.get(`/local/git/repos?cwd=${encodeURIComponent(parent)}`, { headers })).json()
      expect(result.ok).toBe(true)
      expect(result.repos).toContain(nested)
    } finally {
      fs.rmSync(parent, { recursive: true, force: true })
    }
  })

  test("the GitHub screen finds the only repository near the home folder and shows its data", async ({ page }) => {
    const home = "C:\\Users\\tester"
    const project = "C:\\Users\\tester\\projects\\demo"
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
            repo: { nameWithOwner: "tester/demo", url: "https://github.com/tester/demo", defaultBranchRef: { name: "main" } },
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
        return route.fulfill({ json: { ok: true, branch: "main", upstream: "origin/main", ahead: 2, clean: true, files: [] } })
      }
      return route.fulfill({ json: { ok: false, error: "not-a-repository" } })
    })
    await page.route("**/local/checks*", (route) => {
      const cwd = new URL(route.request().url()).searchParams.get("cwd")
      return route.fulfill({
        json: { ok: true, checks: cwd === project ? [{ name: "build", script: "npm run build" }] : [] },
      })
    })
    await page.route("**/local/github/pulls*", (route) => route.fulfill({ json: { ok: true, pulls: [] } }))

    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("ocstudio.onboarded", "1")
        window.localStorage.setItem("ocstudio.lang", "en")
        window.localStorage.removeItem("ocstudio.githubCwd")
      } catch {
        /* private mode */
      }
    })
    await page.goto("/")
    await page.locator('nav button[aria-label="GitHub"]').click()

    await expect(page.getByText("tester/demo")).toBeVisible()
    await expect(page.getByRole("button", { name: "npm run build" })).toBeVisible()
    await expect(page.getByLabel("Repository folder")).toHaveValue(project)
    expect(await page.evaluate(() => window.localStorage.getItem("ocstudio.githubCwd"))).toBe(project)
  })
})
