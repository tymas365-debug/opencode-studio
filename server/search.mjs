import { readService } from "./opencode-proxy.mjs"

/**
 * Full-text search across session history. The service has no search endpoint,
 * so the server builds a small in-memory index from the message list of recent
 * sessions and refreshes it on a TTL. Search itself is a plain substring scan —
 * a few thousand messages are cheap, and the index never leaves the machine.
 */

const TTL_MS = 3 * 60 * 1000
const MAX_SESSIONS = 60
const MAX_MESSAGES = 120
const CONCURRENCY = 4

let entries = []
let builtAt = 0
let failedAt = 0
let building = null

async function ocJson(path) {
  const service = readService()
  if (!service) throw new Error("opencode-offline")
  const response = await fetch(new URL(path, service.url), {
    headers: {
      authorization: `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`,
    },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`opencode HTTP ${response.status}`)
  return response.json()
}

function textOf(message) {
  if (typeof message.text === "string" && message.text.trim()) return message.text
  if (!Array.isArray(message.content)) return ""
  return message.content
    .filter((part) => part && part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n")
}

async function loadSession(session) {
  const payload = await ocJson(`/api/session/${session.id}/message?limit=${MAX_MESSAGES}&order=desc`)
  const list = Array.isArray(payload?.data) ? payload.data : []
  const rows = []
  for (const message of list) {
    if (message.type === "idle" || message.type === "compaction") continue
    const text = textOf(message).trim()
    if (!text) continue
    rows.push({
      sessionID: session.id,
      title: session.title || "",
      directory: session.location?.directory || "",
      messageID: message.id,
      role: message.type === "user" ? "user" : "assistant",
      time: message.time?.created ?? 0,
      text,
    })
  }
  return rows
}

async function build() {
  const payload = await ocJson("/api/session")
  const sessions = (Array.isArray(payload?.data) ? payload.data : [])
    .slice()
    .sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))
    .slice(0, MAX_SESSIONS)

  const next = []
  let cursor = 0
  const workers = Array.from({ length: Math.min(CONCURRENCY, sessions.length) }, async () => {
    while (cursor < sessions.length) {
      const session = sessions[cursor++]
      try {
        next.push(...(await loadSession(session)))
      } catch {
        /* a session that fails to load must not sink the whole index */
      }
    }
  })
  await Promise.all(workers)
  entries = next
  builtAt = Date.now()
}

function ensureIndex() {
  if (building) return
  if (entries.length && Date.now() - builtAt < TTL_MS) return
  // A failed build waits before hammering an offline service again.
  if (!entries.length && Date.now() - failedAt < 30_000) return
  building = build()
    .then(() => {
      builtAt = Date.now()
    })
    .catch(() => {
      // Keep the previous index if the refresh failed.
      failedAt = Date.now()
    })
    .finally(() => {
      building = null
    })
}

function snippet(text, needle) {
  const flat = text.replace(/\s+/g, " ")
  const at = flat.toLowerCase().indexOf(needle)
  if (at < 0) return flat.slice(0, 120)
  const start = Math.max(0, at - 50)
  const end = Math.min(flat.length, at + needle.length + 70)
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`
}

export function searchMessages(query, limit = 20, options = {}) {
  ensureIndex()
  const needle = String(query || "").trim().toLowerCase()
  if (needle.length < 2) return { data: [], building: Boolean(building), indexed: entries.length }
  if (!entries.length) return { data: [], building: Boolean(building), indexed: 0 }
  const role = options.role === "user" || options.role === "assistant" ? options.role : null
  const project = String(options.project || "").trim().toLowerCase()
  const since = Number(options.sinceDays) > 0 ? Date.now() - Number(options.sinceDays) * 86_400_000 : 0

  const hits = []
  for (const entry of entries) {
    if (role && entry.role !== role) continue
    if (project && !entry.directory.toLowerCase().includes(project)) continue
    if (since && entry.time < since) continue
    const haystack = entry.text.toLowerCase()
    const at = haystack.indexOf(needle)
    if (at < 0) continue
    const titleHit = entry.title.toLowerCase().includes(needle) ? 1 : 0
    hits.push({
      sessionID: entry.sessionID,
      title: entry.title,
      directory: entry.directory,
      messageID: entry.messageID,
      role: entry.role,
      time: entry.time,
      snippet: snippet(entry.text, needle),
      // Earlier matches in a message rank above later ones; a title hit adds a point.
      score: (titleHit ? 2 : 0) + Math.max(0, 3 - at / 400),
    })
    if (hits.length > 400) break
  }
  hits.sort((a, b) => b.score - a.score || b.time - a.time)
  return { data: hits.slice(0, limit), building: Boolean(building), indexed: entries.length }
}
