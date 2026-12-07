import { t } from "./i18n"

export type ThemeID =
  | "crimson"
  | "emerald"
  | "ocean"
  | "violet"
  | "solar"
  | "mono"
  | "sakura"
  | "ice"
  | "lava"
  | "mint"
  | "nord"
  | "neon"
  | "newyear"

export interface ThemeDef {
  id: ThemeID
  name: string
  hint: string
  accent: string
  soft: string
  shell: string
  aurora: [string, string, string]
  holiday?: boolean
}

export const THEMES: ThemeDef[] = [
  {
    id: "crimson",
    name: "Crimson",
    hint: t("тёплый розово-оранжевый по умолчанию"),
    accent: "#ff3d6e",
    soft: "#ff8a3d",
    shell: "#08070c",
    aurora: ["#e11d48", "#7c3aed", "#ff8a3d"],
  },
  {
    id: "emerald",
    name: "Emerald",
    hint: t("изумруд и лайм на глубокой зелени"),
    accent: "#34d399",
    soft: "#a3e635",
    shell: "#06110d",
    aurora: ["#10b981", "#0ea5e9", "#a3e635"],
  },
  {
    id: "ocean",
    name: "Ocean",
    hint: t("холодный циан на ночном океане"),
    accent: "#38bdf8",
    soft: "#22d3ee",
    shell: "#060d18",
    aurora: ["#0ea5e9", "#6366f1", "#22d3ee"],
  },
  {
    id: "violet",
    name: "Iris",
    hint: t("фиалка и фуксия, тихий вечер"),
    accent: "#a78bfa",
    soft: "#f472b6",
    shell: "#0b0714",
    aurora: ["#8b5cf6", "#ec4899", "#6366f1"],
  },
  {
    id: "solar",
    name: "Solar",
    hint: t("янтарь и медь на тёплом угле"),
    accent: "#f59e0b",
    soft: "#fbbf24",
    shell: "#0e0a05",
    aurora: ["#f59e0b", "#ef4444", "#fbbf24"],
  },
  {
    id: "mono",
    name: "Mono",
    hint: t("без цвета: только свет и стекло"),
    accent: "#e5e7eb",
    soft: "#9ca3af",
    shell: "#0a0a0b",
    aurora: ["#d4d4d8", "#71717a", "#a1a1aa"],
  },
  {
    id: "sakura",
    name: "Sakura",
    hint: t("сакура и пыльца, мягкий рассвет"),
    accent: "#fb7185",
    soft: "#fda4af",
    shell: "#100a10",
    aurora: ["#f472b6", "#fda4af", "#c084fc"],
  },
  {
    id: "ice",
    name: "Ice",
    hint: t("ледник и иней, очень холодный"),
    accent: "#7dd3fc",
    soft: "#c7d2fe",
    shell: "#070b12",
    aurora: ["#38bdf8", "#a5b4fc", "#e0f2fe"],
  },
  {
    id: "lava",
    name: "Lava",
    hint: t("оранжевый огонь по чёрному камню"),
    accent: "#f97316",
    soft: "#ef4444",
    shell: "#0d0706",
    aurora: ["#f97316", "#dc2626", "#fbbf24"],
  },
  {
    id: "mint",
    name: "Mint",
    hint: t("мятный лёд и свежесть"),
    accent: "#2dd4bf",
    soft: "#86efac",
    shell: "#06100e",
    aurora: ["#14b8a6", "#4ade80", "#22d3ee"],
  },
  {
    id: "nord",
    name: "Nord",
    hint: t("северная палитра: сталь и туман"),
    accent: "#88c0d0",
    soft: "#81a1c1",
    shell: "#0b0e14",
    aurora: ["#5e81ac", "#88c0d0", "#b48ead"],
  },
  {
    id: "neon",
    name: "Neon",
    hint: t("киберпанк: фуксия и циан"),
    accent: "#f472b6",
    soft: "#22d3ee",
    shell: "#05040a",
    aurora: ["#d946ef", "#22d3ee", "#f472b6"],
  },
  {
    id: "newyear",
    name: t("Новый год"),
    hint: t("снег, гирлянды и шапка у Байта"),
    accent: "#ff5a5f",
    soft: "#ffd166",
    shell: "#070d1c",
    aurora: ["#1e3a8a", "#0f766e", "#ffd166"],
    holiday: true,
  },
]

export const DEFAULT_THEME: ThemeID = "crimson"
export const THEME_KEY = "ocstudio.theme"

export function isThemeID(value: string | null | undefined): value is ThemeID {
  return Boolean(value) && THEMES.some((theme) => theme.id === value)
}
