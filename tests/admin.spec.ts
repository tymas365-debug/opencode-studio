import { test, expect } from "@playwright/test"
import { readToken } from "./helpers"

const PIN = "test-4242"
let admin = ""

test.describe.configure({ mode: "serial" })

test.describe("admin gate", () => {
  test("the lock is enforced by the server, not the browser", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token }
    const unlock = (pin: string) =>
      request.post("/local/admin/unlock", { headers, data: { pin } })
    const status = async () => (await request.get("/local/admin/status", { headers })).json()

    expect((await status()).locked).toBe(false)

    // Two misses are answered with a countdown, the third turns into a lock.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const response = await unlock("0000")
      expect(response.status()).toBe(401)
      expect((await response.json()).attemptsLeft).toBe(3 - attempt)
    }

    const third = await unlock("0000")
    expect(third.status()).toBe(429)
    const locked = await third.json()
    expect(locked.locked).toBe(true)
    expect(locked.retryAfter).toBeGreaterThan(0)

    // The right PIN does not help while the lock is on — that is the whole point.
    const during = await unlock(PIN)
    expect(during.status()).toBe(429)

    await new Promise((resolve) => setTimeout(resolve, locked.retryAfter * 1000 + 400))

    const after = await unlock(PIN)
    expect(after.status()).toBe(200)
    admin = (await after.json()).token
    expect(admin).toMatch(/^[a-f0-9]{36}$/)
    expect((await status()).locked).toBe(false)
  })

  test("the update feed needs the admin token", async ({ request, page }) => {
    const token = await readToken(page)
    const deny = (headers: Record<string, string>) =>
      request.post("/local/update/feed", { headers, data: { url: "https://example.com/update.json" } })

    expect((await deny({ "x-studio-token": token })).status()).toBe(403)
    expect((await deny({ "x-studio-token": token, "x-studio-admin": "nope" })).status()).toBe(403)
  })

  test("the feed accepts a validated URL and can be cleared", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "x-studio-admin": admin }

    const bad = await request.post("/local/update/feed", {
      headers,
      data: { url: "ftp://example.com/update.json" },
    })
    expect(bad.status()).toBe(400)

    const saved = await request.post("/local/update/feed", {
      headers,
      data: { url: "https://example.com/update.json" },
    })
    expect(saved.status()).toBe(200)
    expect((await saved.json()).feed).toBe("https://example.com/update.json")

    const cleared = await request.post("/local/update/feed", { headers, data: { url: "" } })
    expect((await cleared.json()).feed).toBe("")

    const info = await request.get("/local/update", { headers: { "x-studio-token": token } })
    expect((await info.json()).configured).toBe(false)
  })

  test("a made-up admin token is rejected", async ({ request, page }) => {
    const token = await readToken(page)
    const response = await request.post("/local/update/feed", {
      headers: { "x-studio-token": token, "x-studio-admin": "000000000000000000000000000000000000" },
      data: { url: "" },
    })
    expect(response.status()).toBe(403)
  })
})
