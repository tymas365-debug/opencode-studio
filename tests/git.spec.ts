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
})
