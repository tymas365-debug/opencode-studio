import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Publishes the current build to GitHub Releases and prints the feed URL.
 *
 *   npm run publish:github
 *   npm run publish:github -- --repo=other-name --private
 *
 * What it does, in order:
 *   1. checks `gh auth status` (the only manual step — `gh auth login`);
 *   2. creates the repository if it does not exist, then pushes `main`;
 *   3. writes update.json pointing at `releases/latest/download`;
 *   4. creates or updates the `v<version>` release with the installer and the manifest;
 *   5. prints the URL to paste into Settings → lock → update feed.
 *
 * The repository must be public for other machines to download release assets.
 */
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const args = process.argv.slice(2)
const flag = (name, fallback = "") => {
  const hit = args.find((item) => item.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const has = (name) => args.includes(`--${name}`)

const run = (command, argv, options = {}) =>
  execFileSync(command, argv, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim()

const step = (text) => console.log(`\n▶ ${text}`)

// 1. GitHub CLI must be signed in — there is no way around it.
try {
  run("gh", ["auth", "status"])
} catch {
  console.error("gh не авторизован. Выполни `gh auth login` и повтори.")
  process.exit(1)
}

const login = run("gh", ["api", "user", "-q", ".login"])
const repo = flag("repo", "opencode-studio")
const visibility = has("private") ? "--private" : "--public"
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
const version = pkg.version
const tag = `v${version}`
const installer = path.join(root, "release", `OpenCode Studio Setup ${version}.exe`)

if (!fs.existsSync(installer)) {
  console.error(`Нет установщика: ${installer}\nСначала: npm run dist`)
  process.exit(1)
}

// 2. Repository and branch.
step(`Репозиторий ${login}/${repo}`)
let exists = true
try {
  run("gh", ["repo", "view", `${login}/${repo}`, "--json", "name"])
} catch {
  exists = false
}
if (!exists) {
  run("gh", ["repo", "create", repo, visibility, "--source", ".", "--remote", "origin", "--push"])
  console.log("создан и запушен")
} else {
  let remote = ""
  try {
    remote = run("git", ["remote", "get-url", "origin"])
  } catch {
    remote = ""
  }
  if (!remote) run("git", ["remote", "add", "origin", `https://github.com/${login}/${repo}.git`])
  const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]) || "main"
  run("git", ["push", "-u", "origin", branch])
  console.log("запушен")
}

// 3. Manifest points at the stable "latest release" URL.
step("update.json")
const base = `https://github.com/${login}/${repo}/releases/latest/download`
run(process.execPath, [
  "scripts/release.mjs",
  `--base=${base}`,
  `--notes=${pkg.description || `OpenCode Studio ${version}`}`,
])
const manifest = path.join(root, "release", "update.json")
console.log(fs.readFileSync(manifest, "utf8").trim())

// 4. Release with both assets. `gh release upload --clobber` keeps it idempotent.
step(`Релиз ${tag}`)
const notes = fs.existsSync(path.join(root, "RELEASE-NOTES.md")) ? "RELEASE-NOTES.md" : null
let released = true
try {
  run("gh", ["release", "view", tag, "--json", "tagName"])
} catch {
  released = false
}
if (!released) {
  const argv = ["release", "create", tag, installer, manifest, "--title", `OpenCode Studio ${version}`]
  argv.push(...(notes ? ["--notes-file", notes] : ["--notes", `OpenCode Studio ${version}`]))
  run("gh", argv)
  console.log("создан")
} else {
  run("gh", ["release", "upload", tag, installer, manifest, "--clobber"])
  console.log("обновлён")
}

// 5. The one thing a human still has to do: paste this into the admin panel.
console.log(`\nГотово. Фид обновлений:\n  ${base}/update.json\n`)
console.log("Настройки → замок → PIN → вставь адрес → Сохранить")
