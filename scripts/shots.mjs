import { chromium } from "@playwright/test"
import { mkdirSync } from "node:fs"

const OUT = "docs/screenshots"
mkdirSync(OUT, { recursive: true })

const now = Date.now()
const session = (id, title, minutesAgo, model = "claude-sonnet-4") => ({
  id,
  title,
  agent: "build",
  model: { id: model, providerID: "anthropic" },
  cost: 0.12,
  tokens: { input: 42000, output: 3800 },
  time: { created: now - minutesAgo * 60000, updated: now - minutesAgo * 60000 },
  location: { directory: "C:\\Projects\\demo-app" },
})

const sessions = [
  session("ses_demo1", "Refactor the auth module", 2),
  session("ses_demo2", "Add dark mode to the dashboard", 40),
  session("ses_demo3", "Fix flaky checkout test", 95),
  session("ses_demo4", "Write API docs", 180),
  session("ses_demo5", "Review the CI pipeline", 300),
]

const models = [
  { id: "claude-sonnet-4", modelID: "claude-sonnet-4", providerID: "anthropic", name: "Claude Sonnet 4", limit: { context: 200000, output: 64000 }, cost: [{ input: 3, output: 15 }] },
  { id: "gpt-5", modelID: "gpt-5", providerID: "openai", name: "GPT-5", limit: { context: 400000, output: 128000 }, cost: [{ input: 2, output: 10 }] },
  { id: "deepseek-v3", modelID: "deepseek-v3", providerID: "deepseek", name: "DeepSeek V3", limit: { context: 128000, output: 32000 }, cost: [{ input: 0.3, output: 1.2 }] },
  { id: "qwen3-coder", modelID: "qwen3-coder", providerID: "local", name: "Qwen3 Coder (local)", limit: { context: 32768, output: 8192 }, cost: [] },
  { id: "gemini-pro", modelID: "gemini-pro", providerID: "google", name: "Gemini Pro", limit: { context: 1000000, output: 65536 }, cost: [{ input: 1.25, output: 5 }] },
  { id: "llama-4", modelID: "llama-4", providerID: "meta", name: "Llama 4", limit: { context: 131072, output: 16384 }, cost: [] },
]

const messages = [
  { id: "m1", type: "user", text: "The login form loses the email when the password is wrong. Find the cause and fix it. Also add a test.", time: { created: now - 9 * 60000 } },
  {
    id: "m2",
    type: "assistant",
    agent: "build",
    model: { id: "claude-sonnet-4", providerID: "anthropic" },
    time: { created: now - 8 * 60000 },
    cost: 0.02,
    tokens: { input: 3200, output: 410 },
    content: [
      { type: "reasoning", text: "The form is uncontrolled after a failed submit: the state is reset in the catch block. I should keep the fields and only clear the password." },
      { type: "tool", id: "t1", name: "read", state: { status: "completed", input: { path: "src/components/LoginForm.tsx" }, content: [{ type: "text", text: "112 lines" }] } },
      { type: "tool", id: "t2", name: "edit", state: { status: "completed", input: { path: "src/components/LoginForm.tsx" }, content: [{ type: "text", text: "Replaced setForm(empty) with setForm({...form, password: ''})" }] } },
      { type: "text", text: "Found it: on a failed submit the catch block reset the whole form, so the email disappeared. Now it keeps the email and clears only the password.\n\nI also added a regression test that asserts the email survives a wrong password." },
    ],
  },
  { id: "m3", type: "user", text: "Nice. Run the tests and show me the diff.", time: { created: now - 6 * 60000 } },
  {
    id: "m4",
    type: "assistant",
    agent: "build",
    model: { id: "claude-sonnet-4", providerID: "anthropic" },
    time: { created: now - 5 * 60000 },
    cost: 0.03,
    tokens: { input: 3800, output: 520 },
    content: [
      { type: "tool", id: "t3", name: "bash", state: { status: "completed", input: { command: "npm test -- LoginForm" }, content: [{ type: "text", text: "PASS src/components/LoginForm.test.tsx\n  3 passed, 0 failed" }] } },
      { type: "text", text: "All green: 3 tests passed. The change is one file plus a new test.\n\n```diff\n- setForm(empty)\n+ setForm({ ...form, password: \"\" })\n```" },
    ],
  },
]

const json = (route, body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) })

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })

// The live SSE stream is not needed for screenshots.
await page.addInitScript(() => {
  try {
    localStorage.setItem("ocstudio.onboarded", "1")
    localStorage.setItem("ocstudio.lang", "en")
  } catch {
    /* ignore */
  }
  class SilentEvents {
    readyState = 1
    onopen = null
    onerror = null
    onmessage = null
    constructor() {
      setTimeout(() => this.onopen && this.onopen(), 10)
    }
    close() {}
  }
  // @ts-ignore
  window.EventSource = SilentEvents
})

await page.route("**/oc/api/info", (route) => json(route, { version: "2.5.0", pid: 4242, urls: [] }))
await page.route("**/oc/api/location", (route) => json(route, { directory: "C:\\Projects\\demo-app" }))
await page.route(/\/oc\/api\/session(\?|$)/, (route) => json(route, { data: sessions, cursor: { previous: null, next: null } }))
await page.route(/\/oc\/api\/session\/[^/]+\/message/, (route) => json(route, { data: messages, cursor: { previous: null, next: null } }))
await page.route("**/oc/api/model/default", (route) => json(route, { data: models[0] }))
await page.route(/\/oc\/api\/model(\?|$)/, (route) => json(route, { data: models }))
await page.route("**/oc/api/agent", (route) => json(route, { data: [{ id: "build", name: "Build", mode: "primary", hidden: false }, { id: "plan", name: "Plan", mode: "primary", hidden: false }] }))
await page.route("**/oc/api/command", (route) => json(route, { data: [{ name: "review", description: "Review the current diff" }] }))
await page.route("**/oc/api/skill", (route) => json(route, { data: [{ id: "impeccable", name: "impeccable", description: "UI review" }] }))
await page.route("**/oc/api/experimental/usage/limits", (route) => json(route, { data: null }))
await page.route("**/local/voice/state", (route) => json(route, { speaking: false, engine: "gemini-live", cloud: true, live: true, tts: true, stt: true, whisper: false }))
await page.route("**/local/admin/status", (route) => json(route, { locked: false, attemptsLeft: 3, retryAfter: 0 }))
await page.route("**/local/update", (route) => json(route, { configured: false, available: false, current: "1.4.2" }))
await page.route("**/local/state", (route) => json(route, { gpus: [], ollama: { online: false, models: [] }, windows: [], cwd: "C:\\Projects\\demo-app" }))

await page.goto("http://127.0.0.1:5273", { waitUntil: "networkidle" })
await page.waitForTimeout(800)

// Chat: open the first session so the demo transcript is visible.
await page.getByText("Refactor the auth module").first().click()
await page.mouse.move(900, 500)
await page.waitForTimeout(600)
await page.evaluate(() => {
  document.querySelector('[role="log"]')?.scrollTo({ top: 999999 })
})
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}/chat.png` })

// Model catalogue.
await page.getByRole("button", { name: "Models" }).click()
await page.mouse.move(900, 500)
await page.waitForTimeout(600)
await page.screenshot({ path: `${OUT}/models.png` })

// Settings: voice engine block.
await page.getByRole("button", { name: "Settings" }).click()
await page.mouse.move(900, 500)
await page.waitForTimeout(600)
const voice = page.getByText("Voice engine").first()
await voice.scrollIntoViewIfNeeded().catch(() => {})
await page.mouse.wheel(0, 220)
await page.mouse.move(900, 500)
await page.waitForTimeout(400)
await page.screenshot({ path: `${OUT}/voice.png` })

await browser.close()
console.log("screenshots written to", OUT)
