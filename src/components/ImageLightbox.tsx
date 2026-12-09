import { useEffect } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "motion/react"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import { useDialog } from "../lib/useDialog"
import { t } from "../lib/i18n"

export interface LightboxImage {
  src: string
  name?: string
}

/**
 * Full-screen image viewer. Clicking an attachment opens it here instead of a
 * tiny thumbnail; arrows walk through the attachments of the same message.
 */
export function ImageLightbox({
  images,
  index,
  onChange,
  onClose,
}: {
  images: LightboxImage[]
  index: number | null
  onChange: (index: number) => void
  onClose: () => void
}) {
  const open = index !== null && index >= 0 && index < images.length
  const panel = useDialog<HTMLDivElement>(open, onClose)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (images.length < 2) return
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        onChange((index - 1 + images.length) % images.length)
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        onChange((index + 1) % images.length)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, index, images.length, onChange])

  if (typeof document === "undefined") return null
  const current = open ? images[index] : null

  return createPortal(
    <AnimatePresence>
      {open && current && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
        >
          <div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={t("Просмотр изображения")}
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            className="relative flex max-h-full max-w-full flex-col items-center justify-center outline-none"
          >
            <motion.img
              key={current.src}
              src={current.src}
              alt={current.name ?? t("Изображение")}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.15 }}
              className="max-h-[86vh] max-w-[92vw] rounded-xl border border-white/10 object-contain shadow-[0_30px_90px_-30px_rgba(0,0,0,0.95)]"
            />

            <div className="mt-2 flex max-w-[92vw] items-center gap-3 font-mono text-[11px] text-white/55">
              <span className="truncate">{current.name}</span>
              {images.length > 1 && (
                <span className="shrink-0">
                  {index + 1} / {images.length}
                </span>
              )}
            </div>

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => onChange((index - 1 + images.length) % images.length)}
                  aria-label={t("Предыдущее изображение")}
                  className="absolute left-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:bg-black/70 hover:text-white sm:left-[-52px]"
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  onClick={() => onChange((index + 1) % images.length)}
                  aria-label={t("Следующее изображение")}
                  className="absolute right-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:bg-black/70 hover:text-white sm:right-[-52px]"
                >
                  <ChevronRight size={20} />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={t("Закрыть")}
              className="absolute right-2 top-2 grid size-10 place-items-center rounded-full border border-white/15 bg-black/50 text-white/80 transition-colors hover:bg-black/70 hover:text-white sm:right-[-52px] sm:top-0"
            >
              <X size={18} />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
