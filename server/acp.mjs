import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

/**
 * A small Agent Client Protocol client: enough to start an ACP agent process,
 * open a session and send a prompt. It speaks newline-delimited JSON-RPC 2.0
 * over stdio, which is what opencode acp, codex-acp and claude-agent-acp use.
 */

const sessions = new Map()
let counter = 0

function pathCommands() {
  const list = []
  const seen = new Set()
  const exts = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""]
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    if (!directory) continue
    for (const name of ["codex-acp", "claude-agent-acp", "gemini", "vibe-acp"]) {
      for (const ext of exts) {
        const file = path.join(directory, name + ext)
        const key = file.toLowerCase()
        if (seen.has(key)) continue
        try {
          if (fs.existsSync(file) && fs.statSync(file).isFile()) {
            seen.add(key)
            list.push({ id: name, label: name, command: file, args: [] })
            break
          }
        } catch {
          /* skip unreadable path entries */
        }
      }
    }
  }
  return list
}

export function listAcpAgents(opencodeCli) {
  const agents = []
  if (opencodeCli && fs.existsSync(opencodeCli)) {
    agents.push({ id: "opencode", label: "OpenCode", command: opencodeCli, args: ["acp"], installed: true })
  }
  for (const item of pathCommands()) {
    if (!agents.some((agent) => agent.id === item.id)) agents.push({ ...item, installed: true })
  }
  const known = [
    { id: "codex-acp", label: "Codex (adapter codex-acp)", command: "codex-acp", args: [] },
    { id: "claude-agent-acp", label: "Claude Agent (adapter claude-agent-acp)", command: "claude-agent-acp", args: [] },
  ]
  for (const item of known) {
    if (!agents.some((agent) => agent.id === item.id)) agents.push({ ...item, installed: false })
  }
  return agents
}

function startProcess(command, args, cwd) {
  const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(command)
  const child = spawn(command, args, { cwd, windowsHide: true, shell, stdio: ["pipe", "pipe", "pipe"] })
  const state = {
    child,
    buffer: "",
    stderr: "",
    pending: new Map(),
    updates: [],
    sessionId: null,
    closed: false,
    nextId: 1,
    init: null,
  }
  const settleAll = (error) => {
    for (const entry of state.pending.values()) entry.reject(error)
    state.pending.clear()
  }
  child.stdout.setEncoding("utf8")
  child.stdout.on("data", (chunk) => {
    state.buffer += chunk
    let index
    while ((index = state.buffer.indexOf("\n")) >= 0) {
      const line = state.buffer.slice(0, index).trim()
      state.buffer = state.buffer.slice(index + 1)
      if (!line) continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      if (message.id !== undefined && state.pending.has(message.id)) {
        const entry = state.pending.get(message.id)
        state.pending.delete(message.id)
        clearTimeout(entry.timer)
        if (message.error) entry.reject(new Error(message.error.message || JSON.stringify(message.error)))
        else entry.resolve(message.result ?? {})
      } else if (message.method === "session/update") {
        state.updates.push(message.params?.update ?? message.params ?? {})
      } else if (message.method && message.id !== undefined) {
        // The client side has no methods the agents need to call; answer politely.
        write(state, { jsonrpc: "2.0", id: message.id, result: {} })
      }
    }
  })
  child.stderr.setEncoding("utf8")
  child.stderr.on("data", (chunk) => {
    state.stderr = `${state.stderr}${chunk}`.slice(-4000)
  })
  child.on("error", (error) => {
    state.closed = true
    settleAll(error)
  })
  child.on("exit", (code) => {
    state.closed = true
    settleAll(new Error(`agent exited (${code ?? "?"}) ${state.stderr.slice(-300)}`))
  })
  return state
}

function write(state, payload) {
  if (state.closed || !state.child.stdin.writable) return
  state.child.stdin.write(`${JSON.stringify(payload)}\n`)
}

function rpc(state, method, params, timeout = 60_000) {
  return new Promise((resolve, reject) => {
    if (state.closed) return reject(new Error("agent is not running"))
    const id = state.nextId++
    const timer = setTimeout(() => {
      state.pending.delete(id)
      reject(new Error(`ACP timeout: ${method}`))
    }, timeout)
    state.pending.set(id, { resolve, reject, timer })
    write(state, { jsonrpc: "2.0", id, method, params })
  })
}

export async function startAcp({ command, args = [], cwd, env } = {}) {
  if (!command) return { ok: false, error: "command-required" }
  const workdir = cwd && fs.existsSync(String(cwd)) ? path.resolve(String(cwd)) : process.cwd()
  let state
  try {
    state = startProcess(String(command), Array.isArray(args) ? args.map(String) : [], workdir)
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
  try {
    const init = await rpc(state, "initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: "opencode-studio", version: "1.7.0" },
    })
    state.init = init
    if (env && typeof env === "object") {
      // env is accepted for parity with CLI args; child env stays inherited.
      void env
    }
    const created = await rpc(state, "session/new", { cwd: workdir, mcpServers: [] })
    state.sessionId = created?.sessionId ?? created?.session?.id ?? null
    if (!state.sessionId) throw new Error("agent did not return a session id")
    const id = `acp_${Date.now().toString(36)}_${++counter}`
    sessions.set(id, state)
    return {
      ok: true,
      id,
      sessionId: state.sessionId,
      cwd: workdir,
      agent: init?.agentInfo ?? init?.serverInfo ?? null,
      capabilities: init?.agentCapabilities ?? null,
    }
  } catch (error) {
    try {
      state.child.kill()
    } catch {
      /* already gone */
    }
    return { ok: false, error: String(error?.message || error) }
  }
}

function collectText(updates) {
  const texts = []
  for (const update of updates) {
    const kind = update?.sessionUpdate
    if (kind === "agent_message_chunk" || kind === "agent_message") {
      const content = update?.content ?? update?.message?.content ?? update?.content?.content
      if (typeof content === "string") texts.push(content)
      else if (content?.type === "text" && typeof content.text === "string") texts.push(content.text)
      else if (Array.isArray(content)) {
        for (const part of content) if (typeof part?.text === "string") texts.push(part.text)
      }
    }
  }
  return texts.join("")
}

export async function promptAcp({ id, text, timeout = 90_000 } = {}) {
  const state = sessions.get(String(id || ""))
  if (!state) return { ok: false, error: "unknown-acp-session" }
  if (!String(text || "").trim()) return { ok: false, error: "prompt-required" }
  state.updates = []
  try {
    const result = await rpc(
      state,
      "session/prompt",
      { sessionId: state.sessionId, prompt: [{ type: "text", text: String(text) }] },
      Math.min(120_000, Math.max(1000, Number(timeout) || 90_000)),
    )
    return {
      ok: true,
      stopReason: result?.stopReason ?? null,
      text: collectText(state.updates),
      updates: state.updates.slice(-40),
    }
  } catch (error) {
    return { ok: false, error: String(error?.message || error), updates: state.updates.slice(-10) }
  }
}

export function stopAcp(id) {
  const key = String(id || "")
  const state = sessions.get(key)
  if (!state) return { ok: false, error: "unknown-acp-session" }
  sessions.delete(key)
  try {
    state.child.kill()
  } catch {
    /* already gone */
  }
  return { ok: true }
}

export function stopAllAcp() {
  for (const id of [...sessions.keys()]) stopAcp(id)
}
