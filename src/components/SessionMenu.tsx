import { useState } from "react"
import { Download, GitFork, MoreHorizontal, Pencil, Scissors, Trash2, Archive } from "lucide-react"
import type { SessionInfo } from "../lib/types"
import { Dialog, Dropdown, MenuItem } from "./Menu"
import { t } from "../lib/i18n"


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
              hint="title"
              onClick={() => {
                setDraft(session.title ?? "")
                setRenameOpen(true)
                close()
              }}
            />
            <MenuItem
              icon={<GitFork size={13} />}
              label={t("Форк от конца")}
              hint="fork"
              onClick={() => {
                onFork()
                close()
              }}
            />
            <MenuItem
              icon={<Scissors size={13} />}
              label={t("Сжать контекст")}
              hint="compact"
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
          className="h-9 w-full rounded-lg border border-line bg-black/30 px-3 text-[13px] outline-none transition-colors focus:border-white/25"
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

