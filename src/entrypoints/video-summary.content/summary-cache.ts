import type { SummaryData } from "./summary-utils"
import { storage } from "#imports"
import { Sha256Hex } from "@/utils/hash"
import { hasReadableOverview, normalizeSummaryData } from "./summary-utils"

const LEGACY_CACHE_KEY_V2 = "local:skimAiVideoSummaryCacheV2" as const
const CACHE_INDEX_KEY = "local:skimAiVideoSummaryIndexV3" as const
const CACHE_ITEM_PREFIX = "local:skimAiVideoSummaryV3:" as const
const CACHE_SCHEMA_VERSION = "v3"
const MAX_CACHED_SUMMARIES = 30
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

interface CachedVideoSummaryEntry {
  data: SummaryData
  updatedAt: number
}

interface CacheIndexEntry {
  key: string
  updatedAt: number
}

let writeQueue: Promise<void> = Promise.resolve()

function enqueueWrite(task: () => Promise<void>): Promise<void> {
  const next = writeQueue.then(task, task)
  writeQueue = next.catch(() => {})
  return next
}

function itemStorageKey(cacheKey: string): `local:${string}` {
  return `${CACHE_ITEM_PREFIX}${cacheKey}`
}

export function buildVideoSummaryCacheKey(params: {
  videoId: string
  title: string
  timedTranscript: string
  preferences?: string
  outputLang: string
  providerId: string
  baseURL: string
  modelId: string
}): string {
  const transcriptHash = Sha256Hex(params.timedTranscript)
  return Sha256Hex(
    CACHE_SCHEMA_VERSION,
    params.videoId,
    params.title,
    transcriptHash,
    params.outputLang,
    params.providerId,
    params.baseURL,
    params.modelId,
    params.preferences ?? "",
  )
}

export async function getCachedVideoSummary(cacheKey: string): Promise<{ data: SummaryData } | null> {
  try {
    const entry = await storage.getItem<CachedVideoSummaryEntry>(itemStorageKey(cacheKey))
    if (!entry || typeof entry.updatedAt !== "number") {
      return null
    }
    if (Date.now() - entry.updatedAt > CACHE_TTL_MS) {
      void enqueueWrite(async () => {
        await storage.removeItem(itemStorageKey(cacheKey))
        const index = (await storage.getItem<CacheIndexEntry[]>(CACHE_INDEX_KEY)) ?? []
        await storage.setItem(CACHE_INDEX_KEY, index.filter(item => item.key !== cacheKey))
      })
      return null
    }
    const normalized = normalizeSummaryData(entry.data)
    if (!hasReadableOverview(normalized)) {
      return null
    }
    return { data: normalized }
  }
  catch {
    return null
  }
}

export async function setCachedVideoSummary(cacheKey: string, data: SummaryData): Promise<void> {
  if (!hasReadableOverview(data)) {
    return
  }

  return enqueueWrite(async () => {
    try {
      const now = Date.now()
      const normalized = normalizeSummaryData(data)
      if (!hasReadableOverview(normalized)) {
        return
      }

      await storage.setItem<CachedVideoSummaryEntry>(itemStorageKey(cacheKey), {
        data: normalized,
        updatedAt: now,
      })

      const currentIndex = (await storage.getItem<CacheIndexEntry[]>(CACHE_INDEX_KEY)) ?? []
      const merged = [
        { key: cacheKey, updatedAt: now },
        ...currentIndex.filter(item => item && item.key !== cacheKey),
      ]

      const expiredOrEvicted: string[] = []
      const kept: CacheIndexEntry[] = []
      for (const item of merged) {
        if (now - item.updatedAt > CACHE_TTL_MS || kept.length >= MAX_CACHED_SUMMARIES) {
          expiredOrEvicted.push(item.key)
        }
        else {
          kept.push(item)
        }
      }

      await storage.setItem(CACHE_INDEX_KEY, kept)
      if (expiredOrEvicted.length > 0) {
        await Promise.all(expiredOrEvicted.map(k => storage.removeItem(itemStorageKey(k))))
      }
    }
    catch {
      // Ignore storage quota or serialization errors so summary UI is never disrupted.
    }
  })
}

export async function clearVideoSummaryCache(): Promise<void> {
  return enqueueWrite(async () => {
    try {
      const index = (await storage.getItem<CacheIndexEntry[]>(CACHE_INDEX_KEY)) ?? []
      await Promise.all([
        ...index.map(item => storage.removeItem(itemStorageKey(item.key))),
        storage.removeItem(CACHE_INDEX_KEY),
        storage.removeItem(LEGACY_CACHE_KEY_V2),
      ])
    }
    catch {
      // Ignore errors when clearing cache.
    }
  })
}
