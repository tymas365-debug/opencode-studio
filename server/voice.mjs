import { spawn, execFile } from "node:child_process"
import fs from "node:fs"
import { cpus, homedir, tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { killTree } from "./proc.mjs"

/**
 * Offline voice for OpenCode Studio.
 *
 * Everything is bundled next to the app: Piper (Russian voice) synthesises WAV
 * files, whisper.cpp transcribes them, and the browser plays the audio itself.
 * No Python, no Node scripts, no ffmpeg, no cloud calls.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const DEV_VOICE_DIR = path.join(here, "..", "vendor")
const TMP = path.join(tmpdir(), "opencode", "ocstudio", "voice")
const MAX_TEXT = 6000
const CHUNK_LIMIT = 280
const THREADS = Math.max(2, Math.min(16, cpus().length))

/** Gemini Live narrator: reads text verbatim without spending the TTS quota. */
const LIVE_READ = process.env.STUDIO_LIVE_READ || path.join(homedir(), "tools", "live_read.py")
const LIVE_PYTHON =
  process.env.STUDIO_LIVE_PYTHON ||
  path.join(homedir(), "AppData", "Roaming", "uv", "tools", "whisper-ctranslate2", "Scripts", "python.exe")

/** Resolved per request: Electron sets STUDIO_VOICE_DIR before the server starts. */
function voicePaths() {
  const dir = process.env.STUDIO_VOICE_DIR || DEV_VOICE_DIR
  return {
    piper: path.join(dir, "piper", "piper.exe"),
    piperModel: path.join(dir, "piper", "voices", "ru_RU-dmitri-medium.onnx"),
    whisper: path.join(dir, "whisper", "whisper-cli.exe"),
    whisperModel: path.join(dir, "whisper", "ggml-small-q5_1.bin"),
  }
}

function reply(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(JSON.stringify(payload))
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on("data", (chunk) => {
      total += chunk.length
      if (total > limit) {
        reject(new Error("payload too large"))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks)))
    req.on("error", reject)
  })
}

async function readJson(req) {
  const body = await readBody(req, 64 * 1024)
  if (!body.length) return {}
  try {
    return JSON.parse(body.toString("utf8"))
  } catch {
    return {}
  }
}

/** Split long text into sentence-sized chunks so speech starts before the whole answer is synthesised. */
export function splitSpeech(text, limit = CHUNK_LIMIT) {
  const clean = String(text).replace(/\s+/g, " ").trim()
  if (!clean) return []
  const sentences = clean.match(/[^.!?…]+[.!?…]?/g) ?? [clean]
  const chunks = []
  let current = ""
  for (const sentence of sentences) {
    const part = sentence.trim()
    if (!part) continue
    if (part.length > limit) {
      if (current) {
        chunks.push(current)
        current = ""
      }
      for (let index = 0; index < part.length; index += limit) {
        chunks.push(part.slice(index, index + limit))
      }
      continue
    }
    if ((current + " " + part).trim().length > limit && current) {
      chunks.push(current)
      current = part
    } else {
      current = `${current} ${part}`.trim()
    }
  }
  if (current) chunks.push(current)
  return chunks
}

/**
 * "Read only the summary": drop what should never be spoken — code, tables,
 * links, markup — and keep the opening thought. Cutting happens on a sentence
 * boundary and says out loud that the rest stays on screen, because a narrator
 * that stops mid-word sounds broken.
 */
export function summaryText(text, limit = 600) {
  const clean = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}\|.*\|\s*$/gm, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (clean.length <= limit) return { text: clean, truncated: false }

  const head = clean.slice(0, limit)
  const boundary = Math.max(
    head.lastIndexOf(". "),
    head.lastIndexOf("! "),
    head.lastIndexOf("? "),
    head.lastIndexOf("… "),
  )
  const kept =
    boundary > limit * 0.4 ? head.slice(0, boundary + 1) : head.slice(0, Math.max(0, head.lastIndexOf(" ")))
  return { text: kept.trim(), truncated: true }
}

/**
 * Every process still holding the narrator script. A launcher (uv's python shim)
 * can exit while the real reader it started keeps going, so the tracked pid is
 * not enough; the script name in the command line is.
 */
function narratorPids() {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve([])
    const mark = path.basename(LIVE_READ || "live_read.py")
    const query = [
      "$ErrorActionPreference='SilentlyContinue'",
      `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${mark}*' -and $_.Name -match '^(python|pythonw|node)\\.exe$' } | ForEach-Object { $_.ProcessId }`,
    ].join("; ")
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", query],
      { windowsHide: true, timeout: 8000 },
      (error, stdout) => {
        if (error) return resolve([])
        resolve(
          String(stdout || "")
            .split(/\s+/)
            .map((value) => Number(value))
            .filter((pid) => Number.isFinite(pid) && pid > 0 && pid !== process.pid),
        )
      },
    )
  })
}

function run(child, stdin) {
  return new Promise((resolve, reject) => {
    let stderr = ""
    child.stderr?.on("data", (chunk) => {
      stderr += chunk
      if (stderr.length > 8000) stderr = stderr.slice(-8000)
    })
    child.once("error", reject)
    child.once("exit", (code) => resolve({ code, stderr }))
    if (stdin !== undefined && child.stdin) {
      child.stdin.end(stdin, "utf8")
    }
  })
}

export function voiceApi() {
  const { piper: PIPER, piperModel: PIPER_MODEL, whisper: WHISPER, whisperModel: WHISPER_MODEL } = voicePaths()
  const pending = new Map()
  /** The running Gemini Live narrator, if any: python plus its own ffplay. */
  let narrator = null

  /**
   * Stops the cloud narrator completely. Its python side respawns `ffplay` on
   * the next audio chunk, so killing the player alone leaves a voice talking —
   * that was the "stop stutters and then continues" bug.
   */
  const stopNarrator = async () => {
    const child = narrator
    narrator = null
    if (child?.pid) {
      const killed = await killTree(child.pid)
      // A tree kill normally takes the player with it.
      if (killed) return true
    }
    // The process we spawned may be a launcher that exited while the real reader
    // kept going, so the marker in its command line finds the survivor.
    let found = 0
    for (const pid of await narratorPids()) {
      found += 1
      await killTree(pid)
    }
    // A player can outlive a broken pipe; nothing else owns it at this point.
    spawn("taskkill", ["/F", "/IM", "ffplay.exe"], { windowsHide: true, stdio: "ignore" })
    return found > 0
  }

  const piperReady = () => fs.existsSync(PIPER) && fs.existsSync(PIPER_MODEL)
  const whisperReady = () => fs.existsSync(WHISPER) && fs.existsSync(WHISPER_MODEL)
  const liveReady = () => fs.existsSync(LIVE_PYTHON) && fs.existsSync(LIVE_READ)

  const cleanupLater = (file) => {
    const timer = setTimeout(() => {
      pending.delete(file)
      try {
        fs.unlinkSync(file)
      } catch {
        /* already gone */
      }
    }, 10 * 60 * 1000)
    timer.unref?.()
    pending.set(file, timer)
  }

  const synthesize = async (text) => {
    fs.mkdirSync(TMP, { recursive: true })
    const name = `tts-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.wav`
    const file = path.join(TMP, name)
    const child = spawn(PIPER, ["-m", PIPER_MODEL, "-f", file], {
      cwd: path.dirname(PIPER),
      windowsHide: true,
      stdio: ["pipe", "ignore", "pipe"],
    })
    const started = Date.now()
    const { code, stderr } = await run(child, text)
    if (code !== 0 || !fs.existsSync(file) || fs.statSync(file).size < 1000) {
      throw new Error(`piper failed (${code}): ${stderr.slice(-200) || "no output"}`)
    }
    cleanupLater(file)
    return { name, file, ms: Date.now() - started }
  }

  const transcribe = async (req) => {
    if (!whisperReady()) throw new Error("whisper.cpp не установлен")
    const body = await readBody(req, 40 * 1024 * 1024)
    if (body.length < 1200) throw new Error("запись слишком короткая")
    fs.mkdirSync(TMP, { recursive: true })
    const input = path.join(TMP, `stt-${Date.now()}.wav`)
    fs.writeFileSync(input, body)
    const started = Date.now()
    const child = spawn(
      WHISPER,
      ["-m", WHISPER_MODEL, "-f", input, "-l", "ru", "-nt", "-np", "-t", String(THREADS)],
      { cwd: path.dirname(WHISPER), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    )
    let stdout = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
    })
    let stderr = ""
    child.stderr.on("data", (chunk) => {
      stderr += chunk
    })
    const timeout = setTimeout(() => child.kill(), 180000)
    const code = await new Promise((resolve) => {
      child.once("exit", resolve)
      child.once("error", () => resolve(-1))
    })
    clearTimeout(timeout)
    try {
      fs.unlinkSync(input)
    } catch {
      /* already gone */
    }
    if (code !== 0) throw new Error(`whisper failed (${code}): ${stderr.slice(-200) || "no output"}`)
    const text = stdout
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*\[[^\]]*-->[^\]]*\]\s*/, "").trim())
      .filter(Boolean)
      .join(" ")
      .trim()
    return { text, ms: Date.now() - started, language: "ru" }
  }

  return async (req, res, next) => {
    const url = new URL(req.url || "/", "http://local")
    if (!url.pathname.startsWith("/local/voice")) {
      next()
      return
    }

    try {
      if (url.pathname === "/local/voice/state" && req.method === "GET") {
        reply(res, 200, {
          speaking: false,
          engine: liveReady() ? "gemini-live" : piperReady() ? "piper" : null,
          cloud: liveReady(),
          live: liveReady(),
          tts: piperReady(),
          stt: whisperReady(),
          whisper: false,
        })
        return
      }

      if (url.pathname === "/local/voice/prepare" && req.method === "POST") {
        const payload = await readJson(req)
        const text = String(payload.text || "").slice(0, MAX_TEXT)
        const mode = payload.mode === "summary" ? "summary" : "full"
        // The closing phrase is added by the client: the server does not know
        // which language the interface is in.
        const answer = mode === "summary" ? summaryText(text) : { text, truncated: false }
        reply(res, 200, { text: answer.text, truncated: answer.truncated, mode, chars: answer.text.length })
        return
      }

      if (url.pathname === "/local/voice/live" && req.method === "POST") {
        const payload = await readJson(req)
        const text = String(payload.text || "").slice(0, MAX_TEXT).trim()
        if (!text) {
          reply(res, 400, { error: "пустой текст" })
          return
        }
        if (!liveReady()) {
          reply(res, 503, { error: "Gemini Live не установлен" })
          return
        }
        fs.mkdirSync(TMP, { recursive: true })
        const file = path.join(TMP, `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.txt`)
        fs.writeFileSync(file, text, "utf8")
        // Never two narrators: the previous reading dies before a new one starts.
        await stopNarrator()
        const child = spawn(LIVE_PYTHON, [LIVE_READ, file], {
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        })
        narrator = child
        child.once("exit", () => {
          if (narrator === child) narrator = null
        })
        let stderr = ""
        child.stderr?.on("data", (chunk) => {
          stderr += chunk
          if (stderr.length > 8000) stderr = stderr.slice(-8000)
        })
        const code = await new Promise((resolve) => {
          const timeout = setTimeout(() => {
            try {
              child.kill()
            } catch {
              /* already gone */
            }
          }, 30 * 60 * 1000)
          child.once("exit", (value) => {
            clearTimeout(timeout)
            resolve(value)
          })
          child.once("error", () => {
            clearTimeout(timeout)
            resolve(-1)
          })
        })
        try {
          fs.unlinkSync(file)
        } catch {
          /* already gone */
        }
        if (code === 0) {
          reply(res, 200, { ok: true })
        } else {
          reply(res, 503, { error: `Gemini Live не ответил (${code}): ${stderr.slice(-200) || "no output"}` })
        }
        return
      }

      if (url.pathname === "/local/voice/say" && req.method === "POST") {
        const payload = await readJson(req)
        const text = String(payload.text || "").slice(0, MAX_TEXT).trim()
        if (!text) {
          reply(res, 400, { error: "пустой текст" })
          return
        }
        if (!piperReady()) {
          reply(res, 503, { error: "голос Piper не установлен" })
          return
        }
        const chunks = splitSpeech(text)
        const urls = []
        for (const chunk of chunks) {
          const created = await synthesize(chunk)
          urls.push(`/local/voice/audio/${created.name}`)
        }
        reply(res, 200, { ok: true, urls, chunks: urls.length })
        return
      }

      if (url.pathname === "/local/voice/speak" && req.method === "POST") {
        const payload = await readJson(req)
        const text = String(payload.text || "").slice(0, CHUNK_LIMIT).trim()
        if (!text) {
          reply(res, 400, { error: "пустой текст" })
          return
        }
        if (!piperReady()) {
          reply(res, 503, { error: "голос Piper не установлен" })
          return
        }
        const created = await synthesize(text)
        reply(res, 200, { url: `/local/voice/audio/${created.name}`, ms: created.ms })
        return
      }

      if (url.pathname.startsWith("/local/voice/audio/") && req.method === "GET") {
        const name = path.basename(url.pathname)
        if (!/^tts-[a-z0-9-]+\.wav$/i.test(name)) {
          reply(res, 404, { error: "not found" })
          return
        }
        const file = path.join(TMP, name)
        if (!fs.existsSync(file)) {
          reply(res, 404, { error: "not found" })
          return
        }
        const data = fs.readFileSync(file)
        res.writeHead(200, { "content-type": "audio/wav", "content-length": data.length, "cache-control": "no-store" })
        res.end(data)
        return
      }

      if (url.pathname === "/local/voice/stop" && req.method === "POST") {
        // Browser playback (Piper) stops on its own: the client drops the audio
        // element. The cloud narrator lives on this machine, so the tree goes.
        const stopped = await stopNarrator()
        reply(res, 200, { ok: true, stopped })
        return
      }

      if (url.pathname === "/local/voice/transcribe" && req.method === "POST") {
        reply(res, 200, await transcribe(req))
        return
      }

      reply(res, 404, { error: "not found" })
    } catch (error) {
      reply(res, 503, { error: String(error?.message || error) })
    }
  }
}
