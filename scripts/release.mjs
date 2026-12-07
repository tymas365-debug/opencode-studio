import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Builds release/update.json for the in-app updater.
 *
 *   node scripts/release.mjs --base=https://example.com/opencode-studio
 *   node scripts/release.mjs --base=... --notes="What's new"
 *
 * The manifest is plain JSON: { version, url, notes, sha256, size }.
 * Host it next to the installer, then paste its URL in Settings → Diagnostics.
 */
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
const args = process.argv.slice(2)
const flag = (name) => {
  const hit = args.find((item) => item.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : ""
}

const version = pkg.version
const base = (flag("base") || process.env.STUDIO_FEED_BASE || "").replace(/\/+$/, "")
const notes = flag("notes") || process.env.STUDIO_FEED_NOTES || `OpenCode Studio ${version}`

const installer = path.join(root, "release", `OpenCode Studio Setup ${version}.exe`)
if (!fs.existsSync(installer)) {
  console.error(`Нет установщика: ${installer}`)
  console.error("Сначала: npm run dist")
  process.exit(1)
}

const file = fs.readFileSync(installer)
const name = path.basename(installer)
const sha256 = crypto.createHash("sha256").update(file).digest("hex")
const url = base ? `${base}/${encodeURIComponent(name)}` : ""

const manifest = {
  version,
  url,
  notes,
  sha256,
  size: file.length,
}
const target = path.join(root, "release", "update.json")
fs.writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`, "utf8")

console.log(`update.json → ${target}`)
console.log(`version ${version} · ${(file.length / 1024 / 1024).toFixed(1)} MB · sha256 ${sha256.slice(0, 16)}…`)
if (!url) {
  console.log("URL пустой: укажи --base=https://… (или переменную STUDIO_FEED_BASE), чтобы ссылка вела на установщик.")
}
