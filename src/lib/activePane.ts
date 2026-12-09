/**
 * Which session the user can actually see right now. The split pane lives in
 * chat-view state, while notifications live in a hook — one tiny registry keeps
 * them honest without threading props through the tree.
 */
let split: string | null = null

export function setSplitPane(sessionID: string | null): void {
  split = sessionID
}

export function getSplitPane(): string | null {
  return split
}

/**
 * Which composer last had the user's attention. Two composers are on screen in
 * split view; a global shortcut (dictation) must not start in both at once.
 */
let pane: "main" | "secondary" = "main"

export function setActivePane(next: "main" | "secondary"): void {
  pane = next
}

export function getActivePane(): "main" | "secondary" {
  return pane
}
