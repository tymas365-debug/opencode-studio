import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"

/**
 * A plain console for the studio: one persistent shell per tab, standard streams
 * piped to a ring buffer the UI polls. It is deliberately not a pty — no native
 * module, works in both the CLI server and Electron. Commands and long-running
 * jobs work; full-screen TUI programs need a real terminal and say so.
 */

const MAX_LINES = 4000
const MAX_SHELLS = 4
const IDLE_MS = 30 * 60 * 1000

const shells = new Map()

const utf8Strict = new TextDecoder("utf-8", { fatal: true })
const cp866 = new TextDecoder("ibm866")

/**
 * Windows shells still speak cp866 for their own messages while most modern CLI
 * tools emit UTF-8. Try UTF-8 first and fall back per line, so a `cmd` banner and
 * `node` output can share one buffer without turning into `?`.
 */
function decodeLine(bytes) {
  try {
    return utf8Strict.decode(bytes)
  } catch {
    return cp866.decode(bytes)
  }
}

function stripAnsi(text) {
  return text
    .replace(/\u001b\][^\u0007]*\u0007/g, "")
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\u001b[@-_]/g, "")
}

function pushText(state, chunk) {
  state.pending = Buffer.concat([state.pending, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))])
  let index = state.pending.indexOf(0x0a)
  while (index >= 0) {
    const raw = state.pending.subarray(0, index)
    state.pending = state.pending.subarray(index + 1)
    const text = stripAnsi(decodeLine(raw).replace(/\r/g, ""))
    state.lines.push({ n: state.next++, text })
    index = state.pending.indexOf(0x0a)
  }
  state.tail = state.pending.length ? stripAnsi(decodeLine(state.pending).replace(/\r/g, "")) : ""
  if (state.lines.length > MAX_LINES) state.lines.splice(0, state.lines.length - MAX_LINES)
}

export function startShell({ cwd }) {
  // Old shells are cheap but not free; four open tabs are plenty.
  if (shells.size >= MAX_SHELLS) {
    const oldest = [...shells.values()].sort((a, b) => a.touched - b.touched)[0]
    if (oldest) stopShell(oldest.id)
  }

  const id = randomBytes(9).toString("hex")
  const isWindows = process.platform === "win32"
  const shellPath = isWindows ? process.env.ComSpec || "cmd.exe" : process.env.SHELL || "/bin/sh"
  const proc = spawn(shellPath, [], {
    cwd,
    windowsHide: true,
    env: { ...process.env, TERM: "dumb", GIT_PAGER: "cat", PAGER: "cat" },
  })

  const state = {
    id,
    proc,
    cwd,
    shell: shellPath,
    lines: [],
    next: 1,
    tail: "",
    pending: Buffer.alloc(0),
    status: "running",
    startedAt: Date.now(),
    touched: Date.now(),
  }

  proc.stdout.on("data", (chunk) => pushText(state, chunk))
  proc.stderr.on("data", (chunk) => pushText(state, chunk))
  proc.on("error", (error) => {
    state.status = "failed"
    pushText(state, `\n${error?.message || error}\n`)
  })
  proc.on("exit", (code, signal) => {
    state.status = `exited ${signal || code || 0}`
    if (state.pending.length) {
      state.lines.push({ n: state.next++, text: stripAnsi(decodeLine(state.pending)) })
      state.pending = Buffer.alloc(0)
      state.tail = ""
    }
    state.proc = null
  })

  shells.set(id, state)
  return { id, shell: shellPath, cwd }
}

export function writeShell(id, text) {
  const state = shells.get(id)
  if (!state?.proc) return { ok: false, error: "console is not running" }
  state.touched = Date.now()
  state.proc.stdin.write(`${text}\r\n`)
  return { ok: true }
}

export function readShell(id, since = 0) {
  const state = shells.get(id)
  if (!state) return null
  state.touched = Date.now()
  return {
    lines: state.lines.filter((line) => line.n >= since),
    next: state.next,
    status: state.status,
    tail: state.tail,
    cwd: state.cwd,
  }
}

export function stopShell(id) {
  const state = shells.get(id)
  if (!state) return { ok: false }
  state.touched = Date.now()
  try {
    state.proc?.stdin?.end()
    state.proc?.kill()
  } catch {
    /* already gone */
  }
  shells.delete(id)
  return { ok: true }
}

setInterval(() => {
  const now = Date.now()
  for (const state of shells.values()) {
    if (now - state.touched > IDLE_MS) stopShell(state.id)
  }
}, 60_000).unref?.()
