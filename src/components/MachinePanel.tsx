import { useEffect, useState } from "react"
import { Cpu, Download, RefreshCw, Thermometer, Trash2 } from "lucide-react"
import { bytes } from "../lib/format"
import { local, type MachineReadings } from "../lib/local"
import { t } from "../lib/i18n"


const MiB = 1024 * 1024

export function MachinePanel() {
  const [data, setData] = useState<MachineReadings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = () => {
    setBusy(true)
    local
      .machine()
      .then((readings) => {
        setData(readings)
        setError(null)
      })
      .catch(() => setError(t("не удалось прочитать состояние машины")))
      .finally(() => setBusy(false))
  }

  useEffect(load, [])

  const unload = async (model: string) => {
    setNote(null)
    try {
      const result = await local.unload(model)
      setNote(result.ok ? t("выгружено: {model}", { model }) : t("не вышло выгрузить {model}", { model }))
      window.setTimeout(load, 600)
    } catch {
      setNote(t("Ollama не ответила"))
    }
  }

  const gpus = data?.gpu ?? []
  const ollama = data?.ollama

  return (
    <section className="glass mt-3 rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="eyebrow">{t("машина")}</div>
          <p className="mt-2 max-w-[74ch] text-[12px] leading-relaxed text-muted">
            {t(" Сколько видеопамяти занято и какие модели Ollama держат её в фоне. Перед игрой можно выгрузить всё одной кнопкой. ")}</p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white/[0.04] px-3 text-[12px] text-muted transition-colors hover:border-white/25 hover:text-text disabled:opacity-50"
        >
          <RefreshCw size={12} className={busy ? "animate-spin" : ""} />
          {t("Обновить")}
        </button>
      </div>

      <div className="mt-4 space-y-3 border-t border-line pt-3">
        {!data && (
          <div aria-hidden="true" className="space-y-2">
            <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-white/[0.06]" />
            <div className="h-2.5 w-2/3 animate-pulse rounded-full bg-white/[0.05]" />
          </div>
        )}

        {data && gpus.length === 0 && (
          <p className="font-mono text-[11px] text-faint">
            {t("nvidia-smi не ответил — видеокарта NVIDIA не найдена или драйвер не отдаёт данные.")}</p>
        )}

        {gpus.map((gpu) => {
          const ratio = gpu.total > 0 ? Math.min(1, gpu.used / gpu.total) : 0
          const hot = ratio > 0.85
          return (
            <div key={gpu.name}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-text/85">
                  <Cpu size={12} className="shrink-0 text-faint" />
                  <span className="truncate">{gpu.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3 font-mono text-[10.5px] text-faint">
                  <span className={hot ? "text-warn" : ""}>
                    {t("VRAM")} {bytes(gpu.used * MiB)} / {bytes(gpu.total * MiB)}
                  </span>
                  <span>{gpu.utilization}%</span>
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

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="flex items-center gap-1.5 font-mono text-[11px] text-faint">
            <span className={`size-1.5 rounded-full ${ollama?.online ? "bg-ok" : "bg-white/20"}`} />
            ollama {ollama?.online ? t("на связи") : t("не запущена")}
          </span>
          {ollama?.online && ollama.models.length === 0 && (
            <span className="font-mono text-[10.5px] text-faint">{t("в памяти моделей нет")}</span>
          )}
        </div>

        {ollama?.online && ollama.models.length > 0 && (
          <ul className="space-y-1.5">
            {ollama.models.map((model) => (
              <li key={model.name} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5">
                <Download size={11} className="shrink-0 text-faint" />
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text/80">{model.name}</span>
                <span className="shrink-0 font-mono text-[10.5px] text-faint">{bytes(model.vram)} VRAM</span>
                <button
                  type="button"
                  onClick={() => void unload(model.name)}
                  className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-[10.5px] text-muted transition-colors hover:border-bad/40 hover:text-bad"
                  title={t("Выгрузить модель и освободить VRAM")}
                >
                  <Trash2 size={9} />
                  {t("выгрузить")}
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="font-mono text-[11px] text-bad">{error}</p>}
        {note && <p className="font-mono text-[11px] text-muted">{note}</p>}
      </div>
    </section>
  )
}
