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

/** A file the service inlined into a tool result or a message (a screenshot, a clip). */
export interface FilePart {
  type: "file"
  /** Data URI, link, or a reference the browser cannot draw (a bare path). */
  uri?: string
  url?: string
  /** Inline bytes as base64 when the service sends them apart from the URI. */
  data?: string
  mime?: string
  name?: string
  filename?: string
}

export type ToolContent = { type: "text"; text?: string } | FilePart

export interface AssistantPart {
  type: "text" | "reasoning" | "tool" | "file"
  text?: string
  id?: string
  name?: string
  state?: ToolPart["state"]
  [key: string]: unknown
}

export interface MessageInfo {
  id: string
  type:
    | "user"
    | "assistant"
    | "system"
    | "synthetic"
    | "skill"
    | "shell"
    | "compaction"
    | "idle"
    | "agent-selected"
    | "agent-switched"
    | "model-selected"
    | "model-switched"
    | "location-switched"
  text?: string
  files?: FileAttachment[]
  skills?: { id?: string; name?: string }[]
  metadata?: Record<string, unknown>
  time?: { created: number; firstToken?: number; streamed?: number; completed?: number }
  model?: ModelRef
  previous?: ModelRef | string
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
  /** When the request reached the UI: the queue shows how long it has waited. */
  askAt?: number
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
  /** The last thing the session did, kept after the turn ends so the list can
   *  answer "what was this chat about" without calling a model. */
  lastTool?: string
  lastSummary?: string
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

/**
 * A finish line for one session: the studio keeps prompting the agent after
 * each idle turn until the goal is declared done, a cap is reached, a
 * permission asks for a human, or the loop stops making progress.
 */
export interface SessionGoal {
  text: string
  maxTurns: number
  /** Token budget from the moment the goal started; 0 = no cap. */
  maxTokens: number
  turns: number
  tokensAtStart: number
  startedAt: number
  status: "active" | "paused" | "done" | "stopped"
  reason?: "permission" | "budget" | "turns" | "reload" | "no-progress" | "failed" | "send-failed" | "user"
  /** Dedupe: the same finished turn must not start two continuations. */
  lastFinished?: number
  /** Last turn ran no tools at all — two of those in a row end the loop. */
  idleTurns?: number
}

/** The same prompt sent to several models at once; each item is a real session. */
export interface RunItem {
  sessionID: string
  label: string
  model: ModelRef
  /** Where this session works when the run is isolated: one copy per model. */
  worktree?: RunWorktree
}

/** A copy of the project made for one session of a run. */
export interface RunWorktree {
  id: string
  path: string
  mode: "worktree" | "worktree+overlay" | "copy"
  branch?: string | null
}

export interface RunGroup {
  id: string
  prompt: string
  startedAt: number
  items: RunItem[]
  /** The session the user decided to keep after comparing the run. */
  kept?: string
}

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

/** A file or image the person attached to a message. */
export interface FileAttachment {
  uri?: string
  url?: string
  /** Inline uploads arrive as base64 with a separate `mime`. */
  data?: string
  mime?: string
  source?: unknown
  name?: string
  description?: string
}

export interface FormOption {
  value: string
  label: string
  description?: string
}

interface FormFieldBase {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
}

/** A question the agent asks mid-run; the answer goes back over the same session. */
export type FormField =
  | (FormFieldBase & {
      type: "string"
      format?: string
      placeholder?: string
      default?: string
      options?: FormOption[]
      custom?: boolean
    })
  | (FormFieldBase & { type: "number" | "integer"; default?: number; min?: number; max?: number })
  | (FormFieldBase & { type: "boolean"; default?: boolean })
  | (FormFieldBase & {
      type: "multiselect"
      options: FormOption[]
      minItems?: number
      maxItems?: number
      custom?: boolean
      default?: string[]
    })
  | (FormFieldBase & { type: "external"; url: string })

export type FormValue = string | number | boolean | string[]
export type FormAnswer = Record<string, FormValue>

export interface FormAnswersCard {
  title: string
  items: { question: string; answer: string }[]
  /** Which client answered: this studio or the original OpenCode app. */
  source?: "studio" | "opencode"
}

export interface FormInfo {
  id: string
  sessionID: string
  title: string
  metadata?: Record<string, unknown>
  fields: FormField[]
}
