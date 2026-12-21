import { useState } from "react"
import { AudioLines, Download, FileText } from "lucide-react"
import type { MediaItem } from "../lib/media"
import { t } from "../lib/i18n"
import { ImageLightbox } from "./ImageLightbox"

/** Only these schemes can be drawn by the browser; a bare path stays a chip. */
const DRAWABLE = /^(data:|https?:\/\/|blob:)/i

const CHIP = "flex max-w-[260px] items-center gap-1.5 rounded-md border border-line bg-black/20 px-2 py-1 font-mono text-[10.5px] text-muted"

/**
 * Every picture, recording and audio file the service attached to a message or
 * to a tool result. Pictures open in the viewer; players sit inline.
 */
export function MediaStrip({ media }: { media: MediaItem[] }) {
  const [preview, setPreview] = useState<number | null>(null)
  if (!media.length) return null

  const images = media.filter((item) => item.kind === "image")
  const gallery = images.map((item) => ({ src: item.src, name: item.name }))

  return (
    <>
      <div className="flex flex-wrap items-start gap-2">
        {media.map((item, position) => {
          const key = `${item.kind}-${position}`
          const drawable = DRAWABLE.test(item.src)
          const label = item.name?.trim() || t("Изображение")

          if (item.kind === "image" && drawable) {
            return (
              <button
                key={key}
                type="button"
                onClick={() => setPreview(images.indexOf(item))}
                aria-label={t("Открыть изображение")}
                title={label}
                className="group/img cursor-zoom-in overflow-hidden rounded-lg border border-white/10 transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <img
                  src={item.src}
                  alt={label}
                  loading="lazy"
                  className="max-h-64 max-w-full object-contain"
                />
              </button>
            )
          }

          if (item.kind === "video" && drawable) {
            return (
              <video
                key={key}
                src={item.src}
                controls
                preload="metadata"
                playsInline
                aria-label={item.name?.trim() || t("Видео")}
                className="max-h-72 w-full max-w-[460px] rounded-lg border border-white/10 bg-black"
              />
            )
          }

          if (item.kind === "audio" && drawable) {
            return (
              <div
                key={key}
                className="flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-line bg-black/25 px-2.5 py-1.5"
              >
                <AudioLines size={13} className="shrink-0 text-accent/70" />
                <audio
                  src={item.src}
                  controls
                  preload="metadata"
                  aria-label={item.name?.trim() || t("Аудио")}
                  className="h-8 max-w-[300px]"
                />
              </div>
            )
          }

          const file = item.name?.trim() || t("Файл")
          if (item.src.startsWith("data:")) {
            return (
              <a
                key={key}
                href={item.src}
                download={item.name || "file"}
                title={file}
                aria-label={`${t("Скачать")} ${file}`}
                className={`${CHIP} transition-colors hover:text-text`}
              >
                <Download size={11} className="shrink-0" />
                <span className="truncate">{file}</span>
              </a>
            )
          }
          return (
            <span key={key} title={item.name} className={CHIP}>
              <FileText size={11} className="shrink-0" />
              <span className="truncate">{file}</span>
            </span>
          )
        })}
      </div>
      <ImageLightbox
        images={gallery}
        index={preview}
        onChange={setPreview}
        onClose={() => setPreview(null)}
      />
    </>
  )
}
