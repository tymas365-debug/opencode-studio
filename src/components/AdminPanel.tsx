import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Download, Lock, RefreshCw, ShieldCheck, X } from "lucide-react"
import { local, type UpdateInfo } from "../lib/local"
import { t } from "../lib/i18n"

const ATTEMPTS_KEY = "ocstudio.adminAttempts"
const LOCK_KEY = "ocstudio.adminLock"
const MAX_ATTEMPTS = 3
const LOCK_MS = 10 * 60 * 1000

interface AdminPanelProps {
  open: boolean
  onClose: () => void
}

/** Hidden settings area: unlock with the admin PIN, manage the update feed. */
export function AdminPanel({ open, onClose }: AdminPanelProps) {
  const [pin, setPin] = useState("")
  const [attempts, setAttempts] = useState(() => Number(window.localStorage.getItem(ATTEMPTS_KEY) || 0))
  const [lockedUntil, setLockedUntil] = useState(() => Number(window.localStorage.getItem(LOCK_KEY) || 0))
  const [token, setToken] = useState<string | null>(null)
  const [feed, setFeed] = useState("")
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [now, setNow] = useState(Date.now())
  const input = useRef<HTMLInputElement>(null)

  const locked = lockedUntil > now
  const remaining = Math.max(0, lockedUntil - now)
  const lockLabel = `${Math.floor(remaining / 60000)}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0")}`

  useEffect(() => {
    if (!open) return
    setPin("")
    setError(null)
    setToken(null)
    setSaved(false)
    setAttempts(Number(window.localStorage.getItem(ATTEMPTS_KEY) || 0))
    setLockedUntil(Number(window.localStorage.getItem(LOCK_KEY) || 0))
    setNow(Date.now())
    window.setTimeout(() => input.current?.focus(), 60)
    // The browser copy is only a mirror; the server owns the real lock.
    void local
      .adminStatus()
      .then((status) => {
        const until = status.locked ? Date.now() + status.retryAfter * 1000 : 0
        setLockedUntil(until)
        setAttempts(Math.max(0, MAX_ATTEMPTS - status.attemptsLeft))
        if (until) window.localStorage.setItem(LOCK_KEY, String(until))
        else window.localStorage.removeItem(LOCK_KEY)
        setNow(Date.now())
      })
      .catch(() => undefined)
  }, [open])

  useEffect(() => {
    if (!open || !locked) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [open, locked])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    void local
      .update()
      .then((info) => {
        setUpdate(info)
        setFeed(info.feed ?? "")
      })
      .catch(() => setUpdate(null))
  }, [open, token])

  if (!open) return null

  const unlock = async () => {
    if (locked || busy || !pin.trim()) return
    setBusy(true)
    setError(null)
    try {
      const result = await local.adminUnlock(pin.trim())
      if (result.ok && result.token) {
        setToken(result.token)
        setAttempts(0)
        setLockedUntil(0)
        window.localStorage.removeItem(ATTEMPTS_KEY)
        window.localStorage.removeItem(LOCK_KEY)
        setPin("")
        return
      }
      if (result.locked) {
        const seconds = result.retryAfter && result.retryAfter > 0 ? result.retryAfter : LOCK_MS / 1000
        const until = Date.now() + seconds * 1000
        setLockedUntil(until)
        setNow(Date.now())
        setAttempts(0)
        window.localStorage.setItem(LOCK_KEY, String(until))
        window.localStorage.removeItem(ATTEMPTS_KEY)
        setError(t("Слишком много попыток"))
        return
      }
      const used = MAX_ATTEMPTS - (result.attemptsLeft ?? MAX_ATTEMPTS - attempts - 1)
      setAttempts(Math.max(0, used))
      window.localStorage.setItem(ATTEMPTS_KEY, String(Math.max(0, used)))
      setError(t("Неверный PIN"))
    } catch {
      setError(t("Неверный PIN"))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      const result = await local.updateFeed(feed.trim(), token)
      setFeed(result.feed)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 1600)
      setUpdate(await local.update())
    } catch {
      setError(t("Не удалось сохранить фид"))
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="glass-pop w-[min(460px,100%)] overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="grid size-7 place-items-center rounded-lg border border-line bg-white/[0.04]">
            <Lock size={13} className="text-accent" />
          </span>
          <div className="text-[13px] font-medium text-text">{t("Админ-панель")}</div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Закрыть")}
            className="ml-auto grid size-7 place-items-center rounded-lg text-faint transition-colors hover:bg-white/[0.06] hover:text-text"
          >
            <X size={14} />
          </button>
        </div>

        {!token ? (
          <div className="px-4 py-5">
            <p className="text-[12px] leading-relaxed text-muted">{t("Введите PIN администратора.")}</p>
            <input
              ref={input}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              disabled={locked}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
              onKeyDown={(event) => {
                if (event.key === "Enter") void unlock()
              }}
              placeholder={t("PIN")}
              aria-label={t("PIN")}
              className="mt-3 h-10 w-full rounded-xl border border-line bg-black/30 px-3 font-mono text-[16px] tracking-[0.3em] text-text outline-none transition-colors placeholder:tracking-normal placeholder:text-faint focus:border-white/25 disabled:opacity-50"
            />
            <div className="mt-2 min-h-[18px] text-[11.5px]">
              {locked ? (
                <span className="text-warn">
                  {t("Доступ заблокирован. Повтори через {time}.", { time: lockLabel })}
                </span>
              ) : error ? (
                <span className="text-bad">{error}</span>
              ) : attempts > 0 ? (
                <span className="text-warn">{t("Осталось попыток: {n}", { n: MAX_ATTEMPTS - attempts })}</span>
              ) : (
                <span className="text-faint">{t("Три неудачные попытки блокируют вход на 10 минут.")}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void unlock()}
              disabled={locked || busy || !pin.trim()}
              className="mt-4 h-9 w-full rounded-xl bg-accent text-[12.5px] font-medium text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? t("Проверяю…") : t("Войти")}
            </button>
          </div>
        ) : (
          <div className="px-4 py-5">
            <div className="flex items-center gap-1.5 text-[11px] text-ok">
              <ShieldCheck size={12} />
              {t("Доступ открыт")}
            </div>

            <div className="mt-4 eyebrow">{t("Фид обновлений")}</div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
              {t("Манифест update.json на любом статическом хостинге. Пользователи видят только статус обновлений.")}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <input
                value={feed}
                onChange={(event) => setFeed(event.target.value)}
                placeholder="https://…/update.json"
                spellCheck={false}
                aria-label={t("Фид обновлений")}
                className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-black/25 px-2.5 font-mono text-[11px] text-text outline-none transition-colors placeholder:text-faint focus:border-white/25"
              />
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy}
                className="h-9 shrink-0 rounded-lg bg-accent px-3 text-[12px] font-medium text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {saved ? t("Сохранено") : t("Сохранить")}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2">
              <span className="min-w-0 flex-1 text-[11.5px] text-muted">
                {!update
                  ? t("не проверялись")
                  : update.error
                    ? t("ошибка: {error}", { error: update.error })
                    : !update.configured
                      ? t("Фид не задан — обновления не проверяются.")
                      : update.available
                        ? t("доступна {version}", { version: update.latest ?? "" })
                        : t("последняя версия ({version})", { version: update.current })}
              </span>
              <button
                type="button"
                onClick={() => void local.update().then(setUpdate).catch(() => setUpdate(null))}
                className="flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11px] text-muted transition-colors hover:text-text"
              >
                <RefreshCw size={11} />
                {t("Проверить обновления")}
              </button>
              {update?.available && update.url && (
                <a
                  href={update.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-7 items-center gap-1 rounded-lg border border-accent/35 px-2 text-[11px] text-accent transition-colors hover:bg-accent/10"
                >
                  <Download size={11} />
                  {t("скачать")}
                </a>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setToken(null)}
                className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
              >
                {t("Заблокировать")}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-8 rounded-lg border border-line px-3 text-[11.5px] text-muted transition-colors hover:text-text"
              >
                {t("Закрыть")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
