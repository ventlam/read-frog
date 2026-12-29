export interface ChapterSection {
  timestamp: string
  title: string
  summary: string
}

export interface ChapterKeyPoint {
  timestamp: string
  text: string
}

export interface Chapter {
  timestamp: string
  title: string
  summary: string
  keyPoints?: ChapterKeyPoint[]
  sections?: ChapterSection[]
  failed?: boolean
}

export interface SummaryData {
  tldr: string
  takeaways?: string[]
  chapters: Chapter[]
  highlights: string[]
}

export interface ChunkResult {
  title: string
  summary: string
  keyPoints: ChapterKeyPoint[]
  quotes: string[]
}

export type LLMErrorKind
  = | "cancelled"
    | "timeout"
    | "auth-or-quota"
    | "rate-limit"
    | "context-length"
    | "length-truncated"
    | "schema-unsupported"
    | "fallbackable"

export interface ClassifiedLLMError {
  kind: LLMErrorKind
  statusCode?: number
  retryAfterMs?: number
  finishReason?: string
  errorName?: string
  userMessage: string
}

const CODE_FENCE_RE = /^```(?:json)?\s*|\s*```$/gi
const BOLD_MARKUP_RE = /\*\*([^*]+)\*\*/g
const BACKGROUND_ERR_PREFIX_RE = /^\[SKIM_LLM_ERR ([^\]]+)\]\s*/
const LONG_PARAGRAPH_THRESHOLD = 110
const TARGET_PARAGRAPH_CHARS = 90
const MAX_PARAGRAPH_CHARS = 140

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

export function normalizeTimestamp(raw: unknown): string {
  if (typeof raw !== "string")
    return ""
  const trimmed = raw.trim().replace(/^\[+|\]+$/g, "").trim()
  if (!trimmed)
    return ""
  const rangeParts = trimmed.split(/\s*[-–—~]\s*/).map(p => p.replace(/^\[+|\]+$/g, "").trim()).filter(Boolean)
  if (rangeParts.length === 2) {
    return `${rangeParts[0]} - ${rangeParts[1]}`
  }
  return trimmed
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of items) {
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed))
      continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value))
    return []
  return dedupeStrings(value.filter((item): item is string => typeof item === "string"))
}

function normalizeKeyPoints(value: unknown): ChapterKeyPoint[] {
  if (!Array.isArray(value))
    return []
  const points: ChapterKeyPoint[] = []
  for (const item of value) {
    if (typeof item === "string") {
      const text = item.trim()
      if (text)
        points.push({ timestamp: "", text })
      continue
    }
    if (isRecord(item)) {
      const text = cleanString(item.text)
      if (!text)
        continue
      points.push({
        timestamp: normalizeTimestamp(item.timestamp),
        text,
      })
    }
  }
  return points
}

function normalizeSections(value: unknown): ChapterSection[] | undefined {
  if (!Array.isArray(value))
    return undefined
  const sections: ChapterSection[] = []
  for (const item of value) {
    if (!isRecord(item))
      continue
    const title = cleanString(item.title)
    const summary = cleanString(item.summary)
    if (!title && !summary)
      continue
    sections.push({
      timestamp: normalizeTimestamp(item.timestamp),
      title: title || summary.slice(0, 32),
      summary,
    })
  }
  return sections.length > 0 ? sections : undefined
}

function normalizeChapters(value: unknown): Chapter[] {
  if (!Array.isArray(value))
    return []
  const chapters: Chapter[] = []
  for (const item of value) {
    if (!isRecord(item))
      continue
    const title = cleanString(item.title)
    const summary = cleanString(item.summary)
    const keyPoints = normalizeKeyPoints(item.keyPoints)
    const sections = normalizeSections(item.sections)
    if (!title && !summary && keyPoints.length === 0 && !sections)
      continue
    chapters.push({
      timestamp: normalizeTimestamp(item.timestamp),
      title: title || summary.slice(0, 32) || `第 ${chapters.length + 1} 段`,
      summary,
      ...(keyPoints.length > 0 && { keyPoints }),
      ...(sections && { sections }),
      ...(item.failed === true && { failed: true }),
    })
  }
  return chapters
}

export function hasReadableOverview(data: Pick<SummaryData, "tldr" | "takeaways">): boolean {
  return data.tldr.trim().length > 0 || (Array.isArray(data.takeaways) && data.takeaways.length > 0)
}

export function parseJsonObject<T>(text: string): T {
  const unfenced = text.trim().replace(CODE_FENCE_RE, "").trim()
  const start = unfenced.indexOf("{")
  const end = unfenced.lastIndexOf("}")
  if (start === -1 || end === -1 || end < start) {
    throw new Error("Response did not contain a valid JSON object")
  }
  return JSON.parse(unfenced.slice(start, end + 1)) as T
}

export function normalizeChunkResult(raw: unknown): ChunkResult | null {
  if (!isRecord(raw))
    return null
  const title = cleanString(raw.title)
  const summary = cleanString(raw.summary)
  const keyPoints = normalizeKeyPoints(raw.keyPoints)
  const quotes = normalizeStringArray(raw.quotes)
  // A chunk with only a title and neither summary nor keyPoints is treated as empty/failed.
  if (!summary && keyPoints.length === 0)
    return null
  return {
    title,
    summary,
    keyPoints,
    quotes,
  }
}

export function normalizeSummaryData(raw: unknown): SummaryData {
  if (!isRecord(raw)) {
    throw new Error("Invalid summary payload")
  }
  const tldr = cleanString(raw.tldr)
  const takeaways = normalizeStringArray(raw.takeaways)
  const chapters = normalizeChapters(raw.chapters)
  const highlights = normalizeStringArray(raw.highlights)

  if (!hasReadableOverview({ tldr, takeaways })) {
    throw new Error("Summary payload is missing readable overview content")
  }

  return {
    tldr,
    ...(takeaways.length > 0 && { takeaways }),
    chapters,
    highlights,
  }
}

export function normalizeOverviewResult(
  raw: unknown,
  candidateQuotes: string[] = [],
): { tldr: string, takeaways: string[], highlights: string[] } {
  if (!isRecord(raw)) {
    throw new Error("Invalid overview payload")
  }
  const tldr = cleanString(raw.tldr)
  const takeaways = normalizeStringArray(raw.takeaways)

  if (!hasReadableOverview({ tldr, takeaways })) {
    throw new Error("Overview payload is missing tldr and takeaways")
  }

  let highlights: string[] = []
  if (Array.isArray(raw.highlightIndices) && candidateQuotes.length > 0) {
    const picked: string[] = []
    for (const idx of raw.highlightIndices) {
      if (typeof idx === "number" && Number.isInteger(idx) && idx >= 1 && idx <= candidateQuotes.length) {
        picked.push(candidateQuotes[idx - 1])
      }
    }
    highlights = dedupeStrings(picked)
  }

  if (highlights.length === 0 && Array.isArray(raw.highlights)) {
    const rawHighlights = normalizeStringArray(raw.highlights)
    if (candidateQuotes.length > 0) {
      // Only keep quotes grounded in the candidate list so fabricated lines are never labeled verbatim quotes.
      const candidateLower = candidateQuotes.map(q => q.toLowerCase())
      const matched: string[] = []
      for (const h of rawHighlights) {
        const lower = h.toLowerCase()
        const matchIdx = candidateLower.findIndex(c => c === lower || c.includes(lower) || lower.includes(c))
        if (matchIdx !== -1) {
          matched.push(candidateQuotes[matchIdx])
        }
      }
      highlights = dedupeStrings(matched)
    }
    else {
      highlights = rawHighlights
    }
  }

  return { tldr, takeaways, highlights }
}

interface SentenceSpan {
  start: number
  end: number
  length: number
}

function segmentSentenceSpans(text: string, locale = "zh-CN"): SentenceSpan[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(locale, { granularity: "sentence" })
    const spans: SentenceSpan[] = []
    for (const { index, segment } of segmenter.segment(text)) {
      if (segment.trim()) {
        spans.push({ start: index, end: index + segment.length, length: segment.trim().length })
      }
    }
    if (spans.length > 0)
      return spans
  }

  const spans: SentenceSpan[] = []
  const re = /[^。！？!?；;]+(?:[。！？!?；;]["'”’)）]?\s*|$)/g
  for (const match of text.matchAll(re)) {
    const seg = match[0]
    if (seg.trim()) {
      const start = match.index ?? 0
      spans.push({ start, end: start + seg.length, length: seg.trim().length })
    }
  }
  return spans.length > 0 ? spans : [{ start: 0, end: text.length, length: text.trim().length }]
}

export function splitSummaryParagraphs(tldr: string, locale = "zh-CN"): string[] {
  const normalized = tldr.replace(/\r\n?/g, "\n").trim()
  if (!normalized)
    return []

  const rawParagraphs = normalized
    .split(/\n+/)
    .map(p => p.trim())
    .filter(Boolean)

  const result: string[] = []
  for (const para of rawParagraphs) {
    if (para.length <= LONG_PARAGRAPH_THRESHOLD) {
      result.push(para)
      continue
    }

    const spans = segmentSentenceSpans(para, locale)
    if (spans.length <= 1) {
      result.push(para)
      continue
    }

    let groupStart = spans[0].start
    let groupEnd = spans[0].end
    let sentenceCount = 1

    for (let i = 1; i < spans.length; i++) {
      const span = spans[i]
      const currentLen = para.slice(groupStart, groupEnd).trim().length
      const nextLen = para.slice(groupStart, span.end).trim().length

      if (
        sentenceCount >= 2
        || (currentLen >= TARGET_PARAGRAPH_CHARS && nextLen > MAX_PARAGRAPH_CHARS)
      ) {
        result.push(para.slice(groupStart, groupEnd).trim())
        groupStart = span.start
        groupEnd = span.end
        sentenceCount = 1
      }
      else {
        groupEnd = span.end
        sentenceCount++
      }
    }

    const tail = para.slice(groupStart, groupEnd).trim()
    if (tail) {
      result.push(tail)
    }
  }

  return result
}

export function stripBoldMarkup(text: string): string {
  return text.replace(BOLD_MARKUP_RE, "$1")
}

export function formatSummaryForCopy(data: SummaryData): string {
  const paragraphs = splitSummaryParagraphs(data.tldr).map(stripBoldMarkup)
  const body = paragraphs.join("\n\n")
  if (!data.takeaways || data.takeaways.length === 0) {
    return body
  }
  const bullets = data.takeaways.map((t, i) => `${i + 1}. ${stripBoldMarkup(t)}`).join("\n")
  return body ? `${body}\n\n${bullets}` : bullets
}

function unwrapNestedErrorMeta(error: unknown): {
  statusCode?: number
  retryAfterMs?: number
  finishReason?: string
  errorName?: string
  rawMessage: string
} {
  let statusCode: number | undefined
  let retryAfterMs: number | undefined
  let finishReason: string | undefined
  let errorName: string | undefined
  let rawMessage = ""

  const visited = new Set<unknown>()
  const queue: unknown[] = [error]
  while (queue.length > 0) {
    const node = queue.shift()
    if (!node || visited.has(node))
      continue
    visited.add(node)

    if (node instanceof Error && !rawMessage && node.message) {
      rawMessage = node.message
    }
    if (!isRecord(node))
      continue

    if (typeof node.statusCode === "number" && statusCode === undefined)
      statusCode = node.statusCode
    if (typeof node.status === "number" && statusCode === undefined)
      statusCode = node.status
    if (typeof node.retryAfterMs === "number" && retryAfterMs === undefined)
      retryAfterMs = node.retryAfterMs
    if (typeof node.finishReason === "string" && !finishReason)
      finishReason = node.finishReason
    if (typeof node.name === "string" && node.name && node.name !== "Error" && node.name !== "AI_RetryError" && !errorName) {
      errorName = node.name
    }
    if (typeof node.message === "string" && node.message.trim()) {
      rawMessage = node.message.trim()
    }

    if (node.lastError)
      queue.push(node.lastError)
    if (Array.isArray(node.errors) && node.errors.length > 0)
      queue.push(node.errors[node.errors.length - 1])
    if (node.cause)
      queue.push(node.cause)
  }

  if (!rawMessage) {
    rawMessage = String(error ?? "")
  }

  const prefixMatch = rawMessage.match(BACKGROUND_ERR_PREFIX_RE)
  if (prefixMatch) {
    const pairs = prefixMatch[1].split(/\s+/)
    for (const pair of pairs) {
      const [key, val] = pair.split("=")
      if (!val)
        continue
      if (key === "status" && statusCode === undefined) {
        const parsed = Number.parseInt(val, 10)
        if (Number.isFinite(parsed))
          statusCode = parsed
      }
      else if (key === "retryAfterMs" && retryAfterMs === undefined) {
        const parsed = Number.parseInt(val, 10)
        if (Number.isFinite(parsed) && parsed >= 0)
          retryAfterMs = parsed
      }
      else if (key === "finishReason" && !finishReason) {
        finishReason = val
      }
      else if (key === "name" && !errorName) {
        errorName = val
      }
    }
    rawMessage = rawMessage.slice(prefixMatch[0].length).trim()
  }

  return { statusCode, retryAfterMs, finishReason, errorName, rawMessage }
}

export function classifyLLMError(error: unknown): ClassifiedLLMError {
  const { statusCode, retryAfterMs, finishReason, errorName, rawMessage } = unwrapNestedErrorMeta(error)
  const lower = `${errorName ?? ""} ${rawMessage}`.toLowerCase()
  const userMessage = rawMessage || "生成摘要失败，请重试。"

  if (errorName === "TimeoutError" || /timed? out|timeout/.test(lower)) {
    return { kind: "timeout", statusCode, retryAfterMs, finishReason, errorName, userMessage }
  }

  if (errorName === "AbortError" || lower.includes("abort") || lower.includes("cancel")) {
    return { kind: "cancelled", statusCode, retryAfterMs, finishReason, errorName, userMessage }
  }

  if (
    statusCode === 401
    || statusCode === 403
    || statusCode === 402
    || /\b(?:401|402|403)\b/.test(lower)
    || /unauthorized|forbidden|invalid api key|incorrect api key|authentication|insufficient_quota|quota exceeded|billing|credit balance|余额不足|鉴权失败/.test(lower)
  ) {
    return { kind: "auth-or-quota", statusCode, retryAfterMs, finishReason, errorName, userMessage }
  }

  if (
    statusCode === 429
    || /\b429\b/.test(lower)
    || /rate[ -]?limit|too many requests|请求过于频繁|限流/.test(lower)
  ) {
    return { kind: "rate-limit", statusCode, retryAfterMs, finishReason, errorName, userMessage }
  }

  if (/context[_ ]length|maximum context|context window|too many tokens|prompt is too long|exceeds.*context/.test(lower)) {
    return { kind: "context-length", statusCode, retryAfterMs, finishReason, errorName, userMessage }
  }

  if (finishReason === "length" || /max[_ ]?tokens|finishreason.*length|truncated/.test(lower)) {
    return { kind: "length-truncated", statusCode, retryAfterMs, finishReason: finishReason ?? "length", errorName, userMessage }
  }

  // Only classify as schema-unsupported when the provider explicitly rejects structured outputs / json_schema.
  if (
    (statusCode === 400 || statusCode === 422 || statusCode === undefined)
    && /json_schema|response_format|structured output|additionalproperties|unsupported.*schema|schema.*not supported|grammar.*not supported|strict.*schema/.test(lower)
  ) {
    return { kind: "schema-unsupported", statusCode, retryAfterMs, finishReason, errorName, userMessage }
  }

  return { kind: "fallbackable", statusCode, retryAfterMs, finishReason, errorName, userMessage }
}
