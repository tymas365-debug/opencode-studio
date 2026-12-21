import { test, expect } from "@playwright/test"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import type { AddressInfo } from "node:net"
import { readToken } from "./helpers"

const DATA = path.join(os.tmpdir(), "ocstudio-tests")
const temp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `studio-${name}-`))

function mockServer(handler: http.RequestListener) {
  return new Promise<{ base: string; close: () => Promise<void> }>((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port
      resolve({
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}

test.describe("autonomy routes", () => {
  test.beforeAll(() => {
    for (const name of ["memory.json", "projects.json", "arena.json", "artifacts.json", "triggers.json", "queue.json", "specs.json", "go.json", "phone.json"]) {
      try {
        fs.rmSync(path.join(DATA, name), { force: true })
      } catch {
        /* fresh data dir */
      }
    }
  })

  test("memory stores notes, writes a project skill and removes them", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("memory")
    try {
      const added = await (await request.post("/local/memory", { headers, data: { text: "Не трогать папку docs", kind: "rule", project: dir } })).json()
      expect(added.ok).toBe(true)
      expect(added.item.kind).toBe("rule")
      const skill = path.join(dir, ".opencode", "skills", "project-memory", "SKILL.md")
      expect(fs.readFileSync(skill, "utf8")).toContain("Не трогать папку docs")
      const list = await (await request.get("/local/memory", { headers })).json()
      expect(list.items.some((item: { id: string }) => item.id === added.item.id)).toBe(true)
      const removed = await (await request.post("/local/memory/remove", { headers, data: { id: added.item.id } })).json()
      expect(removed.ok).toBe(true)
      const empty = await (await request.post("/local/memory", { headers, data: { text: "  " } })).json()
      expect(empty.ok).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("artifacts publish, view without headers via token and remove", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const created = await (await request.post("/local/artifacts", { headers, data: { title: "Dashboard", html: "<h1>Hello artifact</h1>" } })).json()
    expect(created.ok).toBe(true)
    expect(created.item.title).toBe("Dashboard")
    const view = await request.get(`/local/artifacts/view/${created.item.id}?token=${token}`)
    expect(view.status()).toBe(200)
    expect(await view.text()).toContain("Hello artifact")
    const list = await (await request.get("/local/artifacts", { headers })).json()
    expect(list.items.some((item: { id: string }) => item.id === created.item.id)).toBe(true)
    await request.post("/local/artifacts/remove", { headers, data: { id: created.item.id } })
  })

  test("files can be saved inside the project only, and media is stored", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("files")
    try {
      const saved = await (await request.post("/local/file/save", { headers, data: { cwd: dir, path: "notes.txt", text: "hello" } })).json()
      expect(saved).toMatchObject({ ok: true, bytes: 5 })
      expect(fs.readFileSync(path.join(dir, "notes.txt"), "utf8")).toBe("hello")
      const bad = await (await request.post("/local/file/save", { headers, data: { cwd: dir, path: "../escape.txt", text: "x" } })).json()
      expect(bad.ok).toBe(false)
      const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
      const media = await (await request.post("/local/media", { headers, data: { dataUrl: png, name: "dot.png" } })).json()
      expect(media.ok).toBe(true)
      expect(fs.existsSync(media.file)).toBe(true)
      fs.rmSync(media.file, { force: true })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("projects store scripts and run them in the project folder", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("project")
    try {
      const saved = await (await request.post("/local/projects", { headers, data: { path: dir, name: "Demo", scripts: { setup: "echo setup-ok", run: "", archive: "" } } })).json()
      expect(saved.ok).toBe(true)
      expect(saved.profiles.some((item: { path: string; name: string }) => item.name === "Demo")).toBe(true)
      const run = await (await request.post("/local/projects/run", { headers, data: { path: dir, command: "echo ran-ok" } })).json()
      expect(run.ok).toBe(true)
      expect(run.output).toContain("ran-ok")
      const removed = await (await request.post("/local/projects/remove", { headers, data: { path: dir } })).json()
      expect(removed.ok).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("arena votes build a personal leaderboard", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const vote = await (await request.post("/local/arena/vote", { headers, data: { winner: "Model A", losers: ["Model B"] } })).json()
    expect(vote.ok).toBe(true)
    const arena = await (await request.get("/local/arena", { headers })).json()
    const a = arena.rows.find((row: { key: string }) => row.key === "Model A")
    const b = arena.rows.find((row: { key: string }) => row.key === "Model B")
    expect(a).toMatchObject({ wins: 1, runs: 1 })
    expect(b).toMatchObject({ losses: 1, runs: 1 })
  })

  test("night queue and triggers are stored, and the brief is generated", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const added = await (await request.post("/local/queue", { headers, data: { prompt: "проверь тесты" } })).json()
    expect(added.ok).toBe(true)
    expect(added.item.status).toBe("queued")
    const queue = await (await request.get("/local/queue", { headers })).json()
    expect(queue.items).toHaveLength(1)
    await request.post("/local/queue/remove", { headers, data: { id: added.item.id } })
    await request.post("/local/triggers", { headers, data: { kind: "interval", prompt: "ночной отчёт", everyMinutes: 30 } })
    const triggers = await (await request.get("/local/triggers", { headers })).json()
    expect(triggers.items.map((item: { prompt: string }) => item.prompt)).toContain("ночной отчёт")
    const off = await (await request.post("/local/triggers/toggle", { headers, data: { id: triggers.items[0].id, enabled: false } })).json()
    expect(off.item.enabled).toBe(false)
    await request.post("/local/triggers/remove", { headers, data: { id: triggers.items[0].id } })
    const bad = await (await request.post("/local/triggers", { headers, data: { kind: "file", prompt: "x" } })).json()
    expect(bad.ok).toBe(false)
    const brief = await (await request.get("/local/brief", { headers })).json()
    expect(brief.ok).toBe(true)
    expect(brief.lines.length).toBeGreaterThan(0)
  })

  test("spec saves, runs project checks and reports doc drift", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("spec")
    try {
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "demo", version: "9.9.9", scripts: { test: "node -e \"process.exit(0)\"" } }))
      fs.writeFileSync(path.join(dir, "RELEASE-NOTES.md"), "## 1.0.0\nold")
      fs.writeFileSync(path.join(dir, "README.md"), "Demo v1.0.0")
      const saved = await (await request.post("/local/spec", { headers, data: { cwd: dir, goal: "Сделать фичу", items: [{ text: "Тесты проходят", done: false }] } })).json()
      expect(saved.spec.goal).toBe("Сделать фичу")
      const loaded = await (await request.get(`/local/spec?cwd=${encodeURIComponent(dir)}`, { headers })).json()
      expect(loaded.spec.items).toHaveLength(1)
      const check = await (await request.post("/local/spec/check", { headers, data: { cwd: dir } })).json()
      expect(check.ok).toBe(true)
      expect(check.check).toBe("test")
      const drift = await (await request.post("/local/spec/drift", { headers, data: { cwd: dir } })).json()
      expect(drift.ok).toBe(true)
      expect(drift.findings.some((item: { text: string }) => item.text.includes("9.9.9"))).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("agent library writes commands, agents, skills and imports skills by URL", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("library")
    const remote = await mockServer((req, res) => {
      res.writeHead(200, { "content-type": "text/markdown" })
      res.end("# Deploy helper\n\nRun the deploy checklist.\n")
    })
    try {
      for (const [kind, name] of [["command", "ship"], ["agent", "reviewer"], ["skill", "notes"]] as const) {
        const saved = await (await request.post("/local/library/save", { headers, data: { cwd: dir, kind, name, description: "test", text: "Do the thing", model: "opencode-go/deepseek-v4.1-flash" } })).json()
        expect(saved.ok).toBe(true)
      }
      expect(fs.existsSync(path.join(dir, ".opencode", "commands", "ship.md"))).toBe(true)
      expect(fs.readFileSync(path.join(dir, ".opencode", "agents", "reviewer.md"), "utf8")).toContain("mode: subagent")
      expect(fs.existsSync(path.join(dir, ".opencode", "skills", "notes", "SKILL.md"))).toBe(true)
      const list = await (await request.get(`/local/library?cwd=${encodeURIComponent(dir)}`, { headers })).json()
      expect(list.items.map((item: { name: string }) => item.name).sort()).toEqual(["notes", "reviewer", "ship"])
      const imported = await (await request.post("/local/library/import-skill", { headers, data: { cwd: dir, url: `${remote.base}/SKILL.md`, name: "Deploy Helper" } })).json()
      expect(imported).toMatchObject({ ok: true, name: "deploy-helper" })
      expect(fs.existsSync(path.join(dir, ".opencode", "skills", "deploy-helper", "SKILL.md"))).toBe(true)
      const badName = await (await request.post("/local/library/save", { headers, data: { cwd: dir, kind: "command", name: "../evil", text: "x" } })).json()
      expect(badName.ok).toBe(false)
      await request.post("/local/library/remove", { headers, data: { cwd: dir, kind: "command", name: "ship" } })
      expect(fs.existsSync(path.join(dir, ".opencode", "commands", "ship.md"))).toBe(false)
    } finally {
      await remote.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("phone settings, tool events and local port discovery answer", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const phone = await (await request.post("/local/phone", { headers, data: { notify: true } })).json()
    expect(phone.notify).toBe(true)
    const before = await (await request.get("/local/studio-tools/events", { headers })).json()
    await request.post("/local/studio-tools/event", { headers, data: { type: "open_preview", url: "https://example.com/" } })
    await request.post("/local/studio-tools/event", { headers, data: { type: "ask", question: "Продолжать?" } })
    const after = await (await request.get(`/local/studio-tools/events?since=${before.cursor}`, { headers })).json()
    expect(after.events.map((event: { type: string }) => event.type)).toEqual(["open_preview", "ask"])
    const answer = await (await request.post("/local/studio-tools/answer", { headers, data: { answer: "да" } })).json()
    expect(answer.ok).toBe(true)
    const ports = await (await request.get("/local/preview/ports", { headers })).json()
    expect(ports.ok).toBe(true)
    expect(Array.isArray(ports.found)).toBe(true)
    const doctor = await (await request.get("/local/doctor", { headers })).json()
    expect(Array.isArray(doctor.checks)).toBe(true)
    expect(doctor.checks.some((item: { id: string }) => item.id === "service")).toBe(true)
  })

  test("direct Go mode runs a tool loop with session header, and usage is read", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("go")
    fs.writeFileSync(path.join(dir, "hello.txt"), "hello from direct mode")
    const seen: { ua?: string; session?: string }[] = []
    const remote = await mockServer((req, res) => {
      const chunks: Buffer[] = []
      req.on("data", (chunk) => chunks.push(chunk))
      req.on("end", () => {
        const url = req.url || ""
        res.setHeader("content-type", "application/json")
        if (url === "/v1/usage") {
          res.end(JSON.stringify({ usage: { rolling: { status: "ok", percent: 12, resetsAt: new Date(Date.now() + 3600_000).toISOString() }, weekly: { status: "ok", percent: 30, resetsAt: new Date(Date.now() + 7200_000).toISOString() }, monthly: { status: "rate-limited", percent: 100, resetsAt: new Date(Date.now() + 86_400_000).toISOString() } } }))
          return
        }
        if (url === "/v1/models") {
          res.end(JSON.stringify({ data: [{ id: "mock-model" }] }))
          return
        }
        if (url === "/openai/v1/chat/completions") {
          seen.push({ ua: String(req.headers["user-agent"] || ""), session: String(req.headers["x-opencode-session"] || "") })
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
          const hasToolResult = (body.messages ?? []).some((message: { role: string }) => message.role === "tool")
          if (!hasToolResult) {
            res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "read_file", arguments: JSON.stringify({ path: "hello.txt" }) } }] } }], usage: { total_tokens: 10 } }))
          } else {
            res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "file says hello" } }], usage: { total_tokens: 20, opencode: { billing_source: "go" } } }))
          }
          return
        }
        res.writeHead(404).end("{}")
      })
    })
    try {
      const saved = await (await request.post("/local/go/config", { headers, data: { key: "oc_sk_test_key_1234", baseUrl: remote.base, model: "mock-model" } })).json()
      expect(saved).toMatchObject({ ok: true, configured: true, keyTail: "1234" })
      const status = await (await request.get("/local/go/status", { headers })).json()
      expect(status.configured).toBe(true)
      expect(JSON.stringify(status)).not.toContain("oc_sk_test_key")
      const usage = await (await request.get("/local/go/usage", { headers })).json()
      expect(usage).toMatchObject({ ok: true, rolling: { percent: 12, limited: false }, monthly: { percent: 100, limited: true } })
      const chat = await (await request.post("/local/go/chat", { headers, data: { prompt: "прочитай hello.txt", cwd: dir, sessionId: "ses_fixed_test" } })).json()
      expect(chat.ok).toBe(true)
      expect(chat.reply).toBe("file says hello")
      expect(chat.steps[0].tool).toBe("read_file")
      expect(chat.steps[0].result).toContain("hello from direct mode")
      expect(seen.length).toBe(2)
      expect(seen[0].ua).toContain("OpenCodeStudio")
      expect(seen[0].session).toBe("ses_fixed_test")
      expect(seen[1].session).toBe("ses_fixed_test")
    } finally {
      await remote.close()
      fs.rmSync(dir, { recursive: true, force: true })
      await request.post("/local/go/config", { headers, data: { key: "", baseUrl: "", model: "" } })
    }
  })

  test("ACP client talks JSON-RPC to an agent process", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("acp")
    const script = path.join(dir, "agent.mjs")
    fs.writeFileSync(
      script,
      `let buf = ""
process.stdin.setEncoding("utf8")
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n")
process.stdin.on("data", (chunk) => {
  buf += chunk
  let i
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    if (!line) continue
    const m = JSON.parse(line)
    if (m.method === "initialize") send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: 1, agentInfo: { name: "fake-acp" } } })
    else if (m.method === "session/new") send({ jsonrpc: "2.0", id: m.id, result: { sessionId: "sess_1" } })
    else if (m.method === "session/prompt") {
      send({ jsonrpc: "2.0", method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "echo: " + m.params.prompt[0].text } } } })
      send({ jsonrpc: "2.0", id: m.id, result: { stopReason: "end_turn" } })
    }
  }
})
`,
    )
    try {
      const agents = await (await request.get("/local/acp/agents", { headers })).json()
      expect(Array.isArray(agents.agents)).toBe(true)
      const started = await (await request.post("/local/acp/start", { headers, data: { command: process.execPath, args: [script], cwd: dir } })).json()
      expect(started.ok).toBe(true)
      expect(started.sessionId).toBe("sess_1")
      const reply = await (await request.post("/local/acp/prompt", { headers, data: { id: started.id, text: "привет" } })).json()
      expect(reply.ok).toBe(true)
      expect(reply.text).toBe("echo: привет")
      const stopped = await (await request.post("/local/acp/stop", { headers, data: { id: started.id } })).json()
      expect(stopped.ok).toBe(true)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("new isolated copies receive the project .env file", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("envcopy")
    try {
      fs.writeFileSync(path.join(dir, ".env"), "SECRET=важно\n")
      fs.writeFileSync(path.join(dir, "app.txt"), "hello")
      const created = await (await request.post("/local/worktree", { headers, data: { directory: dir } })).json()
      expect(created.ok).toBe(true)
      expect(fs.readFileSync(path.join(created.run.path, ".env"), "utf8")).toContain("SECRET=важно")
      await request.post("/local/worktree/remove", { headers, data: { id: created.run.id } })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("PR steward changelog and rebase work on a local git repository", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }
    const dir = temp("git")
    try {
      fs.writeFileSync(path.join(dir, "a.txt"), "one")
      const run = (args: string[]) => {
        execFileSync("git", args, { cwd: dir, stdio: "ignore" })
      }
      run(["init"])
      run(["config", "user.email", "test@example.com"])
      run(["config", "user.name", "Test"])
      run(["add", "."])
      run(["commit", "-m", "first commit"])
      const log = await (await request.get(`/local/github/changelog?cwd=${encodeURIComponent(dir)}`, { headers })).json()
      expect(log.ok).toBe(true)
      expect(log.text).toContain("first commit")
      const rebase = await (await request.post("/local/github/rebase", { headers, data: { cwd: dir } })).json()
      expect(rebase.ok).toBe(false)
      const issues = await (await request.get(`/local/issues?cwd=${encodeURIComponent(dir)}`, { headers })).json()
      expect(typeof issues.ok).toBe("boolean")
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
