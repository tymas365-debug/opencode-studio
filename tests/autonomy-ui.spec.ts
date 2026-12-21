import { test, expect, type Page } from "@playwright/test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { primeStorage } from "./helpers"

const MODEL = {
  id: "deepseek-v4.1-flash",
  providerID: "opencode-go",
  modelID: "deepseek-v4.1-flash",
  name: "DeepSeek V4.1 Flash",
  limit: { context: 200000, output: 8000 },
}

async function mockOpencode(
  page: Page,
  options: { sessionID?: string; dir?: string; messages?: unknown[]; limits?: unknown } = {},
) {
  const sessionID = options.sessionID ?? "ses_ui"
  const dir = options.dir ?? "C:\\work"
  const messages = options.messages ?? [
    {
      id: "msg_a_1",
      type: "assistant",
      content: [{ type: "text", text: "Готово: фича сделана." }],
      tokens: { input: 1200, output: 300 },
      time: { created: Date.now() - 1000, updated: Date.now() },
    },
    { id: "msg_u_1", type: "user", text: "Сделай фичу", time: { created: Date.now() - 5000 } },
  ]
  const limitData = options.limits ?? {
    go: {
      rolling: { percent: 40, limited: false, resetsAt: Date.now() + 3_600_000 },
      weekly: { percent: 65, limited: false, resetsAt: Date.now() + 86_400_000 },
      monthly: { percent: 20, limited: false, resetsAt: Date.now() + 30 * 86_400_000 },
    },
  }
  await page.route("**/local/caps*", (route) =>
    route.fulfill({
      json: {
        online: true,
        version: "2.6.6",
        tested: "2.5",
        ahead: false,
        features: { sessions: true, models: true, forms: true, limits: true },
        missing: [],
        unknown: [],
        unprobed: [],
        required: ["sessions", "models"],
        requiredMissing: [],
        checkedAt: Date.now(),
      },
    }),
  )
  await page.route("**/oc/api/info", (route) => route.fulfill({ json: { version: "2.6.6", pid: 1 } }))
  await page.route("**/oc/api/location", (route) => route.fulfill({ json: { directory: dir } }))
  await page.route(/\/oc\/api\/model(\?|$)/, (route) => route.fulfill({ json: { data: [MODEL] } }))
  await page.route("**/oc/api/model/default", (route) => route.fulfill({ json: { data: MODEL } }))
  await page.route("**/oc/api/agent*", (route) => route.fulfill({ json: { data: [{ id: "build" }, { id: "plan" }] } }))
  await page.route("**/oc/api/command*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/skill*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/form*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/mcp*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/plugin*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/permission/request*", (route) => route.fulfill({ json: { data: [] } }))
  await page.route("**/oc/api/experimental/usage/limits", (route) => route.fulfill({ json: { data: limitData } }))
  await page.route(/\/oc\/api\/session(\?|$)/, (route) => {
    if (route.request().method() === "POST") {
      return route.fulfill({ json: { data: { id: sessionID, title: "UI session", time: { created: Date.now(), updated: Date.now() } } } })
    }
    return route.fulfill({
      json: {
        data: [
          {
            id: sessionID,
            title: "UI session",
            model: { providerID: MODEL.providerID, id: MODEL.id },
            time: { created: Date.now() - 10_000, updated: Date.now() },
          },
        ],
        cursor: { previous: null, next: null },
      },
    })
  })
  await page.route(`**/oc/api/session/${sessionID}/message*`, (route) => route.fulfill({ json: { data: messages } }))
  return { sessionID, dir }
}

test.describe("autonomy UI", () => {
  test("the Autonomy screen opens, saves a memory and searches history", async ({ page }) => {
    await mockOpencode(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="autonomy"]').click()
    await expect(page.getByTestId("autonomy-view")).toBeVisible()
    await expect(page.getByTestId("autonomy-tab-memory")).toHaveAttribute("aria-pressed", "true")
    await page.getByTestId("memory-text").fill("Правило: не трогать docs без спроса")
    await page.getByTestId("memory-kind").selectOption("rule")
    await page.getByTestId("memory-add").click()
    await expect(page.getByTestId("memory-list")).toContainText("Правило: не трогать docs без спроса")
    // clean up the record
    const remove = page.getByTestId("memory-list").getByRole("button", { name: /Удалить запись|Delete record/ }).first()
    if (await remove.count()) await remove.click()
    await page.getByTestId("history-query").fill("фичу")
    await page.getByTestId("history-search").click()
    await expect(page.getByTestId("autonomy-note").or(page.getByTestId("history-results"))).toBeVisible()
  })

  test("the standalone quick task page prefills the clipboard, annotates a screenshot and sends it as an attachment", async ({ page }) => {
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='220' height='140'><rect width='220' height='140' fill='%23223344'/><rect x='20' y='20' width='80' height='40' fill='%23ff3d6e'/></svg>"
    const image = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    await page.addInitScript((img) => {
      ;(window as unknown as { __submitted?: unknown; __closed?: boolean }).__submitted = null
      ;(window as unknown as { studio?: unknown }).studio = {
        readClipboard: async () => "Текст из буфера",
        captureScreen: async () => img,
        captureRegion: async () => img,
        submitQuickTask: (payload: unknown) => {
          ;(window as unknown as { __submitted: unknown }).__submitted = payload
        },
        closeQuickWindow: () => {
          ;(window as unknown as { __closed: boolean }).__closed = true
        },
        onQuickPrefill: () => () => undefined,
      }
    }, image)
    await page.goto("/quick")
    const area = page.locator("#quick-text")
    await expect(area).toHaveValue("Текст из буфера")

    // full screenshot: a picture appears instead of a file path in the text
    await page.getByRole("button", { name: "Скриншот экрана" }).click()
    await expect(page.getByTestId("quick-shot-thumb")).toBeVisible()
    await expect(area).toHaveValue("Текст из буфера")
    await expect(page.locator("#note")).toContainText("прикреплён")

    // clicking the picture opens the annotation editor; draw a pen stroke and finish
    await page.getByTestId("quick-shot-thumb").click()
    await expect(page.getByTestId("quick-editor")).toBeVisible()
    const canvas = page.locator("#canvas")
    const box = await canvas.boundingBox()
    if (box) {
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 6 })
      await page.mouse.up()
    }
    await page.getByTestId("quick-rect-tool").click()
    await expect(page.getByTestId("quick-rect-tool")).toHaveClass(/active/)
    await page.getByRole("button", { name: "Готово" }).click()
    await expect(page.getByTestId("quick-editor")).toBeHidden()
    await expect(page.locator("#note")).toContainText("Разметка сохранена")

    // region selection button replaces the screenshot with the selected area
    await page.getByRole("button", { name: "Выделить область" }).click()
    await expect(page.locator("#note")).toContainText("Область прикреплена")

    await area.fill("Новая задача из отдельного окна")
    await area.press("Control+Enter")
    const submitted = await page.evaluate(() => (window as unknown as { __submitted: unknown }).__submitted) as {
      text: string
      attachments: { uri: string; name: string; kind: string }[]
    }
    expect(submitted.text).toBe("Новая задача из отдельного окна")
    expect(submitted.attachments).toHaveLength(1)
    expect(submitted.attachments[0].uri.startsWith("data:image/")).toBe(true)
    expect(submitted.attachments[0].kind).toBe("upload")

    await area.fill("Отмена")
    await page.keyboard.press("Escape")
    expect(await page.evaluate(() => (window as unknown as { __closed: boolean }).__closed)).toBe(true)
  })

  test("the region overlay reports the selected rectangle and cancels on Escape", async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { __rect?: unknown; __canceled?: boolean }).__rect = null
      ;(window as unknown as { __canceled?: boolean }).__canceled = false
      ;(window as unknown as { studio?: unknown }).studio = {
        regionDone: (rect: unknown) => {
          ;(window as unknown as { __rect: unknown }).__rect = rect
        },
        regionCancel: () => {
          ;(window as unknown as { __canceled: boolean }).__canceled = true
        },
      }
    })
    await page.setViewportSize({ width: 800, height: 600 })
    await page.goto("/region")
    await page.mouse.move(100, 80)
    await page.mouse.down()
    await page.mouse.move(340, 250, { steps: 4 })
    await page.mouse.up()
    const rect = (await page.evaluate(() => (window as unknown as { __rect: unknown }).__rect)) as { x: number; y: number; width: number; height: number }
    expect(rect.x).toBeGreaterThanOrEqual(99)
    expect(rect.y).toBeGreaterThanOrEqual(79)
    expect(rect.width).toBeGreaterThanOrEqual(235)
    expect(rect.height).toBeGreaterThanOrEqual(165)
    await page.keyboard.press("Escape")
    expect(await page.evaluate(() => (window as unknown as { __canceled: boolean }).__canceled)).toBe(true)
  })

  test("quick task opens on Ctrl+Alt+Q, takes text and sends it to the chat", async ({ page }) => {
    await mockOpencode(page)
    let prompted = ""
    await page.route("**/oc/api/session/ses_ui/prompt", (route) => {
      prompted = String(JSON.parse(route.request().postData() ?? "{}").text ?? "")
      return route.fulfill({ json: {} })
    })
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.keyboard.press("Control+Alt+Q")
    await expect(page.getByTestId("quick-task-input")).toBeVisible()
    await page.getByTestId("quick-task-input").fill("Быстрая задача из буфера")
    await page.getByTestId("quick-task-send").click()
    await expect.poll(() => prompted, { timeout: 5000 }).toContain("Быстрая задача из буфера")
  })

  test("chat rules, time travel and second opinion work from the More menu", async ({ page }) => {
    await mockOpencode(page)
    const puts: { url: string; body: unknown }[] = []
    let rules = [{ key: "old_rule", value: "Не менять API" }]
    await page.route(/\/oc\/api\/experimental\/session\/ses_ui\/instructions\/entries.*/, (route) => {
      const method = route.request().method()
      if (method === "GET") return route.fulfill({ json: { data: rules } })
      if (method === "PUT") {
        const url = route.request().url()
        const body = JSON.parse(route.request().postData() ?? "{}")
        puts.push({ url, body })
        rules = [...rules, { key: url.split("/").pop() || "k", value: body.value }]
        return route.fulfill({ json: {} })
      }
      if (method === "DELETE") {
        rules = []
        return route.fulfill({ json: {} })
      }
      return route.fulfill({ json: {} })
    })
    const revertCalls: { path: string; body: unknown }[] = []
    await page.route(/\/oc\/api\/session\/ses_ui\/revert\/.*/, (route) => {
      const url = route.request().url()
      revertCalls.push({ path: url.split("/oc/api")[1], body: route.request().postData() ? JSON.parse(route.request().postData()!) : null })
      return route.fulfill({ json: { data: {} } })
    })
    let generated = ""
    await page.route("**/oc/api/experimental/generate/text", (route) => {
      const prompt = String(JSON.parse(route.request().postData() ?? "{}").prompt ?? "")
      generated = prompt
      const text = prompt.includes("Вопрос сбоку") ? "Боковой ответ" : "Второе мнение: выглядит верно"
      return route.fulfill({ json: { data: { text } } })
    })
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.getByText("Сделай фичу")).toBeVisible()

    // move the chat to another project folder
    let movedTo = ""
    await page.route("**/oc/api/session/ses_ui/move", (route) => {
      movedTo = String(JSON.parse(route.request().postData() ?? "{}").directory ?? "")
      return route.fulfill({ json: {} })
    })
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByTestId("menu-move").click()
    await page.getByTestId("move-dir").fill("C:\\projects\\other")
    await page.getByTestId("move-apply").click()
    await expect.poll(() => movedTo).toBe("C:\\projects\\other")

    // rules on the fly
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByTestId("menu-rules").click()
    await expect(page.getByTestId("rules-list")).toContainText("Не менять API")
    await page.getByTestId("rule-input").fill("Новое правило для этого чата")
    await page.getByTestId("rule-add").click()
    await expect(page.getByTestId("rules-list")).toContainText("Новое правило для этого чата")
    expect(puts[0]?.body).toMatchObject({ value: "Новое правило для этого чата" })
    await page.getByRole("dialog").getByRole("button", { name: /Close|Закрыть/ }).last().click()

    // time travel
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByTestId("menu-revert").click()
    await expect(page.getByTestId("revert-list")).toContainText("Сделай фичу")
    await page.getByTestId("revert-apply").first().click()
    await expect.poll(() => revertCalls.length).toBe(2)
    expect(revertCalls[0]).toMatchObject({ path: "/session/ses_ui/revert/stage", body: { messageID: "msg_u_1" } })
    expect(revertCalls[1]?.path).toBe("/session/ses_ui/revert/commit")
    await expect(page.locator("#composer-input")).toHaveValue("Сделай фичу")

    // second opinion
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByTestId("menu-second").click()
    await expect(page.getByTestId("assist-answer")).toContainText("Второе мнение")
    expect(generated).toContain("Готово: фича сделана")
    await page.getByRole("dialog").getByRole("button", { name: /Close|Закрыть/ }).last().click()

    // side question
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByTestId("menu-side").click()
    await page.getByTestId("assist-input").fill("Что мы уже сделали?")
    await page.getByTestId("assist-ask").click()
    await expect(page.getByTestId("assist-answer")).toContainText("Боковой ответ")
    expect(generated).toContain("Вопрос сбоку")
    expect(generated).toContain("Сделай фичу")
  })

  test("usage shows Go meters and the chosen fallback model is applied on auto-resume", async ({ page }) => {
    await mockOpencode(page, { sessionID: "ses_limit" })
    let prompts = 0
    await page.route("**/oc/api/session/ses_limit/prompt", (route) => {
      prompts += 1
      if (prompts === 1) return route.fulfill({ status: 429, json: { message: "usage limit reached" } })
      return route.fulfill({ json: {} })
    })
    let switchedTo: unknown = null
    await page.route("**/oc/api/session/ses_limit/model", (route) => {
      switchedTo = JSON.parse(route.request().postData() ?? "{}").model
      return route.fulfill({ json: {} })
    })
    await page.route("**/oc/api/experimental/usage/limits", (route) =>
      route.fulfill({
        json: {
          data: {
            go: {
              rolling: { percent: 100, limited: true, resetsAt: Date.now() + 1500 },
              weekly: { percent: 45, limited: false, resetsAt: Date.now() + 86_400_000 },
              monthly: { percent: 10, limited: false, resetsAt: Date.now() + 30 * 86_400_000 },
            },
          },
        },
      }),
    )
    await primeStorage(page, { "ocstudio.lang": "en", "ocstudio.fallbackModel": "opencode-go/deepseek-v4.1-flash" })
    await page.goto("/")
    await page.locator('nav button[data-view="usage"]').click()
    await expect(page.getByTestId("go-meters")).toBeVisible()
    await expect(page.getByTestId("go-meter-rolling")).toContainText("100%")
    await expect(page.getByTestId("go-meter-weekly")).toContainText("45%")
    await expect(page.getByTestId("fallback-model")).toHaveValue("opencode-go/deepseek-v4.1-flash")

    await page.locator('nav button[data-view="chats"]').click()
    const input = page.locator("#composer-input")
    await input.fill("Сделай после лимита")
    await input.press("Enter")
    await expect.poll(() => prompts, { timeout: 8000 }).toBe(2)
    expect(switchedTo).toMatchObject({ providerID: "opencode-go", id: "deepseek-v4.1-flash" })
  })

  test("inspector shows exact context buckets and the agent terminal sends error lines to chat", async ({ page }) => {
    await mockOpencode(page)
    await page.route("**/oc/api/experimental/session/ses_ui/context/usage*", (route) =>
      route.fulfill({
        json: {
          data: {
            estimatedTotal: 12000,
            buckets: [
              { id: "system", tokens: 5000, count: 1 },
              { id: "messages", tokens: 7000, count: 12 },
            ],
            window: { limit: 200000, compactionTrigger: 160000 },
          },
        },
      }),
    )
    await page.route("**/oc/api/experimental/session/ses_ui/terminal/read*", (route) =>
      route.fulfill({ json: { data: { screen: { text: "line ok\nError: boom happened" } } } }),
    )
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.getByText("Готово: фича сделана.")).toBeVisible()
    await page.getByRole("button", { name: "Context breakdown" }).click()
    await expect(page.getByTestId("context-exact")).toContainText("system")
    await expect(page.getByTestId("context-exact")).toContainText("messages")
    await expect(page.getByTestId("context-exact")).toContainText("12k")
    await page.getByTestId("agent-terminal-load").click()
    await expect(page.getByTestId("agent-terminal")).toContainText("Error: boom happened")
    await page.getByTestId("agent-terminal").getByRole("button", { name: /Error: boom happened/ }).click()
    await expect(page.locator("#composer-input")).toHaveValue(/Объясни эту строку/)
  })

  test("files can be edited, saved and a selection sent to the agent", async ({ page }) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-files-ui-"))
    fs.writeFileSync(path.join(dir, "hello.txt"), "one line\ntwo line\n")
    try {
      await mockOpencode(page, { dir })
      await primeStorage(page, { "ocstudio.lang": "en" })
      await page.goto("/")
      await page.locator('nav button[data-view="files"]').click()
      await page.getByRole("button", { name: /hello\.txt/ }).first().click()
      await expect(page.getByTestId("file-edit")).toBeVisible()
      await page.getByTestId("file-edit").click()
      const editor = page.getByTestId("file-editor")
      await editor.fill("one line\nedited line\n")
      await page.getByTestId("file-save").click()
      await expect(page.getByTestId("file-saved")).toBeVisible()
      expect(fs.readFileSync(path.join(dir, "hello.txt"), "utf8")).toContain("edited line")
      // select text and send it to the agent
      await page.getByTestId("file-edit").click()
      await editor.click()
      await editor.press("Control+a")
      await expect(page.getByTestId("file-selection-send")).toBeVisible()
      await page.getByTestId("file-selection-send").click()
      await page.locator('nav button[data-view="chats"]').click()
      await expect(page.locator("#composer-input")).toHaveValue(/Фрагмент из файла/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("board cards can be dragged between columns", async ({ page }) => {
    await mockOpencode(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.getByRole("button", { name: "Show as board" }).click()
    const card = page.getByTestId("board-card-ses_ui")
    const backlog = page.getByTestId("board-column-backlog")
    await expect(card).toBeVisible()
    await card.dragTo(backlog)
    await expect(backlog.getByTestId("board-card-ses_ui")).toBeVisible()
  })

  test("phone settings show a QR code for the pairing link", async ({ page }) => {
    await page.route("**/local/remote/status", (route) =>
      route.fulfill({
        json: { enabled: true, port: 5274, token: "secret-token-123", urls: ["http://192.168.1.50:5274/?token=secret-token-123"] },
      }),
    )
    await mockOpencode(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="settings"]').click()
    await expect(page.getByTestId("phone-qr")).toBeVisible()
    await expect(page.getByTestId("phone-section")).toContainText("192.168.1.50")
  })

  test("preview finds local servers and publishes an artifact", async ({ page }) => {
    await mockOpencode(page)
    await page.route("**/local/preview/ports", (route) => route.fulfill({ json: { ok: true, found: [{ port: 5173, url: "http://127.0.0.1:5173/", status: 200 }] } }))
    await page.route("**/local/artifacts", (route) =>
      route.fulfill({ json: { ok: true, item: { id: "art_ui", title: "http://127.0.0.1:1/", url: "http://127.0.0.1/artifacts/art_ui.html", createdAt: Date.now() } } }),
    )
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="preview"]').click()
    await page.getByTestId("preview-url").fill("http://127.0.0.1:1/")
    await page.getByTestId("preview-find-ports").click()
    await expect(page.getByTestId("preview-note")).toContainText("5173")
    await page.getByTestId("preview-artifact").click()
    await expect(page.getByTestId("preview-note")).toContainText(/артефакт|artifact/i)
  })

  test("security tab lists secrets and saved permissions, saves a secret and scans diffs", async ({ page }) => {
    await mockOpencode(page)
    const secrets = [{ name: "API_KEY", scope: "project" }]
    let savedSecret: unknown = null
    await page.route(/\/oc\/api\/experimental\/secret.*/, (route) => {
      const method = route.request().method()
      if (method === "GET") return route.fulfill({ json: { data: secrets } })
      if (method === "PUT") {
        savedSecret = JSON.parse(route.request().postData() ?? "{}")
        secrets.push({ name: "NEW_SECRET", scope: "project" })
        return route.fulfill({ json: {} })
      }
      return route.fulfill({ json: {} })
    })
    let deletedPermission = ""
    await page.route("**/oc/api/permission/saved", (route) =>
      route.fulfill({ json: { data: [{ id: "perm_1", action: "shell", resource: "npm test" }] } }),
    )
    await page.route("**/oc/api/permission/saved/*", (route) => {
      deletedPermission = route.request().url().split("/").pop() || ""
      return route.fulfill({ json: {} })
    })
    await page.route("**/oc/api/session/ses_ui/diff", (route) =>
      route.fulfill({ json: { data: [{ file: "config.ts", status: "modified", additions: 1, deletions: 0, patch: "+const key = 'oc_sk_leaked_key_value'" }] } }),
    )
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="autonomy"]').click()
    await page.getByTestId("autonomy-tab-security").click()
    await expect(page.getByTestId("secret-list")).toContainText("API_KEY")
    await expect(page.getByTestId("saved-permissions")).toContainText("npm test")
    await page.getByTestId("secret-name").fill("NEW_SECRET")
    await page.getByTestId("secret-value").fill("super-secret-value")
    await page.getByTestId("secret-save").click()
    await expect.poll(() => savedSecret).toMatchObject({ name: "NEW_SECRET", value: "super-secret-value", scope: "project" })
    await expect(page.getByTestId("secret-list")).toContainText("NEW_SECRET")
    await page.getByRole("button", { name: /Удалить разрешение|Delete permission/ }).click()
    await expect.poll(() => deletedPermission).toBe("perm_1")
    await page.getByTestId("leak-scan").click()
    await expect(page.getByTestId("leak-list")).toContainText("config.ts")
  })

  test("direct Go API tab saves config, reads usage and renders the direct reply", async ({ page }) => {
    await mockOpencode(page)
    let chatBody: { prompt?: string; cwd?: string } | null = null
    await page.route("**/local/go/status", (route) =>
      route.fulfill({ json: { ok: true, configured: true, keyTail: "1234", baseUrl: "https://opencode.ai/inference/go", model: "deepseek-v4.1-flash" } }),
    )
    await page.route("**/local/go/usage", (route) =>
      route.fulfill({ json: { ok: true, rolling: { percent: 12, limited: false }, weekly: { percent: 30, limited: false }, monthly: { percent: 40, limited: false } } }),
    )
    await page.route("**/local/go/config", (route) =>
      route.fulfill({ json: { ok: true, configured: true, keyTail: "9999", baseUrl: "https://opencode.ai/inference/go", model: "mock-model" } }),
    )
    await page.route("**/local/go/chat", (route) => {
      chatBody = JSON.parse(route.request().postData() ?? "{}")
      return route.fulfill({ json: { ok: true, reply: "Прямой ответ готов", steps: [{ tool: "read_file", args: "{}", result: "ok" }], tokens: 42 } })
    })
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="autonomy"]').click()
    await page.getByTestId("autonomy-tab-direct").click()
    await expect(page.getByTestId("go-model")).toHaveValue("deepseek-v4.1-flash")
    await page.getByTestId("go-key").fill("oc_sk_new_key_9999")
    await page.getByTestId("go-model").fill("mock-model")
    await page.getByTestId("go-save").click()
    await expect(page.getByTestId("autonomy-note")).toContainText("Настройки сохранены")
    await expect(page.getByTestId("go-model")).toHaveValue("mock-model")
    await page.getByTestId("go-usage").click()
    await expect(page.getByTestId("go-usage-line")).toContainText("12%")
    await page.getByTestId("go-prompt").fill("прочитай файл")
    await page.getByTestId("go-send").click()
    await expect(page.getByTestId("go-reply")).toContainText("Прямой ответ готов")
    expect(chatBody?.prompt).toBe("прочитай файл")
  })

  test("ACP tab starts an agent and shows its answer", async ({ page }) => {
    await mockOpencode(page)
    let prompted = ""
    await page.route("**/local/acp/agents", (route) =>
      route.fulfill({ json: { ok: true, agents: [{ id: "opencode", label: "OpenCode", command: "opencode", args: ["acp"], installed: true }] } }),
    )
    await page.route("**/local/acp/start", (route) => route.fulfill({ json: { ok: true, id: "acp_ui", sessionId: "sess_1" } }))
    await page.route("**/local/acp/prompt", (route) => {
      prompted = String(JSON.parse(route.request().postData() ?? "{}").text ?? "")
      return route.fulfill({ json: { ok: true, text: "Ответ ACP-агента", stopReason: "end_turn" } })
    })
    await page.route("**/local/acp/stop", (route) => route.fulfill({ json: { ok: true } }))
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="autonomy"]').click()
    await page.getByTestId("autonomy-tab-acp").click()
    await expect(page.getByTestId("acp-agents")).toContainText("OpenCode")
    await page.getByRole("button", { name: /Запустить|Start/ }).first().click()
    await expect(page.getByTestId("acp-prompt")).toBeVisible()
    await page.getByTestId("acp-prompt").fill("Привет, ACP")
    await page.getByTestId("acp-send").click()
    await expect(page.getByTestId("acp-answer")).toContainText("Ответ ACP-агента")
    expect(prompted).toBe("Привет, ACP")
  })

  test("network tab exports and imports Studio state and imports an exported chat", async ({ page }) => {
    await mockOpencode(page)
    let imported: { info?: unknown; messages?: unknown } | null = null
    await page.route("**/oc/api/experimental/session/import", (route) => {
      imported = JSON.parse(route.request().postData() ?? "{}")
      return route.fulfill({ json: { data: {} } })
    })
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="autonomy"]').click()
    await page.getByTestId("autonomy-tab-network").click()
    const downloadPromise = page.waitForEvent("download")
    await page.getByTestId("sync-export").click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe("opencode-studio-state.json")
    const tmp = path.join(os.tmpdir(), `studio-sync-${Date.now()}.json`)
    fs.writeFileSync(tmp, JSON.stringify({ keys: { "ocstudio.testKey": "west" } }))
    await page.getByTestId("sync-import").setInputFiles(tmp)
    await expect.poll(() => page.evaluate(() => localStorage.getItem("ocstudio.testKey"))).toBe("west")
    fs.rmSync(tmp, { force: true })
    const chatTmp = path.join(os.tmpdir(), `studio-chat-${Date.now()}.json`)
    fs.writeFileSync(chatTmp, JSON.stringify({ info: { id: "ses_imported", title: "Imported" }, messages: [{ id: "m1", type: "user", text: "hi" }] }))
    await page.getByTestId("chat-import").setInputFiles(chatTmp)
    await expect.poll(() => Boolean(imported)).toBe(true)
    expect(imported).toMatchObject({ info: { id: "ses_imported" } })
    fs.rmSync(chatTmp, { force: true })
  })

  test("diff drawer leaves line notes, sends them to chat and switches to side-by-side", async ({ page }) => {
    await mockOpencode(page)
    await page.route("**/oc/api/session/ses_ui/diff", (route) =>
      route.fulfill({
        json: {
          data: [
            {
              file: "src/app.ts",
              status: "modified",
              additions: 1,
              deletions: 1,
              patch: "@@ -1,2 +1,2 @@\n-const a = 1\n+const a = 2\n console.log(a)",
            },
          ],
        },
      }),
    )
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.getByText("Сделай фичу")).toBeVisible()
    await page.getByRole("button", { name: /Изменения файлов|File changes/ }).click()
    const dialog = page.getByRole("dialog", { name: /Изменения файлов|File changes/ })
    await expect(dialog).toBeVisible()
    await dialog.locator("summary").first().click()
    await dialog.getByText("+const a = 2").click()
    await dialog.locator("input").first().fill("Назови переменную понятнее")
    await dialog.getByRole("button", { name: /добавить|add/i }).click()
    await expect(dialog).toContainText("Назови переменную понятнее")
    await page.getByTestId("diff-split").click()
    await expect(page.getByTestId("diff-split-view")).toBeVisible()
    await dialog.getByRole("button", { name: /в чат|to chat/i }).click()
    await expect(page.locator("#composer-input")).toHaveValue(/src\/app\.ts/)
    await expect(page.locator("#composer-input")).toHaveValue(/Назови переменную понятнее/)
  })

  test("inspector is resizable like the browser pane, the chat shrinks, and the agent terminal scrolls", async ({ page }) => {
    await mockOpencode(page)
    const longTerminal = Array.from({ length: 60 }, (_, index) => `line ${index + 1}: output text`).join("\n")
    await page.route("**/oc/api/experimental/session/ses_ui/terminal/read*", (route) =>
      route.fulfill({ json: { data: { screen: { text: longTerminal } } } }),
    )
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.getByText("Готово: фича сделана.")).toBeVisible()
    const pane = page.getByTestId("inspector-pane")
    const chat = page.locator("section.glass").first()
    const before = await pane.boundingBox()
    const chatBefore = await chat.boundingBox()
    const handle = page.getByTestId("inspector-resize")
    const hb = await handle.boundingBox()
    expect(before && chatBefore && hb).toBeTruthy()
    await page.mouse.move(hb!.x + hb!.width / 2, hb!.y + 120)
    await page.mouse.down()
    await page.mouse.move(hb!.x - 90, hb!.y + 120, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await pane.boundingBox())!.width).toBeGreaterThan(before!.width + 50)
    const after = await pane.boundingBox()
    const chatAfter = await chat.boundingBox()
    expect(chatAfter!.width).toBeLessThan(chatBefore!.width - 50)
    expect(Number(await page.evaluate(() => localStorage.getItem("ocstudio.inspectorWidth")))).toBeGreaterThan(before!.width)
    expect(after!.width).toBeGreaterThan(before!.width)
    // keyboard resize with ArrowLeft widens it further
    await handle.focus()
    await page.keyboard.press("ArrowLeft")
    await expect.poll(async () => Math.round((await pane.boundingBox())!.width)).toBeGreaterThan(Math.round(after!.width))

    // the terminal content is taller than its box and can scroll to the bottom
    await page.getByTestId("agent-terminal-load").click()
    const terminal = page.getByTestId("agent-terminal")
    await expect(terminal).toContainText("line 60: output text")
    const scrolled = await terminal.evaluate((element) => {
      const canScroll = element.scrollHeight > element.clientHeight
      element.scrollTop = element.scrollHeight
      return { canScroll, top: element.scrollTop, max: element.scrollHeight - element.clientHeight }
    })
    expect(scrolled.canScroll).toBe(true)
    expect(scrolled.top).toBeGreaterThan(0)
    expect(scrolled.top).toBeGreaterThanOrEqual(scrolled.max - 2)
  })

  test("settings lists the new hotkeys", async ({ page }) => {
    await mockOpencode(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[data-view="settings"]').click()
    const section = page.locator("section", { hasText: "Ctrl Alt Q" }).first()
    await expect(section).toContainText("Ctrl Alt Q")
    await expect(section).toContainText("Ctrl Alt Space")
    await expect(section).toContainText("Ctrl Shift B")
    await expect(section).toContainText("Ctrl Alt N")
    await expect(section).toContainText("Ctrl Shift T")
    await expect(section).toContainText("Ctrl ,")
  })

  test("files dropped on the composer become attachments", async ({ page }) => {
    await mockOpencode(page)
    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await expect(page.locator("#composer-input")).toBeVisible()
    await page.evaluate(() => {
      const input = document.getElementById("composer-input")
      const target = input?.closest("div[class*='border-t']") ?? input?.parentElement
      if (!target) return
      const file = new File(["hello attachment"], "note.txt", { type: "text/plain" })
      const data = new DataTransfer()
      data.items.add(file)
      target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: data }))
      target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }))
    })
    await expect(page.getByText("note.txt")).toBeVisible()
  })
})
