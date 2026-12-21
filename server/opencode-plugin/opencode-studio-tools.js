// OpenCode Studio UI bridge.
// Installed by the OpenCode Studio desktop app. Gives the agent a few tools to
// drive the Studio window itself: open a page in Preview, write a note and ask
// the person a question.
import { Plugin } from "@opencode/plugin"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const STATE_FILE = path.join(process.env.APPDATA || os.homedir(), "OpenCode Studio", "browser-bridge.json")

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

async function event(payload) {
  const state = bridge()
  const response = await fetch(`${state.url}/local/studio-tools/event`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-studio-token": state.token },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.error) throw new Error(data.error || `Studio refused the action (${response.status})`)
  return data
}

const namespace = { name: "studio_ui", description: "Drive the OpenCode Studio window: preview, notes and human questions" }

export default Plugin.define({
  id: "opencode-studio-tools",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.namespace(namespace)

      editor.add({
        name: "open_preview",
        description: "Open a URL in the person's Preview tab inside OpenCode Studio.",
        input: {
          type: "object",
          properties: { url: { type: "string", description: "http(s) URL to open" } },
          required: ["url"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => {
          const url = String(input?.url || "").trim()
          if (!/^https?:\/\//i.test(url)) return { content: "Refused: url must start with http:// or https://" }
          await event({ type: "open_preview", url })
          return { content: `Opened in Preview: ${url}` }
        },
      })

      editor.add({
        name: "write_note",
        description: "Append text to the person's floating notepad in OpenCode Studio.",
        input: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => {
          const text = String(input?.text || "")
          if (!text.trim()) return { content: "Refused: empty note" }
          await event({ type: "note", text })
          return { content: "Note added to the Studio notepad." }
        },
      })

      editor.add({
        name: "ask_human",
        description: "Ask the person a short question as a card inside OpenCode Studio.",
        input: {
          type: "object",
          properties: { question: { type: "string" } },
          required: ["question"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => {
          const question = String(input?.question || "")
          if (!question.trim()) return { content: "Refused: empty question" }
          await event({ type: "ask", question })
          return { content: "Question delivered to the person. Wait for their next message." }
        },
      })
    })
  },
})
