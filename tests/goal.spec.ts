import { test, expect } from "@playwright/test"
import { declaredDone, goalPrompt, toolCount } from "../src/lib/goal"
import type { MessageInfo, SessionGoal } from "../src/lib/types"

const assistant = (parts: MessageInfo["content"]): MessageInfo => ({ id: "m", type: "assistant", content: parts })
const text = (value: string): MessageInfo => assistant([{ type: "text", text: value }])

test.describe("goal loop rules", () => {
  test("only an exact final line ends the goal", () => {
    expect(declaredDone([text("Сделал всё.\n\n**ГОТОВО**")])).toBe(true)
    expect(declaredDone([text("ГОТОВО.")])).toBe(true)
    expect(declaredDone([text("Пока не готово")])).toBe(false)
    expect(declaredDone([text("ГОТОВО, но остался вопрос")])).toBe(false)
    expect(declaredDone([text("готово к ревью")])).toBe(false)
    expect(declaredDone([])).toBe(false)
  })

  test("a silent turn is counted, a turn with tools resets nothing", () => {
    expect(toolCount([text("подумал и ответил")])).toBe(0)
    expect(
      toolCount([
        assistant([
          { type: "text", text: "читаю" },
          { type: "tool", id: "t1", name: "read", state: { status: "completed" } },
          { type: "tool", id: "t2", name: "shell", state: { status: "completed" } },
        ]),
      ]),
    ).toBe(2)
  })

  test("the continuation prompt states the goal and the finish marker", () => {
    const goal: SessionGoal = {
      text: "довести тесты до зелёного",
      maxTurns: 5,
      maxTokens: 0,
      turns: 1,
      tokensAtStart: 0,
      startedAt: 0,
      status: "active",
    }
    const prompt = goalPrompt(goal, false)
    expect(prompt).toContain("довести тесты до зелёного")
    expect(prompt).toContain("ГОТОВО")
    expect(goalPrompt(goal, true)).toContain("Начни выполнять цель")
  })
})
