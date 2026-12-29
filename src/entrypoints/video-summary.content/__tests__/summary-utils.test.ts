import { describe, expect, it } from "vitest"
import {
  classifyLLMError,
  formatSummaryForCopy,
  normalizeChunkResult,
  normalizeOverviewResult,
  normalizeSummaryData,
  normalizeTimestamp,
  parseJsonObject,
  splitSummaryParagraphs,
} from "../summary-utils"

describe("video summary utils", () => {
  it("parses JSON wrapped in markdown code fences or prose", () => {
    expect(parseJsonObject("Here is JSON:\n```json\n{\"tldr\":\"ok\"}\n```")).toEqual({ tldr: "ok" })
  })

  it("safely normalizes malformed LLM fields and normalizes bracketed timestamps", () => {
    const normalized = normalizeSummaryData({
      tldr: "  核心结论  ",
      takeaways: "not-an-array",
      chapters: [
        {
          timestamp: "[00:00] – [02:00]",
          title: "开篇",
          summary: "介绍背景",
          keyPoints: ["字符串要点", { timestamp: "[00:30]", text: "对象要点" }, { timestamp: "01:00" }],
        },
        null,
      ],
      highlights: ["原话A", "原话A", "", 123],
    })

    expect(normalized).toEqual({
      tldr: "核心结论",
      chapters: [{
        timestamp: "00:00 - 02:00",
        title: "开篇",
        summary: "介绍背景",
        keyPoints: [
          { timestamp: "", text: "字符串要点" },
          { timestamp: "00:30", text: "对象要点" },
        ],
      }],
      highlights: ["原话A"],
    })
    expect(normalizeTimestamp("[1:05:30]")).toBe("1:05:30")
  })

  it("rejects empty overview payloads, chapter-only summaries, and title-only chunks", () => {
    expect(() => normalizeSummaryData({ tldr: { body: "bad" }, takeaways: "bad" })).toThrow()
    expect(() => normalizeSummaryData({ tldr: "", chapters: [{ timestamp: "00:00 - 01:00", title: "只有章节", summary: "无概要" }] })).toThrow()
    expect(() => normalizeOverviewResult({})).toThrow()
    expect(normalizeChunkResult({ title: "只有标题没有摘要或要点", summary: "", keyPoints: [] })).toBeNull()
  })

  it("maps highlightIndices verbatim from candidate quotes and ignores fabricated lines", () => {
    const candidates = ["We already hit the bottom.", "Breadth is expanding fast."]
    const byIndex = normalizeOverviewResult({
      tldr: "导语",
      takeaways: ["**要点**：细节"],
      highlightIndices: [2, 99, 1, 2],
    }, candidates)
    expect(byIndex.highlights).toEqual(["Breadth is expanding fast.", "We already hit the bottom."])

    const fabricated = normalizeOverviewResult({
      tldr: "导语",
      takeaways: ["**要点**：细节"],
      highlights: ["Totally invented quote not in transcript"],
    }, candidates)
    expect(fabricated.highlights).toEqual([])
  })

  it("preserves explicit newlines, decimals, and inter-sentence spaces across multilingual text", () => {
    expect(splitSummaryParagraphs("第一段。\n\n第二段。")).toEqual(["第一段。", "第二段。"])

    const dense = "Mark Newton认为美股已经见底，目标8,700点。纳斯达克回撤5.2%后若本周收涨将是历史首次。通信服务、金融与工业板块同步走强，科技权重不再一枝独秀。短期标普500连涨超过500点存在超买，需要震荡企稳后再观察半导体板块。"
    const paragraphs = splitSummaryParagraphs(dense)
    expect(paragraphs.length).toBeGreaterThanOrEqual(2)
    expect(paragraphs.join("")).toContain("8,700")
    expect(paragraphs.join("")).toContain("5.2%")

    const russian = "Это первое длинное предложение для пользователей. Кроме того, второе предложение содержит важные подробности и цифры 5.2%. Третье предложение завершает обзор рынка и объясняет основные риски."
    const ruParagraphs = splitSummaryParagraphs(russian, "ru")
    expect(ruParagraphs.length).toBeGreaterThanOrEqual(2)
    expect(ruParagraphs[0]).toContain("пользователей. Кроме")
  })

  it("formats copied summaries with clean paragraphs, numbered takeaways, and stripped bold markers", () => {
    const text = formatSummaryForCopy({
      tldr: "**核心结论**在此[1]。",
      takeaways: ["**要点一**：重点内容", "**要点二**：结论[2]"],
      chapters: [],
      highlights: [],
    })
    expect(text).toBe("核心结论在此[1]。\n\n1. 要点一：重点内容\n2. 要点二：结论[2]")
  })

  it("classifies unwrapped SDK errors, background tagged errors, truncation, rate limits, and schema rejections accurately", () => {
    expect(classifyLLMError(new Error("Request aborted")).kind).toBe("cancelled")
    expect(classifyLLMError(new Error("[SKIM_LLM_ERR name=TimeoutError] Request timed out after 45000ms")).kind).toBe("timeout")

    const retryWrapped429 = Object.assign(new Error("Failed after 2 attempts"), {
      name: "AI_RetryError",
      lastError: Object.assign(new Error("请求过于频繁"), { statusCode: 429, retryAfterMs: 3000 }),
    })
    const classified429 = classifyLLMError(retryWrapped429)
    expect(classified429.kind).toBe("rate-limit")
    expect(classified429.retryAfterMs).toBe(3000)

    const tagged429 = classifyLLMError(new Error("[SKIM_LLM_ERR status=429 retryAfterMs=2500 name=AI_APICallError] 请求过于频繁"))
    expect(tagged429.kind).toBe("rate-limit")
    expect(tagged429.retryAfterMs).toBe(2500)
    expect(tagged429.userMessage).toBe("请求过于频繁")

    expect(classifyLLMError(new Error("[SKIM_LLM_ERR status=401] Invalid API key")).kind).toBe("auth-or-quota")
    expect(classifyLLMError(new Error("maximum context length exceeded")).kind).toBe("context-length")
    expect(classifyLLMError(new Error("[SKIM_LLM_ERR finishReason=length name=AI_NoObjectGeneratedError] Could not parse")).kind).toBe("length-truncated")
    expect(classifyLLMError(new Error("[SKIM_LLM_ERR status=400] Invalid json_schema additionalProperties")).kind).toBe("schema-unsupported")
    expect(classifyLLMError(new Error("No object generated: could not parse the response")).kind).toBe("fallbackable")
  })
})
