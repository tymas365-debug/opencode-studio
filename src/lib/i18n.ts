import { useSyncExternalStore } from "react"
import { EN } from "./i18n-en"

export type Lang = "ru" | "en"

const STORAGE_KEY = "ocstudio.lang"

function detectLang(): Lang {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === "ru" || saved === "en") return saved
  } catch {
    /* private mode */
  }
  return navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en"
}

let current: Lang = detectLang()

try {
  document.documentElement.lang = current
} catch {
  /* not in a browser */
}

export function getLang(): Lang {
  return current
}

export function locale(): string {
  return current === "en" ? "en-US" : "ru-RU"
}

const listeners = new Set<() => void>()

export function subscribeLang(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Re-renders the calling component when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, getLang, getLang)
}

export function setLang(next: Lang): void {
  if (next === current) return
  current = next
  try {
    window.localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* private mode */
  }
  try {
    document.documentElement.lang = next
  } catch {
    /* not in a browser */
  }
  for (const listener of listeners) listener()
}

/** Russian source string is the key; unknown strings fall back to Russian. */
export function t(source: string, vars?: Record<string, string | number>): string {
  let template = source
  if (current === "en") {
    if (EN[source] !== undefined) {
      template = EN[source]
    } else {
      // JSX whitespace often ends up inside the key: retry trimmed, keep the spaces.
      const key = source.trim()
      if (key && EN[key] !== undefined) {
        const start = source.indexOf(key)
        template = source.slice(0, start) + EN[key] + source.slice(start + key.length)
      }
    }
  }
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ""))
}

/** Russian needs three plural forms, English two. */
export function plural(n: number, ru: [string, string, string], en: [string, string]): string {
  if (current === "en") return n === 1 ? en[0] : en[1]
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return ru[0]
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return ru[1]
  return ru[2]
}
