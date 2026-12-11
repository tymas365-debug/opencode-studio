#!/usr/bin/env node
import { CAPABILITIES, capabilityReport } from "../server/capabilities.mjs"

/**
 * Checks the live OpenCode service against the table in server/capabilities.mjs.
 *
 * OpenCode ships almost daily and several endpoints are experimental upstream.
 * Run this before a release (and nightly, if CI exists): a missing `required`
 * endpoint means the chat is broken for users, not just one screen.
 *
 *   0 — everything required answers
 *   1 — a required endpoint is gone: the contract broke
 *   2 — no service to check against (OpenCode is not running)
 */

const report = await capabilityReport({ force: true })

if (!report.online) {
  console.error("OpenCode не запущен: проверять нечего. Открой приложение или сервис и повтори.")
  process.exit(2)
}

const state = (value) => (value === true ? "ok" : value === false ? "НЕТ" : "?")

console.log(`Сервис OpenCode v${report.version ?? "?"} · Studio проверена до v${report.tested}`)
if (report.ahead) console.log("! Сервис новее проверенной версии — возможны расхождения.")
console.log("")

const width = Math.max(...Object.keys(CAPABILITIES).map((name) => name.length))
for (const [name, capability] of Object.entries(CAPABILITIES)) {
  const value = report.features[name]
  const mark = capability.required ? "обязательна" : "опция"
  console.log(`${name.padEnd(width)}  ${state(value).padEnd(4)}  ${mark.padEnd(11)}  ${capability.path}`)
}

console.log("")

if (report.unknown.length) {
  console.log(`Не ответили (считаются доступными): ${report.unknown.join(", ")}`)
}
if (report.unprobed.length) {
  console.log(`Не проверяются без сессии: ${report.unprobed.join(", ")}`)
}
if (report.missing.length) {
  console.log(`Недоступны: ${report.missing.join(", ")}`)
}

if (report.requiredMissing.length) {
  console.error(`\nКонтракт сломан: нет обязательных эндпоинтов — ${report.requiredMissing.join(", ")}`)
  process.exit(1)
}

console.log("\nОбязательные эндпоинты на месте.")
