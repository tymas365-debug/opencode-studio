import type { MessageInfo, SessionGoal, SessionInfo } from "./types"

/** Everything the goal loop needs that does not touch React. */

export const GOALS_KEY = "ocstudio.goals"

export function goalTokens(session: SessionInfo | undefined): number {
  return (session?.tokens?.input ?? 0) + (session?.tokens?.cache?.read ?? 0) + (session?.tokens?.output ?? 0)
}

export function loadGoals(): Record<string, SessionGoal> {
  try {
    if (typeof window === "undefined") return {}
    const parsed = JSON.parse(window.localStorage.getItem(GOALS_KEY) || "{}")
    if (!parsed || typeof parsed !== "object") return {}
    const goals: Record<string, SessionGoal> = {}
    for (const [id, value] of Object.entries(parsed)) {
      if (!value || typeof value !== "object") continue
      const goal = value as SessionGoal
      if (!goal.text) continue
      // A reload must not silently start spending: wait for an explicit resume.
      goals[id] = goal.status === "active" ? { ...goal, status: "paused", reason: "reload" } : goal
    }
    return goals
  } catch {
    return {}
  }
}

export function goalPrompt(goal: SessionGoal, first: boolean): string {
  return [
    `Цель сессии: ${goal.text}`,
    "",
    first
      ? "Начни выполнять цель. План — коротко, затем первый шаг."
      : "Продолжай выполнять цель. Сначала коротко проверь, что уже сделано, затем сделай следующий шаг.",
    "Не задавай уточняющих вопросов, если можешь действовать сам.",
    "Когда критерий выполнен — последней строкой ответа напиши ровно: ГОТОВО",
  ].join("\n")
}

function lastAssistantText(messages: MessageInfo[]): string {
  const last = [...messages].reverse().find((message) => message.type === "assistant")
  if (!last) return ""
  return (last.content ?? [])
    .filter((part) => part.type === "text" && part.text)
    .map((part) => part.text ?? "")
    .join("\n")
    .trim()
}

/** Only an exact final line counts: "ещё не готово" must not end the loop. */
export function declaredDone(messages: MessageInfo[]): boolean {
  const text = lastAssistantText(messages)
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean)
  // The marker may sit above a closing line like "Итог: …"; look at the last three.
  return lines.slice(-3).some((line) => /^готово$/i.test(line.replace(/[`*_#>]/g, "").replace(/[.!]+$/, "").trim()))
}

export function toolCount(messages: MessageInfo[]): number {
  const last = [...messages].reverse().find((message) => message.type === "assistant")
  return (last?.content ?? []).filter((part) => part.type === "tool").length
}
