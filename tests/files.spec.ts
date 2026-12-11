import { test, expect } from "@playwright/test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { readToken } from "./helpers"

/**
 * The project as files: browse, read, search. The rules that matter: nothing
 * outside the workspace is reachable, big files are capped, binaries are named.
 */

function workspace() {
  const dir = path.join(os.tmpdir(), `studio-files-${Date.now()}`)
  fs.mkdirSync(path.join(dir, "src", "nested"), { recursive: true })
  fs.mkdirSync(path.join(dir, "node_modules", "junk"), { recursive: true })
  fs.writeFileSync(path.join(dir, "README.md"), "# Проект\n\nТут живёт агент.\n")
  fs.writeFileSync(path.join(dir, "src", "app.ts"), 'export const answer = "secret-marker"\n')
  fs.writeFileSync(path.join(dir, "src", "nested", "deep.ts"), "// deep file\n")
  fs.writeFileSync(path.join(dir, "node_modules", "junk", "index.js"), "junk\n")
  fs.writeFileSync(path.join(dir, "binary.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]))
  return dir
}

test.describe("project files", () => {
  test("a folder is listed with folders first and heavy folders skipped", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token }
    const dir = workspace()

    try {
      const list = (await (
        await request.get(`/local/files?cwd=${encodeURIComponent(dir)}`, { headers })
      ).json()) as { ok: boolean; entries: { name: string; type: string; path: string }[] }

      expect(list.ok).toBe(true)
      const names = list.entries.map((entry) => entry.name)
      expect(names).toContain("src")
      expect(names).toContain("README.md")
      expect(names).not.toContain("node_modules")
      // Folders come before files.
      expect(list.entries[0].type).toBe("dir")

      const nested = (await (
        await request.get(`/local/files?cwd=${encodeURIComponent(dir)}&path=src`, { headers })
      ).json()) as { entries: { name: string; path: string }[] }
      expect(nested.entries.map((entry) => entry.name)).toContain("app.ts")
      expect(nested.entries.find((entry) => entry.name === "app.ts")?.path).toBe("src/app.ts")
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a file is read, a binary is named, a big file is truncated", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token }
    const dir = workspace()

    try {
      const text = (await (
        await request.get(`/local/file?cwd=${encodeURIComponent(dir)}&path=src/app.ts`, { headers })
      ).json()) as { ok: boolean; text: string; binary: boolean }
      expect(text.ok).toBe(true)
      expect(text.binary).toBe(false)
      expect(text.text).toContain("secret-marker")

      const binary = (await (
        await request.get(`/local/file?cwd=${encodeURIComponent(dir)}&path=binary.png`, { headers })
      ).json()) as { ok: boolean; binary: boolean; text: string }
      expect(binary.binary).toBe(true)
      expect(binary.text).toBe("")

      fs.writeFileSync(path.join(dir, "big.txt"), "x".repeat(300 * 1024))
      const big = (await (
        await request.get(`/local/file?cwd=${encodeURIComponent(dir)}&path=big.txt`, { headers })
      ).json()) as { ok: boolean; truncated: boolean }
      expect(big.truncated).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("search finds names and contents but never leaves the workspace", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token }
    const dir = workspace()

    try {
      const byContent = (await (
        await request.get(`/local/find?cwd=${encodeURIComponent(dir)}&q=secret-marker`, { headers })
      ).json()) as { ok: boolean; results: { path: string; kind: string; line: number }[] }
      expect(byContent.ok).toBe(true)
      expect(byContent.results[0]).toMatchObject({ path: "src/app.ts", kind: "content" })

      const byName = (await (
        await request.get(`/local/find?cwd=${encodeURIComponent(dir)}&q=deep`, { headers })
      ).json()) as { results: { path: string; kind: string }[] }
      expect(byName.results.some((hit) => hit.path === "src/nested/deep.ts" && hit.kind === "name")).toBe(true)

      const escape = (await (
        await request.get(`/local/file?cwd=${encodeURIComponent(dir)}&path=../../Windows/win.ini`, { headers })
      ).json()) as { ok: boolean; error: string }
      expect(escape).toMatchObject({ ok: false, error: "outside-workspace" })

      const escapeList = (await (
        await request.get(`/local/files?cwd=${encodeURIComponent(dir)}&path=..`, { headers })
      ).json()) as { ok: boolean; error: string }
      expect(escapeList).toMatchObject({ ok: false, error: "outside-workspace" })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
