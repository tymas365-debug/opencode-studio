import { test, expect } from "@playwright/test"
import { readToken } from "./helpers"

test.describe("history search", () => {
  test("the index answers with hits or reports that it is still building", async ({ request, page }) => {
    const token = await readToken(page)
    const response = await request.get("/local/search?q=handoff", { headers: { "x-studio-token": token } })
    expect(response.status()).toBe(200)

    const body = await response.json()
    expect(Array.isArray(body.data)).toBe(true)
    expect(typeof body.building).toBe("boolean")
    for (const hit of body.data) {
      expect(typeof hit.sessionID).toBe("string")
      expect(typeof hit.messageID).toBe("string")
      expect(typeof hit.snippet).toBe("string")
      expect(["user", "assistant"]).toContain(hit.role)
    }
  })

  test("a one-character query does not start a scan", async ({ request, page }) => {
    const token = await readToken(page)
    const response = await request.get("/local/search?q=a", { headers: { "x-studio-token": token } })
    const body = await response.json()
    expect(body.data).toEqual([])
  })
})
