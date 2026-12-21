import { useSyncExternalStore } from "react"

/**
 * The browser side panel: the same tabs OpenCode keeps beside the chat.
 * A page opened here keeps its sign-ins, so authorising Instagram once is enough.
 */

export interface BrowserTab {
  id: string
  url: string
  title?: string
  favicon?: string
}

export interface BrowserPanelState {
  open: boolean
  tabs: BrowserTab[]
  active: string
}

export const BROWSER_STORAGE = "ocstudio.browser"
/** More tabs than this are closed oldest-first; a runaway loop must not eat memory. */
const TAB_LIMIT = 10

let counter = 0

function tabID(): string {
  counter += 1
  return `tab-${Date.now().toString(36)}-${counter}`
}

function blankTab(): BrowserTab {
  return { id: tabID(), url: "" }
}

function sanitizeTabs(value: unknown): BrowserTab[] {
  if (!Array.isArray(value)) return []
  const tabs: BrowserTab[] = []
  for (const item of value.slice(0, TAB_LIMIT)) {
    if (!item || typeof item !== "object") continue
    const tab = item as BrowserTab
    if (typeof tab.url !== "string") continue
    tabs.push({
      id: typeof tab.id === "string" && tab.id ? tab.id : tabID(),
      url: tab.url.slice(0, 4000),
      title: typeof tab.title === "string" ? tab.title.slice(0, 200) : undefined,
      favicon: typeof tab.favicon === "string" ? tab.favicon.slice(0, 4000) : undefined,
    })
  }
  return tabs
}

function load(): BrowserPanelState {
  let tabs: BrowserTab[] = []
  let active = ""
  let open = false
  try {
    const raw = window.localStorage.getItem(BROWSER_STORAGE)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BrowserPanelState>
      tabs = sanitizeTabs(parsed.tabs)
      active = typeof parsed.active === "string" ? parsed.active : ""
      open = parsed.open === true
    }
  } catch {
    /* private mode or a broken record: start clean */
  }
  if (tabs.length === 0) tabs = [blankTab()]
  if (!tabs.some((tab) => tab.id === active)) active = tabs[0].id
  return { open, tabs, active }
}

let state: BrowserPanelState = load()
const listeners = new Set<() => void>()

function save() {
  try {
    window.localStorage.setItem(
      BROWSER_STORAGE,
      JSON.stringify({
        open: state.open,
        active: state.active,
        tabs: state.tabs.map(({ id, url, title, favicon }) => ({ id, url, title, favicon })),
      }),
    )
  } catch {
    /* private mode */
  }
}

function set(next: BrowserPanelState) {
  state = next
  save()
  for (const listener of listeners) listener()
}

export function subscribeBrowser(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function browserSnapshot(): BrowserPanelState {
  return state
}

export function useBrowserPanel(): BrowserPanelState {
  return useSyncExternalStore(subscribeBrowser, browserSnapshot, browserSnapshot)
}

/** Addresses typed by a person: a domain gets https, anything else becomes a search. */
export function normalizeAddress(input: string): string {
  const value = input.trim()
  if (!value) return ""
  if (/^https?:\/\//i.test(value)) return value
  if (/^localhost(:\d+)?(\/|$)/i.test(value)) return `http://${value}`
  if (/^[\w-]+(\.[\w-]+)+/.test(value)) return `https://${value}`
  return `https://duckduckgo.com/?q=${encodeURIComponent(value)}`
}

function httpOnly(url: string): string {
  return /^https?:\/\//i.test(url) ? url : ""
}

/** Opens the panel on a page; used by every link in the chat and by the header button. */
export function openBrowser(raw?: string): void {
  const url = raw ? httpOnly(normalizeAddress(raw)) : ""
  if (!url) {
    if (!state.tabs.length) {
      const tab = blankTab()
      set({ open: true, tabs: [tab], active: tab.id })
      return
    }
    set({ ...state, open: true })
    return
  }

  const active = state.tabs.find((tab) => tab.id === state.active)
  const same = state.tabs.find((tab) => tab.url === url)
  if (same) {
    set({ ...state, open: true, active: same.id })
    return
  }
  if (active && !active.url) {
    set({
      ...state,
      open: true,
      tabs: state.tabs.map((tab) => (tab.id === active.id ? { ...tab, url } : tab)),
    })
    return
  }

  const tab: BrowserTab = { id: tabID(), url }
  const index = state.tabs.findIndex((item) => item.id === state.active)
  const tabs = [...state.tabs]
  tabs.splice(index < 0 ? tabs.length : index + 1, 0, tab)
  while (tabs.length > TAB_LIMIT) {
    const victim = tabs.find((item) => item.id !== tab.id)
    if (!victim) break
    tabs.splice(tabs.indexOf(victim), 1)
  }
  set({ open: true, tabs, active: tab.id })
}

export function setBrowserOpen(open: boolean): void {
  if (!open) {
    set({ ...state, open: false })
    return
  }
  openBrowser()
}

export function closeBrowser(): void {
  set({ ...state, open: false })
}

export function newBrowserTab(): void {
  const tab = blankTab()
  const index = state.tabs.findIndex((item) => item.id === state.active)
  const tabs = [...state.tabs]
  tabs.splice(index < 0 ? tabs.length : index + 1, 0, tab)
  set({ open: true, tabs, active: tab.id })
}

export function activateBrowserTab(id: string): void {
  if (!state.tabs.some((tab) => tab.id === id) || state.active === id) {
    if (!state.open) set({ ...state, open: true })
    return
  }
  set({ ...state, open: true, active: id })
}

export function closeBrowserTab(id: string): void {
  const index = state.tabs.findIndex((tab) => tab.id === id)
  if (index < 0) return
  const tabs = state.tabs.filter((tab) => tab.id !== id)
  if (tabs.length === 0) tabs.push(blankTab())
  const active = state.active === id ? tabs[Math.max(0, index - 1)].id : state.active
  set({ ...state, tabs, active })
}

export function updateBrowserTab(id: string, patch: Partial<Omit<BrowserTab, "id">>): void {
  let same = true
  const tabs = state.tabs.map((tab) => {
    if (tab.id !== id) return tab
    for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
      if (tab[key] !== patch[key]) same = false
    }
    return same ? tab : { ...tab, ...patch }
  })
  if (!same) set({ ...state, tabs })
}

export function navigateBrowserTab(id: string, raw: string): void {
  const url = httpOnly(normalizeAddress(raw))
  if (!url) return
  updateBrowserTab(id, { url })
}
