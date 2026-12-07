/** The server injects a per-run token into index.html; requests must echo it. */
export function studioToken(): string {
  return document.querySelector('meta[name="studio-token"]')?.getAttribute("content") ?? ""
}

export function studioHeaders(): Record<string, string> {
  const token = studioToken()
  return token ? { "x-studio-token": token } : {}
}
