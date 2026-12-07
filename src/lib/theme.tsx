import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { DEFAULT_THEME, isThemeID, THEME_KEY, type ThemeID } from "./themes"

interface ThemeContextValue {
  theme: ThemeID
  setTheme: (theme: ThemeID) => void
}

const ThemeContext = createContext<ThemeContextValue>({ theme: DEFAULT_THEME, setTheme: () => undefined })

function initial(): ThemeID {
  try {
    const saved = window.localStorage.getItem(THEME_KEY)
    if (isThemeID(saved)) return saved
  } catch {
    /* private mode */
  }
  return DEFAULT_THEME
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeID>(initial)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem(THEME_KEY, theme)
    } catch {
      /* private mode */
    }
  }, [theme])

  const value = useMemo(() => ({ theme, setTheme }), [theme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  return useContext(ThemeContext)
}
