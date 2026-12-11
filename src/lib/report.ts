import type { ApiFailure } from "./api"
import type { CapsReport, LocalState } from "./local"

/**
 * One plain-text block a person can paste into a chat instead of describing the
 * problem. It carries versions, paths and the last failures — never the service
 * password or the studio token.
 */

const CAPABILITY_NAMES: [string, string][] = [
  ["sessions", "сессии"],
  ["messages", "сообщения"],
  ["prompt", "задачи"],
  ["diff", "диффы"],
  ["models", "модели"],
  ["agents", "агенты"],
  ["commands", "команды"],
  ["skills", "скиллы"],
  ["permissions", "разрешения"],
  ["forms", "формы"],
  ["limits", "лимиты"],
  ["export", "экспорт"],
  ["synthetic", "служебные"],
]

const state = (value: boolean | null | undefined) => (value === true ? "да" : value === false ? "нет" : "?")

function clock(at: number): string {
  const date = new Date(at)
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function buildReport(input: {
  app?: string
  platform?: string
  machine: LocalState | null
  caps: CapsReport | null
  failures: ApiFailure[]
}): string {
  const { app, platform, machine, caps, failures } = input
  const service = machine?.service
  const lines = [
    "OpenCode Studio — диагностика",
    new Date().toLocaleString("ru-RU"),
    `приложение: ${app ?? "dev"}${platform ? ` · ${platform}` : ""}`,
    `сервис: ${service?.version ? `v${service.version}` : "версия неизвестна"} · ${service?.healthy ? "на связи" : "нет связи"}`,
    `проверено до: ${caps?.tested ?? "—"}${caps ? ` · сервис новее: ${caps.ahead ? "да" : "нет"}` : ""}`,
    `CLI: ${machine?.cli ?? "не найден"}${machine?.cliVersion ? ` · v${machine.cliVersion}` : ""}${machine?.cliSource ? ` · ${machine.cliSource}` : ""}`,
  ]

  if (caps?.online) {
    lines.push(`возможности: ${CAPABILITY_NAMES.map(([key, label]) => `${label}=${state(caps.features?.[key])}`).join(" ")}`)
    if (caps.missing.length) lines.push(`недоступно: ${caps.missing.join(", ")}`)
    if (caps.unknown.length) lines.push(`не ответили: ${caps.unknown.join(", ")}`)
    if (caps.unprobed?.length) lines.push(`без проверки: ${caps.unprobed.join(", ")}`)
  }

  const issues = machine?.issues ?? []
  if (issues.length) lines.push(`окружение: ${issues.map((issue) => `${issue.code} (${issue.level})`).join(", ")}`)

  lines.push(`последние ошибки API: ${failures.length}`)
  for (const failure of failures) {
    const code = failure.status === 0 ? "нет ответа" : `HTTP ${failure.status}`
    lines.push(`  ${clock(failure.at)}  ${failure.path}  ${code}  ${failure.message.replace(/\s+/g, " ").slice(0, 160)}`)
  }

  return lines.join("\n")
}
