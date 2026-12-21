import type { ServerResponse } from "node:http"

export interface LocalWindow {
  pid: number
  handle: number
  title: string
  visible: boolean
  minimized: boolean
}

export interface EnvironmentIssue {
  code:
    | "cli-not-found"
    | "cli-version-mismatch"
    | "service-not-registered"
    | "service-down"
  level: "warning" | "error"
  message: string
}

export interface LocalState {
  platform: string
  service: { registered: boolean; healthy: boolean; pid?: number; version?: string; url?: string }
  cli: string | null
  cliVersion: string | null
  cliSource: "desktop" | "path" | null
  issues: EnvironmentIssue[]
  windows: LocalWindow[]
}

export interface CliDetails {
  path: string | null
  version: string | null
  source: "desktop" | "path" | null
}

export declare function windowAction(action?: "status" | "minimize" | "hide" | "show"): Promise<LocalWindow[]>
export declare function cliDetails(): CliDetails
export declare function findCli(): string | null
export declare function environmentIssues(input: {
  cli: CliDetails
  service: { registered: boolean; version?: string; url?: string }
  healthy: boolean
}): EnvironmentIssue[]
export declare function serviceStatus(): { registered: boolean; pid?: number; version?: string; url?: string }
export declare function probeService(timeout?: number): Promise<boolean>
export declare function ensureService(): Promise<{
  started: boolean
  reason: string
  pid?: number
  hint?: string
  cli?: string
  version?: string | null
}>
export declare function localApi(): (req: import("node:http").IncomingMessage, res: ServerResponse, next: () => void) => void
