import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * "What changed in this version", read from the release notes that ship with
 * the app. No network and no second source of truth: the same file a person
 * reads in the repository is the text the app shows.
 */

const here = path.dirname(fileURLToPath(import.meta.url))

function candidates() {
  const list = []
  if (process.env.STUDIO_CHANGELOG) list.push(process.env.STUDIO_CHANGELOG)
  if (process.env.STUDIO_RESOURCES) list.push(path.join(process.env.STUDIO_RESOURCES, "release-notes.md"))
  // Development: the repository root next to server/.
  list.push(path.join(here, "..", "RELEASE-NOTES.md"))
  return list
}

/** `## OpenCode Studio 1.5.1` starts a section; everything until the next one is its text. */
export function parseReleaseNotes(text) {
  const versions = []
  let current = null
  for (const line of String(text || "").split(/\r?\n/)) {
    const match = /^##\s+(?:OpenCode Studio\s+)?v?(\d+\.\d+\.\d+)\s*$/i.exec(line.trim())
    if (match) {
      current = { version: match[1], lines: [] }
      versions.push(current)
      continue
    }
    if (current) current.lines.push(line)
  }
  return versions.map((entry) => ({ version: entry.version, notes: entry.lines.join("\n").trim() }))
}

export function releaseNotes({ limit = 8 } = {}) {
  for (const file of candidates()) {
    try {
      const text = fs.readFileSync(file, "utf8")
      return parseReleaseNotes(text).slice(0, limit)
    } catch {
      /* try the next location */
    }
  }
  return []
}
