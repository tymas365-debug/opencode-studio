import {
  activateBrowserTab,
  browserSnapshot,
  closeBrowserTab,
  normalizeAddress,
  openBrowser,
  setBrowserOpen,
  updateBrowserTab,
  type BrowserTab,
} from "./browserPanel"
import { studioHeaders, studioToken } from "./token"

/**
 * Lets the agent drive the pages of the browser pane.
 *
 * The page lives in a sandboxed <webview> in this window, so commands travel
 * from the Studio server over the event stream to here, run against the guest,
 * and come back as JSON. The person keeps the same tabs and the same sign-ins.
 */

export interface BrowserGuest extends HTMLElement {
  loadURL: (url: string) => void
  reload: () => void
  goBack: () => void
  goForward: () => void
  getURL: () => string
  isLoading?: () => boolean
  getTitle?: () => string
  executeJavaScript: (code: string) => Promise<unknown>
  capturePage?: () => Promise<{ toDataURL: () => string } | null>
}

const guests = new Map<string, BrowserGuest>()

export function registerBrowserGuest(id: string, guest: BrowserGuest | null): void {
  if (guest) guests.set(id, guest)
  else guests.delete(id)
}

export function getBrowserGuest(id: string): BrowserGuest | undefined {
  return guests.get(id)
}

interface Command {
  id: string
  action: string
  args: Record<string, unknown>
}

type TabInfo = { id: string; url: string; title: string; index: number }

function tabInfo(tab: BrowserTab, index: number): TabInfo {
  return { id: tab.id, url: tab.url, title: tab.title ?? "", index }
}

function tabsPayload() {
  const state = browserSnapshot()
  return {
    active: state.active,
    open: state.open,
    tabs: state.tabs.map(tabInfo),
  }
}

function tabByID(id: string): BrowserTab {
  const tab = browserSnapshot().tabs.find((item) => item.id === id)
  if (!tab) throw new Error(`there is no tab ${id}`)
  return tab
}

/** `tab` may be a tab id or its position in the strip; the active tab is the default. */
function resolveTab(value: unknown): BrowserTab {
  const state = browserSnapshot()
  if (typeof value === "string" && value.trim()) {
    const byID = state.tabs.find((tab) => tab.id === value.trim())
    if (byID) return byID
    const index = Number(value)
    if (Number.isInteger(index) && state.tabs[index]) return state.tabs[index]
    throw new Error(`there is no tab ${value}`)
  }
  if (typeof value === "number" && state.tabs[value]) return state.tabs[value]
  const active = state.tabs.find((tab) => tab.id === state.active)
  if (!active) throw new Error("the browser pane has no tabs")
  return active
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function waitForGuest(id: string, ms: number): Promise<BrowserGuest> {
  const until = Date.now() + ms
  while (Date.now() < until) {
    const guest = guests.get(id)
    if (guest) return guest
    await sleep(80)
  }
  throw new Error("the page did not start. Open the browser pane and try again.")
}

async function waitForLoad(guest: BrowserGuest, ms: number): Promise<void> {
  const until = Date.now() + ms
  while (Date.now() < until) {
    let loading = false
    try {
      loading = guest.isLoading ? guest.isLoading() : false
    } catch {
      loading = false
    }
    let url = ""
    try {
      url = guest.getURL ? guest.getURL() : ""
    } catch {
      url = ""
    }
    if (!loading && /^(https?|data):/i.test(url)) return
    await sleep(120)
  }
}

/** Runs page code and brings back JSON; page errors become tool errors. */
async function runInPage(guest: BrowserGuest, code: string): Promise<unknown> {
  const wrap = (statement: string, marker: string) =>
    `(async () => {
      try {
        const value = await (async () => { ${statement} })()
        return JSON.stringify(value === undefined ? null : value)
      } catch (error) {
        return JSON.stringify({ ${marker}: String((error && error.stack) || error) })
      }
    })()`

  const parse = (raw: unknown): unknown => {
    if (typeof raw !== "string") return raw
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  }

  const first = parse(await guest.executeJavaScript(wrap(code, "__studioError")))
  if (first && typeof first === "object" && "__studioError" in first) {
    throw new Error(String((first as { __studioError: unknown }).__studioError))
  }

  // Code without `return` is a bare expression: the docs promise its value, so try
  // it as an expression in a separate script instead of building one broken body.
  if (first === null && !/\breturn\b/.test(code)) {
    try {
      const second = parse(await guest.executeJavaScript(wrap(`return (${code})`, "__studioNoValue")))
      if (second && typeof second === "object" && "__studioNoValue" in second) return null
      return second
    } catch {
      return null
    }
  }
  return first
}

const SNAPSHOT = `(() => {
  const visible = (element) => {
    if (!(element instanceof Element)) return false
    const box = element.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) return false
    const style = getComputedStyle(element)
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05
  }
  const textOf = (element) => (element.innerText || element.textContent || String(element.value || '')).replace(/\\s+/g, ' ').trim().slice(0, 160)
  const selectorOf = (element) => {
    const parts = []
    let node = element
    for (let depth = 0; node && node.nodeType === 1 && depth < 4; depth += 1) {
      let part = node.tagName.toLowerCase()
      if (node.id) part += '#' + node.id
      else if (node.classList && node.classList.length) part += '.' + [...node.classList].slice(0, 2).join('.')
      parts.unshift(part)
      node = node.parentElement
    }
    return parts.join(' > ')
  }
  const nodes = [...document.querySelectorAll('a,button,input,textarea,select,[role=button],[role=link],[role=tab],[role=checkbox],[contenteditable=true]')]
  const refs = []
  const elements = []
  for (const node of nodes) {
    if (refs.length >= 90) break
    if (!visible(node)) continue
    const type = (node.getAttribute('type') || '').toLowerCase()
    if (type === 'hidden') continue
    refs.push(node)
    elements.push({
      ref: refs.length - 1,
      tag: node.tagName.toLowerCase(),
      role: node.getAttribute('role') || '',
      type,
      text: textOf(node).slice(0, 120),
      name: (node.getAttribute('aria-label') || node.getAttribute('placeholder') || node.getAttribute('name') || node.getAttribute('title') || '').slice(0, 80),
      href: type === 'link' ? '' : (node.getAttribute('href') || '').slice(0, 300),
      value: typeof node.value === 'string' ? node.value.slice(0, 120) : '',
      disabled: Boolean(node.disabled),
      selector: selectorOf(node),
    })
  }
  window.__studioRefs = refs
  return {
    url: location.href,
    title: document.title,
    text: document.body ? (document.body.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 12000) : '',
    elements,
  }
})()`

const RESOLVE = `
  const visible = (element) => {
    if (!(element instanceof Element)) return false
    const box = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && style.display !== 'none'
  }
  const locate = () => {
    const args = ARGS
    const refs = window.__studioRefs || []
    if (typeof args.ref === 'number' && refs[args.ref]) return refs[args.ref]
    if (typeof args.selector === 'string' && args.selector.trim()) return document.querySelector(args.selector)
    if (typeof args.text === 'string' && args.text.trim()) {
      const wanted = args.text.trim().toLowerCase()
      const candidates = [...document.querySelectorAll('a,button,[role=button],[role=link],[role=tab],input[type=submit],input[type=button],summary,label')]
      return candidates.find((node) => visible(node) && ((node.innerText || node.value || node.getAttribute('aria-label') || '').trim().toLowerCase().includes(wanted))) || null
    }
    return null
  }
  const element = locate()
`

async function ensureTab(value: unknown, waitMs = 12_000): Promise<{ tab: BrowserTab; guest: BrowserGuest }> {
  const tab = resolveTab(value)
  if (browserSnapshot().open === false) setBrowserOpen(true)
  activateBrowserTab(tab.id)
  const guest = await waitForGuest(tab.id, waitMs)
  return { tab, guest }
}

function updateFromPage(tab: BrowserTab, guest: BrowserGuest): void {
  try {
    const url = guest.getURL?.() || ""
    if (url && url !== tab.url) updateBrowserTab(tab.id, { url })
    const title = guest.getTitle?.() || ""
    if (title && title !== tab.title) updateBrowserTab(tab.id, { title })
  } catch {
    /* the guest may already be gone */
  }
}

async function execute(action: string, args: Record<string, unknown>): Promise<unknown> {
  const desktop = typeof window !== "undefined" && Boolean(window.studio)
  const needsPage = !["tabs", "open", "newTab", "closeTab"].includes(action)
  if (needsPage && !desktop) {
    throw new Error("the page can be read and clicked only in the installed desktop app")
  }
  switch (action) {
    case "tabs":
      return tabsPayload()

    case "open": {
      const raw = String(args.url ?? "")
      const url = normalizeAddress(raw)
      if (!url) throw new Error("open needs a url")
      openBrowser(url)
      const state = browserSnapshot()
      const tab = state.tabs.find((item) => item.id === state.active)
      if (!tab) throw new Error("the tab did not open")
      if (!desktop) {
        return { tab: tabInfo(tab, state.tabs.indexOf(tab)), page: tabsPayload() }
      }
      const guest = await waitForGuest(tab.id, 12_000)
      await waitForLoad(guest, Math.min(20_000, Math.max(1_000, Number(args.waitMs) || 9_000)))
      updateFromPage(tab, guest)
      const after = browserSnapshot()
      const fresh = after.tabs.find((item) => item.id === tab.id) ?? tab
      return { tab: tabInfo(fresh, after.tabs.indexOf(fresh)), page: tabsPayload() }
    }

    case "snapshot": {
      const { tab, guest } = await ensureTab(args.tab)
      await waitForLoad(guest, Math.min(10_000, Number(args.waitMs) || 4_000))
      const page = await runInPage(guest, `return (${SNAPSHOT})`)
      updateFromPage(tab, guest)
      return page
    }

    case "click": {
      const { tab, guest } = await ensureTab(args.tab)
      const payload = JSON.stringify({ ref: args.ref, selector: args.selector, text: args.text })
      const code = `${RESOLVE}
        if (!element) return { error: 'element not found' }
        element.scrollIntoView({ block: 'center', inline: 'center' })
        if (typeof element.focus === 'function') element.focus()
        element.click()
        await new Promise((resolve) => setTimeout(resolve, 350))
        return { ok: true, url: location.href, title: document.title, text: (element.innerText || '').replace(/\\s+/g, ' ').slice(0, 120) }`
      const result = await runInPage(guest, code.replace(/ARGS/g, payload))
      await sleep(250)
      updateFromPage(tab, guest)
      return result
    }

    case "type": {
      const { tab, guest } = await ensureTab(args.tab)
      const payload = JSON.stringify({
        ref: args.ref,
        selector: args.selector,
        text: args.text,
        submit: args.submit === true,
      })
      const code = `${RESOLVE}
        if (!element) return { error: 'element not found' }
        const value = String(ARGS.text ?? '')
        element.scrollIntoView({ block: 'center' })
        if (typeof element.focus === 'function') element.focus()
        if (element.isContentEditable) {
          element.textContent = value
          element.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }))
        } else {
          const proto = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
          const setter = Object.getOwnPropertyDescriptor(proto, 'value') && Object.getOwnPropertyDescriptor(proto, 'value').set
          if (setter) setter.call(element, value)
          else element.value = value
          element.dispatchEvent(new Event('input', { bubbles: true }))
          element.dispatchEvent(new Event('change', { bubbles: true }))
        }
        if (ARGS.submit) {
          for (const kind of ['keydown', 'keypress', 'keyup']) {
            element.dispatchEvent(new KeyboardEvent(kind, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }))
          }
          window.setTimeout(() => {
            try {
              if (element.form && typeof element.form.requestSubmit === 'function') element.form.requestSubmit()
            } catch (error) { /* the page decides */ }
          }, 40)
        }
        return { ok: true, url: location.href }`
      const result = await runInPage(guest, code.replace(/ARGS/g, payload))
      await sleep(250)
      updateFromPage(tab, guest)
      return result
    }

    case "evaluate": {
      const script = String(args.script ?? "").trim()
      if (!script) throw new Error("evaluate needs a script")
      const { tab, guest } = await ensureTab(args.tab)
      const value = await runInPage(guest, script)
      updateFromPage(tab, guest)
      return { url: tab.url, value }
    }

    case "control": {
      const inner = String(args.action ?? "")
      const allowed = ["back", "forward", "reload", "navigate", "newTab", "closeTab"]
      if (!allowed.includes(inner)) throw new Error(`control needs one of: ${allowed.join(", ")}`)
      return execute(inner, args)
    }

    case "back":
    case "forward":
    case "reload": {
      const { tab, guest } = await ensureTab(args.tab)
      if (action === "back") guest.goBack()
      else if (action === "forward") guest.goForward()
      else guest.reload()
      await sleep(600)
      await waitForLoad(guest, 10_000)
      updateFromPage(tab, guest)
      return { ok: true, ...tabInfo(tabByID(tab.id), 0) }
    }

    case "navigate": {
      const raw = String(args.url ?? "")
      const url = normalizeAddress(raw)
      if (!url) throw new Error("navigate needs a url")
      const { tab, guest } = await ensureTab(args.tab)
      updateBrowserTab(tab.id, { url })
      guest.loadURL(url)
      await waitForLoad(guest, 15_000)
      updateFromPage(tab, guest)
      return { ok: true, ...tabInfo(tabByID(tab.id), 0) }
    }

    case "newTab": {
      openBrowser(args.url ? String(args.url) : undefined)
      const state = browserSnapshot()
      const tab = state.tabs.find((item) => item.id === state.active)
      if (desktop && tab?.url) {
        const guest = await waitForGuest(tab.id, 12_000)
        await waitForLoad(guest, 10_000)
      }
      return tabsPayload()
    }

    case "closeTab": {
      const tab = resolveTab(args.tab)
      closeBrowserTab(tab.id)
      return tabsPayload()
    }

    case "screenshot": {
      const { tab, guest } = await ensureTab(args.tab)
      if (!guest.capturePage) throw new Error("screenshots need the desktop app")
      const image = await guest.capturePage()
      const dataUrl = image?.toDataURL?.() || ""
      if (!dataUrl.startsWith("data:image/")) throw new Error("the page did not return a picture")
      updateFromPage(tab, guest)
      return { url: tab.url, title: tab.title ?? "", dataUrl }
    }

    default:
      throw new Error(`unknown browser action: ${action}`)
  }
}

let source: EventSource | null = null

/** Starts the one connection this window needs; safe to call more than once. */
export function startBrowserBridge(): () => void {
  if (source) return () => undefined
  const token = studioToken()
  const stream = new EventSource(`/local/browser/events${token ? `?token=${encodeURIComponent(token)}` : ""}`)
  source = stream

  stream.addEventListener("command", (event) => {
    let command: Command
    try {
      command = JSON.parse((event as MessageEvent).data)
    } catch {
      return
    }
    void (async () => {
      try {
        const result = await execute(command.action, command.args ?? {})
        await fetch("/local/browser/result", {
          method: "POST",
          headers: { ...studioHeaders(), "content-type": "application/json" },
          body: JSON.stringify({ id: command.id, ok: true, result }),
        })
      } catch (error) {
        await fetch("/local/browser/result", {
          method: "POST",
          headers: { ...studioHeaders(), "content-type": "application/json" },
          body: JSON.stringify({
            id: command.id,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          }),
        }).catch(() => undefined)
      }
    })()
  })

  return () => {
    source = null
    stream.close()
  }
}
