import { useEffect, useRef, useState } from "react"
import { ChevronUp, FileText, Folder, FolderOpen, Paperclip, Sparkles, Upload } from "lucide-react"
import { api } from "../lib/api"
import type { Attachment, SkillInfo } from "../lib/types"
import { Dialog, Dropdown, MenuItem } from "./Menu"
import { t } from "../lib/i18n"


function toFileUri(path: string) {
  return `file:///${path.replace(/\\/g, "/").replace(/^\/+/, "")}`
}

interface AttachMenuProps {
  directory: string
  skills: SkillInfo[]
  onAdd: (items: Attachment[]) => void
}

export function AttachMenu({ directory, skills, onAdd }: AttachMenuProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [path, setPath] = useState(directory)
  const [entries, setEntries] = useState<{ path: string; type: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const upload = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!path && directory) setPath(directory)
  }, [directory, path])

  useEffect(() => {
    if (!pickerOpen) return
    let cancelled = false
    setLoading(true)
    setError(null)
    api
      .fsList(path)
      .then((result) => {
        if (cancelled) return
        setEntries(result.data ?? [])
      })
      .catch(() => {
        if (!cancelled) setError(t("Не удалось прочитать папку"))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [path, pickerOpen])

  const absolute = (entry: string) => {
    if (/^[A-Za-z]:/.test(entry)) return entry
    return `${directory.replace(/[\\/]+$/, "")}\\${entry.replace(/^[\\/]+/, "")}`
  }

  const parent = () => {
    const trimmed = path.replace(/[\\/]+$/, "")
    const index = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"))
    if (index <= 2) return
    setPath(trimmed.slice(0, index))
  }

  return (
    <>
      <input
        ref={upload}
        type="file"
        multiple
        className="hidden"
        onChange={async (event) => {
          const files = Array.from(event.target.files ?? [])
          const added: Attachment[] = []
          for (const file of files) {
            const uri = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader()
              reader.onload = () => resolve(String(reader.result))
              reader.onerror = () => reject(reader.error)
              reader.readAsDataURL(file)
            })
            added.push({ uri, name: file.name, size: file.size, kind: "upload" })
          }
          onAdd(added)
          event.target.value = ""
        }}
      />

      <Dropdown
        title={t("Прикрепить")}
        width={260}
        placement="top"
        align="left"
        trigger={
          <>
            <Paperclip size={14} />
            <span className="text-[11px]">{t("Файл")}</span>
          </>
        }
      >
        {(close) => (
          <>
            <MenuItem
              icon={<Upload size={13} />}
              label={t("С компьютера")}
              hint={t("до 20 МБ")}
              onClick={() => {
                upload.current?.click()
                close()
              }}
            />
            <MenuItem
              icon={<FolderOpen size={13} />}
              label={t("Из папки проекта")}
              onClick={() => {
                setPickerOpen(true)
                close()
              }}
            />
            {skills.length > 0 && (
              <>
                <div className="my-1 hairline" />
                <div className="px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">{t("скиллы")}</div>
                <div className="max-h-40 overflow-y-auto">
                  {skills.map((skill) => (
                    <MenuItem
                      key={skill.id}
                      icon={<Sparkles size={12} />}
                      label={skill.name}
                      onClick={() => {
                        onAdd([{ uri: skill.id, name: skill.name, kind: "skill", skill: { id: skill.id, name: skill.name } }])
                        close()
                      }}
                    />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </Dropdown>

      <Dialog
        open={pickerOpen}
        title={t("Файл из папки")}
        description={t("Выбери файл — он уйдёт в промпт как ссылка file:///, без копирования содержимого.")}
        onClose={() => setPickerOpen(false)}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={parent}
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-white/[0.04] text-muted transition-colors hover:text-text"
            aria-label={t("На уровень выше")}
          >
            <ChevronUp size={14} />
          </button>
          <div className="min-w-0 flex-1 truncate rounded-lg border border-line bg-black/30 px-2.5 py-1.5 font-mono text-[10.5px] text-muted" title={path}>
            {path}
          </div>
        </div>

        <div className="mt-2 max-h-[320px] overflow-y-auto rounded-xl border border-line bg-black/20">
          {loading && <p className="px-3 py-6 text-center text-[12px] text-faint">{t("Читаю…")}</p>}
          {!loading && error && <p className="px-3 py-6 text-center text-[12px] text-bad">{error}</p>}
          {!loading && !error && entries.length === 0 && (
            <p className="px-3 py-6 text-center text-[12px] text-faint">{t("Папка пуста")}</p>
          )}
          {!loading &&
            entries.map((entry) => {
              const name = entry.path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? entry.path
              const isDir = entry.type === "directory" || entry.path.endsWith("\\") || entry.path.endsWith("/")
              return (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => {
                    if (isDir) {
                      setPath(absolute(entry.path))
                    } else {
                      const full = absolute(entry.path)
                      onAdd([{ uri: toFileUri(full), name, kind: "project" }])
                      setPickerOpen(false)
                    }
                  }}
                  className="flex w-full items-center gap-2 border-b border-line/40 px-3 py-2 text-left text-[12px] text-muted transition-colors last:border-0 hover:bg-white/[0.05] hover:text-text"
                >
                  {isDir ? <Folder size={13} className="shrink-0 text-accent/70" /> : <FileText size={13} className="shrink-0 text-faint" />}
                  <span className="truncate">{name}</span>
                </button>
              )
            })}
        </div>
      </Dialog>
    </>
  )
}
