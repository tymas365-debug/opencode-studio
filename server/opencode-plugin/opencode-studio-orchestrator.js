// OpenCode Studio orchestrator bridge ("Conductor" mode).
// Gives one chat tools to start, watch, message and stop other sessions.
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

async function call(action, args = {}, timeoutMs = 30_000) {
  const state = bridge()
  let response
  try {
    response = await fetch(`${state.url}/local/orchestrator/command`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-studio-token": state.token },
      body: JSON.stringify({ action, args }),
      signal: AbortSignal.timeout(timeoutMs + 10_000),
    })
  } catch (error) {
    throw new Error(`OpenCode Studio did not answer (${error && error.message ? error.message : error}).`)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.error) {
    throw new Error(data.error || `OpenCode Studio refused the command (${response.status})`)
  }
  return data
}

function asText(value) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2)
}

const namespace = { name: "studio_orchestrator", description: "Start, watch and steer other OpenCode sessions from OpenCode Studio" }

export default Plugin.define({
  id: "opencode-studio-orchestrator",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.namespace(namespace)

      editor.add({
        name: "start_task",
        description:
          "Start a separate OpenCode session with a task prompt. Use worktree=true to give it an isolated copy of the project folder. Returns the new session id and folder.",
        input: {
          type: "object",
          properties: {
            prompt: { type: "string", description: "Complete, self-contained task for the worker session" },
            directory: { type: "string", description: "Project folder; defaults to the user's home folder" },
            worktree: { type: "boolean", description: "Run in an isolated copy of the project" },
          },
          required: ["prompt"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(await call("start", { prompt: input.prompt, directory: input.directory, worktree: input.worktree }, 60_000)),
        }),
      })

      editor.add({
        name: "list_sessions",
        description: "List recent OpenCode sessions with their working state, title and folder.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { namespace: namespace.name, codemode: true },
        execute: async () => {
          const result = await call("status")
          const lines = (result.sessions || []).map(
            (s) => `${s.id} · ${s.working ? "working" : "idle"} · ${s.title || "(no title)"}${s.parentID ? ` · child of ${s.parentID}` : ""}`,
          )
          return { content: lines.join("\n") || "No sessions." }
        },
      })

      editor.add({
        name: "send_message",
        description: "Send a follow-up message or steering instruction into an existing session.",
        input: {
          type: "object",
          properties: {
            sessionID: { type: "string", description: "Session id returned by start_task or list_sessions" },
            text: { type: "string", description: "Message to send" },
          },
          required: ["sessionID", "text"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(await call("send", { sessionID: input.sessionID, text: input.text })),
        }),
      })

      editor.add({
        name: "wait_sessions",
        description:
          "Wait until the given sessions finish their current turn (up to 120 seconds). Returns status, outcome and the last assistant text for each session.",
        input: {
          type: "object",
          properties: {
            sessionIDs: { type: "array", items: { type: "string" }, description: "Session ids to wait for" },
            timeoutSeconds: { type: "number", description: "How long to wait, at most 120" },
          },
          required: ["sessionIDs"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(await call("wait", { sessionIDs: input.sessionIDs, timeoutSeconds: input.timeoutSeconds }, 130_000)),
        }),
      })

      editor.add({
        name: "interrupt_session",
        description: "Stop the current turn of a running session.",
        input: {
          type: "object",
          properties: { sessionID: { type: "string", description: "Session id to stop" } },
          required: ["sessionID"],
          additionalProperties: false,
        },
        options: { namespace: namespace.name, codemode: true },
        execute: async (input) => ({
          content: asText(await call("interrupt", { sessionID: input.sessionID })),
        }),
      })
    })
  },
})
