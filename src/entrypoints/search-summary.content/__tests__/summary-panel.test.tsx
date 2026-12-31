// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { sendMessage } from "@/utils/message"
import { SummaryPanel } from "../components/summary-panel"

vi.mock("@/utils/message", () => ({ sendMessage: vi.fn() }))
vi.mock("@/utils/config/storage", () => ({ getLocalConfig: async () => null }))
afterEach(cleanup)

it("uses the configured search model for structured results, text fallback and follow-ups", async () => {
  const config = {
    ...DEFAULT_CONFIG,
    videoSummary: { ...DEFAULT_CONFIG.videoSummary, providerId: "openai-default", modelId: "video-large" },
    searchSummary: { providerId: "openai-default", modelId: "search-small" },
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
