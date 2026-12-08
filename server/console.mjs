import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { createRequire } from "node:module"
import path from "node:path"

const require = createRequire(import.meta.url)

/**
 * A real terminal for the studio: node-pty gives a TTY (interactive prompts,
 * colours, resize), and the raw stream is polled by the panel's xterm.js view.
 * When the native module is missing the same panel falls back to a plain shell
 * with line-buffered output, so the feature never blocks the app.
 */

const MAX_RAW = 300_000
const MAX_LINES = 4000
const MAX_SHELLS = 4
const IDLE_MS = 30 * 60 * 1000

const shells = new Map()

function loadPty() {
  const candidates = []
  // Packaged app: electron-builder copies node-pty outside the asar.
  if (typeof process.resourcesPath === "string") candidates.push(path.join(process.resourcesPath, "node-pty"))
  candidates.push("node-pty")
  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch {
      /* try the next location */
    }
  }
  return null
}

const ptyLib = loadPty()

const utf8Strict = new TextDecoder("utf-8", { fatal: true })
const cp866 = new TextDecoder("ibm866")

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

function appendRaw(state, text) {
  state.raw += text
  if (state.raw.length > MAX_RAW) {
    const drop = state.raw.length - MAX_RAW
    state.raw = state.raw.slice(drop)
    state.rawOffset += drop
  }
}

export function startShell({ cwd }) {
  if (shells.size >= MAX_SHELLS) {
    const oldest = [...shells.values()].sort((a, b) => a.touched - b.touched)[0]
    if (oldest) stopShell(oldest.id)
  }

  const id = randomBytes(9).toString("hex")
  const isWindows = process.platform === "win32"
  const shellPath = isWindows ? process.env.ComSpec || "cmd.exe" : process.env.SHELL || "/bin/sh"
  const env = { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", GIT_PAGER: "cat", PAGER: "cat" }

  const state = {
    id,
    proc: null,
    cwd,
    shell: shellPath,
    mode: "lines",
    lines: [],
    next: 1,
    tail: "",
    pending: Buffer.alloc(0),
    raw: "",
    rawOffset: 0,
    status: "running",
    startedAt: Date.now(),
    touched: Date.now(),
  }

  if (ptyLib) {
    try {
      const pty = ptyLib.spawn(shellPath, [], {
        name: "xterm-256color",
        cols: 120,
        rows: 32,
        cwd,
        env,
        // The bundled conpty.dll kills the session without the console-list
        // helper agent, which fails with AttachConsole in a hidden process.
        useConptyDll: true,
      })
      state.proc = pty
      state.mode = "pty"
      pty.onData((data) => appendRaw(state, data))
      pty.onExit(({ exitCode, signal }) => {
        state.status = `exited ${signal || exitCode || 0}`
        state.proc = null
      })
      shells.set(id, state)
      return { id, shell: shellPath, cwd, pty: true }
    } catch {
      /* fall through to the plain shell */
    }
  }

  const proc = spawn(shellPath, [], { cwd, windowsHide: true, env: { ...env, TERM: "dumb" } })
  state.proc = proc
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
  return { id, shell: shellPath, cwd, pty: false }
}

export function writeShell(id, text, raw = false) {
  const state = shells.get(id)
  if (!state?.proc) return { ok: false, error: "console is not running" }
  state.touched = Date.now()
  if (state.mode === "pty") {
    state.proc.write(text)
    return { ok: true }
  }
  if (raw) return { ok: false, error: "raw input needs a pty" }
  state.proc.stdin.write(`${text}\r\n`)
  return { ok: true }
}

export function resizeShell(id, cols, rows) {
  const state = shells.get(id)
  if (state?.mode !== "pty" || !state.proc) return { ok: false }
  try {
    state.proc.resize(Math.max(20, Math.min(400, cols)), Math.max(4, Math.min(200, rows)))
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

export function readShell(id, since = 0, raw = false) {
  const state = shells.get(id)
  if (!state) return null
  state.touched = Date.now()
  if (state.mode === "pty" || raw) {
    const from = Math.max(0, since - state.rawOffset)
    return {
      mode: state.mode,
      chunk: state.raw.slice(from),
      offset: state.rawOffset + state.raw.length,
      status: state.status,
      tail: "",
      cwd: state.cwd,
    }
  }
  return {
    mode: "lines",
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
