import { readSettings } from "./settings.mjs"

/**
 * The update channel.
 *
 * A hand-written `update.json` and GitHub's releases API describe the same
 * three things: the newest version, a download link and the notes for it. The
 * GitHub API is the default because publishing a release is enough — no extra
 * hosting, and the same notes feed the "what changed" block.
 */

export const DEFAULT_FEED = "https://api.github.com/repos/tymas365-debug/opencode-studio/releases/latest"

export function parseManifest(manifest) {
  const value = manifest && typeof manifest === "object" ? manifest : {}
  const github = typeof value.tag_name === "string"
  const latest = String(github ? value.tag_name : value.version || "")
    .replace(/^v/, "")
    .trim()

  const assets = Array.isArray(value.assets) ? value.assets : []
  const setup = assets.find((asset) => /setup.*\.exe$/i.test(String(asset?.name || "")))
  const url = github
    ? String(setup?.browser_download_url || value.html_url || "") || null
    : String(value.url || "") || null
  const notes = github ? String(value.body || "").trim() || null : String(value.notes || "").trim() || null

  return { latest, url, notes }
}

/** Compares dotted versions; "v" and short forms are tolerated. */
export function isNewer(latest, current) {
  const parse = (text) =>
    String(text || "")
      .replace(/^v/, "")
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0)
  const next = parse(latest)
  const now = parse(current)
  if (!latest || !current) return false
  for (let index = 0; index < Math.max(next.length, now.length); index += 1) {
    const left = next[index] ?? 0
    const right = now[index] ?? 0
    if (left !== right) return left > right
  }
  return false
}

/**
 * The feed in force: the environment wins (so tests and power users can force
 * it), then the saved setting, then the project's own releases.
 */
export function effectiveFeed() {
  const env = process.env.STUDIO_UPDATE_FEED
  if (env !== undefined) return env
  return readSettings().updateFeed || DEFAULT_FEED
}

export function isGithubFeed(feed) {
  try {
    return /(^|\.)api\.github\.com$/i.test(new URL(String(feed)).hostname)
  } catch {
    return false
  }
}
