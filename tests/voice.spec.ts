import { test, expect, type Page } from "@playwright/test"
import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { primeStorage, readToken } from "./helpers"

/**
 * Voice as a scenario, not a checkbox: the gist instead of a wall of text, a key
 * that works without hunting for the window, and silence the moment the user
 * starts typing.
 */

const LONG =
  "# Итог\n\n" +
  "Первое предложение про дело. ".repeat(40) +
  "\n\n```js\nconst secret = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n"

/** Three seconds of silence: enough for a player to be "speaking". */
function silentWav(): string {
  const rate = 8000
  const seconds = 3
  const samples = rate * seconds
  const buffer = Buffer.alloc(44 + samples)
  buffer.write("RIFF", 0)
  buffer.writeUInt32LE(36 + samples, 4)
  buffer.write("WAVE", 8)
  buffer.write("fmt ", 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24)
  buffer.writeUInt32LE(rate, 28)
  buffer.writeUInt16LE(1, 32)
  buffer.writeUInt16LE(8, 34)
  buffer.write("data", 36)
  buffer.writeUInt32LE(samples, 40)
  buffer.fill(128, 44)
  return `data:audio/wav;base64,${buffer.toString("base64")}`
}

async function mockSpeech(page: Page) {
  await page.route("**/local/voice/speak", (route) => route.fulfill({ json: { url: silentWav(), ms: 1 } }))
  await page.route("**/local/voice/live", (route) => route.fulfill({ json: { ok: true } }))
}

test.describe("voice scenarios", () => {
  test("the gist drops code, tables and links and says the rest is on screen", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }

    const summary = (await (
      await request.post("/local/voice/prepare", { headers, data: { text: LONG, mode: "summary" } })
    ).json()) as { text: string; truncated: boolean; chars: number }

    expect(summary.truncated).toBe(true)
    expect(summary.text.length).toBeLessThanOrEqual(601)
    expect(summary.text).not.toContain("```")
    expect(summary.text).not.toContain("const secret")
    expect(summary.text).not.toContain("| 1 | 2 |")
    // Cutting happens on a sentence boundary, not in the middle of a word.
    expect(summary.text.endsWith(".")).toBe(true)

    const full = (await (
      await request.post("/local/voice/prepare", { headers, data: { text: LONG, mode: "full" } })
    ).json()) as { text: string; truncated: boolean }

    expect(full.truncated).toBe(false)
    expect(full.text).toBe(LONG)
  })

  test("the gist switch is on by default and remembers being turned off", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    const gist = page.getByRole("switch", { name: "Read only the gist" })
    await expect(gist).toHaveAttribute("aria-checked", "true")
    await gist.click()
    await expect(gist).toHaveAttribute("aria-checked", "false")
    expect(await page.evaluate(() => window.localStorage.getItem("ocstudio.speechMode"))).toBe("full")
  })

  test("a browser explains that the global key only works in the app", async ({ page }) => {
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    await expect(page.getByRole("switch", { name: "Global dictation key" })).toHaveAttribute("aria-checked", "true")
    await expect(page.getByText(/in a browser it works only while the window is open/)).toBeVisible()
  })

  test("typing stops the reading instead of talking over it", async ({ page }) => {
    await mockSpeech(page)
    await primeStorage(page, { "ocstudio.lang": "en", "ocstudio.voiceEngine": "piper" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Settings"]').click()

    const play = page.getByRole("button", { name: "Hear the voice" })
    await play.click()
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible()

    // A real keystroke in a field, not a programmatic value change.
    await page.getByRole("textbox").first().pressSequentially("a")

    await expect(play).toBeVisible({ timeout: 5000 })
  })

  test("the stop route kills the cloud narrator it started", async () => {
    // End to end without sound: a fake narrator stands in for live_read.py and
    // spawns its own player, exactly like the real one does.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-narrator-"))
    const pidFile = path.join(dir, "player.pid")
    const dummy = path.join(dir, "dummy.mjs")
    fs.writeFileSync(
      dummy,
      [
        'import { spawn } from "node:child_process"',
        'import fs from "node:fs"',
        'const player = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" })',
        "fs.writeFileSync(process.env.PID_FILE, String(player.pid))",
        "setInterval(() => {}, 1000)",
      ].join("\n"),
      "utf8",
    )

    const app = pathToFileURL(path.join(process.cwd(), "server", "app.mjs")).href
    const root = path.join(process.cwd(), "dist")
    const script = `
import fs from "node:fs"

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// The voice module reads its paths when it is imported, so the fake narrator
// must be in place before the import — not after it.
process.env.STUDIO_LIVE_PYTHON = process.execPath
process.env.STUDIO_LIVE_READ = ${JSON.stringify(dummy)}
process.env.PID_FILE = ${JSON.stringify(pidFile)}

const { createStudioServer } = await import(${JSON.stringify(app)})

const studio = createStudioServer({ root: ${JSON.stringify(root)}, port: 0, host: "127.0.0.1" })
const { url } = await studio.listen()

const html = await (await fetch(url + "/")).text()
const token = /name="studio-token" content="([^"]+)"/.exec(html)?.[1] || ""
const headers = { "x-studio-token": token, "content-type": "application/json" }

// The handler waits for the narrator to exit, so this request is left pending.
const speaking = fetch(url + "/local/voice/live", { method: "POST", headers, body: JSON.stringify({ text: "проверка" }) }).catch(() => null)

for (let attempt = 0; attempt < 80 && !fs.existsSync(${JSON.stringify(pidFile)}); attempt += 1) await delay(100)
const started = fs.existsSync(${JSON.stringify(pidFile)})
const player = started ? Number(fs.readFileSync(${JSON.stringify(pidFile)}, "utf8")) : 0

const stopped = await (await fetch(url + "/local/voice/stop", { method: "POST", headers })).json()
await delay(1500)
const afterStop = player > 0 ? alive(player) : true

await speaking
await studio.close()
console.log(JSON.stringify({ token: Boolean(token), started, stopped, afterStop }))
process.exit(0)
`
    const scriptFile = path.join(dir, "check.mjs")
    fs.writeFileSync(scriptFile, script, "utf8")

    try {
      const output = await new Promise<string>((resolve, reject) => {
        execFile(process.execPath, [scriptFile], { cwd: process.cwd(), timeout: 60_000 }, (error, stdout) => {
          if (error) reject(error)
          else resolve(stdout.trim())
        })
      })
      const result = JSON.parse(output) as {
        token: boolean
        started: boolean
        stopped: { ok: boolean; stopped: boolean }
        afterStop: boolean
      }
      expect(result.token).toBe(true)
      expect(result.started).toBe(true)
      expect(result.stopped).toMatchObject({ ok: true, stopped: true })
      // The player started by the narrator must be gone, not stuttering along.
      expect(result.afterStop).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a narrator that outlived its launcher is found by its script name", async () => {
    // uv spawns python through a shim that can exit while the real reader keeps
    // going; then the tracked pid is stale and only the command line identifies
    // the survivor that would respawn the player.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-stale-"))
    const app = pathToFileURL(path.join(process.cwd(), "server", "app.mjs")).href
    const root = path.join(process.cwd(), "dist")

    const script = `
import { spawn } from "node:child_process"

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const { createStudioServer } = await import(${JSON.stringify(app)})
const studio = createStudioServer({ root: ${JSON.stringify(root)}, port: 0, host: "127.0.0.1" })
const { url } = await studio.listen()

const html = await (await fetch(url + "/")).text()
const token = /name="studio-token" content="([^"]+)"/.exec(html)?.[1] || ""
const headers = { "x-studio-token": token, "content-type": "application/json" }

// A reader nobody tracks: the marker in its command line is the only handle.
const orphan = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "live_read.py"], { stdio: "ignore" })
await delay(400)
const started = alive(orphan.pid)

const stopped = await (await fetch(url + "/local/voice/stop", { method: "POST", headers })).json()
await delay(1500)

console.log(JSON.stringify({ started, stopped, left: alive(orphan.pid) }))
await studio.close()
process.exit(0)
`
    const scriptFile = path.join(dir, "check.mjs")
    fs.writeFileSync(scriptFile, script, "utf8")

    try {
      const output = await new Promise<string>((resolve, reject) => {
        execFile(process.execPath, [scriptFile], { cwd: process.cwd(), timeout: 60_000 }, (error, stdout) => {
          if (error) reject(error)
          else resolve(stdout.trim())
        })
      })
      const result = JSON.parse(output) as { started: boolean; stopped: { ok: boolean; stopped: boolean }; left: boolean }
      expect(result.started).toBe(true)
      expect(result.stopped).toMatchObject({ ok: true, stopped: true })
      expect(result.left).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("stopping the narrator kills the whole process tree, not just the player", async () => {
    // The bug this guards: killing ffplay alone made python respawn a player on
    // the next audio chunk, so "stop" stuttered and kept talking.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-tree-"))
    const pidFile = path.join(dir, "grandchild.pid")
    const module = pathToFileURL(path.join(process.cwd(), "server", "proc.mjs")).href

    const script = `
import { spawn } from "node:child_process"
import fs from "node:fs"
import { killTree } from ${JSON.stringify(module)}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const parentCode = [
  'const { spawn } = require("node:child_process")',
  'const g = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" })',
  'require("node:fs").writeFileSync(process.argv[1], String(g.pid))',
  'setInterval(() => {}, 1000)',
].join("\\n")

const parent = spawn(process.execPath, ["-e", parentCode, ${JSON.stringify(pidFile)}], { stdio: "ignore" })
for (let attempt = 0; attempt < 60 && !fs.existsSync(${JSON.stringify(pidFile)}); attempt += 1) await delay(100)
const grandchild = Number(fs.readFileSync(${JSON.stringify(pidFile)}, "utf8"))
const before = alive(parent.pid) && alive(grandchild)

await killTree(parent.pid)
await delay(1200)

console.log(JSON.stringify({ before, parent: alive(parent.pid), grandchild: alive(grandchild) }))
process.exit(0)
`
    const scriptFile = path.join(dir, "check.mjs")
    fs.writeFileSync(scriptFile, script, "utf8")

    try {
      const output = await new Promise<string>((resolve, reject) => {
        execFile(process.execPath, [scriptFile], { cwd: process.cwd() }, (error, stdout) => {
          if (error) reject(error)
          else resolve(stdout.trim())
        })
      })
      const result = JSON.parse(output) as { before: boolean; parent: boolean; grandchild: boolean }
      expect(result.before).toBe(true)
      expect(result.parent).toBe(false)
      expect(result.grandchild).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})