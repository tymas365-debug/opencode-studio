import { test, expect } from "@playwright/test"
import { readToken } from "./helpers"

/**
 * Read-only bridge check against the real OpenCode service of this machine.
 * It never creates a session, so it is safe to run on a working desktop.
 */
test.describe("bridge to the OpenCode service", () => {
  test("the session list comes from the live service or reports it is down", async ({ request, page }) => {
    const token = await readToken(page)
    const response = await request.get("/oc/api/session", { headers: { "x-studio-token": token } })
    expect([200, 503]).toContain(response.status())
    if (response.status() === 503) {
      expect((await response.json()).error).toBe("opencode-offline")
      test.skip(true, "OpenCode service is not running on this machine")
    }
    const body = await response.json()
    // The service wraps lists in { data: [...] }.
    const list = Array.isArray(body) ? body : body?.data
    expect(Array.isArray(list)).toBe(true)
  })
})
