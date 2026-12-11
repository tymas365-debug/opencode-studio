import { useEffect, useState } from "react"
import { Lock, ShieldCheck } from "lucide-react"
import { local } from "../lib/local"
import { t } from "../lib/i18n"
import { Overlay } from "./Overlay"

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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [now, setNow] = useState(Date.now())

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
    void local
      .update()
      .then((info) => setFeed(info.feed ?? ""))
      .catch(() => undefined)
  }, [open, token])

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
    } catch {
      setError(t("Не удалось сохранить фид"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Overlay
      open={open}
      onClose={onClose}
      label={t("Админ-панель")}
      width={460}
      icon={<Lock size={15} />}
      title={t("Админ-панель")}
    >
      {!token ? (
        <div>
          <p className="text-[12px] leading-relaxed text-muted">{t("Введите PIN администратора.")}</p>
          <input
            data-autofocus
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            disabled={locked}
            onChange={(event) => setPin(event.target.value.slice(0, 64))}
            onKeyDown={(event) => {
              if (event.key === "Enter") void unlock()
            }}
            placeholder={t("PIN")}
            aria-label={t("PIN")}
            aria-invalid={Boolean(error)}
            aria-describedby="admin-status"
            className="mt-3 h-10 w-full rounded-xl border border-line-field bg-black/30 px-3 font-mono text-[16px] tracking-[0.3em] text-text outline-none transition-colors placeholder:tracking-normal placeholder:text-faint focus:border-accent/70 disabled:opacity-50"
          />
          <div id="admin-status" aria-live="polite" className="mt-2 min-h-[18px] text-[11.5px]">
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
        <div>
          <div className="flex items-center gap-1.5 text-[11px] text-ok">
            <ShieldCheck size={12} />
            {t("Доступ открыт")}
          </div>

          <div className="mt-4 eyebrow">{t("Фид обновлений")}</div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            {t("Манифест update.json на любом статическом хостинге. Статус и кнопка проверки — в разделе «Обновления» настроек.")}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <input
              value={feed}
              onChange={(event) => setFeed(event.target.value)}
              placeholder="https://…/update.json"
              spellCheck={false}
              aria-label={t("Фид обновлений")}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line-field bg-black/25 px-2.5 font-mono text-[11px] text-text outline-none transition-colors placeholder:text-faint focus:border-accent/70"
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
    </Overlay>
  )
}
