import { useEffect, useRef } from "react"
import type { Studio } from "./useStudio"
import { NOTIFY_ATTENTION_KEY, notify, onActivate, playChime, readFlag, setBadge, VOICE_ALERTS_KEY } from "../lib/notify"
import { t } from "../lib/i18n"
import { getSplitPane } from "../lib/activePane"
import { getSessionPref, isSessionHidden } from "../lib/sessionPrefs"

/**
 * Turns the live session picture into attention: an OS toast, a tray badge and
 * a spoken line when a request or a finished turn would otherwise go unnoticed.
 * The in-app queue stays the source of truth; this hook only points at it.
 */
export function useAttention(studio: Studio, speak: (text: string) => Promise<boolean>) {
  const knownPermissions = useRef(new Set<string>())
  const knownTurns = useRef(new Map<string, number>())
  const repeats = useRef(new Map<string, number>())
  const notifiedRuns = useRef(new Set<string>())
  const primed = useRef(false)

  const titleOf = (sessionID: string) => {
    const session = studio.sessions.find((item) => item.id === sessionID)
    return session?.title?.trim() || t("Сессия без названия")
  }

  const announce = (text: string, sessionID?: string) => {
    if (!readFlag(VOICE_ALERTS_KEY, false)) return
    if (sessionID) {
      const pref = getSessionPref(sessionID)
      if (pref.muted || isSessionHidden(pref)) return
    }
    void speak(text)
  }

  // ---- permission requests -------------------------------------------------
  useEffect(() => {
    const live = new Set(studio.permissions.map((request) => request.id))
    for (const id of knownPermissions.current) {
      if (!live.has(id)) knownPermissions.current.delete(id)
    }
    for (const request of studio.permissions) {
      if (knownPermissions.current.has(request.id)) continue
      knownPermissions.current.add(request.id)
      const visible = (request.sessionID === studio.activeID || request.sessionID === getSplitPane()) && document.hasFocus()
      if (visible) continue
      const pref = getSessionPref(request.sessionID)
      if (pref.muted || isSessionHidden(pref)) continue
      const title = titleOf(request.sessionID)
      notify({
        title: t("Нужно разрешение"),
        body: `${title}: ${request.action}`,
        tag: `perm:${request.id}`,
        sessionID: request.sessionID,
        urgency: "critical",
      })
      playChime("ask")
      announce(t("Нужно твоё разрешение. Сессия {title} просит разрешить действие: {action}.", { title, action: request.action }), request.sessionID)
    }
  }, [studio.permissions, studio.activeID, studio.sessions])

  // One gentle repeat for a request that has been waiting a while out of sight.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hasFocus()) return
      const now = Date.now()
      for (const request of studio.permissions) {
        const asked = request.askAt ?? now
        const done = repeats.current.get(request.id) ?? 0
        if (done >= 1 || now - asked < 300_000) continue
        repeats.current.set(request.id, done + 1)
        notify({
          title: t("Всё ещё ждёт ответа"),
          body: titleOf(request.sessionID),
          tag: `perm:${request.id}`,
          sessionID: request.sessionID,
          urgency: "critical",
        })
      }
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [studio.permissions, studio.sessions])

  // ---- finished turns ------------------------------------------------------
  useEffect(() => {
    if (!primed.current) {
      primed.current = true
      for (const [id, entry] of Object.entries(studio.activity)) {
        if (entry.finished) knownTurns.current.set(id, entry.finished)
      }
      return
    }
    for (const [id, entry] of Object.entries(studio.activity)) {
      if (!entry.finished) continue
      const seen = knownTurns.current.get(id) ?? 0
      if (entry.finished <= seen) continue
      knownTurns.current.set(id, entry.finished)

      // A multi-run is one event, not one per model: three toasts would be spam.
      const run = studio.runs.find((candidate) => candidate.items.some((item) => item.sessionID === id))
      if (run) {
        const allDone = run.items.every((item) => {
          const other = studio.activity[item.sessionID]
          return Boolean(other?.finished) || other?.status === "idle"
        })
        if (allDone && !notifiedRuns.current.has(run.id)) {
          notifiedRuns.current.add(run.id)
          notify({
            title: t("Прогон завершён"),
            body: run.prompt.slice(0, 140),
            tag: `run:${run.id}`,
            sessionID: id,
          })
          playChime("done")
        }
        continue
      }

      const pref = getSessionPref(id)
      if (pref.muted || isSessionHidden(pref)) continue
      const attentionOnly = readFlag(NOTIFY_ATTENTION_KEY, false)
      const session = studio.sessions.find((item) => item.id === id)
      const failed = session?.outcome === "failed"
      if (attentionOnly && !failed) continue
      if (id === studio.activeID && document.hasFocus()) continue
      notify({
        title: failed ? t("Сессия завершилась ошибкой") : t("Сессия закончила работу"),
        body: titleOf(id),
        tag: `turn:${id}:${entry.finished}`,
        sessionID: id,
        urgency: failed ? "critical" : "normal",
      })
      if (failed) {
        playChime("ask")
        announce(t("Сессия {title} завершилась с ошибкой. Посмотри подробности в приложении.", { title: titleOf(id) }), id)
      } else {
        playChime("done")
      }
    }
  }, [studio.activity, studio.activeID, studio.runs, studio.sessions])

  // ---- badge, title, click-through ----------------------------------------
  const waiting = new Set(studio.permissions.map((request) => request.sessionID)).size
  // A paused goal is waiting for the operator too: it will not continue on its own.
  const pausedGoals = Object.values(studio.goals ?? {}).filter((goal) => goal.status === "paused").length
  const attention = waiting + pausedGoals

  useEffect(() => {
    setBadge(attention)
    const base = "OpenCode Studio"
    document.title = attention > 0 ? `(${attention}) ${base}` : base
  }, [attention])

  useEffect(
    () =>
      onActivate((payload) => {
        if (payload.sessionID) studio.selectSession(payload.sessionID)
      }),
    [studio.selectSession],
  )
}
