import { test, expect } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import { readToken } from "./helpers"

/**
 * Recurring tasks: create, list, toggle, remove. The timer itself is a minute
 * tick, so the rules that matter here are validation and persistence.
 */

const FILE = path.join(
  process.env.APPDATA || path.join(process.env.USERPROFILE || "", "AppData", "Roaming"),
  "OpenCode Studio",
  "schedule.json",
)

test.describe("schedule", () => {
  test.beforeEach(() => {
    try {
      fs.rmSync(FILE, { force: true })
    } catch {
      /* nothing to clean */
    }
  })

  test("a job is created, toggled and removed", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }

    const created = (await (
      await request.post("/local/schedule", {
        headers,
        data: { prompt: "прогони тесты и пришли отчёт", everyMinutes: 1, title: "утренние тесты" },
      })
    ).json()) as { ok: boolean; job: { id: string; everyMinutes: number; enabled: boolean } }

    expect(created.ok).toBe(true)
    // Below five minutes the interval is raised: the timer ticks once a minute.
    expect(created.job.everyMinutes).toBe(5)
    expect(created.job.enabled).toBe(true)

    const list = (await (await request.get("/local/schedule", { headers })).json()) as {
      jobs: { id: string; title: string; due: boolean }[]
    }
    expect(list.jobs.map((job) => job.title)).toContain("утренние тесты")

    const off = (await (
      await request.post("/local/schedule/toggle", { headers, data: { id: created.job.id, enabled: false } })
    ).json()) as { ok: boolean; job: { enabled: boolean } }
    expect(off).toMatchObject({ ok: true, job: { enabled: false } })

    const removed = (await (
      await request.post("/local/schedule/remove", { headers, data: { id: created.job.id } })
    ).json()) as { ok: boolean }
    expect(removed.ok).toBe(true)

    const empty = (await (await request.get("/local/schedule", { headers })).json()) as { jobs: unknown[] }
    expect(empty.jobs).toHaveLength(0)
  })

  test("an empty prompt and an unknown job are refused", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }

    const empty = (await (
      await request.post("/local/schedule", { headers, data: { prompt: "   ", everyMinutes: 30 } })
    ).json()) as { ok: boolean; error: string }
    expect(empty).toMatchObject({ ok: false, error: "prompt-required" })

    const missing = await request.post("/local/schedule/run", { headers, data: { id: "job_nope" } })
    expect(((await missing.json()) as { ok: boolean }).ok).toBe(false)
  })
})
