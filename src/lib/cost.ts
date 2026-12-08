import type { SessionInfo } from "./types"

/**
 * Flat-rate providers report cost 0 for every session. One decision, applied
 * everywhere: when nobody prices anything, the UI shows the volume, never "$0.00".
 */
export function hasPricing(sessions: SessionInfo[], totalsCost?: number): boolean {
  if ((totalsCost ?? 0) > 0) return true
  return sessions.some((session) => (session.cost ?? 0) > 0)
}
