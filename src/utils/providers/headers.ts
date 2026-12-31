import type { LLMProviderTypes } from "@/types/config/provider"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"

export const DEFAULT_PROVIDER_HEADERS: Partial<Record<LLMProviderTypes, Record<string, string>>> = {
  anthropic: {
    "anthropic-dangerous-direct-browser-access": "true",
  },
  openrouter: {
    "HTTP-Referer": SKIM_AI_LINKS.repo,
    "X-OpenRouter-Title": "Skim AI",
  },
}

function compactStringRecord(record?: Readonly<Record<string, unknown>>): Record<string, string> | undefined {
  if (!record) {
    return undefined
  }

  const compacted = Object.fromEntries(
    Object.entries(record).filter((entry): entry is [string, string] => {
      const [, value] = entry
      return typeof value === "string" && value !== ""
    }),
  )

  return Object.keys(compacted).length > 0 ? compacted : undefined
}

export function getDefaultProviderHeaders(provider: LLMProviderTypes): Record<string, string> | undefined {
  return compactStringRecord(DEFAULT_PROVIDER_HEADERS[provider])
}

export function getProviderHeadersWithOverride(
  provider: LLMProviderTypes,
  userHeaders?: Record<string, unknown>,
): Record<string, string> | undefined {
  if (userHeaders !== undefined) {
    return compactStringRecord(userHeaders)
  }

  return getDefaultProviderHeaders(provider)
}
