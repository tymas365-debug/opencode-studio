import { useState } from "react"
import { Bell, BellOff, Download, ExternalLink, EyeOff, GitFork, MoreHorizontal, Pencil, Pin, PinOff, Scissors, Trash2, Archive } from "lucide-react"
import type { SessionInfo } from "../lib/types"
import { Dialog, Dropdown, MenuItem } from "./Menu"
import { t } from "../lib/i18n"
import {
  getSessionPref,
  hideSession,
  isSessionHidden,
  toggleMuteSession,
  togglePinSession,
  unhideSession,
  updateSessionPref,
  type BoardPhase,
} from "../lib/sessionPrefs"


interface SessionMenuProps {
  session: SessionInfo | null
  onRename: (title: string) => void
  onFork: () => void
  onCompact: () => void
  onExport: () => void
  onArchive: () => void
  onDelete: () => void
}

export function SessionMenu({ session, onRename, onFork, onCompact, onExport, onArchive, onDelete }: SessionMenuProps) {
  const [renameOpen, setRenameOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [draft, setDraft] = useState("")

  if (!session) return null
  const pref = getSessionPref(session.id)
  const hidden = isSessionHidden(pref)
  const phases: { id: BoardPhase | "auto"; label: string }[] = [
    { id: "auto", label: t("Авто") },
    { id: "backlog", label: t("Бэклог") },
    { id: "waiting", label: t("Ждут ответа") },
    { id: "doing", label: t("В работе") },
    { id: "review", label: t("Проверка") },
    { id: "done", label: t("Готово") },
  ]

  return (
    <>
      <Dropdown
        title={t("Действия с сессией")}
        trigger={
          <>
            <MoreHorizontal size={14} />
            <span className="text-[11px]">{t("Ещё")}</span>
          </>
        }
      >
        {(close) => (
          <>
            <MenuItem
              icon={<Pencil size={13} />}
              label={t("Переименовать")}
              
              onClick={() => {
                setDraft(session.title ?? "")
                setRenameOpen(true)
                close()
              }}
            />
            <MenuItem
              icon={<GitFork size={13} />}
              label={t("Форк от конца")}
              
              onClick={() => {
                onFork()
                close()
              }}
            />
            <MenuItem
              icon={<ExternalLink size={13} />}
              label={t("Открыть в новом окне")}
              onClick={() => {
                window.studio?.openSessionWindow?.(session.id)
                close()
              }}
            />
            <MenuItem
              icon={<Scissors size={13} />}
              label={t("Сжать контекст")}
              
              onClick={() => {
                onCompact()
                close()
              }}
            />
            <MenuItem
              icon={<Download size={13} />}
              label={t("Экспорт JSON")}
              onClick={() => {
                onExport()
                close()
              }}
            />
            <MenuItem
              icon={pref.pinned ? <PinOff size={13} /> : <Pin size={13} />}
              label={pref.pinned ? t("Открепить") : t("Закрепить")}
              onClick={() => {
                togglePinSession(session.id)
                close()
              }}
            />
            <MenuItem
              icon={pref.muted ? <Bell size={13} /> : <BellOff size={13} />}
              label={pref.muted ? t("Включить уведомления") : t("Без уведомлений")}
              onClick={() => {
                toggleMuteSession(session.id)
                close()
              }}
            />
            {hidden ? (
              <MenuItem
                icon={<EyeOff size={13} />}
                label={t("Показать сессию")}
                onClick={() => {
                  unhideSession(session.id)
                  close()
                }}
              />
            ) : (
              <>
                <MenuItem
                  icon={<EyeOff size={13} />}
                  label={t("Скрыть на 4 часа")}
                  onClick={() => {
                    hideSession(session.id, "4h")
                    close()
                  }}
                />
                <MenuItem
                  icon={<EyeOff size={13} />}
                  label={t("Скрыть до ответа")}
                  onClick={() => {
                    hideSession(session.id, "reply")
                    close()
                  }}
                />
                <MenuItem
                  icon={<EyeOff size={13} />}
                  label={t("Скрыть навсегда")}
                  onClick={() => {
                    hideSession(session.id, "forever")
                    close()
                  }}
                />
              </>
            )}
            <div className="px-2.5 py-1.5">
              <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">{t("Фаза на доске")}</div>
              <div className="flex flex-wrap gap-1">
                {phases.map((phase) => (
                  <button
                    key={phase.id}
                    type="button"
                    onClick={() => {
                      updateSessionPref(session.id, { phase: phase.id === "auto" ? undefined : phase.id })
                      close()
                    }}
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] transition-colors ${
                      (pref.phase ?? "auto") === phase.id
                        ? "border-accent/40 bg-accent/10 text-accent"
                        : "border-line text-faint hover:text-text"
                    }`}
                  >
                    {phase.label}
                  </button>
                ))}
              </div>
            </div>
            <MenuItem
              icon={<Archive size={13} />}
              label={t("В архив")}
              onClick={() => {
                onArchive()
                close()
              }}
            />
            <div className="my-1 hairline" />
            <MenuItem
              icon={<Trash2 size={13} />}
              label={t("Удалить сессию")}
              danger
              onClick={() => {
                setDeleteOpen(true)
                close()
              }}
            />
          </>
        )}
      </Dropdown>

      <Dialog
        open={renameOpen}
        title={t("Переименовать сессию")}
        description={t("Название видно в списке и в шапке диалога.")}
        onClose={() => setRenameOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRenameOpen(false)}
              className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
            >
              {t(" Отмена ")}</button>
            <button
              type="button"
              onClick={() => {
                onRename(draft)
                setRenameOpen(false)
              }}
              className="h-8 rounded-lg bg-accent px-3 text-[12px] font-medium text-on-accent transition-opacity hover:opacity-90"
            >
              {t(" Сохранить ")}</button>
          </>
        }
      >
        <input
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              onRename(draft)
              setRenameOpen(false)
            }
          }}
          aria-label={t("Название сессии")}
          className="h-9 w-full rounded-lg border border-line-field bg-black/30 px-3 text-[13px] outline-none transition-colors focus:border-accent/70"
        />
      </Dialog>

      <Dialog
        open={deleteOpen}
        title={t("Удалить сессию?")}
        description={t("Сообщения и токены этой сессии исчезнут из истории. Действие не отменяется.")}
        onClose={() => setDeleteOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="h-8 rounded-lg border border-line px-3 text-[12px] text-muted transition-colors hover:text-text"
            >
              {t(" Отмена ")}</button>
            <button
              type="button"
              onClick={() => {
                onDelete()
                setDeleteOpen(false)
              }}
              className="h-8 rounded-lg bg-bad px-3 text-[12px] font-medium text-black transition-opacity hover:opacity-90"
            >
              {t(" Удалить ")}</button>
          </>
        }
      >
        <p className="truncate rounded-lg border border-line bg-black/25 px-3 py-2 font-mono text-[11px] text-muted">
          {session.title?.trim() || session.id}
        </p>
      </Dialog>
    </>
  )
}

