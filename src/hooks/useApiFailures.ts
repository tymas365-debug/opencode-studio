import { useSyncExternalStore } from "react"
import { apiFailures, subscribeApiFailures, type ApiFailure } from "../lib/api"

/** Recent OpenCode API failures; the list lives in `lib/api.ts`, not in React state. */
export function useApiFailures(): ApiFailure[] {
  return useSyncExternalStore(subscribeApiFailures, apiFailures, apiFailures)
}
