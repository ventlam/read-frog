import { getRequestErrorMeta } from "@/utils/request/retry-policy"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function collectErrorChain(error: unknown): unknown[] {
  const chain: unknown[] = []
  const visited = new Set<unknown>()
  const queue: unknown[] = [error]

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current || visited.has(current))
      continue
    visited.add(current)
    chain.push(current)

    if (!isRecord(current))
      continue

    if (current.lastError)
      queue.push(current.lastError)
    if (Array.isArray(current.errors) && current.errors.length > 0) {
      queue.push(current.errors[current.errors.length - 1])
    }
    if (current.cause)
      queue.push(current.cause)
  }

  return chain
}

export function formatBackgroundLLMError(error: unknown): Error {
  const chain = collectErrorChain(error)
  let statusCode: number | undefined
  let retryAfterMs: number | undefined
  let finishReason: string | undefined
  let errorName: string | undefined
  let deepestMessage = ""

  for (const item of chain) {
    const meta = getRequestErrorMeta(item)
    if (statusCode === undefined && meta.statusCode !== undefined) {
      statusCode = meta.statusCode
    }
    if (retryAfterMs === undefined && meta.retryAfterMs !== undefined) {
      retryAfterMs = meta.retryAfterMs
    }
    if (isRecord(item)) {
      if (!finishReason && typeof item.finishReason === "string" && item.finishReason) {
        finishReason = item.finishReason
      }
      if (typeof item.name === "string" && item.name && item.name !== "Error" && item.name !== "AI_RetryError") {
        errorName = errorName ?? item.name
      }
      if (typeof item.message === "string" && item.message.trim()) {
        deepestMessage = item.message.trim()
      }
    }
  }

  const fallbackMessage = error instanceof Error ? error.message : String(error ?? "LLM request failed")
  const cleanMessage = (deepestMessage || fallbackMessage).replace(/^\[SKIM_LLM_ERR[^\]]*\]\s*/, "")

  const tags: string[] = []
  if (statusCode !== undefined)
    tags.push(`status=${statusCode}`)
  if (retryAfterMs !== undefined)
    tags.push(`retryAfterMs=${Math.round(retryAfterMs)}`)
  if (finishReason)
    tags.push(`finishReason=${finishReason}`)
  if (errorName)
    tags.push(`name=${errorName}`)

  if (tags.length === 0) {
    return error instanceof Error ? error : new Error(cleanMessage)
  }

  const wrapped = new Error(`[SKIM_LLM_ERR ${tags.join(" ")}] ${cleanMessage}`)
  if (errorName)
    wrapped.name = errorName
  return wrapped
}
