// OpenCode Studio browser bridge.
// Installed by the OpenCode Studio desktop app; the app replaces this file when
// it changes. The tools drive the browser pane beside the chat, which is also
// where the person signs in, so the agent and the person share one profile.
import { Plugin } from "@opencode/plugin"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const STATE_FILE = path.join(
  process.env.APPDATA || os.homedir(),
  "OpenCode Studio",
  "browser-bridge.json",
)

function bridge() {
  let raw
  try {
    raw = fs.readFileSync(STATE_FILE, "utf8")
  } catch {
    throw new Error("OpenCode Studio is not running. Ask the person to open the app window, then retry.")
  }
  let state
  try {
    state = JSON.parse(raw)
  } catch {
    throw new Error("OpenCode Studio left a broken bridge file. Restart the app and retry.")
  }
  if (!state || typeof state.url !== "string" || typeof state.token !== "string") {
    throw new Error("OpenCode Studio did not publish its bridge address. Restart the app and retry.")
  }
  return state
}

async function call(action, args = {}, timeoutMs = 25_000) {
  const state = bridge()
  let response
  try {
    response = await fetch(`${state.url}/local/browser/command`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-studio-token": state.token },
      body: JSON.stringify({ action, args, timeoutMs }),
      signal: AbortSignal.timeout(timeoutMs + 8_000),
    })
  } catch (error) {
    throw new Error(`OpenCode Studio did not answer (${error && error.message ? error.message : error}). Is the app still open?`)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.error) {
    throw new Error(data.message || data.error || `OpenCode Studio refused the command (${response.status})`)
  }
  return data.result
}

function asText(value) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2)
}

function snapshotText(page) {
  if (!page || typeof page !== "object") return asText(page)
  const elements = Array.isArray(page.elements) ? page.elements : []
  const lines = [
    `URL: ${page.url || "?"}`,
    `Title: ${page.title || "?"}`,
    "",
    `Interactive elements (${elements.length}), use their ref with studio_browser_click / studio_browser_type:`,
  ]
  for (const element of elements) {
    const parts = [`[${element.ref}]`, element.tag]
    if (element.type) parts.push(`type=${element.type}`)
    if (element.role) parts.push(`role=${element.role}`)
    const label = element.text || element.name || element.value
    if (label) parts.push(JSON.stringify(String(label).slice(0, 120)))
    if (element.href) parts.push(element.href)
    if (element.disabled) parts.push("disabled")
    lines.push(parts.join(" "))
  }
  lines.push("", "Page text:", String(page.text || "").slice(0, 12_000))
  return lines.join("\n")
}

const tabInput = {
  type: "string",
  description: "Tab id from studio_browser_tabs, or its position as a number in text. Defaults to the active tab.",
}

const namespace = { name: "studio_browser", description: "The browser pane beside the chat in OpenCode Studio" }

export default Plugin.define({
  id: "opencode-studio-browser",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.namespace(namespace)

      editor.add({
        name: "open",
        description:
          "Open a URL in the browser pane beside the chat and wait until the page loads. Use this whenever the page needs the person's sign-in (Instagram, a bank, a local admin page) or when they should see the page themselves: the person logs in inside the same pane and the agent keeps the same session.",
        input: {
          type: "object",
          properties: {
            url: { type: "string", description: "Address to open; a bare domain becomes https://" },
            waitMs: { type: "number", description: "How long to wait for the page to load, at most 20000" },
          },
          required: ["url"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => {
          const result = await call("open", { url: input.url, waitMs: input.waitMs }, 35_000)
          const tab = result && result.tab ? result.tab : null
          return {
            content: `Opened ${tab ? tab.url || input.url : input.url}${tab && tab.title ? ` - ${tab.title}` : ""}. The page is in the browser pane; the person can sign in there. Use studio_browser_snapshot to read it.`,
          }
        },
      })

      editor.add({
        name: "tabs",
        description: "List the tabs of the browser pane: their ids, addresses and titles, and which one is active.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: namespace.name, codemode: true },
        execute: async () => ({ content: asText(await call("tabs")) }),
      })

      editor.add({
        name: "snapshot",
        description:
          "Read the page in the browser pane: address, title, visible page text, and every interactive element with a ref number, selector and label. Take a snapshot before clicking so refs are current.",
        input: {
          type: "object",
          properties: { tab: tabInput },
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({ content: snapshotText(await call("snapshot", { tab: input.tab }, 25_000)) }),
      })

      editor.add({
        name: "click",
        description:
          "Click an element in the browser pane. Pass a ref from the last snapshot, a CSS selector, or visible text such as 'Войти'. The page may navigate; take a fresh snapshot afterwards.",
        input: {
          type: "object",
          properties: {
            ref: { type: "number", description: "Ref number from studio_browser_snapshot" },
            selector: { type: "string", description: "CSS selector, when a ref is not available" },
            text: { type: "string", description: "Visible text of a link or button" },
            tab: tabInput,
          },
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(await call("click", { ref: input.ref, selector: input.selector, text: input.text, tab: input.tab })),
        }),
      })

      editor.add({
        name: "type",
        description:
          "Type into an input, textarea or contenteditable element in the browser pane. Set submit=true to press Enter and submit the form. Prefer letting the person type their own passwords.",
        input: {
          type: "object",
          properties: {
            ref: { type: "number", description: "Ref number from studio_browser_snapshot" },
            selector: { type: "string", description: "CSS selector, when a ref is not available" },
            text: { type: "string", description: "Text to type" },
            submit: { type: "boolean", description: "Press Enter and submit the form after typing" },
            tab: tabInput,
          },
          required: ["text"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(
            await call("type", { ref: input.ref, selector: input.selector, text: input.text, submit: input.submit, tab: input.tab }),
          ),
        }),
      })

      editor.add({
        name: "evaluate",
        description:
          "Run JavaScript on the page in the browser pane and return the JSON value it produces. Use it for reading data that the snapshot does not show; it cannot use Node or the app.",
        input: {
          type: "object",
          properties: {
            script: { type: "string", description: "JavaScript body; the last expression is the result" },
            tab: tabInput,
          },
          required: ["script"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(await call("evaluate", { script: input.script, tab: input.tab }, 30_000)),
        }),
      })

      editor.add({
        name: "control",
        description: "Navigate the browser pane: back, forward, reload, navigate to a URL, open a new tab or close a tab.",
        input: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["back", "forward", "reload", "navigate", "newTab", "closeTab"] },
            url: { type: "string", description: "For navigate and newTab" },
            tab: tabInput,
          },
          required: ["action"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(await call("control", { action: input.action, url: input.url, tab: input.tab }, 30_000)),
        }),
      })

      editor.add({
        name: "screenshot",
        description: "Take a picture of the page in the browser pane. The picture is returned as an attachment and shown in the chat.",
        input: { type: "object", properties: { tab: tabInput }, additionalProperties: false },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => {
          const result = await call("screenshot", { tab: input.tab }, 20_000)
          const dataUrl = String(result && result.dataUrl ? result.dataUrl : "")
          if (!dataUrl.startsWith("data:image/")) return { content: "The page did not return a picture." }
          return {
            content: [
              { type: "text", text: `Screenshot of ${result.url || "the page"}` },
              { type: "file", uri: dataUrl, mime: "image/png", name: `browser-${Date.now()}.png` },
            ],
          }
        },
      })
    })
  },
})
