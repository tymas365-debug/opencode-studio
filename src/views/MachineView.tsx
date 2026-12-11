import { useEffect, useState } from "react"
import { Cpu, Download, Gauge, HardDrive, RefreshCw, Thermometer, Trash2 } from "lucide-react"
import { bytes, compact, relativeTime } from "../lib/format"
import { local, type MachineReadings, type SpeedReport } from "../lib/local"
import { plural, t } from "../lib/i18n"


const MiB = 1024 * 1024

/**
 * The machine behind the agent: video memory, models Ollama holds right now,
 * what is installed on disk, and how fast each model has actually answered.
 *
 * The speed table is measured, not benchmarked: it comes from the timing every
 * assistant message already carries, so it reflects real tasks on this machine.
 */
export function MachineView() {
  const [machine, setMachine] = useState<MachineReadings | null>(null)
  const [speed, setSpeed] = useState<SpeedReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = async (refresh = false) => {
    setBusy(true)
    try {
      const [nextMachine, nextSpeed] = await Promise.all([
        local.machine(),
        local.speed(refresh).catch(() => null),
      ])
      setMachine(nextMachine)
      setSpeed(nextSpeed)
      setError(null)
    } catch {
      setError(t("не удалось прочитать состояние машины"))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void load(true)
  }, [])

  const unload = async (model: string) => {
    setNote(null)
    try {
      const result = await local.unload(model)
      setNote(result.ok ? t("выгружено: {model}", { model }) : t("не вышло выгрузить {model}", { model }))
      window.setTimeout(() => void load(), 600)
    } catch {
      setNote(t("Ollama не ответила"))
    }
  }

  const unloadAll = async () => {
    const loaded = machine?.ollama.models ?? []
    if (loaded.length === 0) return
    setNote(null)
    await Promise.all(loaded.map((model) => local.unload(model.name).catch(() => null)))
    setNote(t("выгружено моделей: {n}", { n: loaded.length }))
    window.setTimeout(() => void load(), 600)
  }

  const gpus = machine?.gpu ?? []
  const vramTotal = gpus.reduce((sum, gpu) => sum + gpu.total, 0) * MiB
  const vramUsed = gpus.reduce((sum, gpu) => sum + gpu.used, 0) * MiB
  const ollama = machine?.ollama
  const catalogue = ollama?.available ?? []
  const rows = speed?.models ?? []

  return (
    <div tabIndex={0} className="scroll-area min-h-0 flex-1 overflow-y-auto px-6 pb-6 outline-none xl:px-8">
      <div className="sticky top-0 z-10 -mx-6 mb-4 flex flex-wrap items-center gap-2 border-b border-line/60 bg-[#0b0910]/85 px-6 py-2.5 backdrop-blur-xl xl:-mx-8 xl:px-8">
        <span className="eyebrow">{t("машина")}</span>
        <span className="font-mono text-[10.5px] text-faint">
          {gpus.length > 0
            ? `${bytes(vramUsed)} / ${bytes(vramTotal)}`
            : t("нет данных о видеопамяти")}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {note && <span className="font-mono text-[10.5px] text-muted">{note}</span>}
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={busy}
            className="flex h-7 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-2.5 text-[11px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-50"
          >
            <RefreshCw size={11} className={busy ? "animate-spin" : ""} />
            {t("Обновить")}
          </button>
        </div>
      </div>

      <section className="glass rounded-2xl p-5">
        <div className="eyebrow">{t("видеопамять")}</div>
        {!machine && (
          <div aria-hidden="true" className="mt-3 space-y-2">
            <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-white/[0.06]" />
            <div className="h-2.5 w-2/3 animate-pulse rounded-full bg-white/[0.05]" />
          </div>
        )}
        {machine && gpus.length === 0 && (
          <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
            {t("nvidia-smi не ответил — видеокарта NVIDIA не найдена или драйвер не отдаёт данные. Скорость моделей ниже считается всё равно.")}
          </p>
        )}
        <div className="mt-3 space-y-3">
          {gpus.map((gpu) => {
            const ratio = gpu.total > 0 ? Math.min(1, gpu.used / gpu.total) : 0
            const hot = ratio > 0.85
            return (
              <div key={gpu.name}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-text/85">
                    <Cpu size={12} className="shrink-0 text-faint" />
                    <span className="truncate">{gpu.name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3 font-mono text-[10.5px] text-faint">
                    <span className={hot ? "text-warn" : "text-muted"}>
                      {t("занято")} {bytes(gpu.used * MiB)} {t("из")} {bytes(gpu.total * MiB)}
                    </span>
                    <span>{gpu.utilization}% {t("нагрузка")}</span>
                    <span className="flex items-center gap-1">
                      <Thermometer size={10} />
                      {gpu.temperature}°
                    </span>
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className={`h-full rounded-full transition-[width] duration-500 ${hot ? "bg-warn/80" : "bg-accent/70"}`}
                    style={{ width: `${Math.round(ratio * 100)}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("сейчас в памяти")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t("Модели Ollama, которые держат видеопамять прямо сейчас. Перед игрой их можно выгрузить — файлы на диске останутся.")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-faint">
              <span className={`size-1.5 rounded-full ${ollama?.online ? "bg-ok" : "bg-white/20"}`} />
              ollama {ollama?.online ? t("на связи") : t("не запущена")}
            </span>
            {ollama?.online && (ollama.models.length ?? 0) > 1 && (
              <button
                type="button"
                onClick={() => void unloadAll()}
                className="flex h-7 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[11px] text-muted transition-colors hover:border-bad/40 hover:text-bad"
              >
                <Trash2 size={10} />
                {t("выгрузить всё")}
              </button>
            )}
          </div>
        </div>

        {ollama?.online && ollama.models.length === 0 && (
          <p className="mt-3 font-mono text-[11px] text-faint">{t("в памяти моделей нет")}</p>
        )}

        {ollama?.online && ollama.models.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {ollama.models.map((model) => (
              <li key={model.name} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5">
                <Download size={11} className="shrink-0 text-faint" />
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text/80">{model.name}</span>
                <span className="shrink-0 font-mono text-[10.5px] text-faint">{bytes(model.vram)} VRAM</span>
                <button
                  type="button"
                  onClick={() => void unload(model.name)}
                  aria-label={t("Выгрузить {model}", { model: model.name })}
                  className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-[10.5px] text-muted transition-colors hover:border-bad/40 hover:text-bad"
                >
                  <Trash2 size={9} />
                  {t("выгрузить")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="eyebrow">{t("установлено локально")}</div>
        <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
          {t("Модели Ollama на диске. Размер — вес файла; для работы ещё нужен запас под контекст, поэтому крупная модель может не поместиться целиком.")}
        </p>

        {catalogue.length === 0 && (
          <p className="mt-3 font-mono text-[11px] text-faint">
            {ollama?.online ? t("здесь пусто: ollama не нашла моделей") : t("ollama не запущена")}
          </p>
        )}

        {catalogue.length > 0 && (
          <ul className="mt-3 divide-y divide-line/50">
            {catalogue.map((model) => {
              const tight = vramTotal > 0 && model.size > vramTotal * 0.9
              return (
                <li key={model.name} className="flex flex-wrap items-center gap-2 py-1.5">
                  <HardDrive size={11} className="shrink-0 text-faint" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text/80">{model.name}</span>
                  {model.parameters && <span className="shrink-0 font-mono text-[10px] text-faint">{model.parameters}</span>}
                  {model.quantization && <span className="shrink-0 font-mono text-[10px] text-faint">{model.quantization}</span>}
                  <span className="w-[64px] shrink-0 text-right font-mono text-[10.5px] text-muted">{bytes(model.size)}</span>
                  <span
                    className={`w-[92px] shrink-0 text-right font-mono text-[10px] ${tight ? "text-warn" : "text-faint"}`}
                    title={tight ? t("Размер файла больше 90% видеопамяти: контекст не поместится") : undefined}
                  >
                    {vramTotal > 0 ? (tight ? t("не поместится") : t("поместится")) : ""}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="glass mt-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow">{t("скорость по вашим задачам")}</div>
            <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
              {t("Не бенчмарк: токены в секунду считаются по уже выполненным ответам — от первого токена до последнего. Медиана, поэтому один медленный ответ не портит картину.")}
            </p>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] text-faint">
            {speed?.online
              ? `${speed.samples} ${plural(speed.samples, ["ответ", "ответа", "ответов"], ["reply", "replies"])} · ${speed.sessions} ${plural(speed.sessions, ["сессия", "сессии", "сессий"], ["session", "sessions"])}`
              : t("сервис недоступен")}
          </span>
        </div>

        {!speed?.online && (
          <p className="mt-3 font-mono text-[11px] text-faint">
            {t("Скорость появится, когда сервис OpenCode будет на связи.")}
          </p>
        )}

        {speed?.online && rows.length === 0 && (
          <p className="mt-3 font-mono text-[11px] text-faint">
            {t("Пока нет достаточно длинных ответов: нужно хотя бы 25 токенов за ответ.")}
          </p>
        )}

        {rows.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b border-line/70 text-left">
                  {[t("модель"), t("токен/с"), t("первый токен"), t("задач"), t("токенов"), t("когда")].map((label) => (
                    <th key={label} className="pb-1.5 pr-3 font-mono text-[10px] uppercase tracking-[0.12em] text-faint last:pr-0">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.providerID}:${row.modelID}`} className="border-b border-line/40 last:border-0">
                    <td className="py-1.5 pr-3">
                      <span className="block truncate text-[12px] text-text/85">{row.modelID}</span>
                      <span className="font-mono text-[10px] text-faint">{row.providerID}</span>
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-[12px] text-text">
                      <span className="flex items-center gap-1">
                        <Gauge size={10} className="text-accent/80" />
                        {row.tokPerSec.toFixed(1)}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-[11px] text-muted">
                      {row.ttftMs > 0 ? `${(row.ttftMs / 1000).toFixed(1)} ${t("с")}` : "—"}
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-[11px] text-muted">{row.tasks}</td>
                    <td className="py-1.5 pr-3 font-mono text-[11px] text-muted">{compact(row.output)}</td>
                    <td className="py-1.5 font-mono text-[10.5px] text-faint">
                      {row.lastAt > 0 ? relativeTime(row.lastAt) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {error && <p className="mt-3 font-mono text-[11px] text-bad">{error}</p>}
      </section>
    </div>
  )
}
