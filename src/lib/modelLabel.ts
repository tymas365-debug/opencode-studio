import type { ModelInfo, ModelRef } from "./types"

/** One label for a model everywhere: "DeepSeek V4.1 Flash 1017", never a raw id. */
export function modelLabel(models: ModelInfo[], ref: ModelRef | null | undefined): string {
  if (!ref) return ""
  const hit = models.find((model) => model.id === ref.id && model.providerID === ref.providerID)
  return hit ? hit.name || hit.modelID || hit.id : ref.id
}
