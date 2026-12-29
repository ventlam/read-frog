import { describe, expect, it } from "vitest"
import { formatBackgroundLLMError } from "../llm-error"

describe("formatBackgroundLLMError", () => {
  it("unwraps AI_RetryError.lastError statusCode and retryAfterMs for cross-process messaging", () => {
    const apiErr = Object.assign(new Error("请求过于频繁"), {
      name: "AI_APICallError",
      statusCode: 429,
      responseHeaders: { "retry-after": "3" },
    })
    const retryErr = Object.assign(new Error("Failed after 2 attempts"), {
      name: "AI_RetryError",
      lastError: apiErr,
    })

    const formatted = formatBackgroundLLMError(retryErr)
    expect(formatted.message).toContain("status=429")
    expect(formatted.message).toContain("retryAfterMs=3000")
    expect(formatted.message).toContain("请求过于频繁")
  })

  it("preserves finishReason=length from AI_NoObjectGeneratedError", () => {
    const noObjErr = Object.assign(new Error("No object generated: could not parse the response."), {
      name: "AI_NoObjectGeneratedError",
      finishReason: "length",
    })

    const formatted = formatBackgroundLLMError(noObjErr)
    expect(formatted.message).toContain("finishReason=length")
    expect(formatted.message).toContain("name=AI_NoObjectGeneratedError")
  })
})
