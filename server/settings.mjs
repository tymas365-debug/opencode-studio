import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * Small settings file shared by the local routes: the admin page writes it, the
 * update channel reads it. Not a database — a JSON file next to the app data.
 */
export const SETTINGS_FILE = path.join(process.env.APPDATA || os.homedir(), "OpenCode Studio", "settings.json")

export function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"))
  } catch {
    return {}
  }
}

export function writeSettings(next) {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true })
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), "utf8")
}
