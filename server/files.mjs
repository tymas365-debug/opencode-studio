import fs from "node:fs/promises"
import path from "node:path"

/**
 * The project as files: browse, read, search.
 *
 * Every path arrives from the browser, so each one is resolved and checked to
 * stay inside the workspace it claims. Heavy folders are skipped, reads are
 * capped, search is bounded — a file browser must not hang the app.
 */

const SKIP = new Set([".git", "node_modules", "dist", "release", ".next", ".turbo", ".cache", ".venv", "__pycache__", "test-results"])
const MAX_READ = 256 * 1024
const MAX_RESULTS = 40
const MAX_DEPTH = 6

function inside(root, target) {
  const relative = path.relative(root, target)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

function resolveInside(root, relative) {
  const target = path.resolve(root, String(relative || "."))
  return inside(root, target) ? target : null
}

export async function listDirectory(root, relative = ".") {
  const target = resolveInside(root, relative)
  if (!target) return { ok: false, error: "outside-workspace" }
  try {
    const entries = await fs.readdir(target, { withFileTypes: true })
    const items = []
    for (const entry of entries) {
      if (SKIP.has(entry.name)) continue
      const full = path.join(target, entry.name)
      let size = 0
      let mtime = 0
      try {
        const stat = await fs.stat(full)
        size = stat.size
        mtime = stat.mtimeMs
      } catch {
        /* a broken link is still a name */
      }
      items.push({
        name: entry.name,
        type: entry.isDirectory() ? "dir" : "file",
        size,
        mtime,
        path: path.relative(root, full).split(path.sep).join("/"),
      })
    }
    items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1))
    return { ok: true, path: path.relative(root, target).split(path.sep).join("/") || ".", entries: items }
  } catch (error) {
    return { ok: false, error: String(error?.code || error?.message || error) }
  }
}

export async function readFile(root, relative) {
  const target = resolveInside(root, relative)
  if (!target) return { ok: false, error: "outside-workspace" }
  try {
    const stat = await fs.stat(target)
    if (stat.isDirectory()) return { ok: false, error: "is-a-directory" }
    const handle = await fs.open(target, "r")
    try {
      const length = Math.min(stat.size, MAX_READ)
      const buffer = Buffer.alloc(length)
      await handle.read(buffer, 0, length, 0)
      // A NUL byte early in the file is the usual sign of a binary.
      const probe = buffer.subarray(0, Math.min(buffer.length, 4096))
      const binary = probe.includes(0)
      return {
        ok: true,
        path: relative,
        size: stat.size,
        truncated: stat.size > length,
        binary,
        text: binary ? "" : buffer.toString("utf8"),
      }
    } finally {
      await handle.close()
    }
  } catch (error) {
    return { ok: false, error: String(error?.code || error?.message || error) }
  }
}

/** Raw bytes for previewing PDFs, images and other binary files inside the app. */
export async function readFileRaw(root, relative, limit = 30 * 1024 * 1024) {
  const target = resolveInside(root, relative)
  if (!target) return { ok: false, error: "outside-workspace" }
  try {
    const stat = await fs.stat(target)
    if (stat.isDirectory()) return { ok: false, error: "is-a-directory" }
    const length = Math.min(stat.size, limit)
    const handle = await fs.open(target, "r")
    try {
      const buffer = Buffer.alloc(length)
      await handle.read(buffer, 0, length, 0)
      return { ok: true, buffer, size: stat.size, truncated: stat.size > length }
    } finally {
      await handle.close()
    }
  } catch (error) {
    return { ok: false, error: String(error?.code || error?.message || error) }
  }
}

/** Name and content search with hard limits: depth, file size, results. */
export async function findInProject(root, query) {
  const needle = String(query || "").trim()
  if (needle.length < 2) return { ok: true, results: [], scanned: 0 }

  const results = []
  let scanned = 0

  const walk = async (dir, depth) => {
    if (results.length >= MAX_RESULTS || depth > MAX_DEPTH) return
    let entries = []
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (results.length >= MAX_RESULTS) return
      if (SKIP.has(entry.name)) continue
      const full = path.join(dir, entry.name)
      const relative = path.relative(root, full).split(path.sep).join("/")
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
        continue
      }
      if (entry.name.toLowerCase().includes(needle.toLowerCase())) {
        results.push({ path: relative, kind: "name", line: 0, preview: "" })
        continue
      }
      const stat = await fs.stat(full).catch(() => null)
      if (!stat || stat.size > 512 * 1024) continue
      scanned += 1
      const text = await fs.readFile(full, "utf8").catch(() => "")
      if (!text) continue
      const lines = text.split(/\r?\n/)
      for (let index = 0; index < lines.length; index += 1) {
        if (!lines[index].toLowerCase().includes(needle.toLowerCase())) continue
        results.push({
          path: relative,
          kind: "content",
          line: index + 1,
          preview: lines[index].trim().slice(0, 160),
        })
        break
      }
    }
  }

  await walk(root, 0)
  return { ok: true, results, scanned }
}
