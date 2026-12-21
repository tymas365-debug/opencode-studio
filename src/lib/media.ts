import type { FileAttachment, ToolContent } from "./types"

/**
 * One file the service handed back with a message or a tool result.
 * Screenshots, screen recordings and audio all arrive the same way; this turns
 * them into something the feed can actually draw.
 */
export type MediaKind = "image" | "video" | "audio" | "file"

export interface MediaItem {
  src: string
  mime: string
  kind: MediaKind
  name?: string
}

/** File parts and attachments carry the same fields, only the wrapper differs. */
export interface MediaSource {
  uri?: string
  url?: string
  data?: string
  mime?: string
  name?: string
  filename?: string
}

const EXT_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  avif: "image/avif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  m4a: "audio/mp4",
  flac: "audio/flac",
}

const SCHEME = /^(data:|https?:\/\/|blob:|file:)/i

function mimeFrom(source: string): string {
  if (!source) return ""
  const inline = /^data:([^;,]+)/i.exec(source)
  if (inline) return inline[1].toLowerCase()
  const clean = source.split(/[?#]/)[0]
  const dot = clean.lastIndexOf(".")
  if (dot < 0 || clean.length - dot > 6) return ""
  return EXT_MIME[clean.slice(dot + 1).toLowerCase()] ?? ""
}

export function kindOfMime(mime: string): MediaKind {
  if (mime.startsWith("image/")) return "image"
  if (mime.startsWith("video/")) return "video"
  if (mime.startsWith("audio/")) return "audio"
  return "file"
}

/** Inline bytes arrive as a data URI, as bare base64 with a separate mime, or as a link. */
function inlineSrc(entry: MediaSource): string {
  const direct = entry.uri || entry.url || ""
  if (SCHEME.test(direct)) return direct
  if (entry.data) return `data:${entry.mime || "application/octet-stream"};base64,${entry.data}`
  return ""
}

export function mediaFromFile(entry: MediaSource): MediaItem | null {
  const src = inlineSrc(entry)
  if (!src) return null
  const name = entry.name || entry.filename || undefined
  // A generic mime hides the real one; the extension of the name knows better.
  const declared = String(entry.mime || mimeFrom(src)).toLowerCase()
  const byName = mimeFrom(name ?? "")
  const mime = declared && declared !== "application/octet-stream" ? declared : byName || declared || "application/octet-stream"
  return { src, mime, kind: kindOfMime(mime), name }
}

/** Everything a tool returned that is not text: the screenshots it took, the clip it made. */
export function mediaFromContent(content: ToolContent[] | undefined): MediaItem[] {
  if (!content?.length) return []
  const items: MediaItem[] = []
  for (const part of content) {
    if (part.type !== "file") continue
    const item = mediaFromFile(part)
    if (item) items.push(item)
  }
  return items
}

export function mediaFromFiles(files: FileAttachment[] | undefined): MediaItem[] {
  if (!files?.length) return []
  const items: MediaItem[] = []
  for (const file of files) {
    const item = mediaFromFile(file)
    if (item) items.push(item)
  }
  return items
}
