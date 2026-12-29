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

export interface ChunkTranscriptOptions {
  /** Soft upper bound on time-based windows; dense transcripts may still produce more chunks to respect maxCharsPerChunk. */
  maxChunks?: number
  minWindowSec?: number
  maxWindowSec?: number
  maxCharsPerChunk?: number
}

const SENTENCE_END = /[.!?。！？…]["'”’)）]?$/
const DEFAULT_MAX_CHUNKS = 12
const DEFAULT_MIN_WINDOW_SEC = 300
const DEFAULT_MAX_WINDOW_SEC = 600
const DEFAULT_MAX_CHARS_PER_CHUNK = 18000
const TIMESTAMP_OVERHEAD_CHARS = 12
const TIMESTAMP_INTERVAL_SEC = 30

function splitTextByBudget(text: string, maxChars: number): string[] {
  if (text.length <= maxChars)
    return [text]

  const parts: string[] = []
  const codePoints = Array.from(text)
  let current = ""

  for (const ch of codePoints) {
    if (current.length + ch.length > maxChars && current.length > 0) {
      parts.push(current.trim())
      current = ch
    }
    else {
      current += ch
    }
    if (current.length >= Math.floor(maxChars * 0.8) && SENTENCE_END.test(current.trimEnd())) {
      parts.push(current.trim())
      current = ""
    }
  }
  if (current.trim()) {
    parts.push(current.trim())
  }
  return parts.length > 0 ? parts : [text]
}

function splitOversizedSegments(segments: TranscriptSegment[], maxSegmentChars: number): TranscriptSegment[] {
  const result: TranscriptSegment[] = []
  for (const seg of segments) {
    if (seg.text.length <= maxSegmentChars) {
      result.push(seg)
      continue
    }
    const slices = splitTextByBudget(seg.text, maxSegmentChars)
    const totalLen = slices.reduce((sum, s) => sum + s.length, 0) || 1
    let offset = 0
    for (const slice of slices) {
      const start = seg.start + (seg.duration * offset) / totalLen
      const duration = (seg.duration * slice.length) / totalLen
      result.push({ start, duration, text: slice })
      offset += slice.length
    }
  }
  return result
}

// Fixed time windows cover the whole video by construction, so coverage never depends on
// the model reporting boundaries. Windows are 5-10 min by default (with a character budget
// cap for dense speech or oversized single segments), reducing round-trips while staying within context limits.
export function chunkTranscript(
  segments: TranscriptSegment[],
  options: number | ChunkTranscriptOptions = {},
): TranscriptChunk[] {
  if (segments.length === 0)
    return []

  const resolved = typeof options === "number" ? { maxChunks: options } : options
  const maxChunks = resolved.maxChunks ?? DEFAULT_MAX_CHUNKS
  const minWindowSec = resolved.minWindowSec ?? DEFAULT_MIN_WINDOW_SEC
  const maxWindowSec = resolved.maxWindowSec ?? DEFAULT_MAX_WINDOW_SEC
  const maxCharsPerChunk = resolved.maxCharsPerChunk ?? DEFAULT_MAX_CHARS_PER_CHUNK

  const boundedSegments = splitOversizedSegments(segments, Math.max(500, Math.floor(maxCharsPerChunk * 0.75)))
  const last = boundedSegments[boundedSegments.length - 1]
  const totalSec = last.start + last.duration
  const windowSec = Math.max(Math.min(Math.max(totalSec / 6, minWindowSec), maxWindowSec), totalSec / maxChunks)

  const groups: TranscriptSegment[][] = []
  const groupChars: number[] = []
  let current: TranscriptSegment[] = []
  let currentChars = 0
  let windowStart = 0
  let lastTsMarkerSec = -Infinity

  for (const seg of boundedSegments) {
    const elapsed = seg.start - windowStart
    const prevText = current[current.length - 1]?.text.trim() ?? ""
    const needsTsMarker = seg.start >= lastTsMarkerSec + TIMESTAMP_INTERVAL_SEC
    const addedChars = seg.text.length + 1 + (needsTsMarker ? TIMESTAMP_OVERHEAD_CHARS : 0)

    const reachedTimeWindow = elapsed >= windowSec && (SENTENCE_END.test(prevText) || elapsed >= windowSec + 30)
    const reachedCharBudget = currentChars + addedChars > maxCharsPerChunk

    // Prefer cutting after a sentence end; enforce hard character cap before exceeding maxCharsPerChunk.
    if (current.length > 0 && (reachedTimeWindow || reachedCharBudget)) {
      groups.push(current)
      groupChars.push(currentChars)
      current = []
      currentChars = 0
      windowStart = seg.start
      lastTsMarkerSec = -Infinity
    }

    const markerAfterCut = seg.start >= lastTsMarkerSec + TIMESTAMP_INTERVAL_SEC
    if (markerAfterCut) {
      lastTsMarkerSec = seg.start
    }
    current.push(seg)
    currentChars += seg.text.length + 1 + (markerAfterCut ? TIMESTAMP_OVERHEAD_CHARS : 0)
  }

  const lastChars = groupChars[groupChars.length - 1] ?? 0
  if (
    groups.length > 0
    && totalSec - windowStart < windowSec * 0.4
    && lastChars + currentChars <= maxCharsPerChunk
  ) {
    groups[groups.length - 1].push(...current)
  }
  else {
    groups.push(current)
  }

  return groups.map((g, i) => ({
    start: i === 0 ? 0 : g[0].start,
    end: i === groups.length - 1 ? totalSec : groups[i + 1][0].start,
    text: timedTranscript(g),
  }))
}

export function parseValidTimestamp(ts: string): number | null {
  const cleaned = ts.trim().replace(/^\[+|\]+$/g, "").trim()
  if (!cleaned)
    return null
  const parts = cleaned.split(":")
  if (parts.length !== 2 && parts.length !== 3)
    return null
  if (!parts.every(p => /^\d+$/.test(p)))
    return null
  const nums = parts.map(Number)
  if (parts.length === 3) {
    const [h, m, s] = nums
    if (m >= 60 || s >= 60)
      return null
    return h * 3600 + m * 60 + s
  }
  const [m, s] = nums
  if (s >= 60)
    return null
  return m * 60 + s
}

export function parseTimestamp(ts: string): number {
  const parsed = parseValidTimestamp(ts)
  return parsed ?? Number.NaN
}
