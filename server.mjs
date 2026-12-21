import path from "node:path"
import { fileURLToPath } from "node:url"
import { createStudioServer } from "./server/app.mjs"
import { installBrowserPlugin } from "./server/browser-plugin.mjs"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "dist")
const port = Number(process.env.PORT || 5273)

// The agent's browser tools live in OpenCode's global plugin folder; install
// them before listen() brings the background service up.
const plugin = installBrowserPlugin()
if (plugin.error) console.error(`browser plugin: ${plugin.error}`)

const studio = createStudioServer({ root, port, host: process.env.HOST || "127.0.0.1" })

try {
  const { url } = await studio.listen()
  console.log(`OpenCode Studio → ${url}`)
} catch (error) {
  console.error(`Не удалось запустить сервер: ${error?.message || error}`)
  process.exit(1)
}
