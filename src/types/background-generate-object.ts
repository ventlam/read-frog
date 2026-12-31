import type { JSONValue } from "ai"

export interface BackgroundGenerateObjectPayload {
  providerId: string
  modelId?: string
  system?: string
  prompt: string
  temperature?: number
  maxOutputTokens?: number
  maxRetries?: number
  timeoutMs?: number
  providerOptions?: Record<string, Record<string, JSONValue>>
  abortGroupId?: string
  schema: Record<string, unknown>
  schemaName?: string
  schemaDescription?: string
}

export interface BackgroundGenerateObjectResponse {
  object: JSONValue
}
