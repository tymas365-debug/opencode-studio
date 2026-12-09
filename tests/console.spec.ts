import { test, expect } from "@playwright/test"
import { primeStorage, readToken } from "./helpers"

test.describe("console", () => {
  test("the panel mounts a terminal", async ({ page }) => {
    await primeStorage(page)
    await page.goto("/")

    await page.getByRole("button", { name: "More" }).click()
    await page.getByRole("menuitem", { name: "console" }).click()
    await expect(page.getByRole("group", { name: "Console output" })).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole("button", { name: "Close the console" })).toBeVisible()
  })

  test("a command runs in the shell and its output comes back", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token, "content-type": "application/json" }

    const started = await (
      await request.post("/local/console/start", { headers, data: { cwd: process.cwd() } })
    ).json()
    expect(typeof started.id).toBe("string")

    const write = await request.post("/local/console/input", {
      headers,
      data: { id: started.id, text: "echo studio-console-ok\r", raw: true },
    })
    expect(write.status()).toBe(200)

    let output = ""
    for (let attempt = 0; attempt < 20 && !output.includes("studio-console-ok"); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250))
      const chunk = await (
        await request.get(`/local/console/output?id=${started.id}&since=0&raw=1`, { headers })
      ).json()
      output = chunk.chunk ?? ""
    }
    expect(output).toContain("studio-console-ok")

    await request.post("/local/console/stop", { headers, data: { id: started.id } })
  })
})
