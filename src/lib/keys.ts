const isMac =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(`${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`)

/** ⌘K on macOS, Ctrl K everywhere else — the app runs on Windows too. */
export function shortcut(key: string): string {
  return isMac ? `⌘${key}` : `Ctrl ${key}`
}
