import fsp from "node:fs/promises"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"

/**
 * Isolated copies of a project for a multi-model run.
 *
 * A run sends one prompt to two or three models. If they all write into the
 * same folder they overwrite each other, so every session of a run gets its
 * own copy:
 *
 *   worktree          git project, clean tree   -> `git worktree add`
 *                       cheap, diffs keep working, the agent sees HEAD
 *   worktree+overlay  git project, dirty tree   -> worktree + the exact working
 *                       state (patch + untracked and ignored files), so the
 *                       agent sees uncommitted work and diffs still work
 *   copy              no git, no commit, or a patch that refused to apply
 *                       -> full copy of the folder, `.git` included so diffs
 *                       keep working
 *
 * Copies are never deleted implicitly: the agent's work lives there. The user
 * removes one by hand or accepts the offer for copies older than a day.
 */

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "release",
  "test-results",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".turbo",
  ".cache",
  ".idea",
  ".vs",
])

/** Larger copies are not deleted on their own: only offered at startup. */
const STALE_MS = 24 * 60 * 60 * 1000
const STALE_LIMIT = 6

/** A copy keeps `.git` on purpose: without it the diff view of that session is empty. */
const COPY_SKIP = new Set([...SKIP_DIRS].filter((name) => name !== ".git"))

function baseDir() {
  if (process.env.STUDIO_RUNS_DIR) return path.resolve(process.env.STUDIO_RUNS_DIR)
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "opencode-studio", "runs")
  }
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "opencode-studio", "runs")
}

export function runsRoot() {
  return baseDir()
}

function registryFile() {
  return path.join(runsRoot(), "registry.json")
}

function readRegistry() {
  try {
    const value = JSON.parse(fs.readFileSync(registryFile(), "utf8"))
    if (value && Array.isArray(value.runs)) return { version: 1, runs: value.runs }
  } catch {
    /* first run or a corrupt file: an empty registry is safer than a crash */
  }
  return { version: 1, runs: [] }
}

function writeRegistry(value) {
  fs.mkdirSync(runsRoot(), { recursive: true })
  fs.writeFileSync(registryFile(), JSON.stringify(value, null, 2), "utf8")
}

function git(args, cwd, timeout = 60_000) {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ""), stderr: String(stderr || ""), code: error?.code ?? 0 })
    })
  })
}

function slug(value) {
  const text = String(value || "project")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
  return (text || "project").slice(0, 40)
}

function isInside(child, parent) {
  const relative = path.relative(path.resolve(parent), path.resolve(child))
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative)
}

async function repoState(directory) {
  const inside = await git(["rev-parse", "--is-inside-work-tree"], directory, 15_000)
  if (!inside.ok || inside.stdout.trim() !== "true") return { git: false, clean: false, top: null, head: null }
  const top = (await git(["rev-parse", "--show-toplevel"], directory, 15_000)).stdout.trim() || directory
  const head = await git(["rev-parse", "--verify", "HEAD"], directory, 15_000)
  const status = await git(["status", "--porcelain"], directory, 20_000)
  const dirty = status.stdout.split(/\r?\n/).filter(Boolean).length
  return { git: true, clean: dirty === 0, top, head: head.ok ? head.stdout.trim() : null }
}

async function applyWorkingState({ top, target }) {
  // A failed overlay is not fatal: the caller falls back to a plain copy.
  const patch = await git(["diff", "HEAD", "--binary", "--no-color"], top, 60_000)
  if (patch.ok && patch.stdout.trim()) {
    const file = path.join(os.tmpdir(), `studio-overlay-${randomBytes(4).toString("hex")}.patch`)
    try {
      await fsp.writeFile(file, patch.stdout, "utf8")
      const applied = await git(["apply", "--whitespace=nowarn", file], target, 60_000)
      if (!applied.ok) return false
    } finally {
      await fsp.rm(file, { force: true }).catch(() => undefined)
    }
  }

  // Untracked files are the user's new work; ignored ones are `.env` and local
  // config. Ignored directories are collapsed, so `node_modules` is never walked.
  const names = new Set()
  for (const args of [
    ["ls-files", "--others", "--exclude-standard", "-z"],
    ["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--directory"],
  ]) {
    const listed = await git(args, top, 60_000)
    if (!listed.ok) continue
    for (const entry of listed.stdout.split("\0")) {
      const value = entry.trim()
      if (!value) continue
      const first = value.split(/[\\/]/)[0]
      if (SKIP_DIRS.has(first)) continue
      names.add(value.replace(/\/$/, ""))
    }
  }
  for (const name of names) {
    const from = path.join(top, name)
    const to = path.join(target, name)
    try {
      const stat = await fsp.stat(from)
      await fsp.mkdir(path.dirname(to), { recursive: true })
      if (stat.isDirectory()) await fsp.cp(from, to, { recursive: true, force: true })
      else await fsp.copyFile(from, to)
    } catch {
      /* one unreadable file must not lose the whole snapshot */
    }
  }
  return true
}

/** Long installs are the norm, so the copy borrows the original instead of duplicating it. */
async function linkModules(sourceTop, targetTop) {
  const from = path.join(sourceTop, "node_modules")
  const to = path.join(targetTop, "node_modules")
  try {
    if (!fs.existsSync(from) || fs.existsSync(to)) return false
    await fsp.symlink(from, to, process.platform === "win32" ? "junction" : "dir")
    return true
  } catch {
    return false
  }
}

async function copyTree(source, target) {
  await fsp.cp(source, target, {
    recursive: true,
    force: true,
    filter: (entry) => entry === source || !COPY_SKIP.has(path.basename(entry)),
  })
}

function sessionPath(target, top, directory) {
  const relative = path.relative(top, directory)
  return relative && !relative.startsWith("..") ? path.join(target, relative) : target
}

function decorate(run) {
  let exists = false
  try {
    exists = fs.existsSync(run.root) && fs.statSync(run.root).isDirectory()
  } catch {
    exists = false
  }
  return { ...run, exists, stale: !exists || Date.now() - run.createdAt > STALE_MS }
}

export function listIsolated() {
  const registry = readRegistry()
  const runs = registry.runs.map(decorate)
  return {
    root: runsRoot(),
    runs,
    stale: runs.filter((run) => run.exists === false || run.stale).slice(0, STALE_LIMIT),
  }
}

export function getIsolated(id) {
  return readRegistry().runs.find((run) => run.id === id) || null
}

export async function createIsolated({ directory }) {
  const source = path.resolve(String(directory || ""))
  let stat = null
  try {
    stat = await fsp.stat(source)
  } catch {
    stat = null
  }
  if (!stat?.isDirectory()) throw new Error("папка проекта не найдена")

  await fsp.mkdir(runsRoot(), { recursive: true })
  const id = `${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`
  const target = path.join(runsRoot(), `${slug(path.basename(source))}-${id}`)
  const repo = await repoState(source)

  let run = null

  if (repo.git && repo.head) {
    const branch = `studio/run-${id}`
    const added = await git(["worktree", "add", "-b", branch, target, repo.head], repo.top, 120_000)
    if (added.ok) {
      const overlay = repo.clean ? true : await applyWorkingState({ top: repo.top, target })
      if (overlay) {
        await linkModules(repo.top, target)
        run = {
          id,
          root: target,
          repoRoot: repo.top,
          path: sessionPath(target, repo.top, source),
          mode: repo.clean ? "worktree" : "worktree+overlay",
          branch,
          source,
          createdAt: Date.now(),
        }
      } else {
        await git(["worktree", "remove", "--force", target], repo.top, 60_000)
        await git(["branch", "-D", branch], repo.top, 20_000)
        await fsp.rm(target, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  }

  if (!run) {
    await copyTree(source, target)
    await linkModules(source, target)
    run = {
      id,
      root: target,
      repoRoot: repo.git ? repo.top : null,
      path: target,
      mode: "copy",
      branch: null,
      source,
      createdAt: Date.now(),
    }
  }

  // A fresh copy gets the local secrets file too: tests and dev servers need it,
  // and the project's `.env` is deliberately not tracked by git.
  for (const name of [".env", ".env.local"]) {
    try {
      await fsp.access(path.join(source, name))
      if (fs.existsSync(path.join(target, name))) continue
      await fsp.copyFile(path.join(source, name), path.join(target, name))
    } catch {
      /* no such file or already copied */
    }
  }

  const registry = readRegistry()
  registry.runs = [...registry.runs.filter((item) => item.id !== id), run]
  writeRegistry(registry)
  return decorate(run)
}

async function drop(run) {
  // `git worktree remove` empties the folder but leaves it behind: the shared
  // `node_modules` junction is not something git will unlink.
  if (run.mode !== "copy" && run.repoRoot) {
    await git(["worktree", "remove", "--force", run.root], run.repoRoot, 60_000)
    if (run.branch) await git(["branch", "-D", run.branch], run.repoRoot, 20_000)
    await git(["worktree", "prune"], run.repoRoot, 20_000)
  }
  // Only folders this module owns are ever removed.
  if (isInside(run.root, runsRoot())) {
    await fsp.rm(run.root, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function removeIsolated(id) {
  const registry = readRegistry()
  const run = registry.runs.find((item) => item.id === id)
  if (!run) return { ok: false, error: "unknown-copy" }
  // The registry lives in this module's own folder; anything else is refused.
  if (!isInside(run.root, runsRoot())) return { ok: false, error: "outside-runs-root" }
  await drop(run)
  registry.runs = registry.runs.filter((item) => item.id !== id)
  writeRegistry(registry)
  return { ok: true, id }
}

/** Copies older than a day or already missing from disk. */
export async function sweepIsolated({ all = false } = {}) {
  const registry = readRegistry()
  const doomed = registry.runs.filter((run) => {
    if (all) return true
    const alive = fs.existsSync(run.root)
    return !alive || Date.now() - run.createdAt > STALE_MS
  })
  for (const run of doomed) await drop(run)
  if (doomed.length) {
    const gone = new Set(doomed.map((run) => run.id))
    registry.runs = registry.runs.filter((run) => !gone.has(run.id))
    writeRegistry(registry)
  }
  return { ok: true, removed: doomed.map((run) => run.id) }
}

/** Where the copy's files belong in the real project. */
function projectRoot(run) {
  return run.mode === "copy" ? run.source : run.repoRoot || run.source
}

/**
 * What the agent changed inside the copy, relative to the project root.
 * Both copy modes keep `.git`, so one command answers for both.
 */
export async function copyChanges(id) {
  const run = getIsolated(id)
  if (!run) return { ok: false, error: "unknown-copy" }
  const root = projectRoot(run)
  const status = await git(["status", "--porcelain"], run.root, 30_000)
  if (!status.ok) return { ok: false, error: "git-status-failed" }
  const files = status.stdout
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 3)
    .map((line) => {
      const code = line.slice(0, 2).trim()
      const raw = line.slice(3)
      // Renames read "old -> new": the destination is what matters.
      const path = raw.includes(" -> ") ? raw.split(" -> ")[1] : raw
      return { path, status: code === "??" ? "A" : code.includes("D") ? "D" : code.includes("A") ? "A" : "M" }
    })
  return { ok: true, root, project: root, mode: run.mode, files }
}

/** Copies the chosen files from the copy into the project. Deletions are not applied. */
export async function applyChanges(id, paths) {
  const run = getIsolated(id)
  if (!run) return { ok: false, error: "unknown-copy" }
  const wanted = Array.isArray(paths) ? paths.map(String).filter(Boolean) : []
  if (!wanted.length) return { ok: false, error: "nothing-to-apply" }

  const from = run.root
  const to = projectRoot(run)
  const copied = []
  const skipped = []

  for (const relative of wanted) {
    // A copy is untrusted input: never let ".." reach outside the two roots.
    const source = path.resolve(from, relative)
    const target = path.resolve(to, relative)
    if (!isInside(source, from) || !isInside(target, to)) {
      skipped.push(relative)
      continue
    }
    try {
      await fsp.mkdir(path.dirname(target), { recursive: true })
      await fsp.copyFile(source, target)
      copied.push(relative)
    } catch {
      skipped.push(relative)
    }
  }

  return { ok: copied.length > 0, copied, skipped }
}

export async function openIsolated(id) {  const run = getIsolated(id)
  if (!run || !isInside(run.root, runsRoot())) return { ok: false, error: "unknown-copy" }
  const target = fs.existsSync(run.path) ? run.path : run.root
  const command = process.platform === "win32" ? "explorer" : process.platform === "darwin" ? "open" : "xdg-open"
  try {
    // `explorer` exits with 1 even when it succeeds, so the result is ignored.
    execFile(command, [target], { windowsHide: true }, () => undefined)
    return { ok: true, path: target }
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
}
