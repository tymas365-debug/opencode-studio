import { test, expect } from "@playwright/test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { readToken } from "./helpers"

/**
 * Local checks: the scripts this project already has, run on demand, with the
 * tail of the output ready to be handed to the agent.
 */

function withScripts(name: string, scripts: Record<string, string>) {
  const dir = path.join(os.tmpdir(), `studio-checks-${name}-${Date.now()}`)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, private: true, scripts }, null, 2))
  return dir
}

test.describe("local checks", () => {
  test("only the project's own scripts are offered and can be run", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = withScripts("studio-checks-ok", {
      test: 'node -e "console.log(\'check-ok\')"',
      lint: 'node -e "process.exit(1)"',
      deploy: 'node -e "console.log(\'never\')"',
    })

    try {
      const found = (await (
        await request.get(`/local/checks?cwd=${encodeURIComponent(dir)}`, { headers })
      ).json()) as { ok: boolean; checks: { name: string; script: string }[] }

      expect(found.ok).toBe(true)
      // test and lint are known names; "deploy" is not offered at all.
      expect(found.checks.map((check) => check.name)).toEqual(["test", "lint"])

      const pass = (await (
        await request.post("/local/checks/run", { headers, data: { cwd: dir, name: "test" } })
      ).json()) as { ok: boolean; code: number; output: string }
      expect(pass.ok).toBe(true)
      expect(pass.output).toContain("check-ok")

      const fail = (await (
        await request.post("/local/checks/run", { headers, data: { cwd: dir, name: "lint" } })
      ).json()) as { ok: boolean; code: number }
      expect(fail.ok).toBe(false)
      expect(fail.code).not.toBe(0)

      // A script that exists but is not on the allowed list is refused too.
      const unknown = (await (
        await request.post("/local/checks/run", { headers, data: { cwd: dir, name: "deploy" } })
      ).json()) as { ok: boolean; error: string }
      expect(unknown).toMatchObject({ ok: false, error: "unknown-check" })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a folder without package.json is not a project to check", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token }
    const dir = path.join(os.tmpdir(), `studio-checks-none-${Date.now()}`)
    fs.mkdirSync(dir, { recursive: true })

    try {
      const found = (await (
        await request.get(`/local/checks?cwd=${encodeURIComponent(dir)}`, { headers })
      ).json()) as { ok: boolean; error: string }
      expect(found).toMatchObject({ ok: false, error: "no-package-json" })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
