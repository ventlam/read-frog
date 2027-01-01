// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { sendMessage } from "@/utils/message"
import { SummaryPanel } from "../components/summary-panel"

vi.mock("@/utils/message", () => ({ sendMessage: vi.fn() }))
vi.mock("@/utils/config/storage", () => ({ getLocalConfig: async () => null }))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it("uses the configured search model for structured results, text fallback and follow-ups", async () => {
  const config = {
    ...DEFAULT_CONFIG,
    videoSummary: { ...DEFAULT_CONFIG.videoSummary, providerId: "openai-default", modelId: "video-large" },
    searchSummary: { enabled: true, providerId: "openai-default", modelId: "search-small" },
  }
  vi.mocked(sendMessage).mockImplementation((async (type: string) => {
    if (type === "backgroundGenerateObject")
      throw new Error("unsupported schema")
    return { text: JSON.stringify({ summary: "检索结论", findings: [] }) }
  }) as never)
  render(<SummaryPanel config={config} query="query" results={[{ title: "result", snippet: "text" }]} />)
  await screen.findByText("检索结论")
  fireEvent.click(screen.getByRole("button", { name: "提问" }))
  const input = screen.getByPlaceholderText("继续询问搜索内容…")
  fireEvent.change(input, { target: { value: "why?" } })
  fireEvent.keyDown(input, { key: "Enter" })
  await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(3))
  for (const [, payload] of vi.mocked(sendMessage).mock.calls)
    expect(payload).toMatchObject({ providerId: "openai-default", modelId: "search-small" })
})

it("regenerates summary when clicking 重新生成 and keeps actions visible in footer", async () => {
  const config = {
    ...DEFAULT_CONFIG,
    searchSummary: { enabled: true, providerId: "openai-default", modelId: "search-small" },
  }
  let count = 0
  vi.mocked(sendMessage).mockImplementation((async () => {
    count++
    return { object: { summary: `结论第 ${count} 版`, findings: [{ point: "关键发现", sources: [1] }] } }
  }) as never)

  render(<SummaryPanel config={config} query="query" results={[{ title: "Source 1", snippet: "text", url: "https://example.com" }]} />)
  await screen.findByText("结论第 1 版")

  fireEvent.click(screen.getByRole("button", { name: "重新生成" }))
  await screen.findByText("结论第 2 版")
  expect(sendMessage).toHaveBeenCalledTimes(2)
})
