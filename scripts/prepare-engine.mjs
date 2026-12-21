import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Makes sure vendor/opencode/opencode-cli.exe exists before packaging:
 * Studio is self-contained and runs its own copy of the OpenCode engine.
 * If the already bundled engine is present, nothing is copied.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const target = path.join(root, "vendor", "opencode", "opencode-cli.exe")
if (fs.existsSync(target)) {
  console.log(`engine: bundled ${target}`)
  process.exit(0)
}

const candidates = []
const appData = process.env.APPDATA || ""
if (appData) {
  for (const folder of ["rune-opencode.stable", "ai.opencode.desktop"]) {
    const cliRoot = path.join(appData, folder, "cli")
    try {
      for (const version of fs.readdirSync(cliRoot)) {
        const file = path.join(cliRoot, version, "opencode-cli.exe")
        if (fs.existsSync(file)) candidates.push({ file, version })
      }
    } catch {
      /* not installed */
    }
  }
  const loose = path.join(appData, "ai.opencode.desktop", "cli", "opencode-cli.exe")
  if (fs.existsSync(loose)) candidates.push({ file: loose, version: null })
}
for (const directory of (process.env.PATH || "").split(path.delimiter)) {
  for (const name of ["opencode-cli.exe", "opencode.exe"]) {
    const file = path.join(directory || ".", name)
    if (fs.existsSync(file)) candidates.push({ file, version: null })
  }
}

const compare = (a, b) => {
  const left = String(a || "").split(".").map((part) => Number.parseInt(part, 10) || 0)
  const right = String(b || "").split(".").map((part) => Number.parseInt(part, 10) || 0)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}
candidates.sort((a, b) => compare(b.version, a.version))
const chosen = candidates[0]
if (!chosen) {
  console.error("engine: opencode-cli.exe not found. Install OpenCode once or copy it to vendor/opencode/opencode-cli.exe")
  process.exit(1)
}
fs.mkdirSync(path.dirname(target), { recursive: true })
fs.copyFileSync(chosen.file, target)
const version = chosen.version || "local"
fs.writeFileSync(path.join(root, "vendor", "opencode", "opencode-cli.version"), `${version}\n`, "utf8")
console.log(`engine: copied ${chosen.file} -> ${target} (${version})`)
