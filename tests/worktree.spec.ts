import { test, expect } from "@playwright/test"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { primeStorage, readToken } from "./helpers"

/**
 * A run gives every model its own copy of the project. The three ways to make
 * that copy are checked here against real folders: a worktree for a clean git
 * tree, a worktree carrying uncommitted work, and a plain copy without git.
 */

function project(name: string) {
  const dir = path.join(os.tmpdir(), `studio-spec-${name}-${Date.now()}`)
  fs.mkdirSync(dir, { recursive: true })
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim()
  git("init", "-q")
  git("config", "user.email", "spec@example.test")
  git("config", "user.name", "spec")
  git("config", "core.autocrlf", "false")
  fs.writeFileSync(path.join(dir, "app.js"), "export const v = 1\n")
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules\ndist\n")
  git("add", "-A")
  git("commit", "-qm", "init")
  return { dir, git }
}

interface Copy {
  ok: boolean
  run: { id: string; root: string; path: string; mode: string; branch?: string | null }
}

test.describe("isolated run copies", () => {
  test("a clean tree becomes a worktree and goes away without touching the project", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const { dir, git } = project("clean")

    try {
      const created = (await (await request.post("/local/worktree", { headers, data: { directory: dir } })).json()) as Copy
      expect(created.ok).toBe(true)
      expect(created.run.mode).toBe("worktree")
      expect(fs.existsSync(path.join(created.run.path, "app.js"))).toBe(true)
      expect(git("status", "--porcelain")).toBe("")

      const list = (await (await request.get("/local/worktree", { headers })).json()) as {
        root: string
        runs: { id: string; exists?: boolean }[]
      }
      expect(list.runs.some((run) => run.id === created.run.id && run.exists)).toBe(true)
      expect(list.root).not.toBe(dir)

      const removed = (await (
        await request.post("/local/worktree/remove", { headers, data: { id: created.run.id } })
      ).json()) as { ok: boolean }
      expect(removed.ok).toBe(true)
      expect(fs.existsSync(created.run.root)).toBe(false)
      expect(git("worktree", "list")).not.toContain("studio/run-")
      expect(fs.existsSync(path.join(dir, "app.js"))).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("work done inside the copy can be moved back into the project", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const { dir, git } = project("take")

    try {
      const created = (await (await request.post("/local/worktree", { headers, data: { directory: dir } })).json()) as Copy
      // The agent works inside the copy, not in the project.
      fs.writeFileSync(path.join(created.run.path, "app.js"), "export const v = 42\n")
      fs.writeFileSync(path.join(created.run.path, "new.js"), "export const n = 1\n")

      const changes = (await (
        await request.get(`/local/worktree/changes?id=${encodeURIComponent(created.run.id)}`, { headers })
      ).json()) as { ok: boolean; files: { path: string; status: string }[] }
      expect(changes.ok).toBe(true)
      const paths = changes.files.map((file) => file.path)
      expect(paths).toContain("app.js")
      expect(paths).toContain("new.js")

      const applied = (await (
        await request.post("/local/worktree/apply", {
          headers,
          data: { id: created.run.id, paths: ["app.js", "new.js", "../../outside.txt"] },
        })
      ).json()) as { ok: boolean; copied: string[]; skipped: string[] }

      expect(applied.copied).toEqual(expect.arrayContaining(["app.js", "new.js"]))
      // A path that climbs out of the copy is refused, not followed.
      expect(applied.skipped).toContain("../../outside.txt")
      expect(fs.readFileSync(path.join(dir, "app.js"), "utf8")).toContain("v = 42")
      expect(fs.existsSync(path.join(dir, "new.js"))).toBe(true)
      expect(git("status", "--porcelain")).toContain("new.js")

      await request.post("/local/worktree/remove", { headers, data: { id: created.run.id } })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("uncommitted work travels into the copy", async ({ request, page }) => {    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const { dir, git } = project("dirty")

    try {
      fs.writeFileSync(path.join(dir, "app.js"), "export const v = 2\n")
      fs.writeFileSync(path.join(dir, "fresh.js"), "export const n = 1\n")

      const created = (await (await request.post("/local/worktree", { headers, data: { directory: dir } })).json()) as Copy
      expect(created.run.mode).toBe("worktree+overlay")
      expect(fs.readFileSync(path.join(created.run.path, "app.js"), "utf8")).toContain("v = 2")
      expect(fs.existsSync(path.join(created.run.path, "fresh.js"))).toBe(true)
      // The original stays exactly as the user left it.
      const dirty = git("status", "--porcelain")
      expect(dirty).toContain("M app.js")
      expect(dirty).toContain("?? fresh.js")

      await request.post("/local/worktree/remove", { headers, data: { id: created.run.id } })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a folder without git is copied whole", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = path.join(os.tmpdir(), `studio-spec-plain-${Date.now()}`)
    fs.mkdirSync(path.join(dir, "src"), { recursive: true })
    fs.writeFileSync(path.join(dir, "src", "index.js"), "console.log(1)\n")

    try {
      const created = (await (await request.post("/local/worktree", { headers, data: { directory: dir } })).json()) as Copy
      expect(created.run.mode).toBe("copy")
      expect(fs.readFileSync(path.join(created.run.path, "src", "index.js"), "utf8")).toContain("console.log")

      await request.post("/local/worktree/remove", { headers, data: { id: created.run.id } })
      expect(fs.existsSync(created.run.root)).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a missing folder is refused instead of creating a stray copy", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const missing = path.join(os.tmpdir(), `studio-spec-missing-${Date.now()}`)

    const response = await request.post("/local/worktree", { headers, data: { directory: missing } })
    expect(response.status()).toBe(400)
    expect(((await response.json()) as { ok: boolean }).ok).toBe(false)
  })

  test("the run dialog carries the copy switch and remembers it", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.getByRole("button", { name: "More" }).click()
    await page.getByRole("menuitem", { name: "Multi-run" }).click()

    const dialog = page.getByRole("dialog", { name: "Multi-run" })
    const toggle = dialog.getByRole("switch")
    await expect(toggle).toHaveAttribute("aria-checked", "true")
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(await page.evaluate(() => window.localStorage.getItem("ocstudio.runIsolation"))).toBe("0")
  })

  test("a copy older than a day is offered and can be swept", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = path.join(os.tmpdir(), `studio-spec-stale-${Date.now()}`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, "index.js"), "1\n")

    try {
      const created = (await (await request.post("/local/worktree", { headers, data: { directory: dir } })).json()) as Copy
      const list = (await (await request.get("/local/worktree", { headers })).json()) as { root: string }
      expect(fs.existsSync(created.run.root)).toBe(true)

      // Age the copy in the registry: the offer is about copies nobody needs any more.
      const registry = path.join(list.root, "registry.json")
      const value = JSON.parse(fs.readFileSync(registry, "utf8")) as {
        runs: { id: string; createdAt: number }[]
      }
      for (const run of value.runs) if (run.id === created.run.id) run.createdAt = Date.now() - 2 * 24 * 60 * 60 * 1000
      fs.writeFileSync(registry, JSON.stringify(value), "utf8")

      const aged = (await (await request.get("/local/worktree", { headers })).json()) as { stale: { id: string }[] }
      expect(aged.stale.some((run) => run.id === created.run.id)).toBe(true)

      const swept = (await (await request.post("/local/worktree/sweep", { headers, data: {} })).json()) as {
        removed: string[]
      }
      expect(swept.removed).toContain(created.run.id)
      expect(fs.existsSync(created.run.root)).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
