import { execFile } from "node:child_process"

/**
 * Kill a process and everything it started.
 *
 * The narrator is python talking to Gemini Live and piping PCM into `ffplay`.
 * Killing only `ffplay` makes the python side respawn a player on the next
 * audio chunk, which sounds exactly like "stop stutters and then continues".
 * So the tree goes, not the leaf.
 */
export function killTree(pid) {
  return new Promise((resolve) => {
    const value = Number(pid)
    if (!Number.isFinite(value) || value <= 0) return resolve(false)

    if (process.platform !== "win32") {
      try {
        process.kill(value, "SIGKILL")
        return resolve(true)
      } catch {
        return resolve(false)
      }
    }

    execFile("taskkill", ["/F", "/T", "/PID", String(value)], { windowsHide: true }, (error) => {
      // A process that is already gone makes taskkill exit non-zero; that is a
      // successful stop for the caller, not a failure to report.
      resolve(!error)
    })
  })
}
