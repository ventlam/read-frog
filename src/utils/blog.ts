import { z } from "zod"
import { browser, storage } from "#imports"

const LAST_VIEWED_BLOG_DATE_KEY = "lastViewedBlogDate"
const BILIBILI_EMBED_HOSTNAME = "player.bilibili.com"
const BILIBILI_HOSTNAME_PATTERN = /(?:^|\.)bilibili\.com$/i
const BILIBILI_VIDEO_ID_PATTERN = /^BV[0-9A-Z]+$/i
const DEFAULT_BLOG_LOCALE = "en"

export type BlogLocale = "en" | "zh"

function getBilibiliVideoIdFromParsedUrl(parsedUrl: URL): string | null {
  if (!BILIBILI_HOSTNAME_PATTERN.test(parsedUrl.hostname)) {
    return null
  }

  const bvid = parsedUrl.searchParams.get("bvid")
  if (BILIBILI_VIDEO_ID_PATTERN.test(bvid ?? "")) {
    return bvid
  }

  const [, maybeVideoSegment, maybeVideoId] = parsedUrl.pathname.split("/")
  if (maybeVideoSegment !== "video") {
    return null
  }

  return BILIBILI_VIDEO_ID_PATTERN.test(maybeVideoId ?? "") ? maybeVideoId ?? null : null
}

const bilibiliVideoUrlSchema = z.url().superRefine((url, ctx) => {
  if (getBilibiliVideoIdFromParsedUrl(new URL(url))) {
    return
  }

  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: "Must be a bilibili video URL with a valid BVID",
  })
})

/**
 * Saves the last viewed blog date to Chrome storage
 */
export async function saveLastViewedBlogDate(date: Date): Promise<void> {
  await storage.setItem(`local:${LAST_VIEWED_BLOG_DATE_KEY}`, date.toISOString())
}

/**
 * Retrieves the last viewed blog date from Chrome storage
 */
export async function getLastViewedBlogDate(): Promise<Date | null> {
  const dateStr = await storage.getItem<string>(`local:${LAST_VIEWED_BLOG_DATE_KEY}`)
  return dateStr ? new Date(dateStr) : null
}

/**
 * Checks if there's a new blog post by comparing last viewed date with latest blog date
 * @param latestViewedDate - The last date the user viewed the blog
 * @param latestDate - The date of the latest blog post
 */
export function hasNewBlogPost(
  latestViewedDate: Date | null,
  latestDate: Date | null,
): boolean {
  if (!latestDate)
    return false

  if (!latestViewedDate)
    return true
  return latestDate > latestViewedDate
}

export function extractBilibiliVideoId(url: string): string | null {
  const result = bilibiliVideoUrlSchema.safeParse(url)
  if (!result.success) {
    return null
  }

  return getBilibiliVideoIdFromParsedUrl(new URL(result.data))
}

export function buildBilibiliEmbedUrl(url: string): string | null {
  const videoId = extractBilibiliVideoId(url)
  if (!videoId) {
    return null
  }

  const embedUrl = new URL(`https://${BILIBILI_EMBED_HOSTNAME}/player.html`)
  embedUrl.searchParams.set("bvid", videoId)
  embedUrl.searchParams.set("autoplay", "1")
  embedUrl.searchParams.set("muted", "1")
  embedUrl.searchParams.set("danmaku", "0")
  return embedUrl.toString()
}

export function resolveBlogLocale(uiLocale?: string | null): BlogLocale {
  const normalizedLocale = uiLocale?.trim().toLowerCase()
  if (!normalizedLocale) {
    return DEFAULT_BLOG_LOCALE
  }

  if (normalizedLocale.startsWith("zh")) {
    return "zh"
  }

  return DEFAULT_BLOG_LOCALE
}

export function getBlogLocaleFromUILanguage(): BlogLocale {
  const uiLocale = browser.i18n.getUILanguage?.()
    || browser.i18n.getMessage?.("@@ui_locale")
    || globalThis.navigator?.language
    || DEFAULT_BLOG_LOCALE

  return resolveBlogLocale(uiLocale)
}
