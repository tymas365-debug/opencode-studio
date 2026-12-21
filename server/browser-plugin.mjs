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
const ORCHESTRATOR_SOURCE = path.join(here, "opencode-plugin", "opencode-studio-orchestrator.js")
const TOOLS_SOURCE = path.join(here, "opencode-plugin", "opencode-studio-tools.js")

export function browserPluginTarget() {
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return path.join(config, "opencode", "plugins", "opencode-studio-browser.js")
}

export function orchestratorPluginTarget() {
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return path.join(config, "opencode", "plugins", "opencode-studio-orchestrator.js")
}

export function toolsPluginTarget() {
  const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return path.join(config, "opencode", "plugins", "opencode-studio-tools.js")
}

function installOne(source, target) {
  let content
  try {
    content = fs.readFileSync(source, "utf8")
  } catch (error) {
    return { installed: false, path: null, error: `plugin source is missing: ${error.message}` }
  }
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

export function installBrowserPlugin() {
  const browser = installOne(SOURCE, browserPluginTarget())
  const orchestrator = installOne(ORCHESTRATOR_SOURCE, orchestratorPluginTarget())
  const tools = installOne(TOOLS_SOURCE, toolsPluginTarget())
  if (browser.error) return browser
  if (orchestrator.error) return orchestrator
  if (tools.error) return tools
  return {
    installed: browser.installed || orchestrator.installed || tools.installed,
    path: browser.path,
    unchanged: !browser.installed && !orchestrator.installed && !tools.installed,
  }
}
