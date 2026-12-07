import type { SkillInfo } from "./types"

/**
 * Cross-view hand-off: the Skills tab queues a skill, the Composer (which may mount
 * a frame later) picks it up. A plain window event loses the race with React mounting.
 */
let pending: SkillInfo | null = null
const listeners = new Set<(skill: SkillInfo) => void>()

export function queueSkill(skill: SkillInfo): void {
  pending = skill
  for (const listener of listeners) listener(skill)
}

export function takeQueuedSkill(): SkillInfo | null {
  const skill = pending
  pending = null
  return skill
}

export function onSkillQueued(listener: (skill: SkillInfo) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
