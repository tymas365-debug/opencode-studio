import type { IncomingMessage, ServerResponse } from "node:http"

export interface ServiceRegistration {
  url: string
  password: string
  version?: string
  pid?: number
}

export declare function readService(force?: boolean): ServiceRegistration | null

export declare function opencodeProxy(): (
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
) => void
