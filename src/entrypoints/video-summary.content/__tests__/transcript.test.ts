// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { YoutubeSubtitlesFetcher } from "@/utils/subtitles/fetchers/youtube"
import { chunkTranscript, fetchTranscript, formatTimestamp, parseValidTimestamp, timedTranscript, transcriptForModel, transcriptToText } from "../transcript"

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

  it("formats timestamps that parseValidTimestamp can read back and rejects invalid values", () => {
    expect(formatTimestamp(0)).toBe("00:00")
    expect(formatTimestamp(754.6)).toBe("12:34")
    expect(formatTimestamp(3930)).toBe("1:05:30")
    expect(parseValidTimestamp("[02:30]")).toBe(150)
    expect(parseValidTimestamp("1:05:30")).toBe(3930)
    expect(parseValidTimestamp("invalid")).toBeNull()
    expect(parseValidTimestamp("02:99")).toBeNull()
  })

  it("marks the transcript with real times every 30 seconds", () => {
    expect(timedTranscript(makeSegments(70))).toBe("[00:00] 句0 句1 句2\n[00:30] 句3 句4 句5\n[01:00] 句6")
  })

  it.each([20, 60, 180, 300])("chunks a %i-minute video into contiguous windows that keep every sentence", (minutes) => {
    const segments = makeSegments(minutes * 60)
    const chunks = chunkTranscript(segments)
    expect(chunks.length).toBeLessThanOrEqual(12)
    expect(chunks[0].start).toBe(0)
    expect(chunks[chunks.length - 1].end).toBe(minutes * 60)
    chunks.slice(1).forEach((c, i) => expect(c.start).toBe(chunks[i].end))
    const text = chunks.map(c => c.text).join("\n")
    expect(text.match(/句\d+/g)).toEqual(segments.map(s => s.text))
  })

  it("reduces an 80-minute video from 16 windows to 8 windows for faster summarization", () => {
    const segments = Array.from({ length: 480 }, (_, i) => ({ start: i * 10, duration: 10, text: `句${i}。` }))
    const chunks = chunkTranscript(segments)
    expect(chunks).toHaveLength(8)
    expect(chunks[0].start).toBe(0)
    expect(chunks[chunks.length - 1].end).toBe(4800)
  })

  it("splits earlier when transcript density exceeds maxCharsPerChunk", () => {
    const denseSegments = Array.from({ length: 40 }, (_, i) => ({
      start: i * 10,
      duration: 10,
      text: `${"高密度内容".repeat(200)}。`,
    }))
    const chunks = chunkTranscript(denseSegments, { maxCharsPerChunk: 5000 })
    expect(chunks.length).toBeGreaterThan(2)
    expect(chunks[0].start).toBe(0)
    expect(chunks[chunks.length - 1].end).toBe(400)
    expect(chunks.every(c => c.text.length <= 5200)).toBe(true)
  })

  it("splits a single oversized 240k-char segment safely within maxCharsPerChunk", () => {
    const hugeSegment = [{ start: 0, duration: 3600, text: `${"超长单段字幕😀".repeat(30000)}。` }]
    const chunks = chunkTranscript(hugeSegment, { maxCharsPerChunk: 18000 })
    expect(chunks.length).toBeGreaterThan(10)
    expect(chunks.every(c => c.text.length <= 18500)).toBe(true)
    expect(chunks[0].start).toBe(0)
    expect(chunks[chunks.length - 1].end).toBe(3600)
  })

  it("prefers cutting after a sentence end and folds a short tail into the last window", () => {
    const segments = makeSegments(20 * 60).map(s => s.start === 300 ? { ...s, text: "结束了。" } : s)
    const chunks = chunkTranscript(segments)
    expect(chunks[1].start).toBe(310)
    expect(chunks.every(c => c.end - c.start >= 300 * 0.4)).toBe(true)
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
