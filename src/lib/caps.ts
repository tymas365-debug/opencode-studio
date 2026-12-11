import { t } from "./i18n"

/**
 * Names of the capabilities in `server/capabilities.mjs`, in words the user can
 * act on. Unknown keys fall through as-is, so a new capability never renders
 * as an empty string.
 */
const LABELS: Record<string, string> = {
  sessions: "сессии",
  messages: "сообщения",
  prompt: "отправка задач",
  diff: "диффы",
  models: "модели",
  agents: "агенты",
  commands: "команды",
  skills: "скиллы",
  permissions: "разрешения",
  forms: "вопросы агента",
  limits: "лимиты",
  export: "экспорт сессии",
  synthetic: "служебные сообщения",
}

export function capabilityLabel(name: string): string {
  return t(LABELS[name] ?? name)
}

export function capabilityList(names: string[]): string {
  return names.map(capabilityLabel).join(", ")
}
