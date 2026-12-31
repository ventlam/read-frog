import type { JSONValue } from "ai"

export interface BackgroundGenerateTextPayload {
  providerId: string
  modelId?: string
  system?: string
  prompt: string
  temperature?: number
  maxOutputTokens?: number
  providerOptions?: Record<string, Record<string, JSONValue>>
  maxRetries?: number
  timeoutMs?: number
  abortGroupId?: string
}

export interface BackgroundGenerateTextResponse {
  text: string
}
