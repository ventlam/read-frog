import type { SummaryInput } from "../summary-settings"
import type { Chapter, ChunkResult, SummaryData } from "../summary-utils"
import type { TranscriptSegment } from "../transcript"
import type { Config } from "@/types/config/config"
import { useEffect, useRef, useState } from "react"
import { copyText } from "@/utils/clipboard"
import { getLocalConfig } from "@/utils/config/storage"
import { sendMessage } from "@/utils/message"
import { resolveSummaryModel } from "@/utils/summary-model"
import { buildVideoSummaryCacheKey, getCachedVideoSummary, setCachedVideoSummary } from "../summary-cache"
import { excludeFields, summaryInput, videoOutputLanguage } from "../summary-settings"
import {
  classifyLLMError,
  formatSummaryForCopy,
  normalizeChunkResult,
  normalizeOverviewResult,
  normalizeSummaryData,
  parseJsonObject,
  splitSummaryParagraphs,
} from "../summary-utils"
import {
  chunkTranscript,
  estimateDuration,
  fetchTranscript,
  formatTimestamp,
  getVideoTitle,
  parseValidTimestamp,
  timedTranscript,
  transcriptForModel,
  transcriptToText,
} from "../transcript"

interface Props {
  config: Config
  videoId: string
  onVisibilityChange: (visible: boolean) => void
}

type Status = "idle" | "loading" | "done" | "error" | "no-transcript"
type Tab = "summary" | "chapters" | "highlights" | "script" | "ask"

interface GenerationContext {
  providerId: string
  modelId: string
  capabilityKey: string
  outputLang: string
  providerOptions?: import("@/types/background-generate-object").BackgroundGenerateObjectPayload["providerOptions"]
  abortGroupId: string
  settings: Config["videoSummary"]
  input: SummaryInput
}

interface ProgressState {
  stage: "transcript" | "single" | "chunks" | "overview"
  succeeded: number
  failed: number
  total: number
}

const SINGLE_PASS_MAX_DURATION_MIN = 20
const SINGLE_PASS_MAX_TIMED_CHARS = 24000
const CHUNK_CONCURRENCY = 6
const CAPABILITY_CACHE_TTL_MS = 15 * 60 * 1000
const MAX_OUTPUT_TOKENS_SINGLE_PASS = 3500
const MAX_OUTPUT_TOKENS_CHUNK = 1800
const MAX_OUTPUT_TOKENS_OVERVIEW = 2600
const TIMEOUT_MS_SINGLE_PASS = 75_000
const TIMEOUT_MS_CHUNK = 45_000
const TIMEOUT_MS_OVERVIEW = 60_000
const MAX_RATE_LIMIT_PAUSE_MS = 8_000
const PROBE_WAIT_CAP_MS = 400

type CapabilityState = "supported" | "unsupported"
const structuredOutputCapabilityCache = new Map<string, { state: CapabilityState, expiresAt: number }>()

export function resetStructuredOutputCapabilityCache() {
  structuredOutputCapabilityCache.clear()
}

function buildCapabilityKey(providerId: string, baseURL: string, modelId: string): string {
  return `${providerId}::${baseURL}::${modelId}`
}

function getStructuredOutputCapability(key: string): CapabilityState | null {
  const entry = structuredOutputCapabilityCache.get(key)
  if (!entry)
    return null
  if (Date.now() > entry.expiresAt) {
    structuredOutputCapabilityCache.delete(key)
    return null
  }
  return entry.state
}

function setStructuredOutputCapability(key: string, state: CapabilityState) {
  structuredOutputCapabilityCache.set(key, {
    state,
    expiresAt: Date.now() + CAPABILITY_CACHE_TTL_MS,
  })
}

function getSummarySchema() {
  return {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      tldr: {
        type: "string",
        description: "A crisp 2-3 sentence lead overview stating speaker/topic, core thesis, and headline conclusion (~80-130 Chinese characters)",
      },
      takeaways: {
        type: "array",
        items: { type: "string" },
        description: "4-6 high-density structured points formatted as '**Topic Heading**：1-2 complete sentences' preserving all key names, numbers, historical precedents, causal logic, and caveats",
      },
      chapters: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            timestamp: { type: "string", description: "Time range like 00:00 - 03:20 (no brackets)" },
            title: { type: "string" },
            summary: { type: "string" },
          },
          required: ["timestamp", "title", "summary"],
        },
      },
      highlights: {
        type: "array",
        items: { type: "string" },
        description: "0-6 verbatim notable quotes directly from the transcript; return an empty list if none stand out",
      },
    },
    required: ["tldr", "takeaways", "chapters", "highlights"],
  }
}

function getChapterPrompt(durationMin: number, outputLang: string, settings: Config["videoSummary"]): string {
  return `You are Skim AI. Summarize YouTube videos into high-density, cleanly structured JSON. Always write the summary in ${outputLang}.

This is a ~${durationMin}-minute video. Preserve full informational depth — do NOT sacrifice concrete data, names, precedents, or caveats for brevity. Instead, organize them cleanly so the summary is effortless to scan.

Rules:
- tldr: Write 2-3 crisp sentences as a lead overview (speaker/topic, core judgment, and overall thesis; ~80-130 Chinese characters). Keep detailed evidence for takeaways rather than cramming everything into one block.
- takeaways: 4-6 substantive points covering ALL major arguments, numbers, named entities, historical precedents, comparisons, and risk caveats from the video. Format every item as "**简短主题小标题**：1-2 句完整论述" (bold topic heading followed by 1-2 rich, complete sentences). Never drop concrete figures or conditions.${settings.chapters ? "\n- chapters: 4-6 chronological topic segments. Each has a plain timestamp range like 00:00 - 02:10 (no brackets), title, and a 1-2 sentence summary with specific details." : ""}${settings.highlights ? "\n- highlights: 0-6 verbatim memorable direct quotes copied from the transcript (keep the speaker's original wording rather than inventing quotes; use an empty list if none stand out)." : ""}`
}

const CHUNK_SCHEMA = {
  type: "object" as const,
  additionalProperties: false,
  properties: {
    title: { type: "string", description: "Short descriptive title of this part" },
    summary: { type: "string", description: "One crisp sentence capturing the core point of this part" },
    keyPoints: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          timestamp: { type: "string", description: "Plain time like 02:30 or 1:05:30 copied from the nearest marker (no brackets)" },
          text: { type: "string", description: "One complete sentence preserving specific names, numbers, examples, or caveats" },
        },
        required: ["timestamp", "text"],
      },
      description: "3-4 substantive findings with exact timestamps and concrete details",
    },
    quotes: {
      type: "array",
      items: { type: "string" },
      description: "0-2 verbatim direct quotes copied from the transcript; empty list if none stand out",
    },
  },
  required: ["title", "summary", "keyPoints", "quotes"],
}

function getOverviewSchema(hasQuoteCandidates: boolean) {
  return {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      tldr: {
        type: "string",
        description: "2-3 crisp sentences as a lead overview of the entire video (~80-140 Chinese characters)",
      },
      takeaways: {
        type: "array",
        items: { type: "string" },
        description: "6-8 high-density structured points formatted as '**Topic Heading**：1-2 complete sentences' spanning beginning, middle, and end in chronological order, preserving all key figures, names, and caveats",
      },
      highlightIndices: {
        type: "array",
        items: { type: "integer" },
        description: hasQuoteCandidates
          ? "1-based index numbers selected from the numbered candidate quotes (up to 6, spread across the video)"
          : "Return an empty array [] because there are no candidate quotes",
      },
    },
    required: ["tldr", "takeaways", "highlightIndices"],
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  shouldStop?: () => boolean,
): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = Array.from<R | undefined>({ length: items.length }).fill(undefined)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      if (shouldStop?.())
        return
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

// Sample across the list, keeping first and last, so fallbacks are not biased to the opening.
function pickEvenly<T>(items: T[], n: number): T[] {
  if (items.length <= n)
    return items
  return Array.from({ length: n }, (_, i) => items[Math.round(i * (items.length - 1) / (n - 1))])
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function SkimMark({ size = 18, color = "currentColor" }: { size?: number, color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="6" width="11" height="2" rx="1" fill={color} opacity="0.45" />
      <rect x="3" y="10.5" width="17" height="4" rx="1.5" fill="#A4C73E" />
      <rect x="4" y="18" width="8" height="2" rx="1" fill={color} opacity="0.45" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 1 1-3-6.7" />
      <path d="M21 3v6h-6" />
    </svg>
  )
}

function renderInline(text: string) {
  const parts = text.split(/(\[\d+\]|\*\*[^*]+\*\*)/)
  return parts.map((p, i) => {
    const cite = p.match(/^\[(\d+)\]$/)
    if (cite)
      return <span key={i} className="skim-cite">{cite[1]}</span>
    const bold = p.match(/^\*\*(.+)\*\*$/)
    if (bold)
      return <strong key={i}>{bold[1]}</strong>
    return <span key={i}>{p}</span>
  })
}

function getSeekSeconds(timestamp: string, maxDurationSec?: number): number | null {
  const firstPart = timestamp.split("-")[0]?.trim() ?? ""
  const sec = parseValidTimestamp(firstPart)
  if (sec === null || !Number.isFinite(sec) || sec < 0)
    return null
  if (maxDurationSec !== undefined && maxDurationSec > 0 && sec > maxDurationSec + 60)
    return null
  return sec
}

function seekVideo(timestamp: string, maxDurationSec?: number) {
  const sec = getSeekSeconds(timestamp, maxDurationSec)
  if (sec === null)
    return
  const video = document.querySelector("video")
  if (video)
    video.currentTime = sec
}

function formatDuration(min: number): string {
  if (min < 60)
    return `${min} 分钟`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`
}

function parseDurationFromTs(ts: string): string {
  const parts = ts.split("-").map(s => s.trim())
  if (parts.length !== 2)
    return ""
  const start = parseValidTimestamp(parts[0])
  const end = parseValidTimestamp(parts[1])
  if (start === null || end === null)
    return ""
  const diff = Math.round((end - start) / 60)
  return diff > 0 ? `${diff} 分钟` : ""
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" style={{ transition: "transform 0.15s", transform: open ? "rotate(90deg)" : "rotate(0)" }}>
      <path d="M9 18l6-6-6-6" />
    </svg>
  )
}

function ChaptersView({
  chapters,
  timestamps,
  pendingRanges,
  durationMin,
  expandedActs,
  onToggle,
}: {
  timestamps: boolean
  chapters: (Chapter | null)[]
  pendingRanges?: string[]
  durationMin: number
  expandedActs: Record<number, boolean>
  onToggle: (i: number) => void
}) {
  const maxDurationSec = durationMin > 0 ? durationMin * 60 : undefined
  const readyChapters = chapters.filter((c): c is Chapter => c !== null)
  const succeededCount = readyChapters.filter(c => !c.failed).length
  const failedCount = readyChapters.filter(c => c.failed).length
  const hasActs = durationMin > 45 && readyChapters.some(c => c.sections && c.sections.length > 0)
  const totalSections = hasActs
    ? readyChapters.reduce((n, c) => n + (c.sections?.length || 0), 0)
    : chapters.length

  return (
    <>
      <div style={{ padding: "12px 14px 8px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span className="skim-label" style={{ marginBottom: 0 }}>
          {pendingRanges
            ? `已完成 ${succeededCount}/${chapters.length} 段${failedCount > 0 ? ` · ${failedCount} 段失败` : ""}`
            : hasActs
              ? `${readyChapters.length} 个章节 · ${totalSections} 个段落`
              : `${readyChapters.length} 个段落`}
        </span>
        {durationMin > 0 && (
          <span className="skim-label" style={{ marginBottom: 0, opacity: 0.6 }}>
            {formatDuration(durationMin)}
          </span>
        )}
      </div>

      {hasActs
        ? readyChapters.map((act, i) => {
            const isOpen = expandedActs[i] ?? false
            const dur = parseDurationFromTs(act.timestamp)
            return (
              <div key={i}>
                <div
                  className="skim-act-header"
                  onClick={() => onToggle(i)}
                  style={{
                    display: "flex", alignItems: "center", gap: 10,
                    padding: "12px 14px", cursor: "pointer",
                    borderBottom: "1px solid var(--line-soft)",
                    background: isOpen ? "var(--bg-soft)" : "transparent",
                    transition: "background 0.12s",
                  }}
                >
                  <ChevronIcon open={isOpen} />
                  <span className="skim-chapter-ts" style={{ minWidth: 70, fontSize: 11 }}>{timestamps ? act.timestamp : i + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: "var(--ink)" }}>{act.title}</div>
                    <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.4, marginTop: 2 }}>{act.summary}</div>
                  </div>
                  {dur && <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", color: "var(--muted-soft)", whiteSpace: "nowrap", background: "var(--chip)", padding: "2px 6px", borderRadius: 3 }}>{dur}</span>}
                </div>
                {isOpen && act.sections && act.sections.map((s, j) => (
                  <div key={j} className="skim-chapter" style={{ paddingLeft: 36 }}>
                    <span className="skim-chapter-ts">{timestamps ? s.timestamp : j + 1}</span>
                    <div>
                      <div className="skim-chapter-title">{s.title}</div>
                      {s.summary && <div className="skim-chapter-sub">{s.summary}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )
          })
        : chapters.map((c, i) => {
            if (!c) {
              const range = pendingRanges?.[i] ?? String(i + 1).padStart(2, "0")
              return (
                <div key={i} className="skim-chapter pending">
                  <span className="skim-chapter-ts">{timestamps ? range.split("-")[0].trim() : i + 1}</span>
                  <div>
                    <div className="skim-chapter-title">
                      第
                      {" "}
                      {i + 1}
                      {" "}
                      段整理中…
                    </div>
                    {timestamps && <div className="skim-chapter-sub">{range}</div>}
                  </div>
                </div>
              )
            }
            const isOpen = expandedActs[i] ?? false
            const hasDetail = Boolean(c.keyPoints && c.keyPoints.length > 0)
            const chapterSeekable = timestamps && getSeekSeconds(c.timestamp || "", maxDurationSec) !== null
            return (
              <div key={i} style={{ borderBottom: "1px solid var(--line-soft)" }}>
                <div className="skim-chapter" onClick={() => hasDetail && onToggle(i)} style={{ cursor: hasDetail ? "pointer" : "default", borderBottom: "none", opacity: c.failed ? 0.65 : 1 }}>
                  <span
                    className="skim-chapter-ts"
                    onClick={chapterSeekable
                      ? (e) => {
                          e.stopPropagation()
                          seekVideo(c.timestamp, maxDurationSec)
                        }
                      : undefined}
                    style={{ cursor: chapterSeekable ? "pointer" : "default" }}
                    title={chapterSeekable ? "跳转到此段落" : undefined}
                  >
                    {(timestamps && c.timestamp) || String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <div className="skim-chapter-title">
                      {hasDetail && <span style={{ display: "inline-block", marginRight: 4 }}><ChevronIcon open={isOpen} /></span>}
                      {c.title}
                    </div>
                    {c.summary && <div className="skim-chapter-sub">{c.summary}</div>}
                  </div>
                </div>
                {isOpen && c.keyPoints && (
                  <div style={{ padding: "0 14px 10px 68px" }}>
                    {c.keyPoints.map((kp, j) => {
                      const ts = typeof kp === "string" ? null : kp.timestamp
                      const text = typeof kp === "string" ? kp : kp.text
                      const kpSeekable = timestamps && Boolean(ts && getSeekSeconds(ts, maxDurationSec) !== null)
                      return (
                        <div key={j} style={{ fontSize: 12.5, color: "var(--ink-soft)", lineHeight: 1.55, padding: "5px 0", borderTop: j ? "1px solid var(--line-soft)" : "none", display: "flex", gap: 8, alignItems: "baseline" }}>
                          {ts && kpSeekable && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation()
                                seekVideo(ts, maxDurationSec)
                              }}
                              style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "#2563eb", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
                            >
                              {ts}
                            </span>
                          )}
                          <span>{text}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
    </>
  )
}

export function VideoSummaryPanel({ config, videoId, onVisibilityChange }: Props) {
  const [settings, setSettings] = useState(config.videoSummary)
  const [data, setData] = useState<SummaryData | null>(null)
  const [status, setStatus] = useState<Status>("idle")
  const [tab, setTab] = useState<Tab>("summary")
  const [messages, setMessages] = useState<{ role: string, text: string }[]>([])
  const [input, setInput] = useState("")
  const [transcriptText, setTranscriptText] = useState("")
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState("")
  const [errorMessage, setErrorMessage] = useState("")
  const [closed, setClosed] = useState(false)
  const [durationMin, setDurationMin] = useState(0)
  const [expandedActs, setExpandedActs] = useState<Record<number, boolean>>({})
  const [loadingText, setLoadingText] = useState("")
  const [partialChapters, setPartialChapters] = useState<(Chapter | null)[]>([])
  const [chunkRanges, setChunkRanges] = useState<string[]>([])
  const [progress, setProgress] = useState<ProgressState>({ stage: "transcript", succeeded: 0, failed: 0, total: 0 })
  const requestedRef = useRef<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const genRef = useRef(0)
  const askSessionRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const activeAbortGroupRef = useRef<string | null>(null)
  const askAbortGroupRef = useRef<string | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancelAbortGroup = (ref: { current: string | null }) => {
    const groupId = ref.current
    if (!groupId)
      return
    ref.current = null
    void Promise.resolve(sendMessage("cancelBackgroundLLMRequests", { groupId })).catch(() => {})
  }

  const cancelAskSession = () => {
    askSessionRef.current++
    cancelAbortGroup(askAbortGroupRef)
  }

  const generate = (force = false) => {
    if (!force && requestedRef.current === videoId)
      return
    requestedRef.current = videoId
    setErrorMessage("")
    setData(null)
    setPartialChapters([])
    setChunkRanges([])
    setProgress({ stage: "transcript", succeeded: 0, failed: 0, total: 0 })
    setLoadingText("")
    setStatus("loading")
    if (!force)
      setTab("summary")

    const gen = ++genRef.current
    cancelAbortGroup(activeAbortGroupRef)
    cancelAskSession()
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    async function run() {
      let abortGroupId: string | null = null
      try {
        const [latestStoredConfig, segments] = await Promise.all([
          getLocalConfig().catch(() => null),
          fetchTranscript(videoId, controller.signal),
        ])
        if (gen !== genRef.current)
          return
        if (segments.length === 0) {
          setStatus("no-transcript")
          return
        }

        const effectiveConfig = latestStoredConfig ?? config
        const prefs = effectiveConfig.videoSummary
        setSettings(prefs)
        setTab(current => (current === "chapters" && !prefs.chapters) || (current === "highlights" && !prefs.highlights) ? "summary" : current)
        const effectiveOutputLang = videoOutputLanguage(effectiveConfig)
        const chosen = resolveSummaryModel(effectiveConfig, "videoSummary")

        const title = getVideoTitle()
        const fullTranscript = transcriptToText(segments)
        if (!fullTranscript) {
          setStatus("no-transcript")
          return
        }
        setTranscriptText(fullTranscript)

        const dur = estimateDuration(segments)
        setDurationMin(dur)

        if (!chosen)
          throw new Error("请先在 Skim AI 设置中配置 AI 服务。你仍可查看和复制字幕全文。")

        const { provider, request } = chosen
        const { providerId, modelId, providerOptions } = request
        const baseURL = provider.baseURL ?? ""
        const capabilityKey = buildCapabilityKey(providerId, baseURL, modelId)
        const channel = prefs.prompt.includes("{{Channel}}")
          ? document.querySelector("ytd-watch-metadata #owner #channel-name a, #upload-info #channel-name a")?.textContent?.trim() ?? ""
          : ""
        const input = { title, duration: dur, channel, template: prefs.prompt }
        const timedText = timedTranscript(segments)
        const cacheKey = buildVideoSummaryCacheKey({
          videoId,
          title,
          timedTranscript: timedText,
          preferences: JSON.stringify([prefs.prompt, channel, prefs.chapters, prefs.timestamps, prefs.highlights, prefs.translate]),
          outputLang: effectiveOutputLang,
          providerId,
          baseURL,
          modelId,
        })

        if (!force) {
          const cached = await getCachedVideoSummary(cacheKey)
          if (gen !== genRef.current)
            return
          if (cached) {
            setData(cached.data)
            setStatus("done")
            return
          }
        }

        abortGroupId = `vs-${videoId}-${gen}-${Date.now()}`
        activeAbortGroupRef.current = abortGroupId

        const useSinglePass = dur <= SINGLE_PASS_MAX_DURATION_MIN && timedText.length <= SINGLE_PASS_MAX_TIMED_CHARS
        const ctx: GenerationContext = {
          settings: prefs,
          input,
          modelId,
          providerId,
          capabilityKey,
          outputLang: effectiveOutputLang,
          providerOptions,
          abortGroupId,
        }

        let outcome: { summary: SummaryData, cacheable: boolean }
        if (useSinglePass) {
          try {
            outcome = await singlePassGenerate(ctx, transcriptForModel(timedText), dur)
          }
          catch (err) {
            if (gen !== genRef.current)
              throw err
            const classified = classifyLLMError(err)
            if (classified.kind === "context-length" || classified.kind === "length-truncated") {
              outcome = await mapReduceGenerate(ctx, segments, dur)
            }
            else {
              throw err
            }
          }
        }
        else {
          outcome = await mapReduceGenerate(ctx, segments, dur)
        }

        if (gen !== genRef.current)
          return
        activeAbortGroupRef.current = null
        const visible = {
          ...outcome.summary,
          chapters: prefs.chapters ? outcome.summary.chapters : [],
          highlights: prefs.highlights ? outcome.summary.highlights : [],
        }
        setData(visible)
        setPartialChapters([])
        setChunkRanges([])
        setStatus("done")

        if (outcome.cacheable) {
          void setCachedVideoSummary(cacheKey, visible)
        }
      }
      catch (err) {
        if (abortGroupId && activeAbortGroupRef.current === abortGroupId) {
          activeAbortGroupRef.current = null
        }
        if (gen !== genRef.current)
          return
        const classified = classifyLLMError(err)
        console.error("[SkimAI] Summary generation failed:", err)
        setErrorMessage(classified.userMessage || "生成摘要失败，请重试。")
        setStatus("error")
      }
    }

    async function generateJson<T>(
      ctx: GenerationContext,
      req: {
        schemaName: string
        schemaDescription?: string
        schema: Record<string, unknown>
        system: string
        prompt: string
        example: string
        temperature: number
        maxOutputTokens: number
        timeoutMs: number
        validate: (raw: unknown) => T
        onProbeSettled?: () => void
      },
    ): Promise<T> {
      const runTextFallback = async (overrideMaxTokens?: number): Promise<T> => {
        if (gen !== genRef.current)
          throw new Error("cancelled")
        const textResp = await sendMessage("backgroundGenerateText", {
          providerId: ctx.providerId,
          modelId: ctx.modelId,
          system: `${req.system}\n\nReturn ONLY valid JSON.`,
          prompt: `${req.prompt}\n\nReturn JSON: ${req.example}`,
          temperature: req.temperature,
          ...(overrideMaxTokens !== undefined && { maxOutputTokens: overrideMaxTokens }),
          ...(ctx.providerOptions && { providerOptions: ctx.providerOptions }),
          maxRetries: 0,
          timeoutMs: req.timeoutMs,
          abortGroupId: ctx.abortGroupId,
        })
        return req.validate(parseJsonObject(textResp.text))
      }

      if (getStructuredOutputCapability(ctx.capabilityKey) === "unsupported") {
        req.onProbeSettled?.()
        return runTextFallback(req.maxOutputTokens)
      }

      try {
        const resp = await sendMessage("backgroundGenerateObject", {
          providerId: ctx.providerId,
          modelId: ctx.modelId,
          schemaName: req.schemaName,
          schemaDescription: req.schemaDescription,
          schema: req.schema,
          system: req.system,
          prompt: req.prompt,
          temperature: req.temperature,
          maxOutputTokens: req.maxOutputTokens,
          ...(ctx.providerOptions && { providerOptions: ctx.providerOptions }),
          maxRetries: 0,
          timeoutMs: req.timeoutMs,
          abortGroupId: ctx.abortGroupId,
        })
        setStructuredOutputCapability(ctx.capabilityKey, "supported")
        req.onProbeSettled?.()
        return req.validate(resp.object)
      }
      catch (err) {
        if (gen !== genRef.current) {
          req.onProbeSettled?.()
          throw new Error("cancelled")
        }
        const classified = classifyLLMError(err)
        if (classified.kind === "schema-unsupported") {
          setStructuredOutputCapability(ctx.capabilityKey, "unsupported")
          req.onProbeSettled?.()
          return runTextFallback(req.maxOutputTokens)
        }
        req.onProbeSettled?.()

        if (
          classified.kind === "cancelled"
          || classified.kind === "auth-or-quota"
          || classified.kind === "rate-limit"
          || classified.kind === "context-length"
          || classified.kind === "timeout"
        ) {
          throw err
        }

        if (classified.kind === "length-truncated") {
          // Do not downgrade provider capability on output truncation; retry text mode without low cap.
          return runTextFallback(undefined)
        }

        return runTextFallback(req.maxOutputTokens)
      }
    }

    async function singlePassGenerate(
      ctx: GenerationContext,
      transcript: string,
      dur: number,
    ): Promise<{ summary: SummaryData, cacheable: boolean }> {
      setProgress({ stage: "single", succeeded: 0, failed: 0, total: 1 })
      setLoadingText("正在生成视频摘要…")
      const { chapters, highlights } = ctx.settings
      const schema = excludeFields(getSummarySchema(), [chapters ? "" : "chapters", highlights ? "" : "highlights"])
      const system = getChapterPrompt(dur, ctx.outputLang, ctx.settings)
      const summary = await generateJson<SummaryData>(ctx, {
        schemaName: "VideoSummary",
        schemaDescription: "Structured summary of a YouTube video",
        schema,
        system,
        prompt: `${summaryInput(ctx.input, transcript)}\n\nIMPORTANT: Write the summary in ${ctx.outputLang}.`,
        example: JSON.stringify({
          tldr: "2-3 crisp lead sentences",
          takeaways: ["**Topic**: details"],
          ...(chapters && { chapters: [{ timestamp: "00:00 - 03:20", title: "...", summary: "..." }] }),
          ...(highlights && { highlights: ["exact quote"] }),
        }),
        temperature: 0.3,
        maxOutputTokens: MAX_OUTPUT_TOKENS_SINGLE_PASS,
        timeoutMs: TIMEOUT_MS_SINGLE_PASS,
        validate: normalizeSummaryData,
      })
      return { summary, cacheable: true }
    }

    // Map: every fixed window of the transcript is summarized on its own, so the whole video is read.
    // Reduce: the overview sees only the per-window outlines, which are short and cover start to end.
    async function mapReduceGenerate(
      ctx: GenerationContext,
      rawSegments: TranscriptSegment[],
      dur: number,
    ): Promise<{ summary: SummaryData, cacheable: boolean }> {
      const chunks = chunkTranscript(rawSegments)
      const ranges = chunks.map(c => `${formatTimestamp(c.start)} - ${formatTimestamp(c.end)}`)
      let succeededCount = 0
      let failedCount = 0
      let fatalError: Error | null = null
      let lastChunkError: Error | null = null
      let pauseUntil = 0

      // When structured-output support is unknown, let chunk 0 probe briefly so a 400 rejection
      // switches chunks 1..N straight to text mode instead of wasting parallel failures.
      let resolveProbe: (() => void) | null = null
      const needsCapabilityProbe = chunks.length > 1 && getStructuredOutputCapability(ctx.capabilityKey) === null
      const probePromise = needsCapabilityProbe
        ? new Promise<void>((resolve) => {
            resolveProbe = resolve
            setTimeout(resolve, PROBE_WAIT_CAP_MS)
          })
        : Promise.resolve()

      const settleProbe = () => {
        if (resolveProbe) {
          const fn = resolveProbe
          resolveProbe = null
          fn()
        }
      }

      const updateChunkProgress = () => {
        if (gen !== genRef.current)
          return
        setProgress({ stage: "chunks", succeeded: succeededCount, failed: failedCount, total: chunks.length })
        const suffix = failedCount > 0 ? `（${failedCount} 段失败）` : ""
        setLoadingText(`正在总结字幕 ${succeededCount}/${chunks.length} 段${suffix}…`)
      }

      setChunkRanges(ranges)
      setPartialChapters(Array.from<Chapter | null>({ length: chunks.length }).fill(null))
      updateChunkProgress()

      const results = await mapWithConcurrency(
        chunks,
        CHUNK_CONCURRENCY,
        async (chunk, i): Promise<ChunkResult | null> => {
          if (gen !== genRef.current || fatalError)
            return null

          if (i > 0 && needsCapabilityProbe) {
            await probePromise
            if (gen !== genRef.current || fatalError)
              return null
          }

          const range = ranges[i]
          let rateLimitRetries = 0

          while (true) {
            if (gen !== genRef.current || fatalError)
              return null

            const waitMs = pauseUntil - Date.now()
            if (waitMs > 0) {
              await sleep(Math.min(waitMs, MAX_RATE_LIMIT_PAUSE_MS))
              if (gen !== genRef.current || fatalError)
                return null
            }

            try {
              const chunkResult = await generateJson<ChunkResult>(ctx, {
                schemaName: "ChunkSummary",
                schema: ctx.settings.highlights ? CHUNK_SCHEMA : excludeFields(CHUNK_SCHEMA, ["quotes"]),
                system: `You are Skim AI. You are summarizing part ${i + 1} of ${chunks.length} of a ${dur}-minute video. Write title, summary, and keyPoints in ${ctx.outputLang}.

Rules:
- title: a short descriptive title for this part.
- summary: ONE crisp sentence capturing the gist of this part.
- keyPoints: 3-4 substantive findings. Each MUST have a plain timestamp like "02:30" or "1:05:30" (no brackets) copied from the nearest marker in the transcript, and ONE complete sentence preserving specific names, numbers, examples, or caveats.${ctx.settings.highlights ? "\n- quotes: 0-2 verbatim direct quotes copied from this part of the transcript. Use an empty list if none stand out." : ""}`,
                prompt: `Part ${i + 1}/${chunks.length} (${range})\n\n${summaryInput(ctx.input, chunk.text)}\n\nIMPORTANT: Write title, summary, and keyPoints in ${ctx.outputLang}.`,
                example: JSON.stringify({ title: "...", summary: "1 sentence", keyPoints: [{ timestamp: "02:30", text: "substantive finding" }], ...(ctx.settings.highlights && { quotes: ["exact words"] }) }),
                temperature: 0.3,
                maxOutputTokens: MAX_OUTPUT_TOKENS_CHUNK,
                timeoutMs: TIMEOUT_MS_CHUNK,
                onProbeSettled: i === 0 ? settleProbe : undefined,
                validate: (raw) => {
                  const normalized = normalizeChunkResult(raw)
                  if (!normalized)
                    throw new Error("Empty chunk summary")
                  return normalized
                },
              })

              succeededCount++
              if (gen === genRef.current) {
                const readyChapter: Chapter = {
                  timestamp: range,
                  title: chunkResult.title || `第 ${i + 1} 段`,
                  summary: chunkResult.summary,
                  keyPoints: chunkResult.keyPoints,
                }
                setPartialChapters((prev) => {
                  const next = [...prev]
                  next[i] = readyChapter
                  return next
                })
                updateChunkProgress()
              }

              return chunkResult
            }
            catch (err) {
              if (i === 0)
                settleProbe()
              if (gen !== genRef.current)
                throw err
              const classified = classifyLLMError(err)

              if (classified.kind === "cancelled") {
                return null
              }

              if (classified.kind === "auth-or-quota") {
                fatalError = new Error(classified.userMessage)
                cancelAbortGroup(activeAbortGroupRef)
                return null
              }

              if (classified.kind === "rate-limit" && rateLimitRetries < 1) {
                rateLimitRetries++
                const delay = Math.min(Math.max(classified.retryAfterMs ?? 1500, 50), MAX_RATE_LIMIT_PAUSE_MS)
                pauseUntil = Math.max(pauseUntil, Date.now() + delay)
                continue
              }

              lastChunkError = new Error(classified.userMessage)
              failedCount++
              console.warn(`[SkimAI] Chunk ${i + 1}/${chunks.length} failed:`, err)
              if (gen === genRef.current) {
                const failedChapter: Chapter = {
                  timestamp: range,
                  title: `第 ${i + 1} 段（摘要生成失败）`,
                  summary: "",
                  keyPoints: [],
                  failed: true,
                }
                setPartialChapters((prev) => {
                  const next = [...prev]
                  next[i] = failedChapter
                  return next
                })
                updateChunkProgress()
              }
              return null
            }
          }
        },
        () => gen !== genRef.current || fatalError !== null,
      )

      if (gen !== genRef.current)
        throw new Error("cancelled")

      if (fatalError)
        throw fatalError

      const normalizedResults = results.map(r => r ?? null)
      if (normalizedResults.every(r => r === null)) {
        throw lastChunkError ?? new Error("分段摘要全部失败，请检查 AI 服务后重试。")
      }

      const hasFailedChunks = normalizedResults.includes(null)
      const chapters: Chapter[] = chunks.map((_, i) => {
        const res = normalizedResults[i]
        return res
          ? {
              timestamp: ranges[i],
              title: res.title || `第 ${i + 1} 段`,
              summary: res.summary,
              keyPoints: res.keyPoints,
            }
          : {
              timestamp: ranges[i],
              title: `第 ${i + 1} 段（摘要生成失败）`,
              summary: "",
              keyPoints: [],
              failed: true,
            }
      })

      const candidateQuotes = ctx.settings.highlights ? normalizedResults.flatMap(r => r?.quotes || []).filter(Boolean) : []
      const maxQuotesToPick = Math.min(6, candidateQuotes.length)

      setPartialChapters(chapters)
      setProgress({ stage: "overview", succeeded: succeededCount, failed: failedCount, total: chunks.length })
      setLoadingText("正在汇总全片要点…")

      const outline = chapters.map((c, idx) => {
        if (c.failed) {
          return `[${c.timestamp}] (Part ${idx + 1} unavailable — omit from claims)`
        }
        return [
          `[${c.timestamp}] ${c.title}`,
          c.summary,
          ...(c.keyPoints || []).map(kp => kp.timestamp ? `- [${kp.timestamp}] ${kp.text}` : `- ${kp.text}`),
        ].filter(Boolean).join("\n")
      }).join("\n\n")

      const numberedQuotes = candidateQuotes.map((q, idx) => `[${idx + 1}] ${q}`).join("\n")

      try {
        const overview = await generateJson<{ tldr: string, takeaways: string[], highlights: string[] }>(ctx, {
          schemaName: "VideoOverview",
          schema: candidateQuotes.length ? getOverviewSchema(true) : excludeFields(getOverviewSchema(false), ["highlightIndices"]),
          system: `You are Skim AI. You are given a chronological outline of a ${dur}-minute video from start to end. Write tldr and takeaways in ${ctx.outputLang}.

Preserve full informational depth while making the overview effortless to scan:
- tldr: Write 2-3 crisp sentences as a lead overview — who/what, core thesis, and headline conclusion (~80-140 Chinese characters). Keep detailed arguments in takeaways.
- takeaways: 6-8 substantive points spanning beginning, middle, and end in video order. Format every item as "**简短主题小标题**：1-2 句完整论述" (bold topic heading followed by 1-2 rich sentences) preserving key names, numbers, examples, and caveats.${candidateQuotes.length ? `\n- highlightIndices: Pick up to ${maxQuotesToPick} 1-based indices from the candidate quotes across the video.` : ""}`,
          prompt: `${summaryInput(ctx.input, outline, `Outline (${chapters.length} parts covering 00:00 - ${formatTimestamp(chunks[chunks.length - 1].end)})`)}${numberedQuotes ? `\n\nNumbered candidate quotes:\n${numberedQuotes}` : ""}\n\nIMPORTANT: Write tldr and takeaways in ${ctx.outputLang}.`,
          example: JSON.stringify({ tldr: "2-3 crisp lead sentences", takeaways: ["**Topic**: details"], ...(candidateQuotes.length && { highlightIndices: [1] }) }),
          temperature: 0.3,
          maxOutputTokens: MAX_OUTPUT_TOKENS_OVERVIEW,
          timeoutMs: TIMEOUT_MS_OVERVIEW,
          validate: raw => normalizeOverviewResult(raw, candidateQuotes),
        })
        return {
          summary: {
            tldr: overview.tldr,
            ...(overview.takeaways.length > 0 && { takeaways: overview.takeaways }),
            chapters,
            highlights: overview.highlights,
          },
          cacheable: !hasFailedChunks,
        }
      }
      catch (err) {
        if (gen !== genRef.current)
          throw err
        console.warn("[SkimAI] Overview failed, falling back to sampled chunk results:", err)
        const succeededChapters = chapters.filter(c => !c.failed)
        return {
          summary: {
            tldr: pickEvenly(succeededChapters.map(c => c.summary).filter(Boolean), 4).join("\n\n"),
            takeaways: pickEvenly(succeededChapters.flatMap(c => (c.keyPoints || []).map(kp => kp.text)).filter(Boolean), 8),
            chapters,
            highlights: pickEvenly(candidateQuotes, 6),
          },
          cacheable: false,
        }
      }
    }

    void run()
  }

  useEffect(() => {
    generate()
    return () => {
      genRef.current++
      requestedRef.current = null
      abortRef.current?.abort()
      cancelAbortGroup(activeAbortGroupRef)
      cancelAskSession()
    }
  }, [videoId, config])

  useEffect(() => {
    onVisibilityChange(!closed && status !== "no-transcript" && (transcriptText.length > 0 || status === "error"))
  }, [closed, status, transcriptText, onVisibilityChange])

  useEffect(() => () => {
    if (copyTimerRef.current)
      clearTimeout(copyTimerRef.current)
  }, [])

  const handleRefresh = () => {
    requestedRef.current = null
    setMessages([])
    generate(true)
  }

  const handleClose = () => {
    genRef.current++
    abortRef.current?.abort()
    cancelAbortGroup(activeAbortGroupRef)
    cancelAskSession()
    setClosed(true)
  }

  const handleCopy = async (text: string) => {
    setCopied(false)
    setCopyError("")
    try {
      await copyText(text)
      setCopied(true)
      if (copyTimerRef.current)
        clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(setCopied, 2000, false)
    }
    catch {
      setCopyError("复制失败，请重试或点击“下载全文”保存字幕。")
    }
  }

  const downloadTranscript = () => {
    const url = URL.createObjectURL(new Blob([transcriptText], { type: "text/plain;charset=utf-8" }))
    const link = document.createElement("a")
    link.href = url
    link.download = `SkimAI-${videoId}.txt`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const handleAsk = (q: string) => {
    if (!q.trim())
      return

    const userMsg = q.trim()
    const currentAskSession = askSessionRef.current
    const nextHistory = [...messages, { role: "user", text: userMsg }]
    setMessages(nextHistory)
    setInput("")

    const history = nextHistory
      .map(m => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
      .join("\n\n")

    async function doAsk() {
      const latestConfig = (await getLocalConfig().catch(() => null)) ?? config
      if (currentAskSession !== askSessionRef.current)
        return
      const chosen = resolveSummaryModel(latestConfig, "videoSummary")
      if (!chosen) {
        setMessages(m => [...m, { role: "ai", text: "请先配置视频摘要模型。" }])
        return
      }
      const effectiveOutputLang = videoOutputLanguage(latestConfig)
      const askGroupId = `vs-ask-${videoId}-${currentAskSession}-${Date.now()}`
      cancelAbortGroup(askAbortGroupRef)
      askAbortGroupRef.current = askGroupId

      try {
        const resp = await sendMessage("backgroundGenerateText", {
          ...chosen.request,
          system: `You are Skim AI. Answer questions about this video. Always respond in ${effectiveOutputLang}.\n\nTranscript:\n${transcriptForModel(transcriptText)}\n\nConversation:\n${history}`,
          prompt: userMsg,
          temperature: 0.3,
          timeoutMs: TIMEOUT_MS_OVERVIEW,
          abortGroupId: askGroupId,
        })
        if (askAbortGroupRef.current !== askGroupId || currentAskSession !== askSessionRef.current)
          return
        if (!resp.text?.trim())
          throw new Error("Empty video answer")
        askAbortGroupRef.current = null
        setMessages(m => [...m, { role: "ai", text: resp.text }])
        setTimeout(() => {
          scrollRef.current?.scrollTo(0, scrollRef.current.scrollHeight)
        }, 50)
      }
      catch (err) {
        if (askAbortGroupRef.current !== askGroupId || currentAskSession !== askSessionRef.current)
          return
        askAbortGroupRef.current = null
        const classified = classifyLLMError(err)
        if (classified.kind === "cancelled")
          return
        setMessages(m => [...m, { role: "ai", text: "回答失败，请重试。" }])
      }
    }
    void doAsk()
  }

  const maxDurationSec = durationMin > 0 ? durationMin * 60 : undefined
  const readyPartialChapters = partialChapters.filter((c): c is Chapter => c !== null && !c.failed)
  const chapterBadgeCount = data ? data.chapters.length : readyPartialChapters.length

  const tabs: { id: Tab, label: string, badge?: number }[] = [
    { id: "summary", label: "概要" },
    ...(settings.chapters ? [{ id: "chapters" as const, label: "章节", badge: chapterBadgeCount }] : []),
    ...(settings.highlights ? [{ id: "highlights" as const, label: "精彩观点", badge: data?.highlights.length }] : []),
    { id: "script", label: "字幕全文" },
    { id: "ask", label: "提问" },
  ]

  const processedCount = progress.succeeded + progress.failed
  const progressPct = progress.total > 0
    ? Math.min(100, Math.round((progress.stage === "overview" ? 0.92 : (processedCount / progress.total) * 0.85) * 100))
    : 0

  const summaryParagraphs = data ? splitSummaryParagraphs(data.tldr) : []
  const hasTakeaways = Boolean(data?.takeaways && data.takeaways.length > 0)
  const useLeadCallout = hasTakeaways && summaryParagraphs.length > 0 && summaryParagraphs.length <= 2

  if (closed || status === "no-transcript")
    return null

  return (
    <div className="skim-panel">
      {/* Header */}
      <div className="skim-header">
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span className="skim-wordmark">
            <SkimMark size={20} color="var(--brand)" />
            <span>Skim AI</span>
          </span>
          <span className="skim-context-chip">YouTube 视频</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <button className="skim-btn ghost" style={{ padding: 5 }} onClick={handleRefresh} title="重新生成" aria-label="重新生成">
            <RefreshIcon />
          </button>
          <button className="skim-btn ghost" style={{ padding: 5 }} onClick={handleClose} title="关闭面板，切换视频后重新显示" aria-label="关闭 Skim AI 面板">
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="skim-tabs">
        {tabs.map(t => (
          <button key={t.id} className={`skim-tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            <span>{t.label}</span>
            {t.badge != null && t.badge > 0 && <span className="skim-tab-badge">{t.badge}</span>}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="skim-body" ref={scrollRef}>
        {copyError && <div className="skim-error" role="alert">{copyError}</div>}
        {status === "loading" && tab !== "script" && (
          <>
            {progress.total > 1
              ? (
                  <div className="skim-progress-wrap">
                    <div className="skim-progress-head">
                      <div className="skim-spinner" />
                      <span>{loadingText || "正在生成视频摘要…"}</span>
                    </div>
                    <div className="skim-progress-track">
                      <div className="skim-progress-fill" style={{ width: `${Math.max(8, progressPct)}%` }} />
                    </div>
                  </div>
                )
              : (
                  <div className="skim-loading">
                    <div className="skim-spinner" />
                    <span>{loadingText || "正在生成视频摘要…"}</span>
                  </div>
                )}

            {tab === "summary" && readyPartialChapters.length > 0 && (
              <div className="skim-body-pad">
                <div className="skim-label">
                  分段进度预览 · 成功
                  {" "}
                  {readyPartialChapters.length}
                  /
                  {partialChapters.length}
                  {" "}
                  段
                  {progress.failed > 0 && ` · ${progress.failed} 段失败`}
                </div>
                <div className="skim-preview-list">
                  {readyPartialChapters.map((c, i) => {
                    const seekable = settings.timestamps && settings.chapters && getSeekSeconds(c.timestamp || "", maxDurationSec) !== null
                    const startLabel = (c.timestamp || "00:00").split("-")[0].trim()
                    return (
                      <div key={`${c.timestamp}-${i}`} className="skim-preview-item">
                        <div className="skim-preview-head">
                          {seekable && (
                            <button
                              type="button"
                              className="skim-ts-btn"
                              onClick={() => seekVideo(c.timestamp, maxDurationSec)}
                            >
                              {startLabel}
                            </button>
                          )}
                          <span className="skim-preview-title">{c.title}</span>
                        </div>
                        {c.summary && <div className="skim-preview-summary">{renderInline(c.summary)}</div>}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {tab === "chapters" && partialChapters.length > 0 && (
              <ChaptersView
                timestamps={settings.timestamps}
                chapters={partialChapters}
                pendingRanges={chunkRanges}
                durationMin={durationMin}
                onToggle={i => setExpandedActs(s => ({ ...s, [i]: !s[i] }))}
                expandedActs={expandedActs}
              />
            )}
          </>
        )}

        {status === "error" && tab !== "script" && (
          <div className="skim-error">
            <div>{errorMessage || "生成摘要失败，请重试。"}</div>
            <button className="skim-btn" style={{ marginTop: 8 }} onClick={handleRefresh}>
              <RefreshIcon />
              {" "}
              重试
            </button>
          </div>
        )}

        {/* TL;DR */}
        {status === "done" && tab === "summary" && data && (
          <div className="skim-body-pad">
            <div className="skim-label">
              视频概要
              {durationMin > 0 && <span style={{ opacity: 0.6, marginLeft: 8 }}>{formatDuration(durationMin)}</span>}
            </div>
            {summaryParagraphs.length > 0 && (
              <div className={useLeadCallout ? "skim-tldr-lead" : "skim-summary-paragraphs"}>
                {summaryParagraphs.map((para, i) => (
                  <p key={i} className={`skim-summary-para ${i === 0 ? "lead" : ""}`}>
                    {renderInline(para)}
                  </p>
                ))}
              </div>
            )}

            {hasTakeaways && data.takeaways && (
              <>
                <div className="skim-label" style={{ marginTop: 14 }}>核心要点</div>
                <ol className="skim-takeaways">
                  {data.takeaways.map((t, i) => (
                    <li key={i} className="skim-bullet">
                      <span className="skim-bullet-num">{i + 1}</span>
                      <span className="skim-bullet-text">{renderInline(t)}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}

            <div className="skim-actions">
              {settings.chapters && data.chapters.length > 0 && (
                <button className="skim-btn accent" onClick={() => setTab("chapters")}>
                  {data.chapters.length}
                  {" "}
                  个章节 →
                </button>
              )}
              <button
                className="skim-btn"
                onClick={() => {
                  void handleCopy(formatSummaryForCopy(data))
                }}
              >
                {copied ? "✓ 已复制" : "复制概要"}
              </button>
              <button className="skim-btn ghost" onClick={handleRefresh}>
                <RefreshIcon />
                {" "}
                重新生成
              </button>
            </div>
          </div>
        )}

        {/* Chapters */}
        {status === "done" && tab === "chapters" && data && (
          <ChaptersView timestamps={settings.timestamps} chapters={data.chapters} durationMin={durationMin} onToggle={i => setExpandedActs(s => ({ ...s, [i]: !s[i] }))} expandedActs={expandedActs} />
        )}

        {/* Highlights */}
        {status === "done" && tab === "highlights" && data && (
          <>
            <div style={{ padding: "12px 14px 8px" }}>
              <span className="skim-label">
                {data.highlights.length}
                {" "}
                条精彩观点
              </span>
            </div>
            {data.highlights.map((h, i) => (
              <div key={i} className="skim-highlight">
                <div className="skim-highlight-row">
                  <span className="skim-highlight-mark">"</span>
                  <div className="skim-highlight-quote">{h}</div>
                </div>
                <div className="skim-highlight-meta">
                  <span className="skim-highlight-tag">精彩摘录</span>
                </div>
              </div>
            ))}
          </>
        )}

        {/* Script */}
        {transcriptText && tab === "script" && (
          <div className="skim-body-pad">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
              <span className="skim-label" style={{ marginBottom: 0 }}>
                字幕全文 ·
                {" "}
                {transcriptText.length.toLocaleString("zh-CN")}
                {" "}
                字符
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button className="skim-btn" style={{ fontSize: 11 }} onClick={downloadTranscript}>下载全文</button>
                <button
                  className="skim-btn"
                  style={{ fontSize: 11 }}
                  onClick={() => { void handleCopy(transcriptText) }}
                >
                  {copied ? "✓ 已复制" : "复制全文"}
                </button>
              </div>
            </div>
            <div style={{
              fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.6,
              color: "var(--ink-soft)", whiteSpace: "pre-wrap", wordBreak: "break-word",
              maxHeight: 400, overflowY: "auto",
              background: "var(--bg-soft)", borderRadius: 8, padding: 12,
              border: "1px solid var(--line)",
            }}
            >
              {transcriptText || "正在加载字幕…"}
            </div>
          </div>
        )}

        {/* Ask */}
        {status === "done" && tab === "ask" && (
          <div style={{ padding: "14px 14px 6px" }}>
            {messages.length === 0 && (
              <div className="skim-msg ai">
                <div className="skim-msg-label">
                  <SkimMark size={11} color="var(--brand)" />
                  {" "}
                  Skim AI
                </div>
                <div>可以询问视频内容，Skim AI 会结合字幕和对话记录回答。</div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`skim-msg ${m.role}`}>
                {m.role === "ai" && (
                  <div className="skim-msg-label">
                    <SkimMark size={11} color="var(--brand)" />
                    {" "}
                    Skim AI
                  </div>
                )}
                <div>{renderInline(m.text)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Canned questions */}
      {status === "done" && tab === "ask" && messages.length === 0 && (
        <div className="skim-canned">
          {["视频的核心观点是什么？", "总结视频的关键结论", "视频中最出人意料的观点是什么？"].map(q => (
            <button key={q} className="skim-canned-btn" onClick={() => handleAsk(q)}>{q}</button>
          ))}
        </div>
      )}

      {/* Composer */}
      {status === "done" && tab === "ask" && (
        <div className="skim-composer">
          <div className="skim-composer-inner">
            <input
              className="skim-composer-input"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter")
                  handleAsk(input)
              }}
              placeholder="询问视频内容…"
            />
            <button className="skim-composer-send" onClick={() => handleAsk(input)} disabled={!input.trim()}>
              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="skim-foot">
        <SkimMark size={11} color="var(--muted-soft)" />
        <span>by vent</span>
      </div>
    </div>
  )
}
