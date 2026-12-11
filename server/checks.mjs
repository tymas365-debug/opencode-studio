import fs from "node:fs"
import path from "node:path"
import { execFile } from "node:child_process"

/**
 * Local checks: run the project's own npm scripts and show the tail of the
 * output, so a failed test can go to the agent in one click.
 *
 * Only scripts that exist in this folder's package.json can be started — the
 * route cannot run arbitrary commands.
 */

const CHECK_NAMES = ["test", "lint", "typecheck", "check", "build"]
const MAX_OUTPUT = 6000
const TIMEOUT = 5 * 60 * 1000
const NPM = process.platform === "win32" ? "npm.cmd" : "npm"

function readScripts(cwd) {
  try {
    const raw = fs.readFileSync(path.join(cwd, "package.json"), "utf8")
    const parsed = JSON.parse(raw)
    const scripts = parsed?.scripts
    return scripts && typeof scripts === "object" ? scripts : {}
  } catch {
    return null
  }
}

/** The checks this project actually has, in a stable order. */
export function detectChecks(cwd) {
  const scripts = readScripts(cwd)
  if (!scripts) return { ok: false, error: "no-package-json", checks: [] }
  const checks = CHECK_NAMES.filter((name) => typeof scripts[name] === "string").map((name) => ({
    name,
    script: String(scripts[name]).slice(0, 400),
  }))
  return { ok: true, checks }
}

export function runCheck(cwd, name) {
  return new Promise((resolve) => {
    const scripts = readScripts(cwd)
    if (!scripts) return resolve({ ok: false, error: "no-package-json" })
    // Only the known check names run: the route never becomes a shell for
    // arbitrary scripts that a project may carry.
    if (!CHECK_NAMES.includes(name) || typeof scripts[name] !== "string") {
      return resolve({ ok: false, error: "unknown-check" })
    }

    const started = Date.now()
    // npm is a .cmd shim on Windows, which execFile cannot start directly.
    const file = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : NPM
    const args =
      process.platform === "win32" ? ["/d", "/s", "/c", `npm run ${name} --silent`] : ["run", name, "--silent"]
    execFile(
      file,
      args,
      { cwd, windowsHide: true, timeout: TIMEOUT, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const output = `${stdout || ""}${stderr || ""}`.trim()
        resolve({
          ok: !error,
          code: error?.code ?? 0,
          ms: Date.now() - started,
          output: output.slice(-MAX_OUTPUT),
        })
      },
    )
  })
}
