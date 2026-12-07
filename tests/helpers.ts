import type { Page } from "@playwright/test"

/** A fresh context starts with onboarding open and the OS language applied. */
export function primeStorage(page: Page, extra: Record<string, string> = {}) {
  return page.addInitScript((values) => {
    try {
      window.localStorage.setItem("ocstudio.onboarded", "1")
      // Only seed the defaults: a reload must not overwrite a language the test just chose.
      if (!window.localStorage.getItem("ocstudio.lang")) window.localStorage.setItem("ocstudio.lang", "en")
      for (const [key, value] of Object.entries(values)) window.localStorage.setItem(key, value)
    } catch {
      /* private mode */
    }
  }, extra)
}

/** The app injects its per-run token into the document; tests authenticate with it. */
export async function readToken(page: Page): Promise<string> {
  await primeStorage(page)
  await page.goto("/")
  const token = await page.locator('meta[name="studio-token"]').getAttribute("content")
  if (!token) throw new Error("studio-token meta tag is missing")
  return token
}
