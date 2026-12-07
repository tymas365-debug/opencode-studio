export type Connection = "connecting" | "online" | "offline"

export interface ModelRef {
  id: string
  providerID: string
  variant?: string
}

export interface TokenUsage {
  input?: number
  output?: number
  reasoning?: number
  cache?: { read?: number; write?: number }
}

export interface SessionInfo {
  id: string
  parentID?: string
  projectID?: string
  title?: string
  agent?: string
  model?: ModelRef
  cost?: number
  tokens?: TokenUsage
  outcome?: "succeeded" | "failed" | "interrupted"
  time: { created: number; updated: number; busy?: number; idle?: number }
  location?: { directory: string }
  subpath?: string
}

export interface ToolPart {
  type: "tool"
  id: string
  name: string
  executed?: boolean
  state: {
    status: "streaming" | "running" | "completed" | "error"
    input?: Record<string, unknown>
    content?: ToolContent[]
    metadata?: Record<string, unknown>
    error?: unknown
  }
  time?: { created: number; ran?: number; completed?: number }
}

export type ToolContent =
  | { type: "text"; text?: string }
  | { type: "file"; [key: string]: unknown }

export interface AssistantPart {
  type: "text" | "reasoning" | "tool"
  text?: string
  id?: string
  name?: string
  state?: ToolPart["state"]
  [key: string]: unknown
}

export interface MessageInfo {
  id: string
  type: "user" | "assistant" | "system" | "synthetic" | "skill" | "shell" | "compaction" | "idle" | "agent-selected" | "model-selected" | "location-switched"
  text?: string
  time?: { created: number; firstToken?: number; streamed?: number; completed?: number }
  model?: ModelRef
  agent?: string
  content?: AssistantPart[]
  cost?: number
  tokens?: TokenUsage
  error?: { message?: string; type?: string }
  finish?: string
}

export interface ModelInfo {
  id: string
  modelID: string
  providerID: string
  name: string
  family?: string
  type?: string
  status?: string
  enabled?: boolean
  capabilities?: { tools?: boolean; input?: string | string[]; output?: string | string[] }
  limit?: { context: number; output: number; input?: number }
  cost?: { input?: number; output?: number; cache?: { read?: number; write?: number } }[]
}

export interface PermissionRequest {
  id: string
  sessionID: string
  action: string
  resources: string[]
  save?: string[]
  metadata?: Record<string, unknown>
  message?: string
  source?: { type?: string }
}

export interface LiveTool {
  id: string
  name: string
  input?: Record<string, unknown>
  status: "streaming" | "running" | "completed" | "error"
  content?: ToolContent[]
  error?: string
  /** Live progress line reported by the tool through `session.tool.progress`. */
  detail?: string
}

/** What a session is doing right now, tracked for every session, not just the open one. */
export interface SessionActivity {
  status: SessionStatus
  tool?: string
  summary?: string
  detail?: string
  started: number
  toolStarted?: number
  finished?: number
  updated: number
}

export interface LiveMessage {
  id: string
  agent?: string
  model?: ModelRef
  texts: Record<number, string>
  reasoning: Record<number, string>
  tools: LiveTool[]
  /** Arrival order of text/reasoning blocks and tool calls, as `t0` / `r0` / `x<id>`. */
  sequence: string[]
  started: number
}

export type SessionStatus = "idle" | "busy" | "retry" | "unknown"

export interface EventEnvelope {
  id: string
  created?: number
  type: string
  data: Record<string, unknown>
}

export interface UsageMeter {
  percent: number
  limited: boolean
  resetsAt: number
}

export interface UsageLimits {
  workspace?: { id: string; name?: string; usageURL: string }
  go?: { rolling: UsageMeter; weekly: UsageMeter; monthly: UsageMeter }
  budgets?: {
    id: string
    limit: number
    spent: number
    scope: "each" | "combined"
    per: "set" | "model"
    coverage: "all" | "models"
    models: { providerID: string; modelID: string; name: string; spent?: number }[]
    vendors?: string[]
    picked: boolean
    shared: boolean
    resetsAt: number
  }[]
}

export interface AgentInfo {
  id: string
  name?: string
  description?: string
  mode?: string
  hidden?: boolean
  color?: string
}

export interface CommandInfo {
  name: string
  description?: string
}

export interface SkillInfo {
  id: string
  name: string
  description?: string
}

export interface FileDiff {
  file: string
  patch: string
  additions: number
  deletions: number
  status: "added" | "deleted" | "modified"
  more?: boolean
}

export interface Attachment {
  uri: string
  name: string
  size?: number
  kind: "upload" | "project" | "skill"
  skill?: { id: string; name: string }
}
