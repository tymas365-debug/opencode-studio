import { readService } from "./opencode-proxy.mjs"

/**
 * How fast each model actually answers, measured on the user's own sessions.
 *
 * No benchmark is run: every assistant message already carries the token count
 * and the stream timing, so the numbers come from work that was already paid
 * for. `firstToken` to `streamed` is generation time — the model thinking or
 * queueing does not inflate the result.
 *
 * The report is cached for minutes: one screen should not re-read a dozen
 * sessions on every repaint.
 */

const SESSION_SAMPLE = 10
const MESSAGE_SAMPLE = 16
/** Below this an answer is too short to time meaningfully. */
const MIN_OUTPUT = 25
/** Generation must last long enough for the timer to mean something. */
const MIN_SECONDS = 0.4
const CACHE_MS = 3 * 60_000

let cached = null
let cachedAt = 0

async function call(service, path) {
  const response = await fetch(`${service.url}${path}`, {
    headers: {
      authorization: `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`,
      accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

function median(values) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
}

function round(value, digits = 1) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export async function speedReport({ force = false } = {}) {
  const now = Date.now()
  if (!force && cached && now - cachedAt < CACHE_MS) return cached

  const service = readService()
  if (!service) {
    cached = { online: false, models: [], sessions: 0, samples: 0, checkedAt: now }
    cachedAt = now
    return cached
  }

  const buckets = new Map()
  let sessions = 0
  let samples = 0

  try {
    const list = await call(service, `/api/session?limit=40`)
    const recent = (list?.data ?? [])
      .filter((session) => Number(session?.time?.updated) > 0)
      .sort((a, b) => Number(b.time.updated) - Number(a.time.updated))
      .slice(0, SESSION_SAMPLE)

    const pages = await Promise.all(
      recent.map((session) =>
        call(service, `/api/session/${session.id}/message?limit=${MESSAGE_SAMPLE}&order=desc`).catch(() => null),
      ),
    )
    sessions = pages.filter(Boolean).length

    for (const page of pages) {
      for (const message of page?.data ?? []) {
        if (message?.type !== "assistant") continue
        const model = message.model
        const output = Number(message?.tokens?.output) || 0
        const time = message?.time ?? {}
        const first = Number(time.firstToken) || 0
        const streamed = Number(time.streamed) || Number(time.completed) || 0
        if (!model?.id || output < MIN_OUTPUT || !first || !streamed) continue
        const seconds = (streamed - first) / 1000
        if (seconds < MIN_SECONDS) continue

        const key = `${model.providerID ?? "?"}:${model.id}`
        const bucket = buckets.get(key) ?? {
          providerID: model.providerID ?? "",
          modelID: model.id,
          speeds: [],
          ttfts: [],
          tasks: 0,
          output: 0,
          lastAt: 0,
        }
        bucket.speeds.push(output / seconds)
        const ttft = Number(time.created) ? (first - Number(time.created)) / 1000 : 0
        if (ttft > 0) bucket.ttfts.push(ttft * 1000)
        bucket.tasks += 1
        bucket.output += output
        bucket.lastAt = Math.max(bucket.lastAt, Number(time.created) || 0)
        buckets.set(key, bucket)
        samples += 1
      }
    }
  } catch {
    cached = { online: false, models: [], sessions, samples, checkedAt: now }
    cachedAt = now
    return cached
  }

  const models = [...buckets.values()]
    .map((bucket) => ({
      providerID: bucket.providerID,
      modelID: bucket.modelID,
      tokPerSec: round(median(bucket.speeds)),
      ttftMs: round(median(bucket.ttfts), 0),
      tasks: bucket.tasks,
      output: bucket.output,
      lastAt: bucket.lastAt,
    }))
    .sort((a, b) => b.lastAt - a.lastAt)

  cached = { online: true, models, sessions, samples, checkedAt: now }
  cachedAt = now
  return cached
}
