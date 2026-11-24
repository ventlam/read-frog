import { YoutubeSubtitlesFetcher } from "@/utils/subtitles/fetchers/youtube"

export interface TranscriptSegment {
  start: number
  duration: number
  text: string
}

export async function fetchTranscript(videoId: string, signal?: AbortSignal): Promise<TranscriptSegment[]> {
  const fetcher = new YoutubeSubtitlesFetcher()
  const cancel = () => fetcher.cleanup()
  signal?.addEventListener("abort", cancel, { once: true })
  try {
    signal?.throwIfAborted()
    if (!await fetcher.hasAvailableSubtitles())
      return []
    signal?.throwIfAborted()
    if (getVideoId() !== videoId)
      throw new Error("视频已切换")
    const fragments = await fetcher.fetch()
    signal?.throwIfAborted()
    return fragments.map(f => ({
      start: f.start / 1000,
      duration: (f.end - f.start) / 1000,
      text: f.text,
    }))
  }
  finally {
    signal?.removeEventListener("abort", cancel)
    fetcher.cleanup()
  }
}

export function transcriptToText(segments: TranscriptSegment[]): string {
  return segments.map(segment => segment.text).join(" ").trim()
}

// Only model input is budgeted; the script view and clipboard always use the full text.
// Sample across the whole video so long recordings retain their ending in the overview.
export function transcriptForModel(text: string, maxChars = 200000): string {
  if (text.length <= maxChars)
    return text
  const separator = "\n[…]\n"
  const samples = 20
  const chunkSize = Math.floor((maxChars - separator.length * (samples - 1)) / samples)
  return Array.from({ length: samples }, (_, i) => {
    const start = Math.floor(i * (text.length - chunkSize) / (samples - 1))
    return text.slice(start, start + chunkSize)
  }).join(separator)
}

export function getVideoTitle(): string {
  return document.querySelector("yt-formatted-string.ytd-watch-metadata")?.textContent?.trim()
    ?? document.querySelector("h1.ytd-watch-metadata")?.textContent?.trim()
    ?? document.title.replace(/ - YouTube$/, "").trim()
}

export function getVideoId(): string | null {
  return new URLSearchParams(window.location.search).get("v")
}

export function estimateDuration(segments: TranscriptSegment[]): number {
  if (segments.length === 0)
    return 0
  const last = segments[segments.length - 1]
  return Math.ceil((last.start + last.duration) / 60)
}

export function formatTimestamp(sec: number): string {
  const total = Math.max(0, Math.floor(sec))
  const h = Math.floor(total / 3600)
  const mm = String(Math.floor(total % 3600 / 60)).padStart(2, "0")
  const ss = String(total % 60).padStart(2, "0")
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

// Prefix a [mm:ss] marker every `intervalSec` so the model can cite real times instead of guessing.
export function timedTranscript(segments: TranscriptSegment[], intervalSec = 30): string {
  const lines: string[] = []
  let lineStart = -Infinity
  for (const s of segments) {
    if (s.start >= lineStart + intervalSec) {
      lines.push(`[${formatTimestamp(s.start)}]`)
      lineStart = s.start
    }
    lines[lines.length - 1] += ` ${s.text}`
  }
  return lines.join("\n")
}

export interface TranscriptChunk {
  start: number
  end: number
  text: string
}

const SENTENCE_END = /[.!?。！？…]["'”’)）]?$/

// Fixed time windows cover the whole video by construction, so coverage never depends on
// the model reporting boundaries. Windows are 3-5 min, longer only to stay within maxChunks.
export function chunkTranscript(segments: TranscriptSegment[], maxChunks = 24): TranscriptChunk[] {
  if (segments.length === 0)
    return []
  const last = segments[segments.length - 1]
  const totalSec = last.start + last.duration
  const windowSec = Math.max(Math.min(Math.max(totalSec / 6, 180), 300), totalSec / maxChunks)

  const groups: TranscriptSegment[][] = []
  let current: TranscriptSegment[] = []
  let windowStart = 0
  for (const seg of segments) {
    const elapsed = seg.start - windowStart
    const prevText = current[current.length - 1]?.text.trim() ?? ""
    // Prefer cutting after a sentence end; give up waiting 30s past the window.
    if (current.length > 0 && elapsed >= windowSec && (SENTENCE_END.test(prevText) || elapsed >= windowSec + 30)) {
      groups.push(current)
      current = []
      windowStart = seg.start
    }
    current.push(seg)
  }
  if (groups.length > 0 && totalSec - windowStart < windowSec * 0.4)
    groups[groups.length - 1].push(...current)
  else
    groups.push(current)

  return groups.map((g, i) => ({
    start: i === 0 ? 0 : g[0].start,
    end: i === groups.length - 1 ? totalSec : groups[i + 1][0].start,
    text: timedTranscript(g),
  }))
}

export function parseTimestamp(ts: string): number {
  const parts = ts.split(":").map(Number)
  if (parts.length === 3)
    return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return parts[0] * 60 + (parts[1] || 0)
}
