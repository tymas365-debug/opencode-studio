import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { randomBytes } from "node:crypto"

/**
 * Direct mode: OpenCode Studio talks to the OpenCode Go inference API on its
 * own, without the OpenCode app or service. This is intentionally small - one
 * chat loop with four basic tools - but it sends the headers Go requires
 * (own User-Agent and a stable x-opencode-session per conversation).
 */

const dataDir = () =>
  process.env.STUDIO_DATA_DIR || path.join(process.env.APPDATA || os.homedir(), "OpenCode Studio")
const configFile = () => path.join(dataDir(), "go.json")
const DEFAULT_BASE = "https://opencode.ai/inference/go"
const DEFAULT_MODEL = "deepseek-v4.1-flash"

export function readGoConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configFile(), "utf8"))
    return {
      key: typeof raw?.key === "string" ? raw.key : "",
      baseUrl: typeof raw?.baseUrl === "string" && raw.baseUrl ? raw.baseUrl.replace(/\/+$/, "") : DEFAULT_BASE,
      model: typeof raw?.model === "string" && raw.model ? raw.model : DEFAULT_MODEL,
    }
  } catch {
    return { key: "", baseUrl: DEFAULT_BASE, model: DEFAULT_MODEL }
  }
}

export function saveGoConfig(input) {
  const current = readGoConfig()
  const next = {
    key: input?.key !== undefined ? String(input.key).trim() : current.key,
    baseUrl:
      input?.baseUrl !== undefined
        ? String(input.baseUrl).trim().replace(/\/+$/, "") || DEFAULT_BASE
        : current.baseUrl,
    model: input?.model !== undefined ? String(input.model).trim() || DEFAULT_MODEL : current.model,
  }
  if (next.baseUrl && !/^https?:\/\//i.test(next.baseUrl)) return { ok: false, error: "base URL must start with http(s)://" }
  fs.mkdirSync(dataDir(), { recursive: true })
  fs.writeFileSync(configFile(), JSON.stringify(next, null, 2), "utf8")
  return { ok: true, ...publicGoConfig(next) }
}

export function publicGoConfig(config = readGoConfig()) {
  return {
    configured: Boolean(config.key),
    keyTail: config.key ? config.key.slice(-4) : "",
    baseUrl: config.baseUrl,
    model: config.model,
  }
}

function headers(config, sessionId) {
  return {
    authorization: `Bearer ${config.key}`,
    "content-type": "application/json",
    accept: "application/json",
    "user-agent": "OpenCodeStudio/1.7 (+direct-mode)",
    "x-opencode-session": sessionId,
  }
}

async function getJson(url, config, sessionId) {
  const response = await fetch(url, { headers: headers(config, sessionId), signal: AbortSignal.timeout(20_000) })
  const text = await response.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  if (!response.ok) {
    const message = data?.error?.message || data?.error || text.slice(0, 200) || `HTTP ${response.status}`
    throw new Error(`${response.status}: ${message}`)
  }
  return data
}

export async function goUsage(sessionId = "ses_studio_usage") {
  const config = readGoConfig()
  if (!config.key) return { ok: false, error: "key-required" }
  try {
    const data = await getJson(`${config.baseUrl}/v1/usage`, config, sessionId)
    const usage = data?.usage ?? data
    const pick = (meter) => ({
      percent: Number(meter?.percent) || 0,
      limited: meter?.status === "rate-limited" || Boolean(meter?.limited),
      resetsAt: meter?.resetsAt ? Date.parse(meter.resetsAt) : null,
    })
    return {
      ok: true,
      model: config.model,
      rolling: pick(usage?.rolling),
      weekly: pick(usage?.weekly),
      monthly: pick(usage?.monthly),
    }
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
}

export async function goModels(sessionId = "ses_studio_models") {
  const config = readGoConfig()
  const requestConfig = { ...config, key: config.key || "public" }
  try {
    const data = await getJson(`${config.baseUrl}/v1/models`, requestConfig, sessionId)
    const list = Array.isArray(data?.data) ? data.data : []
    return { ok: true, models: list.map((item) => String(item?.id || "")).filter(Boolean) }
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
}

const GO_TOOLS = [
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a UTF-8 text file inside the project folder",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Relative path inside the project" } },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Create or replace a UTF-8 text file inside the project folder",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List entries of a folder inside the project",
      parameters: { type: "object", properties: { path: { type: "string" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "run_shell",
      description: "Run a shell command in the project folder and return its output",
      parameters: {
        type: "object",
        properties: { command: { type: "string" } },
        required: ["command"],
      },
    },
  },
]

function inside(root, relative) {
  const target = path.resolve(root, String(relative || "."))
  const base = path.resolve(root)
  if (target !== base && !target.startsWith(base + path.sep)) return null
  return target
}

function shell(command, cwd) {
  return new Promise((resolve) => {
    const shellExe = process.platform === "win32" ? "powershell.exe" : "/bin/sh"
    const args = process.platform === "win32" ? ["-NoProfile", "-Command", command] : ["-c", command]
    execFile(shellExe, args, { cwd, timeout: 20_000, windowsHide: true, maxBuffer: 512 * 1024 }, (error, stdout, stderr) => {
      const output = `${stdout || ""}${stderr || ""}`.trim()
      resolve(error ? `exit ${error.code ?? "error"}: ${output.slice(-2000)}` : output.slice(-2000) || "(no output)")
    })
  })
}

async function runTool(call, cwd) {
  let args = {}
  try {
    args = JSON.parse(call?.function?.arguments || "{}")
  } catch {
    args = {}
  }
  const name = call?.function?.name
  try {
    if (name === "read_file") {
      const file = inside(cwd, args.path)
      if (!file) return "refused: path is outside the project folder"
      return fs.readFileSync(file, "utf8").slice(0, 60_000)
    }
    if (name === "write_file") {
      const file = inside(cwd, args.path)
      if (!file) return "refused: path is outside the project folder"
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, String(args.content ?? ""), "utf8")
      return `written ${String(args.content ?? "").length} chars`
    }
    if (name === "list_files") {
      const dir = inside(cwd, args.path || ".")
      if (!dir) return "refused: path is outside the project folder"
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .slice(0, 200)
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .join("\n")
    }
    if (name === "run_shell") {
      return await shell(String(args.command || ""), cwd)
    }
    return `unknown tool: ${name}`
  } catch (error) {
    return `tool failed: ${String(error?.message || error)}`
  }
}

/**
 * One direct chat turn (or a short tool loop). The mock test points baseUrl at
 * a local server, so the real network is never required here.
 */
export async function goChat(input) {
  const config = {
    ...readGoConfig(),
    ...(input?.model ? { model: String(input.model) } : {}),
  }
  const key = input?.apiKey ? String(input.apiKey) : config.key
  if (!key) return { ok: false, error: "key-required" }
  const sessionId = String(input?.sessionId || `ses_studio_${randomBytes(8).toString("hex")}`)
  const cwdValue = input?.cwd && fs.existsSync(String(input.cwd)) ? path.resolve(String(input.cwd)) : process.cwd()
  const history = Array.isArray(input?.messages) ? input.messages : []
  const messages =
    history.length > 0
      ? [...history]
      : [
          {
            role: "system",
            content:
              "You are a careful coding assistant working inside a project folder. Use tools when needed and keep answers short.",
          },
          { role: "user", content: String(input?.prompt || "") },
        ]
  if (history.length === 0 && !String(input?.prompt || "").trim()) return { ok: false, error: "prompt-required" }

  const steps = []
  let usageTotal = 0
  const toolTurns = input?.tools === false ? 0 : Math.min(8, Math.max(1, Number(input?.maxSteps) || 6))
  for (let step = 0; step < toolTurns + 1; step += 1) {
    let response
    try {
      response = await fetch(`${config.baseUrl}/openai/v1/chat/completions`, {
        method: "POST",
        headers: headers({ ...config, key }, sessionId),
        body: JSON.stringify({
          model: config.model,
          messages,
          ...(toolTurns > 0 && step < toolTurns ? { tools: GO_TOOLS, tool_choice: "auto" } : {}),
          stream: false,
        }),
        signal: AbortSignal.timeout(60_000),
      })
    } catch (error) {
      return { ok: false, error: `network: ${String(error?.message || error)}`, sessionId, steps }
    }
    const text = await response.text()
    let data = null
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
    if (!response.ok) {
      return {
        ok: false,
        error: `${response.status}: ${data?.error?.message || data?.error || text.slice(0, 200)}`,
        sessionId,
        steps,
      }
    }
    const message = data?.choices?.[0]?.message ?? {}
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls : []
    usageTotal += Number(data?.usage?.total_tokens) || 0
    if (calls.length > 0) {
      messages.push({ role: "assistant", content: message.content ?? "", tool_calls: calls })
      for (const call of calls) {
        const result = await runTool(call, cwdValue)
        steps.push({ tool: call?.function?.name, args: call?.function?.arguments, result: result.slice(0, 400) })
        messages.push({ role: "tool", tool_call_id: call.id, content: result })
      }
      continue
    }
    return {
      ok: true,
      reply: String(message.content ?? ""),
      sessionId,
      steps,
      tokens: usageTotal,
      billing: data?.usage?.opencode?.billing_source ?? null,
      messages,
    }
  }
  return { ok: false, error: "too-many-steps", sessionId, steps }
}
