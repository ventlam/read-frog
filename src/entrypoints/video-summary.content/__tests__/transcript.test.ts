// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { YoutubeSubtitlesFetcher } from "@/utils/subtitles/fetchers/youtube"
import { chunkTranscript, fetchTranscript, formatTimestamp, timedTranscript, transcriptForModel, transcriptToText } from "../transcript"

function makeSegments(totalSec: number, step = 10) {
  return Array.from({ length: totalSec / step }, (_, i) => ({ start: i * step, duration: step, text: `句${i}` }))
}

vi.mock("@/utils/subtitles/fetchers/youtube", () => ({
  YoutubeSubtitlesFetcher: vi.fn(class {
    hasAvailableSubtitles = vi.fn().mockResolvedValue(true)
    fetch = vi.fn().mockResolvedValue([{ start: 1000, end: 2500, text: "字幕" }])
    cleanup = vi.fn()
  }),
}))

describe("skim AI transcript", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState({}, "", "/watch?v=current")
  })

  it("retains the ending of transcripts longer than the old 200000 character limit", () => {
    const text = transcriptToText([
      { start: 0, duration: 1, text: "字幕".repeat(120000) },
      { start: 1, duration: 1, text: "视频结尾 THE_END" },
    ])
    expect(text.length).toBeGreaterThan(200000)
    expect(text.endsWith("视频结尾 THE_END")).toBe(true)
    const modelText = transcriptForModel(text)
    expect(modelText.length).toBeLessThanOrEqual(200000)
    expect(modelText.endsWith("视频结尾 THE_END")).toBe(true)
  })

  it("returns no text only when the player confirms there are no captions", async () => {
    vi.mocked(YoutubeSubtitlesFetcher).mockImplementationOnce(class {
      hasAvailableSubtitles = vi.fn().mockResolvedValue(false)
      fetch = vi.fn()
      cleanup = vi.fn()
    } as unknown as typeof YoutubeSubtitlesFetcher)
    await expect(fetchTranscript("current")).resolves.toEqual([])
    const instance = vi.mocked(YoutubeSubtitlesFetcher).mock.results[0].value
    expect(instance.fetch).not.toHaveBeenCalled()
    expect(instance.cleanup).toHaveBeenCalled()
  })

  it("propagates lookup failures so they can be retried", async () => {
    vi.mocked(YoutubeSubtitlesFetcher).mockImplementationOnce(class {
      hasAvailableSubtitles = vi.fn().mockRejectedValue(new Error("timeout"))
      fetch = vi.fn()
      cleanup = vi.fn()
    } as unknown as typeof YoutubeSubtitlesFetcher)
    await expect(fetchTranscript("current")).rejects.toThrow("timeout")
  })

  it("converts millisecond fragments without losing text", async () => {
    await expect(fetchTranscript("current")).resolves.toEqual([{ start: 1, duration: 1.5, text: "字幕" }])
  })

  it("formats timestamps that parseTimestamp can read back", () => {
    expect(formatTimestamp(0)).toBe("00:00")
    expect(formatTimestamp(754.6)).toBe("12:34")
    expect(formatTimestamp(3930)).toBe("1:05:30")
  })

  it("marks the transcript with real times every 30 seconds", () => {
    expect(timedTranscript(makeSegments(70))).toBe("[00:00] 句0 句1 句2\n[00:30] 句3 句4 句5\n[01:00] 句6")
  })

  it.each([20, 60, 180, 300])("chunks a %i-minute video into contiguous windows that keep every sentence", (minutes) => {
    const segments = makeSegments(minutes * 60)
    const chunks = chunkTranscript(segments)
    expect(chunks.length).toBeLessThanOrEqual(24)
    expect(chunks[0].start).toBe(0)
    expect(chunks[chunks.length - 1].end).toBe(minutes * 60)
    chunks.slice(1).forEach((c, i) => expect(c.start).toBe(chunks[i].end))
    const text = chunks.map(c => c.text).join("\n")
    expect(text.match(/句\d+/g)).toEqual(segments.map(s => s.text))
  })

  it("prefers cutting after a sentence end and folds a short tail into the last window", () => {
    const segments = makeSegments(20 * 60).map(s => s.start === 200 ? { ...s, text: "结束了。" } : s)
    const chunks = chunkTranscript(segments)
    expect(chunks[1].start).toBe(210)
    expect(chunks.every(c => c.end - c.start >= 200 * 0.4)).toBe(true)
  })

  it("stops a cancelled request before it starts looking up the player", async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(fetchTranscript("current", controller.signal)).rejects.toThrow()
    const instance = vi.mocked(YoutubeSubtitlesFetcher).mock.results[0].value
    expect(instance.hasAvailableSubtitles).not.toHaveBeenCalled()
    expect(instance.cleanup).toHaveBeenCalled()
  })
})
