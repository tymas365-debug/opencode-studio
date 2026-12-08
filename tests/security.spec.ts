import { test, expect } from "@playwright/test"
import { readToken } from "./helpers"

test.describe("local API guard", () => {
  test("protected routes answer 401 without the token", async ({ request }) => {
    for (const path of [
      "/local/state",
      "/local/voice/state",
      "/local/admin/status",
      "/local/search?q=test",
      "/local/console/output?id=x",
      "/oc/session",
    ]) {
      const response = await request.get(path)
      expect(response.status(), path).toBe(401)
      expect((await response.json()).error).toBe("unauthorized")
    }
  })

  test("the token unlocks machine state and reports the environment", async ({ request, page }) => {
    const token = await readToken(page)
    const response = await request.get("/local/state", { headers: { "x-studio-token": token } })
    expect(response.status()).toBe(200)

    const state = await response.json()
    expect(state.platform).toBe(process.platform)
    expect(state.cli === null || typeof state.cli === "string").toBe(true)
    expect(Array.isArray(state.issues)).toBe(true)
    for (const issue of state.issues) {
      expect(typeof issue.code).toBe("string")
      expect(["warning", "error"]).toContain(issue.level)
    }
    // The CLI is the one external thing Studio cannot bundle, so the state must name it.
    if (state.cli) expect(state.cli.toLowerCase()).toContain("opencode")
  })

  test("the token also works as a query parameter", async ({ request, page }) => {
    const token = await readToken(page)
    const response = await request.get(`/local/admin/status?token=${token}`)
    expect(response.status()).toBe(200)
    expect(await response.json()).toHaveProperty("locked")
  })

  test("generated audio stays tokenless for <audio src>", async ({ request }) => {
    const response = await request.get("/local/voice/audio/does-not-exist.wav")
    expect(response.status()).not.toBe(401)
  })
})
