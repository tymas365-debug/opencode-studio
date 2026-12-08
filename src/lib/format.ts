import { locale, t } from "./i18n"

export function compact(value: number | undefined | null): string {
  if (value === undefined || value === null || Number.isNaN(value)) return "—"
  if (value < 1000) return String(Math.round(value))
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0).replace(/\.0$/, "")}k`
  if (value < 1_000_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`
  return `${(value / 1_000_000_000).toFixed(1)}B`
}

export function money(value: number | undefined | null): string {
  if (!value) return "$0.00"
  if (value < 0.01) return `$${value.toFixed(4)}`
  return `$${value.toFixed(2)}`
}

export function relativeTime(timestamp: number | undefined): string {
  if (!timestamp) return "—"
  const diff = Date.now() - timestamp
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  const relative = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" })
  if (diff < minute) return t("только что")
  if (diff < hour) return relative.format(-Math.floor(diff / minute), "minute")
  if (diff < day) return relative.format(-Math.floor(diff / hour), "hour")
  if (diff < 7 * day) return relative.format(-Math.floor(diff / day), "day")
  return new Date(timestamp).toLocaleDateString(locale(), { day: "2-digit", month: "short" })
}

export function clock(timestamp: number | undefined): string {
  if (!timestamp) return ""
  return new Date(timestamp).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })
}

/** mm:ss since a moment — used for the running work timer. */
export function elapsed(from: number | undefined, now = Date.now()): string {
  if (!from) return "0:00"
  const total = Math.max(0, Math.floor((now - from) / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}

/** Sentences sized for one Piper request: speech starts without waiting for the whole answer. */
export function speechChunks(text: string, limit = 260): string[] {
  const clean = text.replace(/\s+/g, " ").trim()
  if (!clean) return []
  const sentences = clean.match(/[^.!?…]+[.!?…]?/g) ?? [clean]
  const chunks: string[] = []
  let current = ""
  for (const raw of sentences) {
    const part = raw.trim()
    if (!part) continue
    if (part.length > limit) {
      if (current) {
        chunks.push(current)
        current = ""
      }
      for (let index = 0; index < part.length; index += limit) chunks.push(part.slice(index, index + limit))
      continue
    }
    if ((current + " " + part).trim().length > limit && current) {
      chunks.push(current)
      current = part
    } else {
      current = `${current} ${part}`.trim()
    }
  }
  if (current) chunks.push(current)
  return chunks
}

export function dayLabel(timestamp: number): string {
  const date = new Date(timestamp)
  const today = new Date()
  const yesterday = new Date(today.getTime() - 86_400_000)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  if (same(date, today)) return t("Сегодня")
  if (same(date, yesterday)) return t("Вчера")
  return date.toLocaleDateString(locale(), { day: "2-digit", month: "long" })
}

export function duration(from: number | undefined, to: number | undefined): string {
  if (!from) return "—"
  const end = to ?? Date.now()
  const ms = Math.max(0, end - from)
  if (ms < 1000) return t("{n} мс", { n: ms })
  if (ms < 60_000) return t("{n} с", { n: (ms / 1000).toFixed(1) })
  if (ms < 3_600_000) return t("{n} мин {s} с", { n: Math.floor(ms / 60_000), s: Math.round((ms % 60_000) / 1000) })
  return t("{n} ч {s} мин", { n: Math.floor(ms / 3_600_000), s: Math.floor((ms % 3_600_000) / 60_000) })
}

export function bytes(value: number | undefined): string {
  if (!value) return "0 B"
  const units = ["B", "KB", "MB", "GB"]
  let index = 0
  let current = value
  while (current >= 1024 && index < units.length - 1) {
    current /= 1024
    index++
  }
  return `${current.toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

export function shortenPath(directory: string | undefined, max = 42): string {
  if (!directory) return "—"
  if (directory.length <= max) return directory
  const parts = directory.split(/[\\/]/)
  const tail = parts.slice(-2).join("\\")
  return `…\\${tail}`
}

export function baseName(directory: string | undefined): string {
  if (!directory) return t("рабочая папка")
  const parts = directory.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || directory
}

export function modelLabel(id: string | undefined): string {
  if (!id) return "—"
  return id
    .replace(/^.*\//, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

/**
 * Markdown → plain text for the speech engine.
 * Code blocks, tables and links sound like noise when read out loud, so they are dropped;
 * the rest is reduced to the words a person would actually say.
 */
export function speechText(markdown: string | undefined | null): string {
  if (!markdown) return ""
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}\|.*\|\s*$/gm, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
