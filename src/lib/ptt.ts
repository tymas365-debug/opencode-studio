/**
 * Push-to-talk: one key that starts and stops dictation without looking for the
 * window. Electron registers it system-wide; a plain browser still gets the
 * in-app shortcut because there is no shell to ask.
 *
 * Hold-to-talk needs a keyboard hook the renderer cannot install, so the key
 * toggles: press to start, press again to stop and transcribe.
 */

const PTT_KEY = "ocstudio.ptt"
export const PTT_ACCELERATOR = "Control+Alt+Space"

interface StudioShell {
  setPushToTalk?: (accelerator: string) => Promise<{ ok: boolean; accelerator: string; error?: string } | null>
  onPushToTalk?: (callback: () => void) => () => void
}

function shell(): StudioShell | null {
  return (window as unknown as { studio?: StudioShell }).studio ?? null
}

/** Deadline for a reading of the setting that was saved before this feature existed. */
export function pushToTalkEnabled(): boolean {
  try {
    return window.localStorage.getItem(PTT_KEY) !== "0"
  } catch {
    return true
  }
}

export function rememberPushToTalk(enabled: boolean): void {
  try {
    window.localStorage.setItem(PTT_KEY, enabled ? "1" : "0")
  } catch {
    /* private mode */
  }
}

/** Registers or releases the global key. Returns null when there is no shell (browser). */
export async function applyPushToTalk(enabled: boolean): Promise<{ ok: boolean; accelerator: string; error?: string } | null> {
  const bridge = shell()
  if (!bridge?.setPushToTalk) return null
  try {
    return await bridge.setPushToTalk(enabled ? PTT_ACCELERATOR : "")
  } catch (error) {
    return { ok: false, accelerator: PTT_ACCELERATOR, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Fires when the global key is pressed. The window comes forward first, so the
 * composer the text lands in is the one the user sees.
 */
export function onPushToTalk(callback: () => void): () => void {
  return shell()?.onPushToTalk?.(callback) ?? (() => undefined)
}
