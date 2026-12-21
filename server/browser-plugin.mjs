import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Installs the OpenCode plugin that lets the agent drive the browser pane.
 *
 * OpenCode loads every file in the global `plugins/` folder on its own, so the
 * app only has to keep one managed file there up to date. Nothing is written to
 * `opencode.json`, and removing the file removes the tools.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const SOURCE = path.join(here, "opencode-plugin", "opencode-studio-browser.js")

export function browserPluginTarget() {
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return path.join(config, "opencode", "plugins", "opencode-studio-browser.js")
}

export function installBrowserPlugin() {
  let content
  try {
    content = fs.readFileSync(SOURCE, "utf8")
  } catch (error) {
    return { installed: false, path: null, error: `plugin source is missing: ${error.message}` }
  }
  const target = browserPluginTarget()
  try {
    if (fs.readFileSync(target, "utf8") === content) return { installed: false, path: target, unchanged: true }
  } catch {
    /* not installed yet */
  }
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const temporary = `${target}.${process.pid}.tmp`
    fs.writeFileSync(temporary, content, "utf8")
    fs.renameSync(temporary, target)
    return { installed: true, path: target }
  } catch (error) {
    return { installed: false, path: target, error: error.message }
  }
}
