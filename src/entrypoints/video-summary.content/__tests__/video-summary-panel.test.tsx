// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { copyText } from "@/utils/clipboard"
import { getLLMProvidersConfig } from "@/utils/config/helpers"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { sendMessage } from "@/utils/message"
import { resetStructuredOutputCapabilityCache, VideoSummaryPanel } from "../components/video-summary-panel"
import { buildVideoSummaryCacheKey, clearVideoSummaryCache, getCachedVideoSummary, setCachedVideoSummary } from "../summary-cache"
import { fetchTranscript } from "../transcript"

vi.mock("@/utils/clipboard", () => ({ copyText: vi.fn() }))
vi.mock("@/utils/config/helpers", () => ({ getLLMProvidersConfig: vi.fn() }))
vi.mock("@/utils/message", () => ({ sendMessage: vi.fn() }))
vi.mock("../transcript", async importOriginal => ({
  ...await importOriginal<typeof import("../transcript")>(),
  fetchTranscript: vi.fn(),
  getVideoTitle: () => "测试视频",
}))

const summary = {
  tldr: "测试摘要核心结论。",
  takeaways: ["**第一主题**：第一条关键要点", "**第二主题**：第二条要点[1]"],
  chapters: [{ timestamp: "00:00 - 01:00", title: "开篇", summary: "开篇内容" }],
  highlights: ["金句原话"],
}
const segments = [{ start: 0, duration: 60, text: "视频字幕" }]
// 60 minutes, one sentence every 10 seconds: 6 windows of 10 minutes.
const longSegments = Array.from({ length: 360 }, (_, i) => ({ start: i * 10, duration: 10, text: `句${i}。` }))
// 80 minutes: 8 windows of 10 minutes.
const veryLongSegments = Array.from({ length: 480 }, (_, i) => ({ start: i * 10, duration: 10, text: `句${i}。` }))

function renderPanel(videoId = "current", preferences: Partial<typeof DEFAULT_CONFIG.videoSummary> = {}) {
  const onVisibilityChange = vi.fn()
  const config = { ...DEFAULT_CONFIG, videoSummary: { ...DEFAULT_CONFIG.videoSummary, ...preferences } }
  const view = render(<VideoSummaryPanel config={config} videoId={videoId} onVisibilityChange={onVisibilityChange} />)
  return { ...view, onVisibilityChange }
}

describe("youTube summary panel", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    resetStructuredOutputCapabilityCache()
    await clearVideoSummaryCache()
    vi.mocked(fetchTranscript).mockResolvedValue(segments)
    vi.mocked(getLLMProvidersConfig).mockReturnValue([
      {
        id: "test-provider",
        enabled: true,
        provider: "openai",
        baseURL: "https://api.example.com/v1",
        model: { model: "gpt-4o", isCustomModel: false, customModel: null },
      },
    ] as ReturnType<typeof getLLMProvidersConfig>)
    vi.mocked(sendMessage).mockImplementation((async (type: string) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      return { object: summary }
    }) as never)
    vi.mocked(copyText).mockResolvedValue(undefined)
  })
  afterEach(cleanup)

  it("hides the panel and its host when no captions are found", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue([])
    const { container, onVisibilityChange } = renderPanel()
    await waitFor(() => expect(container).toBeEmptyDOMElement())
    expect(onVisibilityChange).toHaveBeenLastCalledWith(false)
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it("keeps fetch failures visible with a retry button", async () => {
    vi.mocked(fetchTranscript).mockRejectedValue(new Error("字幕读取超时"))
    const { onVisibilityChange } = renderPanel()
    await screen.findByText("字幕读取超时")
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument()
    expect(onVisibilityChange).toHaveBeenLastCalledWith(true)
  })

  it("stays closed when a pending summary finishes", async () => {
    let complete!: (result: never) => void
    vi.mocked(sendMessage).mockImplementation(((type: string) => {
      if (type === "cancelBackgroundLLMRequests")
        return Promise.resolve(undefined)
      return new Promise((resolve) => {
        complete = resolve
      })
    }) as never)
    const { container, onVisibilityChange } = renderPanel()
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith("backgroundGenerateObject", expect.any(Object)))
    const signal = vi.mocked(fetchTranscript).mock.calls[0][1]
    fireEvent.click(screen.getByRole("button", { name: "关闭 Skim AI 面板" }))
    expect(signal?.aborted).toBe(true)
    await act(async () => complete({ object: summary } as never))
    expect(container).toBeEmptyDOMElement()
    expect(onVisibilityChange).toHaveBeenLastCalledWith(false)
  })

  it("copies the full long script while summary generation is pending", async () => {
    const fullText = `${"字幕".repeat(120000)} THE_END`
    vi.mocked(fetchTranscript).mockResolvedValue([{ start: 0, duration: 60, text: fullText }])
    vi.mocked(sendMessage).mockImplementation(((type: string) => {
      if (type === "cancelBackgroundLLMRequests")
        return Promise.resolve(undefined)
      return new Promise(() => {})
    }) as never)
    let completeCopy!: () => void
    vi.mocked(copyText).mockImplementation(() => new Promise((resolve) => {
      completeCopy = resolve
    }))
    renderPanel()
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith("backgroundGenerateObject", expect.any(Object)))
    fireEvent.click(screen.getByRole("button", { name: "字幕全文" }))
    fireEvent.click(screen.getByRole("button", { name: "复制全文" }))
    expect(copyText).toHaveBeenCalledWith(fullText)
    expect(screen.queryByText("✓ 已复制")).not.toBeInTheDocument()
    await act(async () => completeCopy())
    expect(screen.getByText("✓ 已复制")).toBeInTheDocument()
  })

  it("cancels background LLM requests with the matching groupId and does not start a fallback request after close", async () => {
    let fail!: (error: Error) => void
    let capturedGroupId: string | undefined
    vi.mocked(sendMessage).mockImplementation(((type: string, payload: { abortGroupId?: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return Promise.resolve(undefined)
      capturedGroupId = payload.abortGroupId
      return new Promise((_, reject) => {
        fail = reject
      })
    }) as never)
    renderPanel()
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith("backgroundGenerateObject", expect.any(Object)))
    fireEvent.click(screen.getByRole("button", { name: "关闭 Skim AI 面板" }))
    await act(async () => fail(new Error("provider error")))

    const llmCalls = vi.mocked(sendMessage).mock.calls.filter(([type]) =>
      type === "backgroundGenerateObject" || type === "backgroundGenerateText",
    )
    expect(llmCalls).toHaveLength(1)
    expect(capturedGroupId).toBeTruthy()
    expect(sendMessage).toHaveBeenCalledWith("cancelBackgroundLLMRequests", { groupId: capturedGroupId })
  })

  it("allows reading and copying captions when no AI provider is configured", async () => {
    vi.mocked(getLLMProvidersConfig).mockReturnValue([])
    renderPanel()
    await screen.findByText(/请先在 Skim AI 设置中配置 AI 服务/)
    fireEvent.click(screen.getByRole("button", { name: "字幕全文" }))
    expect(screen.getByText("视频字幕")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "复制全文" }))
    await waitFor(() => expect(copyText).toHaveBeenCalledWith("视频字幕"))
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it("renders structured lead + takeaways for short videos and copies clean formatted text", async () => {
    const { container } = renderPanel()
    await screen.findByText("测试摘要核心结论。")
    expect(container.querySelector(".skim-tldr-lead")).toBeInTheDocument()
    expect(container.querySelector("ol.skim-takeaways")).toBeInTheDocument()
    expect(screen.getByText("核心要点")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "复制概要" }))
    await waitFor(() => {
      expect(copyText).toHaveBeenCalledWith("测试摘要核心结论。\n\n1. 第一主题：第一条关键要点\n2. 第二主题：第二条要点[1]")
    })
  })

  it("splits an overly long single-paragraph tldr into multiple readable paragraphs", async () => {
    const wallOfText = "Fundstrat全球技术策略主管Mark Newton表示美股已经见底，并给出明年8,700点的标普500目标。核心论据是市场广度显著改善，纳斯达克综合指数在约5%回撤后有望保持正收益。除了科技之外，通信服务、金融和工业板块也参与上涨，大型科技股估值已明显回落。短期来看标普500连续五个交易日大幅反弹，但周度动量仍为负值需要震荡消化。"
    vi.mocked(sendMessage).mockResolvedValue({
      object: { tldr: wallOfText, chapters: [], highlights: [] },
    } as never)

    const { container } = renderPanel()
    await waitFor(() => {
      expect(container.querySelectorAll(".skim-summary-para").length).toBeGreaterThanOrEqual(2)
    })
    expect(container.textContent).toContain("8,700")
    expect(container.textContent).toContain("5%")
  })

  it("automatically falls back to map-reduce when single-pass hits context length limit", async () => {
    const mediumSegments = Array.from({ length: 120 }, (_, i) => ({ start: i * 10, duration: 10, text: `中段句${i}。` }))
    vi.mocked(fetchTranscript).mockResolvedValue(mediumSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string, data: { schemaName?: string, prompt: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      if (data.schemaName === "VideoSummary") {
        throw new Error("maximum context length exceeded")
      }
      if (data.schemaName === "ChunkSummary") {
        const part = data.prompt.match(/Part (\d+)\//)![1]
        return { object: { title: `分段${part}`, summary: `分段摘要${part}`, keyPoints: [{ timestamp: "00:00", text: `分段要点${part}` }], quotes: [] } }
      }
      return { object: { tldr: "分段降级后的全片概要", takeaways: ["**分段汇总**：保留全部内容"], highlightIndices: [] } }
    }) as never)

    renderPanel()
    await screen.findByText("分段降级后的全片概要")
    const chunkCalls = vi.mocked(sendMessage).mock.calls.filter(([, p]) => (p as { schemaName?: string })?.schemaName === "ChunkSummary")
    expect(chunkCalls.length).toBeGreaterThanOrEqual(2)
  })

  it("summarizes every window of a long video in 6 windows and maps highlightIndices verbatim", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(longSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string, data: { schemaName?: string, prompt: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      if (data.schemaName === "ChunkSummary") {
        const part = data.prompt.match(/Part (\d+)\//)![1]
        return { object: { title: `段落${part}`, summary: `摘要${part}`, keyPoints: [{ timestamp: "00:00", text: `要点${part}` }], quotes: [`原话${part}`] } }
      }
      return { object: { tldr: "全片概要", takeaways: ["**核心观点**：汇总要点"], highlightIndices: [6] } }
    }) as never)
    renderPanel()
    await screen.findByText("全片概要")
    expect(screen.getByText(/汇总要点/)).toBeInTheDocument()

    const calls = vi.mocked(sendMessage).mock.calls.filter(([type]) => type === "backgroundGenerateObject" || type === "backgroundGenerateText").map(c => c[1] as { schemaName?: string, prompt: string })
    const chunkCalls = calls.filter(c => c.schemaName === "ChunkSummary")
    expect(chunkCalls).toHaveLength(6)
    expect(chunkCalls[0].prompt).toContain("[00:00] 句0。")
    expect(chunkCalls.some(c => c.prompt.includes("句359"))).toBe(true)
    const overview = calls.find(c => c.schemaName === "VideoOverview")!
    expect(overview.prompt).toContain("段落1\n")
    expect(overview.prompt).toContain("段落6\n")
    expect(overview.prompt).toContain("[6] 原话6")
    expect(overview.prompt).not.toContain("句359")

    fireEvent.click(screen.getByRole("button", { name: /精彩观点/ }))
    expect(screen.getByText("原话6")).toBeInTheDocument()
  })

  it("rejects empty {} overview payloads, falls back to sampled content, and never caches empty overviews", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(longSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string, data: { schemaName?: string, prompt: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      if (type === "backgroundGenerateObject" && data.schemaName === "ChunkSummary") {
        const part = data.prompt.match(/Part (\d+)\//)![1]
        return { object: { title: `段落${part}`, summary: `摘要${part}。`, keyPoints: [{ timestamp: "00:00", text: `要点${part}` }], quotes: [] } }
      }
      if (type === "backgroundGenerateObject" && data.schemaName === "VideoOverview") {
        return { object: {} }
      }
      return { text: "{}" }
    }) as never)

    const first = renderPanel("empty-overview-video")
    await screen.findByText("要点6")
    expect(first.container.textContent).toContain("摘要1。")
    first.unmount()

    // Revisit must NOT hit cache because the overview failed and fell back
    vi.clearAllMocks()
    vi.mocked(fetchTranscript).mockResolvedValue(longSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string, data: { schemaName?: string, prompt: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      if (data.schemaName === "ChunkSummary") {
        const part = data.prompt.match(/Part (\d+)\//)![1]
        return { object: { title: `段落${part}`, summary: `摘要${part}。`, keyPoints: [{ timestamp: "00:00", text: `要点${part}` }], quotes: [] } }
      }
      return { object: { tldr: "重新生成成功概要", takeaways: ["**要点**：有效"], highlightIndices: [] } }
    }) as never)

    renderPanel("empty-overview-video")
    await screen.findByText("重新生成成功概要")
    expect(sendMessage).toHaveBeenCalled()
  })

  it("shows completed chunk previews progressively while remaining chunks are still running", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(longSegments)
    const resolvers: Array<() => void> = []
    vi.mocked(sendMessage).mockImplementation(((type: string, data: { schemaName?: string, prompt: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return Promise.resolve(undefined)
      if (data.schemaName === "ChunkSummary") {
        const part = data.prompt.match(/Part (\d+)\//)![1]
        if (part === "1") {
          return Promise.resolve({
            object: { title: "第一段提前完成", summary: "第一段实时摘要", keyPoints: [{ timestamp: "00:00", text: "实时要点" }], quotes: [] },
          })
        }
        return new Promise((resolve) => {
          resolvers.push(() => resolve({
            object: { title: `段落${part}`, summary: `摘要${part}`, keyPoints: [{ timestamp: "00:00", text: `要点${part}` }], quotes: [] },
          }))
        })
      }
      return Promise.resolve({ object: { tldr: "最终全片概要", takeaways: ["**最终**：最终要点"], highlightIndices: [] } })
    }) as never)

    renderPanel()
    await screen.findByText("第一段提前完成")
    expect(screen.getByText("第一段实时摘要")).toBeInTheDocument()

    await act(async () => {
      for (const resolve of resolvers)
        resolve()
    })
    await screen.findByText("最终全片概要")
  })

  it("probes chunk 0 and switches remaining chunks directly to text mode when json_schema is unsupported", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(longSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string, data: { schemaName?: string, prompt: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      if (type === "backgroundGenerateObject") {
        throw new Error("[SKIM_LLM_ERR status=400] json_schema response_format is not supported")
      }
      const part = data.prompt.match(/Part (\d+)\//)?.[1]
      if (part) {
        return { text: JSON.stringify({ title: `段落${part}`, summary: `摘要${part}`, keyPoints: [{ timestamp: "00:00", text: `要点${part}` }], quotes: [] }) }
      }
      return { text: JSON.stringify({ tldr: "文本回退概要", takeaways: ["**回退**：文本要点"], highlightIndices: [] }) }
    }) as never)

    renderPanel()
    await screen.findByText("文本回退概要")

    const objectCalls = vi.mocked(sendMessage).mock.calls.filter(([type]) => type === "backgroundGenerateObject")
    const textCalls = vi.mocked(sendMessage).mock.calls.filter(([type]) => type === "backgroundGenerateText")
    expect(objectCalls).toHaveLength(1)
    expect(textCalls).toHaveLength(7)
  })

  it("aborts remaining chunks immediately on 401 auth errors and shows the real error reason", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(veryLongSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      throw new Error("[SKIM_LLM_ERR status=401] Invalid API key provided")
    }) as never)

    renderPanel()
    await screen.findByText("Invalid API key provided")

    const llmCalls = vi.mocked(sendMessage).mock.calls.filter(([type]) =>
      type === "backgroundGenerateObject" || type === "backgroundGenerateText",
    )
    expect(llmCalls.length).toBeLessThan(8)
    const textCalls = vi.mocked(sendMessage).mock.calls.filter(([type]) => type === "backgroundGenerateText")
    expect(textCalls).toHaveLength(0)
  })

  it("does not trigger text fallback on 429 rate-limit errors (including localized messages)", async () => {
    vi.mocked(sendMessage).mockImplementation((async (type: string) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      throw new Error("[SKIM_LLM_ERR status=429 retryAfterMs=50 name=AI_APICallError] 请求过于频繁")
    }) as never)

    renderPanel()
    await screen.findByText("请求过于频繁")
    const textCalls = vi.mocked(sendMessage).mock.calls.filter(([type]) => type === "backgroundGenerateText")
    expect(textCalls).toHaveLength(0)
  })

  it("serves cached summaries immediately on revisit, preserves concurrent writes, and bypasses cache on refresh", async () => {
    const keyA = buildVideoSummaryCacheKey({
      videoId: "a",
      title: "A",
      timedTranscript: "[00:00] a",
      outputLang: "Simplified Chinese",
      providerId: "p",
      baseURL: "",
      modelId: "m",
    })
    const keyB = buildVideoSummaryCacheKey({
      videoId: "b",
      title: "B",
      timedTranscript: "[00:00] b",
      outputLang: "Simplified Chinese",
      providerId: "p",
      baseURL: "",
      modelId: "m",
    })
    await Promise.all([
      setCachedVideoSummary(keyA, { ...summary, tldr: "缓存A" }),
      setCachedVideoSummary(keyB, { ...summary, tldr: "缓存B" }),
    ])
    expect((await getCachedVideoSummary(keyA))?.data.tldr).toBe("缓存A")
    expect((await getCachedVideoSummary(keyB))?.data.tldr).toBe("缓存B")

    const first = renderPanel("cached-video")
    await screen.findByText("测试摘要核心结论。")
    first.unmount()

    vi.clearAllMocks()
    vi.mocked(fetchTranscript).mockResolvedValue(segments)
    vi.mocked(sendMessage).mockImplementation((async (type: string) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      return { object: { ...summary, tldr: "重新生成后的概要。" } }
    }) as never)

    renderPanel("cached-video")
    await screen.findByText("测试摘要核心结论。")
    expect(sendMessage).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByRole("button", { name: "重新生成" })[0])
    await screen.findByText("重新生成后的概要。")
    expect(sendMessage).toHaveBeenCalledWith("backgroundGenerateObject", expect.any(Object))
  })

  it("prevents stale Q&A answers from leaking into a refreshed session", async () => {
    let resolveAsk!: (res: { text: string }) => void
    vi.mocked(sendMessage).mockImplementation(((type: string) => {
      if (type === "cancelBackgroundLLMRequests")
        return Promise.resolve(undefined)
      if (type === "backgroundGenerateObject")
        return Promise.resolve({ object: summary })
      return new Promise((resolve) => {
        resolveAsk = resolve as (res: { text: string }) => void
      })
    }) as never)

    renderPanel()
    await screen.findByText("测试摘要核心结论。")
    fireEvent.click(screen.getByRole("button", { name: "提问" }))
    fireEvent.click(screen.getByRole("button", { name: "视频的核心观点是什么？" }))
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith("backgroundGenerateText", expect.any(Object)))

    fireEvent.click(screen.getByRole("button", { name: "重新生成" }))
    await act(async () => resolveAsk({ text: "旧会话的迟到回答" }))

    fireEvent.click(screen.getByRole("button", { name: "提问" }))
    expect(screen.queryByText("旧会话的迟到回答")).not.toBeInTheDocument()
  })

  it("falls back to results sampled from the whole video when the overview fails", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(longSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string, data: { prompt: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return undefined
      const part = data.prompt.match(/Part (\d+)\//)?.[1]
      if (type === "backgroundGenerateObject" && part)
        return { object: { title: `段落${part}`, summary: `摘要${part}。`, keyPoints: [{ timestamp: "00:00", text: `要点${part}` }], quotes: [] } }
      throw new Error("overview failed")
    }) as never)
    const { container } = renderPanel()
    await screen.findByText("要点6")
    expect(screen.getByText("要点1")).toBeInTheDocument()
    expect(container.textContent).toContain("摘要1。")
    expect(container.textContent).toContain("摘要6。")
  })

  it("reports a copy failure and keeps the TXT download available", async () => {
    vi.mocked(copyText).mockRejectedValue(new Error("denied"))
    renderPanel()
    await screen.findByText("测试摘要核心结论。")
    fireEvent.click(screen.getByRole("button", { name: "字幕全文" }))
    fireEvent.click(screen.getByRole("button", { name: "复制全文" }))
    await screen.findByRole("alert")
    expect(screen.queryByText("✓ 已复制")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "下载全文" })).toBeInTheDocument()
  })

  it("uses the saved video model and focus in generation, caching and follow-up questions", async () => {
    const prefs = {
      providerId: "test-provider", modelId: "video-pro", prompt: "核对数字 {{Title}} {{Duration}} {{Channel}} {{Transcript}} {{Transcript}}",
      chapters: false, highlights: false, translate: false,
    }
    const view = renderPanel("preferences", prefs)
    await screen.findByText(summary.tldr)
    const payload = vi.mocked(sendMessage).mock.calls[0][1] as { schema: { required: string[], properties: Record<string, unknown> }, prompt: string }
    expect(payload).toMatchObject({ providerId: "test-provider", modelId: "video-pro", system: expect.stringContaining("original language") })
    expect(payload.prompt).toContain("核对数字 测试视频 1 min")
    expect(payload.prompt).not.toContain("{{")
    expect(payload.prompt.match(/视频字幕/g)).toHaveLength(1)
    expect(payload.schema.required).toEqual(["tldr", "takeaways"])
    expect(Object.keys(payload.schema.properties)).toEqual(payload.schema.required)
    expect(screen.queryByRole("button", { name: /章节|精彩观点/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "提问" }))
    vi.mocked(sendMessage).mockResolvedValueOnce({ text: "视频问答测试" } as never)
    fireEvent.click(screen.getByText("视频的核心观点是什么？"))
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith("backgroundGenerateText", expect.objectContaining({ modelId: "video-pro" })))
    view.unmount()
    vi.clearAllMocks()
    renderPanel("preferences", { ...prefs, prompt: "重点看风险" })
    await screen.findByText(summary.tldr)
    expect(sendMessage).toHaveBeenCalledWith("backgroundGenerateObject", expect.objectContaining({ prompt: expect.stringContaining("重点看风险") }))
  })

  it("keeps chapters readable without playback links when timestamps are disabled", async () => {
    renderPanel("no-seek", { timestamps: false })
    await screen.findByText(summary.tldr)
    fireEvent.click(screen.getByRole("button", { name: /个章节/ }))
    expect(screen.getByText("开篇")).toBeInTheDocument()
    expect(screen.queryByTitle("跳转到此段落")).toBeNull()
    expect(screen.queryByText("00:00 - 01:00")).toBeNull()
  })

  it("keeps long-video preferences through all windows, the overview and text fallback", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue(longSegments)
    vi.mocked(sendMessage).mockImplementation((async (type: string, payload: { schemaName?: string }) => {
      if (type === "cancelBackgroundLLMRequests")
        return
      if (payload.schemaName === "ChunkSummary")
        return { object: { title: "示例", summary: "要点", quotes: ["不应传给汇总"] } }
      if (type === "backgroundGenerateObject")
        throw new Error("response_format json_schema is not supported")
      return { text: JSON.stringify(summary) }
    }) as never)
    renderPanel("long-model", { providerId: "test-provider", modelId: "long-model", prompt: "提取风险 {{Transcript}}", highlights: false, chapters: false })
    await screen.findByText(summary.tldr)
    const calls = vi.mocked(sendMessage).mock.calls.filter(([name]) => name.startsWith("backgroundGenerate"))
    expect(calls).toHaveLength(8)
    for (const [, payload] of calls) {
      expect(payload).toMatchObject({ modelId: "long-model", prompt: expect.stringContaining("提取风险") })
      expect(JSON.stringify(payload)).not.toContain("不应传给汇总")
      expect(JSON.stringify(payload)).not.toContain("highlightIndices")
    }
    expect(JSON.stringify(calls[0])).not.toContain("\"quotes\"")
    expect(JSON.stringify(calls.at(-1))).not.toContain("句359")
    expect(screen.queryByRole("button", { name: /章节|精彩观点/ })).toBeNull()
  })
})
