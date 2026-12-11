import { readService } from "./opencode-proxy.mjs"

/**
 * Every OpenCode endpoint the interface uses, in one table.
 *
 * OpenCode ships releases almost daily and some of these paths are marked
 * experimental upstream. When one disappears, the interface must say so and
 * keep the rest working, instead of failing on the screen that used it.
 *
 * `required: true` means the chat cannot work at all without it; everything
 * else degrades. `probe: false` is for paths carrying a session id, which
 * cannot be checked without creating a session.
 */

/** The minor line Studio was last checked against. Shown, not enforced. */
export const TESTED_SERVICE = "2.5"

export const CAPABILITIES = {
  sessions: { path: "/api/session", required: true },
  messages: { path: "/api/session/{session}/message", probe: false },
  prompt: { path: "/api/session/{session}/prompt", method: "POST", probe: false },
  diff: { path: "/api/session/{session}/diff", probe: false },
  models: { path: "/api/model", required: true },
  agents: { path: "/api/agent" },
  commands: { path: "/api/command" },
  skills: { path: "/api/skill" },
  permissions: { path: "/api/permission/request" },
  forms: { path: "/api/form" },
  limits: { path: "/api/experimental/usage/limits" },
  export: { path: "/api/experimental/session/{session}/export", probe: false },
  synthetic: { path: "/api/session/{session}/synthetic", method: "POST", probe: false },
}

const PROBE_TIMEOUT = 2500
const CACHE_MS = 60_000

let cached = null
let cachedAt = 0

function authorization(service) {
  return `Basic ${Buffer.from(`opencode:${service.password}`).toString("base64")}`
}

/**
 * true — the service answered, false — the route is gone, null — no clear
 * answer (timeout, 5xx). Unknown must never hide a feature.
 */
async function probeOne(service, capability) {
  try {
    const response = await fetch(`${service.url}${capability.path}`, {
      method: capability.method || "GET",
      headers: { authorization: authorization(service), accept: "application/json" },
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
    })
    await response.arrayBuffer().catch(() => undefined)
    if ([404, 405, 410, 501].includes(response.status)) return false
    if (response.status >= 500) return null
    return true
  } catch {
    return null
  }
}

function minor(value) {
  const parts = String(value || "")
    .replace(/^v/, "")
    .split(".")
    .map((part) => Number.parseInt(part, 10))
  if (!Number.isFinite(parts[0])) return null
  return [parts[0], Number.isFinite(parts[1]) ? parts[1] : 0]
}

function isAhead(version) {
  const current = minor(version)
  const tested = minor(TESTED_SERVICE)
  if (!current || !tested) return false
  if (current[0] !== tested[0]) return current[0] > tested[0]
  return current[1] > tested[1]
}

export async function capabilityReport({ force = false } = {}) {
  const now = Date.now()
  if (!force && cached && now - cachedAt < CACHE_MS) return cached

  const required = Object.entries(CAPABILITIES)
    .filter(([, capability]) => capability.required)
    .map(([name]) => name)
  const service = readService()

  if (!service) {
    cached = {
      online: false,
      version: null,
      tested: TESTED_SERVICE,
      ahead: false,
      features: {},
      missing: [],
      unknown: [],
      unprobed: [],
      required,
      requiredMissing: required,
      checkedAt: now,
    }
    cachedAt = now
    return cached
  }

  const probed = Object.entries(CAPABILITIES).filter(([, capability]) => capability.probe !== false)
  const answers = await Promise.all(probed.map(([, capability]) => probeOne(service, capability)))

  const features = {}
  for (const name of Object.keys(CAPABILITIES)) features[name] = null
  probed.forEach(([name], index) => {
    features[name] = answers[index]
  })
  const unprobed = Object.entries(CAPABILITIES)
    .filter(([, capability]) => capability.probe === false)
    .map(([name]) => name)

  cached = {
    online: true,
    version: service.version ? String(service.version) : null,
    tested: TESTED_SERVICE,
    ahead: isAhead(service.version),
    features,
    missing: Object.entries(features)
      .filter(([, value]) => value === false)
      .map(([name]) => name),
    unknown: Object.entries(features)
      .filter(([name, value]) => value === null && !unprobed.includes(name))
      .map(([name]) => name),
    unprobed,
    required,
    requiredMissing: required.filter((name) => features[name] === false),
    checkedAt: now,
  }
  cachedAt = now
  return cached
}
