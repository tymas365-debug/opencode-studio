import { useEffect, useMemo, useState } from "react"
import { ChevronRight, FileText, Folder, FolderTree, Loader2, Search, Send } from "lucide-react"
import type { Studio } from "../hooks/useStudio"
import { bytes, relativeTime } from "../lib/format"
import { local, type FileContent, type FileEntry, type FindHit } from "../lib/local"
import { t } from "../lib/i18n"


/**
 * The project as files. The agent works here, so the person should be able to
 * look at the same folder: browse it, read a file, search it, send it to the chat.
 */
export function FilesView({ studio, onSendToAgent }: { studio: Studio; onSendToAgent: (text: string) => void }) {
  const cwd = studio.directory
  const [folder, setFolder] = useState(".")
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [open, setOpen] = useState<FileContent | null>(null)
  const [query, setQuery] = useState("")
  const [hits, setHits] = useState<FindHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (target: string) => {
    if (!cwd) return
    setBusy(true)
    setError(null)
    try {
      const answer = await local.files(cwd, target)
      if (!answer.ok) {
        setError(answer.error || t("Не удалось прочитать папку"))
        return
      }
      setFolder(answer.path || ".")
      setEntries(answer.entries ?? [])
    } catch {
      setError(t("Не удалось прочитать папку"))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    setOpen(null)
    setHits(null)
    setQuery("")
    void load(".")
  }, [cwd])

  // Search is debounced: the walk touches the disk.
  useEffect(() => {
    if (!cwd) return
    const needle = query.trim()
    if (needle.length < 2) {
      setHits(null)
      return
    }
    const timer = window.setTimeout(() => {
      void local
        .find(cwd, needle)
        .then((answer) => setHits(answer.results ?? []))
        .catch(() => setHits([]))
    }, 320)
    return () => window.clearTimeout(timer)
  }, [query, cwd])

  const openFile = async (path: string) => {
    if (!cwd) return
    setBusy(true)
    try {
      const answer = await local.file(cwd, path)
      setOpen(answer.ok ? answer : { ok: false, error: answer.error })
    } catch {
      setOpen({ ok: false, error: "unreadable" })
    } finally {
      setBusy(false)
    }
  }

  const crumbs = useMemo(() => {
    if (folder === "." || folder === "") return []
    return folder.split("/")
  }, [folder])

  const parent = crumbs.length > 1 ? crumbs.slice(0, -1).join("/") : "."

  return (
    <div tabIndex={0} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <div className="sticky top-0 z-10 -mx-6 mb-4 flex flex-wrap items-center gap-2 border-b border-line/60 bg-[#0b0910]/85 px-6 py-2.5 backdrop-blur-xl xl:-mx-8 xl:px-8">
        <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-faint">
          <FolderTree size={11} />
          {cwd || t("папка не выбрана")}
        </span>
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
          <label className="relative flex min-w-0 items-center">
            <Search size={12} className="pointer-events-none absolute left-2 text-faint" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Найти по имени или содержимому")}
              aria-label={t("Поиск по проекту")}
              className="h-7 w-[240px] rounded-lg border border-line-field bg-black/20 pl-7 pr-2 text-[11px] text-text outline-none placeholder:text-faint focus:border-accent/60"
            />
          </label>
          {busy && <Loader2 size={12} className="animate-spin text-faint" />}
        </div>
      </div>

      {error && <p className="mb-3 font-mono text-[11px] text-bad">{error}</p>}

      <div className="grid gap-3 xl:grid-cols-[minmax(260px,1fr)_minmax(0,1.6fr)]">
        <section className="glass overflow-hidden rounded-2xl">
          <div className="flex items-center gap-1 border-b border-line px-3 py-2 font-mono text-[10.5px] text-faint">
            <button type="button" onClick={() => void load(".")} className="transition-colors hover:text-text">
              {t("проект")}
            </button>
            {crumbs.map((part, index) => (
              <span key={`${part}-${index}`} className="flex items-center gap-1">
                <ChevronRight size={10} />
                <button
                  type="button"
                  onClick={() => void load(crumbs.slice(0, index + 1).join("/"))}
                  className="transition-colors hover:text-text"
                >
                  {part}
                </button>
              </span>
            ))}
          </div>

          <div className="max-h-[62vh] overflow-y-auto">
            {folder !== "." && (
              <button
                type="button"
                onClick={() => void load(parent)}
                className="flex w-full items-center gap-2 border-b border-line/40 px-3 py-1.5 text-left text-[11.5px] text-faint transition-colors hover:bg-white/[0.04] hover:text-text"
              >
                <Folder size={11} />
                ..
              </button>
            )}

            {hits !== null && (
              <p className="border-b border-line/40 px-3 py-1.5 font-mono text-[10px] text-faint">
                {t("найдено")}: {hits.length}
              </p>
            )}

            {(hits ?? entries).map((item) => {
              const isHit = hits !== null
              const hit = isHit ? (item as FindHit) : null
              const entry = isHit ? null : (item as FileEntry)
              const path = hit ? hit.path : entry!.path
              const isDir = entry?.type === "dir"
              return (
                <button
                  key={`${path}-${hit?.line ?? 0}`}
                  type="button"
                  onClick={() => (isDir ? void load(path) : void openFile(path))}
                  className={`flex w-full items-baseline gap-2 border-b border-line/40 px-3 py-1.5 text-left transition-colors last:border-0 hover:bg-white/[0.04] ${
                    open?.path === path && !isDir ? "bg-accent/[0.07]" : ""
                  }`}
                >
                  {isDir ? <Folder size={11} className="shrink-0 text-faint" /> : <FileText size={11} className="shrink-0 text-faint" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-[11px] text-text/85">
                      {hit ? hit.path : entry!.name}
                      {hit?.kind === "content" ? `:${hit.line}` : ""}
                    </span>
                    {hit?.preview && (
                      <span className="mt-0.5 block truncate px-0.5 font-mono text-[10px] text-faint">{hit.preview}</span>
                    )}
                  </span>
                  {entry && entry.type === "file" && (
                    <span className="shrink-0 font-mono text-[10px] text-faint">{bytes(entry.size)}</span>
                  )}
                </button>
              )
            })}

            {hits === null && entries.length === 0 && !busy && (
              <p className="px-3 py-4 font-mono text-[11px] text-faint">{t("папка пуста")}</p>
            )}
          </div>
        </section>

        <section className="glass min-w-0 overflow-hidden rounded-2xl">
          {!open && (
            <div className="grid h-full min-h-[240px] place-items-center px-6 py-10 text-center">
              <div>
                <FileText size={18} className="mx-auto text-faint" />
                <p className="mt-2 text-[12px] text-muted">{t("Выбери файл слева, чтобы прочитать его здесь.")}</p>
                <p className="mt-1 font-mono text-[10.5px] text-faint">
                  {t("Просмотр не изменяет файлы: это чтение.")}
                </p>
              </div>
            </div>
          )}

          {open && !open.ok && (
            <p className="px-4 py-6 font-mono text-[11.5px] text-bad">{open.error}</p>
          )}

          {open?.ok && (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text/85">{open.path}</span>
                {open.truncated && (
                  <span className="shrink-0 font-mono text-[10px] text-warn">{t("обрезано")}</span>
                )}
                <span className="shrink-0 font-mono text-[10px] text-faint">
                  {bytes(open.size ?? 0)}
                  {open.truncated ? ` · ${relativeTime(Date.now())}` : ""}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onSendToAgent(
                      `${t("Файл")} \`${open.path}\`:\n\n\`\`\`\n${(open.text ?? "").slice(0, 4000)}\n\`\`\``,
                    )
                  }
                  className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-accent/35 px-2 text-[10.5px] text-accent transition-colors hover:bg-accent/10"
                >
                  <Send size={10} />
                  {t("в чат")}
                </button>
              </div>

              {open.binary ? (
                <p className="px-4 py-6 font-mono text-[11.5px] text-faint">{t("Двоичный файл — показывать нечего.")}</p>
              ) : (
                <pre className="max-h-[58vh] overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-[11px] leading-relaxed text-text/85">
                  {open.text}
                </pre>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
