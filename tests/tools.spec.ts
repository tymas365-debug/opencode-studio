import { test, expect } from "@playwright/test"
import { primeStorage, readToken } from "./helpers"

/**
 * Skills, MCP servers and plugins are one question: what can the agent use here.
 * The first two come from the service, so the screen must show them as they are.
 */

test.describe("tools the agent can reach", () => {
  test("the service reports MCP servers and plugins", async ({ request, page }) => {
    const token = await readToken(page)
    const headers = { "x-studio-token": token }

    const mcp = (await (await request.get("/oc/api/mcp", { headers })).json()) as {
      data: { name: string; status?: { status?: string } }[]
    }
    expect(Array.isArray(mcp.data)).toBe(true)
    for (const server of mcp.data) {
      expect(server.name.length).toBeGreaterThan(0)
      expect(typeof server.status?.status).toBe("string")
    }

    const plugins = (await (await request.get("/oc/api/plugin", { headers })).json()) as {
      data: { id: string }[]
    }
    expect(Array.isArray(plugins.data)).toBe(true)
  })

  test("the skills screen lists them with their status", async ({ page }) => {
    await page.route("**/oc/api/mcp", (route) =>
      route.fulfill({
        json: {
          data: [
            { name: "context7", status: { status: "connected" }, title: "Docs" },
            { name: "broken", status: { status: "failed" } },
          ],
        },
      }),
    )
    await page.route("**/oc/api/plugin", (route) =>
      route.fulfill({ json: { data: [{ id: "opencode.tool.input.repair", source: { type: "builtin" } }] } }),
    )

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Skills"]').click()

    await expect(page.getByText("MCP servers", { exact: true })).toBeVisible()
    await expect(page.getByText("context7")).toBeVisible()
    await expect(page.getByText("2 connected")).toBeVisible()
    await expect(page.getByText("online", { exact: true })).toBeVisible()
    await expect(page.getByText("failed")).toBeVisible()
    await expect(page.getByText("Plugins", { exact: true })).toBeVisible()
    await expect(page.getByText("opencode.tool.input.repair")).toBeVisible()
  })

  test("an empty list is explained instead of left blank", async ({ page }) => {
    await page.route("**/oc/api/mcp", (route) => route.fulfill({ json: { data: [] } }))
    await page.route("**/oc/api/plugin", (route) => route.fulfill({ json: { data: [] } }))

    await primeStorage(page, { "ocstudio.lang": "en" })
    await page.goto("/")
    await page.locator('nav button[aria-label="Skills"]').click()

    await expect(page.getByText("No MCP servers. They are added in OpenCode (opencode mcp add).")).toBeVisible()
    await expect(page.getByText("No plugins.")).toBeVisible()
  })
})
